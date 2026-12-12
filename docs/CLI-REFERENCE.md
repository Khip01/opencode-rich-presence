# CLI Reference

```
opencode-rpc <command> [options]
```

All commands work the same on Linux, macOS, and Windows. Output below
shows real examples captured from the CLI.

This reference documents both the v2.x line and the v3 line (the current
stable release is v3.7.1; v3 uses the daemon-based Discord push plus the
activity log as the diagnostic surface). Where
the commands behave differently between versions, the difference is
called out in each section.

---

## `opencode-rpc version`

Prints the installed package version, plus the install channel
(stable tag or dev commit) read from a `.install-channel` marker
file inside the installed package. The marker is written by
`opencode-rpc update` (any path) and bootstrapped on the first CLI
run after a fresh install. Pre-v2.0.9 installs without a marker
show just the version (no suffix).

```
$ opencode-rpc version
opencode-rich-presence v3.7.1 (stable)
```

```
$ opencode-rpc update --dev    # switch to dev channel
...
$ opencode-rpc version
opencode-rich-presence v3.6.7 (dev: e270133)
```

---

## `opencode-rpc help`

Prints usage summary.

```
$ opencode-rpc help

opencode-rich-presence - Discord Rich Presence plugin for OpenCode AI

Usage:
  opencode-rpc <command> [options]

Setup:
  install      Set up Rich Presence for OpenCode (config + plugin)
  uninstall    Remove Rich Presence configuration
  update       Upgrade to latest stable release tag, or a specific ref

Presence:
  on           Enable Rich Presence (instant, keeps daemon alive)
  off          Disable Rich Presence (instant, keeps daemon alive)
  info         Show diagnostic information

Daemon:
  restart      Restart the daemon (kill + auto-respawn on next message)
  kill         Stop the daemon permanently (use 'spawn' to start again)
  spawn        Start the daemon again after a 'kill'

General:
  help         Show this message
  version      Print version

Options (update):
  --stable         Force install latest stable tag (use to switch off dev)
  --ref REF        Install a specific git ref: tag, branch, or commit SHA.
                   Use this instead of `npm install -g <url>#<ref>`, which
                   hits a npm v11 bug that installs the package without
                   bin symlinks (the opencode-rpc command would be missing).
                   Examples:
                      opencode-rpc update --ref v3.7.1
                     opencode-rpc update --ref <branch-name>
                     opencode-rpc update --ref 6664bfb
                     opencode-rpc update --ref 471ce940ba316180fa08617dcb04ee1b59599e7f
  --dev [BRANCH]   Install latest commit on BRANCH (defaults to `main`,
                    which is currently v3.7.1). Combine with --repo for
                   forks.
  --repo OWNER/REPO  Install from a fork instead of the upstream repo.
                     Combine with --dev, --stable, or --ref:
                       opencode-rpc update --repo myname/opencode-rich-presence --ref my-branch

Installation (one-time):

  # Quick install (Linux, macOS, Windows via Git Bash / MSYS2 / Cygwin / WSL):
  curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh | bash

  # Pin to a specific version:
  curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh \
     | ORP_VERSION=v3.7.1 bash

  # Manual tarball install (any platform):
  # Download from https://github.com/Khip01/opencode-rich-presence/releases/latest
   npm install -g ./opencode-rich-presence-v3.7.1.tgz

  # After install, set up the OpenCode plugin symlink + config:
  opencode-rpc install

    # Why not `npm install -g Khip01/opencode-rich-presence#v3.7.1`?
  # npm v11 has a bug installing global git deps: the package appears
  # to install (npm reports "added 1 package") but the opencode-rpc
  # binary is missing (`zsh: command not found: opencode-rpc`).
  # The package cannot fix this from its own package.json; always
  # install from a local tarball (curl installer or manual download).

Update:
  opencode-rpc update                  # latest stable release tag
  opencode-rpc update --stable         # force install latest stable tag
  opencode-rpc update --dev            # latest commit on main (developer)
  opencode-rpc update --dev <branch>   # latest commit on <branch> (developer)
  opencode-rpc update --ref REF        # install specific ref (branch/tag/SHA)
  opencode-rpc update --repo OWNER/REPO  # install from a fork (combine with above)

Documentation: https://github.com/Khip01/opencode-rich-presence
```

---

## `opencode-rpc install`

Sets up the Rich Presence plugin for OpenCode.

**v2.x:** Performs three things:

1. Writes `~/.config/opencode/discord-config.json` (only if missing,
   or after confirmation to overwrite).
2. (v2.0.6+) Detects and offers to remove any stale
   `"opencode-rich-presence"` entry left in `opencode.jsonc` from
   pre-v2.0.6 installs.
3. Symlinks the plugin entry to
   `~/.config/opencode/plugins/opencode-rich-presence.js`.
   `install` probes `opencode --version` and links the matching
   entry (`src/plugin/index.js` for v1, `src/plugin/index.v2.js`
   for v2); when no OpenCode binary is found it asks which entry
   to link.

**v3:** Same as v2.x except step 3 no longer installs the
`@xhayper/discord-rpc` npm dependency. v3.5.0 and newer have zero
runtime dependencies: `src/plugin/index.v2.js` inlines the
`Plugin.define` identity helper that `@opencode/plugin` provides.
The v1 entry and the daemon stay dependency-free. On OpenCode V2,
step 3 creates a plugin directory
(`~/.config/opencode/plugins/opencode-rich-presence/`) with an
`index.js` server part shim and a `tui.js` TUI part shim (the
client heartbeat behind presence auto-clear), resolved by their root
file names. The shims are real files that re-export the parts from the
npm install; since OpenCode v2.2.0 the loader silently drops plugin
directories whose resolved entrypoint lies outside the directory after
symlink resolution, so symlinked parts would load nothing. OpenCode V1
keeps the single-file symlink, and legacy single-file V2 links are
migrated in place.

**Example: fresh install**

```
$ opencode-rpc install

opencode-rich-presence installer

Phase 1: local state collector + activity log (no Discord push yet).
Creating OpenCode config directory: /home/user/.config/opencode
Created /home/user/.config/opencode/discord-config.json


  Detected OpenCode v2 (opencode --version).
  Installed /home/user/.config/opencode/plugins/opencode-rich-presence (V2 server + TUI parts)
    server part: /home/user/.nvm/versions/node/v24/lib/node_modules/opencode-rich-presence/src/plugin/index.v2.js
    TUI part   : /home/user/.nvm/versions/node/v24/lib/node_modules/opencode-rich-presence/src/plugin/index.tui.js

Next steps:

1. Restart OpenCode. The plugin loads from the plugin directory under:
   ~/.config/opencode/plugins/
   (re-export shims pointing at the installed package entry files in your npm prefix).

Run `opencode-rpc info` anytime to check status.
```

---

## `opencode-rpc uninstall`

Removes plugin-generated files. Steps:

1. Removes runtime files (legacy lock, presence-state.txt, restart
   signal).
2. v3 Phase 1: also removes the activity log and any
   per-instance state files.
3. Removes the local plugin entry under `~/.config/opencode/plugins/`
   (the `opencode-rich-presence/` plugin directory on OpenCode V2, or
   the legacy single-file `opencode-rich-presence.js` symlink).
4. v2.x: removes `@xhayper/discord-rpc` from
   `~/.config/opencode/package.json` and re-runs `npm install` to
   prune from `node_modules`.
5. Asks before deleting `discord-config.json` (default N). Backup
   with timestamp suffix if user agrees.
6. Removes any stale `"opencode-rich-presence"` entry left in
   `opencode.jsonc` (or `.json`).

After this, run `npm uninstall -g opencode-rich-presence` to
remove the package globally.

```
$ opencode-rpc uninstall

opencode-rich-presence uninstaller

Cleaning up plugin-generated runtime files:
  removed /home/user/.config/opencode/.opencode-rich-presence.lock
  removed /home/user/.config/opencode/.discord-restart-request
  removed /home/user/.config/opencode/presence-state.txt
  removed /home/user/.config/opencode/presence-activity.log
  removed /home/user/.config/opencode/.opencode-rich-presence.pid
  removed /home/user/.config/opencode/.opencode-rich-presence.state.json
  removed /home/user/.config/opencode/.opencode-rich-presence.sock
  removed /home/user/.config/opencode/plugins/opencode-rich-presence

Delete /home/user/.config/opencode/discord-config.json? [y/N]   Kept. The file remains at /home/user/.config/opencode/discord-config.json.
  removed "opencode-rich-presence" entry from /home/user/.config/opencode/opencode.jsonc

Final cleanup (run manually if you want a full uninstall):
  npm uninstall -g opencode-rich-presence    (removes the CLI globally)

Done. Removed 6 plugin-generated file(s).
```

---

## `opencode-rpc restart`

Restarts the presence backend and starts a fresh activity log.

**v2.x:** Writes a restart signal and kills the worker subprocess.
The plugin respawns the worker within about 7 seconds and reconnects
to Discord. Does NOT touch Discord Desktop.

**v3 (Phase 2 daemon):** Kills the daemon (SIGTERM, then SIGKILL
after a short grace), clears the PID file and any stale socket, and
rotates the activity log (renames `presence-activity.log` to
`presence-activity.log.prev`, replacing any previous backup so only
one generation is kept) so the next session starts with a clean
history. The log also rotates automatically at 10 MB and prunes
lines older than 7 days (since v3.7.1). The next OpenCode `chat.message` spawns a fresh
daemon. Does NOT touch Discord Desktop.

```
$ opencode-rpc restart

opencode-rich-presence restart (Phase 2)

Sent SIGTERM to daemon (pid 12345)
Removed stale socket: /home/user/.config/opencode/.opencode-rich-presence.sock
Rotated activity log to /home/user/.config/opencode/presence-activity.log.prev

Next steps:
  1. The next OpenCode chat.message will spawn a fresh daemon.
  2. tail -f /home/user/.config/opencode/presence-activity.log to follow the next session.
  (Killed old daemon pid 12345; it will respawn on next firing.)
```

---

## `opencode-rpc on` / `opencode-rpc off`

Toggle Rich Presence without touching the daemon. `off` clears the
Discord activity and gates the push path; `on` resumes immediately.
Because the daemon (and its single Discord IPC connection) stays
alive, `on` does not pay the Discord reconnect cost. The intent is
persisted to `~/.config/opencode/.opencode-rich-presence.state.json`
so it survives a restart.

```
$ opencode-rpc off

Rich Presence: disabled

Daemon notified. Discord activity cleared.
The daemon stays alive so 'opencode-rpc on' resumes instantly.
```

```
$ opencode-rpc on

Rich Presence: enabled

Daemon notified. Presence resumes immediately.
```

If no daemon is running, the command still succeeds and persists
the intent; the next `chat.message` acts on it.

`on` also clears a leftover kill lock: if the daemon was stopped with
`kill`, `on` alone is enough for the next `chat.message` to spawn a
fresh daemon. Running `spawn` as well is optional and only warms the
Discord connection sooner.

---

## `opencode-rpc kill`

Stops the daemon permanently. Unlike `restart`, it does NOT come
back automatically: `kill` sets the `daemonStopped` flag so the
auto-spawn on `chat.message` is suppressed until `spawn` clears it.

Prompts for confirmation (default N) because killing the daemon
drops the Discord IPC connection, and reconnecting can hit
Discord's App-ID cooldown window.

```
$ opencode-rpc kill

WARNING: 'kill' permanently stops the daemon and drops the
Discord IPC connection. Only 'opencode-rpc spawn' can start
it again.

Possible issues after killing:
  - Discord may silently rate-limit reconnects (App-ID
    cooldown). Presence could fail to appear for up to a few
    minutes after spawn.
  - If Discord Desktop is in a bad state, you may need to
    restart it too.

Continue? [y/N]
```

---

## `opencode-rpc spawn`

Starts the daemon again after a `kill`. Clears the `daemonStopped`
flag, spawns the daemon subprocess, waits until a daemon reports
itself alive, and re-enables pushing.

```
$ opencode-rpc spawn

Daemon starting (pid 12345)...
Daemon is up. Presence resumes on the next chat.message.
```

If presence is disabled (`opencode-rpc off`), `spawn` refuses and
tells the user to run `on` first.

If a daemon is already running, `spawn` refuses (the daemon is a
singleton: a second one would take over the IPC address and steal
the running daemon's Discord IPC connection) and points at `restart`:

```
$ opencode-rpc spawn

Daemon is already running (pid 12345).
Nothing to do. Use 'opencode-rpc restart' if you need
to force a fresh daemon.
```

---

## `opencode-rpc update`

Upgrades the installed package. Five modes:

| Mode | What it does |
|------|--------------|
| default | Compare current version against latest stable release tag. If newer, install. |
| `--dev [BRANCH]` | Skip version check. Install latest commit on BRANCH. Defaults to `main`, which is currently v3.7.1. |
| `--stable` | Skip version check. Install latest stable release tag. |
| `--ref REF` | Install a specific git ref: tag, branch, or commit SHA. Supports any ref including short SHAs (`6664bfb`) and full SHAs (`6664bfb0ba316180fa08617dcb04ee1b59599e7f`). |
| `--repo OWNER/REPO` | Install from a fork instead of the upstream repo. Combine with `--dev`, `--stable`, or `--ref`. |

`--stable`, `--dev`, and `--ref` are mutually exclusive. Passing any
two exits with code 2 and a clear error message (POSIX Guideline 11).
`--ref` requires a value: `opencode-rpc update --ref` alone errors
out.

The `--ref` mode is the recommended way to install pre-release
branches like `redesign/v3-daemon`. Do NOT use the equivalent
`npm install -g <url>#<branch>` form: npm v11 has a bug installing
git deps with `#ref` for global packages that creates a partial
directory at `lib/node_modules/opencode-rich-presence/` (only `src/`,
no `package.json`, no `bin/`) and never creates the
`~/.nvm/.../bin/opencode-rpc` symlink. You would then see
`zsh: command not found: opencode-rpc` even though npm reported
"added 1 package".

Internally, all five modes clone the repo, check out the requested
ref (or fetch the latest commit for `--dev`), run `npm pack`, and
install the resulting local tarball via `npm install -g <path>.tgz`.
This avoids npm v11's git-dep symlink bug which produces broken
symlinks and `ENOTDIR` on subsequent installs.

The clone is a full clone (no `--depth=1`) so commit SHAs work
without special handling. `git checkout <ref>` handles branch names,
tag names, and SHAs (full or short) uniformly. Cleanup of the
previous install is deferred until AFTER the tarball is built, so a
failed fetch leaves the existing CLI intact instead of removing it.

**Example: stable update**

```
$ opencode-rpc update

opencode-rich-presence update

Current: v2.1.1
Latest:  v2.1.1
You are already on the latest stable release.
```

**Example: dev update (track a specific branch)**

```
$ opencode-rpc update --dev redesign/v3-daemon

opencode-rich-presence update (--dev redesign/v3-daemon)

Current: v3.6.7 (dev: e270133)
Latest:  471ce94 (latest commit on redesign/v3-daemon)
Installing dev build (471ce94)...

Cloning repo...
Checked out 471ce94.
Packaging...
Installed opencode-rich-presence@471ce94 (dev).

Restart OpenCode to load the new build.
```

`--dev` without a branch name defaults to `main`, which is
currently v3.7.1.

**Example: install a specific branch**

```
$ opencode-rpc update --ref redesign/v3-daemon

opencode-rich-presence update (--ref)

Current: v3.6.7 (stable)
Treating as channel=dev for version reporting.

Cloning repo...
Fetched redesign/v3-daemon.
Packaging...
Installed opencode-rich-presence@redesign/v3-daemon (dev).

Restart OpenCode to load the new build.
```

`--ref` works with any git ref the repo exposes: a tag
(`--ref v3.7.1`), a branch (`--ref redesign/v3-daemon`), a
short commit SHA (`--ref 6664bfb`), or a full commit SHA
(`--ref 6664bfb0ba316180fa08617dcb04ee1b59599e7f`). The channel
label written to the `.install-channel` marker is inferred from the
ref: refs matching a semver pattern are labelled `stable`, anything
else is `dev`. You can verify the channel with `opencode-rpc version`.

**Example: install from a fork**

```
$ opencode-rpc update --repo myname/opencode-rich-presence --ref my-branch

opencode-rich-presence update (--ref my-branch)
Source repo:    myname/opencode-rich-presence

Current: v3.6.7 (stable)
Treating as channel=dev for version reporting.

Cloning repo...
Checked out my-branch.
Packaging...
Installed opencode-rich-presence@myname/opencode-rich-presence@my-branch (dev).

Restart OpenCode to load the new build.
```

`--repo OWNER/REPO` switches the GitHub repo the install pulls from.
Combine with `--dev`, `--stable`, or `--ref` to pick a branch.
Format: `OWNER/REPO` (letters, digits, `.`, `_`, `-`).

---

## `opencode-rpc info`

Prints diagnostics. Sections:

- **Environment**: Platform, Node.js, executable path.
- **Paths**: OpenCode dir, config file, default state file, activity
  log, legacy lock, debug log.
- **Config**: Discord App ID (masked), image key, image text,
  currency, presence template customisation status.
- **Legacy lock** (v2.x artifact): PID, start time, age. Shown as
  informational only in v3 Phase 1 (the lock is no longer used).
- **OpenCode plugin**: installed form (V2 plugin directory or
  single-file symlink) and per-part status with re-export targets.
- **Per-instance state files** (v3 Phase 1): One entry per running
  OpenCode instance.
- **Activity log tail** (v3 Phase 1): Last 30 entries of the
  chronological activity log.

```
$ opencode-rpc info

opencode-rich-presence - diagnostics
==================================================

Environment
  Platform       : linux (linux)
  Node.js        : v24.13.1
  Exec           : /home/khip/.nvm/versions/node/v24.13.1/bin/node

Paths
  OpenCode dir   : /home/khip/.config/opencode
  Config         : /home/khip/.config/opencode/discord-config.json [exists]
  Default state  : /home/khip/.config/opencode/presence-state.txt [missing]
  Activity log   : /home/khip/.config/opencode/presence-activity.log [12.3 KB, tail 30 lines below]
  Legacy lock    : /home/khip/.config/opencode/.opencode-rich-presence.lock [absent]
  Debug log      : /tmp/opencode-rich-presence-debug.log [218.4 KB]

Config (discord-config.json)
  App ID         : 1512...6989
  Image key      : opencode-logo-too-rich-presence
  Image text     : (default)
  Currency       : $
  Custom template: yes

OpenCode plugin
  Path           : /home/khip/.config/opencode/plugins/opencode-rich-presence
  Installed      : yes (V2 plugin directory)
  Server part    : ok -> /home/khip/.nvm/versions/node/v24.13.1/lib/node_modules/opencode-rich-presence/src/plugin/index.v2.js
  TUI part       : ok -> /home/khip/.nvm/versions/node/v24.13.1/lib/node_modules/opencode-rich-presence/src/plugin/index.tui.js

Per-instance state files (2)
  presence-state-pid12345.txt  [1.8 KB, modified 2026-07-05T15:00:00.000Z]
  presence-state-pid23456.txt  [1.8 KB, modified 2026-07-05T15:01:00.000Z]

Activity log (last 30 entries)
--------------------------------------------------
  [2026-07-05 15:00:30.123] [pid 12345] [load] plugin loaded workdir=/home/user/project
  [2026-07-05 15:00:30.456] [pid 12345] [config] appId=1512803991300476989 key=opencode-logo-too-rich-presence currency=$
  [2026-07-05 15:00:30.789] [pid 12345] [event] chat.message sid=test_aaaaaa agent=build model=minimax-m3 mode=build
  [2026-07-05 15:00:30.790] [pid 12345] [state] sid=test_aaaaaa Waiting for command -> Working (chat.message)
  ... (26 more lines)
--------------------------------------------------
Full log: /home/khip/.config/opencode/presence-activity.log
```

---

## `opencode-rpc help` (alias `--help` / `-h`)

Same as the default help output (no arguments case).

---

## `opencode-rpc version` (alias `--version` / `-v`)

Same as the explicit version output.
