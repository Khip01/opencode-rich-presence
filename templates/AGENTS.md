# Template Contribution Rules (for agents)

This file is the contract for any automated agent that opens a Pull Request
adding or changing an entry in `templates/`. Read the root `AGENTS.md` first
for workflow rules, then follow this file exactly.

A catalog entry is a data file. It cannot execute code, and the maintainers do
not review it like a program. That is why the rules below are strict and
mechanical: the validator enforces them, so a PR that breaks them will fail CI.

## 1. What a template actually controls

A template only rewrites the two text lines Discord shows inside the activity
card:

- `details`: the first line under the application name.
- `state`: the second line.

Everything else is fixed by the plugin and the Discord client:

| Element | Controlled by | Can a template change it? |
| --- | --- | --- |
| Application name | plugin config | No |
| Application artwork | Discord asset upload | No |
| Card background | Discord client | No |
| Text color | Discord client | No |
| Font | Discord client | No |
| Elapsed timer format | Discord client | No |
| `details` text | template | Yes |
| `state` text | template | Yes |
| Hover text for the artwork | template | Yes |

Discord Rich Presence renders plain text. There is no color channel, no
markdown, no font selection, and no layout control. A template named after a
color is therefore describing something the user will never see. The
validator rejects color words in `id` and `name`.

## 2. Name the template after its information design

Name the template after what it makes visible, not how it looks.

Good names describe structure or intent:

- `compact-stats`: dense numeric readout
- `state-headline`: state first, everything else secondary
- `ascii-pipeline`: ASCII progress markers
- `focus-ledger`: context and cost ledger
- `incident-console`: status-first operational readout

Rejected names describe appearance:

- `neon-blue`, `dark-mode`, `gold-theme`, `monochrome`, `gradient`, `pastel`

Banned words in `id` and `name` (case-insensitive, any token):
black, white, gray, grey, silver, red, crimson, scarlet, orange, amber,
yellow, gold, lime, green, emerald, teal, cyan, aqua, blue, navy, indigo,
violet, purple, magenta, pink, rose, brown, maroon, neon, pastel,
monochrome, gradient, rainbow, dark, light, theme, color, colour.

## 3. Required file layout

One directory per template. The directory name must equal `id`.

```text
templates/
  my-template-name/
    template.json
```

Do not add any other file to the directory. The validator rejects stray
assets, screenshots, notes, and preview images. The site renders its own
preview from `template.json`, and Discord artwork is uploaded to the Discord
application, not stored here.

## 4. Required metadata

Every `template.json` must contain exactly these keys, with no extras. The
optional `replacements` array is covered in section 12.

```json
{
    "schemaVersion": 1,
    "id": "my-template-name",
    "name": "My Template Name",
    "version": "1.0.0",
    "author": {
        "name": "Your display name",
        "github": "your-github-username"
    },
    "origin": "human",
    "license": "MIT",
    "description": "One sentence about what information this shows.",
    "compatibleWith": ">=3.6.7",
    "presence": {}
}
```

Rules:

- `schemaVersion` is the number `1`, not a string.
- `id` is lowercase kebab-case and matches the directory name.
- `version` is `MAJOR.MINOR.PATCH`. Start at `1.0.0`. Bump it when you change
  wording that users will notice.
- `author.github` must be a real GitHub username. Credit the actual author.
- `origin` is `human`, `hybrid`, or `ai`. Use `human` when a person designed,
  reviewed, and customized the wording. Use `hybrid` when AI supplied a draft
  but a person substantially tuned it. Use `ai` when a model produced it end
  to end with no human wording pass. The catalog shows this as a badge, so an
  honest value matters more than a flattering one.
- If someone else helped, add `contributors` as an array of the same shape.
- `license` is a short identifier such as `MIT`.
- `compatibleWith` is the minimum plugin version the template targets.

## 5. Complete every state

The site preview plays the full lifecycle, and users copy the whole object.
`presence.byState` must define all six states, spelled exactly:

- `Working`
- `Thinking`
- `Typing`
- `Asking`
- `Compaction`
- `Waiting for command`

Also define `idle` and `home`. A missing state falls back to the default
wording, which looks broken next to the others, so the validator rejects it.

Each state entry may set `details`, `state`, `largeImageText`, and
`smallImageText`. At least one field is required.

## 6. Every state must say something different

The validator renders all six states with sample data and rejects duplicates.
Two states that render identical text are a bug: the user sees no change when
the session moves. Vary the wording, not just punctuation.

Weak:

```json
"Working":  { "details": "GPT 6.1 Sol", "state": "Working" },
"Thinking": { "details": "GPT 6.1 Sol", "state": "Thinking" }
```

Strong:

```json
"Working":  { "details": "Running tools · GPT 6.1 Sol", "state": "70% ctx · 277K tok" },
"Thinking": { "details": "Reasoning · GPT 6.1 Sol",   "state": "71% ctx · 281K tok" }
```

## 7. Respect the Discord text limit

Discord truncates each field at 128 characters. The validator renders every
state with sample data and fails if any field exceeds that limit. Leave a
margin: aim for 90 characters or fewer so real model names and costs still fit.

## 8. Plain text only

Rejected in any rendered field:

- ANSI escape sequences
- Markdown markers: `**`, `__`, `~~`, backticks
- Line breaks

Emoji are allowed. Discord renders them as ordinary text in the activity
card, so they are a valid way to make a template readable at a glance.

ASCII symbols that read as structure are allowed and encouraged:

```text
[##....]  [..##..]  [!!....]  [####..]
> >> .. .... !? [] --
```

Use them to encode progress or phase, not decoration.

## 9. Allowed template variables

Only these variables are substituted. Unknown variables fail validation.

Session identity and model:

- `{model}` full raw model id
- `{modelCode}` short model code
- `{modelName}` title-cased human name
- `{modelNameLower}` lowercase name
- `{provider}`
- `{effort}`, `{effortLower}`, `{effortUpper}`, `{effortCapital}`
- `{mode}`
- `{state}`
- `{sessionId}`, `{id}`
- `{elapsed}`

Context and usage:

- `{context}`, `{contextCompact}`
- `{contextFull}`, `{contextFullCompact}`
- `{contextLimit}`, `{contextLimitCompact}`
- `{contextPercent}`
- `{contextBar}` (10 cells, derived from the live context percentage)
- `{contextBarWide}` (20 cells, derived from the live context percentage)
- `{cost}`, `{costCompact}`
- `{prompts}`, `{promptsCompact}`

Boolean state flags:

- `{idle}`, `{thinking}`, `{typing}`, `{waiting}`, `{working}`, `{asking}`,
  `{compacting}`, `{active}`

Note that `{contextPercent}` is a bare number such as `70` or `70.0`. Add the
`%` sign yourself, for example `{contextPercent}% ctx`.
The bar variables already contain their block characters. Wrap them in a
separator such as `[{contextBar}]`; they are recalculated whenever the plugin
refreshes the rendered presence.

## 10. Conditionals

Two forms are supported:

```text
{{#if asking}}permission needed{{else}}working{{/if}}
{{#if contextPercent > 80}}context nearly full{{/if}}
```

Rules:

- Close every block with `{{/if}}`.
- `{{else}}` is optional.
- Keep conditionals shallow; nested blocks inside a 128-character field read
  badly.
- The site preview renders conditionals with sample values. If a branch never
  appears in the preview it is untested, so keep branches meaningful.

## 11. Fallbacks

Use `{var|fallback}` when a value may be missing:

```text
{modelName|OpenCode}
```

An unresolved `?` is treated as missing by the renderer, so a fallback still
applies. This prevents `? (?)` from reaching a public profile.

## 12. Replacements (optional)

A template may ship `replacements` rules when raw values would read poorly in
the card. Rules rewrite variables before rendering and are applied to every
template, so they must stay narrow and honest.

```json
"replacements": [
    { "vars": ["mode"], "from": "build", "to": "Building" },
    { "vars": ["modelName"], "from": "* Free", "to": "" }
]
```

Rules:

- `vars` is 1 to 12 entries, and at least one entry must be a variable the
  template actually uses. Extra targets are allowed so the rule stays
  consistent across the shared config, but a rule that touches none of the
  template's own variables is rejected because it would silently do nothing.
- `from` and `to` are strings. `from` is 1 to 64 characters, `to` is 0 to 64.
- Matching is case-sensitive.
- `*` is allowed only at the start and/or end of `from`, never in the middle.
- Include at most 12 rules.
- Only add a replacement when it makes a real difference. Do not ship a rule
  that rewrites a value incompatibly with other templates, and do not strip
  data the user needs (prices, model names) without saying so in the
  description.

Prefer a template-specific phrasing over a broad replacement. If a variable
is already readable, leave it alone.

## 13. Local validation before opening a PR

Run both commands from the repository root and fix every error:

```bash
npm run validate:templates
npm run site:build
```

`validate:templates` checks structure, naming, banned words, state coverage,
distinct states, field length, plain-text rules, and replacement rules.
`site:build` regenerates the catalog and renders the preview data.

Then check the catalog visually:

```bash
npm run site:preview
```

Open `http://127.0.0.1:4173/templates/` and confirm:

- the details and state lines fit without ellipsis
- all six states read as distinct
- nothing looks like a broken template
- the preview matches the wording you intended

Stop the preview server when finished.

## 14. Pull Request expectations

Open one PR per template. The PR must include:

- the new `templates/<id>/template.json`
- a title in Conventional Commits form, for example
  `feat(templates): add compact-stats presence template`
- a body listing the states you designed and the information priority
- confirmation that both validation commands pass

Do not modify unrelated templates, the schema, the site, or the plugin in the
same PR. Do not add a template that duplicates an existing one with different
punctuation.

## 15. Common rejection reasons

- Named after a color or theme.
- Only defines `Working` and leaves the other five states missing.
- Every state says the same thing.
- Uses markdown or ANSI escapes.
- Adds a screenshot or preview image to the template directory.
- Uses a variable that is not in the allowlist.
- Renders one field longer than 128 characters.
- Credits the wrong author or uses a placeholder GitHub username.
- Adds a replacement rule that targets a variable the template never uses.
- Changes several templates or unrelated files in one commit.

## 16. Optional request path

If you only have an idea and no JSON yet, open the template request issue form
instead of a Pull Request. A request does not create a repository file.
Accepted requests still become catalog entries through a reviewed PR.
