#!/usr/bin/env bash
# Publish packaging/aur/ludex-bin to the AUR from CI (release.yml `aur` job).
#
# scripts/publish-aur.sh is the manual flow: it checks a PKGBUILD that was
# already bumped by hand. This script owns the bump instead. A released AppImage
# only has a digest once `publish` has attached SHA256SUMS to the stable
# release, so the release job runs this after `publish`:
#
#   1. read Ludex_<ver>_amd64.AppImage from the release SHA256SUMS
#   2. copy packaging/aur/ludex-bin to a temp dir, set pkgver/pkgrel and the
#      AppImage (and icon) digests, regenerate .SRCINFO with makepkg
#   3. clone ssh://aur@aur.archlinux.org/ludex-bin.git with a deploy key
#      (AUR_SSH_PRIVATE_KEY), commit "upgpkg: ludex-bin <ver>-1" and push
#   4. refresh packaging/aur/ludex-bin/{PKGBUILD,.SRCINFO} in the working tree
#      so the workflow can commit them back to main
#
# It refuses prerelease tags, a missing release, a digest that is not in
# SHA256SUMS and an AUR package owned by another account (the push is rejected
# and explained). Re-running it for a published version is a no-op (exit 0).
#
# Usage:
#   TAG=v0.6.0 AUR_SSH_PRIVATE_KEY="$(cat ~/.ssh/aur)" scripts/ci-publish-aur.sh
#   TAG=v0.6.0 scripts/ci-publish-aur.sh --dry-run
#   scripts/ci-publish-aur.sh --tag v0.6.0
#
# makepkg is required to regenerate .SRCINFO and refuses to run as root. The
# release job runs this script as an unprivileged user in archlinux:latest
# (base-devel, git, curl, openssh); the message printed when makepkg is missing
# repeats that container recipe. See docs/RELEASING.md, "Post-release packaging
# (AUR)".
#
# Test seams (unset in production): AUR_GIT_URL, AUR_SHA256SUMS_URL and
# AUR_ICON_URL point the clone, the checksum download and the icon at a local
# fixture. --dry-run never pushes, commits or writes the working tree.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
PKGDIR="$ROOT/packaging/aur/ludex-bin"
PKGNAME="ludex-bin"
REPO="cleeryy/ludex"
MAINTAINER_NAME="cleeryy"
MAINTAINER_EMAIL="clery.arqueferradou@gmail.com"
# The public half of the AUR_SSH_PRIVATE_KEY secret. It must be registered on
# the AUR account by its owner; until then the job fails with this line.
AUR_PUBLIC_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINVNdEzUM+6GU9KQVQWopBBefBI7YdeO8pf674T3YFSJ ludex-ci-aur"

dry_run=0
tag="${TAG:-}"

usage() {
  cat <<'EOF'
Publish packaging/aur/ludex-bin to the AUR from CI (release.yml `aur` job).

Usage:
  TAG=v0.6.0 AUR_SSH_PRIVATE_KEY="$(cat key)" scripts/ci-publish-aur.sh
  TAG=v0.6.0 scripts/ci-publish-aur.sh --dry-run
  scripts/ci-publish-aur.sh --tag v0.6.0 [--dry-run]

  --tag vX.Y.Z    stable release to publish (default: $TAG)
  --dry-run       run every check, clone and prepare the commit; push nothing
  -h, --help      this help

Environment:
  TAG                    release tag, e.g. v0.6.0
  AUR_SSH_PRIVATE_KEY    contents of the ed25519 deploy key for the AUR
                         (secret AUR_SSH_PRIVATE_KEY in release.yml)

makepkg (base-devel) is required; run it in the release container:

  docker run --rm -v "$PWD:/src" -e TAG -e AUR_SSH_PRIVATE_KEY archlinux:latest \
    bash -euo pipefail -c '
      pacman -Syu --noconfirm --needed base-devel git curl openssh >/dev/null
      useradd -m builder
      mkdir -p /home/builder/repo/scripts /home/builder/repo/packaging/aur/ludex-bin
      cp /src/scripts/ci-publish-aur.sh /home/builder/repo/scripts/
      cp -a /src/packaging/aur/ludex-bin/. /home/builder/repo/packaging/aur/ludex-bin/
      chown -R builder /home/builder/repo
      su builder -c "cd /home/builder/repo && TAG=$TAG scripts/ci-publish-aur.sh"
      cp -a /home/builder/repo/packaging/aur/ludex-bin/. /src/packaging/aur/ludex-bin/
    '

Only stable vX.Y.Z tags are published: beta, rc and edge builds never reach
Arch users.
EOF
}

die() {
  printf 'ci-publish-aur: %s\n' "$*" >&2
  exit 1
}

note() {
  printf '  %s\n' "$*"
}

warn() {
  printf 'ci-publish-aur: warning: %s\n' "$*" >&2
}

need() {
  command -v "$1" >/dev/null 2>&1 || die "$2"
}

# Printed on every path where the AUR refuses the deploy key. The sentence and
# the key are the whole instruction: the owner adds it in My Account.
auth_hint() {
  # shellcheck disable=SC2016  # the backticks are the literal wording, not markup
  printf 'add the public key `%s` to the AUR account.\n' "$AUR_PUBLIC_KEY" >&2
  printf 'AUR account -> My Account -> SSH Public Key (https://aur.archlinux.org/account/).\n' >&2
}

makepkg_hint() {
  cat >&2 <<'EOF'
ci-publish-aur: makepkg is required to regenerate .SRCINFO and it refuses to
run as root. The release job runs this script as an unprivileged user in the
archlinux:latest container; reproduce it with:

  docker run --rm -v "$PWD:/src" -e TAG -e AUR_SSH_PRIVATE_KEY archlinux:latest \
    bash -euo pipefail -c '
      pacman -Syu --noconfirm --needed base-devel git curl openssh >/dev/null
      useradd -m builder
      mkdir -p /home/builder/repo/scripts /home/builder/repo/packaging/aur/ludex-bin
      cp /src/scripts/ci-publish-aur.sh /home/builder/repo/scripts/
      cp -a /src/packaging/aur/ludex-bin/. /home/builder/repo/packaging/aur/ludex-bin/
      chown -R builder /home/builder/repo
      su builder -c "cd /home/builder/repo && TAG=$TAG scripts/ci-publish-aur.sh"
      cp -a /home/builder/repo/packaging/aur/ludex-bin/. /src/packaging/aur/ludex-bin/
    '
EOF
}

while (( $# > 0 )); do
  case "$1" in
    --tag)
      (( $# >= 2 )) || die "--tag needs a value"
      tag="$2"
      shift
      ;;
    --dry-run)
      dry_run=1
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

[[ -n "$tag" ]] || die "set TAG=vX.Y.Z (or pass --tag vX.Y.Z)"
case "$tag" in
  *-beta.* | *-rc.* | *-edge.*)
    die "refusing $tag: the AUR package only tracks stable vX.Y.Z releases; a beta, rc or edge build must never reach Arch users"
    ;;
esac
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "TAG must be vX.Y.Z (got '$tag')"
version="${tag#v}"
appimage="Ludex_${version}_amd64.AppImage"

[[ -f "$PKGDIR/PKGBUILD" ]] || die "missing $PKGDIR/PKGBUILD"
[[ -f "$PKGDIR/.SRCINFO" ]] || die "missing $PKGDIR/.SRCINFO"

need git "git is required"
need curl "curl is required (SHA256SUMS and the icon)"
if ! command -v makepkg >/dev/null 2>&1; then
  makepkg_hint
  exit 1
fi
if (( EUID == 0 )); then
  makepkg_hint
  die "makepkg refuses to run as root"
fi

tmp="$(mktemp -d "${TMPDIR:-/tmp}/ci-publish-aur.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/pkg"

committed_pkgver="$(sed -n 's/^pkgver=//p' "$PKGDIR/PKGBUILD" | head -n 1)"
note "publishing $PKGNAME $version-1 (committed PKGBUILD pins ${committed_pkgver:-nothing})"

# --- release SHA256SUMS ------------------------------------------------------
sums_url="${AUR_SHA256SUMS_URL:-https://github.com/$REPO/releases/download/$tag/SHA256SUMS}"
sums_file="$tmp/SHA256SUMS"
if [[ -f "$sums_url" ]]; then
  cp "$sums_url" "$sums_file"
elif ! curl -fsSL --retry 3 --retry-delay 5 --max-time 60 -o "$sums_file" "$sums_url"; then
  die "could not download $sums_url; the release must be published before the AUR package is bumped"
fi

read -r appimage_count appimage_digest <<<"$(awk -v target="$appimage" '
  { sub(/\r$/, "") }
  NF >= 2 {
    name = $2
    sub(/\r$/, "", name)
    sub(/^\*/, "", name)
    if (name == target) {
      count++
      digest = tolower($1)
    }
  }
  END { printf "%d %s\n", count, digest }
' "$sums_file")"
(( appimage_count == 1 )) || die "$sums_url lists $appimage $appimage_count time(s), expected exactly one"
[[ "$appimage_digest" =~ ^[0-9a-f]{64}$ ]] || die "$sums_url has an invalid digest for $appimage (got '$appimage_digest')"
note "$appimage sha256 $appimage_digest"

# The icon source moves with the tag (raw/v<pkgver>/...): refresh its digest too
# or makepkg would refuse the source after a pkgver bump.
icon_url="${AUR_ICON_URL:-https://raw.githubusercontent.com/$REPO/$tag/apps/desktop/src-tauri/icons/icon.png}"
icon_digest=""
if [[ -f "$icon_url" ]]; then
  icon_digest="$(sha256sum "$icon_url" | awk '{print $1}')"
else
  icon_digest="$(curl -fsSL --retry 3 --retry-delay 5 --max-time 60 "$icon_url" | sha256sum | awk '{print $1}')" || icon_digest=""
fi
if [[ ! "$icon_digest" =~ ^[0-9a-f]{64}$ ]]; then
  if (( dry_run )); then
    # An empty digest leaves the committed icon entry untouched.
    warn "could not fetch $icon_url; keeping the committed icon digest"
    icon_digest=""
  else
    die "could not fetch the icon at $icon_url; every source needs its exact digest"
  fi
fi

# --- patch PKGBUILD and regenerate .SRCINFO ----------------------------------
AUR_VERSION="$version" \
  AUR_APPIMAGE="$appimage" \
  AUR_APPIMAGE_DIGEST="$appimage_digest" \
  AUR_ICON_DIGEST="$icon_digest" \
  awk '
    BEGIN { insrc = 0; insums = 0; srcidx = -1; sumidx = -1; appimage_index = -1; icon_index = -1 }
    /^pkgver=/ { print "pkgver=" ENVIRON["AUR_VERSION"]; next }
    /^pkgrel=/ { print "pkgrel=1"; next }
    /^source=\(/ { insrc = 1; print; next }
    insrc && /^\)/ { insrc = 0; print; next }
    insrc {
      line = $0
      gsub(/^[[:space:]]+/, "", line)
      gsub(/[[:space:]]+$/, "", line)
      if (line != "") {
        srcidx++
        entry = line
        gsub(/^["\047]|["\047]$/, "", entry)
        if (index(entry, "::") > 0) name = substr(entry, 1, index(entry, "::") - 1)
        else { name = entry; sub(/^.*\//, "", name) }
        # The PKGBUILD keeps `Ludex_${pkgver}_amd64.AppImage` literal.
        gsub(/\$\{pkgver\}|\$pkgver/, ENVIRON["AUR_VERSION"], name)
        if (name == ENVIRON["AUR_APPIMAGE"]) appimage_index = srcidx
        if (name == "ludex.png") icon_index = srcidx
      }
      print
      next
    }
    /^sha256sums=\(/ { insums = 1; print; next }
    insums && /^\)/ { insums = 0; print; next }
    insums {
      line = $0
      gsub(/^[[:space:]]+/, "", line)
      gsub(/[[:space:]]+$/, "", line)
      if (line != "") {
        sumidx++
        digest = ""
        if (sumidx == appimage_index) digest = ENVIRON["AUR_APPIMAGE_DIGEST"]
        else if (sumidx == icon_index && ENVIRON["AUR_ICON_DIGEST"] != "") digest = ENVIRON["AUR_ICON_DIGEST"]
        if (digest != "") {
          match($0, /^[[:space:]]*/)
          printf "%s\047%s\047\n", substr($0, 1, RLENGTH), digest
          next
        }
      }
      print
      next
    }
    { print }
    END { if (appimage_index < 0) exit 3 }
  ' "$PKGDIR/PKGBUILD" > "$tmp/pkg/PKGBUILD" \
  || die "the PKGBUILD has no source entry for $appimage"

grep -qx "pkgver=$version" "$tmp/pkg/PKGBUILD" || die "could not set pkgver=$version in the PKGBUILD"
grep -Fq "$appimage_digest" "$tmp/pkg/PKGBUILD" || die "could not set the AppImage digest in the PKGBUILD"

if ! (cd "$tmp/pkg" && makepkg --printsrcinfo > "$tmp/pkg/.SRCINFO"); then
  die "makepkg --printsrcinfo failed on the patched PKGBUILD"
fi
grep -Eq "^[[:space:]]*pkgver = $version$" "$tmp/pkg/.SRCINFO" || die "the regenerated .SRCINFO does not carry pkgver $version"
grep -Fq "sha256sums = $appimage_digest" "$tmp/pkg/.SRCINFO" || die "the regenerated .SRCINFO does not carry the AppImage digest"

# --- AUR clone ---------------------------------------------------------------
aur_git="${AUR_GIT_URL:-ssh://aur@aur.archlinux.org/${PKGNAME}.git}"
aur_host=""
if [[ "$aur_git" =~ ^ssh://([^/]+)/ ]]; then
  authority="${BASH_REMATCH[1]}"
  aur_host="${authority##*@}"
  aur_host="${aur_host%%:*}"
fi

if [[ -n "$aur_host" ]]; then
  key="${AUR_SSH_PRIVATE_KEY:-}"
  if [[ -z "$key" ]]; then
    if (( dry_run )); then
      warn "AUR_SSH_PRIVATE_KEY is not set: the dry run clones anonymously and never pushes"
      GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=15"
      export GIT_SSH_COMMAND
    else
      die "AUR_SSH_PRIVATE_KEY is not set; release.yml passes the AUR_SSH_PRIVATE_KEY secret (docs/RELEASING.md)"
    fi
  else
    key_file="$tmp/aur_key"
    (umask 077; printf '%s' "$key" > "$key_file")
    chmod 600 "$key_file"
    [[ "$(head -c 35 "$key_file")" == "-----BEGIN OPENSSH PRIVATE KEY-----" ]] \
      || die "AUR_SSH_PRIVATE_KEY does not hold an OpenSSH private key"
    [[ "$(tail -c 1 "$key_file" | od -An -tx1 | tr -d ' \n')" == "0a" ]] || printf '\n' >> "$key_file"
    known_hosts="$tmp/known_hosts"
    ssh-keyscan -T 15 -t rsa,ed25519 "$aur_host" > "$known_hosts" 2>/dev/null || true
    [[ -s "$known_hosts" ]] || die "ssh-keyscan could not read the host key of $aur_host"
    ssh_args=(-i "$key_file" -o IdentitiesOnly=yes -o BatchMode=yes \
      -o UserKnownHostsFile="$known_hosts" -o StrictHostKeyChecking=yes -o ConnectTimeout=15)
    printf -v GIT_SSH_COMMAND 'ssh %s' "${ssh_args[*]}"
    export GIT_SSH_COMMAND

    if [[ "$aur_host" == "aur.archlinux.org" ]] && (( ! dry_run )); then
      note "checking the AUR deploy key"
      set +e
      greeting="$(ssh "${ssh_args[@]}" "aur@$aur_host" true 2>&1)"
      status=$?
      set -e
      if (( status != 0 )) || ! grep -Eq "successfully authenticated|^Hi [^!]+!" <<<"$greeting"; then
        printf '%s\n' "$greeting" >&2
        auth_hint
        exit 1
      fi
      aur_user="$(sed -n 's/^Hi \([^!]*\)!.*/\1/p' <<<"$greeting" | head -n 1)"
      note "authenticated to the AUR as ${aur_user:-an unknown account}"
    fi
  fi
fi

aur_dir="$tmp/aur"
clone_err="$tmp/clone.err"
if git clone --quiet "$aur_git" "$aur_dir" 2>"$clone_err"; then
  note "cloned $aur_git"
else
  clone_out="$(<"$clone_err")"
  if grep -Eqi 'permission denied|publickey' <<<"$clone_out"; then
    printf '%s\n' "$clone_out" >&2
    auth_hint
    exit 1
  fi
  if grep -Eqi 'does not appear to be a git repository|repository not found|does not exist|not found' <<<"$clone_out"; then
    note "$aur_git does not exist yet; the first push creates $PKGNAME"
    mkdir -p "$aur_dir"
    git -C "$aur_dir" init --quiet
    git -C "$aur_dir" remote add origin "$aur_git"
  else
    printf '%s\n' "$clone_out" >&2
    die "git clone $aur_git failed"
  fi
fi

# --- idempotence -------------------------------------------------------------
remote_pkgver=""
remote_digest=""
if [[ -f "$aur_dir/.SRCINFO" ]]; then
  remote_pkgver="$(sed -n 's/^[[:space:]]*pkgver = //p' "$aur_dir/.SRCINFO" | head -n 1)"
  remote_digest="$(sed -n 's/^[[:space:]]*sha256sums = //p' "$aur_dir/.SRCINFO" | head -n 1)"
fi

sync_tree() {
  if (( dry_run )); then
    return 0
  fi
  if cmp -s "$tmp/pkg/PKGBUILD" "$PKGDIR/PKGBUILD" && cmp -s "$tmp/pkg/.SRCINFO" "$PKGDIR/.SRCINFO"; then
    return 0
  fi
  cp "$tmp/pkg/PKGBUILD" "$PKGDIR/PKGBUILD"
  cp "$tmp/pkg/.SRCINFO" "$PKGDIR/.SRCINFO"
  note "refreshed packaging/aur/ludex-bin/{PKGBUILD,.SRCINFO} for $tag; commit them"
}

if [[ "$remote_pkgver" == "$version" && "$remote_digest" == "$appimage_digest" ]]; then
  note "the AUR already publishes $PKGNAME $version-1 with the same AppImage digest; nothing to push"
  sync_tree
  exit 0
fi

cp "$tmp/pkg/PKGBUILD" "$aur_dir/PKGBUILD"
cp "$tmp/pkg/.SRCINFO" "$aur_dir/.SRCINFO"
if [[ -z "$(git -C "$aur_dir" status --porcelain)" ]]; then
  note "the AUR already carries identical files; nothing to push"
  sync_tree
  exit 0
fi

if (( dry_run )); then
  note "PKGBUILD pkgver ${committed_pkgver:-?} -> $version; AppImage sha256 $appimage_digest"
  diff -u "$PKGDIR/PKGBUILD" "$tmp/pkg/PKGBUILD" || true
  cat <<EOF

dry-run: nothing was committed or pushed. A real run would:
  1. commit "upgpkg: $PKGNAME $version-1" as $MAINTAINER_NAME <$MAINTAINER_EMAIL>
  2. push HEAD:master to $aur_git (no force)
  3. refresh packaging/aur/ludex-bin/{PKGBUILD,.SRCINFO} in the working tree
EOF
  exit 0
fi

# --- commit and push ---------------------------------------------------------
git -C "$aur_dir" add -- PKGBUILD .SRCINFO
git -C "$aur_dir" -c user.name="$MAINTAINER_NAME" -c user.email="$MAINTAINER_EMAIL" \
  commit --quiet -m "upgpkg: $PKGNAME $version-1"

set +e
push_out="$(git -C "$aur_dir" push --quiet origin HEAD:master 2>&1)"
status=$?
set -e
if (( status != 0 )); then
  printf '%s\n' "$push_out" >&2
  if grep -Eqi 'permission denied|publickey' <<<"$push_out"; then
    auth_hint
    exit 1
  fi
  if grep -qi 'denied' <<<"$push_out"; then
    die "the AUR refused the push: $PKGNAME may be owned by another account (https://aur.archlinux.org/packages/$PKGNAME)"
  fi
  die "the push was rejected; the AUR history may have diverged (a push is never forced)"
fi

note "published $PKGNAME $version-1: https://aur.archlinux.org/packages/$PKGNAME"
sync_tree
