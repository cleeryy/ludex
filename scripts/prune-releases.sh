#!/usr/bin/env bash
# Prune old prereleases for a channel (docs/RELEASING.md).
#
#   scripts/prune-releases.sh                     # edge: keep the newest 10
#   scripts/prune-releases.sh --keep 5 --dry-run
#   scripts/prune-releases.sh --channel beta      # never prunes (versioned)
#
# Policy:
#   * edge  - per-build `vX.Y.Z-edge.N` prereleases, newest 10 kept;
#   * beta  - `vX.Y.Z-beta.N` / `vX.Y.Z-rc.N` are versioned, all kept;
#   * stable- `vX.Y.Z` releases are never deleted by anything in this script.
#
# A release is only ever deleted when the API says `prerelease: true` *and*
# `draft: false`. The release delete removes its tag (`--cleanup-tag`), so a
# pruned build cannot be resolved by a channel again.
#
# Requires `gh` with a token that can delete releases (contents: write).
set -euo pipefail

CHANNEL="edge"
KEEP=10
DRY_RUN=0

usage() {
	sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [ "$#" -gt 0 ]; do
	case "$1" in
		--channel)
			[ "$#" -ge 2 ] || {
				echo "error: --channel needs a value" >&2
				exit 2
			}
			CHANNEL="$2"
			shift 2
			;;
		--channel=*)
			CHANNEL="${1#*=}"
			shift
			;;
		--keep)
			[ "$#" -ge 2 ] || {
				echo "error: --keep needs a number" >&2
				exit 2
			}
			KEEP="$2"
			shift 2
			;;
		--keep=*)
			KEEP="${1#*=}"
			shift
			;;
		--dry-run)
			DRY_RUN=1
			shift
			;;
		--help | -h)
			usage
			exit 0
			;;
		*)
			echo "error: unknown argument: $1 (see --help)" >&2
			exit 2
			;;
	esac
done

case "$KEEP" in
	'' | *[!0-9]*)
		echo "error: --keep must be a positive integer (got '$KEEP')" >&2
		exit 2
		;;
esac
if [ "$KEEP" -lt 1 ]; then
	echo "error: --keep must be at least 1" >&2
	exit 2
fi

case "$CHANNEL" in
	edge) ;;
	beta | rc)
		# Versioned prereleases are the record of what was tested; never prune.
		echo "channel $CHANNEL: versioned prereleases are kept forever; nothing to prune"
		exit 0
		;;
	stable)
		echo "error: stable releases are never pruned by this script" >&2
		exit 2
		;;
	*)
		echo "error: --channel must be edge or beta (got '$CHANNEL')" >&2
		exit 2
		;;
esac

command -v gh >/dev/null 2>&1 || {
	echo "error: gh is required" >&2
	exit 1
}

REPO="${GH_REPO:-$(gh repo view --json nameWithOwner --jq '.nameWithOwner')}"

# One row per release: tag, created_at, prerelease, draft. Paginated: a busy
# repository can have far more than the first 100 releases. `created_at` is
# ISO-8601 UTC, so a plain string sort orders it correctly.
rows="$(
	gh api --paginate "repos/${REPO}/releases?per_page=100" \
		--jq '.[] | [.tag_name, .created_at, (.prerelease | tostring), (.draft | tostring)] | @tsv'
)"

# Newest first, then everything past --keep, restricted to per-build edge tags
# that the API reports as a published prerelease.
mapfile -t stale < <(
	printf '%s\n' "$rows" |
		awk -F '\t' -v keep="$KEEP" '
			$1 == "" { next }
			$3 != "true" || $4 != "false" { next }
			$1 !~ /-edge\.[0-9]+$/ { next }
			{ print $2 "\t" $1 }
		' |
		sort -t "$(printf '\t')" -k1,1r |
		tail -n +"$((KEEP + 1))" |
		cut -f2
)

if [ "${#stale[@]}" -eq 0 ]; then
	echo "channel $CHANNEL: ${KEEP} or fewer releases; nothing to prune"
	exit 0
fi

deleted=0
skipped=0
for tag in "${stale[@]}"; do
	[ -n "$tag" ] || continue
	# Re-check the policy against the live object, never against the list
	# alone: a tag that became stable between listing and deleting must survive.
	state="$(gh release view "$tag" --json isPrerelease,isDraft --jq '"\(.isPrerelease) \(.isDraft)"' 2>/dev/null || true)"
	if [ "$state" != "true false" ]; then
		echo "skip $tag: not a published prerelease ($state)" >&2
		skipped=$((skipped + 1))
		continue
	fi
	case "$tag" in
		*-edge.[0-9]*) ;;
		*)
			echo "skip $tag: not an edge prerelease" >&2
			skipped=$((skipped + 1))
			continue
			;;
	esac
	if [ "$DRY_RUN" -eq 1 ]; then
		echo "would delete $tag"
		continue
	fi
	if ! output="$(gh release delete "$tag" --yes --cleanup-tag 2>&1)"; then
		case "$output" in
			*[Nn]ot[[:space:]]found*)
				# Another prune (or an operator) got there first.
				echo "skip $tag: already deleted" >&2
				skipped=$((skipped + 1))
				continue
				;;
			*)
				echo "$output" >&2
				echo "error: could not delete $tag" >&2
				exit 1
				;;
		esac
	fi
	deleted=$((deleted + 1))
done

if [ "$DRY_RUN" -eq 1 ]; then
	echo "dry-run: ${#stale[@]} old $CHANNEL release(s) would be deleted, $skipped skipped"
else
	echo "pruned $deleted old $CHANNEL release(s), $skipped skipped (kept the newest $KEEP)"
fi
