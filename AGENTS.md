# opencode-rich-presence

Custom instructions for AI agents working on this project.
General writing/workflow rules are in `~/.config/opencode/AGENTS.md`.
This file covers project-specific details that future agents will
need to navigate this codebase safely.

## Project Facts

- **Plugin name**: `opencode-rich-presence`
- **CLI command**: `opencode-rpc`
- **Latest version**: v3.7.1 (the v3 daemon-based push
  architecture). v3 adds the daemon architecture that holds a
  single Discord connection for the whole machine; OpenCode
  plugin instances connect to it via the local IPC endpoint and
  forward their rendered presence payload.
- **Latest stable release on `main`**: v3.7.1 (tag
  `v3.7.1`). `redesign/v3-daemon` has been merged into
  `main`. v3 uses the daemon architecture that holds a single
  Discord connection for the whole machine.
- **Legacy stable (v2.x)**: v2.1.1 (tag `v2.1.1`). Still tagged
  for users who need the per-session worker design.
- **Node.js**: 18+ required, tested with 24.x (CI runs 20, 22, 24)
- **npm registry**: package is NOT currently published to npmjs.com.
  Distribution is via:
  1. **Curl installer (recommended for fresh installs):**
     `curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh | bash`.
     Always installs from a local tarball (sidesteps npm v11's
     git-dep bug, see "Known Bugs" below). Supports Linux, macOS,
     and Windows via Git Bash / MSYS2 / Cygwin / WSL.
  2. **CLI upgrade (recommended once `opencode-rpc` is on PATH):**
     `opencode-rpc update --ref <tag>`. Also installs from a
     local tarball.
  3. **Manual tarball install:** download from GitHub Releases
     and `npm install -g <tarball>`.
  Do NOT use `npm install -g <repo>#<ref>` for the initial
  install. It is broken on npm v11 (see "Known Bugs"). Optional
  `NPM_TOKEN` secret enables auto-publish to npmjs.com on
  tagged releases.
- **Repository**: github.com/Khip01/opencode-rich-presence
- **Default branch**: `main` (currently v3.7.1)
- **Active dev branch**: `main` (v3 redesign merged from
  `redesign/v3-daemon`)
- **Plugin author Discord App ID** (default fallback in
  config-resolver.js): `1512803991300476989`
- **Asset key** (Discord rich presence image):
  `opencode-logo-too-rich-presence`

## Current Phase: 2 (daemon-based push, multi-instance safe)

Phase 1 established the local-first diagnostic surface (activity log,
per-instance state files, no Discord push). Phase 2 adds the daemon
that holds a single Discord IPC connection for the whole machine:

- `src/worker/daemon.mjs` is the long-lived subprocess that owns
  the Discord connection. Listens on the local IPC endpoint (a Unix
  socket on POSIX, a named pipe on Windows) for
  plugin clients. Picks the global most-recently-active session
  across all connected instances and pushes it via SET_ACTIVITY.
- `src/plugin/daemon-client.js` is the plugin-side socket client.
  Sends hello / state / goodbye to the daemon.
- `src/plugin/daemon-spawner.js` spawns the daemon on first
  firing (chat.message trigger chosen by the user to avoid
  starting Discord connections for sessions that never need them).

Handoff between OpenCode terminals no longer disconnects Discord
(the connection stays open in the daemon). The architectural limit
that drove v2.x's "display disappears during handoff" is gone.

Phase 1's render + log code stays unchanged. Only
`local-presence.js`'s push function became a daemon-client send
call. Daemon is intentionally simple: picks a payload, pushes it.
No self-heal; reconnect only when the Discord IPC socket actually
dies. The only retry is a bounded one for a clear that the live
socket refused to write (3 attempts, see "Known Bugs").

## Project Structure (Phase 2)

- `src/plugin/`: Main plugin code
  - `index.js`: V1 plugin entry, event handlers, orchestration
  - `index.v2.js`: V2 plugin entry (`Plugin.define`, id
    `opencode-rich-presence-v2`). Same daemon/templates/config, but
    normalizes native V2 execution, step, usage, text, reasoning, tool,
    compaction, retry, idle, and permission events. Multiple V2 plugin
    locations share one event subscription and polling loop; the
    subscription restarts with backoff when the stream ends, and a guarded
    poll can recover a lost terminal event from the server idle stamp or
    the `ORP_STUCK_GUARD_MS` watchdog. `install`
    links exactly one entry based on `opencode --version`. Zero
    runtime deps (`Plugin.define` is inlined).
  - `config-resolver.js`: load discord-config.json + env vars
  - `local-presence.js`: render payload + send to daemon
  - `session-state.js`: per-session token/cost/state tracking, including
    native V2 aggregate usage totals
  - `template-engine.js`: variables, conditionals, render helpers
  - `daemon-client.js`: local IPC client to the daemon
  - `daemon-spawner.js`: spawns the daemon on first firing;
    exports `spawnDaemonDetached()` / `waitForDaemonSocket()`
    for the `spawn` CLI command
- `src/worker/`: Daemon
  - `daemon.mjs`: long-lived subprocess, holds Discord IPC connection;
    singleton guard in `main()` exits when the PID file names a live
    daemon; the hello ack advertises protocol capabilities
  - `discord-ipc.mjs`: inline Discord IPC client (replaces @xhayper)
  - `clear-presence.mjs`: bounded clearActivity retry policy, kept separate
    so write-failure and retry behavior can be tested deterministically
- `src/cli/`: CLI commands
  - `install.js`, `uninstall.js`, `restart.js`, `update.js`
  - `on.js`, `off.js`, `kill.js`, `spawn.js`: presence toggle
    + daemon stop/start (see "Presence Control" below)
  - `colors.js`: zero-dependency ANSI helper (TTY + NO_COLOR aware)
  - `info.js`, `help.js`, `version.js`, `dispatcher.js`, `prompt.js`
- `src/cli/platform/`: per-OS helpers (`linux.js`, `macos.js`, `windows.js`)
- `src/shared/`: `paths.js`, `constants.js`, `logger.js`
  - `presence-state.js`: read/write the `on/off/kill/spawn` marker
    (`~/.config/opencode/.opencode-rich-presence.state.json`)
  - `presence-control.js`: one-shot `set-enabled` message to the daemon
  - `daemon-liveness.js`: the only module allowed to ask "is a daemon
    serving?". Answers from the PID file + `process.kill(pid, 0)` on
    every platform, because a Windows named pipe is not a file and
    `existsSync` cannot see it. Also owns `unlinkSocketPath()`, a
    no-op on Windows.
  - `presence-gc.js`: owns the per-instance snapshot layout under
    `~/.config/opencode/presence-states/`. `migrateLegacyStates()`
    moves pre-3.4 flat files once (the config-root copy always wins a
    collision); `gcPresenceStates()` drops dead-PID files, anything
    older than 72h, and caps survivors at the 20 newest; unparsable
    PIDs are never killed by the liveness pass. Called once at plugin
    init inside a try/catch.
- `bin/opencode-rpc.js`: CLI entry point
- `docs/`: documentation, including `LEGACY-MIGRATIONS.md` for archived
  v1.x and v2.x upgrade instructions
- `templates/`: shared, data-only presence template catalog. Each accepted
  template lives in its own directory with author metadata. Run
  `npm run validate:templates` before changing it. `templates/AGENTS.md` is
  the mandatory contract for any agent adding or editing a template; read it
  before opening a template PR.
- `site/`: static GitHub Pages source for the project home and `/templates/`
  catalog. `site/generated/` is build output and remains ignored. Run
  `npm run site:preview` to inspect it locally.
- `.github/workflows/`: CI
- `scripts/`: `smoke-test.js`, `syntax-check.js`, `check-pkg.js`, template
  validation, site generation, and the dependency-free local preview server

## Activity Log (Phase 1's primary diagnostic surface)

`~/.config/opencode/presence-activity.log`. Append-only but bounded
(see Activity Log Rotation below). Format:

```
[2026-07-05 14:30:25.789] [pid 12345] [tag] message
```

PID tagging lets the user `grep "\[pid 12345\]"` to follow one
OpenCode instance when multiple are open.

Tag legend:

| Tag | Meaning |
|-----|---------|
| `load` | plugin lifecycle (loaded, disposing) |
| `config` | config resolution summary |
| `models` | provider / fallback / config model limits loaded |
| `restore` | sessions restored from OpenCode on startup |
| `event` | raw SDK event received (chat.message, message.updated, etc.) |
| `state` | session state transition (`WAITING -> WORKING`, etc.) |
| `session` | session metadata (model, provider, mode) updated |
| `stats` | session stats (cost, tokens, context%) updated |
| `queue` | session added/removed from local tracking queue |
| `display` | which session is displayed changed |
| `template` | template render (input -> output) |
| `check` | periodic activity check (low frequency, no spam) |
| `push` | presence payload (Phase 1: `would-push`; Phase 2: real push) |
| `presence` | presence lifecycle (start/stop) |

`opencode-rpc info` shows the last 30 lines of the activity log so
the user can see what the plugin did without tailing the file.
`tail -f ~/.config/opencode/presence-activity.log` works for live
monitoring.

## Distribution Workflow

v3 distributes stable builds through the curl installer or a GitHub Release
tarball. Once `opencode-rpc` is already installed, the CLI's `update` family
can install stable tags, branches, or SHAs by cloning, packing, and installing
a local tarball. This sidesteps npm v11's git-dep symlink bug.

**Install paths** (in recommended order):

| Audience | Command |
|----------|---------|
| End user (fresh install, stable) | `curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh \| bash` |
| End user (pin to a specific version) | `curl ... \| ORP_VERSION=v3.7.1 bash` |
| End user (auto-resolve latest stable, requires existing install) | `opencode-rpc update` |
| User (upgrade, v3 release) | `opencode-rpc update --ref v3.7.1 && opencode-rpc install` |
| Developer (v3 main branch, requires existing install) | `opencode-rpc update --dev main && opencode-rpc install` |
| Developer (track a branch, requires existing install) | `opencode-rpc update --dev <branch> && opencode-rpc install` |
| Developer (specific commit SHA, requires existing install) | `opencode-rpc update --ref <sha> && opencode-rpc install` |
| Test your own fork | `opencode-rpc update --repo <fork-owner>/opencode-rich-presence --ref <branch>` |
| Windows (Git Bash / MSYS2 / Cygwin / WSL) | Run the curl installer from a bash shell |
| Windows (pure cmd.exe / PowerShell) | Download tarball from GitHub Releases, then `npm install -g <tarball>` |

**DO NOT use `npm install -g Khip01/opencode-rich-presence#<ref>`**
for ANY ref type (branches, tags, SHAs) on npm v11. npm v11 has a
bug installing git deps for global packages that produces a partial
`lib/node_modules/opencode-rich-presence/` directory (only `src/`
and `.github/`, no `package.json`, no `bin/`, no `config/`)
and never creates the `opencode-rpc` binary symlink. You would see
`zsh: command not found: opencode-rpc` even though npm reported
"added 1 package".

The root cause: npm v11's git dep handler uses the `files` field
from `package.json` to filter which files to extract, but has a
bug where it extracts incompletely. This project removed the
`files` field (replaced with `.npmignore`) as a workaround, but
npm v11 still has the underlying bug for some scenarios.

Use the curl installer (or manual tarball install) for fresh
installs, and `opencode-rpc update --ref <ref>` for upgrades
once `opencode-rpc` is on PATH. Both paths bypass npm's git-dep
handler entirely.

The CLI commands are:

1. `opencode-rpc install`: one-time setup. Symlinks the
   version-matched plugin entry into
   `~/.config/opencode/plugins/`, writes the example config.
   v3 installs zero npm dependencies (the `@opencode/plugin`
   `Plugin.define` helper used by the V2 entry is inlined).
2. `opencode-rpc update`: upgrade an existing installation to the
   latest stable release tag.
3. `opencode-rpc update --stable`: force install latest stable tag,
   for switching back from --dev mode.
4. `opencode-rpc update --dev [BRANCH]`: developer-only upgrade.
     Installs the latest commit on BRANCH (defaults to `main`,
     which is currently v3.7.1).
5. `opencode-rpc update --ref REF`: install a specific git ref
   (tag, branch, or commit SHA). Works for any ref including short
   SHAs (`--ref 471ce94`) and full SHAs.
6. `opencode-rpc update --repo OWNER/REPO`: install from a fork
   instead of the upstream repo. Combine with --dev, --stable,
   or --ref.
7. `opencode-rpc on` / `opencode-rpc off`: toggle Rich Presence
   without stopping the daemon. `off` clears the Discord activity
   and gates the push path; `on` resumes instantly (no Discord
   reconnect) and also clears a leftover `daemonStopped` kill lock.
   The intent is persisted to the state marker so it
   survives restart. A daemon that is already running is notified
   over the local socket.
8. `opencode-rpc kill`: stop the daemon permanently (with a
   default-N warning). Sets `daemonStopped` so the auto-spawn on
   chat.message does not undo the kill.
9. `opencode-rpc spawn`: start the daemon again after a `kill`.
   Clears `daemonStopped`, spawns the daemon, waits for the
   socket, and re-enables pushing. Refuses when a daemon is
   already running (singleton) and points at `restart`.
10. `opencode-rpc uninstall` plus `npm uninstall -g
   opencode-rich-presence`. Full removal. v3 uninstall also clears
   `presence-activity.log`, `presence-state-pid*.txt`, and the
   presence state marker.

**Why the local tarball path is the primary install path**:

- It gives fresh installs a real package directory and a working
  `opencode-rpc` binary symlink.
- It avoids npm v11's broken global git-dependency path.
- The CLI's `update` family still handles branches, tags, and SHAs uniformly
  by producing the tarball locally before installation.

**GitHub Releases**:

`.github/workflows/release.yml` runs on tag push. It:
- Runs the full test suite (`npm test`).
- Builds the tarball via `npm pack`.
- Creates a GitHub Release with the tarball attached.
- Optionally publishes to npm if `NPM_TOKEN` secret is set.

Known workflow pitfalls (already fixed but easy to reintroduce):
- **Job-level `!` operator requires `${{ }}`**:
  `if: ${{ !contains(...) }}`. Without the wrapper, YAML treats
  `!` as a tag prefix and the workflow parser fails.
- **`secrets` context in step-level `if:` is not allowed**:
  Must pass via `env:` and check `env.VAR != ''`.
- **Tag filters use glob, not regex**: `[0-9]*` not `[0-9]+.*`.
- **`registry-url` required for setup-node when using NODE_AUTH_TOKEN**.
- **`id-token: write` permission required for npm publish --provenance**.

Tags accepted: `v*` (e.g. `v3.1.0`) and `[0-9]*` (e.g.
`3.1.4-phase2`). Tags containing `-rc`, `-beta`, or `-alpha` are
filtered out via job-level `if: ${{ !contains(...) }}` so pre-release
noise does not pollute the Releases sidebar. The tarball is the canonical
release artifact for offline / air-gapped installs and the curl installer;
the CLI uses the same tarball workflow for upgrades and development refs.

## Critical Implementation Details (Phase 1)

### Plugin Loading

OpenCode loads the plugin from
`~/.config/opencode/plugins/opencode-rich-presence/` (a directory with
`index.js` server part and `tui.js` TUI part re-export shims; OpenCode
V1 and
legacy V2 installs use a single-file symlink at
`~/.config/opencode/plugins/opencode-rich-presence.js` instead). The
shims are created by `opencode-rpc install` and re-export the parts
from the npm
global install location. They are real files inside the plugin
directory on purpose: since OpenCode v2.2.0 the loader silently drops
a plugin directory whose resolved entrypoint lies outside the
directory after symlink resolution (a containment check against
symlink escapes), so symlinked parts load nothing and log nothing.
The package is NOT on the npm registry, so
OpenCode's default auto-install via Bun returns 404. The local plugin
files
bypass this entirely.

**NEVER add `opencode-rich-presence` to the `plugin` array in
`~/.config/opencode/opencode.jsonc` (or `.json`).** OpenCode reads
that array as a list of npm packages to fetch on startup, and the
package is not on npm. The entry would cause a 404 notification on
every OpenCode launch. Phase 1 never writes the entry; v2.0.5-era
stale entries are migrated on next install (offered, default Y) and
auto-removed on uninstall.

### Worker Path (REMOVED in Phase 1)

Phase 1 has no worker subprocess. All SDK event handling and template
rendering happens in-process inside the plugin. Phase 2 reintroduces
a subprocess (the daemon) but it lives at a new path and serves a
different purpose (holding the Discord connection machine-wide, not
per-session).

### JSONC Parser

Use negative lookbehind on `:` so URLs are not treated as line
comments:
```
/(?<!:)\/\/.*$/gm
```

This handles URLs like `"https://opencode.ai/config.json"` correctly.

### V1 vs V2 Session Storage (critical for prompt counting)

OpenCode V1 and V2 use SEPARATE SQLite tables for session data in
`~/.local/share/opencode/opencode.db`:

| Aspect       | V1                    | V2                      |
|--------------|-----------------------|-------------------------|
| Session      | `session` table       | `session_v2` table      |
| Messages     | `message` table       | `session_message` table |
| Message type | JSON `data.role`      | column `type`           |

When a user migrates from V1 to V2 via `/update`, the session entry is
created in `session_v2` but the messages REMAIN in the V1 `message`
table. New sessions created in V2 store messages in `session_message`.
Therefore prompt counting MUST check BOTH tables:

```sql
-- V2 sessions
SELECT COUNT(*) FROM session_message
WHERE session_id = ? AND type = 'user';

-- V1 sessions
SELECT COUNT(*) FROM message
WHERE session_id = ?
AND json_extract(data, '$.role') = 'user';
```

The `countAllUserMessages()` function in `index.v2.js` implements this
dual-table query using `node:sqlite` (Node 22.5+). It runs once per
session on first load, then incremental counting from events takes over.

**The `session.context` API is NOT suitable for prompt counting**: it
only returns the context window (~100 messages that fit in the model's
context), not the full message history. For sessions with hundreds or
thousands of prompts, `session.context` severely undercounts (e.g. 10
instead of 878).

**The `ctx.message.list` / `ctx.client.message.list` APIs are NOT
available in the plugin context.** The plugin context (`ctx`) has:
`app, location, options, agent, aisdk, command, credential, event,
experimental, generate, model, provider, integration, mcp, permission,
plugin, reference, rpc, skill, storage, tool, vcs, websearch, worktree,
session, shell`. The `session` object has: `hook, list, create, get,
remove, switchAgent, switchModel, prompt, generate, command, compact,
synthetic, interrupt, update, move, wait, context`. There is NO
`message.list` or `messages` method. The HTTP API at
`/api/session/:id/message` requires authentication (401 without token).

### Per-Instance State File

Phase 1 writes `~/.config/opencode/presence-state-pid<pid>.txt`
instead of the shared `presence-state.txt`. This avoids a race when
multiple OpenCode instances run: each instance writes its own file,
and they never overwrite each other.

`opencode-rpc info` lists all per-instance state files it finds.
The activity log (shared, append-only but bounded) is the unified
diagnostic surface; the per-instance state files are snapshots of
one process.

### Daemon Lifecycle (Phase 2)

The daemon holds a single Discord IPC connection for the whole
machine. Each OpenCode instance connects via the local IPC endpoint
  (Unix socket on Linux/macOS, named pipe on Windows).

- **Spawn trigger**: first `chat.message` from any OpenCode
  instance. The user picked this specifically: spawning on
  OpenCode launch would start Discord connections for sessions
  that never need them.
- **Spawn**: `daemon-spawner.js` checks `isDaemonAlive()`. If not,
  spawns `node <pkg>/src/worker/daemon.mjs` detached and polls until a
  daemon reports itself alive (up to 15s). Liveness is PID-based, not
  path-based, so it also works on Windows where the IPC address is a
  named pipe rather than a socket file.
- **Concurrent spawn race / daemon singleton**: if two spawners race,
  the second daemon's `main()` sees the first daemon's live PID in the
  PID file and exits without touching the IPC address. The listen-retry
  loop (EADDRINUSE, up to 15s) still covers a stale socket held in
  TIME_WAIT by the OS.
- **Connect**: `daemon-client.js` opens a Unix socket connection
  to the daemon, sends `{type: "hello", pid}`. The daemon
  registers the instance.
- **State updates**: every plugin state change calls
  `sendStateToDaemon()`, which sends `{type: "state", pid,
  session, rendered}` over the socket. The plugin renders
  locally (templates need getter methods that JSON serialization
  loses), ships the rendered payload. Daemon picks the global
  most-recently-active and pushes to Discord.
- **Goodbye**: plugin dispose sends `{type: "goodbye", pid}`,
  daemon removes the instance, schedules exit if last one.
- **Exit**: daemon waits `EXIT_GRACE_MS` (2s) then runs
  `shutdown()` which sends `clearActivity` to Discord, closes
  the IPC socket, closes the local server, unlinks socket +
  PID file, exits.
- **Reconnect**: only when Discord IPC socket dies (rare). 5s to
  30s exponential backoff.

### Push Throttling

`DISCORD_PUSH_INTERVAL_MS = 4000`. The throttle prevents flooding
Discord (limit is 5 updates per 20 seconds). It is RESET when the
displayed instance changes (legitimate switch), so a user
switching terminals sees the new state immediately, not after
4 seconds.

### Why the plugin renders, not the daemon

The plugin sends the RENDERED payload (not the raw session
object) to the daemon. JSON serialization over the local socket
loses class methods and getters, so getTemplateVars() would break
on a deserialized session (cost/contextTokens getters would be
gone). Rendering in the plugin keeps the daemon simple (it just
picks one and pushes) and lets the activity log capture the
exact payload the daemon received.

### Activity Log Rotation

The activity log is append-only but bounded (enforced in
`src/shared/logger.js`, constants in `src/shared/paths.js`):

- **Size**: at `ACTIVITY_LOG_MAX_BYTES` (default 10 MB) the active
  file rotates to `presence-activity.log.prev`, replacing the
  previous backup. Exactly one backup generation is kept, so the
  pair never exceeds 2x the cap (plus per-process check overshoot;
  each writer stats at most every 64 KB of its own appends).
- **Age**: lines older than `ACTIVITY_LOG_MAX_AGE_MS` (default
  7 days) are pruned at startup and at rotation via an atomic
  temp-file rewrite. Unparseable timestamps are kept.
- **Manual**: `opencode-rpc restart` rotates immediately, removing
  any previous `.prev` first (required on Windows).

Why bounded: the 5s periodic push used to re-render and re-log an
unchanged payload forever (the daemon fingerprint dedup only
protected Discord, not the log), growing the file ~12 MB/day to
hundreds of MB within weeks. `push()` now fingerprint-dedupes in
the plugin before logging/sending (`pushFingerprint` in
`local-presence.js`); an explicit `session.deleted` clear always
propagates. Regression coverage:
`tests/activity-log-retention.mjs`.

### Environment Variables

- `DISCORD_APP_ID`: override Discord App ID (highest priority)
- `DISCORD_LARGE_IMAGE_KEY`: override Discord asset key
- `DISCORD_LARGE_IMAGE_TEXT`: override asset hover text
- `OPENCODE_RICH_PRESENCE_DEBUG`: enable verbose plugin logging
- `OPENCODE_RPC_DEBUG`: print CLI stack traces on errors
- `OPENCODE_CONFIG_DIR`: override OpenCode config dir
- `ORP_STUCK_GUARD_MS`: V2 stuck-guard watchdog timeout in milliseconds
  (default 120000). When a terminal execution event is lost, a guarded poll
  releases the guard after this quiet period (also requires no in-progress
  answer and an idle stamp that is absent or at/after turn start).
- `ORP_CLIENT_TIMEOUT_MS`: client heartbeat staleness in milliseconds
  (default 30000). The presence auto-clears once every OpenCode window
  has been closed for this long and nothing is running; the TUI plugin
  part heartbeat is the signal.
- `ORP_LOCATION_RELOAD_GRACE_MS`: V2 location reload grace period in
  milliseconds (default 5000). A replacement setup arriving during this
  period cancels the pending final Presence stop.
- `ORP_ACTIVITY_LOG_MAX_BYTES`: activity log size cap before rotation
  to the single `.prev` backup (default 10485760). Also used by the
  retention tests to exercise rotation with a small cap.
- `ORP_ACTIVITY_LOG_MAX_AGE_DAYS`: activity log line retention age;
  older lines are pruned at startup and rotation (default 7).

## Build, Test, and Verify

Before proposing any commit:
1. `node scripts/syntax-check.js`: verifies all JS/MJS files parse
2. `node scripts/smoke-test.js`: verifies 32 files, package, CLI
3. Manual end-to-end test of changed behavior:
   - Open OpenCode, fire a message, check activity log
   - Verify state transitions log on the right events
   - Verify per-instance state file shows rendered presence
4. Documentation matches actual code behavior

## Test Distribution Across Workflows

Tests are split across three execution contexts to keep each
context focused, fast, and free of unnecessary external calls.
Do not duplicate a test across workflows; pick the context whose
guarantees the test depends on.

| Context | Trigger | What runs | May curl GitHub? |
|---------|---------|-----------|-------------------|
| **Local** (`npm test`) | Manual, by developer | All commit-time harnesses + optionally pre-release (with `--tarball=`) | No (default), opt-in via `ORP_USE_GITHUB_RELEASE=1` in cli-lifecycle §3 |
| **Commit-time** (`.github/workflows/test.yml`, every push to main) | Push to main / PR | `npm test` = phase1 + phase2 + phase2-v2 + template-selection + model-name-style + model-effort + replacements + presence-toggle + v2-entry + win-path + presence-gc + cli-lifecycle; separate daemon-lifecycle job | No |
| **Pre-release gate** (`.github/workflows/release.yml`, tag push) | `on: push: tags: [v*]` between `npm pack` and "Create GitHub release" | `npm run test:pre-release -- --tarball=...` against the just-built tarball | No (uses local npm pack output) |
| **Post-release user simulation** (`.github/workflows/post-release.yml`, release published) | `on: release: types: [published]` | `npm run test:post-release` downloads REAL published tarball + simulates upgrade flow | **Yes** (CI IP, safe) |

### Test coverage matrix (where each scenario lives)

| # | Scenario | Local | Commit | Pre-release | Post-release |
|---|----------|:-----:|:------:|:-----------:|:------------:|
| 1-11 | Plugin logic (events, state, templates, daemon protocol, multi-instance, oversized client, fingerprint skip, long-idle stability) | ✓ | ✓ | inherited | inherited |
| 12-15 | CLI source (version, help, info, arg validation) | ✓ | ✓ | inherited | inherited |
| 16-18 | install.sh unit checks (syntax, platform, URL construction) | ✓ | ✓ | inherited | inherited |
| 19-25 | Install tarball in sandbox + opencode-rpc install/uninstall + npm uninstall + idempotent re-install + tarball contents + package.json sanity | ✓ (npm pack) | ✓ (npm pack) | ✓ (REAL local tarball) | ✓ (REAL published) |
| 26-28 | Install real published tarball + version + help | — | — | — | ✓ |
| 29 | `update --ref` from previous release | — | — | — | ✓ |
| 30 | `update --stable` (queries api.github.com) | — | — | — | ✓ |
| 31 | `update --dev` (queries api.github.com) | — | — | — | ✓ |
| 32 | Bad ref does NOT clobber existing install | ✓ (CLI arg only) | ✓ (CLI arg) | — | ✓ (real install) |
| 33 | Template selection: WAITING renders dynamic cost, not idle (`tests/template-selection.mjs`) | ✓ | ✓ | inherited | inherited |
| 34 | Model name variants: `{modelCode}`, `{modelName}`, `{modelNameLower}` + fallback + mixed rendering (`tests/model-name-style.mjs`) | ✓ | ✓ | inherited | inherited |
| 35 | Model effort extraction and typography: V1/V2 standard variants, custom aliases, `{effort*}` variables (`tests/model-effort.mjs`) | ✓ | ✓ | inherited | inherited |
| 36 | Wildcard replacements: `*` edges, case-sensitive, multi-var, chaining, dedup (`tests/replacements.mjs`) | ✓ | ✓ | inherited | inherited |
| 37 | Presence toggle: state marker defaults/fallback, on/off/kill/spawn, `on` clears kill lock, dispatcher, help grouping, colors piped, daemon singleton (CLI refuses over live daemon; second worker exits) (`tests/presence-toggle.mjs`) | ✓ | ✓ | inherited | inherited |
| 38 | Windows named pipes: PID liveness helpers, stale socket/PID cross-check, IPC address shape, no double-prefix, Discord pipe candidates (`tests/win-path.mjs`) | ✓ | ✓ | inherited | inherited |
| 39 | Presence GC: subfolder layout, legacy migration incl. collisions, dead/live/unparsable PID passes, 72h age fallback, newest-cap, idempotence (`tests/presence-gc.mjs`) | ✓ | ✓ | inherited | inherited |
| 40 | V2 entry: mocked v2 context against a live daemon, prompt push, bare model id, `set-enabled` forward and retry, tick forward without a prompt (`tests/v2-entry.mjs`) | ✓ | ✓ | inherited | inherited |
| 41 | Daemon client lifecycle: real mock Discord frames, abrupt disconnect, delayed PID exit, live PID, reconnect debounce, multiple clients, goodbye, daemon reuse (`tests/daemon-lifecycle.mjs`) | ✓ | separate job | inherited | inherited |
| 42 | Discord IPC write failure: callback and synchronous write errors, one disconnect notification, socket cleanup (`tests/discord-ipc.mjs`) | ✓ | ✓ | inherited | inherited |
| 43 | Clear retry policy: recovery after failed writes, bounded all-failure path, disconnect stop, thrown error recovery (`tests/clear-presence-retry.mjs`) | ✓ | ✓ | inherited | inherited |
| 44 | Activity log retention + push dedup: size rotation to one `.prev`, age pruning at startup, silent render, fingerprint duplicate/change/toggle/reset (`tests/activity-log-retention.mjs`) | ✓ | ✓ | inherited | inherited |

### CI matrix (`.github/workflows/test.yml`)

The main test job runs on three OS lanes, and the daemon lifecycle harness runs
in a separate three-OS job:

- `ubuntu-latest` × Node 20/22/24 (`suite: full`): every harness,
  including phase1, phase2 and cli-lifecycle.
- `macos-latest` × Node 22 (`suite: full`): every harness, including
  phase1, phase2, cli-lifecycle, and the daemon lifecycle harness.
- `windows-latest` × Node 22 (`suite: windows`): syntax, smoke, and
  rows 33-41 plus phase2-v2. This is the lane that actually executes
  the `IS_WINDOWS` branches and makes the daemon bind a real
  `\\.\pipe\...` address.

The separate `daemon-lifecycle` job runs on Ubuntu Node 20, macOS Node 22,
and Windows Node 22. Its result is independent of `v2-entry`, so a failure in
the V2 plugin harness cannot hide lifecycle coverage on another platform.
Shared test sandboxes use a short temporary-directory prefix because macOS
has a shorter Unix-domain socket path limit than Linux.

phase1, phase2 and cli-lifecycle are gated to `suite: full` because
they hardcode `/tmp` working paths and shell out to `bash`. Until
those are ported to `tmpdir()`, `npm test` will not fully pass on a
Windows box. The daemon lifecycle harness uses OS-native temporary
directories and IPC addresses, so it runs on all three OS lanes.

### Curl discipline (important)

`npm test` runs from a developer's machine. Repeated `curl` to
GitHub raw CDN from a developer's IP can trigger GitHub's
anti-scraping rate limits (60/hour unauthenticated) and
HTTP 429 responses.

**Rule:** tests that run at commit time or local MUST NOT curl
GitHub by default. Use `npm pack` instead.

- `tests/cli-lifecycle.mjs` §3 defaults to `npm pack`. Set
  `ORP_USE_GITHUB_RELEASE=1` to opt-in to GitHub download (rare;
  only for debugging a publish-specific issue).
- `tests/pre-release.mjs` uses the local tarball (from `npm pack`
  in the release workflow). No curl.
- `tests/post-release.mjs` curls GitHub freely because it runs
  from GitHub Actions' IP pool, not the developer's. To run it
  locally, set `ORP_POST_RELEASE_FORCE=1` (still requires a
  published release matching the version in package.json).

If you add a new test that needs to hit GitHub, ask: does it
need the published artifact, or can it use `npm pack`? If it
needs the published artifact, it goes in `tests/post-release.mjs`.
Otherwise, it goes in `tests/cli-lifecycle.mjs` and uses
`npm pack`.

### Manual test checklist (CI cannot cover these)

The CI test matrix is comprehensive for code paths, but several
real-world scenarios require a human. Run these manually before
declaring a release "ready for production" (after post-release
passes):

- [ ] **M1: Real Discord IPC connection.** Start Discord Desktop,
      install the plugin, fire a chat message, verify presence
      appears in your Discord profile. CI has no Discord.
- [ ] **M2: Real OpenCode plugin integration.** Start OpenCode
      with the plugin loaded, fire a message, check
      `~/.config/opencode/presence-activity.log` shows events.
- [ ] **M3: End-to-end multi-window handoff.** Open two OpenCode
      windows, fire messages in each, verify the daemon picks the
      most recently active and pushes it. CI cannot run multiple
      OpenCode instances.
- [ ] **M4: Windows platform-specific.** Run install + uninstall
      in Git Bash / MSYS2 / Cygwin on Windows. CI covers the daemon's
      named-pipe lifecycle but not every shell installer environment.
- [ ] **M5: macOS platform-specific.** Run install + uninstall on
      macOS. CI runs the automated suite on macOS, but does not replace
      a manual install test on a user machine.
- [ ] **M6: Real network conditions.** Test on a flaky connection
      (mobile hotspot, captive portal) to verify error messages
      are helpful. CI has a fast, reliable network.

## Commit Message Convention

In addition to the global rules in `~/.config/opencode/AGENTS.md`:
- Body sections use `Fix:`, `Feat:`, `Chore:`, `Docs:` for what
  changed
- Point to `CHANGELOG.md` for detailed info, do not duplicate it

## Known Bugs to Avoid Reintroducing

These are lessons from the v2.0.x -> v3 redesign effort. Future
agents working on this project should keep them in mind.

### Handoff kills Discord display

Per-session worker design (v2.0.7+): every leadership handoff means
the previous worker's IPC socket closes, Discord drops the
presence, the new worker's IPC socket opens, login handshake, push.
This is 1-3 seconds of "display gone" per terminal switch. Users
called this "mati dulu baru nyalain kembali". The v2.0.8-rc4
pre-spawn approach shortened the gap but did not eliminate it.

Phase 1 deliberately removes the per-session worker so the symptom
is no longer reproducible. Phase 2 introduces a daemon that owns
ONE Discord connection for the whole machine, so the question of
"handoff" disappears entirely; state updates are in-place SET_ACTIVITY
on the existing connection.

### Restored sessions and deleted sessions must not leave presence behind

Two bugs from the v3.6.x line, both fixed on `fix/restored-session-display`:

- Startup restore loaded the 50 most recent sessions with `Date.now()` as
  their `lastActivity`, so an old session (wrong model, old cost) became
  the displayed presence the moment OpenCode opened. Restored sessions now
  use the server's `time.updated`, carry `_restoredOnly`, never win the
  display, and send nothing to the daemon until a real event or prompt.
  Regression coverage: `tests/v2-entry.mjs`, section "startup restore does
  not display an old session".
- Deleting the displayed session left the last payload on Discord. With no
  displayed session the plugin now sends a clear request (`rendered: null`).
  The daemon drops that instance and clears the activity only when no other
  instance is showing one. Regression coverage: `tests/v2-entry.mjs`,
  section "deleting the last live session clears the Discord presence".

Do not reintroduce the empty idle template as a payload. With no session,
the only thing the plugin may send is the clear request.

### Force-restart / self-heal watchdog / internal retry

The v2.1.2 line added three layers of automatic recovery to mask
handoff slowness / Discord IPC staleness:
- force-restart worker 4s after leader gain
- self-heal watchdog that killed and respawned stuck workers
- internal setActivity retry chain in the worker

Each fix introduced new failure modes (PID reuse races, reconnect
loops, rate-limit false positives). The user's verdict ("kalo gabisa
jangan dipaksakan") was clear: when a problem cannot be solved by
layering complexity, the right move is to remove the cause, not to
patch the symptom. Phase 1 does this by removing the per-session
worker entirely; Phase 2 keeps the daemon simple (no internal
retry, no self-heal) and reconnects only when the IPC socket
actually dies.

### Document the redesign, do not paper over it

The earlier iteration (v2.1.2) accumulated undocumented patches
that fixed one symptom while introducing another. AGENTS.md and
CHANGELOG.md drifted behind the code. When the redesign question
came up, the only honest answer was "revert and start over".

Phase 1 commits keep AGENTS.md, CHANGELOG.md, ARCHITECTURE.md,
TROUBLESHOOTING.md aligned with the code in the same commit so
the docs can never lie about what is running. When changing behavior,
update docs in the SAME commit.

### Daemon silently dies from EPIPE on closed stderr pipe

Phase 2 (commit history `92ef569`, `05e99de`, `6664bfb`):
the daemon was spawned with `stdio: ["ignore", "ignore", "pipe"]`
so the parent plugin could see crash output. The stderr fd was a
Linux pipe owned by the parent. When the parent opencode exited,
the OS closed its end of the pipe. Every subsequent daemon
`process.stderr.write()` (inside `logToFile`) threw `EPIPE`, which
Node 15+ escalates to an uncaughtException. The daemon called
`process.exit(1)` and died. The next opencode launch then spawned
a fresh daemon (with a new Discord handshake) instead of reusing
the still-alive Discord connection. The fresh daemon's first
SET_ACTIVITY sometimes hit Discord's app-id cooldown, producing a
"works on odd cycles, fails on even cycles" symptom.

**Rule:** for any long-lived child process spawned by the plugin,
use `stdio: ["ignore", "ignore", "ignore"]` (no pipe) OR redirect
stderr to a log file the daemon owns. Never rely on the parent
process keeping the stderr pipe alive across the parent's lifetime.
Also defensively catch `EPIPE` in any `process.stderr.write()` call
in long-lived processes (re-throw only non-EPIPE errors so other
bugs still surface).

The same applies to any other stdio fd (stdout, stdin). Long-lived
child processes should never depend on the parent's stdio state.

### Async functions called without `.catch()` terminate on rejection

Node 15+ defaults to `--unhandled-rejections=throw`. Any `async`
function called as fire-and-forget (without `.catch()` or `await`)
will terminate the process if it rejects. Phase 2 commit `05e99de`
caught this: `pushCurrentPresence()` is async and was called without
`.catch()` from the state handler, goodbye handler, post-reconnect
path, and `scheduleFinalStatePush` timer callback. Any of those
rejections would crash the daemon.

**Rule:** when calling an async function without `await` (i.e.
fire-and-forget), always attach `.catch()` that logs the error.
Audit every fire-and-forget call site in long-lived processes.

`logToFile` is the easiest place to crash: it is called from
every code path, including error handlers, so it must be defensive
against EPIPE (above) and any other transient I/O errors.

### `update --ref` previously deleted the existing CLI on bad input

Phase 2 commit history (after `3684b2f`): `runNpmInstall` called
`cleanExistingInstall()` at the START, before any git operation. If
the user typed a typo in `--ref` (e.g. `--ref help` to "test", or
`--ref redesign/v3-daemonn` with a stray `n`), `git fetch` failed,
and the old install was already gone. The user was left with no
working `opencode-rpc` CLI. The fix that the agent suggested
(`--ref help` as a "dry-run test") reproduced exactly this disaster.

**Rule:** for any destructive operation (delete, overwrite, format,
drop), build the replacement FIRST and only then remove the original.
If any step between "build replacement" and "remove original" fails,
the user is left without both. The order should be:
1. Validate inputs cheaply (syntactic check) before any work.
2. Build the replacement (e.g. download, compile, pack).
3. Verify the replacement is valid.
4. NOW remove the original.
5. Install the replacement.

For install/upgrade tools specifically, also reject obviously
invalid inputs (whitespace, control characters) at parse time,
before any work. The user can recover from a 500ms error message;
they cannot recover from a 30-minute debug session to figure out
why the CLI disappeared.

**Lesson:** never suggest a destructive command as a "dry run test".
Dry runs are read-only operations (e.g. `opencode-rpc help`,
`opencode-rpc info`, `opencode-rpc version`). Commands that
modify the system state (`update`, `install`, `uninstall`,
`restart`) are NOT dry runs, even if the modification is
small or "obviously safe". Verify behavior with non-destructive
commands first.

### npm v11 git-dep install bug is permanent on npm's side

Phase 2 commit `6664bfb`: `npm install -g <repo>#<tag>` (or branch
or SHA) on npm v11.x produces a broken install. Symptom: npm
reports "added 1 package", `npm list -g opencode-rich-presence`
shows the package as a symlink to `~/.npm/_cacache/tmp/<id>`, but
the `bin/opencode-rpc` symlink is never created. Result: `zsh:
command not found: opencode-rpc`. The bug is consistent across
branches, tags, and SHAs, on npm v11.0.0 through at least v11.8.0.

We tried to work around it from `package.json` side: removed the
`files` field, added `.npmignore`. Both improvements landed more
files in the partial install, but did not create the missing bin
symlink. The bug is in npm's git-dep install handler, not in any
package-level configuration. There is no fix from our side.

**Rule:** never recommend `npm install -g <repo>#<ref>` for any
package (including this one) on npm v11. Always install from a
local tarball:

- Fresh install: `curl ... | bash install.sh` (the `install.sh`
  script at the repo root).
- Upgrade: `opencode-rpc update --ref <tag>` (clones the repo,
  packs a tarball, installs from the local tarball).
- Manual: download tarball from GitHub Releases and
  `npm install -g <tarball>`.

The tarball install path was added in v2.1.1 for the upgrade flow.
The `install.sh` script (v3.3.0+) closes the fresh-install
gap where `opencode-rpc` was not yet on PATH.

`update.js` (`src/cli/update.js`) is the reference implementation
of the tarball-based upgrade flow. The order of operations is:
validate ref -> `npm pack` to a temp dir -> remove the existing
install -> `npm install -g <tarball>`. NEVER reverse this order
(remove old before building new); see the previous lesson.

### WAITING session must not be treated as idle

A session in the `"Waiting for command"` state is a REAL session
that just finished generating, with real accumulated cost and
tokens. It is NOT idle.

Regression fixed in v3.2.0: `renderPresence` in
`src/plugin/local-presence.js` used to compute
`isIdle = !session || session.state === "Waiting for command"`.
That routed a finished session into the `idle` template set, whose
`details` often hardcodes `• $0 spent` (see the example config).
The cost accumulator was never reset; only the DISPLAYED text reset
to $0 when the AI finished, because `byState["Waiting for command"]`
(the user's "Completed!" + dynamic `{costCompact}` template) was
dead code.

**Rule:** `isIdle` must be `!session` ONLY. A session in
`"Waiting for command"` goes through
`chooseTemplates(config.templates, state)` so
`byState["Waiting for command"]` takes effect and its cost persists.
The `idle` template set is for "no session at all" (queue empty,
nothing displayed).

Regression coverage: `tests/template-selection.mjs` (13 assertions)
guards this exact behavior. Do not remove or weaken that file's
assertions about WAITING rendering dynamic cost.

### Prompt count from session.context severely undercounts

Fixed in the V2 prompt count overhaul. `session.context` returns only
the context window (~100 messages), not the full message history. For
a session with 878 user prompts, `session.context` returned only 9.

**Rule:** never use `session.context` for counting prompts or messages.
Use the SQLite database directly (see "V1 vs V2 Session Storage" above).
The `countAllUserMessages()` function is the reference implementation.

Also note: `session.execution.started` must NOT call `addPrompt()` since
the `prompt` hook already counts the same prompt. Double-counting
produces inflated counts like 3 when only 2 prompts were sent.

### V2 execution state must prefer native events over context polling

`session.context()` is a statistics/history fallback, not an authoritative
execution-state source. Immediately after a new prompt starts, it can return
the previous assistant message with a completed timestamp. If that result is
allowed to drive the state machine, a real `Thinking` execution is rendered
as `Completed!` until `session.step.started` arrives.

The V2 runtime therefore marks prompts and executions as pending/active. While
that guard is set, context polling may update cost, tokens, and prompt data,
but it must not select `Waiting for command`, `Typing`, or another state from
the historical message list. Native execution, reasoning, text, and tool
events are authoritative.

`session.step.ended` with `finish=stop` also does not automatically mean
`Working`: it is commonly the final model step before
`session.execution.succeeded`. Keep the current `Thinking`/`Typing` state
until the terminal execution event. Use `Working` for tool-call steps and
other active tool execution.

Regression coverage lives in `tests/v2-entry.mjs`. It checks stale completed
assistant history, the ignored-poll log marker, and the stopped-step
transition.

### V2 location reload must preserve the displayed session

`location.shutdown` can be emitted while OpenCode evicts or reloads one
location service. It is not proof that every location or client window has
closed. The V2 runtime must therefore keep the shared session map and the
last displayed session when handling this event, then restart the event
subscription.

Do not alter execution guards in this handler because the event may belong to
one location while the shared session map contains sessions from sibling
locations. Native terminal events and the existing watchdog remain
responsible for settling execution state. Do not call `sessions.clear()` or
set `displayedID = null` in this handler.

Template fallbacks also treat the unresolved `?` marker as missing. This
prevents a session-less reload render from leaking `? (?)` or `0/? tok` into
Discord. Regression coverage lives in `tests/v2-entry.mjs`,
`tests/template-selection.mjs`, and `tests/model-name-style.mjs`.

## Documentation Maintenance

When the project changes in ways that affect how an agent should
work on this codebase, update the relevant documentation IN THIS
ORDER before proposing a commit:

1. The code itself (source files, tests, scripts)
2. `docs/CLI-REFERENCE.md` (commands and example output)
3. `docs/INSTALL.md` (install flow)
4. `docs/ARCHITECTURE.md` (architecture diagrams and flow)
5. `docs/PLATFORM-NOTES.md` (per-OS notes, only if changed)
6. `docs/TROUBLESHOOTING.md` (add to root causes section if a new
   bug class is found)
7. `CHANGELOG.md` (final, user-facing summary of what changed)
8. This project-level `AGENTS.md` (if the change affects project
   facts, structure, critical implementation details, or known bugs)
9. `templates/AGENTS.md` (if the change affects how templates are
   authored, validated, or reviewed)
10. The global `~/.config/opencode/AGENTS.md` (if the change affects
    general working conventions, not just project specifics)
11. Commit the changes with a Conventional Commits message

Both AGENTS.md files are PART of the maintenance cycle, not
one-time setup documents. Future agents reading them should trust
that they reflect the current project state.

## Template Catalog Activity

Templates are reviewed content. `templates/AGENTS.md` is the source of
truth for template authorship and is enforced by
`scripts/validate-templates.js`, not by review alone. Anything an agent
adds there must pass:

```bash
npm run validate:templates
npm run site:build
```

The validator rejects color-based naming (Discord has no text color
channel), markdown, ANSI escapes, missing states, duplicate
rendered states, unknown variables, and any field that renders longer
than Discord's 128-character limit. Do not weaken these checks to make
a template pass; fix the template instead.

Emoji are allowed in template text. Discord renders them as ordinary
characters in the activity card, so the validator does not reject them.

The site preview renders all six states and is not a color theme. A
template changes wording and information priority only. Artwork, card
surface, font, and colors stay fixed because Discord controls them.


## Lessons Learned (across v2.0.x and v3 design)

### Study prior versions before redesigning

When the user reports a regression after a redesign, the FIRST thing
to do is `git log --oneline` and read the previous design (use
`gh release view <tag>` or `git show <tag>:path`). The user
explicitly asked the v2.0.8 author to look at v2.0.6 because the
simpler design worked better for their use case. Several rounds of
"smart" complex fixes later, we ended up with the simple design
plus a small set of targeted improvements. If the user pushes back
on complexity, the answer is usually less, not more.

### Build the diagnostic surface before fixing the bug

When debugging integration code, build a local-first log of what
the plugin INTENDS to do (events seen, state transitions, rendered
payloads) BEFORE pushing anything to the external service. The
local log lets the user and the agent distinguish "plugin bug"
from "service bug" without guessing. Phase 1 of this project is
exactly that: local log only, no Discord push, until the user
confirms the log captures reality correctly.

### User's UX expectations beat clever engineering

The user explicitly said: "v2.0.6 was smooth, v2.0.7+ flickers."
That is the most important feedback. Smoothness of state
transitions matters more than the technical correctness of
leader election. If the user's UX expectation is "state updates
should feel real-time without display restart", work backward
from there. The Phase 2 daemon is the architectural answer.

### Discord IPC is single-connection per Application ID

This is a hard constraint set by Discord. Phase 1 sidesteps it
entirely by not pushing. Phase 2 sidesteps it by holding the single
connection in a daemon shared by all OpenCode instances, with
SET_ACTIVITY updates happening in place on the existing connection
(no reconnect, no handshake).

### Always surface architectural limits early

The v2.0.x -> v2.1.2 -> v3 effort spent multiple commits trying
to mask the "per-session worker + handoff = display flicker" limit
with clever coordination. The limit was architectural and cannot
be patched. The right move was to call it out at the start
("this is inherent to the design"), not to keep adding fix layers
that introduced new bugs. When the user pushes back hard ("kalo
gabisa jangan dipaksakan"), that is the signal that you have hit
an architectural limit, not a transient bug. Stop iterating and
propose the redesign.

### Add crash diagnostics BEFORE attempting to fix a silent death

When debugging a child process that dies without leaving a trace
(no exit log, no SIGTERM, no stderr), the first move is to add
diagnostics, not to attempt fixes. The Phase 2 EPIPE bug took
several rounds because we kept guessing (clearActivity race, then
fingerprint race, then refresh removal). All of those fixes were
plausible but wrong. The actual cause was only visible AFTER adding
`process.on("uncaughtException")` and `process.on("unhandledRejection")`
handlers (commit `05e99de`), which logged the EPIPE stack trace
pointing at `logToFile` line 133.

**Rule:** for any long-lived child process, register these handlers
on day one:
- `process.on("uncaughtException")`: log and exit(1)
- `process.on("unhandledRejection")`: log and exit(1)
- `process.on("beforeExit")`: log the code (event loop drained)
- `process.on("exit")`: log the code via sync appendFileSync

These are the only way to see what killed the process. Without
them, silent death looks like "the daemon just stopped" and you
end up guessing.

### `!` operator at job-level `if:` requires `${{ }}` wrapper

In GitHub Actions workflow files, the `!` (negation) operator at
the job level (`jobs.<id>.if`) must be wrapped in `${{ }}`:
`if: ${{ !contains(...) }}`. Without the wrapper, YAML treats
`!` as a reserved tag prefix and the workflow parser fails before
any job can execute. Step-level `if:` conditions have the same
requirement for expressions starting with `!`.

### `secrets` context is NOT available in step-level `if:`

GitHub Actions does not allow accessing the `secrets` context
directly in `jobs.<id>.steps[].if`. Using `if: secrets.NPM_TOKEN`
(with or without `${{ }}`) produces:
"Unrecognized named-value: 'secrets'".

The workaround is to pass the secret to an `env:` variable and
check the env variable instead:
```yaml
- name: Publish
  if: env.NPM_TOKEN_CHECK != ''
  env:
    NPM_TOKEN_CHECK: ${{ secrets.NPM_TOKEN }}
  run: npm publish
```

This applies to ANY secret, not just NPM_TOKEN.

### `files` field in package.json breaks npm v11 git dep installs

npm v11's git dependency handler uses the `files` field from
package.json to determine which files to extract from the git
clone. A bug in v11 causes incomplete extraction when `files` is
present: only `src/` and `.github/` appear in the installed
package, while `bin/`, `config/`, `docs/`, and other files listed
in `files` are missing. The `opencode-rpc` binary symlink is
created but broken because `bin/opencode-rpc.js` does not exist
in the partial extraction.

Fix: remove the `files` field from package.json and use
`.npmignore` instead. Without a `files` field, npm includes all
git-tracked files minus `.npmignore` patterns, which works
correctly in both npm v10 and v11 for git deps and published
packages.

The `check-pkg.js` prepack script must be updated to handle
absent `files` (it previously required the field) by verifying
disk presence instead.

### Distinguish hypothesis-confirming diagnostics from actual fixes

In the Phase 2 EPIPE debug, two commits were wrong hypothesis
attempts that turned out to be no-ops:
- `92ef569` removed the hello-time refresh clearActivity under
  the theory that "Discord drops SET_ACTIVITY within 1-2s of
  clearActivity". Real cause was something else, but the removal
  is still correct (refresh was redundant safety net).
- `05e99de` added `.catch()` to fire-and-forget async calls. The
  real cause was EPIPE, not unhandled rejections, but the catches
  are still correct (any future rejection should not crash).

**Rule:** when the user's symptom persists across multiple fix
attempts, the next step is to add a diagnostic that would
definitively confirm or deny the current hypothesis (not just
another attempt at the fix). For "every other cycle fails", the
right diagnostic was a unique log line that ONLY appears in the
failing cycle, which is exactly what `process.on("uncaughtException")`
provided.

### User's detailed observation is the most valuable debugging data

The user's report "odd cycles work, even cycles fail" was the
smoking gun. From that single sentence:
- The bug must be related to cycle parity (alternating behavior)
- The most likely culprit is process lifecycle (start/exit)
- Diagnostic focus should be on what changes between odd and even
  cycles (parent process death, daemon spawn, etc.)

Without that observation, this could have been days of guessing
about Discord's IPC behavior, app-id rate-limits, or any number
of other theories. When debugging, always ask the user for
specific patterns they observed, even if they seem small. The
"every other cycle" pattern immediately narrowed the search to
process lifecycle, which is where the bug was.
