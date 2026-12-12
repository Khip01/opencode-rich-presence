# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [3.7.1] - 2026-12-12

### Fixed

- **Activity log no longer grows without bound**: `presence-activity.log`
  rotates at 10 MB to a single `.prev` backup (replacing the previous
  backup, so at most two files ever exist) and lines older than 7 days
  are pruned at startup and at rotation. Bounds are overridable via
  `ORP_ACTIVITY_LOG_MAX_BYTES` and `ORP_ACTIVITY_LOG_MAX_AGE_DAYS`.
- **Plugin push dedup stops timer log spam**: the 5 second periodic
  push and repeated SDK events re-rendered and re-logged an unchanged
  payload forever (about 650 bytes per tick; roughly 12 MB/day on the
  author's machine). `push()` now fingerprints the rendered payload in
  the plugin process and skips the template/would-push/sent log lines
  and the socket send when nothing user-visible changed. Explicit
  `session.deleted` clears always propagate.

## [3.7.0] - 2026-12-07

Minor release. Adds a shared presence template catalog, a project website, and
new context gauge variables while keeping the v3 daemon architecture and
existing configuration format compatible.

### Added

- **Project website**: add a GitHub Pages landing page with installation
  guidance, supported-state documentation, and a Discord-style live preview.
- **Shared template catalog**: add 22 data-only presence templates with author
  credits, origin badges, descriptions, previews, replacement examples, and
  copy-ready JSON for `discord-config.json`.
- **Template discovery tools**: add search, pagination, browser-local save and
  hide marks, two-template comparison, deep links, and a responsive detail
  sidebar with source JSON and download actions.
- **Template authoring contract**: add a JSON schema, catalog documentation,
  contribution instructions, an issue form for template requests, and a
  validator that checks metadata, states, variables, field length, and
  replacement rules.
- **Context gauges**: add `{contextBar}` and `{contextBarWide}` variables for
  ten-cell and twenty-cell live context bars. The runtime and website preview
  use the same rendering logic.
- **Session Signature**: add the maintainer's config-derived template as the
  first catalog and homepage entry.
- **GitHub Pages deployment**: add a workflow that validates templates,
  generates the catalog data, and deploys the static website.

### Changed

- **Customization workflow**: document how to browse the template catalog,
  copy a template payload, and merge `presence` and `replacements` into an
  existing config without overwriting app, image, or currency settings.
- **Template origin**: require each catalog entry to declare `human`,
  `hybrid`, or `ai` origin metadata and show that origin beside the author.
- **Preview layout**: keep the Discord mockup proportions while adding compact
  previews to homepage tiles and two-column catalog layouts when details are
  open.
- **Package boundary**: keep the website and template catalog in the
  repository while excluding them, along with generated Pages data, from the
  npm package.
- **CI coverage**: run catalog validation and site generation alongside the
  existing runtime, daemon, platform, and packaging tests.

### Fixed

- **Template preview alignment**: normalize Discord tab boxes so active and
  inactive labels share the same baseline and underline position.
- **Catalog detail state**: make the selected card, detail toggle, URL hash,
  and sidebar state agree when opening and closing a template.
- **Deep-link navigation**: open a template on the correct catalog page and
  scroll its card into view, including cards beyond the first page.
- **Sidebar usability**: keep the detail close control reachable with a sticky
  header that compacts while the detail panel scrolls.
- **Responsive homepage tiles**: keep title and author content inset and
  aligned with the card edges while preserving readable compact previews on
  smaller screens.
- **Emoji validation**: allow emoji in rendered Discord text while continuing
  to reject Markdown markers and ANSI escape sequences.

### Tests

- Add 38 catalog regression checks covering preview rendering, variables,
  context gauges, origins, replacement rules, schema validation, and committed
  catalog integrity.
- Extend the full test and syntax gates to include template validation and site
  generation.
- Verify the website at desktop, tablet, and mobile widths, including anchor
  navigation, deep links, detail toggling, sticky headers, tab alignment, and
  homepage tile previews.

### Upgrade notes

- Existing `discord-config.json` files remain valid. No migration is required
  to install v3.7.0.
- Use `opencode-rpc update --stable` for an existing installation, or follow
  the [installation guide](docs/INSTALL.md) for a fresh install.
- The catalog is a source of ready-to-use configuration ideas. Copy only the
  `presence` and optional `replacements` payload into your config, and keep
  your own Discord application, image, currency, and unrelated settings.
- The `Context Gauge` template uses the new context bar variables and requires
  v3.7.0 or newer. Templates that use existing variables remain compatible with
  their declared minimum version.

## [3.6.7] - 2026-11-16

Patch release. Adds protected OpenCode v2 `Asking` and `Compaction` Rich
Presence lifecycles, customizable templates, and safe configuration migration.

### Added

- **Protected V2 Compaction state**: context compaction now has its own
  `Compaction` presence state and restores the previous execution state after
  compaction ends.
- **Protected V2 Asking lifecycle**: question forms now show `Asking` during
  the complete form lifecycle and return to the active execution state after a
  reply or cancellation.
- **Customizable Compaction template**: built-in defaults, the bundled config,
  and the customization guide expose model, mode, cost, context, and prompt
  fields for the Compaction presence.
- **Safe configuration migration**: `opencode-rpc install` can add a missing
  Compaction template to an existing config without overwriting other user
  customizations, creating a timestamped backup first.

### Fixed

- **Discord IPC write failures**: failed writes now transition the IPC client
  through one idempotent disconnect path, so reconnect is notified once even
  when an error is followed by a close event.
- **V2 compaction state being overwritten**: context compaction now has a
  protected `Compaction` state instead of overloading the agent mode, so
  polling and concurrent execution events cannot hide it. The prior execution
  state is restored when compaction ends.
- **V2 questions missing the Asking presence**: `form.created`,
  `form.replied`, and `form.cancelled` now drive the same protected question
  lifecycle as permission events, including session IDs nested in
  `data.form.sessionID`.

### Tests

- Add deterministic coverage for Discord write failures and bounded
  `clearActivity()` retry behavior without requiring Discord Desktop.
- Add V2 regression coverage for protected compaction and question-form state
  transitions, polling arbitration, and rendered `Asking`/`Compaction`
  templates.

### Manual verification

The `Asking` and `Compaction` states were manually verified in Discord after
restarting the OpenCode service and the presence plugin. During compaction,
polling was ignored while the protected state was active, then the prior state
was restored before execution settled to `Waiting for command`.

#### Asking presence

<img width="449" height="190" alt="asking-presence-state" src="https://github.com/user-attachments/assets/3216922d-b189-4ded-8853-54b299d97609" />

#### Compaction presence

<img width="449" height="190" alt="compaction-presence-state" src="https://github.com/user-attachments/assets/f07d025d-422e-4a67-bc7c-4a9c5e6fe470" />

## [3.6.6] - 2026-11-15

Patch release. Fixes presence that appeared on OpenCode startup from an old
session, and presence that stayed on Discord after the displayed session was
deleted.

### Fixed

- **Presence showed an old session on OpenCode startup**: the V2 plugin
  restored the most recent sessions from history and displayed one of them
  immediately, so opening OpenCode without chatting could show an unrelated
  model and cost. Restored sessions now keep the server's last-update time
  and never become the displayed session or reach the daemon until a real
  event or prompt arrives.
- **Presence kept showing the last payload after the displayed session was
  deleted**: the plugin now tells the daemon to drop its payload when no
  session is displayed, and the daemon clears the Discord activity when no
  other instance is showing anything. No reconnect is involved.
- A clear that the daemon cannot write is now logged as `not written` instead
  of `sent`, and is retried a bounded number of times on a live connection.

### Tests

- The daemon logs each state message with how many instances hold a payload
  (`holds=` / `holders_left=` / `clear=`). Lifecycle coverage asserts that
  clearing one of two holders does not clear Discord.

## [3.6.5] - 2026-11-15

Patch release. The core client-lifecycle fix was contributed by
[@chocolocoe](https://github.com/chocolocoe) in
[#5](https://github.com/Khip01/opencode-rich-presence/pull/5). Follow-up
hardening and cross-platform validation were completed during review.

### Fixed

- **Presence left on Discord after an abrupt client exit**: the daemon now
  clears the activity a few seconds after the last plugin process is gone,
  even when that process closed its IPC socket without sending `goodbye`
  (Desktop quit, crash, SIGKILL). If the socket closes before the process
  exits, the daemon rechecks the PID until it is gone. A client that
  reconnects during the debounce window cancels the pending clear.

### Tests

- Add daemon lifecycle coverage for delayed process exit, reconnect debounce,
  multiple clients, normal goodbye, and actual Discord clear frames.
- Run the daemon lifecycle harness as a separate Linux, macOS, and Windows
  workflow job so unrelated V2 harness failures cannot hide its result.
- Keep shared test sandboxes short enough for macOS Unix-domain socket paths.

## [3.6.4] - 2026-11-12

### Fixed

- **Placeholder presence after a V2 location reload**: `location.shutdown` no
  longer clears the shared session map, so the last known session stays on
  screen while the location reloads without changing the state of sessions
  owned by sibling locations.
- **Unresolved template placeholders**: `{var|fallback}` now applies when the
  resolved value is empty or the `?` placeholder. A session-less render shows
  the configured fallback (`OpenCode (standby)`) instead of `? (?)` and
  `0/? tok`.

### Added

- Added V2 lifecycle regression coverage for preserving the last session
  presence after `location.shutdown`.
- Added template fallback coverage for session-less renders.

## [3.6.3] - 2026-11-11

### Fixed

- **Presence disappearing during V2 location reloads**: `location.shutdown`
  now resets local session/display state and restarts event handling without
  immediately sending the daemon a goodbye. OpenCode can emit this event
  while evicting and replacing an idle location service, so it is not treated
  as proof that every client window has closed.
- **Final V2 cleanup**: disposal of the last V2 plugin setup now waits through
  a bounded five-second reload grace period before stopping Presence. A
  replacement setup cancels the pending stop, while final cleanup still sends
  goodbye and clears Discord activity.

### Added

- **V2 lifecycle regression coverage**: the entry harness now verifies
  transient location shutdown, replacement setup cancellation, and delayed
  final cleanup.

## [3.6.2] - 2026-11-04

### Fixed

- **Wrong context limit for custom providers**: the plugin read
  `opencode.jsonc` with a parser that only stripped whole-line comments, so
  an inline `//` comment (for example on a `limit.context` line) made the
  whole file unparseable and every custom provider limit was dropped. Such
  sessions fell back to whatever bare-id limit came first from the model
  catalog, which is how a 384K-window model rendered as `353.7K/200K tok`.
  Configs are now parsed as JSONC (comments and trailing commas), provider
  limits are keyed provider-first, and the config file is re-read on demand
  when a model has no known window.
- **Stale context limit after a model switch**: a session that switched to a
  model with an unknown window kept rendering the previous model's limit.
  The limit is now cleared and reloaded instead, and an unknown window
  renders `?` rather than `0`.

## [3.6.1] - 2026-10-31

### Added

- **Model effort template variables**: V1 and V2 now resolve the selected
  model variant's reasoning effort and expose `{effort}`, `{effortLower}`,
  `{effortUpper}`, and `{effortCapital}`. Standard effort variants are
  recognized directly; custom aliases use `reasoningEffort` metadata when
  available, and unknown or absent effort remains empty. Boolean effort
  conditionals can omit separators when no effort is available.
- **Expanded configuration examples**: README, the example JSON, and the
  customization guide now demonstrate conditional effort, compact `tok`
  context labels, and compact `prmpts` counts.

## [3.6.0] - 2026-10-28

### Added

- **Presence auto-clear when OpenCode is closed**: a new TUI plugin part
  (`src/plugin/index.tui.js`) touches a heartbeat file every 10 seconds
  from inside each OpenCode client window. The server part reads that
  file's mtime and clears the Discord presence once every window has been
  closed for `ORP_CLIENT_TIMEOUT_MS` (default 30 seconds). Presence keeps
  showing without any idle limit while a window is open, keeps showing
  server-side work (for example a headless `opencode run`) until it
  finishes, and resumes the moment a client or new activity appears.
  Clients without TUI parts leave no heartbeat file and keep the legacy
  always-on behavior.

### Changed

- **`opencode-rpc install` (V2) installs a plugin directory**
  (`~/.config/opencode/plugins/opencode-rich-presence/`) with `index.js`
  (server part) and `tui.js` (TUI part) re-export shims instead of a
  single-file symlink; OpenCode resolves both plugin parts by their root
  file names. The shims are real files inside the directory that
  re-export the parts from the npm install: since OpenCode v2.2.0 the
  loader silently drops a plugin directory whose resolved entrypoint
  lies outside the directory after symlink resolution (a containment
  check against symlink escapes), so symlinked parts load nothing and
  log nothing. `npm update -g` is still picked up without re-linking.
  The directory carries no package manifest on purpose: a manifest
  `name` makes OpenCode resolve the parts as package specifiers through
  node_modules instead of as files in the directory. Legacy single-file
  links and symlink-form directories are migrated in place. V1 installs
  keep the single-file symlink unchanged.

## [3.5.0] - 2026-10-27

### Fixed

- **V2 presence stuck on Working**: a shared event subscription that ended
  silently (location shutdown, service restart) was never resubscribed, so
  native terminal events stopped arriving while hooks kept running. The
  execution guard then never cleared and every poll was skipped with
  `poll state ignored ... execution active`, freezing the presence on
  `Working`. The event loop now resubscribes with backoff (1s doubling up
  to 30s) on a clean end or an error, and the subscription is handed to a
  surviving plugin location on dispose.
- **V2 guard recovery from lost terminal events**: a guarded poll can now
  release the guard when timestamp evidence proves the turn already
  finished. An assistant answer completed at or after turn start plus the
  server idle stamp (`time.idle`, which only advances on a real idle
  transition) releases the guard as `poll: terminal event recovered`.
  A guard with no activity beyond the watchdog timeout
  (`ORP_STUCK_GUARD_MS`, default 2 minutes), no in-progress answer, and an
  idle stamp that is absent or at/after turn start releases as
  `poll: watchdog released`. Stale history completed before the prompt
  still never releases the guard.
- **`npm install` crash on npm 10.8.x**: a fresh install (no lockfile)
  resolved the floating `@opencode/plugin` range to 2.2.0, whose new
  optional peer set crashes the npm 10.8.x dependency resolver
  (`Cannot read properties of null (reading 'edgesOut')`). The V2 entry
  now inlines the `Plugin.define` identity helper and the package ships
  zero runtime dependencies, so installs cannot be broken by upstream
  dependency churn again.

### Added

- **V2 watchdog tuning**: new `ORP_STUCK_GUARD_MS` environment variable
  overrides the stuck-guard watchdog timeout in milliseconds.
- **Regression coverage for guard recovery**: the V2 harness verifies
  watchdog release, idle-stamp recovery, stale-history protection against
  fake recovery, and event stream resubscription after a silent end.
- **Install failure diagnostics**: the CLI lifecycle harness now prints
  the npm/node versions, exit code, and stderr/stdout when the sandbox
  `npm install -g` fails, instead of only reporting a non-zero exit.

### Removed

- **`@opencode/plugin` runtime dependency**: the V2 entry used only its
  `Plugin.define` identity helper, which is now inlined. Installing the
  package no longer pulls a 273-package dependency tree.

## [3.4.2] - 2026-10-24

### Fixed

- **V2 execution-state arbitration**: `session.context()` polling can return
  the previously completed assistant message while a new execution is
  starting. The V2 adapter now treats native execution and reasoning events
  as authoritative while an execution is pending or active, so stale history
  cannot replace `Thinking` or `Typing` with `Completed!`.
- **V2 Thinking state**: a normal `session.step.ended` with `finish=stop` no
  longer masquerades as a `Working` tool step. Tool-call steps still use
  `Working`, and the terminal execution event selects `Waiting for command`.
- **V2 state regression coverage**: the harness now verifies stale assistant
  history protection and confirms that stopped model steps do not produce a
  false `Working` transition.

## [3.4.1] - 2026-10-22

### Fixed

- **V2 prompt count from database**: prompt count now reads the OpenCode
  SQLite database directly (`~/.local/share/opencode/opencode.db`) instead
  of relying on `session.context` which only returns the context window
  (~100 messages). The fix handles both V1 and V2 session storage:
  V2 sessions use the `session_message` table (column `type='user'`),
  V1 sessions use the `message` table (JSON `data.role='user'`).
  Sessions migrated from V1 via `/update` keep their messages in the
  V1 `message` table even though the session entry lives in `session_v2`.
  Each table query has its own try/catch so V1-only and V2-only users
  are handled safely.
- **V2 model limit lookup**: custom models defined in `opencode.jsonc`
  now resolve their context limits via a config file fallback when
  `ctx.model.list()` omits them, fixing the `/0` model limit display.
- **V2 context tokens**: `contextTokens` now reports the active context
  size from the latest message instead of cumulative session totals,
  fixing inflated values like 63.7M when the real context is 237K.
- **V2 prompt count**: `session.execution.started` no longer double-counts
  prompts already tracked by the `prompt` hook, fixing inflated counts
  like 3 when only 2 prompts were sent.
- **V2 config hot-reload**: `discord-config.json` changes are detected
  via mtime polling and applied without requiring `opencode service
  restart`.
- **V2 `/exit` presence cleanup**: `location.shutdown` events now clear
  sessions and disconnect from the daemon, preventing stale Discord
  presence after `/exit`.

- **OpenCode v2 activity updates**: the V2 adapter now consumes native
  execution, step, text, reasoning, tool, compaction, retry, idle, and
  usage events instead of relying mainly on V1-compatible message events.
- **V2 session selection**: the most recently active session now wins,
  preventing an older session stuck in `Working` from blocking a newer
  OpenCode window.
- **V2 statistics**: V2 model references, assistant messages, token usage,
  and cost totals are normalized into the shared session state.
- **V2 multi-location setup**: plugin locations in one OpenCode service
  share one event subscription and polling loop instead of duplicating
  background work.
- **V2 daemon reconnect**: service reloads reconnect to an existing daemon
  without spawning one before the first prompt.
- **V2 model limits**: provider-prefixed model catalog IDs resolve to the
  configured context limit when native events expose a shorter model ID.

## [3.4.0] - 2026-10-01

OpenCode v2 support, contributed by
[@bariscodefxy](https://github.com/bariscodefxy) in
[#3](https://github.com/Khip01/opencode-rich-presence/pull/3).
The v1 entry is unchanged.

### Added

- **OpenCode v2 support**: new plugin entry `src/plugin/index.v2.js`
  (plugin id `opencode-rich-presence-v2`) using the v2 API
  (`Plugin.define` with `prompt` / `context` / tool hooks plus an
  event subscription). Daemon, templates, and `discord-config.json`
  are shared with the v1 entry; only the event wiring differs.
  Verified live against OpenCode v2.0.15 (CLI and Desktop backend)
  on Windows: prompt fires, model/limits resolve via the v2
  context, payload reaches the daemon, daemon pushes with
  `discord=connected`.
- **`opencode-rpc install` picks the entry**: probes
  `opencode --version` and symlinks the matching entry (v1 or v2)
  under the same `~/.config/opencode/plugins/opencode-rich-presence.js`
  name, so exactly one entry loads. Asks when no OpenCode binary is
  found (Desktop-only installs without the CLI on PATH).
- **`@opencode/plugin` dependency** (`^2.0.15`, used only by the v2
  entry). Smoke test allows exactly this dependency.
- **`tests/v2-entry.mjs`**: 25-assertion harness driving the v2 entry
  with a mocked v2 context (no v2 binary needed) against a live
  sandbox daemon. Covers hook registration, prompt push, the bare
  model-id shape, `set-enabled` forwarding/gating, missed-forward
  retry, and tick-driven forwarding without a prompt. Wired as
  `npm run test:v2-entry`, into `npm test`, and into both CI lanes.

### Fixed

- V2 entry now forwards the on/off marker to the daemon as
  `set-enabled` (like the CLI does), so `off` clears the Discord
  activity even when the CLI's one-shot control message missed.
  The value is committed only after the write lands, so a missed
  delivery is retried by the next push or interval tick; the tick
  also forwards marker flips on its own, without waiting for the
  next prompt.
- V2 `daemonStopped` only suppresses spawning a new daemon; a live
  daemon is reused, matching v1.
- V2 recycles a daemon whose hello ack lacks `set-enabled`
  (SIGTERM, wait for exit, respawn) instead of silently dropping
  control messages.
- V2 `context` hook stores the bare model id everywhere (one shape,
  like v1) so context-limit resolution does not depend on hook
  order. Session-level cost/token totals are no longer mixed into
  the per-message accumulator.
- V2 skips the 5s stats refresh once the session is `WAITING`.
- `install` defaults to the V1 entry when the OpenCode version
  cannot be detected.

## [3.3.2] - 2026-09-30

Housekeeping release: the per-instance presence state snapshots no
longer pile up in the config directory.

### Added

- **Per-instance state files moved to a subfolder**: the
  `presence-state-pid<N>.txt` snapshots now live under
  `~/.config/opencode/presence-states/` instead of directly in the
  config directory, where hundreds of them buried `opencode.jsonc`,
  `AGENTS.md` and friends in `ls` output. Existing flat files are
  migrated once at plugin init.
- **Automatic garbage collection**: on plugin init, snapshots whose
  writing process is dead are removed, anything older than 72 hours is
  removed (catches PIDs recycled onto unrelated long-lived processes),
  and the survivors are capped at the 20 newest by mtime. Names whose
  PID cannot be parsed are never deleted by the liveness pass. The GC
  runs once per OpenCode session and never fails the session.
- **`tests/presence-gc.mjs`**: 31-assertion harness covering layout,
  migration (including collisions and idempotence), dead/live/unparsed
  PID handling, the age fallback, the cap, and idempotent re-runs.
  Wired as `npm run test:presence-gc`, into `npm test`, and into both
  CI lanes.

### Changed

- `opencode-rpc uninstall` removes the whole `presence-states/`
  directory recursively, keeping the legacy flat glob as a fallback
  for installs that never ran the new plugin init.
- `opencode-rpc info` lists per-instance snapshots from both the new
  subfolder and any leftover flat files, deduplicated by name.

## [3.3.1] - 2026-09-29

Windows named-pipe support, contributed in
[PR #2](https://github.com/Khip01/opencode-rich-presence/pull/2) by
[@engix3](https://github.com/engix3), and completed here so the
Windows path is real rather than half-implemented. `main` now runs a
blocking `windows-latest` CI lane, which is the first time this
project has executed any Windows code in CI.

### Added

- **Windows support**: the daemon IPC address and the Discord IPC
  lookup now work on Windows. On POSIX these are Unix domain socket
  files; on Windows they are named pipes (`\\.\pipe\...`), which Node's
  `net` module drives through the same `listen()` / `createConnection()`
  API. Discord Desktop is discovered through
  `\\.\pipe\discord-ipc-N` (and the `\\?\pipe\` NT-namespace form) for
  ids 0-9, with both spellings tried so the client does not depend on
  which one the running Discord build accepts. Linux and macOS paths are
  unchanged: the daemon still uses
  `~/.config/opencode/.opencode-rich-presence.sock` and Discord is still
  found under the temp directories.
- **Per-user pipe names**: Windows named pipes are machine-global, so a
  fixed pipe name would let two accounts on one PC fight over the same
  daemon. The pipe name now carries a short hash of the OS username.
- **`src/shared/daemon-liveness.js`**: one cross-platform answer to "is
  a daemon serving?", based on the PID file plus `process.kill(pid, 0)`.
  `isPidAlive()` treats `EPERM` as alive (the process exists but belongs
  to another user) and only `ESRCH` as dead. `isDaemonAlive()` requires
  both a readable PID file and a living process, so neither a stale PID
  file nor a stale socket file is mistaken for a healthy daemon.
  `isDaemonReady()` additionally requires a bound socket on POSIX,
  because the daemon writes its PID file before it calls `listen()`.
  `unlinkSocketPath()` is a no-op on Windows, where the pipe namespace
  entry belongs to the process and disappears when it exits.
- **`windows-latest` CI lane**: `.github/workflows/test.yml` moved to a
  `matrix.include` with a `suite` dimension. Linux keeps Node 20/22/24
  running everything; Windows runs Node 22 over the portable subset
  (syntax, smoke, template-selection, model-name-style, replacements,
  win-path, presence-toggle, phase2-v2). Blocking: a red Windows job
  blocks the merge. `phase1`, `phase2` and `cli-lifecycle` stay
  Linux-only until they are ported off their hardcoded `/tmp` paths and
  `bash` calls.
- **`tests/win-path.mjs`**: 41-assertion harness covering the liveness
  helpers, the IPC address shape, and static guards against
  reintroducing the bugs below. Wired as `npm run test:win-path` and
  into `npm test`.
- **Test coverage on every PR**: template-selection, model-name-style,
  replacements, presence-toggle and win-path previously ran only at
  release time; they now run in the commit-time workflow too.

### Fixed

- **`on` / `off` could not reach the daemon on Windows**: the full pipe
  name now lives in `DAEMON_SOCKET`, but `presence-control.js` and
  `daemon-client.js` still ran the address through a local
  `socketPathForPlatform()` that prepends `\\.\pipe\`. The result was
  `\\.\pipe\\.\pipe\opencode-rich-presence`, so control messages went
  nowhere and the daemon kept pushing. Both helpers are gone;
  `DAEMON_SOCKET` is now the single source of truth for the address.
- **Every daemon-liveness check was wrong on Windows**: `existsSync()` is
  a no-op for a named pipe, so the plugin never reused a running daemon
  and kept spawning more, the spawner waited out its full timeout, and
  `info` always printed the socket as absent. All of these now go
  through `isDaemonAlive()`.
- **Discord handshake could never succeed on Windows**: the Windows pipe
  candidates were added to the list but then skipped by an `existsSync`
  pre-filter that a named pipe never passes. The pre-filter now applies
  only to real files, and every pipe candidate is probed.
- **Stale bookkeeping on Windows**: `kill`, `restart`, and `uninstall`
  tried to `unlink` a pipe path, which cannot work and printed a
  misleading failure. `restart` also printed "Removed stale socket" on
  Windows where no socket file exists.
- **Test harnesses assumed a POSIX socket file**: `presence-toggle` and
  `phase2-v2` polled `existsSync(DAEMON_SOCKET)` to decide the daemon
  was up, so on Windows they reported a healthy daemon as absent.
  `phase2-v2` also hardcoded `<dir>/.opencode-rich-presence.sock` as its
  connect target, which would have made `connectClient` fail outright.
  Both now import `DAEMON_SOCKET` and poll `isDaemonReady()`.

## [3.3.0] - 2026-09-15

### Added

- **`opencode-rpc on` / `opencode-rpc off`**: toggle Rich Presence
  without stopping the daemon. `off` clears the Discord activity and
  gates the push path; `on` resumes instantly because the daemon (and
  its single Discord IPC connection) stays alive, avoiding Discord's
  App-ID reconnect cooldown. The intent is persisted to
  `~/.config/opencode/.opencode-rich-presence.state.json` so it
  survives a restart, and a running daemon is notified over the local
  socket with a new `set-enabled` message.
- **`opencode-rpc kill`**: stop the daemon permanently, with a
  default-N confirmation warning about the reconnect cooldown. Sets
  `daemonStopped` so the auto-spawn on chat.message does not undo the
  kill.
- **`opencode-rpc spawn`**: start the daemon again after a `kill`.
  Clears `daemonStopped`, spawns the daemon, waits for the socket, and
  re-enables pushing.
- **Presence state marker** (`src/shared/presence-state.js`): atomic
  read/write of `{presenceEnabled, daemonStopped, updatedAt}`. Missing,
  empty, or corrupt file falls back to enabled and not-stopped.
- **`src/shared/presence-control.js`**: one-shot `set-enabled` message
  to the daemon over the local socket, with a short timeout. A missing
  daemon is a no-op, never a CLI failure.
- **`src/cli/colors.js`**: zero-dependency ANSI helper. Color is off
  when stdout is not a TTY, off when `NO_COLOR` is set, on when
  `FORCE_COLOR` is set.
- **`tests/presence-toggle.mjs`**: 56-assertion harness covering the
  state marker (defaults, corrupt file, merge semantics), dispatcher
  recognition of the new commands, grouped help output, color-off when
  piped, `on`/`off` persistence, `kill` confirmation (y/N), `spawn`
  refusal while disabled, `on` clearing the kill lock, and the daemon
  singleton (the CLI refuses to spawn over a live daemon and a second
  worker daemon exits immediately). Wired as `npm run
  test:presence-toggle` and into `npm test`.

### Changed

- **`src/worker/daemon.mjs`**: added the `set-enabled` handler, an
  `enabled` gate at the top of `pushCurrentPresence`, and a
  `lastClearAt` guard so an `on` right after an `off` waits out
  Discord's silent SET_ACTIVITY drop window (~1.5s) instead of losing
  the first push. The enabled flag is bootstrapped from the state
  marker at daemon start.
- **`src/plugin/index.js`**: reads the state marker at load and on
  every `REFRESH_INTERVAL` tick, skips `sendStateToDaemon` when
  presence is off, and suppresses daemon spawn when `daemonStopped`
  (a daemon that is already listening is always reused).
- **`src/plugin/daemon-spawner.js`**: honors `daemonStopped`; exports
  `findNodeExecutable`, `spawnDaemonDetached`, and
  `waitForDaemonSocket` for the `spawn` CLI command.
- **`src/cli/help.js`**: commands grouped into Setup, Presence,
  Daemon, and General sections; headers and command names are
  colorized when the terminal supports it.
- **`src/cli/info.js`**: shows the presence state marker path, the
  enabled/disabled state, and the kill lock when set.
- **`src/cli/uninstall.js`**: removes the presence state marker.
- **Version bumped to `3.3.0`** across `package.json`,
  `src/cli/help.js`, `README.md`, `docs/`, and `AGENTS.md`.

### Fixed

- **Stale daemon ignored `on`/`off`**: a daemon started before an
  upgrade kept running pre-`set-enabled` code (Node does not
  hot-reload a running process), so `off` silently did nothing and the
  Discord activity stayed. The hello ack now advertises
  `capabilities: ["set-enabled"]`; the plugin detects a daemon that
  lacks the capability and recycles it (SIGTERM, wait for exit,
  respawn, reconnect).
- **`on` left the kill lock in place**: after `opencode-rpc kill`,
  running `on` alone did not clear `daemonStopped`, so the plugin
  refused to spawn and presence never came back until `spawn` was run
  manually. `on` now clears both flags ("resume now" semantics).
- **`daemonStopped` blocked reuse of a live daemon**: the plugin
  refused to connect to an already-listening daemon while the flag was
  set. The gate now only suppresses spawning.
- **`spawn` could steal the socket from a live daemon**: starting a
  second daemon unlinked the running daemon's socket path and opened a
  second Discord IPC connection, so `off`/`on` landed on the new
  daemon while pushes kept flowing through the old one and presence
  looked hung until OpenCode was restarted. The daemon is now a
  singleton: `daemon.mjs` `main()` exits when the PID file names a
  live process, and `opencode-rpc spawn` refuses with "already
  running" and points at `restart`.
- **Test daemons leaked**: the phase1/phase2/phase2-v2 harnesses now
  sweep every daemon bound to their sandbox `OPENCODE_CONFIG_DIR` at
  start and end, so `npm test` no longer leaves detached daemons
  behind holding a real Discord IPC connection.

### Docs

- **`docs/ARCHITECTURE.md`**: documented the `set-enabled` IPC message,
  the presence state marker, the auto-spawn suppression, and the new
  CLI subcommands.
- **`docs/TROUBLESHOOTING.md`**: added "presence is off and I don't
  remember turning it off" and "I killed the daemon and after spawn
  Discord still shows nothing".
- **`docs/CLI-REFERENCE.md`**: added sections for `on`/`off`, `kill`,
  and `spawn`.

## [3.2.0] - 2026-08-01

### Added

- **Template model name variants** for `{model}` display. Four variables
  are now available in any presence template (`details`, `state`,
  `largeImageText`, `smallImageText`, `byState`, `idle`):
  - `{model}` — full raw code (existing, unchanged, e.g. `oc/muse-spark-1.2-contributor-free`).
  - `{modelCode}` — code only, provider prefix stripped (after last `/`, any level). `oc/muse-...` -> `muse-...`, `kc/stepfun/step-3.7-flash:free` -> `step-3.7-flash:free`.
  - `{modelName}` — from code, replace `-`/`_`/`:` with space (dots kept so `1.2` stays `1.2`), Title Case each word. `muse-spark-1.2-contributor-free` -> `Muse Spark 1.2 Contributor Free`.
  - `{modelNameLower}` — same as `modelName`, lowercased.
  Variables can be mixed in one string (e.g. `"{modelName} | {modelCode}"`), and fallback syntax works (`{modelCode|OpenCode}`).
- **`tests/model-name-style.mjs`**: 44-assertion harness covering
  `formatModelCode`, `formatModelName`, `getTemplateVars` model vars,
  `renderTemplate` integration, and `renderPresence` end-to-end. Wired
  as `npm run test:model-name-style` and into `npm test`.
- **Wildcard replacements** on template vars. Top-level `replacements: [{ vars, from, to }]` rewrites var values before rendering. Wildcard `*` only at the edges of `from` (`Free`, `*Free`, `Free*`, `*Free*`), literal and case-sensitive. Examples: `* Free -> ""` on `modelName` strips tier suffix, `plan -> Planning` on `mode` maps enum. Rules chain in order and apply to all templates (`details`, `state`, `byState`, `idle`). Includes `tests/replacements.mjs` (35 assertions, `npm run test:replacements`).

### Changed

- **`src/plugin/template-engine.js`**: `getTemplateVars` now derives
  `modelCode`, `modelName`, `modelNameLower` via `formatModelCode` and
  `formatModelName`. `model` stays the raw full string. Fallback value
  `?` propagates consistently.
- **Version bumped to `3.2.0`** across `package.json`, `src/cli/help.js`,
  `README.md`, `docs/` and `AGENTS.md`.

### Docs

- **`config/discord-config.example.json`**: added `_help_modelVars` and
  `_help_replacements` with wildcard examples.
- **`src/shared/constants.js`**: added `VALID_TEMPLATE_VARS` allowlist for replacement targets.
- **`src/plugin/config-resolver.js`**: added `normalizeReplacements` validation.
- **`src/plugin/template-engine.js`**: added `applyReplacements` and wildcard matching; `getTemplateVars` now takes `replacements`.
- **`src/plugin/local-presence.js`**: passes `config.replacements` to `getTemplateVars`.
- **`docs/CUSTOMIZATION.md`**: expanded available variables table
  (`modelCode`, `modelName`, `modelNameLower`) and added a dedicated
  "Model Name Variants" section with mixing examples.
- **`docs/ARCHITECTURE.md`**: documented `getTemplateVars` model
  variant derivation.
- **`README.md`**: updated available variables table.

## [3.1.9] - 2026-08-01

### Fixed

- **Discord presence reset to "$0 spent" when the AI finished.** A
  session in the `"Waiting for command"` state (shown as
  "Completed!" in the user's config) was treated as idle, so the
  renderer picked the `idle` template set whose `details`
  hardcoded `• $0 spent`. The accumulated cost was never reset
  (it stayed correct on the session), only the displayed text
  reset to $0. Root cause: `src/plugin/local-presence.js` computed
  `isIdle = !session || session.state === "Waiting for command"`,
  which short-circuited `byState["Waiting for command"]` (the
  user's "Completed!" + dynamic `{costCompact}` template) into
  dead code. Fix: only a truly absent session (queue empty,
  nothing displayed) uses the `idle` template set. A session in
  `"Waiting for command"` now renders through
  `chooseTemplates(config.templates, state)`, so
  `byState["Waiting for command"]` takes effect and the real cost
  (e.g. `$0.26 spent`) persists after the AI finishes.
- **`byState["Waiting for command"]` template is now honored.** It
  was previously unreachable because the WAITING state fell through
  to the `idle` set. Users who configured a "Completed!" state text
  or a dynamic cost expression there will now see it.

### Added

- **`tests/template-selection.mjs`**: 13-assertion regression unit
  suite covering template selection for every state. Guards against
  reintroducing the WAITING-as-idle conflation:
  - WAITING session renders dynamic cost, not hardcoded `$0 spent`.
  - WAITING session with zero cost still renders `$0 spent`.
  - Null session (no session at all) uses the `idle` template set.
  - Working / Thinking / Typing / Asking still use their `byState`
    templates.
  - WAITING selects `byState` even when an `idle` template exists.
- **`npm run test:template-selection`** script; `npm test` now runs
  it after phase2-v2 and before cli-lifecycle.

### Changed

- **`src/plugin/local-presence.js`**: `renderPresence` now computes
  `isIdle = !session`. Documentation comment added explaining the
  WAITING vs idle distinction.
- **`src/cli/help.js`** version references bumped to v3.1.9.

## [3.1.8] - 2026-07-09

### Added

- **`.github/workflows/post-release.yml`**: post-release user
  simulation. Triggers on `release: types: [published]`, downloads
  the REAL published tarball from GitHub Releases, and runs the
  full install + update + uninstall flow including upgrade from
  the previous release, `update --stable`, `update --dev`, and
  bad-ref-doesn't-clobber. This is the only place curl-to-GitHub
  runs in the test suite (from CI IP, not the developer's).
  Failures here do NOT retract the release (it is already public);
  they surface as a failed job so the maintainer can decide
  whether to cut a hotfix.
- **`tests/post-release.mjs`**: post-release user simulation
  harness. 10 assertions covering real-tarball install, version,
  help, upgrade from previous release, invalid-ref-doesn't-clobber,
  `update --stable`, `update --dev`, and final uninstall. Can be
  triggered locally with `ORP_POST_RELEASE_FORCE=1` (requires a
  published release matching the version in package.json).
- **Test distribution matrix in `AGENTS.md`**: documents which
  tests live in which workflow (commit-time / pre-release gate /
  post-release user simulation / manual checklist), with explicit
  curl discipline rule (`npm test` MUST NOT curl GitHub by default).
- **Manual test checklist in `AGENTS.md`**: M1-M6 scenarios CI
  cannot cover (Discord IPC, OpenCode integration, multi-window
  handoff, Windows/macOS platform, real network conditions).

### Changed

- **`tests/release-smoke.mjs` renamed to `tests/pre-release.mjs`**.
  Now the explicit **pre-release gate** that runs between `npm pack`
  and `Create GitHub release` in the release workflow. Uses the
  local tarball (no curl), covers install + uninstall + idempotent
  re-install + tarball contents + package.json sanity. ~10
  assertions.
- **`tests/cli-lifecycle.mjs` section 3 default changed**: now
  defaults to `npm pack` (no GitHub curl) so `npm test` is safe to
  run repeatedly from a developer's local machine. Set
  `ORP_USE_GITHUB_RELEASE=1` to opt in to the GitHub download path
  (rare; only for debugging publish-specific issues).
- **`.github/workflows/release.yml`**: replaces
  `npm run test:release-smoke` with
  `npm run test:pre-release -- --tarball=<built-tarball>`. The
  release workflow now runs:
  1. `npm test` (commit-time tests: phase1+2+2-v2+cli-lifecycle)
  2. Smoke (help/version)
  3. `npm pack` + rename
  4. **Pre-release gate** (fail-fast on broken tarball)
  5. Publish to npm (optional)
  6. Create GitHub release
- **npm scripts** (`package.json`): `test:release-smoke` renamed
  to `test:pre-release`, added `test:post-release`.

### Fixed

- **HTTP 429 risk on local `npm test`**: cli-lifecycle.mjs §3 no
  longer unconditionally curl-downloads from GitHub Releases.
  Local runs use `npm pack` (no network). This removes the
  developer's IP from being flagged by GitHub's anti-scraping
  rate limiter.

## [3.1.7] - 2026-07-09

### Added

- **`tests/cli-lifecycle.mjs`: commit-time CLI lifecycle regression
  suite (67 assertions, 3 sections).** Verifies CLI output, arg
  validation, `install.sh` unit checks, and end-to-end install in
  an isolated npm prefix. Falls back to `npm pack` (local tarball)
  when the current version is not yet published.
- **`tests/release-smoke.mjs`: release-time smoke test (~10
  assertions).** Verifies the just-built tarball installs
  cleanly, that `update --ref` can upgrade from the previous
  release, and that an invalid `--ref` does not clobber the
  install. Runs ONLY in the release workflow after the tarball
  is built but before the GitHub release is published.

  Note: `update --stable` and `update --dev` are covered by
  `tests/cli-lifecycle.mjs` (commit-time, runs against local
  source) rather than here, because at release-smoke time the
  current version is not yet published to the GitHub Releases
  API so `--stable` would query the previous release.

  Total assertions across all 5 harnesses when both run
  (commit-time + release-time): 157.

### Changed

- **`npm test` (commit-time)**: now runs phase1 + phase2 +
  phase2-v2 + cli-lifecycle (commit-time portion). Release-smoke
  is invoked separately in the release workflow.
- **`npm run test:release-smoke`**: new script that invokes
  `tests/release-smoke.mjs`.
- **`tests/cli-lifecycle.mjs`**: removed Section 4 (update flow).
  Section 4 requires a published release and moved to
  `tests/release-smoke.mjs`.
- **`.github/workflows/release.yml`**: now runs
  `npm run test:release-smoke` after `npm pack` but before the
  GitHub release is created. A failing smoke test fails the
  workflow (no release published).
- **`.github/workflows/release.yml`**: replaced stale release body
  that recommended `npm install -g <repo>#<tag>` and referenced
  the merged `redesign/v3-daemon` branch. New body leads with the
  curl installer and explains the npm v11 bug.
- **`.github/workflows/test.yml`**: removed `redesign/v3-daemon`
  from branch triggers (merged into main).
- **v3.1.5 GitHub Release body shortened to a "superseded" note.**
  The release page previously contained a long install guide that
  included the broken `npm install -g <repo>#<ref>` pattern. The
  tag and tarball asset are preserved (for reproducibility) but
  the install guidance now lives on the v3.1.6 release page.

## [3.1.6] - 2026-07-09

### Fixed

- **`opencode-rpc help` no longer recommends the broken npm v11
  git-dep install pattern.** v3.1.5's help text included
  `npm install -g Khip01/opencode-rich-presence` as a "stable
  release" install option. That command is broken on npm v11:
  npm reports "added 1 package" but never creates the
  `opencode-rpc` binary, leaving the user with `zsh: command
  not found: opencode-rpc`. Replaced with the curl installer
  and the manual tarball install, both of which work.

- **Removed stale "main is v2.1.1 (pre-redesign)" and
  "redesign/v3-daemon" references from `src/cli/help.js` and
  `src/cli/update.js`.** The `redesign/v3-daemon` branch was
  merged into `main` in v3.0.0-phase2; current `main` is
  v3.1.6.

## [3.1.5] - 2026-07-08

### Added

- **`install.sh` one-liner installer.** A bash script at the repo
  root that downloads the latest stable tarball from GitHub
  Releases and runs `npm install -g <tarball>` + `opencode-rpc
  install`. Closes the fresh-install gap that the npm v11 git-dep
  bug creates: previously, `opencode-rpc update --ref <tag>` was
  the recommended path, but it required `opencode-rpc` to already
  be on PATH, which is impossible on a fresh machine.

  Supports Linux, macOS, and Windows (via Git Bash / MSYS2 /
  Cygwin / WSL). Pure cmd.exe / PowerShell users should use the
  manual tarball install path documented in `docs/INSTALL.md`.

  Usage:

  ```bash
  curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh | bash
  ```

  Pin to a specific version with `ORP_VERSION=vX.Y.Z`.

### Changed

- **README.md and docs/INSTALL.md updated to recommend the curl
  installer and tarball install as the primary install paths.**
  `npm install -g <repo>#<ref>` is documented as broken on npm v11
  with a clear explanation of why the package cannot work around
  it. The curl installer is presented as supported on Windows via
  Git Bash / MSYS2 / Cygwin / WSL.

## [3.1.4-phase2] - 2026-07-08

### Fixed

- **`secrets` context in step-level `if:` (workflow YAML broken).**
  GitHub Actions step-level `if:` does not support the `secrets`
  context directly. Using `if: ${{ secrets.NPM_TOKEN != '' }}` or
  `if: secrets.NPM_TOKEN != ''` both fail with "Unrecognized
  named-value: secrets". Fixed by passing the secret to an `env:`
  variable (`NPM_TOKEN_CHECK: ${{ secrets.NPM_TOKEN }}`) and
  checking `if: env.NPM_TOKEN_CHECK != ''`.

- **`!` operator in job-level `if:` caused workflow parser failure.**
  The `!` (negation) operator is reserved YAML notation and must
  be wrapped in `${{ }}` at the job level:
  `if: ${{ !contains(...) }}`.

- **Tag filter pattern `[0-9]+.*` was regex, not glob.** GitHub
  Actions uses Fnmatch/glob patterns for tag filters, not regex.
  Changed to `[0-9]*` (standard glob for digit-starting tags).

- **Missing `registry-url` in `setup-node` step.** Required for
  `npm publish` to authenticate via `NODE_AUTH_TOKEN`.

- **Missing `id-token: write` permission.** Required for
  `npm publish --provenance` OIDC token generation.

- **Test harness isolation via `test-env.mjs`.** Harnesses no longer
  use the user's real `~/.config/opencode` directory; each run gets
  a fresh `mkdtempSync` temp directory.

- **Daemon logs push intent unconditionally.** `pushCurrentPresence`
  and `clearPresence` now log their decision even when Discord is
  not connected, so CI environments without Discord can verify the
  daemon's push logic.

- **Assertion string updates for Typing template and asset key.**
  The Typing template renders as `<model> · Typing` (Typing followed
  by closing quote), and the default asset key was changed to
  `opencode-logo-too-opencode-rpc`.

### CI/CD

- GitHub Actions `test.yml` runs full test matrix on Node 20/22/24
  (Ubuntu) on push/PR to `main` or `redesign/v3-daemon`.
- `release.yml` builds tarball + creates GitHub Release on tag
  push, with optional npm publish (requires `NPM_TOKEN` secret).

## [3.0.0-phase2] - Unreleased

Phase 2 of the v3 redesign. Adds the daemon that holds a single
Discord IPC connection for the whole machine. All OpenCode plugin
instances connect to it via local Unix socket, send their session
state, and the daemon pushes to Discord in place via SET_ACTIVITY.
Handoff between OpenCode terminals no longer disconnects from
Discord (the connection stays open in the daemon).

### Fixed (post-Phase-2 user feedback)

User reported two issues after daily use:

1. **Display stuck on "Typing" for fast AI responses.** When the AI
   answers in under 4s (sub-throttle window), the WORKING push lands
   but the TYPING and WAITING pushes get throttled. Display stayed on
   the last landed state (often Typing). Fix: when a push is
   throttled, schedule a delayed push for the LATEST state. The
   timer is re-armed on each new state so we always push the most
   recent payload, not a stale intermediate. After the 4s throttle
   window, the delayed push fires and the final state (e.g. WAITING)
   always lands on Discord.
2. **Reopening OpenCode after all-instances-exit did not show
   presence.** Daemon exited 2s after the last instance's goodbye.
   If the user reopened OpenCode more than 2s later, a new daemon
   had to spawn and reconnect to Discord, hitting a cooldown window
   that required `opencode-rpc restart`. Fix: extend `EXIT_GRACE_MS`
   from 2s to 10s. If a new instance connects during the grace
   window, cancel the exit timer so the daemon stays alive with its
   existing Discord connection. The /exit-all behavior is preserved
   (daemon still clears presence and exits, just after a longer
   window when no new clients appear).
3. **Reopening OpenCode after /exit-all did not show presence at all,
   even with `opencode-rpc restart`.** The 10s grace from fix #2 was
   not enough: a Discord App-ID cooldown window could block the
   reconnect entirely for tens of seconds, and `opencode-rpc
   restart` did not help because it just respawned the daemon (still
   blocked by the cooldown). Fix: the daemon no longer auto-exits.
   When the last client disconnects, it sends `clearActivity` to
   Discord (display clears, /exit-all UX preserved) then STAYS ALIVE
   idle. The next OpenCode launch connects to the existing daemon
   and reuses its already-open Discord connection. No reconnect, no
   cooldown exposure, display appears instantly on next firing.
   Daemon resource cost when idle: ~30MB RAM, ~0% CPU. Termination
   is now explicit: SIGINT/SIGTERM (from `opencode-rpc restart` or
   a manual kill).
4. **Daemon could not detect a silently-dead Discord socket.** When
   Discord Desktop was killed or restarted while the daemon held the
   IPC fd, the OS did not surface close/error on our end. The daemon
   kept calling setActivity but no frame ever reached Discord.
   Display stayed blank with no obvious error and no automatic
   recovery. Fix: the daemon now pings Discord every 15s (opcode 3)
   and tracks pong replies (opcode 4). If no pong arrives within
   30s, the connection is treated as dead and the standard
   reconnect path is triggered. Also: write errors on the IPC socket
   now propagate to the disconnected handler immediately (previously
   a silently-dead socket buffered writes without flagging an error).
5. **Display sometimes did not refresh after all-exit + reopen even
   when the daemon was pushing successfully.** Theory: Discord
   internally throttles / drops updates for App IDs that go through
   a clearActivity + idle pattern, and the next setActivity is
   ignored. Fix: when a new instance connects (hello), the daemon
   forces a refresh by sending clearActivity to wipe Discord's
   internal display state. The fingerprint is reset so the new
   instance's first setActivity actually fires.
6. **First fire after reopen-during-cooldown window still did not show
   display.** The hello-time refresh from fix #5 introduced a new bug:
   after closing the last instance, the goodbye handler already sends
   clearActivity. The next hello from a reopened instance then sends
   another clearActivity immediately followed by SET_ACTIVITY. Discord
   silently drops SET_ACTIVITY sent within ~1-2s of clearActivity on
   the same IPC connection. The display stayed blank until a second
   instance fired (whose clearActivity + SET_ACTIVITY pair landed
   after the cooldown window). Fix attempt (aedfa2d): track
   `lastClearSentAt` and skip the hello refresh if we cleared within
   the last 60s. This worked for the "old daemon still alive" case but
   not for the "daemon died and got respawned" case (the new daemon
   has `lastClearSentAt = 0`, so the refresh still fires). Fix
   (92ef569): remove the hello-time refresh clearActivity entirely.
   Trust SET_ACTIVITY alone. Discord reliably accepts SET_ACTIVITY
   when there is no preceding clearActivity on the same connection.
   Recovery for stuck displays after a very long idle (genuine stale
   Discord state, App-ID rate-limit survival longer than the daemon's
   lifetime): `opencode-rpc restart`. This path is rarer than the
   false-positive refresh-drop bug, so we trade it for simpler,
   reliable behavior.
7. **Daemon died silently between cycles even after removing refresh
   clearActivity.** After fix #6 the bug still reproduced: close all
   opencode (daemon cleared, stays alive), open one new opencode,
   fire chat.message. The new instance's `hello` was logged
   (`instance registered: pid=...`) but no `push pid=...` log followed,
   no `exit`/`SIGTERM`/`fatal` log either, and the daemon socket
   disappeared within seconds. First fix attempt (05e99de): add
   `.catch()` to fire-and-forget `pushCurrentPresence` calls and add
   `uncaughtException`/`unhandledRejection` handlers. That made the
   next reproduction emit a stack trace and pinpointed the exact cause:
   `EPIPE` on `process.stderr.write` inside `logToFile`. The daemon was
   spawned with `stdio: ["ignore", "ignore", "pipe"]`; the stderr pipe
   was connected to the parent plugin. When the parent opencode exited,
   the pipe closed. Every subsequent daemon stderr write (including
   the `instance registered: ...` log) threw EPIPE, which became an
   uncaughtException, which terminated the daemon with exit code 1.
   The fix attempts after that hid the crash log but did not stop the
   crash. Definitive fix (current): catch EPIPE explicitly in
   `logToFile` (do not re-throw) and change daemon-spawner.js to use
   `stdio: ["ignore", "ignore", "ignore"]` so no stderr pipe is
   created in the first place. Daemon logs already go to the
   activity log via `appendFileSync`, so stderr is redundant.
8. **`opencode-rpc update --ref <bad-ref>` deletes the existing CLI.**
   Reordering fix: `runNpmInstall` previously called
   `cleanExistingInstall()` at the start, before attempting the
   git fetch. If the fetch failed (typo in ref, network blip, the
   ref did not exist), the old install was already gone and the
   user was left with no working CLI command. Move the cleanup to
   AFTER `npm pack` succeeds: build the tarball first, only then
   remove the old install. If anything before the tarball build
   fails, the old install stays untouched. Also reject `--ref`
   values containing whitespace or control characters at argument
   parse time, before any work begins. Patch bump 3.1.0 -> 3.1.1.
9. **GitHub Actions CI runs the full test matrix on every push and
   PR.** Previously the test workflow ran only smoke checks
   (`help`, `version`, `info`, `npm pack --dry-run`) and never
   executed the actual regression harnesses. Now test.yml runs
   the full Phase 1 + Phase 2 + Phase 2 v2 harnesses on Node 20,
   22, 24 (Ubuntu). Triggers: push or PR to `main` or
   `redesign/v3-daemon`, plus manual `workflow_dispatch`.
   Concurrency-cancelled on new pushes to the same ref so fast
   pushes do not queue redundant runs. The `package.json`
   `test` script now runs all three harnesses sequentially, so
   `npm test` matches what CI does.
10. **GitHub Actions release workflow updated.** release.yml now
    also accepts non-`v`-prefixed tags (e.g. `3.1.2-phase2`) so
    pre-release tags on the redesign branch can publish. Added a
    `Run test suite` step to the release job so a tag cannot be
    published from a broken commit. Added an optional `Publish to
    npm registry` step that runs only when the `NPM_TOKEN`
    secret is configured; otherwise it prints an explicit
    "skipped" message so users running forks see what would
    happen. The release body now documents the full
    `opencode-rpc update --ref/--dev/--repo` install flow
    instead of just the npm install command.

### Added

- `opencode-rpc update --ref REF`: install a specific git ref
  (branch, tag, or commit SHA). Use this for pre-release branches
  like `redesign/v3-daemon` instead of `npm install -g <url>#<branch>`,
  which hits a npm v11 bug that creates a partial
  `lib/node_modules/opencode-rich-presence/` directory (only `src/`,
  no `package.json`, no `bin/`) and never creates the
  `opencode-rpc` symlink. The channel label written to the
  `.install-channel` marker is inferred: refs matching a semver
  pattern are `stable`, anything else is `dev`. `--ref` is mutually
  exclusive with `--stable` and `--dev`; passing any combination
  errors out (POSIX Guideline 11).
- `opencode-rpc update --dev [BRANCH]`: install latest commit on
  BRANCH. BRANCH is optional; if omitted, defaults to `main`.
  Important: `main` is currently v2.1.1 (pre-redesign). Users on
  v3 must pass the branch explicitly, e.g.
  `--dev redesign/v3-daemon`, or they will be downgraded to v2.x.
- `opencode-rpc update --repo OWNER/REPO`: install from a fork
  instead of the upstream `Khip01/opencode-rich-presence`. Use
  this to test changes in your own fork before opening a PR.
  Combine with `--dev`, `--stable`, or `--ref`. Validated against
  `^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`.
- `runNpmInstall` no longer uses `git fetch --depth=1 origin <ref>`.
  That pattern failed for commit SHAs because git treats SHAs as
  refs in fetch but only finds them when they're in the local
  shallow history, which `--depth=1` does not provide. Replaced
  with a full `git clone` followed by direct `git checkout <ref>`,
  which handles branch names, tag names, AND commit SHAs (full
  or short) uniformly.
- `tests/` directory with three harnesses for regression:
  - `tests/phase1-harness.mjs`: 46 scenarios covering event
    capture, state transitions, template renders, multi-instance
    state files.
  - `tests/phase2-harness.mjs`: 21 scenarios covering daemon
    spawn-on-firing, state forwarding, multi-instance share, exit
    lifecycle.
  - `tests/phase2-v2-harness.mjs`: 10 scenarios for the new
    behaviors (final-state push, fingerprint skip, extended grace,
    exit cancellation).
- `src/worker/daemon.mjs`: `fingerprintRendered()` helper and
  `lastPushedFingerprint` tracking. Pushes whose payload matches
  what is already on Discord are skipped (no spam).
- `src/worker/daemon.mjs`: `finalStateTimer` and
  `scheduleFinalStatePush()` for the delayed push on rapid state
  changes.

### Added

- `src/worker/daemon.mjs`. Long-lived Node.js subprocess that
  holds the Discord IPC connection. Listens on
  `~/.config/opencode/.opencode-rich-presence.sock` for plugin
  clients. Picks the global most-recently-active session across
  all connected instances and pushes its rendered payload.
- `src/worker/discord-ipc.mjs`. Minimal inline Discord IPC
  client (replaces `@xhayper/discord-rpc`). Direct Unix socket,
  30-second configurable timeout, fire-and-forget SET_ACTIVITY,
  no internal retry chain.
- `src/plugin/daemon-client.js`. Plugin-side socket client. Sends
  hello / state / goodbye to the daemon. Reconnects automatically
  if the daemon restarts.
- `src/plugin/daemon-spawner.js`. Spawns the daemon on first
  firing (chat.message). Polls for the daemon socket file to
  appear, then returns success so the plugin can connect.
- **Local Unix socket IPC**: Newline-delimited JSON over
  `~/.config/opencode/.opencode-rich-presence.sock`.
- **Daemon PID file** at
  `~/.config/opencode/.opencode-rich-presence.pid` so the plugin
  and CLI can check if the daemon is running.
- **First-firing trigger**: the daemon spawns when the FIRST
  OpenCode instance fires a chat.message (not on plugin load).
  This avoids starting Discord connections for sessions that
  never need them. The user picked this trigger specifically.
- **Daemon lifecycle**: spawns on first fire, exits after
  `EXIT_GRACE_MS` (2s) when the last instance sends goodbye.
  Survives Discord IPC drop (reconnects with 5s to 30s backoff).
- **Push throttling**: `DISCORD_PUSH_INTERVAL_MS` (4s) between
  SET_ACTIVITY calls. Resets when the picked instance changes
  (legitimate switch) so the user does not see a 4s lag when
  they switch terminals.
- `opencode-rpc restart` now kills the running daemon (SIGTERM
  + 2s grace + SIGKILL) and rotates the activity log.
- `opencode-rpc uninstall` now signals the daemon to stop and
  removes the socket + PID file.
- `opencode-rpc info` shows daemon socket presence, PID, alive
  status.

### Changed

- Plugin (`src/plugin/local-presence.js`) renders the presence
  payload locally then sends the RENDERED payload to the daemon.
  Daemon is dumb: it picks one and pushes. JSON serialization
  over the local socket loses class methods/getters on the
  SessionState, so we render in the plugin and ship the result.
- Plugin (`src/plugin/index.js`) calls `ensureDaemonAndConnect()`
  on chat.message to spawn the daemon on first firing. Subsequent
  fires reuse the existing connection.
- Plugin dispose sends a goodbye message to the daemon so the
  daemon can decrement its instance count promptly.

### Verified

- Phase 1 harness: 47/47 scenarios pass.
- Phase 2 harness: 19/19 scenarios pass (daemon spawn, state
  forwarding, multi-instance share, lifecycle).
- Phase 2 E2E: plugin sends state, daemon picks session, daemon
  pushes to Discord (verified via daemon push log entries).
- 26 files syntax-check pass, 32 files smoke-test pass.

## [3.0.0-phase1] - 2026-07-04

Phase 1 of the v3 redesign. **No Discord push in this release.** The
plugin only collects local state, renders presence payloads, and writes
a comprehensive chronological activity log so the user can verify the
plugin's behavior end-to-end before Phase 2 wires the actual Discord
push via a daemon subprocess.

This is a deliberate step back from the v2.x per-session worker
architecture. The user reported that multi-terminal handoff
("display disappears then reappears") could not be fixed without
removing the cause (per-session worker = per-handoff reconnect).
Phase 1 establishes the local-first diagnostic surface; Phase 2 adds
the daemon that eliminates the reconnect on handoff.

### Removed

- Discord push. No subprocess worker, no Discord IPC, no
  `@xhayper/discord-rpc` dependency. The plugin still renders the
  presence payload but logs it instead of pushing it.
- `src/worker/discord-worker.mjs`. Replaced by Phase 2's daemon.
- `src/plugin/discord-service.js`. Replaced by
  `src/plugin/local-presence.js` (render + log only).
- `src/plugin/coordinator.js`. No leader election in Phase 1;
  each OpenCode instance is independent.
- `src/plugin/worker-spawner.js`. No worker subprocess to spawn.
- `@xhayper/discord-rpc` dependency (no longer needed).
- `prepareConnect`, `shutdownWorker`, `destroy`, `startConnect`, `getStatus`
- `LOCK_FILE` and `HANDOFF_REQUEST` runtime files (the leader
  election infrastructure that backed them is gone).

### Added

- **Activity log** at `~/.config/opencode/presence-activity.log`.
  Append-only chronological log of every plugin action. Each entry:
  `[ISO timestamp] [pid N] [tag] message`. PID tagging lets the user
  `grep "\[pid 12345\]"` to follow one OpenCode instance when
  multiple are open.
- `src/plugin/local-presence.js`. Renders the presence payload
  (template + variables) and logs the result as a `would-push`
  entry. Phase 2 will replace the log call with a daemon send
  call; the render logic stays unchanged.
- **Per-instance state files** at
  `~/.config/opencode/presence-state-pid<pid>.txt`. Each OpenCode
  instance writes its own file with its own snapshot, so
  multi-instance runs do not race on a single shared file.
- `opencode-rpc info` now tails the last 30 activity-log entries
  inline and lists per-instance state files. This makes the
  activity log the de facto diagnostic surface.
- `opencode-rpc restart` now rotates the activity log (renames to
  `.prev`) so the user can start fresh. Phase 2 will redefine it
  to manage the daemon subprocess.
- `opencode-rpc uninstall` now removes the activity log, all
  per-instance state files, and the legacy lock file.

### Changed

- All event handlers in `src/plugin/index.js` (`chat.message`,
  `session.created/updated/deleted/status/idle`,
  `message.updated/part.updated`, `permission.asked/replied`) now
  log every event with key fields and only log state transitions
  on actual state changes (no spam on every event).
- `src/shared/logger.js` adds an `activity(tag, message)` helper
  for structured log entries. Existing `log()` continues to write
  to the debug log for backward compatibility.
- `src/cli/install.js` no longer adds `@xhayper/discord-rpc` to
  `~/.config/opencode/package.json`. There are no runtime
  dependencies in Phase 1.
- `src/cli/uninstall.js` no longer prunes `@xhayper` from
  `~/.config/opencode/node_modules/`. Phase 1 has no runtime deps
  to clean up.
- `src/cli/restart.js` no longer kills a worker subprocess (there
  is no worker). It now rotates the activity log.

### Documentation

- `AGENTS.md` rewritten for Phase 1. Documents the activity log
  format, the per-instance state file naming, the rationale for
  removing the per-session worker, and the lessons learned from
  the v2.0.x -> v3 redesign effort.
- `docs/ARCHITECTURE.md` rewritten (no-subprocess design + Phase 2
  daemon preview).
- `docs/TROUBLESHOOTING.md` adds Phase 1 activity-log guidance.
- `docs/INSTALL.md` adds v3 install command + Phase 1 differences.
- `docs/CLI-REFERENCE.md` updated for restart/info/install/uninstall.
- `README.md` updated to v3 Phase 1 status.

## [2.1.1] - 2026-07-04

Phase 1 of the v3 redesign. **No Discord push in this release.** The
plugin only collects local state, renders presence payloads, and writes
a comprehensive chronological activity log so the user can verify the
plugin's behavior end-to-end before Phase 2 wires the actual Discord
push via a daemon subprocess.

This is a deliberate step back from the v2.x per-session worker
architecture. The user reported that multi-terminal handoff
("display disappears then reappears") could not be fixed without
removing the cause (per-session worker = per-handoff reconnect).
Phase 1 establishes the local-first diagnostic surface; Phase 2 adds
the daemon that eliminates the reconnect on handoff.

### Removed

- Discord push. No subprocess worker, no Discord IPC, no
  `@xhayper/discord-rpc` dependency. The plugin still renders the
  presence payload but logs it instead of pushing it.
- `src/worker/discord-worker.mjs`. Replaced by Phase 2's daemon.
- `src/plugin/discord-service.js`. Replaced by
  `src/plugin/local-presence.js` (render + log only).
- `src/plugin/coordinator.js`. No leader election in Phase 1;
  each OpenCode instance is independent.
- `src/plugin/worker-spawner.js`. No worker subprocess to spawn.
- v2.x `prepareConnect()`, `shutdownWorker()`, `destroy()`,
  `startConnect()`, `getStatus()` exported from
  `discord-service.js`. None of these are needed in Phase 1.
- `LOCK_FILE` and `HANDOFF_REQUEST` runtime files (the leader
  election infrastructure that backed them is gone).

### Added

- **Activity log** at `~/.config/opencode/presence-activity.log`.
  Append-only chronological log of every plugin action. Each entry:
  `[ISO timestamp] [pid N] [tag] message`. Tags include `load`,
  `config`, `models`, `restore`, `event`, `state`, `session`,
  `stats`, `queue`, `display`, `template`, `check`, `push`,
  `presence`. PID tagging lets the user `grep "\[pid 12345\]"` to
  follow one OpenCode instance when multiple are open.
- `src/plugin/local-presence.js`. Renders the presence payload
  (template + variables) and logs the result as a `would-push`
  entry. Phase 2 will replace the log call with a daemon send
  call; the render logic stays unchanged.
- **Per-instance state files** at
  `~/.config/opencode/presence-state-pid<pid>.txt`. Each OpenCode
  instance writes its own file with its own snapshot, so
  multi-instance runs do not race on a single shared file.
- `opencode-rpc info` now tails the last 30 activity-log entries
  inline and lists per-instance state files. This makes the
  activity log the de facto diagnostic surface.
- `opencode-rpc restart` now rotates the activity log (renames to
  `.prev`) so the user can start fresh. Phase 2 will redefine it
  to manage the daemon subprocess.
- `opencode-rpc uninstall` now removes the activity log, all
  per-instance state files, and the legacy lock file.

### Changed

- All event handlers in `src/plugin/index.js` (`chat.message`,
  `session.created/updated/deleted/status/idle`,
  `message.updated/part.updated`, `permission.asked/replied`) now
  log every event with key fields and only log state transitions
  on actual state changes (no spam on every event).
- `src/shared/logger.js` adds an `activity(tag, message)` helper
  for structured log entries. Existing `log()` continues to write
  to the debug log for backward compatibility.
- `src/cli/install.js` no longer adds `@xhayper/discord-rpc` to
  `~/.config/opencode/package.json`. There are no runtime
  dependencies in Phase 1.
- `src/cli/uninstall.js` no longer prunes `@xhayper` from
  `~/.config/opencode/node_modules/`. Phase 1 has no runtime deps
  to clean up.
- `src/cli/restart.js` no longer kills a worker subprocess (there
  is no worker). It now rotates the activity log.

### Documentation

- `AGENTS.md` rewritten for Phase 1. Documents the activity log
  format, the per-instance state file naming, the rationale for
  removing the per-session worker, and the lessons learned from
  the v2.0.x -> v3 redesign effort.
- `docs/ARCHITECTURE.md` rewritten for Phase 1. Documents the
  no-subprocess design, the multi-instance behavior, the activity
  log format, and a Phase 2 preview of the daemon architecture.
- `docs/TROUBLESHOOTING.md` adds a Phase 1 section on how to read
  the activity log, plus Phase-1-specific root causes (events
  seen but no state transition, activity log empty even though
  OpenCode is running, etc.).
- `README.md` updated to reflect the Phase 1 status (no Discord
  push yet) and the install command for the redesign branch.

## [2.1.1] - 2026-07-04

Patch release. v2.1.0 was tagged with a broken `src/cli/update.js` (see "Fixed" below), so this release also ships the originally-intended fix plus the four features that landed on `main` between the v2.1.0 tag and this commit: the `--stable` flag, the `.install-channel` marker written by `update`, the channel suffix in `version` output, and the marker bootstrap in `bin/opencode-rpc.js`.

### Added

- `opencode-rpc update --stable` flag. Skips version comparison and always installs the latest stable release tag. Use this to switch back to the stable channel when you have been running on `update --dev` mode and want to pin to a tagged release without manually looking up the tag yourself. `--stable` and `--dev` are mutually exclusive: passing both exits with code 2 and a clear error message, following POSIX Guideline 11 and modern CLI conventions (cargo, kubectl, npm).
- `opencode-rpc update` (all paths: default, `--stable`, `--dev`) writes a `.install-channel` marker file inside the installed package recording the install channel (`stable` for tag installs, `dev` for SHA installs), the ref used, and the install timestamp.
- `opencode-rpc version` reads the marker and appends the channel info to its output: e.g. `opencode-rich-presence v2.1.1 (stable)` or `opencode-rich-presence v2.1.1 (dev: 0f39f8a)`. Pre-v2.0.9 installs without a marker still show just the version. The marker lives inside the package directory (resolved via `npm root -g` rather than `import.meta.url` because the package is replaced during install and `import.meta.url` keeps the pre-install path).
- `bin/opencode-rpc.js` bootstraps a `.install-channel` marker on every CLI invocation if one doesn't already exist (defaults to `channel: "stable"`). This ensures `opencode-rpc version` shows channel info even for users who installed via `npm install -g <tarball>` directly without going through `opencode-rpc update`, and for pre-v2.0.9 installs that were upgraded in place. `.gitignore` excludes `.install-channel` as a safety net in case the marker is ever written into the repo working directory.

### Fixed

- v2.1.0's `src/cli/update.js` was tagged with the broken implementation that called `npm install -g <repo>#<ref>` directly. The clone+pack+install-from-tarball fix was committed AFTER the v2.1.0 tag was cut, so users who installed v2.1.0 and then ran `opencode-rpc update --dev` (or any other update path) hit `ENOTDIR: not a directory, rename ...` on npm v11. v2.1.1's `update.js` contains the intended fix for all paths: clone the repo, check out the requested ref, run `npm pack`, and `npm install -g` the resulting local tarball. Tarballs are not affected by the npm-v11 git-dep symlink bug. Also cleans up any leftover broken symlink at `lib/node_modules/opencode-rich-presence` before the install, so users with a broken state from v2.0.x or v2.1.0 recover automatically.

### Changed

- `src/cli/update.js cleanExistingInstall()` now resolves the install path via `npm root -g` (authoritative, works for nvm/asdf/volta/custom prefixes) instead of guessing from `NVM_BIN` / `process.execPath` / `npm_config_prefix`. Also uses `rmSync(..., { recursive: true, force: true })` which handles real directories, broken symlinks, and stale files uniformly (previously only unlinked the target, which silently failed for real directories).
- `src/cli/help.js` Update section now includes the `opencode-rpc update --stable` example alongside the existing `--dev` example; install example uses v2.1.1.

### Documentation

- `docs/INSTALL.md` adds a zsh quoting callout. zsh interprets `#` as a glob qualifier, so `npm install -g Khip01/opencode-rich-presence#v2.1.1` errors with "no matches found". The URL must be single-quoted: `npm install -g 'Khip01/opencode-rich-presence#v2.1.1'`. bash and fish users are unaffected.
- `docs/TROUBLESHOOTING.md` adds a new section "`opencode-rpc`: command not found after install" documenting how to recover from a broken-symlink state left by v2.1.0 (or by manual `npm install -g <repo>` without a ref).

## [Unreleased]

### Added

- Per-leader health check (self-heal watchdog): if the worker's last reported event is older than `STALE_WORKER_THRESHOLD_MS` (15s) and the worker is not connected, the plugin kills and respawns it. Catches the "stuck worker" failure mode from any cause (reboot, Discord restart, IPC in an unexpected state) without forcing a fresh worker on every handoff.

### Fixed

- **CRITICAL: Discord presence stuck after last OpenCode `/exit` was a silent sendCmd bug, not just an orphan-worker bug**. `discord-service.js shutdownWorker()` / `destroy()` / `forceRestartWorker()` were calling `sendCmd({ cmd: "shutdown" })` AFTER nulling `state.workerProcess`. `sendCmd` checked `state.workerProcess?.stdin?.writable` and returned false silently because the ref had already been nulled. The shutdown command was therefore never written to the worker's stdin; the worker never ran `clearActivity`; the parent's SIGKILL at 2.5s killed the worker abruptly with the activity still set in Discord. The "stuck display" the user reported after closing all OpenCode instances was Discord keeping the last SET_ACTIVITY it received (because no CLEAR_ACTIVITY ever reached it). Fix: `sendCmd(cmd, wp)` now accepts the worker process as an explicit parameter; all three shutdown paths now pass the local `wp` variable (captured before nulling state), and they null `state.workerProcess` AFTER sending the command instead of before. `sendCmd` also now logs when it fails to write, so silent drops are no longer invisible in the debug log.
- Discord presence "stuck" after the LAST OpenCode instance exits with `/exit`: in some cases the worker's `clearActivity` and `client.destroy` both hang past their timeouts. v2.0.8-rc5 deliberately dropped the parent's SIGKILL-after-grace fallback (theoretical PID-reuse concern), so the worker became an orphan that never exited. While alive, the orphan kept the IPC socket bound and Discord kept displaying the last activity. v2.1.2 fixes this with three layered defenses:
  - **Parent SIGKILL fallback**: `discord-service.js destroy()` and `shutdownWorker()` now `wp.kill("SIGKILL")` after a 2.5s grace if the worker is still alive. v2.0.8-rc5's "leave it orphaned" stance is reverted. Safe in practice: the polling loop checks `wp.exitCode` every 50ms and returns early if the worker exits, so the SIGKILL only fires when we know the worker is still alive (PID has not been recycled).
  - **Worker self-exit kill switch**: `discord-worker.mjs` shutdown handler installs a 2s `setTimeout(... process.exit(0))` that force-exits if the cleanup steps hang. Self-targeted exit has no PID-reuse concern.
  - **`gracefulExit` SIGINT/SIGTERM kill switch bumped 150ms → 1500ms**: gives the in-flight `clearActivity` (1s timeout) enough headroom to land before force-exit.
  These three combine so the worker reliably exits within ~2-3s of shutdown even when Discord is unresponsive, releasing the IPC socket and clearing the activity.
- Worker shutdown handler's `clearActivity` retried once with a 500ms timeout before giving up. Combined with the parent's SIGKILL fallback, the worker now reliably exits within ~2-3s of receiving the shutdown command even if the Discord side is unresponsive.

### Documentation

- Pending: `docs/TROUBLESHOOTING.md` will get a new section "Leader handoff does not update Discord display" once this fix is verified end-to-end.

### Changed

- Replaced `@xhayper/discord-rpc` with a minimal inline Discord IPC client (`src/worker/discord-ipc.mjs`). The library had a hardcoded 10-second IPC handshake timeout in `Client.connect()` (`setTimeout(..., 10e3)`) that fired before the handshake READY frame was processed, even when Discord's IPC socket responded in milliseconds. We saw this in user testing: Discord IPC responds in <10ms but `@xhayper` rejects at exactly 10006ms with "Connection timed out", causing the worker to enter a slow retry loop with no progress. All major OpenCode Discord plugins (Puri12, phoenixak, butterbrodskiy) use the same library and have the same issue. The replacement client supports configurable timeout (default 30s), uses a direct Unix socket connection, and is fire-and-forget for SET_ACTIVITY (we do not parse RPC responses, just push presence).
- `package.json` dependencies now empty. All Discord RPC communication is via the new inline client. `opencode-rpc install` and `opencode-rpc uninstall` updated to prune legacy `@xhayper/discord-rpc` from `~/.config/opencode/package.json` if present.

## [2.1.0] - 2026-07-04

### Changed

- **Install workflow changed**: end users now install via `npm install -g Khip01/opencode-rich-presence#v2.1.0` instead of downloading a tarball from a GitHub Release URL. The repo at a specific tag is the install source, so there is no separate artifact to keep in sync with the source. The GitHub Releases workflow is preserved but its job-level `if` condition skips any tag containing `-rc` / `-beta` / `-alpha`; only stable tags create a GitHub Release (which now points users to the git install command and provides the tarball as a fallback for offline installs).
- There is no longer a separate "pre-release" channel (`-rc`, `-beta`, `-alpha` tags). Use `opencode-rpc update --dev` to test a fix before tagging stable.

### Updated

- `opencode-rpc update` now runs `npm install -g Khip01/opencode-rich-presence#<latest-stable-tag>` instead of downloading a tarball from the GitHub Release API. The internal download / extract / install pipeline is gone.
- Added `opencode-rpc update --dev` for developers: fetches the latest commit SHA on `main` and runs `npm install -g Khip01/opencode-rich-presence#<sha>`. No more waiting for a release tag to test a fix.
- Removed the `--prerelease` / `--pre` flag from `opencode-rpc update` (no more pre-release channel exists).

### Documentation

- All install instructions across README.md, docs/INSTALL.md, docs/CLI-REFERENCE.md, docs/TROUBLESHOOTING.md, and CHANGELOG.md updated to use the git-based install command.
- docs/CLI-REFERENCE.md `opencode-rpc update` section rewritten with three examples (up-to-date, stable update, dev update).

## [2.0.9] - 2026-07-04

### Fixed

- `opencode-rpc update` (without `--prerelease`) reported "Already up-to-date" when the user was on a prerelease build (e.g. `v2.0.8-rc5`) and the latest GitHub release was the matching stable (`v2.0.8`). Root cause: the previous version-comparison logic skipped any update where the numeric versions matched, without considering prerelease-to-stable transitions as a normal upgrade path. v2.0.9 replaces the binary "sameBase -> skip" with explicit decision rules:
  - `cmp > 0` (strict numeric upgrade) -> update.
  - `cmp < 0` (current is newer) -> skip.
  - `cmp === 0`, current is prerelease, latest is stable -> update (prerelease -> stable is a normal upgrade; does not require `--prerelease`).
  - `cmp === 0`, current is stable, latest is prerelease -> only update with `--prerelease` (so a user on stable v2.0.8 is not auto-bumped to v2.0.8-rc9).
  - `cmp === 0`, both are prereleases, `--prerelease` set -> update only if the tag suffix differs (e.g. rc4 -> rc5).
  - Otherwise -> up-to-date.

## [2.0.8] - 2026-07-03

Stable release. Cumulative fixes since v2.0.7 across five pre-release candidates (rc1 through rc5), all of which the user confirmed working in multi-instance testing:

### Fixed

- `discord-service.js:shutdownWorker()` no longer signal-kills an already-exited worker (PID-reuse race that was killing the new leader's worker with `code=null sig=SIGKILL` / `SIGTERM` right after a handoff).
- Multi-instance leader oscillation is dampened with `LEADER_COOLDOWN_MS` and by restricting handoff requests to user-initiated events only (`chat.message`, `permission.asked`, `permission.replied`). Agent-side events still `markActive` but do not request leadership.
- Multi-instance handoff latency reduced from ~5-8 seconds to ~250ms-1s by removing the 2-second fixed IPC delay, dropping `LEADER_COOLDOWN_MS` to 3s, reducing `HEARTBEAT_INTERVAL` to 2s, adding `ACTIVE_HANDSHAKE_INTERVAL` (250ms fast-poll) for standbys that recently marked themselves active, and reducing Discord worker retry backoff (initial 500ms, cap 5000ms).
- `discord-service.js:destroy()` now uses the same poll-for-exit pattern as `shutdownWorker()`, fixing `Worker exited: code=null sig=SIGKILL` during plugin dispose.
- New leader now waits 2 seconds before connecting (REMOVED in rc5; the SIGTERM-after-exit fix made it unnecessary), and forces `checkAllSessionsActivity()` after gaining leadership to refresh stale in-memory session states.
- Discord presence was "stuck" after OpenCode exited. Worker shutdown now calls `clearActivity()` before destroying the Discord client, and `SIGINT`/`SIGTERM` signal handlers do the same.
- New leader pre-spawns its worker via `prepareConnect()` on user-initiated events when standby, eliminating the "display torn down and rebuilt" feeling during terminal switching.
- `opencode-rpc update --prerelease` was reporting "Already up-to-date" when upgrading stable v2.0.8 to a prerelease on the same base version, because `parseSemver` stripped the prerelease suffix. Now compares both numeric and tag.

### Added

- Worker log messages are now forwarded into the parent's debug log (`[worker] ...` lines).
- `opencode-rpc update --prerelease` (alias `--pre`) opts in to GitHub releases marked as prerelease. Tags containing `-rc`, `-beta`, or `-alpha` are marked prerelease in `.github/workflows/release.yml` so stable `opencode-rpc update` does not pick them up. Use this flag to test pre-release builds before they are promoted to stable.

## [2.0.8-rc5] - 2026-07-03

### Fixed

- `opencode-rpc update --prerelease` was reporting "Already up-to-date" when the user's installed package was `v2.0.8` (stable) and the latest GitHub release was `v2.0.8-rc4` (prerelease) because `parseSemver` strips the `-rc4` suffix and the numeric comparison returned `0` (equal). v2.0.8-rc5 compares both the numeric version AND the tag, so a stable-to-prerelease upgrade on the same base version is now detected and offered.
- Discord worker was hanging for >2s during shutdown. The `shutdown` command handler called `await clearActivity()` followed by `await client.destroy()`, both of which could hang indefinitely if Discord's IPC socket was in a bad state. Without timeouts, the parent's `destroy()` / `shutdownWorker()` polled for 2s and then sent `SIGKILL`. v2.0.8-rc5 bounds both calls with a 1s timeout each, so the worker always exits within ~2.2s of receiving the shutdown command.
- Removed the `SIGKILL`-after-grace fallback from `discord-service.js:destroy()` and `shutdownWorker()`. Even with the polling pattern added in v2.0.8-rc3, there is a window where the worker process has exited at the OS level but Node.js has not yet dispatched the `exit` event to the parent. `wp.exitCode` is still `null` during this window, the parent would still send `SIGKILL`, and Linux could have already recycled the PID to the next leader's worker. The user observed exactly this symptom: the new leader's worker dying with `code=null sig=SIGKILL` (or `SIGTERM`) right after a handoff. v2.0.8-rc5 leaves the worker to exit naturally on its own; if it does hang, it becomes an orphan that gets cleaned up when its parent eventually exits.

## [2.0.8-rc4] - 2026-07-03

### Fixed

- Multi-instance handoff no longer restarts the Discord presence. Previously, every time the standby instance took over leadership, it would kill the old worker's Discord IPC connection (Discord sees this as the user going offline), spawn a new worker, and reconnect from scratch. Discord would briefly show no presence, then re-show it after the new login completed (1-3 seconds). From the user's perspective this looked like the display was being torn down and rebuilt on every terminal switch.
- v2.0.8-rc4 adds `prepareConnect()` in `discord-service.js`. When a standby instance receives a user-initiated event (`chat.message`, `permission.asked`, `permission.replied`), it pre-spawns its worker BEFORE becoming leader. The worker immediately tries to log in to Discord, fails (the IPC socket is still held by the current leader), and retries with the fast backoff (initial 500ms, cap 5s) configured in `discord-worker.mjs`. When the standby eventually becomes leader, its worker is already running and the next retry tick lands on a free IPC socket, so the only remaining delay is the Discord IPC handshake itself.

## [2.0.8-rc3] - 2026-07-03

### Fixed

- Discord presence was "stuck" after OpenCode exited. The worker's shutdown handler called `client.destroy()` without first sending a `clearActivity` IPC frame, so Discord never received a clear-presence command and kept showing the last activity. The user had to quit and reopen Discord to clear it. v2.0.8-rc3 makes the worker's `shutdown` command handler and the `SIGINT`/`SIGTERM` signal handlers call `clearActivity()` first, then `client.destroy()`. A `shuttingDown` flag suppresses the resulting `disconnected` event's reconnect attempt so the worker exits cleanly instead of looping on a reconnect timer.
- `discord-service.js:destroy()` had the same SIGTERM-after-exit race as `shutdownWorker()` did pre-rc1: it sent `SIGTERM` 200ms after the shutdown command regardless of whether the worker had exited. Replaced with the same poll-for-exit pattern used by `shutdownWorker` (poll `child.exitCode` / `child.signalCode` for up to 2s, only force-kill if still alive). This was the source of `Worker exited: code=null sig=SIGKILL` logs appearing during plugin dispose.

### Added

- Worker log messages are now forwarded into the parent's debug log. The parent plugin's debug file now shows `[worker] ...` lines for "Worker started", "Activity sent", "Replay activity failed", "Shutdown requested", "Discord READY event", "Discord disconnected", etc. This makes it possible to diagnose connection problems without enabling extra debug flags.

## [2.0.8-rc2] - 2026-07-03

### Fixed

- Handoff latency reduced from ~5-8s to ~250ms-1s. v2.0.8-rc1 had a 2-second fixed delay before the new leader connected to Discord, plus an 8-second `LEADER_COOLDOWN_MS` window where the leader ignored handoff signals, plus a 5-second leader heartbeat that bounded how often the handoff check ran. v2.0.8-rc2 removes the fixed delay (the previous leader's worker exits in milliseconds via the shutdown command, so no extra wait is needed), drops `LEADER_COOLDOWN_MS` to 3 seconds (just enough to debounce rapid chat bursts from the same user), and reduces `HEARTBEAT_INTERVAL` to 2 seconds so the handoff check fires twice as often.
- Standby polling switches to a fast 250ms interval (`ACTIVE_HANDSHAKE_INTERVAL`) for 8 seconds after the standby marks itself active. An actively-requesting standby now acquires the lock within a fraction of a second of the leader releasing, instead of waiting up to 2 seconds on the slow `HANDOFF_CHECK_INTERVAL` poll.
- Discord worker retry backoff is now much faster. Initial retry dropped from 3000ms to 500ms, and the cap dropped from 30000ms to 5000ms. The previous values made the new leader's worker sit idle for 3+ seconds after a Discord IPC handshake failed before retrying, which compounded the visible presence gap during handoff.

## [2.0.8-rc1] - 2026-07-03

### Fixed

- `discord-service.js:shutdownWorker()` no longer SIGTERMs (or SIGKILLs) the old worker after it has already exited. The previous implementation sent `kill("SIGTERM")` 200ms after the shutdown command regardless of whether the worker had exited. Because Linux reuses PIDs, the new leader's worker could spawn with the same PID as the old one and then receive a stray SIGTERM from the old leader's cached ChildProcess reference, killing it with `code=null sig=SIGTERM`. The new implementation polls `child.exitCode` and `child.signalCode` for up to 2s and only force-kills if the worker is genuinely still alive. Removes the "display closes when leader changes" symptom.
- Multi-instance leader oscillation is dampened with a leader cooldown. Previously, every instance saw every SDK event (`message.part.updated`, `session.status`, etc.), so any active instance would write a handoff signal every event, and the leader would yield as soon as its standby's `lastActivity` was fresher. With multiple active windows, leadership ping-ponged back and forth, causing visible Discord presence flicker every 5 seconds. The leader now ignores handoff signals for `LEADER_COOLDOWN_MS` (8 seconds) after becoming leader, so the active window keeps Discord presence for at least that long.
- `chat.message`, `session.created/updated`, `session.status`, `message.updated`, and `message.part.updated` now opt out of the handoff request by default (`noteActivity({ requestHandoff: false })`). Only `chat.message`, `permission.asked`, and `permission.replied` request handoff, because those are the events that indicate the user is actively interacting with this instance. Agent-side events still mark the instance active but do not request leadership, which further reduces oscillation.
- The new leader now waits 2 seconds before connecting to Discord, so the previous leader's worker has time to fully release the Discord IPC socket. Without this delay, the new worker could race against the still-cleaning-up old connection and fail its first login (it retries with backoff, but the user sees a presence gap).
- The new leader now forces `checkAllSessionsActivity()` after gaining leadership, so the in-memory session states are refreshed from the server. Previously, standby instances did not poll for activity (only the leader did), so a freshly-promoted standby could be showing a stale `Typing` state even though the model had already finished.

### Added

- `opencode-rpc update --prerelease` (alias `--pre`) opts in to GitHub releases marked as prerelease. Tags containing `-rc`, `-beta`, or `-alpha` are now marked prerelease in `.github/workflows/release.yml` so stable `opencode-rpc update` does not pick them up. Use this flag to test pre-release builds before they are promoted to stable.

## [2.0.7] - 2026-07-01

### Fixed

- Multi-instance leader election now uses activity-based handoff. Previously, the first OpenCode instance to start held the leader lock until exit or 15s of staleness. Standby instances never pushed to Discord, even when actively chatting. Result: a previously idle leader kept showing stale presence while another instance was actively generating messages.
- When a standby instance receives a `chat.message` (or any other activity-implying event), it writes a handoff signal at `~/.config/opencode/.opencode-rich-presence-handoff`. The current leader's heartbeat loop reads the signal on each tick and releases the lock if it sees a fresher request from a different PID. The standby then acquires the lock on its next 2s poll and starts pushing to Discord.
- A leadership-change callback in `index.js` calls `startConnect()` on gain and `shutdownWorker()` on loss so the new leader's Discord worker actually starts and the old leader's worker actually stops (without permanently disposing the service, so the instance can re-acquire leadership later).
- Added `discord-service.js:shutdownWorker()` for temporary teardown on leadership loss. Distinct from `destroy()` which is permanent and used only on plugin dispose. The new function sets an `intentionalShutdown` flag that the worker `onExit` handler reads to skip its respawn/retry logic.
- Added `src/plugin/coordinator.js:requestHandoff()` for standby instances to signal they want leadership, and `markActive()` to record local activity timestamps. Standby instances also poll every 2s for lock release or staleness so they take over automatically when the leader yields or crashes.
- Lock file format now includes `lastActivity` (timestamp). The leader's heartbeat writes its current `lastActivity` on each tick; the heartbeat uses this to decide whether a handoff request is fresher than its own activity.

### Changed

- The plugin's event handlers (`chat.message`, `message.part.updated`, `permission.asked`, `permission.replied`, `session.status` when busy, etc.) now call a `noteActivity()` helper that updates the local `lastActivity` timestamp and triggers a handoff request if the instance is a standby. Previously these events updated only the per-session state.

## [2.0.6] - 2026-07-01

### Fixed

- `opencode-rpc install` no longer adds `opencode-rich-presence` to the `plugin` array in `~/.config/opencode/opencode.jsonc` (or `.json`). The v2.0.5 install path wrote that entry, but OpenCode reads the array as a list of npm packages to fetch on startup. The package is not published to npm (it is distributed via GitHub Releases tarballs only), so OpenCode returned a 404 notification on every launch. v2.0.6+ relies entirely on the symlink at `~/.config/opencode/plugins/opencode-rich-presence.js` for loading, which OpenCode does natively and which never triggers an npm fetch.
- `opencode-rpc install` now detects and offers to remove a stale `opencode-rich-presence` entry in `opencode.jsonc` left over from a v2.0.5-era install. Default Yes. This silences the 404 notification on the next OpenCode restart.
- `opencode-rpc uninstall` now auto-removes any stale `opencode-rich-presence` entry in `opencode.jsonc` as part of cleanup, so users uninstalling the plugin do not carry a noisy 404 notification afterwards.
- `opencode-rpc info` no longer reads `opencode.jsonc` to check plugin registration. It now reports the symlink status of `~/.config/opencode/plugins/opencode-rich-presence.js` (path, whether it is a symlink, target). The section was renamed from `OpenCode plugin registration` to `OpenCode plugin symlink` and is now always shown.
- Updated `docs/INSTALL.md`, `docs/CLI-REFERENCE.md`, `docs/ARCHITECTURE.md`, and `docs/TROUBLESHOOTING.md` to remove all references to the now-defunct `opencode.jsonc` plugin registration step and to describe the symlink-only loading mechanism.

### Changed

- The `OpenCode plugin registration` section in `opencode-rpc info` output has been replaced with `OpenCode plugin symlink`. Always shown (no longer conditional on `opencode.jsonc` parsing).

## [2.0.5] - 2026-06-23

### Fixed

- `opencode-rpc install` no longer hangs when the Discord config file already exists. The prompt helper now uses a single long-lived readline interface so prompts always receive input correctly.
- `opencode-rpc install` can now auto-register the plugin in `~/.config/opencode/opencode.jsonc` (or `.json`). The user is asked for confirmation before any modification; if the file cannot be parsed, the installer falls back to clear manual instructions.
- `opencode-rpc install` now symlinks the plugin entry into `~/.config/opencode/plugins/opencode-rich-presence.js` and ensures `@xhayper/discord-rpc` is installed under `~/.config/opencode/node_modules/`. This works around the fact that the plugin is not on the npm registry: OpenCode can load it directly from disk instead of trying to fetch it via Bun and getting a 404.
- The worker path in `src/shared/paths.js` was computed with the wrong number of `../` levels (resolving to `<pkg-root>/worker/...` instead of `<pkg-root>/src/worker/...`). The plugin would acquire the leader lock and stay "alive" but the worker subprocess it spawned failed instantly with `MODULE_NOT_FOUND`. Fixed to use `../worker/discord-worker.mjs` (one level up from `src/shared/`).
- `opencode-rpc uninstall` now also removes `@xhayper/discord-rpc` from `~/.config/opencode/package.json` and re-runs `npm install` there to prune the package from `node_modules`. Users no longer carry leftover presence plugin artifacts after uninstall.
- `opencode-rpc install` next-steps message no longer suggests editing the config when a Discord App ID is already set. Users with a working configuration see only the restart instruction.
- `opencode-rpc uninstall` now asks before deleting `discord-config.json` (default N), and backs up the file with a timestamp suffix when the user agrees. Previously the file was always left alone without explanation.
- `opencode-rpc uninstall` now prints an explicit code snippet showing the `"plugin"` array entry to remove from `opencode.jsonc` (with a `<-- DELETE THIS LINE` marker). Previously the file was mentioned but no concrete example was given.
- `opencode-rpc install` now manages `~/.config/opencode/package.json` (adds the dependency if missing) and runs `npm install` in that directory. Existing entries are preserved.
- `opencode-rpc uninstall` removes the local plugin symlink at `~/.config/opencode/plugins/opencode-rich-presence.js` (with confirmation).
- `opencode-rpc uninstall` no longer suggests the non-existent `/config` slash command. The Step 1 output now suggests using a text editor (`nano`) to edit `opencode.jsonc` or `opencode.json` directly.
- Backup files are now explained as persistent in the home directory, not in `/tmp`. The full backup path is printed so users can locate the backup.
- `opencode-rpc uninstall` now detects and offers to remove a leftover `~/.config/opencode/node_modules/` directory from older install scripts. The check is gated on the `@xhayper` scope being present, and the script now also recognises OpenCode's own runtime cache (`@opencode-ai` scope) and leaves it alone with a clear explanation.
- The JSONC parser used by both `opencode-rpc install` (auto-register) and `opencode-rpc info` (plugin registration status) no longer treats `://` inside URLs as a line comment. The regex now uses a negative lookbehind on `:` so URLs like `"https://example.com"` and `"http://127.0.0.1:8080"` parse correctly.
- The CLI process now exits cleanly after each command instead of hanging. `bin/opencode-rpc.js` calls `process.exit(0)` after a successful command so the readline interface (held by the prompt helper) does not keep the Node process alive after `Done.` is printed.

### Changed

- The prompt helper now supports multi-option prompts with a single long-lived readline interface, fixing both interactive hangs and piped input (e.g., `echo "b" | opencode-rpc uninstall`).
- The installer's "next steps" message no longer tells users to wait for OpenCode's "auto-install via Bun" (which fails because the package is not on the npm registry). It now points users to the symlink in `~/.config/opencode/plugins/`.
- `docs/TROUBLESHOOTING.md` adds a "Known Root Causes" section with seven failure modes observed during v2.0.x development (worker path, missing npm registry, stale ESM cache, JSONC `://` bug, install/uninstall hangs, npm registry workaround). Also adds a quick diagnostic checklist at the bottom for triaging "Discord presence not showing" reports.

## [2.0.4] - 2026-06-23

### Fixed (BREAKING CLI behavior)

- `opencode-rpc restart` no longer restarts Discord Desktop. It now only writes the restart signal and kills the worker subprocess (matches v1.0.0 `restart-discord.sh` behavior). Discord Desktop is left alone, so users in voice chat are not disrupted.
- CLI entry script now wraps execution in an async `main()` function. Eliminates the Node.js warning "Detected unsettled top-level await" that appeared in Node 22+ when running interactive commands like `install`, `restart`, and `uninstall`.
- `opencode-rpc info` can now read `~/.config/opencode/opencode.jsonc` files that use JSONC features (line comments, block comments, trailing commas). Previously only strictly valid JSON was accepted, causing the "OpenCode plugin registration" section to be skipped on JSONC configs.
- Documentation accuracy: replaced fabricated example outputs in `docs/CLI-REFERENCE.md` and `docs/TROUBLESHOOTING.md` with actual outputs captured from the running CLI. Section visibility notes added so users know when "Lock (leader instance)" and "OpenCode plugin registration" sections appear or are absent.
- Documentation updated across README, CLI-REFERENCE, TROUBLESHOOTING, and ARCHITECTURE to reflect the new restart behavior.

## [2.0.2] - 2026-06-23

### Changed

- Documentation polish: standardized punctuation and phrasing across README, CHANGELOG, and all docs files. No functional changes.

## [2.0.1] - 2026-06-23

### Changed

- **CLI command renamed**: `rich-presence` -> `opencode-rpc` for clearer namespace ownership (this is an OpenCode ecosystem tool, not a generic rich presence tool).
- Package name stays `opencode-rich-presence` (unchanged).
- Bin file renamed: `bin/rich-presence.js` -> `bin/opencode-rpc.js`.
- CLI debug env var renamed: `RICH_PRESENCE_DEBUG` -> `OPENCODE_RPC_DEBUG`.

### Migration from v2.0.0

The npm package name is unchanged (`opencode-rich-presence`), so `npm update -g opencode-rich-presence` upgrades both v2.0.0 and v2.0.1 users. Only the CLI command name changed:

- v2.0.0: `rich-presence install`
- v2.0.1: `opencode-rpc install`

## [2.0.0] - 2026-06-23

### Changed (BREAKING)

- **Install via npm + GitHub Releases tarball** instead of bash scripts.
- **Cross-platform**: Linux, macOS, Windows. Replaces Linux-only v1.0.0.
- **Plugin code refactored** into modular structure (`src/plugin/`, `src/shared/`, `src/cli/`).
- **Config paths** standardized to OpenCode's `~/.config/opencode/` across all platforms (OpenCode normalizes this on Windows too).
- **CLI replaces bash scripts**: `opencode-rpc install/uninstall/restart/update/info/help`.
- **Plugin name renamed** from `opencode-dc-too-rich-presence` to `opencode-rich-presence`.
- **Lock file renamed** from `.opencode-dc-too-rich-presence.lock` to `.opencode-rich-presence.lock`.
- **Debug log** moved from hardcoded `/tmp/plugin-debug.log` to OS temp directory via `os.tmpdir()`.
- **Debug env var** renamed from `OPENCODE_DC_TOO_RICH_DEBUG` to `OPENCODE_RICH_PRESENCE_DEBUG`.

### Added

- CLI tool with subcommands: `install`, `uninstall`, `restart`, `update`, `info`, `help`, `version`.
- `opencode-rpc update` fetches latest release from GitHub API and self-updates.
- Cross-platform Discord restart logic (`pkill`/`osascript`/`taskkill`).
- Windows path detection in `findNodeExecutable` (`%ProgramFiles%`, `%LOCALAPPDATA%`).
- CI matrix testing on Linux, macOS, Windows across Node 18/20/22.
- Automated GitHub Release workflow (`.github/workflows/release.yml`).
- `docs/PLATFORM-NOTES.md` and `docs/CLI-REFERENCE.md`.

### Removed

- Bash install/uninstall/restart scripts.
- Hardcoded Linux paths.
- GNU sed/awk dependency.

### Migration from v1.0.0

v1.0.0 is preserved as `opencode-rich-presence-v1.0.0-legacy-linux-only` on the GitHub releases page. To migrate:

1. Back up `~/.config/opencode/discord-config.json`.
2. Install v2.0.0:
   ```bash
   npm install -g Khip01/opencode-rich-presence#v2.0.0
   ```
3. Run `opencode-rpc install`.
4. Restore your settings into the new config (App ID, presence templates).
5. Restart OpenCode.

## [1.0.0] - 2026-06-22

### Added

- Initial release.
- Linux-only Discord Rich Presence plugin for OpenCode.
- Bash install/uninstall/restart scripts.
- Template engine with variables, conditionals, fallbacks.
- Multi-instance coordinator (leader election via file lock).
- Discord subprocess worker (bypasses Bun IPC issues).
- 2-second IPC release delay on intentional restart.
- Configurable via `discord-config.json` + env vars.
- Documentation: README, SETUP, ARCHITECTURE, CUSTOMIZATION, TROUBLESHOOTING.

[Unreleased]: https://github.com/Khip01/opencode-rich-presence/compare/v3.7.1...HEAD
[3.7.1]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v3.7.1
[3.7.0]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v3.7.0
[2.0.7]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.7
[2.1.0]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.1.0
[2.0.9]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.9
[2.0.8]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.8
[2.0.8-rc5]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.8-rc5
[2.0.8-rc4]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.8-rc4
[2.0.8-rc3]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.8-rc3
[2.0.8-rc2]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.8-rc2
[2.0.8-rc1]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.8-rc1
[2.0.7]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.7
[2.0.5]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.5
[2.0.0]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v2.0.0
[1.0.0]: https://github.com/Khip01/opencode-rich-presence/releases/tag/v1.0.0
