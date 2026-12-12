#!/usr/bin/env node
// Discord RPC daemon.
//
// Phase 2 of the v3 redesign. Holds a single Discord IPC connection
// for the whole machine. All OpenCode plugin instances connect to this
// daemon via local socket, send their session state, and the daemon
// renders + pushes to Discord. When the last OpenCode instance
// disposes, the daemon clears presence and exits.
//
// Why a daemon (not per-session worker like v2.x):
//   - Discord IPC allows only one connection per App ID. Per-session
//     workers force a reconnect on every leadership handoff (1-3s of
//     "display gone"). The daemon keeps one connection forever and
//     pushes state updates in place via SET_ACTIVITY.
//   - The user does not have to manually restart anything when
//     switching OpenCode windows; the same Discord connection just
//     keeps showing the most-recently-active session.
//
// Lifecycle:
//   - Spawned by the first OpenCode plugin instance that fires a
//     chat.message event (the user picked this trigger; spawning on
//     OpenCode launch would over-eagerly start Discord when most
//     launches don't need it).
//   - Listens on ~/.config/opencode/.opencode-rich-presence.sock
//     (Unix domain socket on Linux/macOS).
//   - Connects to Discord IPC at startup. Reconnects with backoff if
//     the Discord side drops the socket mid-session.
//   - Tracks connected plugin instances by PID. Receives state from
//     each. Picks the global most-recently-active session across all
//     instances for display.
//   - Exits when the last instance sends "goodbye" (clears Discord
//     presence first so Discord does not show stale activity).
//
// IPC protocol (newline-delimited JSON over the local socket):
//   Plugin -> Daemon:
//     {"type": "hello", "pid": 12345}
//         Register a new OpenCode instance.
//     {"type": "state", "pid": 12345, "session": {...}, "config": {...}}
//         Update this instance's session state. The daemon picks the
//         global most-recently-active session across all instances.
//     {"type": "goodbye", "pid": 12345}
//         Unregister. Daemon may exit if this was the last instance.
//   Daemon -> Plugin:
//     {"type": "ack"}
//         Acknowledgement (always sent in response to client messages).
//     {"type": "discord-state", "connected": true|false, "error": "..."}
//         Status of the Discord IPC connection. Sent on change.
//     {"type": "log", "level": "info|warn|error", "msg": "..."}
//         Daemon log lines for the plugin to forward to the user's
//         activity log.
//
// Discord-side behavior:
//   - SET_ACTIVITY is fire-and-forget. The daemon does not wait for
//     the response; missing one update is harmless (the next state
//     change will land).
//   - Throttled to at most one SET_ACTIVITY per DISCORD_PUSH_INTERVAL_MS
//     to respect Discord's 5-updates-per-20-seconds rate limit.
//   - Reconnect to Discord only on socket death. Backoff: 5s -> 30s cap.

import net from "node:net";
import { unlinkSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { appendFileSync } from "node:fs";
import {
    DAEMON_SOCKET,
    DAEMON_PID_FILE,
    OPENCODE_DIR,
    CONFIG_PATH,
    DEBUG_LOG,
    ACTIVITY_LOG,
} from "../shared/paths.js";
import { DiscordIPC } from "./discord-ipc.mjs";
import { retryClearActivity } from "./clear-presence.mjs";
import { readState } from "../shared/presence-state.js";
import { noteActivityBytes } from "../shared/logger.js";
import { isPidAlive, unlinkSocketPath } from "../shared/daemon-liveness.js";

const CONNECT_TIMEOUT_MS = 30000;
// Initial backoff after Discord IPC socket death. Grows exponentially
// up to MAX_RECONNECT_BACKOFF_MS. Discord silently blocks new
// connections from the same App ID after rapid disconnect/reconnect
// cycles, so we wait a while between attempts.
const INITIAL_RECONNECT_BACKOFF_MS = 5000;
const MAX_RECONNECT_BACKOFF_MS = 30000;
// Minimum interval between SET_ACTIVITY pushes. Discord limits to 5
// updates per 20 seconds; we throttle to once per 4s to stay safely
// under that.
const DISCORD_PUSH_INTERVAL_MS = 4000;
// Client messages are tiny JSON objects (hello/state/goodbye). Keep a
// generous per-line cap so a malformed local client cannot grow the daemon's
// buffer indefinitely by writing a huge line without a newline.
const MAX_CLIENT_LINE_BYTES = 1024 * 1024;
// The daemon stays alive indefinitely after the last client
// disconnects. It only exits when explicitly signaled (SIGINT/SIGTERM,
// sent by `opencode-rpc restart` or a manual kill). The rationale:
// every daemon exit requires a Discord reconnect, which can hit
// Discord's App-ID cooldown window. If the cooldown blocks the next
// push, the user's display stays blank until they run
// `opencode-rpc restart` again. Keeping the daemon alive avoids the
// reconnect entirely; new OpenCode instances connect to the existing
// daemon and reuse its Discord connection. When the last instance
// disconnects, the daemon sends clearActivity so Discord hides the
// stale presence; when a new instance fires, the daemon immediately
// pushes the new state without needing to re-handshake with Discord.
// Resource cost: ~30MB RAM, ~0% CPU when idle.

// ─── State ────────────────────────────────────────────────────────────────

let appId = null;
let discordClient = null;
let discordConnected = false;
let lastPushAt = 0;
let reconnectBackoffMs = INITIAL_RECONNECT_BACKOFF_MS;
let reconnectTimer = null;
let disposed = false;
// Pending delayed push to guarantee the final state lands on Discord
// even when rapid state changes (e.g. fast AI responses) hit the
// throttle window. Set when a push is throttled, fired after the
// throttle expires, and re-armed if a newer state arrives before it
// fires (we always push the LATEST state, not a stale intermediate).
let finalStateTimer = null;
// Hash of the payload currently displayed on Discord, used to decide
// whether the throttled delayed push would actually change anything.
// Without this, a delayed push could repeat the same Typing payload
// many times even after the user has fired another message.
let lastPushedFingerprint = null;
// Presence enabled flag, mirrored from the on-disk state marker
// (.opencode-rich-presence.state.json) written by `opencode-rpc on/off`.
// When false the daemon stops pushing and clears the current activity,
// but stays alive so `on` is instant (no Discord reconnect, which can
// hit Discord's App-ID cooldown window).
let enabled = true;
// Timestamp of the last clearActivity. Discord silently drops
// SET_ACTIVITY sent within ~1-2s of a clearActivity on the same IPC
// connection (same reason documented on the hello handler). When `on`
// arrives right after `off`, the first push is delayed past that window
// so it is not lost.
let lastClearAt = 0;
const CLEAR_SET_ACTIVITY_GUARD_MS = 1500;
// Abrupt client exits (Desktop quit, crash, SIGKILL) close the IPC socket
// without sending "goodbye", so the goodbye handler never clears Discord.
// Debounce a clear on socket close instead. The delay absorbs a transient
// reconnect (for example a location reload), and hello() cancels it.
let idleClearTimer = null;
const IDLE_CLEAR_DELAY_MS = 3000;
// Capabilities advertised to clients in the hello ack. The plugin
// compares this list against what it needs and recycles a daemon that
// predates a feature (Node does not hot-reload a running process, so a
// daemon started before `set-enabled` existed silently ignores that
// message and the user sees `off`/`on` do nothing).
const DAEMON_CAPABILITIES = ["set-enabled"];

// Map of pid -> { lastSeen, sessionInfo, rendered }
// sessionInfo is the minimal {sessionID, state, lastActivity} the
// plugin sends. rendered is the pre-rendered presence payload the
// plugin sent. The daemon picks the global most-recently-active.
const instances = new Map();
// The instance whose rendered payload is currently on Discord.
let displayedPid = null;

// ─── Logging ──────────────────────────────────────────────────────────────

function logToFile(...args) {
    const line = `[daemon ${process.pid}] ${args.join(" ")}`;
    try { appendFileSync(DEBUG_LOG, line + "\n"); } catch {}
    try {
        const activityLine = `[${new Date().toISOString().replace("T", " ").replace("Z", "")}] [pid ${process.pid}] [daemon] ${args.join(" ")}\n`;
        appendFileSync(ACTIVITY_LOG, activityLine);
        // The daemon appends directly, bypassing logger.activity(), so
        // feed the same counter that drives size-based rotation.
        noteActivityBytes(Buffer.byteLength(activityLine));
    } catch {}
    // stderr is piped to the parent plugin process (see daemon-spawner.js
    // `stdio: ["ignore", "ignore", "pipe"]`). When the parent opencode
    // process exits, the pipe closes. Writing to a closed pipe throws
    // EPIPE on Linux. EPIPE was propagating as an uncaughtException
    // and terminating the daemon with code=1, which made the next
    // opencode launch spawn a fresh daemon instead of reusing the
    // existing one. Catch EPIPE explicitly so the daemon stays alive
    // even if its stderr pipe is closed.
    try { process.stderr.write(line + "\n"); } catch (e) {
        if (e?.code !== "EPIPE") {
            // Re-throw unexpected errors so the uncaughtException
            // handler still logs them.
            throw e;
        }
    }
}

// ─── Discord lifecycle ────────────────────────────────────────────────────

async function loadAppId() {
    if (process.env.DISCORD_APP_ID) return process.env.DISCORD_APP_ID;
    if (!existsSync(CONFIG_PATH)) {
        throw new Error(`No Discord App ID. Set DISCORD_APP_ID or create ${CONFIG_PATH}`);
    }
    try {
        const cfg = JSON.parse(readFileSync(CONFIG_PATH, "utf-8"));
        if (cfg.discordAppId) return cfg.discordAppId;
    } catch (e) {
        throw new Error(`Could not parse ${CONFIG_PATH}: ${e?.message || e}`);
    }
    throw new Error(`No discordAppId in ${CONFIG_PATH}`);
}

async function connectDiscord() {
    if (disposed) return;
    if (discordConnected) return;
    try {
        if (!appId) appId = await loadAppId();
        if (!discordClient) {
            discordClient = new DiscordIPC({ clientId: appId, timeoutMs: CONNECT_TIMEOUT_MS });
            discordClient.onDisconnected((reason) => {
                logToFile(`Discord IPC disconnected: ${reason}`);
                discordConnected = false;
                broadcastDiscordState();
                scheduleReconnect();
            });
        }
        await discordClient.connect();
        discordConnected = true;
        reconnectBackoffMs = INITIAL_RECONNECT_BACKOFF_MS;
        logToFile(`Discord connected (appId=${appId})`);
        broadcastDiscordState();
        // Push current state immediately after reconnect.
        pushCurrentPresence().catch((e) => {
            logToFile(`post-connect push failed: ${e?.message || e}`);
        });
    } catch (e) {
        logToFile(`Discord connect failed: ${e?.message || e}`);
        discordConnected = false;
        broadcastDiscordState();
        scheduleReconnect();
    }
}

// Note: a previous version of this daemon ran a periodic PING-based
// health check that triggered reconnect after 30s without a PONG.
// That turned out to be too aggressive: Discord does not reliably
// reply to PING (or the reply is dropped at the OS layer), so the
// daemon was reconnecting every ~20-30s and clearing the display each
// time. We now trust write errors on the IPC socket to surface a
// real disconnect (the _sendFrame write callback invokes
// _markDisconnected, which calls our disconnected handler). The
// remaining risk: a "silently-dead" socket where writes buffer
// forever. In practice Discord does surface close/error quickly when
// the IPC socket dies, and the write-error fallback covers the rest.

function scheduleReconnect() {
    if (reconnectTimer || disposed) return;
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectDiscord();
    }, reconnectBackoffMs);
    if (reconnectTimer.unref) reconnectTimer.unref();
    // Grow backoff for next time, capped.
    reconnectBackoffMs = Math.min(MAX_RECONNECT_BACKOFF_MS, Math.floor(reconnectBackoffMs * 1.5));
    logToFile(`Reconnect in ${reconnectBackoffMs}ms`);
}

async function disconnectDiscord() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (discordClient) {
        try { await discordClient.disconnect(); } catch {}
    }
    discordConnected = false;
}

// ─── State selection + push ───────────────────────────────────────────────

// Pick the global most-recently-active instance. "Active" = the
// instance's session state !== "Waiting for command". If no active
// instance exists, fall back to the most-recently-updated instance
// overall (idle display).
function pickDisplayedInstance() {
    let bestActive = null;
    let bestActiveActivity = -Infinity;
    let bestAny = null;
    let bestAnyActivity = -Infinity;
    for (const [pid, inst] of instances.entries()) {
        if (!inst.sessionInfo) continue;
        const activity = inst.sessionInfo.lastActivity || 0;
        const isActive = inst.sessionInfo.state && inst.sessionInfo.state !== "Waiting for command";
        if (isActive && activity > bestActiveActivity) {
            bestActiveActivity = activity;
            bestActive = pid;
        }
        if (activity > bestAnyActivity) {
            bestAnyActivity = activity;
            bestAny = pid;
        }
    }
    return { active: bestActive, any: bestAny };
}

// Compute a stable fingerprint for the rendered payload. Used to
// decide whether a delayed push would actually change what Discord
// shows. We compare by details + state text (the user-visible
// fields); largeImage/smallImage changes alone are not interesting.
function fingerprintRendered(r) {
    if (!r) return null;
    return `${r.details || ""}||${r.state || ""}`;
}

async function pushCurrentPresence() {
    // Presence disabled via `opencode-rpc off`: nothing should reach
    // Discord. The daemon keeps running so `on` resumes instantly.
    if (!enabled) return;
    const picked = pickDisplayedInstance();
    const chosenPid = picked.active || picked.any;
    if (!chosenPid) return;
    const inst = instances.get(chosenPid);
    if (!inst || !inst.rendered) return;

    const sid = inst.sessionInfo?.sessionID ? inst.sessionInfo.sessionID.slice(-8) : "?";

    // Compute the fingerprint of what we WOULD push now. If it
    // matches what is already on Discord, skip entirely (no point
    // pushing the same text again even when the throttle has
    // expired).
    const fp = fingerprintRendered(inst.rendered);
    if (fp && fp === lastPushedFingerprint) return;

    // Reset the throttle when the displayed instance changes (user
    // switched terminals, or initial display). The 4s throttle is to
    // prevent flooding when a single instance fires many events in
    // quick succession; it should NOT delay a legitimate switch.
    if (chosenPid !== displayedPid) {
        lastPushAt = 0;
    }
    const now = Date.now();
    if (now - lastPushAt < DISCORD_PUSH_INTERVAL_MS) {
        // Throttled. Schedule a delayed push for the LATEST state
        // (we re-arm the timer so a stale intermediate never lands).
        // Without this, a fast AI response leaves Discord stuck on
        // Typing because the WAITING push never lands within the
        // 4s throttle window.
        scheduleFinalStatePush();
        return;
    }
    lastPushAt = now;

    // Log the push decision regardless of Discord availability. Tests
    // in CI (where Discord Desktop is not installed) rely on this
    // line to verify the daemon's push logic without requiring a
    // real Discord IPC socket. The `discord=` suffix tells the reader
    // whether the SET_ACTIVITY call will actually fire. Production
    // users who see `discord=disconnected` in the log can debug
    // "why isn't my Discord updating?" without inspecting the
    // daemon process directly.
    logToFile(
        `push pid=${chosenPid} sid=${sid} ` +
        `details="${inst.rendered.details || ""}" ` +
        `state="${inst.rendered.state || ""}" ` +
        `discord=${discordConnected ? "connected" : "disconnected"}`,
    );

    // If Discord is not connected, stop here after recording the
    // intent. We still update lastPushAt and displayedPid so the
    // throttle and "switched instance" logic continue to work even
    // in environments without Discord (CI, dev). Only the actual
    // Discord SET_ACTIVITY call and lastPushedFingerprint are
    // deferred until reconnect.
    lastPushAt = now;
    displayedPid = chosenPid;
    if (!discordConnected || !discordClient) return;

    try {
        await discordClient.setActivity(inst.rendered);
        lastPushedFingerprint = fp;
        // A successful push satisfies any pending delayed push.
        if (finalStateTimer) {
            clearTimeout(finalStateTimer);
            finalStateTimer = null;
        }
    } catch (e) {
        logToFile(`setActivity failed: ${e?.message || e}`);
    }
}

// Schedule a delayed push that fires after the throttle window
// expires. The push will run pushCurrentPresence again, which will
// re-evaluate the latest state. If the state has not changed in the
// meantime (fingerprint matches lastPushedFingerprint), the push is
// skipped. If the displayed instance changed, the throttle is reset
// and the push fires immediately.
function scheduleFinalStatePush() {
    if (finalStateTimer) clearTimeout(finalStateTimer);
    const wait = DISCORD_PUSH_INTERVAL_MS - (Date.now() - lastPushAt);
    finalStateTimer = setTimeout(() => {
        finalStateTimer = null;
        // Wrap in catch so a rejection here becomes an unhandled
        // rejection (which would terminate the process on Node 15+
        // with the default --unhandled-rejections=throw policy).
        pushCurrentPresence().catch((e) => {
            logToFile(`scheduleFinalStatePush push failed: ${e?.message || e}`);
        });
    }, Math.max(50, wait));
    if (finalStateTimer.unref) finalStateTimer.unref();
}

function cancelIdleClear() {
    if (!idleClearTimer) return;
    clearTimeout(idleClearTimer);
    idleClearTimer = null;
}

// Clear the displayed presence when the last plugin process is gone.
// A socket close also happens on a transient reconnect while the plugin
// process stays alive, so only clear when that pid no longer exists (or
// when a new client has not reconnected during the debounce window).
function scheduleIdleClear(pid) {
    if (clients.size > 0) return;
    cancelIdleClear();
    idleClearTimer = setTimeout(() => {
        idleClearTimer = null;
        if (clients.size > 0) return;
        if (pid !== null && isPidAlive(pid)) {
            // The socket can close before the process exits. There will be
            // no second close event, so keep polling until the PID is gone.
            logToFile(`client pid=${pid} disconnected but process is alive; keeping presence and rechecking`);
            scheduleIdleClear(pid);
            return;
        }
        logToFile("last client process exited; clearing Discord presence (daemon stays alive)");
        clearPresence().catch((e) => {
            logToFile(`idle clearPresence failed: ${e?.message || e}`);
        });
    }, IDLE_CLEAR_DELAY_MS);
    idleClearTimer.unref?.();
}

async function clearPresence() {
    if (!discordConnected || !discordClient) {
        // No Discord to clear. Log the intent for observability so
        // tests in CI / dev environments without Discord can verify
        // the daemon processed the all-instances-disconnected
        // event. Without this, the test would falsely fail because
        // there is no log line at all.
        logToFile("clearActivity skipped: discord not connected");
        return;
    }
    // clearActivity() resolves false when the frame was not written (the
    // socket is dead). It does not throw, so the result must be checked or
    // "sent" would be logged for a clear that never left the daemon. The
    // retry policy is bounded on purpose. A dropped socket still belongs to
    // the reconnect path.
    await retryClearActivity({
        clearActivity: () => discordClient.clearActivity(),
        canRetry: () => Boolean(discordConnected && discordClient),
        onAttempt: ({ attempt, attempts, sent, error }) => {
            if (error) {
                logToFile(`clearActivity failed (attempt ${attempt}/${attempts}): ${error?.message || error}`);
            }
            if (sent) {
                logToFile(attempt === 1 ? "clearActivity sent" : `clearActivity sent (attempt ${attempt})`);
            } else {
                logToFile(`clearActivity not written (attempt ${attempt}/${attempts})`);
            }
        },
    });
}

// ─── Local socket server ──────────────────────────────────────────────────

let server = null;
const clients = new Map(); // pid -> socket

function broadcast(msg) {
    const line = JSON.stringify(msg) + "\n";
    for (const sock of clients.values()) {
        try { sock.write(line); } catch {}
    }
}

function broadcastDiscordState() {
    broadcast({ type: "discord-state", connected: discordConnected });
}

function closeOversizedClient(sock, length) {
    logToFile(`client message too large (${length} bytes); closing connection`);
    try { sock.end(); } catch {}
    try { sock.destroy(); } catch {}
}

function handleClientMessage(msg, sock) {
    if (!msg || typeof msg !== "object") return;
    const pid = msg.pid;

    switch (msg.type) {
        case "hello":
            cancelIdleClear();
            clients.set(pid, sock);
            instances.set(pid, { lastSeen: Date.now(), sessionInfo: null, rendered: null });
            // The daemon stays alive across all-exit, so a new
            // instance connecting here just resumes on the existing
            // Discord connection. No exit-cancel needed (the daemon
            // does not auto-exit anymore).
            logToFile(`instance registered: pid=${pid}`);
            try {
                sock.write(
                    JSON.stringify({ type: "ack", capabilities: DAEMON_CAPABILITIES }) + "\n",
                );
            } catch {}
            broadcastDiscordState();
            // Reset the fingerprint so the new instance's first
            // setActivity actually fires (the fingerprint might
            // match the last clearActivity-driven push from a prior
            // session, otherwise the first push would be deduped).
            //
            // We deliberately do NOT send a refresh clearActivity
            // here. Earlier versions did (commit 0b73f42, then
            // refined in aedfa2d to skip within 60s) but Discord
            // silently drops SET_ACTIVITY sent within ~1-2s of
            // clearActivity on the same IPC connection. Sending
            // both back-to-back causes the first SET_ACTIVITY after
            // reopening opencode to be dropped, leaving the display
            // blank until a second instance fires.
            //
            // If Discord ever gets stuck after a very long idle
            // (genuine stale display, App-ID rate-limit survival
            // longer than the daemon's lifetime), the user can run
            // `opencode-rpc restart` to force a fresh daemon and a
            // fresh Discord handshake. That recovery path is rarer
            // than the false-positive refresh-drop bug, so we trade
            // it for the simpler, reliable behavior.
            lastPushedFingerprint = null;
            break;

        case "state": {
            const inst = instances.get(pid);
            if (!inst) {
                logToFile(`state from unknown pid ${pid}, dropping`);
                return;
            }
            inst.lastSeen = Date.now();
            if (!msg.rendered) {
                // The plugin has no displayed session (its last session was
                // deleted). Drop this instance from the picker. If no other
                // instance is showing anything, clear the Discord activity
                // instead of leaving the last payload on screen. No
                // reconnect: clearActivity uses the existing IPC connection.
                inst.sessionInfo = null;
                inst.rendered = null;
                const anyLeft = [...instances.values()].some((other) => other.rendered);
                logToFile(`state pid=${pid} holds=no holders_left=${[...instances.values()].filter((o) => o.rendered).length} clear=${anyLeft ? "no" : "yes"}`);
                if (!anyLeft) {
                    lastPushedFingerprint = null;
                    displayedPid = null;
                    clearPresence().catch((e) => {
                        logToFile(`clearPresence (no session) failed: ${e?.message || e}`);
                    });
                    logToFile(`instance pid=${pid} has no session; cleared Discord presence`);
                } else {
                    pushCurrentPresence().catch((e) => {
                        logToFile(`state push failed: ${e?.message || e}`);
                    });
                }
                try { sock.write(JSON.stringify({ type: "ack" }) + "\n"); } catch {}
                break;
            }
            inst.sessionInfo = msg.session || inst.sessionInfo;
            inst.rendered = msg.rendered;
            // Diagnostic: which instances hold a payload after this update.
            logToFile(`state pid=${pid} holds=yes holders=${[...instances.values()].filter((o) => o.rendered).length}`);
            // Re-push if the picked session might have changed. Throttling
            // inside pushCurrentPresence prevents flooding. Wrap in
            // .catch so a rejection does not become an unhandled
            // rejection (which would terminate the process on Node
            // 15+ with --unhandled-rejections=throw).
            pushCurrentPresence().catch((e) => {
                logToFile(`state push failed: ${e?.message || e}`);
            });
            try { sock.write(JSON.stringify({ type: "ack" }) + "\n"); } catch {}
            break;
        }

        case "goodbye":
            cancelIdleClear();
            logToFile(`instance goodbye: pid=${pid}`);
            instances.delete(pid);
            clients.delete(pid);
            try { sock.end(); } catch {}
            // If this was the instance whose payload is currently
            // on Discord, reset the fingerprint so the next push
            // (for whichever instance takes over) is not skipped as
            // a duplicate.
            if (displayedPid === pid) {
                displayedPid = null;
                lastPushedFingerprint = null;
            }
            pushCurrentPresence().catch((e) => {
                logToFile(`goodbye push failed: ${e?.message || e}`);
            });
            if (instances.size === 0) {
                // Last instance just disconnected. Hide the display
                // (clearActivity) so Discord does not show a stale
                // presence while we wait for a new instance. The
                // daemon itself STAYS ALIVE so a subsequent OpenCode
                // launch does not require a Discord reconnect (which
                // can hit Discord's App-ID cooldown window). The next
                // instance's hello + state immediately resumes pushing
                // on the existing Discord connection.
                logToFile("all instances disconnected; clearing Discord presence (daemon stays alive)");
                clearPresence().catch((e) => {
                    logToFile(`goodbye clearPresence failed: ${e?.message || e}`);
                });
            }
            break;

        case "set-enabled": {
            // Runtime toggle from `opencode-rpc on/off`. No daemon
            // restart, no Discord reconnect: just gate the push path.
            const next = msg.enabled === true;
            logToFile(`set-enabled: ${next}`);
            enabled = next;
            if (!next) {
                lastClearAt = Date.now();
                clearPresence().catch((e) => {
                    logToFile(`set-enabled clearPresence failed: ${e?.message || e}`);
                });
            } else {
                // Reset the fingerprint so the first push after re-enable
                // is not deduped against the pre-off payload.
                lastPushedFingerprint = null;
                const wait = CLEAR_SET_ACTIVITY_GUARD_MS - (Date.now() - lastClearAt);
                if (wait > 0) {
                    // Recent clearActivity: wait out Discord's silent
                    // drop window before pushing.
                    setTimeout(() => {
                        pushCurrentPresence().catch((e) => {
                            logToFile(`set-enabled delayed push failed: ${e?.message || e}`);
                        });
                    }, wait).unref?.();
                } else {
                    pushCurrentPresence().catch((e) => {
                        logToFile(`set-enabled push failed: ${e?.message || e}`);
                    });
                }
            }
            try { sock.write(JSON.stringify({ type: "ack" }) + "\n"); } catch {}
            break;
        }

        default:
            logToFile(`unknown message type: ${msg.type}`);
    }
}

// scheduleExit was removed: the daemon now stays alive after the
// last client disconnects. See EXIT_GRACE_MS comment above for
// rationale. If you ever want the old behavior back, reintroduce
// this function and call it from the goodbye handler when
// instances.size === 0.

async function startServer() {
    // We already passed the singleton guard in main(), so no live
    // daemon is holding this address. On POSIX that means a stale socket
    // file from a previous crash, which is safe to remove. On Windows
    // the address is a named pipe, not a file: the pipe namespace entry
    // belongs to the owning process and vanishes when it exits, so there
    // is nothing to unlink and attempting it only throws. Either way the
    // listen-retry loop below covers a leftover TIME_WAIT socket.
    unlinkSocketPath();
    server = net.createServer((sock) => {
        let buf = "";
        sock.setEncoding("utf-8");
        sock.on("data", (chunk) => {
            buf += chunk;
            let idx;
            while ((idx = buf.indexOf("\n")) !== -1) {
                const line = buf.slice(0, idx);
                buf = buf.slice(idx + 1);
                if (!line.trim()) continue;
                const lineBytes = Buffer.byteLength(line, "utf-8");
                if (lineBytes > MAX_CLIENT_LINE_BYTES) {
                    closeOversizedClient(sock, lineBytes);
                    return;
                }
                try {
                    const msg = JSON.parse(line);
                    handleClientMessage(msg, sock);
                } catch (e) {
                    logToFile(`parse error: ${e?.message || e}`);
                }
            }
            const bufferedBytes = Buffer.byteLength(buf, "utf-8");
            if (bufferedBytes > MAX_CLIENT_LINE_BYTES) {
                closeOversizedClient(sock, bufferedBytes);
            }
        });
        sock.on("close", () => {
            // Find the pid this socket belonged to and remove it.
            // Note: we do NOT call scheduleExit here. The daemon stays
            // alive after the last client disconnects so a subsequent
            // OpenCode launch can reuse the existing Discord
            // connection. scheduleExit was removed in this commit;
            // see the EXIT_GRACE_MS comment for rationale.
            for (const [pid, s] of clients.entries()) {
                if (s === sock) {
                    clients.delete(pid);
                    instances.delete(pid);
                    logToFile(`client disconnected: pid=${pid}`);
                    // The plugin's normal shutdown sends "goodbye" and
                    // clears immediately. An abrupt exit only closes the
                    // socket, so arrange the clear here too.
                    scheduleIdleClear(pid);
                    break;
                }
            }
        });
        sock.on("error", (e) => {
            logToFile(`client socket error: ${e?.message || e}`);
        });
    });
    // Retry listen() until the socket actually binds. The OS can hold a
    // recently-closed Unix socket in TIME_WAIT for several seconds; if
    // we get EADDRINUSE during that window the plugin would otherwise
    // see no daemon (because we exited) and have to wait for the next
    // spawn attempt. We retry instead so the new daemon becomes
    // available immediately. Also handles the concurrent-spawn race
    // where a second spawn grabs EADDRINUSE while the first daemon is
    // still binding.
    const start = Date.now();
    const maxWaitMs = 15000;
    let attempt = 0;
    while (!disposed && Date.now() - start < maxWaitMs) {
        attempt++;
        try {
            await new Promise((resolve, reject) => {
                const onError = (err) => {
                    server.removeListener("listening", onListening);
                    reject(err);
                };
                const onListening = () => {
                    server.removeListener("error", onError);
                    resolve();
                };
                server.once("error", onError);
                server.once("listening", onListening);
                try {
                    server.listen(DAEMON_SOCKET);
                } catch (e) {
                    server.removeListener("error", onError);
                    server.removeListener("listening", onListening);
                    reject(e);
                }
            });
            logToFile(`listening on ${DAEMON_SOCKET} (after ${attempt} attempt(s))`);
            return;
        } catch (e) {
            if (e?.code === "EADDRINUSE") {
                logToFile(`EADDRINUSE on listen (attempt ${attempt}); retrying in 500ms`);
                await new Promise((r) => setTimeout(r, 500));
                continue;
            }
            // Unrecoverable: surface the error so main() exits and the
            // plugin can respawn a fresh daemon.
            throw e;
        }
    }
    throw new Error(`failed to bind ${DAEMON_SOCKET} after ${maxWaitMs}ms`);
}

// ─── Lifecycle ────────────────────────────────────────────────────────────

async function shutdown() {
    if (disposed) return;
    disposed = true;
    logToFile("shutting down");
    if (finalStateTimer) { clearTimeout(finalStateTimer); finalStateTimer = null; }
    if (instances.size === 0) {
        await clearPresence();
    }
    await disconnectDiscord();
    if (server) {
        for (const sock of clients.values()) {
            try { sock.end(); } catch {}
        }
        await new Promise((r) => server.close(() => r()));
    }
    unlinkSocketPath();
    try { unlinkSync(DAEMON_PID_FILE); } catch {}
    process.exit(0);
}

process.on("SIGINT", () => { logToFile("SIGINT"); shutdown(); });
process.on("SIGTERM", () => { logToFile("SIGTERM"); shutdown(); });

// Diagnostic handlers. The daemon has been observed to die silently
// (process gone, no SIGINT/SIGTERM log, no stderr output) right after
// processing a `hello` from a new client. The most likely cause on
// Node 24.x is an unhandled promise rejection terminating the process
// (Node 15+ defaults to --unhandled-rejections=throw). These handlers
// log every abnormal exit path so the next reproduction has a trail.
process.on("uncaughtException", (e) => {
    try { logToFile(`uncaughtException: ${e?.stack || e?.message || e}`); } catch {}
    // Best-effort cleanup. Do NOT call shutdown() here because we may
    // be in an unstable state. Exit non-zero so the next plugin
    // chat.message spawns a fresh daemon.
    process.exit(1);
});
process.on("unhandledRejection", (reason) => {
    try { logToFile(`unhandledRejection: ${reason?.stack || reason?.message || reason}`); } catch {}
    // Same policy: log and exit non-zero. Keep the daemon alive is
    // risky when we do not know what state it is in.
    process.exit(1);
});
process.on("beforeExit", (code) => {
    try { logToFile(`beforeExit code=${code} (event loop drained)`); } catch {}
});
process.on("exit", (code) => {
    // Synchronous-only. appendFileSync is sync so this is safe.
    try {
        appendFileSync(ACTIVITY_LOG,
            `[${new Date().toISOString().replace("T", " ").replace("Z", "")}] [pid ${process.pid}] [daemon] exit code=${code}\n`);
    } catch {}
});

async function main() {
    try { await mkdirOpencodeDir(); } catch {}
    logToFile(`daemon starting (pid ${process.pid})`);

    // Singleton guard: the daemon holds the single Discord IPC
    // connection and every plugin client is attached to it. A second
    // daemon that unlinks the socket path would orphan the first
    // daemon's listener, and its own Discord IPC connect would race
    // the first daemon's connection. The result was that off/on
    // control messages landed on the new daemon while pushes kept
    // flowing through the old one, so presence looked hung until the
    // plugin was restarted. Bail out if another daemon is alive; only
    // clean up when the recorded PID is stale.
    if (existsSync(DAEMON_PID_FILE)) {
        let existingPid = 0;
        try {
            existingPid = parseInt(readFileSync(DAEMON_PID_FILE, "utf-8").trim(), 10);
        } catch {}
        if (existingPid > 0 && existingPid !== process.pid) {
            if (isPidAlive(existingPid)) {
                logToFile(`another daemon is alive (pid ${existingPid}); exiting without touching the socket`);
                process.exit(0);
            }
            logToFile(`stale PID file (pid ${existingPid} not running); taking over`);
        }
    }

    // Bootstrap the enabled flag from the state marker so a daemon
    // started while presence is off does not push anything.
    const st = readState();
    enabled = st.presenceEnabled;
    logToFile(`presence enabled=${enabled} (state marker)`);
    writeFileSync(DAEMON_PID_FILE, String(process.pid));
    await startServer();
    await connectDiscord();
}

async function mkdirOpencodeDir() {
    const { mkdir } = await import("node:fs/promises");
    try { await mkdir(OPENCODE_DIR, { recursive: true }); } catch {}
}

main().catch((e) => {
    logToFile(`fatal: ${e?.message || e}`);
    process.exit(1);
});
