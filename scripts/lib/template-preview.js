// Shared preview renderer for the template catalog.
//
// Discord Rich Presence renders plain text only. It has no color channel, no
// markdown, and no per-template theme. Anything a template can express must be
// expressed through words, ordering, and ASCII. Both the site builder and the
// validator use this module so the catalog and its quality gate never drift.

export const SAMPLE_VARS = {
    model: "gpt-6.1-sol",
    modelCode: "sol",
    modelName: "GPT 6.1 Sol",
    modelNameLower: "gpt 6.1 sol",
    effort: "max",
    effortLower: "max",
    effortUpper: "MAX",
    effortCapital: "Max",
    provider: "local",
    mode: "build",
    state: "Working",
    sessionId: "session-preview",
    id: "session-preview",
    elapsed: "5:12",
    context: "277000",
    contextCompact: "277K",
    contextFull: "277000",
    contextFullCompact: "277K",
    contextLimit: "393200",
    contextLimitCompact: "393.2K",
    contextPercent: "70",
    cost: "$16.12",
    costCompact: "$16.12",
    prompts: "770",
    promptsCompact: "770",
    idle: "false",
    thinking: "false",
    typing: "false",
    waiting: "false",
    working: "true",
    asking: "false",
    compacting: "false",
    active: "true",
};

// Mirrors src/plugin/template-engine.js renderContextBar(). The preview must
// draw the same bar the daemon would push, so both sides derive it from the
// context percentage instead of hardcoding block characters.
export function renderContextBar(percent, cells = 10) {
    const total = Math.max(1, Math.floor(cells));
    const value = Number(percent);
    const ratio = Number.isFinite(value) ? Math.min(1, Math.max(0, value / 100)) : 0;
    const filled = Math.round(ratio * total);
    return "\u2588".repeat(filled) + "\u2591".repeat(total - filled);
}

// One sample session per supported state. Numbers move forward across the
// sequence so a preview reads like a real session rather than six unrelated
// values.
export const PREVIEW_SCENES = [
    {
        key: "Working",
        context: "277000",
        contextCompact: "277K",
        contextPercent: "70",
        cost: "$16.12",
        prompts: "770",
        promptsCompact: "770",
    },
    {
        key: "Thinking",
        context: "281000",
        contextCompact: "281K",
        contextPercent: "71",
        cost: "$16.12",
        prompts: "771",
        promptsCompact: "771",
    },
    {
        key: "Typing",
        context: "284000",
        contextCompact: "284K",
        contextPercent: "72",
        cost: "$16.13",
        prompts: "771",
        promptsCompact: "771",
    },
    {
        key: "Asking",
        context: "286000",
        contextCompact: "286K",
        contextPercent: "73",
        cost: "$16.13",
        prompts: "771",
        promptsCompact: "771",
    },
    {
        key: "Compaction",
        context: "286000",
        contextCompact: "286K",
        contextPercent: "73",
        cost: "$16.14",
        prompts: "771",
        promptsCompact: "771",
    },
    {
        key: "Waiting for command",
        context: "286000",
        contextCompact: "286K",
        contextPercent: "73",
        cost: "$16.14",
        prompts: "772",
        promptsCompact: "772",
    },
];

export const PREVIEW_STATES = PREVIEW_SCENES.map((scene) => scene.key);

function conditionValue(expression, variables) {
    const match = String(expression)
        .trim()
        .match(/^([A-Za-z][A-Za-z0-9]*)(?:\s*(==|!=|>=|<=|>|<)\s*["']?([^"']*)["']?)?$/);
    if (!match) return false;
    const left = variables[match[1]] ?? "";
    if (!match[2]) return Boolean(left && left !== "false");
    const right = match[3] ?? "";
    if (match[2] === "==") return String(left) === right;
    if (match[2] === "!=") return String(left) !== right;
    const a = Number(left);
    const b = Number(right);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    if (match[2] === ">") return a > b;
    if (match[2] === "<") return a < b;
    if (match[2] === ">=") return a >= b;
    if (match[2] === "<=") return a <= b;
    return false;
}

export function renderPreviewText(value, variables = SAMPLE_VARS) {
    if (typeof value !== "string") return "";
    let text = value;
    const conditional = /\{\{#if\s+([^}]+)\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g;
    let previous;
    do {
        previous = text;
        text = text.replace(conditional, (_match, expression, yes, no = "") =>
            conditionValue(expression, variables) ? yes : no,
        );
    } while (text !== previous && /\{\{#if\s+/.test(text));
    text = text.replace(/\{([A-Za-z][A-Za-z0-9]*)(?:\|([^{}]*))?\}/g, (_match, key, fallback = "") => {
        const valueForKey = variables[key];
        // Match the runtime renderer: "?" means "unresolved", so an explicit
        // fallback still applies instead of leaking "?" onto a profile.
        if (valueForKey === undefined || valueForKey === null || valueForKey === "" || valueForKey === "?") {
            return fallback;
        }
        return valueForKey;
    });
    return text.replace(/\s{2,}/g, " ").trim() || "OpenCode Rich Presence";
}

export function sceneVariables(scene) {
    const percent = scene.contextPercent ?? SAMPLE_VARS.contextPercent;
    return {
        ...SAMPLE_VARS,
        ...scene,
        contextBar: renderContextBar(percent),
        contextBarWide: renderContextBar(percent, 20),
        state: scene.key,
        idle: scene.key === "Waiting for command" ? "true" : "false",
        thinking: scene.key === "Thinking" ? "true" : "false",
        typing: scene.key === "Typing" ? "true" : "false",
        waiting: scene.key === "Waiting for command" ? "true" : "false",
        working: scene.key === "Working" ? "true" : "false",
        asking: scene.key === "Asking" ? "true" : "false",
        compacting: scene.key === "Compaction" ? "true" : "false",
        active: scene.key === "Waiting for command" ? "false" : "true",
    };
}

// Mirrors src/plugin/template-engine.js applyReplacements(). Kept in sync so a
// preview never shows a value the daemon would render differently.
export function applyReplacements(vars, rules) {
    if (!Array.isArray(rules) || rules.length === 0) return vars;
    const out = { ...vars };
    const seen = new Set();
    for (const rule of rules) {
        if (!rule || typeof rule !== "object") continue;
        const from = rule.from;
        const to = rule.to;
        if (typeof from !== "string" || typeof to !== "string") continue;
        if (from.length === 0) continue;
        const inner = from.replace(/^\*+/, "").replace(/\*+$/, "");
        if (inner.length === 0) continue;
        if (inner.includes("*")) continue;
        const varsArr = Array.isArray(rule.vars) ? rule.vars : [];
        for (const name of varsArr) {
            if (!(name in out)) continue;
            const dedupKey = `${name}\u0000${from}\u0000${to}`;
            if (seen.has(dedupKey)) continue;
            seen.add(dedupKey);
            const current = String(out[name] ?? "");
            let next = current;
            const starts = from.startsWith("*");
            const ends = from.endsWith("*");
            if (!starts && !ends) {
                if (current === inner) next = to;
            } else if (starts && ends) {
                if (current.includes(inner)) next = current.split(inner).join(to);
            } else if (starts) {
                if (current.endsWith(inner)) next = current.slice(0, current.length - inner.length) + to;
            } else if (current.startsWith(inner)) {
                next = to + current.slice(inner.length);
            }
            if (next !== current) out[name] = next;
        }
    }
    return out;
}

// Explain each rule with the same sample values used by the animated preview.
// This keeps replacement demonstrations concrete instead of showing a rule
// whose effect is only visible after a user opens the JSON source.
export function replacementExamples(template) {
    const base = sceneVariables(PREVIEW_SCENES[0]);
    const rules = Array.isArray(template?.replacements) ? template.replacements : [];
    return rules.flatMap((rule) => {
        const vars = Array.isArray(rule?.vars) ? rule.vars : [];
        const after = applyReplacements(base, [rule]);
        return vars
            .filter((name) => name in base)
            .map((name) => ({
                variable: name,
                before: String(base[name] ?? ""),
                after: String(after[name] ?? ""),
                from: rule.from,
                to: rule.to,
                changed: String(base[name] ?? "") !== String(after[name] ?? ""),
            }));
    }).filter((example) => example.changed);
}

// Every field Discord can render, resolved for one state with sample data.
// Used by the site and by the validator's length gate.
export function makeDiscordPreview(template) {
    const presence = template.presence || {};
    const states = PREVIEW_SCENES.map((scene) => {
        const variables = applyReplacements(sceneVariables(scene), template.replacements);
        const selected =
            presence.byState?.[scene.key] ||
            (scene.key === "Waiting for command" ? presence.idle : null) ||
            presence;
        return {
            key: scene.key,
            details: renderPreviewText(selected.details || presence.details || "OpenCode", variables),
            state: renderPreviewText(selected.state || presence.state || scene.key, variables),
            largeImageText: renderPreviewText(
                selected.largeImageText || presence.largeImageText || "OpenCode",
                variables,
            ),
            smallImageText: renderPreviewText(selected.smallImageText || presence.smallImageText || "", variables),
        };
    });
    const working = states.find((scene) => scene.key === "Working") || states[0];
    return {
        icon: "favicon.svg",
        activity: "Playing",
        appName: "OpenCode",
        details: working.details,
        state: working.state,
        elapsed: "5:12",
        smallLabel: "OpenCode",
        initialState: "Working",
        states,
    };
}
