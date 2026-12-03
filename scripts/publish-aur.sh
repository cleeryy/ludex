#!/usr/bin/env bash
# Publish packaging/aur/ludex-bin to the AUR (package: ludex-bin).
#
# The PKGBUILD repackages the published AppImage, so publishing is only safe
# after the release it pins exists and its digest matches the release
# SHA256SUMS. This script checks that, regenerates .SRCINFO with makepkg,
# clones the AUR repository and pushes one commit.
#
# One-time setup:
#   1. create an account: https://aur.archlinux.org/register/
#   2. add your SSH public key in My Account -> SSH Public Key
#   3. confirm the key works: ssh aur@aur.archlinux.org
#      It answers "Hi <user>! You've successfully authenticated ...".
#
# Usage:
#   scripts/publish-aur.sh [--version X.Y.Z] [--dry-run] [--force]
#
#   --version X.Y.Z  release being published; must equal pkgver in the PKGBUILD
#   --dry-run        run the local checks and print the remote steps, publish nothing
#   --force          allow a force-with-lease push if the AUR history diverged
#   -h, --help       this help
#
# It refuses a stale .SRCINFO, a pkgver that is not the requested release, a
# digest that does not match the release SHA256SUMS, an AUR package owned by
# another account, and a republish of an already published version. Running it
# again for an already published version is a no-op (exit 0).

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
PKGDIR="$ROOT/packaging/aur/ludex-bin"
PKGNAME="ludex-bin"
AUR_GIT="ssh://aur@aur.archlinux.org/${PKGNAME}.git"
AUR_RPC="https://aur.archlinux.org/rpc/v5/info?arg[]=${PKGNAME}"
AUR_SSH_OPTS=(-o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10)
printf -v GIT_SSH_COMMAND 'ssh %s' "${AUR_SSH_OPTS[*]}"
export GIT_SSH_COMMAND

dry_run=0
force=0
version=""

usage() {
  cat <<'EOF'
Publish packaging/aur/ludex-bin to the AUR (package: ludex-bin).

Usage:
  scripts/publish-aur.sh [--version X.Y.Z] [--dry-run] [--force]

  --version X.Y.Z  release being published; must equal pkgver in the PKGBUILD
  --dry-run        run the local checks and print the remote steps, publish nothing
  --force          allow a force-with-lease push if the AUR history diverged
  -h, --help       this help

One-time setup: an AUR account, its SSH public key registered, and
`ssh aur@aur.archlinux.org` answering with your username.
EOF
}

die() {
  printf 'publish-aur: %s\n' "$*" >&2
  exit 1
}

note() {
  printf '  %s\n' "$*"
}

warn() {
  printf 'publish-aur: warning: %s\n' "$*" >&2
}

need() {
  command -v "$1" >/dev/null 2>&1 || die "$2"
}

while (( $# > 0 )); do
  case "$1" in
    --dry-run)
      dry_run=1
      ;;
    --force)
      force=1
      ;;
    --version)
      (( $# >= 2 )) || die "--version needs a value"
      version="$2"
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      die "unknown option: $1 (see --help)"
      ;;
  esac
  shift
done

[[ -f "$PKGDIR/PKGBUILD" ]] || die "missing $PKGDIR/PKGBUILD"
[[ -f "$PKGDIR/.SRCINFO" ]] || die "missing $PKGDIR/.SRCINFO"

pkgver="$(sed -n 's/^pkgver=//p' "$PKGDIR/PKGBUILD" | head -n 1)"
pkgrel="$(sed -n 's/^pkgrel=//p' "$PKGDIR/PKGBUILD" | head -n 1)"
[[ "$pkgver" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "cannot read a stable pkgver from the PKGBUILD (got '$pkgver')"
[[ "$pkgrel" =~ ^[0-9]+$ ]] || die "cannot read an integer pkgrel from the PKGBUILD (got '$pkgrel')"

if [[ -z "$version" ]]; then
  version="$pkgver"
fi
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "--version must be X.Y.Z (got '$version')"
if [[ "$version" != "$pkgver" ]]; then
  die "the PKGBUILD pins $pkgver, not $version; bump pkgver and the digests for v$version first (packaging/README.md)"
fi

need git "git is required"
need node "node is required for scripts/check-packaging.mjs"
need curl "curl is required for the AUR ownership check"

git_name="$(git -C "$ROOT" config --get user.name || true)"
git_email="$(git -C "$ROOT" config --get user.email || true)"
if [[ -z "$git_name" || -z "$git_email" ]]; then
  if (( dry_run )); then
    warn "git user.name/user.email is not set; a real run would refuse"
  else
    die "set git user.name and user.email before publishing (git config --global user.name 'Your Name' / user.email 'you@example.com')"
  fi
fi

dirty="$(git -C "$ROOT" status --porcelain -- packaging/aur/ludex-bin || true)"
if [[ -n "$dirty" ]]; then
  if (( dry_run )); then
    warn "packaging/aur/ludex-bin has uncommitted changes; a real run would refuse"
  else
    die "packaging/aur/ludex-bin has uncommitted changes; commit them first"
  fi
fi

if (( ! dry_run )); then
  need makepkg "makepkg is required to regenerate .SRCINFO; install base-devel on Arch and run as your normal user"
  (( EUID != 0 )) || die "makepkg refuses to run as root; run this script as your normal user"
fi

tmp="$(mktemp -d "${TMPDIR:-/tmp}/publish-aur.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/src"
cp "$PKGDIR/PKGBUILD" "$tmp/src/PKGBUILD"
srcinfo="$tmp/.SRCINFO"

if command -v makepkg >/dev/null 2>&1 && (( EUID != 0 )); then
  (cd "$tmp/src" && makepkg --printsrcinfo > "$srcinfo")
  if ! diff -u "$PKGDIR/.SRCINFO" "$srcinfo"; then
    die ".SRCINFO is stale; run (cd packaging/aur/ludex-bin && makepkg --printsrcinfo > .SRCINFO), commit it, and rerun"
  fi
  note "makepkg --printsrcinfo reproduces the committed .SRCINFO"
else
  if (( dry_run )); then
    warn "makepkg is unavailable here; a real run refuses until .SRCINFO can be regenerated"
    cp "$PKGDIR/.SRCINFO" "$srcinfo"
  else
    die "makepkg is unavailable here; install base-devel on Arch and run as your normal user"
  fi
fi

note "checking $PKGNAME $version-$pkgrel against the v$version release"
node "$ROOT/scripts/check-packaging.mjs" --tag "v$version"

if (( dry_run )); then
  cat <<EOF

dry-run: nothing was published. A real run would:
  1. verify the AUR SSH key with: ssh ${AUR_SSH_OPTS[*]} aur@aur.archlinux.org
  2. require the authenticated account to own $PKGNAME (or claim it on first push)
  3. git clone $AUR_GIT into a temporary directory
  4. copy PKGBUILD and .SRCINFO
  5. commit "upgpkg: $PKGNAME $version-$pkgrel"
  6. push HEAD:master, without force unless the push is rejected
EOF
  exit 0
fi

note "checking the AUR SSH key"
set +e
greeting="$(ssh "${AUR_SSH_OPTS[@]}" aur@aur.archlinux.org true 2>&1)"
set -e
if ! grep -Eq "successfully authenticated|^Hi [^!]+!" <<<"$greeting"; then
  printf '%s\n' "$greeting" >&2
  die "the AUR SSH key is not configured; log in at https://aur.archlinux.org/, add your public key in My Account -> SSH Public Key, and test with: ssh aur@aur.archlinux.org"
fi
aur_user="$(sed -n 's/^Hi \([^!]*\)!.*/\1/p' <<<"$greeting" | head -n 1)"
if [[ -z "$aur_user" ]]; then
  printf '%s\n' "$greeting" >&2
  die "could not read the AUR username from the SSH greeting"
fi
note "authenticated to the AUR as $aur_user"

note "checking the AUR package record"
rpc="$(curl -fsS --max-time 20 "$AUR_RPC")" || die "could not query $AUR_RPC"
record="$(printf '%s' "$rpc" | node -e '
let data = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { data += chunk; });
process.stdin.on("end", () => {
  const json = JSON.parse(data);
  if (typeof json.resultcount !== "number" || !Array.isArray(json.results)) process.exit(1);
  const result = json.results[0];
  const maintainer = result && result.Maintainer ? result.Maintainer : "";
  const comaintainers = result && Array.isArray(result.CoMaintainers) ? result.CoMaintainers.join(",") : "";
  process.stdout.write(String(json.resultcount) + "|" + maintainer + "|" + comaintainers);
});
')" || die "could not parse the AUR RPC response for $PKGNAME"
aur_count="${record%%|*}"
rest="${record#*|}"
maintainer="${rest%%|*}"
comaintainers="${rest#*|}"
case "$aur_count" in
  0)
    note "$PKGNAME does not exist yet; the first push creates it under $aur_user"
    ;;
  1)
    if [[ -z "$maintainer" ]]; then
      die "$PKGNAME exists but is orphaned; adopt it at https://aur.archlinux.org/packages/$PKGNAME before pushing"
    fi
    if [[ "$maintainer" != "$aur_user" && ",${comaintainers}," != *",${aur_user},"* ]]; then
      die "$PKGNAME is maintained by $maintainer on the AUR; only that account can push"
    fi
    note "$PKGNAME is owned by $aur_user"
    ;;
  *)
    die "unexpected AUR RPC resultcount '$aur_count' for $PKGNAME"
    ;;
esac

note "cloning $AUR_GIT"
if ! git clone --quiet "$AUR_GIT" "$tmp/aur"; then
  die "git clone failed; check that $aur_user can read $PKGNAME and that the SSH key is loaded"
fi

remote_pkgver=""
remote_pkgrel=""
if [[ -f "$tmp/aur/PKGBUILD" ]]; then
  remote_pkgver="$(sed -n 's/^pkgver=//p' "$tmp/aur/PKGBUILD" | head -n 1)"
  remote_pkgrel="$(sed -n 's/^pkgrel=//p' "$tmp/aur/PKGBUILD" | head -n 1)"
fi

cp "$PKGDIR/PKGBUILD" "$tmp/aur/PKGBUILD"
cp "$srcinfo" "$tmp/aur/.SRCINFO"
cd "$tmp/aur"

if [[ -z "$(git status --porcelain)" ]]; then
  note "the AUR already carries $PKGNAME $version-$pkgrel with identical files; nothing to push"
  exit 0
fi

if [[ "$remote_pkgver" == "$version" && "$remote_pkgrel" == "$pkgrel" ]]; then
  die "the AUR already publishes $version-$pkgrel with different content; bump pkgrel (and regenerate .SRCINFO) instead of republishing"
fi

git add -- PKGBUILD .SRCINFO
git -c user.name="$git_name" -c user.email="$git_email" commit -m "upgpkg: $PKGNAME $version-$pkgrel"

if ! git push origin HEAD:master; then
  if (( force )); then
    warn "push rejected; retrying with --force-with-lease because --force was passed"
    git push --force-with-lease origin HEAD:master
  else
    die "the push was rejected; the AUR history may have diverged. Inspect it, then rerun with --force only if overwriting is intended"
  fi
fi

note "published $PKGNAME $version-$pkgrel"
printf '  https://aur.archlinux.org/packages/%s\n' "$PKGNAME"
