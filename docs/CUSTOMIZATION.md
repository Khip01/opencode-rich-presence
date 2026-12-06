# Customization

`discord-config.json` controls everything Discord displays. Edit it to customize your Rich Presence.

## File Location

`~/.config/opencode/discord-config.json`

(OpenCode normalizes this path on Windows too: `%USERPROFILE%\.config\opencode\`)

## Minimal Config

```json
{
  "discordAppId": "YOUR_APP_ID",
  "discordLargeImageKey": "your-asset-key",
  "discordLargeImageText": "OpenCode",
  "currency": "$",
  "replacements": [
    { "vars": ["model", "modelName", "modelCode", "modelNameLower"], "from": "* Free", "to": "" },
    { "vars": ["mode"], "from": "plan", "to": "Planning" },
    { "vars": ["mode"], "from": "build", "to": "Building" }
  ]
}
```

| Field | Description |
|-------|-------------|
| `discordAppId` | Discord Application ID (required for custom branding; otherwise uses fallback) |
| `discordLargeImageKey` | Rich Presence large image asset key |
| `discordLargeImageText` | Hover text on the large image |
| `currency` | Currency symbol for cost formatting (default `$`) |
| `replacements` | Wildcard text replacements on template variables (see Replacements) |
| `presence` | Template overrides (see below) |

## Presence Template Catalog

You can start from an existing design instead of building every presence field
from scratch. The [presence template catalog](https://khip01.github.io/opencode-rich-presence/templates/)
contains a variety of ready-to-use templates for `discord-config.json`.

Each catalog entry includes:

- A Discord-style preview that cycles through the supported activity states.
- The template name, author credit, and origin badge.
- A detail view with the template description and replacement examples.
- Paste-ready JSON that can be copied directly from the catalog.

### Applying a catalog template

1. Open the [presence template catalog](https://khip01.github.io/opencode-rich-presence/templates/).
2. Open a template's detail view and review its preview, description, and replacement examples.
3. Select `Copy JSON`. The copied payload contains the `presence` object and,
   when the template uses them, the top-level `replacements` array. Catalog
   metadata such as the author, origin, version, and description is not part of
   this paste-ready payload.
4. Open `~/.config/opencode/discord-config.json` and merge the copied keys into
   your existing configuration. Replace `presence`, and add or replace
   `replacements` only when the template includes that key.
5. Keep your own `discordAppId`, image settings, currency, and any other
   configuration outside those keys.
6. Restart OpenCode if the new wording is not reflected immediately.

The catalog templates are starting points, not locked themes. You can edit the
copied variables, state text, conditionals, and replacement rules to fit your
workflow. The [template guide](./TEMPLATES.md) explains the catalog format and
how to contribute a new template.

## Available Variables

| Variable | Example | Description |
|---|---|---|
| `{model}` | `oc/muse-spark-1.2-contributor-free` | Model full code (raw, with provider prefix) |
| `{modelCode}` | `muse-spark-1.2-contributor-free` | Model code only (provider prefix stripped, after last `/`) |
| `{modelName}` | `Muse Spark 1.2 Contributor Free` | Human-readable Title Case (Code with `-`/`_`/`:` replaced by space, `.` preserved) |
| `{modelNameLower}` | `muse spark 1.2 contributor free` | Human-readable lowercase (same as `modelName`, lowercased) |
| `{effort}` | `high` or `""` | Resolved model reasoning effort, empty when unavailable |
| `{effortLower}` | `high` or `""` | Effort normalized to lowercase |
| `{effortUpper}` | `HIGH` or `""` | Effort normalized to uppercase |
| `{effortCapital}` | `High` or `""` | Effort with the first letter capitalized |
| `{mode}` | `build`, `plan` | Agent mode |
| `{state}` | `Working`, `Thinking`, `Compaction` | Current state |
| `{provider}` | `Khip01` | Provider name |
| `{sessionId}` | `ses_abc123def` | Full session ID |
| `{id}` | `abc123def` | Last 12 chars of session ID |
| `{elapsed}` | `1h 23m` | Session duration |
| `{context}` | `45,321` | Tokens used (raw) |
| `{contextCompact}` | `45.3K` | Tokens used (compact K/M/B) |
| `{contextFull}` | `87,432` | Total tokens (input+output+cache) |
| `{contextFullCompact}` | `87.4K` | Total tokens (compact) |
| `{contextLimit}` | `262,144` | Model context limit |
| `{contextLimitCompact}` | `262.1K` | Context limit (compact) |
| `{contextPercent}` | `23.7` | Context percentage (1 decimal) |
| `{contextBar}` | `███░░░░░░░` | Live 10-cell context gauge |
| `{contextBarWide}` | `██████░░░░░░░░░░░░` | Live 20-cell context gauge |
| `{cost}` | `$0.0042` | Session cost (raw) |
| `{costCompact}` | `$1.5K` | Cost (compact) |
| `{prompts}` | `12` | User prompt count (from SQLite database, not context window) |
| `{promptsCompact}` | `1.5K` | Prompt count (compact), useful with labels such as `prmpts` |

`{contextLimit}` and `{contextLimitCompact}` render `?` when the window is
unknown. The limit is resolved from the model's provider first, then from
your `opencode.jsonc` model definitions, so custom providers that OpenCode
does not expose to plugins still show the right window. A model switch
never reuses the previous model's limit.

### Model Name Variants

`{model}` is the raw string from OpenCode (e.g. `oc/muse-spark-1.2-contributor-free`).
The three derived vars let you mix styles in one template:

- `{model}` — full raw (default, backward compat).
- `{modelCode}` — strip provider prefix, keep only after the last `/`. `oc/muse-...` -> `muse-...`, `kc/stepfun/step-3.7-flash:free` -> `step-3.7-flash:free`. No `/` means identity.
- `{modelName}` — from `modelCode`, replace `-`/`_`/`:` with space (`.` is kept so `1.2` stays `1.2`), then Title Case each word. `muse-spark-1.2-contributor-free` -> `Muse Spark 1.2 Contributor Free`.
- `{modelNameLower}` — same as `modelName` but lowercased.

Example mixing variants in one `details`:

```json
{ "details": "{modelName} ({mode}) | {modelCode}" }
```

### Effort variables

OpenCode model variants can represent reasoning effort. The plugin exposes the
resolved effort through `{effort}` and typography helpers:

- `{effort}` and `{effortLower}`: canonical lowercase, for example `high`.
- `{effortUpper}`: uppercase, for example `HIGH`.
- `{effortCapital}`: first letter uppercase, for example `High`.

Standard variants such as `low`, `medium`, `high`, `max`, `none`, `minimal`,
and `xhigh` are recognized directly. A custom variant is resolved only when
its model metadata provides `reasoningEffort`; otherwise the effort variables
are empty. A model without a selected variant also produces empty effort
variables.

Use a boolean conditional when adding separators so an unavailable effort does
not leave extra whitespace or punctuation:

```json
{ "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}}" }
```

Fallback syntax works: `{modelCode|OpenCode}`, `{modelName|Unknown}`, etc.

### Boolean State Variables

These resolve to `"true"` or `"false"` and are useful for conditionals:

- `{idle}`, `{working}`, `{thinking}`, `{typing}`, `{asking}`, `{compacting}`, `{waiting}`, `{active}`

## Replacements

Top-level `replacements` rewrites template variable values before rendering. Each rule targets one or more vars, uses a literal wildcard pattern, and is case-sensitive.

```json
{
  "replacements": [
    { "vars": ["model", "modelName", "modelCode", "modelNameLower"], "from": "* Free", "to": "" },
    { "vars": ["mode"], "from": "plan", "to": "Planning" },
    { "vars": ["mode"], "from": "build", "to": "Building" }
  ]
}
```

Effect: `Muse Spark 1.2 Contributor Free` -> `Muse Spark 1.2 Contributor`; `mode` `plan` -> `Planning` across all templates (`details`, `state`, `byState`, `idle`).

### Wildcard in `from`

`*` is allowed only at the start and/or end (not in the middle). `*` at both ends means `contains` and replaces all occurrences.

| `from` | Meaning | Example on `Muse Spark Free` (`to: ""`) |
|---|---|---|
| `Free` | Exact — whole var must equal `Free` | No match |
| `*Free` | Suffix — ends with `Free` | `Muse Spark Free` -> `Muse Spark ` |
| `Free*` | Prefix — starts with `Free` | No match |
| `*Free*` | Contains — replace all `Free` substrings | `Muse Spark Free Free` -> `Muse Spark  ` |
| `* Free` | Suffix with space — ends with ` Free` | `Muse Spark Free` -> `Muse Spark` |
| `plan` | Exact `plan` | Only matches var `mode` with value `plan` |

Rules on `plan-plan` with `*plan* -> x` become `x-x` (contains replaces globally); with `plan -> x` (exact) there is no match.

### Rules

- `vars` must be known template vars (e.g. `model`, `modelName`, `modelCode`, `effort`, `effortUpper`, `provider`, `mode`, `state`, `cost`, `context`, `elapsed`). Unknown names are skipped.
- `from`/`to` are strings. `from` empty, `from: "*"`, or `from` with `*` in the middle is skipped. `to` may be `""` to delete.
- Case-sensitive: `Free`, `free`, and `FREE` are different; write separate rules for each casing you want.
- Rules run in order and chain: the output of rule 1 is the input of rule 2. Identical duplicate rules (same `vars`+`from`+`to`) are deduped to the first occurrence; different casing is not a duplicate.
- Applied before any template rendering, so conditionals like `{{#if mode == "Planning"}}` see the replaced value.

## Template Syntax

### Variables

```json
{ "details": "{model} ({mode})" }
```

Result: `minimax-m3 (build)`

### Fallbacks

```json
{ "state": "{elapsed|just started}" }
```

If `elapsed` is undefined, shows `just started` instead of `?`.

### Boolean Conditionals

```json
{
  "state": "{{#if thinking}}Thinking hard{{else}}Idle{{/if}}"
}
```

### Comparison Conditionals

```json
{
  "state": "{{#if contextPercent > 80}}⚠️ {contextPercent}% full{{else}}{contextPercent}% ctx{{/if}}"
}
```

Supported operators: `==`, `!=`, `>=`, `<=`, `>`, `<`.

Quoted strings for value:
```json
{
  "state": "{{#if mode == \"build\"}}Build mode{{else}}Plan mode{{/if}}"
}
```

### Per-State Templates

Customize per state. The `"Waiting for command"` entry is shown when
a session EXISTS and is waiting for your next input (i.e. right after
the AI finishes generating). It is a real session with real
accumulated cost and tokens, so `{costCompact}`, `{contextCompact}`,
and `{promptsCompact}` are populated there. This is the state your config
displays as "Completed!".

```json
{
  "presence": {
    "byState": {
      "Waiting for command": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}",
        "state": "Completed! • {contextCompact}/{contextLimitCompact} tok • {promptsCompact} prmpts"
      },
      "Working": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} · Working",
        "state": "{contextPercent}% ctx"
      },
      "Thinking": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} · Thinking",
        "state": "{{#if contextPercent > 50}}heavy{{else}}light{{/if}}"
      },
      "Typing": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} · Typing",
        "state": "{contextPercent}% ctx"
      },
      "Asking": {
        "details": "{modelName} · Permission or question",
        "state": "Asking"
      },
      "Compaction": {
        "_note": "Shown while OpenCode compacts context",
        "details": "{modelName} · ({mode}) {{#if cost == \"free\"}}  · $0 spent{{else}}  · {costCompact} spent{{/if}}",
        "state": "Compacting context  · {contextCompact}/{contextLimitCompact} tok  · {prompts} prmpts"
      }
    }
  }
}
```

For OpenCode v2, these state names are selected from native execution events.
`Thinking` represents model reasoning, `Typing` represents response text
streaming, and `Working` represents tool execution or other active work.
`Asking` is protected while OpenCode waits for a permission reply or a V2
question form reply. `Compaction` is protected from polling and concurrent
step or tool events while OpenCode compacts the context. A normal stopped
model step does not force `Working`; the final `session.execution.succeeded`
event selects `Waiting for command`.

### Existing configs: add Asking and Compaction

Users upgrading from an older release do not have to edit their config for
these states to work. The plugin supplies built-in defaults when a state entry
is missing. Add the entries manually only if you want them visible and
editable in `~/.config/opencode/discord-config.json`.

Open the file and find the end of the existing `Typing` entry inside
`presence.byState`. The surrounding section may look like this. Keep your own
`Typing` values if they are customized:

```json
"Typing": {
    "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}}  · $0 spent{{else}}  · {costCompact} spent{{/if}}",
    "state": "Typing  · {contextCompact}/{contextLimitCompact} tok  · {prompts} prmpts"
}
```

Add a comma after the closing `}` of the existing `Typing` entry, then paste
the following two entries immediately after it:

```json
"Asking": {
    "_note": "Shown when AI needs permission",
    "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}}  · $0 spent{{else}}  · {costCompact} spent{{/if}}",
    "state": "Asking  · {contextCompact}/{contextLimitCompact} tok  · {prompts} prmpts"
},
"Compaction": {
    "_note": "Shown while OpenCode compacts context",
    "details": "{modelName} · ({mode}) {{#if cost == \"free\"}}  · $0 spent{{else}}  · {costCompact} spent{{/if}}",
    "state": "Compacting context  · {contextCompact}/{contextLimitCompact} tok  · {prompts} prmpts"
}
```

The resulting order is `Typing`, `Asking`, `Compaction`, followed by the
closing brace of `presence.byState`. Do not add a comma after the final
`Compaction` entry if it is the last property in that object. Preserve your
existing `discordAppId`, asset settings, replacements, and other templates.

### Idle Template

Used only when there is NO session at all (queue empty, nothing
displayed). It is NOT shown for a session that just finished; a
finished session is `"Waiting for command"` and uses the `byState`
entry above (so its cost persists, it does not reset to $0):

```json
{
  "presence": {
    "idle": {
      "details": "OpenCode · idle",
      "state": "No active session",
      "largeImageText": "OpenCode",
      "smallImageText": "Idle"
    }
  }
}
```

## Full Example

This example is sanitized for documentation. Replace the app ID and image key
with your own values. It demonstrates compact token and prompt labels together
with conditional effort display.

```json
{
  "discordAppId": "YOUR_APP_ID",
  "discordLargeImageKey": "your-asset-key",
  "discordLargeImageText": "OpenCode",
  "currency": "$",
  "replacements": [
    { "vars": ["modelName"], "from": "* Free", "to": "" },
    { "vars": ["mode"], "from": "plan", "to": "Planning" },
    { "vars": ["mode"], "from": "build", "to": "Building" }
  ],
  "presence": {
    "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}",
    "state": "{state} • {contextCompact}/{contextLimitCompact} tok • {promptsCompact} prmpts",
    "largeImageText": "Context: {contextCompact}/{contextLimitCompact} tok",
    "smallImageText": "{provider}",
    "byState": {
      "Waiting for command": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}",
        "state": "Completed! • {contextCompact}/{contextLimitCompact} tok • {promptsCompact} prmpts"
      },
      "Working": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}",
        "state": "Working • {contextCompact}/{contextLimitCompact} tok • {promptsCompact} prmpts"
      },
      "Thinking": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}",
        "state": "Thinking • {contextCompact}/{contextLimitCompact} tok • {promptsCompact} prmpts"
      },
      "Typing": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}",
        "state": "Typing • {contextCompact}/{contextLimitCompact} tok • {promptsCompact} prmpts"
      },
      "Asking": {
        "details": "{modelName}{{#if effort}} · {effortCapital} effort{{/if}} ({mode}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}",
        "state": "Asking • {contextCompact}/{contextLimitCompact} tok • {promptsCompact} prmpts"
      },
      "Compaction": {
        "_note": "Shown while OpenCode compacts context",
        "details": "{modelName} · ({mode}) {{#if cost == \"free\"}}  · $0 spent{{else}}  · {costCompact} spent{{/if}}",
        "state": "Compacting context  · {contextCompact}/{contextLimitCompact} tok  · {prompts} prmpts"
      }
    },
    "idle": {
      "details": "OpenCode · idle",
      "state": "{promptsCompact|0} prmpts today",
      "largeImageText": "OpenCode",
      "smallImageText": "Idle"
    }
  }
}
```

## Environment Variable Overrides

For temporary overrides (e.g., per-shell), use env vars:

```bash
DISCORD_APP_ID="different_id" opencode
DISCORD_LARGE_IMAGE_KEY="different_key" opencode
DISCORD_LARGE_IMAGE_TEXT="Custom hover" opencode
OPENCODE_RICH_PRESENCE_DEBUG=true opencode   # verbose logging
```

## Field Limits

Discord Rich Presence has hard limits:

- `details`: 128 chars max (truncated automatically with `…`)
- `state`: 128 chars max
- `largeImageText`: 128 chars max
- `smallImageText`: 128 chars max

Templates longer than 128 chars are auto-truncated. Use `{var|fallback}` to keep templates compact.
