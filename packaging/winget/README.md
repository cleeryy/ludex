# winget manifest (prepared, not submitted)

A 1.6 manifest set for `cleeryy.Ludex`, built from the real `v0.5.3` release
asset and its `SHA256SUMS`:

```
packaging/winget/cleeryy.Ludex/0.5.3/
  cleeryy.Ludex.yaml                 version
  cleeryy.Ludex.locale.en-US.yaml    default locale
  cleeryy.Ludex.installer.yaml       NSIS x64 installer, per-user
```

**Status: prepared in-repo, not submitted to `microsoft/winget-pkgs`.** Nothing
here is installable with `winget install cleeryy.Ludex` yet. The three files
validate against the official 1.6 JSON schemas, but `winget validate` is a
Windows tool and has not run, and the installer is unsigned, so SmartScreen
warns on first launch.

## Validate and submit (on Windows)

```powershell
winget validate --manifest .\packaging\winget\cleeryy.Ludex\0.5.3
winget install --manifest .\packaging\winget\cleeryy.Ludex\0.5.3
```

Then open a pull request against <https://github.com/microsoft/winget-pkgs>
with the same folder under `manifests/c/cleeryy/Ludex/0.5.3/`, or use
`wingetcreate submit` from the same directory.

## Updating for a release

1. Copy the version folder to the new `PackageVersion`.
2. Update `PackageVersion` in all three files.
3. Point `InstallerUrl` at the new
   `https://github.com/cleeryy/ludex/releases/download/v<version>/Ludex_<version>_x64-setup.exe`
   and copy its digest from the release `SHA256SUMS` into `InstallerSha256`.
4. Update `ReleaseNotesUrl`.
5. Run `winget validate` on Windows before submitting the PR.

A stale manifest is not caught by CI: the `packaging` workflow only checks the
AUR PKGBUILD.
