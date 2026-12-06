import { STATE } from "../shared/constants.js";

export function formatModelCode(raw) {
    if (!raw || raw === "?") return "?";
    const s = String(raw);
    const idx = s.lastIndexOf("/");
    return idx === -1 ? s : s.slice(idx + 1);
}

export function formatModelName(code) {
    if (!code || code === "?") return "?";
    const s = String(code);
    // Replace - _ : with space. Keep . (version dots) and alphanumerics intact.
    const spaced = s.replace(/[-_:]+/g, " ");
    const tokens = spaced.split(/\s+/).filter(Boolean);
    return tokens.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" ");
}

export function formatEffortCapital(value) {
    if (!value) return "";
    const text = String(value);
    return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

// Draw a context gauge as a block bar.
//
// Discord renders plain text, so a progress bar has to be drawn with block
// characters. The filled portion follows the live context percentage, which
// means the bar advances as the session fills its window.
//
// `cells` controls the resolution. A wide bar (20 cells) moves in smaller
// steps, so it is the better choice when the bar itself is the subject.
export function renderContextBar(percent, cells = 10) {
    const total = Math.max(1, Math.floor(cells));
    const value = Number(percent);
    const ratio = Number.isFinite(value) ? Math.min(1, Math.max(0, value / 100)) : 0;
    const filled = Math.round(ratio * total);
    return "\u2588".repeat(filled) + "\u2591".repeat(total - filled);
}

export function getTemplateVars(session, replacements) {
    const s = session || {};
    const rawModel = s.model || "?";
    const modelCode = formatModelCode(rawModel);
    const modelName = formatModelName(modelCode);
    const modelNameLower = modelName === "?" ? "?" : modelName.toLowerCase();
    const effort = typeof s.effort === "string" ? s.effort : "";
    const d = {
        id: s.sessionID ? s.sessionID.substring(s.sessionID.length - 12) : "?",
        sessionId: s.sessionID || "?",
        provider: s.provider || "?",
        model: rawModel,
        modelCode,
        modelName,
        modelNameLower,
        effort,
        effortLower: effort.toLowerCase(),
        effortUpper: effort.toUpperCase(),
        effortCapital: formatEffortCapital(effort),
        mode: s.mode || "?",
        state: s.state || STATE.WAITING,
        elapsed: s.startedAt ? formatDuration(Date.now() - s.startedAt) : "?",
        contextPercent: s.modelLimit ? ((s.contextTokens / s.modelLimit) * 100).toFixed(1) : "0.0",
        context: s.contextTokens ? s.contextTokens.toLocaleString() : "0",
        contextFull: s.totalTokens ? s.totalTokens.toLocaleString() : "0",
        contextCompact: compactNumber(s.contextTokens || 0),
        contextFullCompact: compactNumber(s.totalTokens || 0),
        contextLimit: s.modelLimit ? s.modelLimit.toLocaleString() : "?",
        // Unknown window renders "?" instead of "0": a session whose model
        // is missing from the loaded catalog must not look like it has a
        // zero-token window.
        contextLimitCompact: s.modelLimit ? compactNumber(s.modelLimit) : "?",
        // Context gauges. These are derived from the percentage above, so a
        // template can show a moving bar without knowing the window size.
        contextBar: renderContextBar(s.modelLimit ? (s.contextTokens / s.modelLimit) * 100 : 0),
        contextBarWide: renderContextBar(s.modelLimit ? (s.contextTokens / s.modelLimit) * 100 : 0, 20),
        cost: typeof s.cost === "number" ? (s.cost === 0 ? "free" : `${s.currency || "$"}${s.cost.toFixed(4)}`) : `${s.currency || "$"}0`,
        costCompact: formatCompactCurrency(s.cost || 0, s.currency || "$"),
        prompts: s.promptCount ?? 0,
        promptsCompact: compactNumber(s.promptCount ?? 0),
        idle: s.state === STATE.WAITING ? "true" : "false",
        thinking: s.state === STATE.THINKING ? "true" : "false",
        typing: s.state === STATE.TYPING ? "true" : "false",
        waiting: s.state === STATE.WAITING ? "true" : "false",
        working: s.state === STATE.WORKING ? "true" : "false",
        asking: s.state === STATE.ASKING ? "true" : "false",
        compacting: s.state === STATE.COMPACTION ? "true" : "false",
        active: s.state !== STATE.WAITING ? "true" : "false",
    };
    if (Array.isArray(replacements) && replacements.length) {
        applyReplacements(d, replacements);
    }
    return d;
}

// Wildcard replacement engine.
// `from` may contain a leading and/or trailing `*` as wildcard.
// Interior `*` is not supported and the rule is skipped.
// Literal, case-sensitive. Empty `from` or `from` that is only wildcards is skipped.
export function applyReplacements(vars, rules) {
    if (!Array.isArray(rules) || !rules.length) return;
    const seen = new Set();
    for (const rule of rules) {
        if (!rule || typeof rule !== "object") continue;
        const from = rule.from;
        const to = rule.to;
        if (typeof from !== "string" || typeof to !== "string") continue;
        const varsArr = Array.isArray(rule.vars) ? rule.vars : [];
        if (!varsArr.length) continue;

        // Validate wildcard placement: * only at start and/or end, not interior.
        const inner = from.replace(/^\*+/, "").replace(/\*+$/, "");
        const hasInnerStar = inner.includes("*");
        if (hasInnerStar) continue;
        // from that is only wildcards (or empty) is invalid.
        if (inner.length === 0) continue;
        // from empty string is invalid.
        if (from.length === 0) continue;
        // Multiple leading/trailing * collapses to one (tolerate ** as *).
        const startsWithStar = from.startsWith("*");
        const endsWithStar = from.endsWith("*");
        const core = inner;

        for (const vn of varsArr) {
            if (typeof vn !== "string" || !vn) continue;
            // Skip unknown vars (allowlist enforced by config-resolver, but also guard here).
            if (!(vn in vars)) continue;
            const dedupKey = `${vn}\0${from}\0${to}`;
            if (seen.has(dedupKey)) continue;
            seen.add(dedupKey);

            const cur = String(vars[vn] ?? "");
            let next = cur;
            if (!startsWithStar && !endsWithStar) {
                // exact
                if (cur === core) next = to;
            } else if (startsWithStar && endsWithStar) {
                // contains: replace all occurrences (global)
                if (cur.includes(core)) next = cur.split(core).join(to);
            } else if (startsWithStar) {
                // suffix: *core -> ends with core
                if (cur.endsWith(core)) next = cur.slice(0, cur.length - core.length) + to;
            } else {
                // prefix: core* -> starts with core
                if (cur.startsWith(core)) next = to + cur.slice(core.length);
            }
            if (next !== cur) vars[vn] = next;
        }
    }
}

export function renderTemplate(template, vars) {
    if (!template) return "";
    let r = String(template);

    // 1. Conditional with comparison: {{#if var op "value" or value}}tb{{else}}fb{{/if}}
    const condRegex = /\{\{#if\s+(\w+)\s*(==|!=|>=|<=|>|<)\s*(?:"([^"]*)"|(\S+?))\s*\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g;
    r = r.replace(condRegex, (_, vn, op, qv, bv, tb, fb) => {
        const v = String(vars[vn] ?? "");
        const val = qv !== undefined ? qv : bv;
        let met = false;
        const n = parseFloat(v);
        const n2 = parseFloat(val);
        if (op === "==") met = v === val;
        else if (op === "!=") met = v !== val;
        else if (op === ">") met = !isNaN(n) && !isNaN(n2) && n > n2;
        else if (op === ">=") met = !isNaN(n) && !isNaN(n2) && n >= n2;
        else if (op === "<") met = !isNaN(n) && !isNaN(n2) && n < n2;
        else if (op === "<=") met = !isNaN(n) && !isNaN(n2) && n <= n2;
        return met ? (tb || "") : (fb || "");
    });

    // 2. Boolean conditional: {{#if var}}tb{{else}}fb{{/if}}
    const boolCondRegex = /\{\{#if\s+(\w+)\s*\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g;
    r = r.replace(boolCondRegex, (_, vn, tb, fb) => {
        const v = String(vars[vn] ?? "").trim().toLowerCase();
        const booleanValue = v === "true" || v === "1" || v === "yes";
        const effortValue = ["effort", "effortLower", "effortUpper", "effortCapital"].includes(vn)
            && v !== "";
        return (booleanValue || effortValue) ? (tb || "") : (fb || "");
    });

    // 3. Variable substitution: {var} or {var|fallback}
    const varRegex = /(?<!\{)\{(\w+)(?:\|([^}]*))?\}?\}?/g;
    r = r.replace(varRegex, (_, vn, fb) => {
        const value = vars[vn];
        // "?" is what getTemplateVars() writes for a field it cannot
        // resolve (no session yet, unknown model, unknown window). Treat
        // it as missing so an explicit {var|fallback} still applies
        // instead of leaking "?" into the presence.
        if (value !== undefined && value !== null && value !== "" && value !== "?") {
            return String(value);
        }
        if (fb !== undefined) return fb;
        return value === undefined || value === null ? "?" : String(value);
    });

    return r;
}

export function chooseTemplates(templates, state) {
    if (!templates) return DEFAULT_PRESENCE_TEMPLATES;
    const st = templates.byState && state ? templates.byState[state] : null;
    if (st) {
        return {
            details: st.details ?? templates.details,
            state: st.state ?? templates.state,
            largeImageText: st.largeImageText ?? templates.largeImageText ?? "OpenCode",
            smallImageText: st.smallImageText ?? templates.smallImageText ?? "",
        };
    }
    return templates;
}

export function selectIdleTemplates(templates) {
    if (templates?.idle && typeof templates.idle === "object") return templates.idle;
    return { details: "OpenCode · idle", state: "No active session", largeImageText: "OpenCode", smallImageText: "Idle" };
}

export function compactNumber(value) {
    const num = parseFloat(value);
    if (isNaN(num)) return String(value);
    if (Math.abs(num) < 1000) return Math.round(num).toLocaleString();

    let k = Math.round((num / 1000) * 10) / 10;
    if (k >= 1000) {
        let m = Math.round((num / 1_000_000) * 10) / 10;
        if (m >= 1000) {
            let b = Math.round((num / 1_000_000_000) * 10) / 10;
            return Number.isInteger(b) ? `${b}B` : `${b.toFixed(1)}B`;
        }
        return Number.isInteger(m) ? `${m}M` : `${m.toFixed(1)}M`;
    }
    return Number.isInteger(k) ? `${k}K` : `${k.toFixed(1)}K`;
}

export function formatCompactCurrency(value, currency = "$") {
    const num = parseFloat(value);
    if (isNaN(num) || num === 0) return `${currency}0 ∞`;
    if (num < 0.01) return `<${currency}0.01`;
    if (num < 1000) return `${currency}${num.toFixed(2)}`;

    let k = Math.round((num / 1000) * 10) / 10;
    if (k >= 1000) {
        let m = Math.round((num / 1_000_000) * 10) / 10;
        return Number.isInteger(m) ? `${currency}${m}M` : `${currency}${m.toFixed(1)}M`;
    }
    return Number.isInteger(k) ? `${currency}${k}K` : `${currency}${k.toFixed(1)}K`;
}

export function formatDuration(ms) {
    const sec = Math.floor(ms / 1000);
    const min = Math.floor(sec / 60);
    const hr = Math.floor(min / 60);
    if (hr > 0) return `${hr}h ${min % 60}m`;
    if (min > 0) return `${min}m ${sec % 60}s`;
    return `${sec}s`;
}

export function truncate(s, max) {
    if (!s) return s;
    return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

export function withTimeout(promise, ms, label) {
    return Promise.race([
        promise,
        new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timed out after ${ms}ms`)), ms).unref?.()),
    ]);
}
