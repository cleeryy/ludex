# Scoop manifest (prepared, not in a bucket)

`ludex.json` points at the real `v0.5.3` NSIS installer and its SHA-256 from
the release `SHA256SUMS`:

```json
{
  "version": "0.5.3",
  "url": "https://github.com/cleeryy/ludex/releases/download/v0.5.3/Ludex_0.5.3_x64-setup.exe",
  "hash": "bfc0b7f544dd74d86cb6a6508072319f1ff694b3fcfc242039f616636f42fef2"
}
```

**Status: prepared in-repo, not published.** There is no Scoop bucket for
Ludex, so `scoop install ludex` does not work. The manifest validates against
Scoop's `schema.json`, but it has not been run on Windows; it installs the NSIS
setup silently into the Scoop app directory (`/S /D=$dir`) and exposes
`Ludex.exe`. CI does not check this manifest.

## Try it locally (Windows)

```powershell
scoop install .\packaging\scoop\ludex.json
```

To publish it, create a Scoop bucket repository you control, commit
`ludex.json` to it, then add the bucket and install from it:

```powershell
scoop bucket add <bucket-name> https://github.com/<your-account>/<bucket-repo>
scoop install <bucket-name>/ludex
```

Only document that bucket once it exists; this repository does not ship one.

## Updating for a release

1. `version` becomes the new release version.
2. `url` follows
   `https://github.com/cleeryy/ludex/releases/download/v<version>/Ludex_<version>_x64-setup.exe`.
3. `hash` is that file's digest from the release `SHA256SUMS`.
4. Test `scoop install .\ludex.json` on Windows before publishing the bucket
   change.
