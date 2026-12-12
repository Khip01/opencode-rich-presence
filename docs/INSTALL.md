# Installation Guide

Detailed setup for `opencode-rich-presence` v3.7.1 and compatible v3.x
releases.

## Prerequisites

1. **Node.js 18+** (`node --version` to check). 20+ recommended.
2. **OpenCode CLI** (the `opencode` command on PATH, v1 or v2).
   `opencode-rpc install` detects the major version and links the
   matching plugin entry (`src/plugin/index.js` for v1,
   `src/plugin/index.v2.js` for v2). Desktop-only installs without
   the CLI on PATH are asked which entry to link. After install,
   fully restart OpenCode Desktop (its `opencode-cli` backend is
   long-lived and will not pick up the new entry until restarted).
3. **Discord Desktop** (required for v3 Phase 2 push; not required
   if you only want the activity-log diagnostic surface).

## Step 1: Install the package

> **Important**: do not install via `npm install -g <repo>#<ref>`
> for the initial install. npm v11 has a bug that breaks global
> git deps: the install appears to succeed but the `opencode-rpc`
> binary is missing (`zsh: command not found: opencode-rpc`),
> including after reboots. The bug is on npm's side and cannot be
> fixed from the package. Always install from a local tarball.
> See [`TROUBLESHOOTING.md`](./TROUBLESHOOTING.md#opencode-rpc-command-not-found-after-install)
> for the full story.

Pick one installation method.

### A. Quick install (Linux, macOS, and Windows via Git Bash / MSYS2 / Cygwin / WSL, recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh | bash
```

The script downloads the latest stable release tarball, installs it
via `npm install -g <tarball>`, and runs `opencode-rpc install` to
set up the local plugin and config. Pin to a specific version:

```bash
curl -fsSL https://raw.githubusercontent.com/Khip01/opencode-rich-presence/main/install.sh \
  | ORP_VERSION=v3.7.1 bash
```

If you do not have `curl`, replace it with `wget -qO- <url>` or
fetch the script manually and `bash ./install.sh`.

Windows users: the installer runs in bash. Open Git Bash (ships
with [Git for Windows](https://gitforwindows.org/)), MSYS2, or
Cygwin and run it from there. WSL users get Linux detection and
the standard install path. Pure cmd.exe / PowerShell users should
use the manual tarball install in path B.

### B. Manual install from a tarball (Linux, macOS, Windows)

1. Download the tarball from
   [GitHub Releases](https://github.com/Khip01/opencode-rich-presence/releases/latest).
   The tarball name is `opencode-rich-presence-v<version>.tgz`.
2. Install it:
   ```bash
   npm install -g ./opencode-rich-presence-v3.7.1.tgz
   ```
3. Continue with Step 2 below (`opencode-rpc install`).

### C. Upgrade with `opencode-rpc update` (requires prior install)

Once `opencode-rpc` is on your PATH (via path A or B), you can
upgrade without manually downloading a tarball:

```bash
opencode-rpc update                    # latest stable release tag
opencode-rpc update --ref v3.7.1       # pin to a specific tag
opencode-rpc update --dev main         # latest commit on main (developer)
opencode-rpc update --ref <branch>     # a feature branch you want to test
opencode-rpc update --repo fork/repo   # install from a fork instead
```

`update` clones the repo, runs `npm pack`, and installs the local
tarball via `npm install -g <tarball>`. This avoids the npm v11
git-dep bug because the install path is a real file, not a git
URL.

`--ref` accepts any git ref: branch name, tag, or commit SHA. Use
this for pre-release branches.

After upgrading an OpenCode v2 installation, restart the OpenCode service.
The V2 adapter preserves native `Thinking` and `Typing` states from being
overwritten by stale assistant history returned by context polling. It also
keeps the last known session visible when OpenCode reloads a location, so a
long-running idle window does not turn into an unresolved `? (?)` presence.

### Existing configs and new presence states

If you installed an earlier version, `opencode-rpc update` does not overwrite
your existing `~/.config/opencode/discord-config.json`. The older file remains
compatible: missing `Asking` and `Compaction` entries use the built-in
templates automatically, so no manual change is required just to use the new
states.

If you want to see and customize these entries in your local config, follow
the copy-and-paste instructions in [Customization: existing configs](./CUSTOMIZATION.md#existing-configs-add-asking-and-compaction).
Keep your existing templates and add the two new state entries inside
`presence.byState`. Back up the file first if it contains personal template
customizations.

Running `opencode-rpc install` may also offer to add the missing `Compaction`
entry to a compatible existing config. It preserves the other entries and
creates a timestamped backup before writing. The manual instructions cover
both `Asking` and `Compaction` and work regardless of whether the installer
offers that migration.

### D. From local source (for development of the plugin itself)

```bash
git clone https://github.com/Khip01/opencode-rich-presence.git
cd opencode-rich-presence
npm install
npm link
```

## Step 2: Create a Discord Application (optional)

The plugin ships with a verified App ID and asset key as defaults so
it works out-of-box. You only need your own if you want custom
branding.

If you want your own:

1. Go to https://discord.com/developers/applications.
2. Click **New Application**, give it a name (e.g., "OpenCode").
3. Copy the **Application ID**: this is your `discordAppId`.
4. (Optional) Go to **Rich Presence > Art Assets** and upload an image.
   Note the asset key.

The daemon pushes presence to Discord through the plugin, so the App ID
and asset key are used directly. (Pre-3.0 Phase 1 builds read them but
did not push.)

## Step 3: Run the installer

```bash
opencode-rpc install
```

The installer:

1. Creates `~/.config/opencode/discord-config.json` from the bundled
   example (only if missing, or after confirmation to overwrite). If an
   existing config is kept and is missing a newly supported state template,
   the installer offers to add only that template and creates a timestamped
   backup first.
2. Detects and offers to remove any stale `"opencode-rich-presence"`
   entry left in `opencode.jsonc` (or `.json`) by pre-v2.0.6 installs.
   The local plugin directory alone is sufficient; the entry would cause
   OpenCode to
   attempt an npm install on every startup, returning 404.
3. Installs the plugin under `~/.config/opencode/plugins/`:
   a `opencode-rich-presence/` directory with `index.js` (server part)
   and `tui.js` (TUI part, the client heartbeat) re-export shims on
   OpenCode V2, or the
   single-file `opencode-rich-presence.js` symlink on OpenCode V1.
   The V2 part shims are real files inside the directory that re-export
   the implementation from the npm install: since OpenCode v2.2.0 the
   loader silently drops plugin directories whose resolved entrypoint
   lies outside the directory after symlink resolution, so symlinked
   parts would load nothing.
   Package v2.x also
   installed `@xhayper/discord-rpc` under
   `~/.config/opencode/node_modules/`; v3 no longer installs that
   dependency. v3.5.0 and newer have zero runtime dependencies:
   the v2 plugin entry inlines the `Plugin.define` identity helper
   from `@opencode/plugin`. The v1 entry and the daemon stay
   dependency-free.

The local plugin files work around the fact that the package is not on
the npm registry: OpenCode loads the plugin directly from disk instead
of trying to fetch it via Bun and getting a 404.

If your config does not yet have a Discord App ID, the installer will
suggest editing it:

```bash
nano ~/.config/opencode/discord-config.json
```

## Step 4: Verify and restart OpenCode

```bash
opencode-rpc info
```

You should see `OpenCode plugin` with `Installed: yes (V2 plugin
directory)` and `Server part` / `TUI part` lines pointing at the
package entry files in your npm prefix (or `Installed: yes
(single-file symlink)` with a `Target:` on OpenCode V1). The
last 30 lines of the activity log appear at the bottom of the output.

After installing or upgrading the package, restart OpenCode so it
reloads the plugin module. For OpenCode v2 CLI, restart its background
service and verify the plugin:

```bash
opencode service restart
opencode api get /api/plugin
```

The local v2 plugin should report `opencode-rich-presence-v2` with
`state.status` `active`. For OpenCode v2 Desktop, quit the application
fully and let its long-lived `opencode-cli` backend restart. For
OpenCode v1, restart OpenCode normally. `opencode-rpc restart` only
restarts the Rich Presence daemon and does not reload OpenCode plugins.

Start OpenCode and check Discord. Your AI session should appear as
a rich presence within a few seconds. For a closer look at what the
plugin is doing (handy if Discord does not update):

```bash
tail -f ~/.config/opencode/presence-activity.log
```

```bash
opencode
```

## Updating

```bash
opencode-rpc update                  # upgrade to latest stable release (if newer)
opencode-rpc update --stable         # force install latest stable tag (switch off dev)
opencode-rpc update --dev            # upgrade to latest commit on main (developer)
opencode-rpc update --ref REF        # install a specific branch, tag, or commit SHA
```

Fetches the chosen ref from GitHub, then clones the repo, runs
`npm pack`, and installs the resulting local tarball via
`npm install -g <path>.tgz`. This avoids npm v11's git-dep symlink bug
(which produces broken symlinks at `lib/node_modules/opencode-rich-presence/`
and fails with `ENOTDIR` on subsequent installs). `--stable` skips
version comparison and always installs the latest tag, useful for
switching back from `--dev` mode. `--ref <REF>` is the recommended way
to install a pre-release branch (e.g. `--ref feature/some-branch`).
All four flags are mutually exclusive. Restart OpenCode afterwards.
For OpenCode v2 CLI, use `opencode service restart` after the package
upgrade so the service reloads the plugin.

## Uninstalling

```bash
opencode-rpc uninstall    # removes plugin-generated files + local plugin
npm uninstall -g opencode-rich-presence    # removes the package globally
```

The uninstaller automatically removes:

- Runtime files (legacy lock, presence-state.txt, restart signal)
- The activity log and any per-instance state files (v3 Phase 1+)
- Local plugin entry (the `opencode-rich-presence/` plugin directory,
  or the legacy `opencode-rich-presence.js` symlink) under
  `~/.config/opencode/plugins/`
- `@xhayper/discord-rpc` from `~/.config/opencode/package.json` and
  `node_modules` (v2.x only; v3 does not install that dependency)
- Any stale `"opencode-rich-presence"` entry left in
  `~/.config/opencode/opencode.jsonc` (or `.json`). Without this
  cleanup, OpenCode would attempt an npm install on every startup and
  return 404.

You will be asked before `discord-config.json` is deleted (default N),
with a timestamp-suffixed backup if you agree.

To complete uninstall, also remove the package itself with
`npm uninstall -g opencode-rich-presence`.

## Legacy migrations

Migration instructions for the old v1.x and v2.x releases are kept in
[`LEGACY-MIGRATIONS.md`](./LEGACY-MIGRATIONS.md). New installations do
not need this page.

## Troubleshooting

If something looks wrong after install:

1. Run `opencode-rpc info`. It shows the installed plugin form and
   part targets,
   the config (App ID masked), the daemon IPC/PID status, and
   the last 30 entries of the activity log.
2. For real-time monitoring: `tail -f
   ~/.config/opencode/presence-activity.log`. The log records the
   events the plugin sees, daemon messages, and every push whose
   rendered payload changed (unchanged periodic pushes are
   de-duplicated since v3.7.1). It is bounded: it rotates at 10 MB
   to a single `.prev` backup and prunes lines older than 7 days.
3. For the full diagnostic checklist and known root causes, see
   [`TROUBLESHOOTING.md`](./TROUBLESHOOTING.md).
