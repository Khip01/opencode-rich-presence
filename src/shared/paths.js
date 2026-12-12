import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

// OpenCode standardizes ~/.config/opencode/ across all platforms (Linux, macOS, Windows).
// See: https://opencode.ai/docs/config#global
//
// We honor OPENCODE_CONFIG_DIR env var if set (per OpenCode convention).
export const OPENCODE_DIR = process.env.OPENCODE_CONFIG_DIR
    ? process.env.OPENCODE_CONFIG_DIR
    : join(homedir(), ".config", "opencode");

export const CONFIG_PATH = join(OPENCODE_DIR, "discord-config.json");
export const OUTPUT_FILE = join(OPENCODE_DIR, "presence-state.txt");

// Directory holding the per-instance state snapshots that each OpenCode
// plugin process writes. One file per PID, cleaned up by
// shared/presence-gc.js on plugin init (dead PIDs / age cap). Lives in a
// subfolder so `ls ~/.config/opencode/` stays readable.
export const PRESENCE_STATE_DIR = join(OPENCODE_DIR, "presence-states");
// Internal control state for the on/off/kill/spawn commands. Separate from
// discord-config.json on purpose: it is program state, not user configuration,
// and must never be hand-edited by users. Written atomically (tmp + rename).
export const PRESENCE_STATE = join(OPENCODE_DIR, ".opencode-rich-presence.state.json");
// Phase 1 redesign: comprehensive chronological activity log. Append-only so the
// user can `tail -f` it while running OpenCode and see exactly what the plugin
// did and what it WOULD have pushed to Discord (Phase 2 adds the actual push).
// Each entry: [ISO timestamp] [tag] message. Tags let you grep for one kind
// of event: state transitions, template renders, SDK events, etc.
//
// Bounded retention (the log is a diagnostic tail, not an archive): the
// active file rotates to ACTIVITY_LOG_BACKUP once it exceeds
// ACTIVITY_LOG_MAX_BYTES, keeping exactly one backup generation, and
// lines older than ACTIVITY_LOG_MAX_AGE_MS are pruned at startup and at
// rotation. Enforced in shared/logger.js. Both bounds are overridable
// via ORP_ACTIVITY_LOG_MAX_BYTES / ORP_ACTIVITY_LOG_MAX_AGE_DAYS (also
// what the retention tests use to exercise rotation in a small sandbox).
export const ACTIVITY_LOG = join(OPENCODE_DIR, "presence-activity.log");
export const ACTIVITY_LOG_BACKUP = `${ACTIVITY_LOG}.prev`;

function envPositiveInt(name, fallback) {
    const parsed = parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const ACTIVITY_LOG_MAX_BYTES = envPositiveInt(
    "ORP_ACTIVITY_LOG_MAX_BYTES",
    10 * 1024 * 1024,
);
export const ACTIVITY_LOG_MAX_AGE_MS =
    envPositiveInt("ORP_ACTIVITY_LOG_MAX_AGE_DAYS", 7) * 24 * 60 * 60 * 1000;

// Phase 2: local IPC endpoint the daemon listens on. OpenCode plugin
// instances connect here to register themselves and send state updates.
//
// Linux/macOS: Unix domain socket file at this path.
// Windows: named pipe. A `.sock` file cannot work on Windows, because
// Node cannot bind AF_UNIX there, so we use a named pipe
// (`\\.\pipe\<name>`). Node's net module drives both through the exact
// same `listen()` / `createConnection()` API, so the rest of the
// codebase needs no platform branch to talk to it.
//
// Windows named pipes are machine-global, so a fixed name would let two
// accounts on one PC fight over the same daemon. Mix the username into a
// short hash: it keeps the pipe name within the character set Windows
// accepts for pipe names and stays short.
export const IS_WINDOWS = process.platform === "win32";

const PIPE_SCOPE = (() => {
    let raw = "default";
    try { raw = userInfo().username || raw; } catch {}
    return createHash("sha256").update(raw).digest("hex").slice(0, 8);
})();

// This value is the single source of truth for the daemon IPC address.
// Do NOT prepend `\\.\pipe\` anywhere else. That used to live in
// per-module `socketPathForPlatform()` helpers, and once the full pipe
// name moved here those helpers double-prefixed the path
// (`\\.\pipe\\.\pipe\opencode-rich-presence`), which broke on/off.
export const DAEMON_SOCKET = IS_WINDOWS
    ? `\\\\.\\pipe\\opencode-rich-presence-${PIPE_SCOPE}`
    : join(OPENCODE_DIR, ".opencode-rich-presence.sock");

// File written by the first OpenCode instance when it spawns the daemon.
// Subsequent OpenCode instances see this file and know the daemon is
// already running. Used as a quick check before trying to connect to
// the socket (the socket itself is the authoritative source of truth).
export const DAEMON_PID_FILE = join(OPENCODE_DIR, ".opencode-rich-presence.pid");

// Client heartbeat file. The TUI plugin part (src/plugin/index.tui.js)
// touches this file every few seconds from inside each OpenCode client
// window; the server part reads its mtime to know whether any window is
// still attached. OpenCode keeps its background service running after the
// last window closes and emits no client disconnect event, so this file is
// the only "user is gone" signal a plugin can get. A missing file means no
// TUI part is loaded (older client), which disables the client check and
// keeps the legacy always-on presence behavior.
export const CLIENT_HEARTBEAT = join(OPENCODE_DIR, ".opencode-rich-presence.heartbeat");

// Debug log uses OS temp directory (cross-platform: /tmp on Linux, /var/folders/... on macOS, %TEMP% on Windows).
export const DEBUG_LOG = join(tmpdir(), "opencode-rich-presence-debug.log");
