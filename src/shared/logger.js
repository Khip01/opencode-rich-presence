import {
    appendFileSync,
    existsSync,
    readFileSync,
    renameSync,
    statSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
import {
    ACTIVITY_LOG,
    ACTIVITY_LOG_BACKUP,
    ACTIVITY_LOG_MAX_AGE_MS,
    ACTIVITY_LOG_MAX_BYTES,
    DEBUG_LOG,
} from "./paths.js";

const DEBUG = process.env.OPENCODE_RICH_PRESENCE_DEBUG === "true";
const TAG = "[opencode-rich-presence]";

// Append-only debug log. Mirrors the previous behavior so existing `tail -f
// /tmp/opencode-rich-presence-debug.log` workflows keep working. The
// activity log (below) carries the user-facing chronology; this log keeps
// internal debug breadcrumbs that are too noisy for the activity log
// (e.g. retry counts, internal buffer state).
export function log(...args) {
    const line = TAG + " " + args.join(" ");
    if (DEBUG) {
        try { console.log(line); } catch {}
    }
    try { appendFileSync(DEBUG_LOG, line + "\n"); } catch {}
}

// Append-only activity log entry. Format:
//
//     [2026-07-05 14:30:25.789] [pid 12345] [tag] message
//
// pid lets you grep per-instance when multiple OpenCode windows write to
// the same file (Phase 1 multi-instance design). tag is a short bracketed
// category for grep-ability. Examples:
//   [load]       plugin lifecycle
//   [config]     config resolution
//   [event]      raw SDK event received
//   [state]      session state transition
//   [session]    session metadata changed
//   [stats]      session stats (cost/tokens/context) updated
//   [display]    which session is displayed changed
//   [template]   template rendered
//   [queue]      session added/removed from local queue
//   [check]      periodic activity check
//   [push]       presence payload (Phase 1: would-push; Phase 2: actual push)
//
// We append (not rewrite) so the log is a real history, but the file is
// bounded: see the retention block below. Without a bound this log grew
// by ~12 MB/day on a typical install (the 5s presence timer re-renders
// and re-logs the same payload), reaching hundreds of MB within weeks.

// ─── Activity log retention ─────────────────────────────────────────────
//
// Two independent bounds, whichever hits first:
//   - Size: once the active file exceeds ACTIVITY_LOG_MAX_BYTES it
//     rotates to ACTIVITY_LOG_BACKUP, replacing the previous backup.
//     Exactly one backup generation is kept, so the pair never exceeds
//     2 * ACTIVITY_LOG_MAX_BYTES (plus per-process check overshoot).
//   - Age: lines whose timestamp is older than ACTIVITY_LOG_MAX_AGE_MS
//     are pruned at startup and at rotation. Pruning rewrites the file
//     atomically (temp file in the same directory + rename). It runs at
//     startup/rotation only, never per append: scanning the whole file
//     on every line would make writes quadratic. A race with another
//     writer can at worst drop a few diagnostic lines appended during
//     the rewrite, which is acceptable for this log. Writers use
//     appendFileSync by path (no held fd), so a rename never strands a
//     writer on an unlinked inode.
//
// Size checks are approximate by design: each process stats the file at
// most every SIZE_CHECK_INTERVAL_BYTES of its own appended bytes. With
// several writers (plugin instances + daemon) the file can overshoot
// the cap by roughly one interval per writer; that is fine for a bound
// whose purpose is "never grows for weeks", not byte-exactness.
const SIZE_CHECK_INTERVAL_BYTES = Math.min(
    64 * 1024,
    Math.max(1024, Math.floor(ACTIVITY_LOG_MAX_BYTES / 8)),
);

let appendedBytesSinceCheck = 0;

function parseLineTimestampMs(line) {
    const match = /^\[(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?\]/.exec(line);
    if (!match) return null;
    const ms = Date.parse(`${match[1]}T${match[2]}Z`);
    return Number.isFinite(ms) ? ms : null;
}

export function pruneActivityLogFile(path) {
    let tmpPath = null;
    try {
        if (!existsSync(path)) return;
        const raw = readFileSync(path, "utf-8");
        if (!raw) return;
        const cutoff = Date.now() - ACTIVITY_LOG_MAX_AGE_MS;
        const kept = [];
        let dropped = 0;
        for (const line of raw.split("\n")) {
            if (!line) continue;
            const ts = parseLineTimestampMs(line);
            if (ts !== null && ts < cutoff) {
                dropped++;
                continue;
            }
            kept.push(line);
        }
        if (!dropped) return;
        tmpPath = `${path}.tmp-${process.pid}`;
        writeFileSync(tmpPath, kept.length ? kept.join("\n") + "\n" : "", "utf-8");
        renameSync(tmpPath, path);
        tmpPath = null;
    } catch {
        if (tmpPath) {
            try { unlinkSync(tmpPath); } catch {}
        }
    }
}

function rotateActivityLog() {
    try {
        if (!existsSync(ACTIVITY_LOG)) return;
        // Replace, never accumulate: delete the old backup first. The
        // unlink is required on Windows, where renameSync refuses to
        // overwrite an existing destination; on POSIX the rename would
        // replace it silently either way.
        try { unlinkSync(ACTIVITY_LOG_BACKUP); } catch {}
        renameSync(ACTIVITY_LOG, ACTIVITY_LOG_BACKUP);
        pruneActivityLogFile(ACTIVITY_LOG_BACKUP);
    } catch {}
}

function checkSizeAndRotate() {
    try {
        if (statSync(ACTIVITY_LOG).size > ACTIVITY_LOG_MAX_BYTES) {
            rotateActivityLog();
        }
    } catch {}
    appendedBytesSinceCheck = 0;
}

// Account for bytes appended to ACTIVITY_LOG by this process, including
// direct appends that bypass activity() (the daemon's logToFile). Stats
// the file and rotates once this process has appended
// SIZE_CHECK_INTERVAL_BYTES since the last check.
export function noteActivityBytes(count) {
    appendedBytesSinceCheck += count;
    if (appendedBytesSinceCheck >= SIZE_CHECK_INTERVAL_BYTES) {
        checkSizeAndRotate();
    }
}

export function pruneActivityLogAtStartup() {
    try {
        if (
            existsSync(ACTIVITY_LOG) &&
            statSync(ACTIVITY_LOG).size > ACTIVITY_LOG_MAX_BYTES
        ) {
            rotateActivityLog();
        }
    } catch {}
    pruneActivityLogFile(ACTIVITY_LOG);
    pruneActivityLogFile(ACTIVITY_LOG_BACKUP);
}

// Run once per process at import: every long-lived writer (plugin
// entries and the daemon) imports this module, so an oversized or
// stale log is bounded from the first write of the session.
pruneActivityLogAtStartup();

export function activity(tag, message) {
    const ts = new Date().toISOString().replace("T", " ").replace("Z", "");
    const pidTag = `[pid ${process.pid}]`;
    const line = `[${ts}] ${pidTag} [${tag}] ${message}`;
    try {
        appendFileSync(ACTIVITY_LOG, line + "\n");
        noteActivityBytes(Buffer.byteLength(line) + 1);
    } catch {}
    // Mirror to debug log so both files stay in sync when the user is
    // debugging either way.
    try { appendFileSync(DEBUG_LOG, TAG + " " + line + "\n"); } catch {}
    if (DEBUG) {
        try { console.log(line); } catch {}
    }
}

export function debug(...args) {
    if (DEBUG) log("[debug]", ...args);
}

export function warn(...args) {
    log("[warn]", ...args);
}

export function error(...args) {
    log("[error]", ...args);
}
