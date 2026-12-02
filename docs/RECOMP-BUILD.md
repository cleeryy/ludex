# Recomp build: from the user's dump to a native port

Frozen design, v1 implemented for `cli` entries (2026-12-02). Companion to
[`RECOMP.md`](RECOMP.md), which defines `kind = "recomp"`, `game_sources` and the
prebuilt-release flow. This file freezes the other half: catalog entries whose
port is built or set up locally, and the `automation` field in
`crates/ludex-core/data/recomp-catalog.json`. **Entry** is one catalog row,
**dump** the user's file, **tool** the builder binary the v1 desktop expects to
already be installed.

## 0. v1 scope: drive an installed builder

v1 does **not** download, checksum-verify or install the builder. It drives a
builder that is already present on the user's machine, detected through
`toolchain.detect` in a user-configured path and then on `PATH` (or chosen by
the user when detection fails). Nothing in the v1 build flow fetches a URL.
Downloading and installing the builder is a later step; section 4 describes it
as future work, not as v1 behaviour.

## 1. Capability model

- `cli`: the project publishes a command-line tool with a support check and a
  build. Ludex may run it.
- `guide`: manual steps only. The project documents a flow but exposes no
  supported CLI; Ludex shows the guide and runs nothing.

| Entry | `automation` | Why |
|---|---|---|
| `longshot-oot-switch2` | `cli` | `check` and `build` CLI |
| `recompia-pokopia-switch2` | `guide` | GUI launcher, no `--check` |
| `xc2-ns2-recomp` | `guide` | launcher-only setup |
| the five N64 entries | `guide` | first-run asset extraction |

`cli` is a claim about upstream, enforced in the catalog: `validate()` rejects
an unknown value, a `cli` entry without both `toolchain.check` and
`toolchain.build`, and a `cli` entry without at least one `toolchain.detect`
binary name. Detection is therefore data, not desktop code: the desktop tries
each detected name in a user-configured folder, then on `PATH`. Schema version
stays `1`; both fields are additive, so an older reader that ignores them still
parses the file.

## 2. Only `cli` gets "Set up"

- `cli` entry, `supported` verdict → **Set up**, guide as a secondary link.
- `guide` entry or `differentBuild` verdict → **Open guide** only.

No simulated progress, no GUI automation, no "coming soon" button, no fallback
that drives a GUI; a `guide` entry may print the published check command.

## 3. Dump location

The builder runs on the user's machine and needs a local file path.

1. A file picker filtered by the entry platform (`.nup`, `.nx`,
   `.z64`/`.n64`/`.v64`).
2. `ludex_core::recomp` reads the file and shows its verdict as a hint; the
   project's own check is the authoritative gate.
3. If the same file lives in a server ROM root and the desktop runs on the same
   host (the `.../versions/{versionId}/local-path` route answers), the panel
   offers that path instead of a picker. It is the same file, not a copy.
4. A remote desktop copies the dump locally first, by hand.

The dump never leaves the machine: no upload, no server-side hash of the bytes,
no copy into the app data dir.

## 4. Tool acquisition (later step; not v1)

v1 stops at "the builder must already be installed". This section describes the
download step that a later version may add; it is **not** part of the v1 code
path. Until then a missing tool is reported as missing, with its detected names
and the configured-path/PATH search, and the build refuses to start.

- Resolve the tool through the release API of `project.host`/`project.repo`,
  at the tag the entry pins. No mirror, no third-party index, no URL from a note.
- Before downloading, show asset name, host, size, licence and whether a
  `SHA256SUMS` is published.
- A published checksum mismatch aborts before execution; the tool never spawns.
- Without a checksum file, say so and require explicit confirmation; the tag pin
  is then the only integrity claim.
- Show the exact argv before running. Output goes to `build.log` in the entry
  folder and streams to the panel; the exit code decides success.
- Cancel kills the process tree and removes partial download and staging; an
  interrupted run is cleaned on next start.

## 5. Output and registration

- Build root: `<app data>/recomp/<entry-id>/<game-id>/`. v1 creates it and
  writes into it directly; a failed build leaves a partial folder the user can
  inspect or delete. The staged-then-renamed swap belongs to the rebuild path
  in section 6. On Linux the app data dir is
  `~/.local/share/cloud.cleeryy.ludex`.
- `<game-id>` is the server game id of the scanned dump; a dump outside every
  server root uses a stable negative local id, the rule launcher imports use.
- The result is a desktop install: `source = 'recomp'`, `version_id = 0`, the
  produced binary as `executable`/`launch_uri`, the pinned tool tag as `version`.
- Launch runs the binary from its folder; a `cli` build is self-contained.
- `installed_games` is keyed by `game_id`, so registration only happens when the
  game has no other install row; the flow refuses instead of overwriting.
- Uninstall deletes the entry folder only; the game, catalog and dump stay.

## 6. Updates

v1 is manual: no auto-update, no background rebuild.

- "Set up" on an existing entry offers a rebuild; it writes a new folder and
  swaps it in after a successful build, so a failed rebuild leaves the working
  port intact.
- The entry pins the tool tag (`toolchain.tag`, added with this flow); the
  install records it, so a later catalog update can report "built from an older
  tag" and offer the rebuild. Upstream launchers self-update; Ludex does not use
  them, and a downloaded tool stays pinned by tag and checksum.

## 7. Recompia stays a guide

Recompia has no check-only path: its gate is `--set-up --dump=...`, which unpacks
about 7 GB and then verifies five ExeFS SHA-256 values plus the romfs file count
and size. That is a build, not a check, and it is GUI-driven. Until upstream
documents a headless check with exit codes, the entry is `guide`; the five
hashes and the romfs figures are shown as verification fingerprints.

## 8. Security rules

- argv arrays everywhere; no shell, no `sh -c`, no interpolation of a user path
  into a command string.
- No elevation: no `sudo`, no UAC prompt, no service or PATH change.
- Network only to `project.host` (release API and asset host); no telemetry, no
  third-party download.
- Archive extraction, when the tool ships as one, rejects absolute paths, `..`,
  symlinks and Windows device names, and caps entry count and uncompressed size.
- Disk: show the headroom from `toolchain.requirements` plus the measured build
  size, refuse to start below it, stop a build past the per-entry cap.

## 9. Relation to RECOMP.md

`RECOMP.md` is the repo-linking flow: the user supplies `owner/repo`, the server
stores `game_sources` and a `game_versions` row per tag. The catalog flow needs
neither: the catalog is compiled into the desktop and the dump is already a
scanned game. Both write the same `installed_games` shape, with `version_id = 0`
here. The three branch points in `RECOMP.md` still apply, `source = 'recomp'`
being the third ownership branch.
