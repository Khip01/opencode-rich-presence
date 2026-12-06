# Presence Templates

The project has a shared template catalog at
<https://khip01.github.io/opencode-rich-presence/templates/>.

All templates use one catalog. They are identified by name and author, not by
an official or community category.

## Previewing the website locally

From the repository root, run:

```bash
npm run site:preview
```

Then open these URLs in your browser:

```text
http://127.0.0.1:4173/
http://127.0.0.1:4173/templates/
```

The command validates the templates, generates the catalog, and starts a
small dependency-free static server. Stop it with `Ctrl+C`. To use another
port:

```bash
npm run site:preview -- --port 8080
```

The catalog lists templates in a responsive grid, paginated to fit the
viewport. `Save` keeps a template at the top of the list, `Hide` removes it
from the default view, and `Compare` opens two previews side by side. Saved
and hidden marks are stored in the browser's `localStorage`; they are per
browser and are never sent to the server. Use `Show template detail` to open a
side-by-side detail pane without covering the catalog. The pane contains the
template preview, author credit, copy/download actions, and its JSON source.

Each entry carries an origin badge next to the author credit:

- `Hand-crafted`: a person designed, reviewed, and customized the wording.
- `Human-tuned`: AI supplied a draft, then a person substantially tuned it.
- `AI-forged`: a model produced it end to end, with no human wording pass.

The badge comes from the `origin` field in `template.json`, so it is a claim
the author makes rather than something the catalog can verify. Choose the
value that matches what actually happened.

The generated catalog is written to `site/generated/`, which is ignored and
is not committed or included in the npm package.

## Using a template

1. Open the [template catalog](https://khip01.github.io/opencode-rich-presence/templates/).
2. Choose a template and copy its JSON with the `Copy JSON` button. Some
   templates copy two keys, `presence` and `replacements`.
3. Open `~/.config/opencode/discord-config.json`.
4. Merge the copied keys: replace `presence`, and add `replacements` only when
   the template includes it.
5. Preserve your own `discordAppId`, image settings, currency, and any other
   configuration outside those two keys.
6. Restart OpenCode if the change is not reflected immediately.

Templates contain data only. They cannot run commands or change the daemon.

## Included styles

The starter catalog includes deliberately different information designs:

- `Compact Stats`, a dense one-line readout of context, cost, and prompts.
- `State Headline`, state first and everything else secondary.
- `ASCII Pipeline`, a compact progress readout for build sessions.
- `Operator Console`, a terminal-like operator view with explicit gates.
- `Focus Ledger`, a quiet context and cost ledger for long sessions.
- `Focus Context`, context capacity first with a minimal trail.
- `Release Control`, a release-room workflow for build and handoff work.
- `Incident Console`, a status-first view for blocked or operational work.
- `Cost Meter`, spend first, context and prompts second.
- `Prompt Throttle`, prompt count first for throughput-minded sessions.
- `Session Clock`, elapsed time first with one live number per phase.
- `Context Gauge`, the context window drawn as a block gauge.
- `Token Audit`, exact token counts for auditable budgets.
- `Handoff Brief`, the phase as a handoff note to the operator.
- `Provider Route`, which provider and model serve the session.
- `Compaction Watch`, context capacity and compaction called out explicitly.
- `Command Deck`, keyed actions for the current phase.
- `Provider Label`, a replacements demo that relabels raw provider ids.
- `Mode Dictionary`, a replacements demo that turns `build` into `Building`.
- `Effort Scale`, a replacements demo that spells out reasoning effort.
- `Quiet Status`, one plain word and one number, nothing more.
- `Session Signature`, the maintainer's own working setup: model, effort, and
  mode first, then state, context, and prompt count.

These are examples of information design, not visual themes. Discord renders
plain text, so a template cannot change colors, fonts, or the card layout. You
can copy their wording, combine ideas, or request a different direction.

## Requesting a template

You do not need to create a file to request a template. Use the
[template request form](https://github.com/Khip01/opencode-rich-presence/issues/new?template=template-request.yml)
to describe the tone, the states, and the information you want to see.

Requests are reviewed before they become catalog entries. This keeps the
repository from accumulating files for ideas that have not been accepted.

## Contributing a template

Accepted templates live in one directory under `templates/`:

```text
templates/
  my-template/
    template.json
```

The catalog renders each template inside a Discord-style Rich Presence
activity preview. The preview uses the template's `details` and `state` values
with sample session data. The activity frame, OpenCode artwork, app name,
elapsed time, and other Discord layout elements stay consistent across
templates. The preview cycles through Working, Thinking, Typing, Asking,
Compaction, and Waiting for command using the template's actual state entries.
The animation pauses outside the viewport and respects reduced-motion settings.
The mockup is a visual preview only. It does not connect to Discord.

The `template.json` file must include an author and all six states:

```json
{
    "schemaVersion": 1,
    "id": "my-template",
    "name": "My Template",
    "version": "1.0.0",
    "author": {
        "name": "Your display name",
        "github": "your-github-name"
    },
    "license": "MIT",
    "description": "A short description of the information this shows.",
    "compatibleWith": ">=3.6.7",
    "presence": {
        "details": "{modelName} · {mode}",
        "state": "{state} · {contextPercent}% ctx",
        "byState": {
            "Waiting for command": {
                "details": "{modelName} · idle",
                "state": "{promptsCompact} prompts · {elapsed}"
            },
            "Working": {
                "details": "{modelName} · working",
                "state": "{contextPercent}% ctx · {contextCompact} tok"
            },
            "Thinking": {
                "details": "{modelName} · reasoning",
                "state": "{contextPercent}% ctx · {costCompact}"
            },
            "Typing": {
                "details": "{modelName} · writing",
                "state": "{promptsCompact} prompts · {elapsed}"
            },
            "Asking": {
                "details": "{modelName} · input needed",
                "state": "{mode} access · {contextPercent}% ctx"
            },
            "Compaction": {
                "details": "{modelName} · rotating context",
                "state": "{contextCompact}/{contextLimitCompact} tok"
            }
        },
        "idle": {
            "details": "OpenCode · idle",
            "state": "No active session"
        },
        "home": {
            "details": "OpenCode",
            "state": "Ready"
        }
    }
}
```

## Variables and replacements

Templates are plain text with placeholders. The daemon substitutes live session
values before sending the presence. `{var}` inserts a value, `{var|fallback}`
inserts a fallback when the value is missing, and
`{{#if var}}...{{else}}...{{/if}}` renders a block conditionally. The full list
of variables is in `templates/AGENTS.md` and `docs/CUSTOMIZATION.md`.

A template may also include an optional `replacements` array. Rules rewrite
variable values before rendering, using the same shape as the top-level config:

```json
"replacements": [
    { "vars": ["mode"], "from": "build", "to": "Building" },
    { "vars": ["modelName"], "from": "* Free", "to": "" }
]
```

Matching is case-sensitive, and `*` is allowed only at the start and/or end of
`from`. A rule must target at least one variable the template uses; otherwise
it would have no visible effect. The site copy button includes `replacements`
next to `presence` so a template stays self-contained.

Run the checks before opening a Pull Request:

```bash
npm run validate:templates
npm run site:build
```

The validator checks template IDs, metadata, authors, supported states, state
coverage, duplicate rendered states, plain-text rules, Discord field length,
template variables, and replacement rules. The Pages workflow builds the
catalog automatically after the change is merged.

Agent contributors must follow `templates/AGENTS.md`, which documents the same
rules with the reasoning behind each one.
