#!/usr/bin/env node

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeDiscordPreview, replacementExamples } from "./lib/template-preview.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TEMPLATES_DIR = join(ROOT, "templates");
const GENERATED_DIR = join(ROOT, "site", "generated");
const PACKAGE = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf-8"));
const REPOSITORY = process.env.GITHUB_REPOSITORY || "Khip01/opencode-rich-presence";
const RAW_BASE = `https://raw.githubusercontent.com/${REPOSITORY}/main/templates`;

rmSync(GENERATED_DIR, { recursive: true, force: true });
mkdirSync(GENERATED_DIR, { recursive: true });

const templates = [];
for (const entry of readdirSync(TEMPLATES_DIR, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name === "schema") continue;
    const directory = join(TEMPLATES_DIR, entry.name);
    const templatePath = join(directory, "template.json");
    if (!existsSync(templatePath)) continue;
    const template = JSON.parse(readFileSync(templatePath, "utf-8"));
    const replacements = Array.isArray(template.replacements) ? template.replacements : [];
    templates.push({
        id: template.id,
        name: template.name,
        version: template.version,
        author: template.author,
        contributors: template.contributors || [],
        origin: ["human", "hybrid"].includes(template.origin) ? template.origin : "ai",
        license: template.license,
        description: template.description,
        compatibleWith: template.compatibleWith,
        homepage: template.homepage || null,
        replacements,
        replaceCount: replacements.length,
        replacementExamples: replacementExamples(template),
        // What a user actually copies. Replacements live next to `presence`
        // in discord-config.json, so shipping them with the presence keeps a
        // template self-contained.
        copyPayload: replacements.length > 0 ? { presence: template.presence, replacements } : { presence: template.presence },
        discordPreview: makeDiscordPreview(template),
        downloadUrl: `${RAW_BASE}/${template.id}/template.json`,
        template,
    });
}

writeFileSync(
    join(GENERATED_DIR, "catalog.json"),
    JSON.stringify({ schemaVersion: 1, projectVersion: PACKAGE.version, templates }, null, 2) + "\n",
    "utf-8",
);
console.log(`Built site catalog: ${templates.length} template(s).`);
