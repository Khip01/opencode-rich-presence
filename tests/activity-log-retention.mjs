#!/usr/bin/env node
// Regression test for activity log retention and push dedup.
//
// Bugs being guarded:
//   1. presence-activity.log grew without bound (~12 MB/day on the
//      author's machine, 315 MB in 26 days) because activity() only
//      ever appended. The log must now rotate at ORP_ACTIVITY_LOG_MAX_BYTES
//      keeping exactly one .prev backup, and prune lines older than
//      ORP_ACTIVITY_LOG_MAX_AGE_DAYS at startup / rotation.
//   2. The 5s periodic push (and every SDK event) re-rendered and
//      re-logged an unchanged payload forever. renderPresence must
//      support silent rendering for the fingerprint check, and the
//      fingerprint helpers must treat identical payloads as duplicates
//      while still distinguishing session switches, text changes, and
//      presence toggle changes.
//
// Retention scenarios run in child processes because logger.ts module
// state (byte counter) and the env-derived caps are per-process and
// fixed at import time. The dedup scenario runs in-process against
// the test-env sandbox like the other harnesses.
//
// Run: node tests/activity-log-retention.mjs

// MUST come first so OPENCODE_CONFIG_DIR is set before plugin
// import paths are computed at module-load time.
import "./test-env.mjs";

import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
    renderPresence,
    pushFingerprint,
    isDuplicatePush,
    rememberPushFingerprint,
    resetPushFingerprint,
} from "../src/plugin/local-presence.js";

let passed = 0;
let failed = 0;

function assert(condition, message) {
    if (condition) {
        passed++;
        console.log(`  PASS: ${message}`);
    } else {
        failed++;
        console.log(`  FAIL: ${message}`);
    }
}

const LOGGER_URL = new URL("../src/shared/logger.js", import.meta.url).href;

function runLoggerChild(sandboxDir, script, extraEnv = {}) {
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        encoding: "utf-8",
        env: {
            ...process.env,
            OPENCODE_CONFIG_DIR: sandboxDir,
            TMPDIR: sandboxDir,
            XDG_RUNTIME_DIR: sandboxDir,
            ...extraEnv,
        },
    });
}

function logTimestamp(ms) {
    return new Date(ms).toISOString().replace("T", " ").replace("Z", "");
}

console.log("\n=== 1. Size cap rotates to exactly one .prev backup ===");
{
    const sandbox = mkdtempSync(join(tmpdir(), "orp-ret-"));
    const capBytes = 4096;
    runLoggerChild(
        sandbox,
        `
        import { activity } from ${JSON.stringify(LOGGER_URL)};
        for (let i = 0; i < 200; i++) {
            activity("test", "line-" + i + " " + "x".repeat(120));
        }
        `,
        {
            ORP_ACTIVITY_LOG_MAX_BYTES: String(capBytes),
            ORP_ACTIVITY_LOG_MAX_AGE_DAYS: "7",
        },
    );

    const activePath = join(sandbox, "presence-activity.log");
    const backupPath = `${activePath}.prev`;
    assert(existsSync(activePath), "active log exists after rotation");
    assert(existsSync(backupPath), "exactly one .prev backup exists");
    const activeSize = statSync(activePath).size;
    const backupSize = statSync(backupPath).size;
    // Cap plus at most a few check intervals of overshoot; the point of
    // the bound is "never grows for weeks", not byte-exactness.
    assert(activeSize <= capBytes * 2, `active log bounded (size=${activeSize})`);
    assert(backupSize <= capBytes * 2, `backup bounded (size=${backupSize})`);

    const siblings = readdirSync(sandbox).filter((name) =>
        name.startsWith("presence-activity.log."),
    );
    assert(
        siblings.length === 1 && siblings[0] === "presence-activity.log.prev",
        `no second-generation backup files (found: ${siblings.join(", ") || "none"})`,
    );

    const activeLog = readFileSync(activePath, "utf-8");
    const backupLog = readFileSync(backupPath, "utf-8");
    assert(!activeLog.includes("line-0 "), "earliest lines rotated out of the active log");
    const lineNumbers = (text) =>
        [...text.matchAll(/line-(\d+) /g)].map((m) => Number(m[1]));
    const activeNums = lineNumbers(activeLog);
    const backupNums = lineNumbers(backupLog);
    assert(
        backupNums.length > 0 &&
            activeNums.length > 0 &&
            Math.max(...backupNums) === Math.min(...activeNums) - 1,
        "backup holds the generation immediately before the active log",
    );
    const keptLines = (activeLog + backupLog).split("\n").filter(Boolean).length;
    assert(keptLines < 200, `older generations discarded (kept ${keptLines} of 200 lines)`);
}

console.log("\n=== 2. Lines older than the age bound are pruned at startup ===");
{
    const sandbox = mkdtempSync(join(tmpdir(), "orp-prune-"));
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const seeded = [
        `[${logTimestamp(now - 8 * dayMs)}] [pid 4242] [test] OLD-LINE past retention`,
        `[${logTimestamp(now - 1 * dayMs)}] [pid 4242] [test] RECENT-LINE within retention`,
        "garbled line without a timestamp KEEP-GARBLED",
        "",
    ].join("\n");
    writeFileSync(join(sandbox, "presence-activity.log"), seeded, "utf-8");

    runLoggerChild(
        sandbox,
        `
        import { activity } from ${JSON.stringify(LOGGER_URL)};
        activity("test", "fresh-line written after startup prune");
        `,
        {
            ORP_ACTIVITY_LOG_MAX_BYTES: "10485760",
            ORP_ACTIVITY_LOG_MAX_AGE_DAYS: "7",
        },
    );

    const log = readFileSync(join(sandbox, "presence-activity.log"), "utf-8");
    assert(!log.includes("OLD-LINE"), "line older than retention was pruned");
    assert(log.includes("RECENT-LINE"), "line within retention was kept");
    assert(log.includes("KEEP-GARBLED"), "line without a parseable timestamp was kept");
    assert(log.includes("fresh-line"), "logging still works after pruning");
}

console.log("\n=== 3. Silent render + push fingerprint dedup ===");
{
    const config = {
        largeImageKey: "opencode-logo-too-rich-presence",
        largeImageText: "OpenCode",
        currency: "$",
        replacements: {},
        templates: {
            details: "{model} working",
            state: "Working {contextCompact}",
            largeImageText: "OpenCode",
            smallImageText: "",
            byState: {
                Working: {
                    details: "{model} working",
                    state: "Working {contextCompact}",
                },
            },
            idle: {
                details: "idle",
                state: "idle",
            },
        },
    };
    const session = {
        sessionID: "ses_dedup_00000001",
        provider: "test-provider",
        model: "test-model",
        mode: "build",
        state: "Working",
        startedAt: Date.now() - 60000,
        modelLimit: 1000000,
        contextTokens: 61000,
        totalTokens: 61000,
        cost: 0.1,
        currency: "$",
        promptCount: 3,
    };

    const sandboxLog = join(process.env.OPENCODE_CONFIG_DIR, "presence-activity.log");
    const countLines = () =>
        existsSync(sandboxLog)
            ? readFileSync(sandboxLog, "utf-8").split("\n").filter(Boolean).length
            : 0;

    resetPushFingerprint();
    let captured = null;
    const before = countLines();
    const silent = renderPresence(session, config, {
        onTemplateLog: (message) => { captured = message; },
    });
    assert(silent !== null, "silent render returns a payload");
    assert(captured !== null && captured.includes("sid="), "onTemplateLog receives the template line instead of writing it");
    assert(countLines() === before, "silent render writes nothing to the activity log");

    const fp1 = pushFingerprint(session, silent, true);
    assert(fp1 !== null, "fingerprint computed for a live session");
    assert(!isDuplicatePush(fp1), "first push is not a duplicate");
    rememberPushFingerprint(fp1);
    assert(isDuplicatePush(fp1), "identical payload is a duplicate after remembering");

    const changed = renderPresence({ ...session, contextTokens: 62000 }, config, { logTemplate: false });
    const fp2 = pushFingerprint({ ...session, contextTokens: 62000 }, changed, true);
    assert(fp2 !== fp1 && !isDuplicatePush(fp2), "changed rendered text is not a duplicate");

    const otherSession = renderPresence({ ...session, sessionID: "ses_dedup_00000002" }, config, { logTemplate: false });
    const fp3 = pushFingerprint({ ...session, sessionID: "ses_dedup_00000002" }, otherSession, true);
    assert(fp3 !== fp1 && !isDuplicatePush(fp3), "same text from a different session is not a duplicate");

    const fpOff = pushFingerprint(session, silent, false);
    assert(fpOff !== fp1 && !isDuplicatePush(fpOff), "presence toggle changes the fingerprint");

    resetPushFingerprint();
    assert(!isDuplicatePush(fp1), "reset clears the remembered fingerprint (daemon reconnect path)");

    const renderedDefault = renderPresence(session, config);
    assert(renderedDefault !== null, "default render still returns a payload");
    assert(countLines() === before + 1, "default render still logs the template line exactly once");
}

console.log(`\n=== activity-log-retention: ${passed} passed, ${failed} failed ===`);
if (failed > 0) {
    process.exit(1);
}
