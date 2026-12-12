// Local presence renderer + daemon client wrapper.
//
// Phase 2 architecture:
//   1. Plugin renders presence payload locally (uses template engine)
//   2. Plugin sends the RENDERED payload + session metadata to daemon
//   3. Daemon picks the global most-recently-active rendered payload
//      across all connected OpenCode instances
//   4. Daemon pushes the picked payload to Discord via the single
//      persistent IPC connection it holds
//
// Why the plugin renders, not the daemon:
//   - JSON serialization over the local socket loses class methods
//     and getters on the SessionState. If the daemon received the
//     raw session object, getTemplateVars() would break on the
//     deserialized object (cost/contextTokens getters are gone).
//   - The plugin already renders the payload for the activity log,
//     so doing it once and shipping the rendered result is natural.
//   - The daemon stays simple: it picks a payload, pushes it. No
//     template knowledge, no config knowledge (the plugin sends its
//     own config-derived render).

import { activity } from "../shared/logger.js";
import {
    truncate,
    renderTemplate,
    getTemplateVars,
    chooseTemplates,
    selectIdleTemplates,
} from "./template-engine.js";
import { DaemonClient } from "./daemon-client.js";

// Render the presence payload that the daemon WILL push to Discord
// for the given session. Returns { details, state, largeImageKey,
// largeImageText, smallImageText } or null when nothing should
// display.
//
// Every render is logged with both the source template and the
// resolved output so the user can verify what we sent to the daemon,
// unless the caller opts out for dedup purposes (see pushFingerprint):
// `options.onTemplateLog` receives the log message instead of writing
// it, and `options.logTemplate === false` drops it entirely. push()
// uses the callback form so it can render silently, fingerprint the
// result, and only emit the template line when the payload actually
// changed; the 5s periodic push and repeated SDK events otherwise
// produced identical log lines indefinitely.
export function renderPresence(session, config, options = {}) {
    if (!config) return null;
    // A session in "Waiting for command" is NOT idle: it is a real
    // session that just finished generating, and it carries real
    // accumulated cost/tokens that must still be displayed. Only a
    // missing session (queue empty, nothing displayed) uses the idle
    // template set. Routing WAITING through chooseTemplates makes
    // byState["Waiting for command"] (e.g. "Completed!" text + dynamic
    // {costCompact}) actually take effect instead of being shadowed by
    // the hardcoded idle template.
    const isIdle = !session;
    const tmpls = isIdle
        ? selectIdleTemplates(config.templates)
        : chooseTemplates(config.templates, session?.state);

    const vars = getTemplateVars(session, config.replacements);
    const sid = session?.sessionID ? session.sessionID.slice(-8) : "?";

    const detailsSrc = tmpls.details ?? "";
    const stateSrc = tmpls.state ?? "";
    const litSrc = tmpls.largeImageText ?? "OpenCode";
    const sitSrc = tmpls.smallImageText ?? "";

    const details = truncate(renderTemplate(detailsSrc, vars), 128);
    const state = truncate(renderTemplate(stateSrc, vars), 128);
    const largeImageText = truncate(renderTemplate(litSrc, vars), 128);
    const smallImageText = sitSrc ? truncate(renderTemplate(sitSrc, vars), 128) : undefined;

    const templateLogMessage =
        `sid=${sid} ` +
        `details="${detailsSrc}" -> "${details}" ` +
        `state="${stateSrc}" -> "${state}"`;
    if (typeof options.onTemplateLog === "function") {
        options.onTemplateLog(templateLogMessage);
    } else if (options.logTemplate !== false) {
        activity("template", templateLogMessage);
    }

    return {
        details,
        state,
        largeImageKey: config.largeImageKey,
        largeImageText,
        smallImageText,
    };
}

// ─── Push dedup ─────────────────────────────────────────────────────────
//
// The daemon already fingerprint-dedups what it sends to Discord, but
// that happens after the plugin has rendered, logged, and sent. The
// plugin needs the same guard for its own logging and socket traffic:
// the 5s periodic push re-rendered and re-logged an unchanged payload
// forever (about 650 bytes of activity log per tick), and every SDK
// event did the same. push() in the plugin entries renders silently,
// fingerprints, and skips the template/would-push/sent log lines and
// the socket send when nothing user-visible changed.
//
// The fingerprint includes the session ID (a switch to another session
// with coincidentally identical text must still be sent once, so the
// daemon's displayed-instance pick stays accurate) and the enabled
// flag (toggling presence on must re-send even if the text is the
// same). It is remembered only after a successful send (or when no
// send was needed because presence is disabled), so a failed send is
// retried on the next tick. A fresh daemon connection resets it via
// ensureConnected(), since the new daemon has no payload yet.
let lastPushFingerprint = null;

export function resetPushFingerprint() {
    lastPushFingerprint = null;
}

export function pushFingerprint(session, rendered, presenceEnabled) {
    const enabledTag = presenceEnabled ? "on" : "off";
    if (!session) return `clear|${enabledTag}`;
    if (!rendered) return null;
    return `${session.sessionID ?? "?"}|${enabledTag}|${rendered.details || ""}||${rendered.state || ""}`;
}

export function isDuplicatePush(fingerprint) {
    return fingerprint !== null && fingerprint === lastPushFingerprint;
}

export function rememberPushFingerprint(fingerprint) {
    if (fingerprint !== null) lastPushFingerprint = fingerprint;
}

// Phase 2: log the would-push payload for the activity log. The
// actual send to the daemon is in `sendStateToDaemon` below.
export function pushPresence(rendered) {
    if (!rendered) return;
    activity(
        "push",
        `would-push details="${rendered.details || ""}" state="${rendered.state || ""}"`,
    );
}

// ─── Daemon lifecycle ─────────────────────────────────────────────────────

let daemonClient = null;
let _connected = false;

export function getDaemonClient() {
    if (!daemonClient) daemonClient = new DaemonClient({ timeoutMs: 2000 });
    return daemonClient;
}

// Try to connect to the daemon. Returns true on success, false if no
// daemon is running or connect failed. The plugin uses this after
// spawning the daemon (or whenever it loses the connection).
export async function ensureConnected() {
    const c = getDaemonClient();
    if (c.isConnected()) return true;
    const ok = await c.connect(process.pid);
    _connected = ok;
    // A fresh connection means a fresh daemon instance with no payload
    // from us yet; forget the dedup fingerprint so the next push()
    // re-sends even if the rendered text is unchanged.
    if (ok) resetPushFingerprint();
    if (ok) activity("daemon", "connected to daemon");
    else activity("daemon", `connect failed: ${c.lastError || "no daemon"}`);
    return ok;
}

// Send the rendered payload + minimal session metadata to the daemon.
// The daemon uses lastActivity + isActive to pick the global winner.
// We do NOT send the raw session because JSON serialization loses
// the getter methods that the template engine depends on.
export function sendStateToDaemon(session, rendered) {
    const c = getDaemonClient();
    if (!c.isConnected()) return false;
    const minimalSession = session ? {
        sessionID: session.sessionID,
        state: session.state,
        lastActivity: session.lastActivity,
    } : null;
    const ok = c.sendState(process.pid, minimalSession, rendered);
    if (ok) {
        // A null payload is a clear request, not a rendered presence.
        activity("push", rendered ? "sent rendered payload to daemon" : "sent clear request to daemon");
    } else {
        activity("push", `failed to send: ${c.lastError || "not connected"}`);
    }
    return ok;
}

export function disconnectFromDaemon() {
    if (!daemonClient) return;
    try {
        daemonClient.sendGoodbye(process.pid);
    } catch {}
    daemonClient.disconnect();
    _connected = false;
    resetPushFingerprint();
    activity("daemon", "disconnected");
}

export function startPresence() {
    activity("presence", "start (Phase 2: daemon-based push)");
}

export function stopPresence() {
    activity("presence", "stop (Phase 2: daemon-based push)");
    disconnectFromDaemon();
}

export function getPresenceStatus() {
    return {
        phase: 2,
        connected: _connected,
    };
}
