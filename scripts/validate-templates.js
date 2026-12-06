#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { STATE, VALID_TEMPLATE_VARS } from "../src/shared/constants.js";
import { PREVIEW_STATES, makeDiscordPreview } from "./lib/template-preview.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
// Tests point this at a sandbox directory so negative fixtures can be
// validated without touching the committed catalog.
const TEMPLATES_DIR = process.env.ORP_TEMPLATES_DIR || join(ROOT, "templates");
const TEMPLATE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

// Discord Rich Presence renders plain text. It has no color channel, so a
// template that claims a color promises something the client can never show.
// These words are banned in ids and names so the catalog stays honest about
// what a preset actually changes.
const COLOR_WORDS = [
    "black", "white", "gray", "grey", "silver", "red", "crimson", "scarlet",
    "orange", "amber", "yellow", "gold", "lime", "green", "emerald", "teal",
    "cyan", "aqua", "blue", "navy", "indigo", "violet", "purple", "magenta",
    "pink", "rose", "brown", "maroon", "neon", "pastel", "monochrome",
    "gradient", "rainbow", "dark", "light", "theme", "color", "colour",
];

// Discord renders plain text only. Markdown and terminal escapes show up as
// literal characters, so reject them instead of letting them reach a profile.
const ANSI_RE = /\u001b\[[0-9;]*m/;
const MARKDOWN_RE = /(\*\*|__|~~|`)/;

const MAX_DISCORD_FIELD = 128;

const ALLOWED_PRESENCE_KEYS = new Set([
    "details",
    "state",
    "largeImageText",
    "smallImageText",
    "byState",
    "idle",
    "home",
]);
const ALLOWED_STATE_KEYS = new Set([
    "_note",
    "details",
    "state",
    "largeImageText",
    "smallImageText",
]);
const ALLOWED_TEMPLATE_KEYS = new Set([
    "schemaVersion",
    "id",
    "name",
    "version",
    "author",
    "origin",
    "contributors",
    "license",
    "description",
    "compatibleWith",
    "homepage",
    "replacements",
    "presence",
]);

// How a template came to exist. The catalog shows this as a badge so a
// reader knows whether the wording was reviewed by a person or produced
// end to end by a model.
const ALLOWED_ORIGINS = new Set(["human", "ai", "hybrid"]);

const ALLOWED_RULE_KEYS = new Set(["vars", "from", "to"]);

function fail(errors) {
    for (const error of errors) console.error(`Template validation: ${error}`);
    process.exitCode = 1;
}

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function checkString(errors, value, label, { min = 1, max = 512 } = {}) {
    if (typeof value !== "string" || value.length < min || value.length > max) {
        errors.push(`${label} must be a string with ${min}-${max} characters`);
        return false;
    }
    return true;
}

function checkPerson(errors, person, label) {
    if (!isObject(person)) {
        errors.push(`${label} must be an object`);
        return;
    }
    for (const key of Object.keys(person)) {
        if (key !== "name" && key !== "github") errors.push(`${label}.${key} is not allowed`);
    }
    checkString(errors, person.name, `${label}.name`, { max: 80 });
    if (
        !checkString(errors, person.github, `${label}.github`, { max: 39 }) ||
        !/^[A-Za-z0-9-]+$/.test(person.github)
    ) {
        errors.push(`${label}.github must be a GitHub username`);
    }
}

function collectStrings(value, output = []) {
    if (typeof value === "string") output.push(value);
    else if (Array.isArray(value)) for (const item of value) collectStrings(item, output);
    else if (isObject(value)) for (const item of Object.values(value)) collectStrings(item, output);
    return output;
}

function validateTemplateVariables(errors, template, label) {
    const unknown = new Set();
    const direct = /(?<!\{)\{([A-Za-z][A-Za-z0-9]*)(?:\|[^{}]*)?\}(?!\})/g;
    const condition = /\{\{#if\s+([A-Za-z][A-Za-z0-9]*)/g;
    for (const text of collectStrings(template)) {
        for (const match of text.matchAll(direct)) {
            if (!VALID_TEMPLATE_VARS.has(match[1])) unknown.add(match[1]);
        }
        for (const match of text.matchAll(condition)) {
            if (!VALID_TEMPLATE_VARS.has(match[1])) unknown.add(match[1]);
        }
    }
    for (const variable of unknown) errors.push(`${label} uses unsupported template variable {${variable}}`);
}

function checkRenderedText(errors, value, label) {
    if (typeof value !== "string") return;
    if (ANSI_RE.test(value)) errors.push(`${label} contains an ANSI escape sequence`);
    if (MARKDOWN_RE.test(value)) errors.push(`${label} contains markdown markers, which Discord renders literally`);
}

function usedVariables(template) {
    const used = new Set();
    for (const text of collectStrings(template)) {
        for (const match of text.matchAll(/(?<!\{)\{([A-Za-z][A-Za-z0-9]*)(?:\|[^{}]*)?\}(?!\})/g)) used.add(match[1]);
        for (const match of text.matchAll(/\{\{#if\s+([A-Za-z][A-Za-z0-9]*)/g)) used.add(match[1]);
    }
    return used;
}

function validateReplacements(errors, replacements, presence, label) {
    if (!Array.isArray(replacements)) {
        errors.push(`${label} must be an array`);
        return;
    }
    if (replacements.length === 0) {
        errors.push(`${label} must not be empty when present`);
        return;
    }
    if (replacements.length > 12) {
        errors.push(`${label} must contain at most 12 rules`);
    }
    const used = usedVariables(presence || {});
    replacements.forEach((rule, index) => {
        const ruleLabel = `${label}[${index}]`;
        if (!isObject(rule)) {
            errors.push(`${ruleLabel} must be an object`);
            return;
        }
        for (const key of Object.keys(rule)) {
            if (!ALLOWED_RULE_KEYS.has(key)) errors.push(`${ruleLabel}.${key} is not allowed`);
        }
        let varsOk = false;
        let usedTargets = 0;
        if (!Array.isArray(rule.vars) || rule.vars.length < 1 || rule.vars.length > 12) {
            errors.push(`${ruleLabel}.vars must be an array with 1-12 entries`);
        } else {
            varsOk = true;
            for (const name of rule.vars) {
                if (typeof name !== "string" || !VALID_TEMPLATE_VARS.has(name)) {
                    errors.push(`${ruleLabel}.vars contains unsupported variable ${JSON.stringify(name)}`);
                    varsOk = false;
                } else if (used.has(name)) {
                    usedTargets += 1;
                }
            }
            if (varsOk && usedTargets === 0) {
                errors.push(
                    `${ruleLabel} targets variables the presence never uses; the rule would have no visible effect in this template`,
                );
            }
        }
        if (!varsOk && !Array.isArray(rule.vars)) return;
        if (!checkString(errors, rule.from, `${ruleLabel}.from`, { max: 64 })) return;
        checkString(errors, rule.to, `${ruleLabel}.to`, { min: 0, max: 64 });
        const inner = rule.from.replace(/^\*+/, "").replace(/\*+$/, "");
        if (inner.length === 0) {
            errors.push(`${ruleLabel}.from must not be only wildcards`);
        } else if (inner.includes("*")) {
            errors.push(`${ruleLabel}.from may use * only at the start and/or end, not in the middle`);
        }
    });
}

function validateStateTemplate(errors, value, label) {
    if (!isObject(value)) {
        errors.push(`${label} must be an object`);
        return;
    }
    for (const key of Object.keys(value)) {
        if (!ALLOWED_STATE_KEYS.has(key)) errors.push(`${label}.${key} is not allowed`);
        else if (key !== "_note") checkString(errors, value[key], `${label}.${key}`);
        else checkString(errors, value[key], `${label}.${key}`, { max: 200 });
    }
    if (!Object.keys(value).some((key) => key !== "_note")) {
        errors.push(`${label} must define at least one presence field`);
    }
    for (const field of ["details", "state", "largeImageText", "smallImageText"]) {
        checkRenderedText(errors, value[field], `${label}.${field}`);
    }
}

function validatePresence(errors, presence, label) {
    if (!isObject(presence)) {
        errors.push(`${label} must be an object`);
        return;
    }
    for (const key of Object.keys(presence)) {
        if (!ALLOWED_PRESENCE_KEYS.has(key)) {
            errors.push(`${label}.${key} is not allowed`);
            continue;
        }
        if (key === "byState") {
            if (!isObject(presence[key])) {
                errors.push(`${label}.byState must be an object`);
                continue;
            }
            for (const stateName of Object.keys(presence[key])) {
                if (!Object.values(STATE).includes(stateName)) {
                    errors.push(`${label}.byState.${stateName} is not a supported state`);
                    continue;
                }
                validateStateTemplate(errors, presence[key][stateName], `${label}.byState.${stateName}`);
            }
            for (const stateName of PREVIEW_STATES) {
                if (!presence.byState[stateName]) {
                    errors.push(`${label}.byState is missing "${stateName}"; the catalog previews every state`);
                }
            }
        } else if (key === "idle" || key === "home") {
            validateStateTemplate(errors, presence[key], `${label}.${key}`);
        } else {
            checkString(errors, presence[key], `${label}.${key}`);
            checkRenderedText(errors, presence[key], `${label}.${key}`);
        }
    }
    if (Object.keys(presence).length === 0) errors.push(`${label} must not be empty`);
}

function validateRenderedPreview(errors, template, label) {
    const preview = makeDiscordPreview(template);
    const seen = new Set();
    for (const scene of preview.states) {
        for (const field of ["details", "state", "largeImageText", "smallImageText"]) {
            const value = scene[field] || "";
            if (value.length > MAX_DISCORD_FIELD) {
                errors.push(
                    `${label}: ${scene.key} ${field} renders ${value.length} characters; Discord allows ${MAX_DISCORD_FIELD}`,
                );
            }
            checkRenderedText(errors, value, `${label}: ${scene.key} ${field}`);
        }
        const pair = `${scene.details}\u0000${scene.state}`;
        if (!seen.has(pair)) seen.add(pair);
    }
    if (seen.size < PREVIEW_STATES.length) {
        errors.push(
            `${label}: states render duplicate details/state pairs (${seen.size}/${PREVIEW_STATES.length} distinct); ` +
                "each state must show something different",
        );
    }
}

function colorWordIn(value) {
    const tokens = String(value).toLowerCase().split(/[^a-z]+/).filter(Boolean);
    return tokens.find((token) => COLOR_WORDS.includes(token));
}

function validateNaming(errors, template, label) {
    for (const [field, value] of [
        ["id", template.id],
        ["name", template.name],
    ]) {
        const word = colorWordIn(value || "");
        if (word) {
            errors.push(
                `${label}: ${field} uses "${word}", a color-based name. Discord does not render template colors; ` +
                    "name the template after the information it shows",
            );
        }
    }
}

function validateTemplate(template, directoryName, filePath) {
    const errors = [];
    const label = relative(ROOT, filePath);
    if (!isObject(template)) {
        errors.push(`${label} must contain a JSON object`);
        return errors;
    }
    for (const key of Object.keys(template)) {
        if (!ALLOWED_TEMPLATE_KEYS.has(key)) errors.push(`${label}: ${key} is not allowed`);
    }
    if (template.schemaVersion !== 1) errors.push(`${label}: schemaVersion must be 1`);
    if (!checkString(errors, template.id, `${label}: id`, { max: 64 }) || !TEMPLATE_ID_RE.test(template.id || "")) {
        errors.push(`${label}: id must be lowercase kebab-case`);
    }
    if (template.id !== directoryName) errors.push(`${label}: id must match directory ${directoryName}`);
    checkString(errors, template.name, `${label}: name`, { max: 80 });
    if (!checkString(errors, template.version, `${label}: version`, { max: 32 }) || !VERSION_RE.test(template.version || "")) {
        errors.push(`${label}: version must use MAJOR.MINOR.PATCH format`);
    }
    checkPerson(errors, template.author, `${label}: author`);
    if (!ALLOWED_ORIGINS.has(template.origin)) {
        errors.push(`${label}: origin must be "human", "ai", or "hybrid"`);
    }
    if (template.contributors !== undefined) {
        if (!Array.isArray(template.contributors) || template.contributors.length > 20) {
            errors.push(`${label}: contributors must be an array with at most 20 entries`);
        } else {
            template.contributors.forEach((person, index) => checkPerson(errors, person, `${label}: contributors[${index}]`));
        }
    }
    checkString(errors, template.license, `${label}: license`, { max: 64 });
    checkString(errors, template.description, `${label}: description`, { max: 500 });
    checkString(errors, template.compatibleWith, `${label}: compatibleWith`, { max: 64 });
    if (template.homepage !== undefined) checkString(errors, template.homepage, `${label}: homepage`, { max: 300 });
    validateNaming(errors, template, label);
    validatePresence(errors, template.presence, `${label}: presence`);
    if (template.replacements !== undefined) {
        validateReplacements(errors, template.replacements, template.presence, `${label}: replacements`);
    }
    validateTemplateVariables(errors, template.presence, label);
    if (isObject(template.presence)) validateRenderedPreview(errors, template, label);
    return errors;
}

if (!existsSync(TEMPLATES_DIR)) {
    fail([`missing templates directory: ${TEMPLATES_DIR}`]);
} else {
    const errors = [];
    const entries = readdirSync(TEMPLATES_DIR, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== "schema")
        .sort((a, b) => a.name.localeCompare(b.name));
    if (entries.length === 0) errors.push("no template directories found");
    for (const entry of entries) {
        const dir = join(TEMPLATES_DIR, entry.name);
        const filePath = join(dir, "template.json");
        if (!existsSync(filePath) || !statSync(filePath).isFile()) {
            errors.push(`${relative(ROOT, dir)} is missing template.json`);
            continue;
        }
        let template;
        try {
            template = JSON.parse(readFileSync(filePath, "utf-8"));
        } catch (error) {
            errors.push(`${relative(ROOT, filePath)} is not valid JSON: ${error.message}`);
            continue;
        }
        errors.push(...validateTemplate(template, entry.name, filePath));
        const unexpected = readdirSync(dir, { withFileTypes: true })
            .filter((item) => item.isFile() && item.name !== "template.json");
        for (const item of unexpected) errors.push(`${relative(ROOT, join(dir, item.name))} is not an allowed template asset`);
    }
    if (errors.length > 0) fail(errors);
    else console.log(`Template validation passed: ${entries.length} template(s).`);
}
