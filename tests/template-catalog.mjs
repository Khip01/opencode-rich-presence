#!/usr/bin/env node
// Regression coverage for the template catalog quality gate.
//
// Discord Rich Presence renders plain text only. The catalog must therefore
// reject templates that promise colors, markdown, or states that render
// identically. These checks guard the validator itself so the rules cannot be
// weakened by accident.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeDiscordPreview, PREVIEW_STATES, renderPreviewText } from "../scripts/lib/template-preview.js";
import { renderContextBar, getTemplateVars } from "../src/plugin/template-engine.js";
import { SessionState } from "../src/plugin/session-state.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const VALIDATOR = join(ROOT, "scripts", "validate-templates.js");

let passed = 0;
let failed = 0;

function check(label, condition) {
    if (condition) {
        passed += 1;
        console.log(`  PASS: ${label}`);
    } else {
        failed += 1;
        console.log(`  FAIL: ${label}`);
    }
}

function baseVars() {
    return { asking: "false", contextPercent: "50" };
}

function baseTemplate(overrides = {}) {
    return {
        schemaVersion: 1,
        id: "test-template",
        name: "Test Template",
        version: "1.0.0",
        author: { name: "Test", github: "Khip01" },
        origin: "ai",
        license: "MIT",
        description: "Fixture.",
        compatibleWith: ">=3.6.7",
        presence: {
            details: "{modelName} · {mode}",
            state: "{contextPercent}% ctx",
            byState: {
                "Waiting for command": { details: "{modelName} · idle", state: "{promptsCompact} prompts" },
                Working: { details: "{modelName} · working", state: "{contextPercent}% ctx" },
                Thinking: { details: "{modelName} · thinking", state: "{contextPercent}% ctx" },
                Typing: { details: "{modelName} · typing", state: "{promptsCompact} prompts" },
                Asking: { details: "{modelName} · asking", state: "{mode} access" },
                Compaction: { details: "{modelName} · compaction", state: "{contextCompact} tok" },
            },
            idle: { details: "OpenCode · idle", state: "No active session" },
            home: { details: "OpenCode", state: "Ready" },
        },
        ...overrides,
    };
}

// Run the real validator against a throwaway catalog so negative fixtures are
// exercised end to end instead of being asserted by hand.
function runValidator(templates) {
    const sandbox = mkdtempSync(join(tmpdir(), "orp-template-gate-"));
    try {
        for (const template of templates) {
            const dir = join(sandbox, template.id);
            mkdirSync(dir, { recursive: true });
            writeFileSync(join(dir, "template.json"), JSON.stringify(template, null, 4));
        }
        const result = spawnSync(process.execPath, [VALIDATOR], {
            cwd: ROOT,
            encoding: "utf-8",
            env: { ...process.env, ORP_TEMPLATES_DIR: sandbox },
        });
        return { status: result.status, output: `${result.stdout}${result.stderr}` };
    } finally {
        rmSync(sandbox, { recursive: true, force: true });
    }
}

console.log("== preview renderer ==");
const preview = makeDiscordPreview(baseTemplate());
check(`preview covers all ${PREVIEW_STATES.length} states`, preview.states.length === PREVIEW_STATES.length);
check(
    "preview state order matches the lifecycle",
    preview.states.map((scene) => scene.key).join(",") === PREVIEW_STATES.join(","),
);
check("preview starts on Working", preview.initialState === "Working");
check(
    "preview renders no unresolved placeholder",
    !preview.states.some((scene) => scene.details === "?" || scene.state === "?"),
);

console.log("\n== variable rendering ==");
check(
    "conditionals render the true branch",
    renderPreviewText("{{#if asking}}gate{{else}}run{{/if}}", { ...baseVars(), asking: "true" }) === "gate",
);
check(
    "conditionals render the false branch",
    renderPreviewText("{{#if asking}}gate{{else}}run{{/if}}", { ...baseVars(), asking: "false" }) === "run",
);
check(
    "comparisons work numerically",
    renderPreviewText("{{#if contextPercent > 80}}full{{else}}ok{{/if}}", { ...baseVars(), contextPercent: "90" }) === "full",
);
check("fallback applies for missing values", renderPreviewText("{modelName|OpenCode}", {}) === "OpenCode");
check("unresolved ? is treated as missing", renderPreviewText("{modelName|OpenCode}", { modelName: "?" }) === "OpenCode");

console.log("\n== quality gate accepts ==");
const good = runValidator([baseTemplate()]);
check("a complete plain-text template passes", good.status === 0);
check("accepting run reports a count", /Template validation passed: 1 template/.test(good.output));

const withReplacements = runValidator([
    baseTemplate({ replacements: [{ vars: ["mode"], from: "build", to: "Building" }] }),
]);
check("accepts a replacement rule that targets a used variable", withReplacements.status === 0);

const mixedTargets = runValidator([
    baseTemplate({ replacements: [{ vars: ["model", "modelName"], from: "* Sol", to: "" }] }),
]);
check("accepts a rule with one used target plus extra targets", mixedTargets.status === 0);

console.log("\n== replacement rendering ==");
const replacedPreview = makeDiscordPreview(
    baseTemplate({
        replacements: [{ vars: ["mode"], from: "build", to: "Building" }],
        presence: {
            ...baseTemplate().presence,
            byState: {
                ...baseTemplate().presence.byState,
                Working: { details: "{modelName} · {mode}", state: "{contextPercent}% ctx" },
            },
        },
    }),
);
check(
    "preview applies replacement rules before rendering",
    replacedPreview.states.some((scene) => scene.details.includes("Building")),
);

console.log("\n== quality gate rejects ==");
const colorName = runValidator([baseTemplate({ name: "Neon Blue" })]);
check("rejects a color name", colorName.status === 1 && /color-based name/.test(colorName.output));

const markdown = runValidator([
    baseTemplate({
        presence: { ...baseTemplate().presence, details: "**{modelName}**" },
    }),
]);
check("rejects markdown", markdown.status === 1 && /markdown markers/.test(markdown.output));

const emoji = runValidator([
    baseTemplate({
        presence: { ...baseTemplate().presence, details: "{modelName} 🚀" },
    }),
]);
check("accepts emoji as plain Discord text", emoji.status === 0);

const ansi = runValidator([
    baseTemplate({
        presence: { ...baseTemplate().presence, details: "\u001b[31m{modelName}" },
    }),
]);
check("rejects ANSI escapes", ansi.status === 1 && /ANSI escape/.test(ansi.output));

const missingState = runValidator([
    baseTemplate({
        presence: {
            ...baseTemplate().presence,
            byState: { Working: { details: "{modelName}", state: "{mode}" } },
        },
    }),
]);
check("rejects missing states", missingState.status === 1 && /missing "Thinking"/.test(missingState.output));

const duplicateStates = runValidator([
    baseTemplate({
        presence: {
            ...baseTemplate().presence,
            byState: Object.fromEntries(
                PREVIEW_STATES.map((key) => [key, { details: "same", state: "same" }]),
            ),
        },
    }),
]);
check("rejects states that render identically", duplicateStates.status === 1 && /duplicate details\/state pairs/.test(duplicateStates.output));

const tooLong = runValidator([
    baseTemplate({
        presence: { ...baseTemplate().presence, largeImageText: "x".repeat(140) },
    }),
]);
check("rejects fields over the Discord limit", tooLong.status === 1 && /Discord allows 128/.test(tooLong.output));

const unknownVariable = runValidator([
    baseTemplate({
        presence: { ...baseTemplate().presence, details: "{notARealVar}" },
    }),
]);
check("rejects unknown variables", unknownVariable.status === 1 && /unsupported template variable/.test(unknownVariable.output));

const unusedReplacement = runValidator([
    baseTemplate({ replacements: [{ vars: ["provider"], from: "local", to: "On-device" }] }),
]);
check(
    "rejects a replacement rule that targets an unused variable",
    unusedReplacement.status === 1 && /would have no visible effect/.test(unusedReplacement.output),
);

const interiorWildcard = runValidator([
    baseTemplate({ replacements: [{ vars: ["mode"], from: "bu*ild", to: "x" }] }),
]);
check(
    "rejects a wildcard in the middle of a replacement pattern",
    interiorWildcard.status === 1 && /only at the start and\/or end/.test(interiorWildcard.output),
);

console.log("\n== origin metadata ==");
const humanOrigin = runValidator([baseTemplate({ origin: "human" })]);
check("accepts a human origin", humanOrigin.status === 0);

const missingOrigin = runValidator([baseTemplate({ origin: undefined })]);
check(
    "rejects a template without an origin",
    missingOrigin.status === 1 && /origin must be "human", "ai", or "hybrid"/.test(missingOrigin.output),
);

const badOrigin = runValidator([baseTemplate({ origin: "robot" })]);
check(
    "rejects an unknown origin value",
    badOrigin.status === 1 && /origin must be "human", "ai", or "hybrid"/.test(badOrigin.output),
);

console.log("\n== context gauge ==");
check("a bar is empty at zero percent", renderContextBar(0) === "\u2591".repeat(10));
check("a bar is full at one hundred percent", renderContextBar(100) === "\u2588".repeat(10));
check(
    "a bar tracks the percentage",
    renderContextBar(70) === "\u2588".repeat(7) + "\u2591".repeat(3),
);
check(
    "a wide bar uses more cells",
    renderContextBar(70, 20) === "\u2588".repeat(14) + "\u2591".repeat(6),
);
check(
    "an out of range percentage clamps instead of overflowing",
    renderContextBar(140) === "\u2588".repeat(10) && renderContextBar(-5) === "\u2591".repeat(10),
);

const gaugeSession = new SessionState("gauge-session");
gaugeSession.modelLimit = 1000;
gaugeSession._latestContextTokens = 700;
gaugeSession.state = "Working";
check(
    "the runtime exposes the bar as a template variable",
    getTemplateVars(gaugeSession).contextBar === "\u2588".repeat(7) + "\u2591".repeat(3),
);

const gaugeTemplate = baseTemplate({
    id: "gauge-template",
    name: "Gauge Template",
    presence: {
        ...baseTemplate().presence,
        state: "[{contextBar}] {contextPercent}%",
        byState: {
            ...baseTemplate().presence.byState,
            Working: { details: "{modelName} · working", state: "[{contextBar}] {contextPercent}%" },
        },
    },
});
const gaugeRun = runValidator([gaugeTemplate]);
check("a template may use the context bar variable", gaugeRun.status === 0);

const gaugePreview = makeDiscordPreview(gaugeTemplate);
check(
    "the preview draws the same bar as the runtime",
    gaugePreview.states[0].state === "[\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2591\u2591\u2591] 70%",
);

console.log("\n== committed catalog ==");
const catalogRun = spawnSync(process.execPath, [VALIDATOR], { cwd: ROOT, encoding: "utf-8" });
const catalogOutput = `${catalogRun.stdout}${catalogRun.stderr}`;
check("committed catalog passes validation", catalogRun.status === 0);
check("validator reports template count", /Template validation passed: \d+ template/.test(catalogOutput));
check("catalog contains no color-named template", !/neon|minimal-dark/.test(catalogOutput));

console.log(`\n=== Summary ===\n  Passed: ${passed}\n  Failed: ${failed}\n  Total:  ${passed + failed}`);
process.exit(failed > 0 ? 1 : 0);
