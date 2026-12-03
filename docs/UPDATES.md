# Application self-update, by install kind (#312)

Ludex updates itself from the channel manifest (`latest.json`). How an update is
installed depends on **how the running binary was installed**, which the updater
now decides at update time instead of trusting the bundle type compiled into the
binary.

| Install kind | How it is detected | Who installs the update |
|---|---|---|
| dpkg / rpm / pacman package | `dpkg-query -S`, `rpm -qf` or `pacman -Qo` names a package that owns the executable **or the AppImage it runs from** | the package manager. The update center swaps the one-click button for the exact command (`sudo apt install --only-upgrade …`, `sudo dnf upgrade …`, or `sudo pacman -Syu …` with the AUR helper form); a pacman-owned install is refused before any download. Ludex never replaces a package-owned file, AppImage or not |
| AppImage | `$APPIMAGE` is set and no package owns the file | `tauri-plugin-updater` replaces the running AppImage |
| System-owned | a `/opt`, `/usr` or `/usr/local` executable no package owns, in a folder this account cannot write (hand-extracted PKGBUILD, manual copy) | nobody automatically: Ludex downloads and verifies the release, keeps it at `{appDataDir}/updates/ludex-<version>`, and the error names the exact `sudo install -m755 <kept> <path>` command. The update center shows the same `sudo install` command for the downloaded release instead of a button. Nothing is replaced |
| Portable ELF | none of the above and the folder is writable (a hand-placed binary, an extracted rpm/deb payload, `install.sh --deb` where the package record was lost) | Ludex itself, see below |
| Windows NSIS/MSI, macOS bundle | the platform | `tauri-plugin-updater` |

The precedence is: **package owner**, then **AppImage**, then **system-owned**,
then **portable**. The package database is consulted about the AppImage's real
path, so the AUR `ludex-bin` layout (`/opt/ludex/ludex.AppImage`, run with
`--appimage-extract-and-run`) resolves to `pacman` and the update center shows
the `sudo pacman -Syu ludex-bin` block instead of offering a replace of a
root-owned file. An AppImage no package owns keeps the one-click plugin path,
and a non-writable system file is never attempted.

The detection lives in `apps/desktop/src-tauri/src/update/install_kind.rs` and is
logged at the start of every install attempt (`install kind detected`, with the
executable, the owning package, whether the system folder was writable and the
`install.sh` record). `UpdateStatus.install` carries the same decision to the
update center: `kind`, `package`, `target`, `owner`, `command` and
`alternateCommands`.

`install.sh`'s record (`~/.local/share/ludex/install.json`) is a hint, never an
authority: it resolves the real file behind a wrapper or a symlink and is
ignored when it names another prefix or when the package database disagrees.

## Channels

The updater checks one channel at a time; the choice is persisted in desktop
settings (`updateChannel`) and shown in the update center together with the
endpoint that was queried.

| Channel | What it follows | Tag scheme | How it is resolved |
|---|---|---|---|
| `stable` | the newest normal release | `vX.Y.Z` | `/releases/latest/download/latest.json` (GitHub only answers for non-prerelease releases) |
| `early` | the newest green `main` build | `vX.Y.Z-edge.<run_number>` | GitHub API `/releases?per_page=30`: newest `prerelease: true` whose tag ends in `-edge.N`, then that release's `latest.json` |
| beta / RC | the newest beta or RC | `vX.Y.Z-beta.N`, `vX.Y.Z-rc.N` | GitHub API, newest `prerelease: true` tag ending in `-beta.N` or `-rc.N` (used by the installers and `ludex-update`, not by the desktop channel switch) |

Rules that matter to the app:

- **Nothing is a rolling tag any more.** Every build is its own release, so an
  installed early build can always name the exact release page it came from
  (`releaseUrl` → `/releases/tag/v<version>`).
- **A failed lookup is reported, not hidden.** When the release list cannot be
  read, or no `-edge.N` release exists yet, the check fails with that reason;
  it never silently falls back to stable (which would downgrade an early
  install) or to a stale tag.
- **Prereleases never reach stable clients.** `/releases/latest` ignores every
  prerelease, so a beta/RC or edge build cannot be offered to a stable install
  unless the user switches channels.
- **Pruning is bounded.** Only the oldest `-edge.N` prereleases are deleted
  (newest 10 kept); beta/RC releases are versioned and kept, stable releases
  are never deleted. An installed build keeps working after its release is
  pruned; it simply cannot re-download that exact version.
- **Switching back to stable does not downgrade the index.** A newer desktop
  database is refused with a recovery path (see
  [`RELEASING.md`](RELEASING.md#desktop-database-schema-across-channels)).

## The portable path

`apps/desktop/src-tauri/src/update/portable.rs`:

1. **Manifest.** `GET` the channel's `latest.json` (the same endpoint the check
   used) and take the `linux-x86_64-deb` entry. Both `stable` and `edge` publish
   it; a release without it is refused with the missing asset named. The `.deb`
   is used because it is always shipped and its `data.tar.gz` is readable
   without an extra archive dependency — an rpm payload is not extracted.
2. **Version.** The manifest's version becomes the installed version. A manifest
   that still points at the running version is refused.
3. **Download.** The artifact is streamed to memory with `update://progress`
   events (same payload as the plugin path). Query strings and userinfo never
   reach a log line.
4. **Signature.** The `.deb` is verified with the base64 minisign signature the
   manifest carries and the public key in `tauri.conf.json`
   (`plugins.updater.pubkey`) — the exact call `tauri-plugin-updater` makes
   (prehashed minisign, same key). A manifest without a signature is refused
   before anything is written.
5. **SHA-256.** The artifact digest is computed and logged (`sha256=<hex>`) so an
   artifact can be compared with `SHA256SUMS` after the fact. It is not the
   trust anchor: the signature is. A SHA-256 mismatch against a signed list
   means the release page itself is wrong, not the download.
6. **Extract.** `usr/bin/ludex` is read from `data.tar` / `data.tar.gz` /
   `data.tar.zst` inside the `.deb`, then checked: non-empty, `\x7fELF`, 64-bit.
   The embedded `LUDEX_BUILD_COMMIT` marker is logged when present.
7. **Stage.** The verified binary is written to
   `{appDataDir}/updates/ludex-<version>` (0644 → 0755, fsynced) so a refused
   install can print a command that works. Older staged builds are removed.
8. **Replace, atomically.** A *system-owned* install never reaches this step:
   its policy is `Manual`, so the updater stages the verified binary and refuses
   right after step 7, with the command above.
   - probe the target folder by creating and deleting a probe file; a failure
     becomes the precise message below;
   - write `<target>.new-<pid>` next to the target, fsync it, `chmod 0755`;
   - rename `<target>` to `<target>.old` (this is the rollback point);
   - rename the temporary file to `<target>`, fsync the directory;
   - if the second rename fails, `<target>.old` is renamed back. A failure
     reports which of the three states it reached: untouched, rolled back, or
     backup kept (with the path).

   The running process keeps its own inode, so replacing the file under it is
   safe; the new binary is used on the next start. `install-state.json` records
   the version before the replace, so the next start's self-check (#186) still
   verifies that the version that runs is the one that was installed.
9. **Restart.** The command returns the usual `UpdateStatus` with
   `update://installed`; the update center offers **Restart Ludex** (the same
   button the AppImage flow uses). Nothing restarts silently.

### When the target is not writable, or belongs to the system

A root-owned `/opt/ludex/ludex` is not a generic failure. Two cases exist:

- **A package owns it.** `pacman -Qo /opt/ludex/ludex` names `ludex-bin`, so the
  install is *package-managed*: the update center shows the command instead of
  the button, and a direct install call is refused with the same hint before any
  download (pacman has no plugin install path; the compiled-in updater only ever
  runs dpkg or rpm).
- **No package owns it.** The file is a *system* install. The updater downloads
  and verifies the release, keeps it at
  `{appDataDir}/updates/ludex-<version>`, and never attempts the replace. The
  message names the file, its owner and mode, the folder, the cause, and the
  exact command:

```
Could not install the update. /opt/ludex/ludex is owned by root:root (mode 0755)
and /opt/ludex is not writable by this account: no package manages it, and
replacing a system file needs administrator rights. Nothing was replaced. The
verified update is kept at
/home/x/.local/share/cloud.cleeryy.ludex/updates/ludex-0.4.25; install it with:
  sudo install -m755 '/home/x/.local/share/cloud.cleeryy.ludex/updates/ludex-0.4.25' '/opt/ludex/ludex'
then start Ludex again.
```

The verified download stays on disk after the refusal: it is the file the
command installs, and it is the same signed binary the signature check approved.
The same message is produced by a plain writability failure (the folder changed
between detection and the replace), so the wording is shared.

In the update center, a system install replaces **Update now** with a block that
names the file and its owner, shows `sudo install -m755 <downloaded ludex>
<target>`, offers a Copy button and states that game files and saves are never
part of an app update. A package-managed install shows the same kind of block
with the package manager command.

The manual path, independent of the app:

```bash
curl -fsSL -o /tmp/ludex.deb \
  https://github.com/cleeryy/ludex/releases/latest/download/Ludex_0.4.26_amd64.deb
# verify SHA256SUMS + SHA256SUMS.sig first (docs/install/linux.md)
bsdtar -xOf /tmp/ludex.deb data.tar.gz | tar -xzO usr/bin/ludex > /tmp/ludex-new
sudo install -m755 /tmp/ludex-new /opt/ludex/ludex
```

### Arch and the AUR

On Arch-based systems the AUR package `ludex-bin` (`packaging/aur/ludex-bin`)
owns its files, so updates go through the package manager — including the
AppImage it installs at `/opt/ludex/ludex.AppImage`: the database is queried
about the AppImage's real path, so a package-owned AppImage never takes the
one-click replace path.

| Install | Update command |
|---|---|
| Arch / AUR `ludex-bin` | `sudo pacman -Syu ludex-bin`, or `yay -Syu ludex-bin` / `paru -Syu ludex-bin` from the AUR |
| any other pacman-built package | `sudo pacman -Syu <package>` |

The update center names the package, shows the command and a Copy button, and
states that game files and saves are never part of an app update. A pacman-owned
install is refused before the download, so the app never fetches 37 MB for an
install it cannot perform.

A hand-extracted binary in `/opt/ludex/ludex` that no package owns is the
*system* case above: Ludex keeps the verified download and asks for the
`sudo install -m755` command. `install.sh --dir` remains the user-writable
option where the in-app portable update needs no elevation.

### Rollback

- Nothing is renamed until the download verified and the new file was fsynced.
- The previous binary stays at `<target>.old` after a successful update. To go
  back: `sudo install -m755 '<target>.old' '<target>'`, then restart Ludex. The
  next update overwrites the backup.
- A failed second rename restores the backup automatically and the error says
  so; if even that fails the error names the backup path instead of claiming a
  clean state.

## Logs

The update attempt writes to `{appDataDir}/logs/ludex.log`
(`~/.local/share/cloud.cleeryy.ludex/logs/ludex.log`) and stderr:

```
INFO ludex_desktop_lib::update::install_kind: install kind detected kind=portable exe=/home/x/.local/bin/ludex package=none writable=n/a record=none
INFO ludex_desktop_lib::update::app: downloading the application update version=0.4.26 exe=/home/x/.local/bin/ludex install_kind=portable
INFO ludex_desktop_lib::update::portable: application update attempt kind=portable version=0.4.26 current=0.4.24 endpoint=https://github.com/cleeryy/ludex/releases/latest/download/latest.json target=/home/x/.local/bin/ludex
INFO ludex_desktop_lib::update::portable: portable update artifact downloaded bytes=36148840 sha256=…
INFO ludex_desktop_lib::update::portable: portable update binary replaced target=/home/x/.local/bin/ludex backup=/home/x/.local/bin/ludex.old commit=…
INFO ludex_desktop_lib::update::portable: application update installed kind=portable … signature=verified sha256=…
```

A failure logs one line with the stage and the reason, and the same reason is
what the UI shows:

```
WARN ludex_desktop_lib::update::portable: application update failed stage=writability attempt=… failure="Could not install the update. /opt/ludex/ludex is owned by root:root (mode 0755) …"
```

Every URL is scrubbed (userinfo, query, fragment) and messages are collapsed to
one line before they are logged; signatures, keys and tokens are never logged.
The plugin path logs the raw updater error before mapping it, so a
`Failed to install package` in the log always comes with the install kind and
the executable it applied to.

## What is intentionally not changed

- The Tauri updater signing flow: same key, same `latest.json`, same `.sig`
  files, same `plugins.updater.pubkey`. The portable path reuses them.
- The release pipeline: no new asset, no new manifest entry. The `.deb` already
  published is the update payload.
- Windows and macOS installs keep the plugin's own installers.
