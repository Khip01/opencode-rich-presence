# Troubleshooting

Common issues and fixes for `opencode-rich-presence` v3.x
(daemon-based push, multi-instance safe).

## Quick Diagnostics

Run `opencode-rpc info` first. Output sections:

- **Environment**: Platform, Node.js version, executable path
- **Paths**: OpenCode dir, config, default state file, activity log,
  lock file, debug log
- **Config**: Your `discord-config.json` values (App ID masked)
- **Per-instance state files**: One entry per running OpenCode instance.
  Since v3.4 these live under `~/.config/opencode/presence-states/` and
  are garbage-collected automatically on plugin init (dead PIDs, files
  older than 72h, cap of the 20 newest). Legacy flat files in the config
  root are migrated once and still listed here until cleaned up.
- **OpenCode plugin**: Installed form (V2 plugin directory or
  single-file symlink) and per-part status with re-export targets
- **Activity log tail**: Last 30 entries of the chronological activity log

If something looks wrong, the next steps depend on what's missing.

---

## Phase 2: how to read the activity log

`opencode-rich-presence` v3 Phase 2's primary diagnostic surface is
the activity log at `~/.config/opencode/presence-activity.log`. To
watch it in real time:

```bash
tail -f ~/.config/opencode/presence-activity.log
```

For a snapshot:

```bash
opencode-rpc info         # last 30 entries inline
tail -50 ~/.config/opencode/presence-activity.log
```

Each line:

```
[2026-07-05 14:30:25.789] [pid 12345] [tag] message
```

PID tagging lets you grep one instance when multiple are open:

```bash
grep '\[pid 12345\]' ~/.config/opencode/presence-activity.log
```

Tag reference:

| Tag | When to investigate |
|-----|---------------------|
| `event` | If state does not change after a real OpenCode event, the plugin missed it. Check the `event` line for the session ID. |
| `state` | Should show transitions like `WAITING -> WORKING` on chat.message, `WORKING -> TYPING` on text parts, etc. |
| `display` | If the displayed session does not match what you expect, this is where to look. |
| `template` | If the rendered presence looks wrong (missing variables, wrong model name), this shows the source template and resolved output. |
| `push` | Phase 2 emits `sent rendered payload to daemon` (plugin side) and `[daemon] push details=... state=...` (daemon side). |
| `daemon` | Plugin-side daemon connection events (spawn, connect, disconnect). |
| `check` | Periodic SDK poll (every 5s). High frequency is normal; this catches events the stream missed. |

Note (since v3.7.1): unchanged periodic pushes are de-duplicated in
the plugin before logging, so silence on the 5 second tick is
expected; `template` and `push` lines appear when the rendered
payload actually changes. The log itself is bounded (10 MB cap,
one `.prev` backup, lines older than 7 days pruned).

### "I fired a message but Discord did not update"

You are running Phase 2. Check the activity log:

1. Plugin side: `[push] sent rendered payload to daemon` should
   appear after each chat.message or state change.
2. Daemon side: `[daemon] push details="..." state="..."` should
   appear when the daemon picks the global session and pushes to
   Discord.

If plugin sends but daemon does not push:
- Check `[daemon] Discord connected` is in the log.
- Check `[daemon] no chosen instance` is NOT there (means daemon
  has no client instances).
- Check daemon PID is still alive (`ps aux | grep daemon.mjs`).

If daemon pushes but Discord does not show:
- Check Discord Desktop is running.
- Check `~/.config/opencode/discord-config.json` has a valid App ID.
- Verify the App ID at https://discord.com/developers/applications
  matches your config.

### "Daemon not running" or "Display stuck"

Run `opencode-rpc info`. The Daemon section shows:
- `Socket : [present]` if daemon is listening
- `PID : <number> [alive]` if daemon process is running

If daemon is missing or stale:
1. The next chat.message will spawn a fresh daemon.
2. To force: `opencode-rpc restart` (kills old daemon, rotates log).

### "Presence is off and I don't remember turning it off"

Run `opencode-rpc info` and read the Presence lines:

- `Presence : disabled (run 'opencode-rpc on')` means the state marker
  has `presenceEnabled=false`. Run `opencode-rpc on`.
- `Daemon lock : stopped by 'kill' (run 'opencode-rpc spawn')` means
  `daemonStopped=true`, so the plugin will NOT auto-spawn the daemon.
  Run `opencode-rpc spawn`.

The marker is `~/.config/opencode/.opencode-rich-presence.state.json`.
It is internal program state, not user configuration; edit it only as
a last resort.

### "I killed the daemon and after spawn Discord still shows nothing"

`opencode-rpc kill` drops the single Discord IPC connection. Discord
silently rate-limits new connections per App ID (cooldown window), so
a reconnect right after a kill can be refused.

Recovery:
1. `opencode-rpc spawn` (or `opencode-rpc restart`).
2. Wait a few minutes, then fire a chat.message.
3. If Discord still shows nothing, restart Discord Desktop and fire again.

This is exactly why `on`/`off` keep the daemon alive: they never drop
the Discord connection, so they never hit the cooldown.

### "opencode-rpc spawn says the daemon is already running"

The daemon is a singleton. When the PID file names a live process,
`spawn` refuses so a second daemon cannot unlink the running daemon's
socket and steal its Discord IPC connection. If you really want a
fresh daemon, use `opencode-rpc restart`.

### "Display works on odd cycles but fails on even cycles"

Classic symptom of the EPIPE-on-closed-stderr-pipe bug (fixed in
v3.0.4-phase2). Pattern: open opencode and fire (display appears),
exit, open opencode again and fire (display does not appear), exit,
open again (display appears), exit, open again (display does not
appear), ...

Diagnosis:
1. `tail -f ~/.config/opencode/presence-activity.log | grep -E "daemon|uncaughtException|exit"`
2. Look for `uncaughtException: Error: write EPIPE` followed by
   `exit code=1` shortly after the parent opencode process exited.
3. Each "exit code=1" is one daemon dying. The next cycle spawns a
   fresh daemon (which can hit Discord's app-id cooldown, hence the
   "every other cycle fails" symptom).

Fix: upgrade to v3.0.4-phase2 or later. The fix changes the daemon's
`stdio` from `stderr=pipe` to `stderr=ignore` so no pipe is created
in the first place, plus a defensive EPIPE catch in the log helper.
Without a fix, the symptom is permanent on every multi-cycle use.

### "Activity log is empty after I open OpenCode"

Check that the plugin loaded at all:

```bash
tail -50 /tmp/opencode-rich-presence-debug.log
```

Look for `=== Plugin loaded ===` (legacy log line) or `[load]
plugin loaded` (new activity log line). If absent, the local plugin
is missing or OpenCode did not load the plugin. See
"Plugin does not load" below.

### "Plugin must export a default definition" (V1 entry on OpenCode v2)

OpenCode v2 changed the plugin API. If the server log shows:

```
failed to load plugin ... Plugin must export a default definition
with an id and an effect or setup function
```

the v1 entry (`src/plugin/index.js`, function export) is installed
but the backend is v2. Re-run `opencode-rpc install`: it detects
the major version via `opencode --version` and installs the matching
entry (`src/plugin/index.v2.js` for v2) as the plugin. If no OpenCode
binary is on PATH (Desktop-only installs),
the installer asks which entry to link. After switching entries,
fully restart OpenCode Desktop. Its `opencode-cli` backend is
long-lived and keeps serving the old plugin set until restarted
(a stale backend also explains an activity log with no new
`[load]` lines after an upgrade).

### "Plugin failed to load" after upgrading to the V2 entry

**Cause:** `opencode-rpc install` updates the local plugin, but it
does not restart the long-lived OpenCode background service. The
service can retain a failed module resolution from before the package
upgrade, such as:

```
Cannot find module .../opencode-rich-presence/src/plugin/index.v2.js
```

**Fix:** Confirm the installed version and plugin install first:

```bash
opencode --version
opencode-rpc version
opencode-rpc info
```

The `Server part` / `TUI part` lines must point into the npm prefix
and end in `src/plugin/index.v2.js` (server part; V1 and legacy V2
installs use a single-file symlink at
`~/.config/opencode/plugins/opencode-rich-presence.js` instead). The
sibling `tui.js` part must exist too (it hosts the client heartbeat).
Then restart the OpenCode service and verify the plugin state:

```bash
opencode service restart
opencode api get /api/plugin
```

The local plugin should report `id` `opencode-rich-presence-v2` and
`state.status` `active`.

`opencode-rpc restart` is not a substitute here. It restarts only the
Rich Presence daemon; it does not reload OpenCode plugins. For Desktop,
quit the application fully and let its `opencode-cli` backend restart.

For detailed load errors, inspect:

```bash
grep -n -A2 -B2 'opencode-rich-presence' \\
  ~/.local/share/opencode/log/opencode.log | tail -40
```

### "Activity log is huge / has grown forever"

Since v3.7.1 this should not happen: the log rotates automatically
at 10 MB to a single `.prev` backup (replacing the previous backup,
so at most two files totaling about 20 MB exist), lines older than
7 days are pruned at startup and at rotation, and unchanged
periodic pushes are de-duplicated before logging. The bounds can be
overridden with `ORP_ACTIVITY_LOG_MAX_BYTES` and
`ORP_ACTIVITY_LOG_MAX_AGE_DAYS`.

If you are still on v3.7.0 or older and already have a huge log,
rotate it once via:

```bash
opencode-rpc restart     # renames activity log to .prev
```

Or manually:

```bash
mv ~/.config/opencode/presence-activity.log ~/.config/opencode/presence-activity.log.prev
```

The next OpenCode launch starts a fresh log. Then update to
v3.7.1 or newer so the bounded retention takes over.

### "V2 presence stays on Working / 0 tokens / old prompt count"

**Cause:** An older V2 adapter listened mainly for V1-compatible
`message.updated` events. OpenCode v2 exposes authoritative activity through
native events such as `session.step.*`, `session.execution.*`, and
`session.usage.updated`. If those events are not handled, Discord keeps
showing the last payload even though its timer continues to run.

**Fix:** Upgrade the plugin and reload the OpenCode service:

```bash
opencode-rpc update --stable
opencode-rpc install
opencode service restart
```

Check the activity log while sending one prompt:

```bash
grep -E '\[event\]|\[stats\]|\[state\]|\[daemon\] push' \\
  ~/.config/opencode/presence-activity.log | tail -80
```

For a healthy V2 flow, look for `session.step.started`,
`session.step.ended` or `session.step.failed`, `session.usage.updated`,
and `session.execution.succeeded` or `session.execution.failed`. The final
state should transition to `Waiting for command`, and token/cost values
should no longer remain at zero when OpenCode reports usage.

`opencode-rpc restart` only restarts the Rich Presence daemon. Use
`opencode service restart` to reload the OpenCode plugin.

---

### "V2 presence shows Completed while the agent is thinking"

**Cause:** Before v3.4.2, the V2 statistics refresh could read the previous
completed assistant message from `session.context()` immediately after a new
prompt started. That stale record could overwrite the native execution state
and render `Completed!` before `session.step.started` or
`session.reasoning.*` arrived. A normal stopped step could also be briefly
classified as `Working` even though the execution had not finished.

**Fix:** Upgrade to v3.4.2 or newer and restart the OpenCode v2 service:

```bash
opencode-rpc update --stable
opencode-rpc install
opencode service restart
```

The fixed adapter uses native V2 events as the state authority while an
execution is pending or active. Context polling continues to repair usage,
cost, and prompt statistics, but it cannot replace `Thinking` or `Typing`
with a stale completed message. Tool-call steps remain `Working`, while
`session.execution.succeeded` selects `Waiting for command`.

To verify the behavior, inspect the activity log while sending a prompt:

```bash
grep -E 'session\.step\.started|session\.reasoning|poll state ignored|session\.execution|\[state\]' \
  ~/.config/opencode/presence-activity.log | tail -80
```

During an active execution, stale history should be reported as
`poll state ignored`, and the final state should be selected by the terminal
execution event.

---

### "V2 presence stays on Working after the turn finished"

**Cause:** Two failure modes combined. First, the shared V2 event
subscription can end silently (for example during a location shutdown or
service restart). Before the fix it was never resubscribed, so terminal
events such as `session.execution.succeeded` stopped arriving while the
`prompt`/`context` hooks kept running. Second, the execution guard waits
for a terminal event to clear it. With a dead event stream that event never
comes, every poll is skipped as `poll state ignored ... execution active`,
and the presence freezes on `Working` even though OpenCode is idle.

**Fix:** Upgrade to a build with guard recovery and resubscription, then
restart the OpenCode service:

```bash
opencode-rpc update --stable
opencode-rpc install
opencode service restart
```

The fixed adapter repairs itself without waiting for the lost event:

- `poll: terminal event recovered` when the assistant answer is completed
  at or after the turn start and the server idle stamp (`time.idle`)
  confirms the session really went idle.
- `poll: watchdog released` when the guard has seen no activity beyond the
  watchdog timeout (default 2 minutes), no answer is in progress, and the
  idle stamp is absent or at/after the turn start.

Stale history completed before the prompt never releases the guard, so
long-running tools cannot be mistaken for a finished turn.

To verify, inspect the activity log after sending one prompt and letting it
finish:

```bash
grep -E 'event stream|poll recovered terminal state|poll watchdog released|poll state ignored|\[state\]' \
  ~/.config/opencode/presence-activity.log | tail -80
```

After a silent stream end, `event stream ended, resubscribing` must appear
and later events must keep flowing. If a terminal event was lost, the next
poll should log `poll recovered terminal state` or `poll watchdog released`
and the state should settle on `Waiting for command`.

To shorten the watchdog for testing, set `ORP_STUCK_GUARD_MS` (milliseconds)
before starting OpenCode.

---

### "Presence stays visible after closing OpenCode"

**Cause:** OpenCode's background service keeps running (and keeps this
plugin loaded) after the last client window closes, and it emits no
client disconnect event. Older releases had no way to notice that the
user left, so the presence lingered on Discord until the service
restarted.

**How it works now:** the daemon clears presence when the last plugin client
disconnects abruptly, including a Desktop quit, crash, or `SIGKILL`. It waits
three seconds to absorb a reconnect and rechecks the disconnected process PID
before clearing. The TUI plugin part also touches
`~/.config/opencode/.opencode-rich-presence.heartbeat` every 10 seconds
while any window is open. When every window has been closed for
`ORP_CLIENT_TIMEOUT_MS` (default 30000 ms) and nothing is running
anymore, the presence clears automatically. It comes back the moment a
window opens or new activity starts, and it never times out while a
window is open.

**If the presence still lingers:**

1. Check that the TUI part is installed:

   ```bash
   opencode-rpc info | grep -A4 "OpenCode plugin"
   # Expected: TUI part       : ok -> .../opencode-rich-presence/src/plugin/index.tui.js
   ```

   A missing `tui.js` part (or an install made before the plugin
   directory form existed) disables the heartbeat-based client check and
   keeps the legacy always-on behavior while the IPC socket remains open.
   Abrupt socket disconnects are still handled by the daemon. Run
   `opencode-rpc install` to migrate to the plugin directory form.

2. Check the heartbeat is being touched while a window is open:

   ```bash
   ls -la ~/.config/opencode/.opencode-rich-presence.heartbeat
   ```

   The mtime must be within the last ~20 seconds while a window is open.

3. Work that still runs on the server (a headless `opencode run`, or a
   turn that finishes after you quit) intentionally keeps the presence
   alive until it finishes.

To shorten the detection window (e.g. for testing), set
`ORP_CLIENT_TIMEOUT_MS` (milliseconds) before starting OpenCode.

---

### "V2 prompt count is way too low (e.g. 10 instead of 878)"

**Cause:** The plugin was counting prompts from `session.context`, which
only returns the context window (roughly the last 100 messages that fit
in the model's context), not the full message history. Sessions with
hundreds or thousands of prompts were severely undercounted.

Additionally, OpenCode V1 and V2 store messages in different SQLite
tables (`message` vs `session_message`). Sessions migrated from V1 via
`/update` keep their messages in the V1 `message` table even though the
session entry lives in `session_v2`.

**Fix:** The plugin now reads the OpenCode SQLite database directly at
`~/.local/share/opencode/opencode.db`, checking both tables:

- V2 sessions: `session_message` table, `type = 'user'`
- V1 sessions: `message` table, `json_extract(data, '$.role') = 'user'`

Verify the count manually:

```bash
sqlite3 ~/.local/share/opencode/opencode.db \\
  "SELECT COUNT(*) FROM session_message WHERE session_id='YOUR_SESSION_ID' AND type='user'"

sqlite3 ~/.local/share/opencode/opencode.db \\
  "SELECT COUNT(*) FROM message WHERE session_id='YOUR_SESSION_ID' AND json_extract(data, '\$.role')='user'"
```

Check the debug log for the count source:

```bash
grep 'countUser' /tmp/opencode-rich-presence-debug.log | tail -5
```

Look for `sqlite user count=N`. If it shows `0`, the session might use
the other table; the plugin checks both automatically.

---

## Discord doesn't show my presence

See "Phase 2: I fired a message but Discord did not update" above
for the diagnostic flow. Quick checklist:

1. Activity log shows plugin sending: `[push] sent rendered payload
   to daemon`.
2. Activity log shows daemon receiving: `[daemon] instance
   registered`.
3. Activity log shows daemon pushing: `[daemon] push details="..."
   state="..."`.
4. Discord Desktop is running with the App ID matching your config.
5. `opencode-rpc info` shows daemon PID is alive.

---

## "Permission denied" on Discord connect

**Cause:** Discord Application not approved / not configured
correctly. Surfaces in the daemon log as
`[daemon] Discord connect failed: ...`.

**Fix:**

1. Verify your App ID at https://discord.com/developers/applications.
2. Make sure the application exists and is not deleted.
3. If using your own App, ensure you've uploaded at least one
   asset (Discord sometimes rejects empty apps).
4. Try with the fallback App ID first (remove `discordAppId` from
   config) to isolate.

---

## Plugin runs but doesn't update Discord

**Cause:** Either the plugin is a standby instance (another
OpenCode window is the daemon's primary client) or the daemon has
not received a state update.

**Fix:**

1. Run `opencode-rpc info` and check the Daemon section.
2. Fire a chat.message in this window. This sends a state update
   to the daemon (no need to take over leadership in v3 Phase 2:
   the daemon just picks the most recent activity).
3. If neither helps, run `opencode-rpc restart` to recycle the
   daemon.

---

## "Worker exited" loops in debug log

(Phase 2: there is no per-session worker. The daemon is the only
subprocess. If you see "Worker exited" loops, you are likely
running v2.x. Check `opencode-rpc version`.)

---

## Update fails

**Cause:** GitHub API rate limit or network issue. A rate-limit
failure usually appears as:

```
GitHub API returned 403: rate limit exceeded
```

The curl installer also needs the GitHub API when no `ORP_VERSION` is
provided, so it can fail with the same 403.

**Fix:**

1. Wait and retry, or pin a known release:
   ```bash
   ORP_VERSION=v3.7.1 bash install.sh
   ```
2. Manual fallback: download the release tarball directly from
   [GitHub Releases](https://github.com/Khip01/opencode-rich-presence/releases/latest),
   then install it:
   ```bash
   npm install -g ./opencode-rich-presence-v3.7.1.tgz
   opencode-rpc install
   opencode service restart
   ```

If you already have `opencode-rpc` on PATH, prefer
`opencode-rpc update --stable` once the network is back. After any
package upgrade on OpenCode v2, restart the OpenCode service as shown
above.

---

## `npm install` fails with "Cannot read properties of null (reading 'edgesOut')"

**Symptom:** `npm install -g` of the release tarball aborts with:

```
npm error Cannot read properties of null (reading 'edgesOut')
```

**Cause:** a bug in the dependency resolver of npm 10.8.x (arborist
`#loadPeerSet`), triggered by the optional peer dependency set of
`@opencode/plugin@2.2.0` (published 2026-10-27). Releases up to v3.4.2
depend on `@opencode/plugin`, so a fresh install (no lockfile, which
includes every `npm install -g` of the tarball) resolved 2.2.0 and
crashed npm 10.8.x, the npm bundled with Node 20.20.x. npm 10.9+ and
11.x are not affected.

**Fix:** v3.5.0 and newer ship zero runtime dependencies (the used
`Plugin.define` helper is inlined), so this crash cannot happen
anymore. Update to the latest release:

```bash
opencode-rpc update --stable
```

Workaround for v3.4.2 and older: upgrade npm first, then install:

```bash
npm install -g npm@latest
npm install -g ./opencode-rich-presence-v3.4.2.tgz
```

---

## `opencode-rpc: command not found` after install

**Symptom:** `npm list -g` shows `opencode-rich-presence@` in the
list, but running `opencode-rpc` errors with `command not found`.
This can happen immediately after install, or after a reboot / npm
cache cleanup:

```
$ npm install -g 'Khip01/opencode-rich-presence#v3.7.1'
added 1 package in 4s

$ opencode-rpc
zsh: command not found: opencode-rpc

$ npm list -g opencode-rich-presence
└── opencode-rich-presence@ -> ./../../../../../.npm/_cacache/tmp/git-cloneAmM1cO
```

**Cause:** npm v11 has a bug installing global git deps
(`<owner>/<repo>#<ref>`). It:

1. Clones the repo to a temp dir under `~/.npm/_cacache/tmp/`.
2. Symlinks `lib/node_modules/<repo>` to that temp dir.
3. Never creates the `bin/<binary>` symlink that should point into
   the package.

The package appears in `npm list -g` but the CLI binary is missing.
After npm cleans its cache temp dir, or after a reboot that touches
the cache path, the symlink dangles and the install appears to
vanish entirely.

The bug is consistent across branches, tags, and commit SHAs, and
across npm v11.0.0 through at least v11.8.0. It is on npm's side,
not the package's. The package cannot fix it from
`package.json` (we already tried removing the `files` field, which
exposed more files but did not create the missing bin symlink).

**How to verify:**

```bash
npm list -g opencode-rich-presence
# Output shows a dangling symlink under ~/.npm/_cacache/tmp/:
#   opencode-rich-presence@ -> ./../../../../../.npm/_cacache/tmp/git-cloneAmM1cO

ls -la "$(npm root -g)/opencode-rich-presence"
# Output: symlink to a path that no longer exists.
```

**Fix (recovery):**

1. Uninstall the broken install:
   ```bash
   npm uninstall -g opencode-rich-presence
   ```
2. Install via the curl installer (Linux/macOS):
   ```bash
   curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh | bash
   ```
   Or download the tarball manually and install from it (any
   platform):
    ```bash
    # Download from: https://github.com/Khip01/opencode-rich-presence/releases/latest
    # File name: opencode-rich-presence-v<version>.tgz
    npm install -g ./opencode-rich-presence-v3.7.1.tgz
    ```
3. Verify:
   ```bash
   opencode-rpc version
   # Expected: opencode-rich-presence v3.7.1 (stable)
   ```

**Why `opencode-rpc update --ref <tag>` does not help on a fresh
install:** the `--ref` flow does work, but it requires
`opencode-rpc` to already be on PATH. On a fresh machine, the only
way to get it on PATH is via the curl installer or the manual
tarball install above.

**Prevention:** never use `npm install -g <repo>#<ref>` for the
initial install. Always use the curl installer or a manual tarball
install. After the initial install, `opencode-rpc update --ref
<tag>` is the recommended upgrade path (it clones the repo, packs
a tarball, and installs from the tarball, so the npm v11 bug does
not apply).

---

## Uninstall didn't clean up

If files remain after `opencode-rpc uninstall`:

```bash
# Remove lock file (legacy v2.x; Phase 2 ignores it)
rm -f ~/.config/opencode/.opencode-rich-presence.lock

# Remove presence-state files
rm -f ~/.config/opencode/presence-state*.txt

# Remove activity log
rm -f ~/.config/opencode/presence-activity.log
rm -f ~/.config/opencode/presence-activity.log.prev

# Remove restart signal
rm -f ~/.config/opencode/.discord-restart-request

# Remove config (BACK UP FIRST if you want to keep settings)
mv ~/.config/opencode/discord-config.json ~/.config/opencode/discord-config.json.backup

# Remove CLI globally
npm uninstall -g opencode-rich-presence

# Remove plugin entry from OpenCode config (only needed for v2.0.5-era installs)
# Edit ~/.config/opencode/opencode.jsonc and remove "opencode-rich-presence" from "plugin"
```

---

## Windows: Plugin doesn't load

**Check 1: WSL vs native Windows**

If you run OpenCode in WSL but install the plugin in native Windows,
the paths won't match. OpenCode in WSL sees Linux paths; native npm
install puts files in Windows paths.

**Fix:** Install the plugin inside WSL using the tarball install
from
[GitHub Releases](https://github.com/Khip01/opencode-rich-presence/releases/latest):

```bash
npm install -g ./opencode-rich-presence-v3.7.1.tgz
```

**Check 2: PowerShell execution policy**

If you can't run scripts, this isn't related to the plugin. Adjust
PowerShell policy or use `cmd.exe`.

**Check 3: daemon is running but `info` says the socket is absent**

On Windows the daemon IPC address is a named pipe, not a file, so a
`[absent]` socket line can be misleading. Trust the `Daemon PID` line
instead: `[alive]` means a daemon is serving. If the PID line is
`[NOT alive; stale PID file]` or `[absent]`, run
`opencode-rpc spawn`.

**Check 4: presence never toggles (`on` / `off` do nothing)**

Control messages reach the daemon over the same named pipe. If `on` /
`off` report success but Discord does not react, confirm the pipe name
matches between plugin and daemon by running `opencode-rpc info`. The
pipe name includes a per-user scope suffix, so the daemon must be
started under the same OS user as OpenCode. A daemon started by a
different account has a different pipe name and will never see your
messages. Stop the foreign daemon (`opencode-rpc kill` under that
account) or just restart OpenCode so the right user spawns its own.

---

## Plugin loads but Discord shows stale data

(Phase 2: replaced by daemon restart: `opencode-rpc restart`.)

---

## Known Root Causes (from v2.0.x / v3 development)

These are the specific failure modes that have been observed and
fixed. If you hit a similar symptom, check the corresponding root
cause before debugging from scratch.

### Phase 2: Daemon says "socket in use, another daemon is already running"

**Symptom:** Activity log shows `[daemon] socket in use, another
daemon is already running; exiting`. This happens when two plugin
instances try to spawn the daemon at the same time.

**Root cause:** Race condition. The second `bind()` to the daemon
socket gets EADDRINUSE. The daemon handles this by logging and
exiting cleanly.

**How to verify:** Check if the daemon is still running:
```bash
ls ~/.config/opencode/.opencode-rich-presence.sock
cat ~/.config/opencode/.opencode-rich-presence.pid
ps -p $(cat ~/.config/opencode/.opencode-rich-presence.pid)
```

**Fix:** This is benign. The first daemon won the race and is
serving both clients. If you want a fresh daemon:
```bash
opencode-rpc restart
```

### Phase 2: Activity log shows events but state transitions look wrong

**Symptom:** The activity log captures every event correctly, but
the `state` transitions are missing or off (e.g. `chat.message`
arrives but no `WORKING -> TYPING` ever appears).

**Root cause:** A new SDK event type or session state has been
introduced that the event handler does not yet cover. V1 handlers live in
`src/plugin/index.js`; V2 native handlers live in `src/plugin/index.v2.js`.
For V1, compare the `event` lines to the handler list:
`session.created`, `session.updated`, `session.deleted`,
`session.status`, `session.idle`, `message.updated`,
`message.part.updated`, `permission.asked`, `permission.replied`,
`chat.message`. Any unhandled event types will not produce state
transitions.

For V2, also expect `session.execution.*`, `session.step.*`,
`session.usage.updated`, `session.text.*`, `session.reasoning.*`,
`session.tool.*`, and `session.compaction.*`.

**How to verify:**

```bash
grep "\[event\]" ~/.config/opencode/presence-activity.log | awk -F'[][]' '{print $4}' | sort -u
```

This lists every event type seen in the log. Compare to the handler
list above.

**Fix:** Add a handler for the missing event type in the matching entry.
Keep V1 changes in `index.js` and V2 changes in `index.v2.js`.
The pattern is: log it, update session state if applicable,
`transitionTo` on state change, log the display decision.

### Phase 2: Activity log is empty even though OpenCode is running

**Symptom:** OpenCode is open and you are firing messages, but
`~/.config/opencode/presence-activity.log` does not grow.

**Root cause:** Either:
1. OpenCode did not load the plugin. Check the debug log
   (`/tmp/opencode-rich-presence-debug.log`) for plugin load
   messages.
2. The plugin loaded but the activity log file is unwritable.
   Check permissions on `~/.config/opencode/`.
3. You have an OLD plugin version loaded in memory (Node ESM
   caches modules). Restart OpenCode to load the new code.

**How to verify:**

```bash
ls -la ~/.config/opencode/presence-activity.log
ls -la ~/.config/opencode/plugins/opencode-rich-presence/
tail -20 /tmp/opencode-rich-presence-debug.log
```

**Fix:** If the plugin directory (or its `index.js` link) is missing, run
`opencode-rpc install`. If the file is unwritable, fix permissions. If the
debug log shows no plugin load, the plugin is not loaded.

### Plugin acquires lock but Discord never shows presence (v2.0.x legacy)

(Phase 2: not applicable; no lock file used. The daemon uses
file-lock-free coordination via the local Unix socket.)

(Phase 2: re-add for daemon-related issues.)

### OpenCode does not load the plugin at all

**Symptom:** `info` does not show per-instance state files or
`[load]` entries in the activity log. AI fires messages normally
but no log entries appear.

**Root cause 1:** OpenCode tries to install npm plugins from the npm
registry at startup via Bun. The `opencode-rich-presence` package is
NOT published there (we distribute via GitHub Releases tarball or
git URL), so the install attempt 404s. The fix is the plugin entry at
`~/.config/opencode/plugins/opencode-rich-presence/` (V2: a directory
with `index.js`/`tui.js` re-export shims; V1: a single-file symlink at
`~/.config/opencode/plugins/opencode-rich-presence.js`).

**How to verify:**

```bash
npm view opencode-rich-presence version 2>&1 | head -3
# Expected: npm error 404 'opencode-rich-presence@*' could not be found
ls -la ~/.cache/opencode/packages/opencode-rich-presence@latest/
# Expected: empty directory
ls -la ~/.config/opencode/plugins/opencode-rich-presence/
# Expected: index.js and tui.js as regular files (re-export shims), no `->` targets
```

**Fix:** Run `opencode-rpc install` to recreate the plugin files if
missing.

**Root cause 2 (v2.0.5-era installs):** `opencode.jsonc` (or `.json`)
has `"opencode-rich-presence"` in the `plugin` array. OpenCode
reads that array as npm packages to fetch on startup, returning 404.
The plugin directory in `~/.config/opencode/plugins/` alone is sufficient;
the entry in `opencode.jsonc` is no longer required and should not
be present.

**How to verify:**

```bash
grep "opencode-rich-presence" ~/.config/opencode/opencode.jsonc ~/.config/opencode/opencode.json 2>/dev/null
# Expected: empty output. If a line appears, you have the stale entry.
```

**Fix:**

- v3 Phase 2: Run `opencode-rpc install` and accept the prompt
  to remove the stale entry (default Y). Or run
  `opencode-rpc uninstall` which auto-removes it.
- v2.0.5 users: Edit `~/.config/opencode/opencode.jsonc` (or
  `.json`) and remove the `"opencode-rich-presence"` line from
  the `"plugin"` array manually.

**Root cause 3 (OpenCode v2.2.0+):** the plugin directory exists but
its `index.js`/`tui.js` parts are symlinks into the npm install. Since
v2.2.0 OpenCode silently drops a plugin directory whose resolved
entrypoint lies outside the directory after symlink resolution (a
containment check against symlink escapes): no `loading plugin` line
appears in the OpenCode log and nothing loads, with no error anywhere.
The installer writes re-export shims (real files inside the directory)
for exactly this reason.

**How to verify:**

```bash
ls -la ~/.config/opencode/plugins/opencode-rich-presence/
# Expected: index.js and tui.js as regular files, not symlinks (no `->` targets)
grep "loading plugin" ~/.local/share/opencode/log/opencode.log | tail -3
# Expected: a line with id=.../plugins/opencode-rich-presence
```

**Fix:** Run `opencode-rpc install`; it recognizes its own older forms
and migrates the directory in place.

### Plugin fixes applied but Discord still does not show

**Symptom:** Code path is fixed, install looks correct, but Discord
stays empty.

**Root cause:** Node ESM caches loaded modules. An already-running
OpenCode process holds the OLD paths.js in memory even after you
reinstall and edit the file on disk. The fix is in the file but not
in the running process.

**How to verify:** Check if a previous OpenCode process is still
running:

```bash
ps aux | grep opencode | grep -v grep
```

**Fix:** Restart OpenCode. Fully exit (Ctrl+C or `/exit` in
OpenCode), then start a fresh `opencode` process. The new process
re-imports paths.js with the fixed path.

### Discord shows "$0 spent" the moment the AI finishes (v3.1.8 and earlier)

**Symptom:** While the AI is generating, the presence shows the real
cost (e.g. `$0.26 spent`). The instant it finishes and the state
flips to "Completed!" (the user's label for `Waiting for command`),
the displayed cost resets to `$0 spent`, even though the session
still has the correct cost.

**Root cause:** `src/plugin/local-presence.js` treated a session in
the `"Waiting for command"` state as idle
(`isIdle = !session || session.state === "Waiting for command"`), so
the finished session was rendered with the `idle` template set. Many
`idle.details` templates hardcode `• $0 spent`. The cost accumulator
was never reset; only the DISPLAYED text reset to $0, because the
`byState["Waiting for command"]` template (dynamic `{costCompact}`,
"Completed!" text) was never reached.

**How to verify:** In `~/.config/opencode/presence-activity.log`,
find the state transition and the template render after it:

```
[state] ... Typing -> Waiting for command (message.updated completed)
[template] sid=... details="{model|OpenCode} ({mode|standby}) • $0 spent" -> "... $0 spent" ...
```

If the rendered source template is the `idle` one (contains `$0
spent` hardcoded) for a session that has `cost=$0.26` in the log,
you are on v3.1.8 or earlier.

**Fix:** Upgrade to v3.2.0+. A session in `"Waiting for command"`
is now rendered via `chooseTemplates(config.templates, state)`, so
`byState["Waiting for command"]` takes effect and the real cost
persists. Only a session-less state (queue empty) uses the `idle`
template set.

**Workaround on v3.1.8:** Edit
`~/.config/opencode/discord-config.json` and make `idle.details`
use the dynamic cost expression instead of the hardcoded `$0 spent`,
e.g.:
`"{model|OpenCode} ({mode|standby}) {{#if cost == \"free\"}} • $0 spent{{else}}{costCompact} spent{{/if}}"`

### Presence shows "? (?)" and "0/? tok" after a location reload

**Symptom:** After OpenCode reloads a location (new window, directory
switch, plugin reload), Discord shows `? (?) · $0 spent` and
`Completed! · 0/? tok · 0 prmpts` instead of the last agent task.

**Root cause:** `location.shutdown` used to clear the shared session
map. The next render had no session at all, so it used the `idle`
template. `getTemplateVars()` writes `?` for every unresolved field,
and `{var|fallback}` skipped the fallback because `?` counts as a
value. The idle render therefore leaked `?` into Discord until a new
session event arrived.

**How to verify:** In `~/.config/opencode/presence-activity.log`:

```
[event] location.shutdown, resetting local state
[template] sid=? details="{modelName|OpenCode} ({mode|standby}) ..." -> "? (?) ..."
```

Those entries identify the pre-v3.6.4 behavior. On v3.6.4 and newer, the
corresponding event line is:

```
[event] location.shutdown, keeping last session snapshot
```

**Fix:** Upgrade to v3.6.4 or newer. `location.shutdown` now
keeps the last session snapshot without changing sibling session state, and
template fallbacks apply when the resolved value is missing, empty, or `?`.

**Note:** This is not lost OpenCode state. The session itself is
intact; only the plugin's in-memory copy was discarded.

### JSONC parser treats `://` in URLs as a comment

(Phase 2: not applicable. Phase 2 does not parse JSONC from the
config files.)

### Install hangs at confirmation prompt

**Symptom:** `opencode-rpc install` shows `Overwrite? [y/N]` and
never returns. Keyboard input has no effect.

**Root cause:** The prompt helper was creating and closing a new
readline interface for every prompt. Multiple short-lived
interfaces on the same stdin confuses interactive input on some
Node versions (especially under Bun).

**Fix:** Use a single long-lived readline interface created on first
prompt and reused across all prompts. (Already fixed in v2.0.5+;
Phase 2 inherits this fix.)

### CLI hangs after `Done.` until Ctrl+C

**Symptom:** The uninstall command prints everything and ends with
`Done.`, but the prompt does not return. Pressing Ctrl+C is
required.

**Root cause:** A readline interface is still open (held by the
readline event loop). Node waits for the interface to close before
exiting.

**Fix:** Call `process.exit(0)` after the CLI command completes
successfully in `bin/opencode-rpc.js`. Forces Node to exit
regardless of pending handles.

### npm install in installer produces a lot of warnings

(Phase 2: not applicable. Phase 2 has no npm dependency to
install.)

### Phase 2: Display works on odd cycles, fails on even cycles

**Symptom:** Open opencode, fire AI, Discord shows presence. Exit
opencode. Open again, fire AI, Discord does not show. Exit. Open
again, fire AI, Discord shows. Pattern repeats: odd cycles work, even
cycles fail.

**Root cause:** EPIPE on closed stderr pipe. The daemon was spawned
with `stdio: ["ignore", "ignore", "pipe"]`, piping its stderr to the
parent plugin process. When the parent opencode exited, the OS
closed its end of the pipe. The next stderr write from the daemon
(every `logToFile` call) threw EPIPE, which Node 15+ escalates to an
uncaughtException by default. The daemon called `process.exit(1)` and
died. The next opencode launch then spawned a fresh daemon (new
Discord handshake), which sometimes hit Discord's app-id cooldown
and dropped the first SET_ACTIVITY, producing the "every other cycle
fails" symptom.

**How to verify:**
```bash
tail -f ~/.config/opencode/presence-activity.log | grep -E "EPIPE|uncaughtException|exit code|daemon starting"
```
Look for:
- `uncaughtException: Error: write EPIPE at logToFile ... at handleClientMessage ...`
- `exit code=1` shortly after
- Multiple `daemon starting` entries (one per crash cycle)

**Fix:** v3.0.4-phase2 and later change the daemon's `stdio` to
`["ignore", "ignore", "ignore"]` so no stderr pipe is created, plus
a defensive EPIPE catch in `logToFile` that re-throws only non-EPIPE
errors. Daemon logs go to the activity log via `appendFileSync`, so
stderr is redundant.

**Lesson (for future debugging):** When a long-lived child process
crashes silently after the parent exits, check `stdio` configuration.
A piped stdio fd is a Linux pipe: the parent's exit closes it, and
the child's writes become EPIPE. For long-lived children, prefer
`stdio: "ignore"` or redirect to a log file.

---

## Quick Diagnostic Checklist

When something looks wrong, walk through this in order:

1. **Plugin installed?**
   ```bash
   opencode-rpc info | grep -A3 "OpenCode plugin"
   ```
   Should show `Installed: yes` and `Server part` / `TUI part` lines
   with `ok ->` targets. If `Installed: NO`,
   run `opencode-rpc install` to create the plugin.

2. **Plugin loaded by OpenCode?**
   ```bash
   ls -la ~/.config/opencode/plugins/opencode-rich-presence/
   tail -20 /tmp/opencode-rich-presence-debug.log
   ```
   The plugin directory should exist with `index.js` and `tui.js`
   shim files (regular files, not symlinks; V1/legacy:
   `plugins/opencode-rich-presence.js`). Debug log
   should show plugin load.

3. **Activity log growing?**
   ```bash
   ls -la ~/.config/opencode/presence-activity.log
   tail -20 ~/.config/opencode/presence-activity.log
   ```
   The file should grow on every event. If it is empty or stale,
   the plugin is not running.

4. **Per-instance state file present?**
   ```bash
   opencode-rpc info | grep "presence-state-pid"
   ```
   Each running OpenCode instance should have a corresponding
   state file. If absent, the plugin did not initialize.

5. **Discord Desktop running?** (Phase 2+)
   The plugin can only push presence if Discord Desktop is open
   with the IPC socket available. Phase 2 requires Discord
   for push (Phase 1 did not push).

6. **Daemon still alive across multiple opencode cycles?**
   Phase 2 is meant to keep one daemon alive across many
   opencode launches. Verify:
   ```bash
   tail -100 ~/.config/opencode/presence-activity.log | grep -E "daemon starting|exit code|uncaughtException"
   ```
   Expected on a healthy install:
   - One `daemon starting` line (or one per `opencode-rpc restart`).
   - Zero `exit code=1` lines.
   - Zero `uncaughtException` lines.

   If you see multiple `daemon starting` lines interleaved with
   `exit code=1`, the daemon is crashing every cycle. The most
   likely cause on v3.0.4+ is exhausted Discord rate-limit recovery
   window. On older v3.0.3 and below, see "Display works on odd
   cycles but fails on even cycles" above for the EPIPE bug.
