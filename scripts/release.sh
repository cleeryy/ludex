#!/usr/bin/env bash
# Cut a release: bump, changelog, commit, tag, push.
#
# Usage:
#   scripts/release.sh                  # next patch (0.2.0 -> 0.2.1)
#   scripts/release.sh minor            # 0.2.0 -> 0.3.0
#   scripts/release.sh 0.2.6            # explicit version
#   scripts/release.sh --beta           # 0.5.4-beta.1, then .2, .3, ...
#   scripts/release.sh 0.6.0 --beta     # 0.6.0-beta.1
#   scripts/release.sh --rc             # 0.5.4-rc.1, then .2, ...
#   scripts/release.sh patch --dry-run  # show what would happen
#   scripts/release.sh patch --no-push  # commit and tag locally only
#
# Stable releases move the CHANGELOG [Unreleased] body under the new version.
# Beta and RC releases leave CHANGELOG.md untouched (the notes are cut at the
# stable release); release.yml publishes the tag as a GitHub prerelease, so
# `--channel stable` installers keep resolving the last stable release.
#
# The tag push triggers .github/workflows/release.yml (E2E gate, server
# binaries, desktop bundles, GHCR image). Run it from a clean main that has
# already been pushed; the script refuses a dirty tree by default.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"

DRY_RUN=0
PUSH=1
KIND="stable"
KIND_GIVEN=""
TARGET=""
for arg in "$@"; do
  case "$arg" in
    --beta | --rc)
      wanted="${arg#--}"
      if [ -n "$KIND_GIVEN" ] && [ "$KIND" != "$wanted" ]; then
        echo "error: pass either --beta or --rc, not both" >&2
        exit 2
      fi
      KIND="$wanted"
      KIND_GIVEN=1
      ;;
    --dry-run) DRY_RUN=1 ;;
    --no-push) PUSH=0 ;;
    -*) echo "error: unknown option $arg" >&2; exit 2 ;;
    *) TARGET="$arg" ;;
  esac
done

current="$(python3 - <<'PY'
import re
text = open("Cargo.toml", encoding="utf-8").read()
match = re.search(r'\[workspace\.package\][^\[]*?\nversion = "([^"]+)"', text, re.S)
if not match:
    raise SystemExit("error: [workspace.package].version not found")
print(match.group(1))
PY
)"

# The base version is X.Y.Z, with any prerelease/build suffix removed.
base_of() {
  python3 - "$1" <<'PY'
import sys
value = sys.argv[1].split("+")[0].split("-")[0]
parts = value.split(".")
if len(parts) != 3 or not all(part.isdigit() for part in parts):
    raise SystemExit(f"error: not a semver base version: {sys.argv[1]!r}")
print(".".join(parts))
PY
}

bump_base() {
  python3 - "$1" "$2" <<'PY'
import sys
current, kind = sys.argv[1], sys.argv[2]
parts = [int(p) for p in current.split(".")]
if kind == "patch":
    parts[2] += 1
elif kind == "minor":
    parts[1] += 1
    parts[2] = 0
elif kind == "major":
    parts[0] += 1
    parts[1] = parts[2] = 0
print(".".join(str(p) for p in parts))
PY
}

if [ "$KIND" != "stable" ]; then
  # Pre-release: X.Y.Z-<kind>.N, N continuing from the existing tags. A current
  # prerelease continues its own base (0.5.4-beta.2 -> 0.5.4-beta.3); a stable
  # version starts the next patch (0.5.3 -> 0.5.4-beta.1).
  case "$TARGET" in
    '')
      case "$current" in
        *-*) base="$(base_of "$current")" ;;
        *) base="$(bump_base "$(base_of "$current")" patch)" ;;
      esac
      ;;
    patch | minor | major)
      base="$(bump_base "$(base_of "$current")" "$TARGET")"
      ;;
    *)
      base="$(base_of "$TARGET")"
      ;;
  esac
  next="$(git tag --list "v${base}-${KIND}.*" | awk -F. -v prefix="v${base}-${KIND}." '
    index($0, prefix) == 1 {
      n = substr($0, length(prefix) + 1)
      if (n ~ /^[0-9]+$/ && n + 0 > best) best = n + 0
    }
    END { print best + 0 }')"
  target="${base}-${KIND}.$((next + 1))"
else
  if [ -z "$TARGET" ] || [ "$TARGET" = "patch" ] || [ "$TARGET" = "minor" ] || [ "$TARGET" = "major" ]; then
    case "$current" in
      # Promoting an RC (or a beta) to stable keeps the same X.Y.Z.
      *-*) target="$(base_of "$current")" ;;
      *) target="$(bump_base "$(base_of "$current")" "${TARGET:-patch}")" ;;
    esac
  else
    target="$TARGET"
  fi
  if [ "$target" = "$current" ]; then
    echo "error: $target is already the current version" >&2
    exit 2
  fi
  case "$target" in
    *-*)
      echo "error: $target is a prerelease version; pass --beta or --rc" >&2
      exit 2
      ;;
  esac
fi

if [ "$DRY_RUN" -eq 1 ]; then
  if [ "$KIND" = "stable" ]; then
    echo "would release v$target (current $current)"
    echo "  scripts/bump-version.sh $target"
    echo "  move CHANGELOG [Unreleased] under [$target]"
  else
    echo "would cut the $KIND prerelease v$target (current $current)"
    echo "  scripts/bump-version.sh $target"
    echo "  CHANGELOG.md untouched (prerelease)"
  fi
  echo "  refresh Cargo.lock + pnpm-lock.yaml"
  echo "  git commit -m \"chore(release): v$target\""
  echo "  git tag -a v$target -m \"Ludex v$target\""
  [ "$PUSH" -eq 1 ] && echo "  git push origin main refs/tags/v$target" || echo "  (not pushed)"
  exit 0
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "error: the working tree is dirty; commit or stash first" >&2
  git status --short >&2
  exit 2
fi

branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" != "main" ]; then
  echo "error: release from main, not $branch" >&2
  exit 2
fi

if git rev-parse -q --verify "refs/tags/v$target" >/dev/null; then
  echo "error: tag v$target already exists" >&2
  exit 2
fi

"$ROOT/scripts/bump-version.sh" "$target" >/dev/null
echo "version -> $target"

# A prerelease is not a changelog event: its notes are the [Unreleased] body
# that release-notes.sh reads from the tag, and the stable release is what
# moves that body into a versioned section.
if [ "$KIND" = "stable" ]; then
  python3 - "$target" <<'PY'
import datetime
import sys

version = sys.argv[1]
today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
path = "CHANGELOG.md"
text = open(path, encoding="utf-8").read()
if f"## [{version}]" in text:
    raise SystemExit(f"error: CHANGELOG already has {version}")
marker = "## [Unreleased]\n"
if marker not in text:
    raise SystemExit("error: CHANGELOG has no [Unreleased] heading")
heading = f"## [{version}] - {today}\n"
section_start = text.index(marker)
# The release notes are the current Unreleased body up to the next heading.
rest = text[section_start + len(marker):]
next_heading = rest.find("\n## ")
body = rest if next_heading == -1 else rest[:next_heading]
tail = "" if next_heading == -1 else rest[next_heading:]
if not body.strip():
    raise SystemExit("error: CHANGELOG Unreleased section is empty")
# Move the notes out of Unreleased (never duplicate them): the next batch
# starts from an empty Unreleased section.
text = text[:section_start] + marker + "\n" + heading + body.rstrip() + "\n" + tail
open(path, "w", encoding="utf-8").write(text)
print(f"changelog -> {version}")
PY
else
  echo "changelog -> unchanged ($KIND prerelease)"
fi

# Refresh lockfiles so the workspace packages carry the new version.
cargo update --workspace --offline >/dev/null
(cd apps/desktop/src-tauri && cargo update --offline >/dev/null)
pnpm install --lockfile-only >/dev/null 2>&1 || true

git add Cargo.toml Cargo.lock apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock \
  apps/desktop/src-tauri/tauri.conf.json package.json apps/web/package.json \
  apps/desktop/package.json e2e/package.json pnpm-lock.yaml CHANGELOG.md
git commit -q -m "chore(release): v$target"
git tag -a "v$target" -m "Ludex v$target"
echo "committed and tagged v$target"

if [ "$PUSH" -eq 1 ]; then
  git push -q origin main
  git push -q origin "refs/tags/v$target"
  echo "pushed main and v$target (release workflow started)"
fi
