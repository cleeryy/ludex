# Packaging

Packaging sources and channel manifests for the desktop client. The AUR
`ludex-bin` package is the only package built here; its PKGBUILD **has never
been published to aur.archlinux.org**. The release assets, the install scripts
and the container image are published by CI.

## Channel matrix

| Channel | Status | Artifact | Where it lives | To publish / update |
|---|---|---|---|---|
| GitHub Releases (stable) | **published** | AppImage, `.deb`, `.rpm`, `.dmg`, NSIS `.exe`, `install.sh`, `install.ps1`, `latest.json`, `SHA256SUMS` + `.sig`, server tarball | <https://github.com/cleeryy/ludex/releases> | `.github/workflows/release.yml` on a `vX.Y.Z` tag; every tagged release publishes all of them |
| AUR `ludex-bin` | **prepared in-repo, not published** | `PKGBUILD` + `.SRCINFO` repackaging the published AppImage | `packaging/aur/ludex-bin/` | `scripts/publish-aur.sh`; see *AUR* below |
| Docker / GHCR | **published** | `ghcr.io/cleeryy/ludex` image | GHCR, tags `latest`, `vX.Y.Z`, `X.Y` | `release.yml` `docker` job |
| Linux install script | **published** | `install.sh` release asset | GitHub Releases | `release.yml`, from the repository `install.sh` |
| Windows install script | **published** | `install.ps1` release asset | GitHub Releases | `release.yml`, from the repository `install.ps1` |
| winget `cleeryy.Ludex` | **prepared in-repo, not submitted** | 1.6 manifest set for the NSIS `.exe` | `packaging/winget/cleeryy.Ludex/0.5.3/` | Windows validation + PR to `microsoft/winget-pkgs`; see `packaging/winget/README.md` |
| Scoop | **prepared in-repo, not in a bucket** | `ludex.json` for the NSIS `.exe` | `packaging/scoop/ludex.json` | a bucket repository must exist first; see `packaging/scoop/README.md` |
| Homebrew cask | **blocked** | none | — | blocked on a signed and notarised `.dmg`, not on packaging |
| apt / dnf repositories | **not published** | only the `.deb` and `.rpm` release files | GitHub Releases | no PPA, Copr or distro repository exists; users install the downloaded file |
| Flatpak | **not packaged** | none | — | no manifest exists; docs only mention Flatpak paths for detection |

`ludex-bin` is a `-bin` package on purpose: the client is a Tauri shell over
WebKitGTK, and a source build would drag a full Rust + Node toolchain onto every
user's machine for a large download that is already published.

## What `ludex-bin` installs

| Path | Content |
|---|---|
| `/opt/ludex/ludex.AppImage` | the published `Ludex_<version>_amd64.AppImage` |
| `/usr/bin/ludex` | wrapper: `exec /opt/ludex/ludex.AppImage --appimage-extract-and-run "$@"` |
| `/usr/share/applications/ludex.desktop` | launcher entry (`Exec=ludex`, `Icon=ludex`) |
| `/usr/share/icons/hicolor/512x512/apps/ludex.png` | icon, from the repository at the pinned tag |

`--appimage-extract-and-run` is not a preference: Arch ships no FUSE 2, so the
AppImage runtime has to unpack itself instead of mounting. No scriptlet exists,
so nothing runs `sudo`, and `pacman -Rns ludex-bin` (once the package is
published) removes exactly the four paths above — the user data in
`~/.local/share/cloud.cleeryy.ludex` and the installed games are untouched. The
Wayland session entry in `packaging/sessions/ludex-console.desktop` is embedded
in the desktop binary and copied by Settings → Console; it is not part of the
package. See [`docs/CONSOLE-SESSION.md`](../docs/CONSOLE-SESSION.md).

## AUR `ludex-bin`

**Not on the AUR yet.** The AUR RPC returns no `ludex-bin` package, so
`yay -S ludex-bin` has nothing to install. The PKGBUILD in this repository is
the package; it becomes real only after the first push to
`ssh://aur@aur.archlinux.org/ludex-bin.git`.

### One-time first publish

1. Create an AUR account: <https://aur.archlinux.org/register/>.
2. Log in at <https://aur.archlinux.org/login/>, add your SSH public key in
   **My Account → SSH Public Key**, and confirm it:
   `ssh aur@aur.archlinux.org` must answer
   `Hi <user>! You've successfully authenticated ...`.
3. Run the publisher from the repository root:

   ```sh
   scripts/publish-aur.sh --version 0.5.3 --dry-run   # checks only
   scripts/publish-aur.sh --version 0.5.3
   ```

   The first push creates the package under the authenticated account. There is
   no separate "create package" step on the AUR web UI.

4. Check <https://aur.archlinux.org/packages/ludex-bin> (it exists only after
   the first push) and install it with `yay -S ludex-bin`.

The script needs `makepkg` and refuses to run as root; run it on Arch/CachyOS
(or in an `archlinux:latest` container with `base-devel`, `git`, `nodejs`,
`curl` and `openssh` installed, as a regular user) with your AUR key loaded. It
regenerates `.SRCINFO`, verifies the digest against the release `SHA256SUMS`,
refuses uncommitted packaging changes, a package owned by another AUR account,
and a republish of an already published version. It is a no-op when the AUR
already has the same files.

### Update flow on each release

The digest only exists after the GitHub release is published, so this runs
**after** the tag:

1. Set `pkgver=<new version>` and `pkgrel=1` in the PKGBUILD.
2. Copy the AppImage digest from the release, never from memory:

   ```sh
   gh release download "v$VERSION" --repo cleeryy/ludex --pattern SHA256SUMS --dir /tmp
   grep "Ludex_${VERSION}_amd64.AppImage" /tmp/SHA256SUMS
   ```

3. Replace the first `sha256sums` entry. Refresh the icon digest too: the second
   source is `raw.githubusercontent.com/.../v<pkgver>/.../icon.png`, so the URL
   moves with the tag.

   ```sh
   curl -fsSL "https://raw.githubusercontent.com/cleeryy/ludex/v$VERSION/apps/desktop/src-tauri/icons/icon.png" \
     | sha256sum
   ```

4. Regenerate and check:

   ```sh
   (cd packaging/aur/ludex-bin && makepkg --printsrcinfo > .SRCINFO)
   node scripts/check-packaging.mjs --latest
   ```

5. Commit both files (`chore(packaging): ludex-bin $VERSION`) and publish:

   ```sh
   scripts/publish-aur.sh --version "$VERSION"
   ```

### Checking a change

```sh
node scripts/check-packaging.mjs --offline   # PKGBUILD ↔ .SRCINFO, no network
node scripts/check-packaging.mjs --latest    # digest + pkgver vs the latest release
```

The online pass reads `SHA256SUMS` for the tag the PKGBUILD pins (`v<pkgver>`) and
`--latest` also fails when the PKGBUILD still pins an older release. CI runs
both, shellchecks `scripts/publish-aur.sh`, and builds the package in
`archlinux:latest` —
[`.github/workflows/packaging.yml`](../.github/workflows/packaging.yml).

To build the package by hand (no Arch host required):

```sh
docker run --rm -it -v "$PWD/packaging/aur/ludex-bin:/pkg:ro" archlinux:latest bash
# in the container
pacman -Syu --noconfirm base-devel
useradd -m builder && cp -a /pkg /home/builder/pkg && chown -R builder /home/builder/pkg
su builder -c 'cd ~/pkg && makepkg -si --noconfirm'
```

### Accepted namcap findings

| Finding | Why |
|---|---|
| `E: ELF files outside of a valid path ('opt/')` | the AppImage lives in `/opt/ludex`, the layout #277 asks for; namcap cannot introspect it |
| `W: Dependency included, but may not be needed (webkit2gtk-4.1, gtk3, libayatana-appindicator)` | the AppImage shell loads WebKitGTK, GTK and the tray library from the host stack |
| `W: Referenced library 'sh' is an uninstalled dependency` | the `/usr/bin/ludex` wrapper is a POSIX shell script |

The CI job fails on any other `E:` line.

### Release-page copies

`release.yml` also attaches `ludex-bin.PKGBUILD` and `ludex-bin.SRCINFO` to every
release, copied from the tree at tag time. Because a release's digest cannot
exist before it is built, that copy cannot pin the release it is attached to; it
pins an older one. Treat the AUR package and this directory as the current
package; do not install the PKGBUILD from a release page expecting it to match
that release.

## Not shipped

- **`ludex-edge-bin`**: optional variant of the `edge` prerelease. Not prepared.
- **Source package**: explicitly out of scope (#277) — hours of Tauri build per
  user.
- **Homebrew cask**: blocked on the macOS signing/notarisation work (see
  [`docs/INSTALL.md`](../docs/INSTALL.md)).
