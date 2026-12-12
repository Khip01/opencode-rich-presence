import { writeFile, mkdir, readFile } from "node:fs/promises";
import { unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename } from "node:path";
import { OPENCODE_DIR, OUTPUT_FILE, DAEMON_PID_FILE } from "../shared/paths.js";
import { isDaemonAlive, isPidAlive, readDaemonPid, unlinkSocketPath } from "../shared/daemon-liveness.js";
import { ensureStateDir, migrateLegacyStates, gcPresenceStates, stateFilePathFor } from "../shared/presence-gc.js";
import {
    STATE,
    REFRESH_INTERVAL,
    FILE_WRITE_DEBOUNCE_MS,
    FALLBACK_MODEL_LIMITS,
} from "../shared/constants.js";
import { log, activity } from "../shared/logger.js";
import { loadConfig } from "./config-resolver.js";
import { readState } from "../shared/presence-state.js";
import { SessionState } from "./session-state.js";
import { withTimeout, formatDuration } from "./template-engine.js";
import {
    extractModelReference,
    findModelInfo,
    modelReferenceFromInfo,
    rememberModelInfo,
    resolveEffort,
    addModelLimit,
    resolveModelLimit,
} from "./model-effort.js";
import { parseJsonc } from "../shared/jsonc.js";
import {
    renderPresence,
    pushPresence,
    pushFingerprint,
    isDuplicatePush,
    rememberPushFingerprint,
    startPresence,
    stopPresence,
    getPresenceStatus,
    getDaemonClient,
    ensureConnected,
    sendStateToDaemon,
    disconnectFromDaemon,
} from "./local-presence.js";
import { ensureDaemonRunning } from "./daemon-spawner.js";

// ─── Global State ──────────────────────────────────────────────────────────

const sessions = new Map();
const queue = [];
let displayedSessionID = null;
const providerModels = new Map();
// Config files consulted when a model has no known context window. Filled
// during setup; assignModelLimit() reloads them on demand (throttled).
const limitConfigPaths = [];
const modelCatalog = new Map();
let writeTimer = null;
let config = null;
const MY_STATE_FILE = stateFilePathFor(process.pid);

// Presence control flags mirrored from the on-disk state marker written
// by `opencode-rpc on/off/kill/spawn`. Refreshed on every activity tick so
// a toggle made in another terminal takes effect here without an OpenCode
// restart.
let presenceEnabled = true;
let daemonStopped = false;

// ─── File Output ───────────────────────────────────────────────────────────

function scheduleWrite() {
    // Render the would-push payload locally so the activity log captures
    // what we sent to the daemon (or, in the no-daemon case, what we
    // would have sent).
    const d = displayedSessionID ? sessions.get(displayedSessionID) : null;
    // Render silently first, then dedup on the payload fingerprint
    // before logging or sending. scheduleWrite() fires on every SDK
    // event, and the periodic activity check calls it too; without the
    // guard each call re-logged an unchanged payload. The state-file
    // write below still runs with the fresh render either way, so the
    // per-instance snapshot stays current. See local-presence.js.
    let pendingTemplateLog = null;
    const rendered = renderPresence(d, config, {
        onTemplateLog: (message) => { pendingTemplateLog = message; },
    });
    const fingerprint = pushFingerprint(d, rendered, presenceEnabled);
    if (!isDuplicatePush(fingerprint)) {
        if (pendingTemplateLog) activity("template", pendingTemplateLog);
        pushPresence(rendered);

        // Phase 2: forward to the daemon. The daemon picks the global
        // most-recently-active session across all instances and pushes to
        // Discord. If the daemon is not connected, this is a no-op (the
        // activity log already shows the local render).
        //
        // When presence is disabled (`opencode-rpc off`), skip the daemon
        // send entirely. The local render above still runs so the first
        // would-push after a change keeps showing in the activity log.
        //
        // Remember the fingerprint only after a successful send (or
        // when no send was needed while disabled), so failures retry
        // on the next call instead of being deduped away.
        let sentOk = true;
        if (rendered && presenceEnabled) {
            sentOk = sendStateToDaemon(d, rendered);
        }
        if (sentOk) rememberPushFingerprint(fingerprint);
    }

    if (writeTimer) return;
    writeTimer = setTimeout(async () => {
        writeTimer = null;
        try { await writeFile(MY_STATE_FILE, formatOutput(rendered), "utf-8"); } catch (e) { log("Write failed:", e?.message || e); }
    }, FILE_WRITE_DEBOUNCE_MS);
    writeTimer.unref?.();
}

function formatOutput(rendered) {
    const now = new Date();
    const d = displayedSessionID ? sessions.get(displayedSessionID) : null;
    const lines = [];
    lines.push("=".repeat(60));
    lines.push(` OpenCode Presence State - pid ${process.pid}`);
    lines.push(` Updated: ${now.toISOString().replace("T", " ").substring(0, 19)} UTC`);
    lines.push("=".repeat(60));
    lines.push("");

    if (d) {
        const t = d.contextTokens.toLocaleString();
        const l = d.modelLimit ? d.modelLimit.toLocaleString() : "unknown";
        const ct = d.cost === 0 ? "$0.0000 (infinite)" : `$${d.cost.toFixed(4)}`;
        lines.push("DISPLAYED SESSION");
        lines.push(`  ID        : ${d.sessionID}`);
        lines.push(`  Provider  : ${d.provider}`);
        lines.push(`  Model     : ${d.model}`);
        lines.push(`  Mode      : ${d.mode}`);
        lines.push(`  State     : ${d.state}`);
        lines.push(`  Started   : ${new Date(d.startedAt).toISOString().substring(0, 19)} (${formatDuration(Date.now() - d.startedAt)})`);
        lines.push(`  Context   : ${t} / ${l} tokens (${d.contextPercent.toFixed(1)}%)`);
        lines.push(`  Cost      : ${ct}`);
        lines.push(`  Prompts   : ${d.promptCount}`);
    } else {
        lines.push("NO ACTIVE SESSION");
        lines.push("  (waiting for first prompt...)");
    }

    lines.push("");
    lines.push(`QUEUE (${queue.length} session${queue.length === 1 ? "" : "s"})`);
    if (queue.length === 0) {
        lines.push("  (empty)");
    } else {
        queue.forEach((s) => {
            const ss = sessions.get(s);
            if (!ss) return;
            const m = s === displayedSessionID ? "->" : " ";
            lines.push(`  ${m} [${ss.state.padEnd(20)}] ${ss.sessionID}  (${formatDuration(Date.now() - ss.startedAt)})`);
        });
    }

    lines.push("");
    lines.push("RENDERED PRESENCE (sent to daemon; daemon pushes to Discord)");
    if (rendered) {
        lines.push(`  details         : ${rendered.details || "(empty)"}`);
        lines.push(`  state           : ${rendered.state || "(empty)"}`);
        lines.push(`  largeImageKey   : ${rendered.largeImageKey || "?"}`);
        lines.push(`  largeImageText  : ${rendered.largeImageText || "(empty)"}`);
        lines.push(`  smallImageText  : ${rendered.smallImageText || "(empty)"}`);
    } else {
        lines.push("  (nothing rendered)");
    }

    lines.push("");
    const status = getPresenceStatus();
    lines.push("=".repeat(60));
    lines.push(` Application ID : ${config?.appId || "?"}`);
    lines.push(` Asset Key      : ${config?.largeImageKey || "?"}`);
    lines.push(` Asset Text     : ${config?.largeImageText || "?"}`);
    lines.push(` Phase          : 2 (daemon-based push, multi-instance safe)`);
    lines.push(` State File     : ${MY_STATE_FILE}`);
    lines.push(` Activity Log   : ~/.config/opencode/presence-activity.log`);
    lines.push(` Daemon         : ${status.connected ? "connected" : "not connected (will spawn on first firing)"}`);
    lines.push(` Models Loaded  : ${providerModels.size}`);
    lines.push("=".repeat(60));
    return lines.join("\n");
}

// ─── Display / Queue Logic ─────────────────────────────────────────────────

function updateDisplay() {
    for (const s of queue) {
        const ss = sessions.get(s);
        if (ss?.isActive()) { displayedSessionID = s; return; }
    }
    let lt = 0, li = null;
    for (const s of queue) {
        const ss = sessions.get(s);
        if (ss && ss.lastActivity > lt) { lt = ss.lastActivity; li = s; }
    }
    displayedSessionID = li;
}

function getModelLimit(mid, providerID = null) {
    return resolveModelLimit(providerModels, providerID, mid);
}

// Set the session's context window from the model + provider it runs on.
// An unknown model must clear the previous window instead of keeping it:
// a session that switched providers was rendering its old limit (for
// example 200K from a free model) against a 393K window.
//
// Custom providers are frequently missing from the plugin-visible model
// list, so an unknown model triggers a throttled reload from the config
// files instead of being rendered as "200K" or "0".
let lastLimitReloadAt = 0;
function assignModelLimit(session) {
    if (!session) return;
    const limit = getModelLimit(session.model, session.provider);
    session.modelLimit = limit || null;
    if (limit || !limitConfigPaths.length) return;
    if (Date.now() - lastLimitReloadAt < 60000) return;
    lastLimitReloadAt = Date.now();
    void Promise.allSettled(limitConfigPaths.map((p) => loadConfigLimits(p))).then(() => {
        const reloaded = getModelLimit(session.model, session.provider);
        if (reloaded) {
            session.modelLimit = reloaded;
            activity("models", `reloaded limit for sid=${session.sessionID.slice(-8)} model=${session.model} provider=${session.provider} limit=${reloaded}`);
        }
    });
}

function applyModelEffort(session, ref, { preserveWhenMissing = false } = {}) {
    if (!session || ref === null || ref === undefined) return;
    const model = extractModelReference(ref);
    if (model.id) session.model = model.id;
    if (model.providerID) session.provider = model.providerID;
    if (!model.hasVariant) {
        if (!preserveWhenMissing) {
            session.variant = "";
            session.effort = "";
        }
        return;
    }
    session.variant = model.variant;
    const modelInfo = findModelInfo(modelCatalog, model.providerID, model.id);
    session.effort = resolveEffort(model.variant, modelInfo);
}

function refreshSessionEfforts() {
    for (const session of sessions.values()) {
        // Limits are reloaded asynchronously (provider.list and the config
        // file); re-resolve them here so sessions restored before the load
        // finished pick up the real window.
        const limit = getModelLimit(session.model, session.provider);
        if (limit) session.modelLimit = limit;
        if (!session.variant) continue;
        session.effort = resolveEffort(
            session.variant,
            findModelInfo(modelCatalog, session.provider, session.model),
        );
    }
    if (sessions.size && config) scheduleWrite();
}

function ensureSession(sid) {
    if (!sid) return null;
    let s = sessions.get(sid);
    if (!s) {
        s = new SessionState(sid);
        sessions.set(sid, s);
        if (!queue.includes(sid)) queue.push(sid);
        activity("queue", `added sid=${sid.slice(-8)} (queue size ${queue.length})`);
    }
    return s;
}

function transitionTo(s, newState, reason) {
    if (!s || s.state === newState) return;
    const prev = s.state;
    s.state = newState;
    activity("state", `sid=${s.sessionID.slice(-8)} ${prev} -> ${newState} (${reason})`);
}

// ─── SDK Calls ─────────────────────────────────────────────────────────────

async function restoreSessionMessages(client, sid, wd) {
    const s = ensureSession(sid);
    try {
        const o = { path: { id: sid } };
        if (wd) o.query = { directory: wd };
        const r = await withTimeout(client.session.messages(o), 5000, `messages(${sid})`);
        let msgs = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : null);
        if (!Array.isArray(msgs)) return;
        let lm = null, ac = 0;
        for (const m of msgs) {
            const i = m?.info ?? m;
            if (!i || i.role !== "assistant") continue;
            const modelRef = modelReferenceFromInfo(i);
            const model = extractModelReference(modelRef);
            const wn = !s._messageMap.has(i.id);
            s.addOrUpdateMessage(
                i.id,
                i.cost,
                i.tokens,
                i.modelID ?? model.id,
                i.providerID ?? model.providerID,
                i.time?.completed,
                i.time?.created,
            );
            if (wn) { s.promptCount++; ac++; }
            if (model.id) {
                s.model = model.id;
                applyModelEffort(s, modelRef, { preserveWhenMissing: true });
            }
            if (i.providerID) s.provider = i.providerID;
            if (i.mode) lm = i.mode;
        }
        if (lm) s.mode = lm;
        assignModelLimit(s);
        activity("restore", `sid=${sid.slice(-8)} restored=${ac} cost=$${s.cost.toFixed(4)} model=${s.model}`);
    } catch (e) { log(`restoreMsg(${sid}): ${e?.message || e}`); }
}

async function checkAllSessionsActivity(client, wd) {
    try {
        const listOpts = wd ? { query: { directory: wd } } : undefined;
        const resp = await withTimeout(client.session.list(listOpts), 5000, "session.list");
        const list = resp?.data ?? resp;
        if (!Array.isArray(list)) return;

        const checks = list.filter(s => s?.id).map(async (si) => {
            const id = si.id;
            const state = sessions.get(id);
            if (!state) return;
            const opts = { path: { id } };
            if (wd) opts.query = { directory: wd, limit: 1 };
            try {
                const r = await withTimeout(client.session.messages(opts), 5000, `latest(${id})`);
                const msgs = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : null);
                if (!Array.isArray(msgs) || msgs.length === 0) return;
                const latest = msgs[msgs.length - 1];
                const info = latest?.info ?? latest;
                if (!info) return;
                const ts = info.time?.completed || info.time?.created || 0;
                if (ts > state.lastActivity) state.lastActivity = ts;
                if (info.role === "user") transitionTo(state, STATE.WORKING, "poll: latest is user message");
                else if (info.role === "assistant" && !info.time?.completed) transitionTo(state, STATE.TYPING, "poll: assistant message in progress");
                else if (info.role === "assistant" && info.time?.completed) transitionTo(state, STATE.WAITING, "poll: assistant message completed");
            } catch {}
        });

        await Promise.allSettled(checks);

        const previousDisplayed = displayedSessionID;
        updateDisplay();
        if (displayedSessionID !== previousDisplayed) {
            activity(
                "display",
                `sid=${previousDisplayed?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (${queue.length} in queue)`,
            );
            scheduleWrite();
        }
    } catch (e) {
        log(`checkAllSessionsActivity: ${e?.message || e}`);
    }
}

async function loadProviderModels(client, wd) {
    try {
        const o = wd ? { query: { directory: wd } } : undefined;
        const r = await withTimeout(client.provider.list(o), 5000, "provider.list");
        const d = r?.data ?? r;
        const pl = d?.all ?? (Array.isArray(d) ? d : null);
        if (!Array.isArray(pl)) return;
        let c = 0;
        for (const p of pl) {
            if (!p?.models) continue;
            for (const [mid, m] of Object.entries(p.models)) {
                rememberModelInfo(modelCatalog, m, p.id, mid);
                if (addModelLimit(providerModels, p.id ?? null, mid, m?.limit?.context)) c += 1;
            }
        }
        activity("models", `loaded ${c} provider model limits (${providerModels.size} keys)`);
        refreshSessionEfforts();
    } catch (e) { log(`loadModels: ${e?.message || e}`); }
}

async function restoreFromServer(client, wd) {
    try {
        await loadProviderModels(client, wd);
        const o = wd ? { query: { directory: wd } } : undefined;
        const r = await withTimeout(client.session.list(o), 5000, "session.list");
        const sl = r?.data ?? r;
        if (!Array.isArray(sl)) { activity("restore", "no sessions to restore"); return; }
        const tasks = sl.filter(x => x?.id).map(async (si) => {
            const s = ensureSession(si.id);
            if (si.time?.created) s.startedAt = si.time.created;
            s.lastActivity = si.time?.updated || s.startedAt;
            try { await restoreSessionMessages(client, si.id, wd); } catch (e) { log(`Restore task ${si.id}: ${e?.message || e}`); }
        });
        await Promise.allSettled(tasks);
        updateDisplay();
        scheduleWrite();
        activity("restore", `completed: ${sessions.size} sessions restored`);
    } catch (e) { log(`restoreAll: ${e?.message || e}`); }
}

function loadFallbackLimits() {
    let c = 0;
    for (const [id, l] of Object.entries(FALLBACK_MODEL_LIMITS)) { providerModels.set(id, l); c++; }
    activity("models", `loaded ${c} fallback model limits`);
}

async function loadConfigLimits(p) {
    if (!p) return;
    try {
        // OpenCode configs are JSONC: comments plus trailing commas. Both
        // broke the old regex-based read, which silently dropped every
        // custom provider limit defined in the user's config.
        const j = parseJsonc(await readFile(p, "utf-8"));
        const prs = j?.provider ?? j?.providers;
        if (!prs || typeof prs !== "object") return;
        let c = 0;
        for (const [pid, pd] of Object.entries(prs)) {
            if (!pd?.models) continue;
            for (const [mid, m] of Object.entries(pd.models)) {
                rememberModelInfo(modelCatalog, m, pid, mid);
                if (addModelLimit(providerModels, pid, mid, m?.limit?.context, { override: true })) c++;
            }
        }
        activity("models", `loaded ${c} model limits from ${basename(p)}`);
        refreshSessionEfforts();
    } catch (e) { log(`loadConfigLimits(${p}): ${e?.message || e}`); }
}

// ─── Daemon lifecycle ─────────────────────────────────────────────────────

// Spawn the daemon (if not running) and connect. Used by the
// chat.message "first firing" trigger. The user picked this trigger
// specifically: spawning on OpenCode launch would start Discord
// connections for sessions that never need them.
async function ensureDaemonAndConnect() {
    const c = getDaemonClient();
    // An already-running daemon is always reused. `opencode-rpc kill`
    // only suppresses SPAWNING a new daemon; it must not make the
    // plugin ignore a daemon that is demonstrably listening, otherwise
    // `on` plus a firing looks like it did nothing while the daemon is
    // still alive and holding the Discord connection.
    if (isDaemonAlive()) {
        const ok = await ensureConnected();
        if (ok) {
            const caps = await c.waitForHelloAck();
            if (Array.isArray(caps) && caps.includes("set-enabled")) return true;
            // Daemon is alive but predates a capability we need (e.g.
            // started before `set-enabled` existed). Node does not
            // hot-reload, so recycle it instead of silently dropping
            // control messages.
            activity(
                "daemon",
                `stale daemon detected (capabilities=${JSON.stringify(caps)}); recycling`,
            );
            await recycleDaemon();
            const respawned = await ensureDaemonRunning();
            if (!respawned) return false;
            return await ensureConnected();
        }
        // Daemon recorded but unreachable. Drop the stale bookkeeping so
        // the spawn path below can take over. On Windows this only
        // clears the PID file: the IPC address is a named pipe and
        // cannot be unlinked.
        try { unlinkSync(DAEMON_PID_FILE); } catch {}
        unlinkSocketPath();
    }
    if (daemonStopped) {
        activity("daemon", "spawn suppressed: daemonStopped=true (run 'opencode-rpc spawn')");
        return false;
    }
    const spawned = await ensureDaemonRunning();
    if (!spawned) return false;
    return await ensureConnected();
}

// Stop a daemon that predates a capability the plugin needs. Waits for
// the old process to actually exit before returning so its shutdown
// handler cannot remove the IPC address of the daemon we spawn next.
async function recycleDaemon() {
    disconnectFromDaemon();
    let pid = readDaemonPid();
    if (pid !== null) {
        try { process.kill(pid, "SIGTERM"); } catch {}
        const start = Date.now();
        while (Date.now() - start < 2000) {
            if (!isPidAlive(pid)) { pid = null; break; }
            await new Promise((r) => setTimeout(r, 50));
        }
        if (pid !== null) {
            try { process.kill(pid, "SIGKILL"); } catch {}
            await new Promise((r) => setTimeout(r, 150));
        }
    }
    try { unlinkSync(DAEMON_PID_FILE); } catch {}
    unlinkSocketPath();
}

// ─── Main Plugin ───────────────────────────────────────────────────────────

export const OpencodeRichPresence = async ({ client, directory }) => {
    if (!client) { log("No client"); return {}; }

    activity("load", `plugin loaded workdir=${directory || "(none)"}`);

    config = await loadConfig();

    const initialState = readState();
    presenceEnabled = initialState.presenceEnabled;
    daemonStopped = initialState.daemonStopped;
    activity(
        "config",
        `appId=${config.appId} key=${config.largeImageKey} currency=${config.currency}`,
    );
    activity("state", `presenceEnabled=${presenceEnabled} daemonStopped=${daemonStopped}`);

    loadFallbackLimits();

    const cfgPaths = [
        directory ? join(directory, "opencode.json") : null,
        directory ? join(directory, "opencode.jsonc") : null,
        join(OPENCODE_DIR, "opencode.json"),
        join(OPENCODE_DIR, "opencode.jsonc"),
    ].filter(Boolean);
    for (const p of cfgPaths) {
        if (!limitConfigPaths.includes(p)) limitConfigPaths.push(p);
    }
    for (const p of cfgPaths) { loadConfigLimits(p).catch(() => {}); }

    try { await mkdir(OPENCODE_DIR, { recursive: true }); } catch {}

    // Per-instance state files live in a subfolder so the config dir
    // listing stays readable. Migration + GC run once per OpenCode
    // session at init; never let them break the session.
    try {
        ensureStateDir();
        migrateLegacyStates();
        gcPresenceStates();
    } catch {}

    restoreFromServer(client, directory).catch(e => log(`Background restore error: ${e?.message || e}`));

    startPresence();

    scheduleWrite();

    const activityTimer = setInterval(() => {
        // Pick up on/off/kill/spawn toggles from another terminal without
        // requiring an OpenCode restart.
        const st = readState();
        presenceEnabled = st.presenceEnabled;
        daemonStopped = st.daemonStopped;
        checkAllSessionsActivity(client, directory).catch((e) => log(`Activity check failed: ${e?.message || e}`));
    }, REFRESH_INTERVAL);
    activityTimer.unref?.();

    const refreshTimer = setInterval(() => {
        const d = displayedSessionID ? sessions.get(displayedSessionID) : null;
        if (d && d.state !== STATE.WAITING) restoreSessionMessages(client, d.sessionID, directory).catch(() => {});
    }, REFRESH_INTERVAL);
    refreshTimer.unref?.();

    return {
        dispose: async () => {
            activity("load", "disposing (OpenCode shutting down)");
            clearInterval(refreshTimer);
            clearInterval(activityTimer);
            stopPresence();
        },

        "chat.message": async (input) => {
            try {
                const sid = input.sessionID;
                if (!sid) return;
                const s = ensureSession(sid);
                const agent = input.agent || s.agent;
                const modelRef = extractModelReference(input.model ?? s.model);
                const model = modelRef.id || s.model;
                const mode = input.agent || s.mode;
                s.agent = agent;
                if (input.model !== undefined && input.model !== null) applyModelEffort(s, input.model);
                s.model = model;
                s.mode = mode;
                assignModelLimit(s);
                s.lastActivity = Date.now();
                s.promptCount++;
                activity(
                    "event",
                    `chat.message sid=${sid.slice(-8)} agent=${agent} model=${model} mode=${mode}`,
                );
                if (model) {
                    activity("session", `sid=${sid.slice(-8)} model=${model} provider=${s.provider}`);
                }
                transitionTo(s, STATE.WORKING, "chat.message");
                const prev = displayedSessionID;
                updateDisplay();
                if (displayedSessionID !== prev) {
                    activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (chat.message)`);
                }
                // First-firing trigger: spawn the daemon on first
                // chat.message and connect. Subsequent fires reuse the
                // existing connection.
                await ensureDaemonAndConnect();
                scheduleWrite();
                restoreSessionMessages(client, sid, directory).catch(() => {});
            } catch (e) { log("chat.message error:", e?.message || e); }
        },

        event: async ({ event }) => {
            try {
                const et = event?.type;
                if (!et) return;

                if (et === "session.created" || et === "session.updated") {
                    const i = event.properties?.info;
                    if (!i?.id) return;
                    const s = ensureSession(i.id);
                    const created = i.time?.created;
                    if (created) s.startedAt = created;
                    s.lastActivity = Date.now();
                    activity(
                        "event",
                        `${et} sid=${i.id.slice(-8)} parent=${i.parentID?.slice(-8) || "(root)"}`,
                    );
                    const prev = displayedSessionID;
                    updateDisplay();
                    if (displayedSessionID !== prev) {
                        activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (${et})`);
                    }
                    scheduleWrite();
                    restoreSessionMessages(client, i.id, directory).catch(() => {});
                    return;
                }

                if (et === "session.deleted") {
                    const i = event.properties?.info;
                    const id = i?.id;
                    if (!id) return;
                    sessions.delete(id);
                    const idx = queue.indexOf(id);
                    if (idx !== -1) queue.splice(idx, 1);
                    activity("event", `session.deleted sid=${id.slice(-8)} (queue size ${queue.length})`);
                    activity("queue", `removed sid=${id.slice(-8)} (queue size ${queue.length})`);
                    const prev = displayedSessionID;
                    updateDisplay();
                    if (displayedSessionID !== prev) {
                        activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (session.deleted)`);
                    }
                    scheduleWrite();
                    return;
                }

                if (et === "session.status" || et === "session.idle") {
                    const sid = event.properties?.sessionID;
                    if (!sid) return;
                    const s = sessions.get(sid);
                    if (!s) return;
                    const st = event.properties?.status?.type ?? (et === "session.idle" ? "idle" : null);
                    s.lastActivity = Date.now();
                    activity("event", `${et} sid=${sid.slice(-8)} status=${st || "(none)"}`);
                    if ((st === "idle" || et === "session.idle") && s.state !== STATE.ASKING) {
                        transitionTo(s, STATE.WAITING, `${et} (idle)`);
                    } else if (st === "busy" && ![STATE.TYPING, STATE.THINKING, STATE.ASKING].includes(s.state)) {
                        transitionTo(s, STATE.WORKING, `${et} (busy)`);
                    }
                    const prev = displayedSessionID;
                    updateDisplay();
                    if (displayedSessionID !== prev) {
                        activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (${et})`);
                    }
                    scheduleWrite();
                    return;
                }

                if (et === "message.updated") {
                    const i = event.properties?.info;
                    if (!i || i.role !== "assistant") return;
                    const sid = i.sessionID;
                    if (!sid) return;
                    const s = ensureSession(sid);
                    const modelRef = modelReferenceFromInfo(i);
                    const model = extractModelReference(modelRef);
                    s.addOrUpdateMessage(
                        i.id,
                        i.cost,
                        i.tokens,
                        i.modelID ?? model.id,
                        i.providerID ?? model.providerID,
                        i.time?.completed,
                        i.time?.created,
                    );
                    if (model.id) applyModelEffort(s, modelRef, { preserveWhenMissing: true });
                    if (i.mode) s.mode = i.mode;
                    assignModelLimit(s);
                    s.lastActivity = Date.now();
                    activity(
                        "event",
                        `message.updated sid=${sid.slice(-8)} role=assistant completed=${!!i.time?.completed} cost=$${(i.cost || 0).toFixed(4)} model=${i.modelID || s.model}`,
                    );
                    if (i.cost > 0 || i.tokens) {
                        const ctxT = (i.tokens?.input || 0) + (i.tokens?.cache?.read || 0);
                        activity(
                            "stats",
                            `sid=${sid.slice(-8)} cost=$${s.cost.toFixed(4)} tokens.in=${i.tokens?.input || 0} tokens.out=${i.tokens?.output || 0} ctx=${ctxT} (${s.contextPercent.toFixed(1)}%)`,
                        );
                    }
                    if (i.time?.completed) {
                        transitionTo(s, STATE.WAITING, "message.updated completed");
                    }
                    const prev = displayedSessionID;
                    updateDisplay();
                    if (displayedSessionID !== prev) {
                        activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (message.updated)`);
                    }
                    scheduleWrite();
                    return;
                }

                if (et === "message.part.updated") {
                    const p = event.properties?.part;
                    if (!p) return;
                    const sid = p.sessionID;
                    if (!sid) return;
                    const s = sessions.get(sid);
                    if (!s) return;
                    s.lastActivity = Date.now();
                    let partDesc = p.type;
                    if (p.type === "text" && p.text) partDesc = `text(${p.text.length}b)`;
                    else if (p.type === "tool" && p.tool) partDesc = `tool(${p.tool})`;
                    activity("event", `message.part.updated sid=${sid.slice(-8)} type=${partDesc}`);
                    if (p.type === "reasoning") transitionTo(s, STATE.THINKING, "part: reasoning");
                    else if (p.type === "text" && s.state !== STATE.ASKING) transitionTo(s, STATE.TYPING, "part: text");
                    else if (p.type === "tool") transitionTo(s, STATE.WORKING, "part: tool");
                    else if (p.type === "step-finish" && p.tokens) {
                        const ctxT = (p.tokens.input || 0) + (p.tokens.cache?.read || 0);
                        if (ctxT > 0) {
                            s._latestContextTokens = ctxT;
                            activity("stats", `sid=${sid.slice(-8)} step-finish ctx=${ctxT} (${s.contextPercent.toFixed(1)}%)`);
                        }
                    }
                    const prev = displayedSessionID;
                    updateDisplay();
                    if (displayedSessionID !== prev) {
                        activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (message.part.updated)`);
                    }
                    scheduleWrite();
                    return;
                }

                if (et === "permission.asked") {
                    const sid = event.properties?.sessionID;
                    if (!sid) return;
                    const s = sessions.get(sid);
                    if (!s) return;
                    s.lastActivity = Date.now();
                    activity("event", `permission.asked sid=${sid.slice(-8)}`);
                    transitionTo(s, STATE.ASKING, "permission.asked");
                    const prev = displayedSessionID;
                    updateDisplay();
                    if (displayedSessionID !== prev) {
                        activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (permission.asked)`);
                    }
                    scheduleWrite();
                    return;
                }

                if (et === "permission.replied") {
                    const sid = event.properties?.sessionID;
                    if (!sid) return;
                    const s = sessions.get(sid);
                    if (!s) return;
                    s.lastActivity = Date.now();
                    const reply = event.properties?.response;
                    activity("event", `permission.replied sid=${sid.slice(-8)} response=${reply || "(none)"}`);
                    transitionTo(s, STATE.WORKING, "permission.replied");
                    const prev = displayedSessionID;
                    updateDisplay();
                    if (displayedSessionID !== prev) {
                        activity("display", `sid=${prev?.slice(-8) || "(none)"} -> sid=${displayedSessionID?.slice(-8) || "(none)"} (permission.replied)`);
                    }
                    scheduleWrite();
                    return;
                }
            } catch (e) { log("event error:", e?.message || e); }
        },
    };
};

export default OpencodeRichPresence;
