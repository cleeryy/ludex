#!/bin/sh
# Fake longshot-builder used by the recomp module tests (src/recomp.rs).
#
# It never builds anything and never touches the network: it prints its argv
# one argument per line so a test can assert the exact argv, writes one stderr
# line, and exits 1 when an argument contains "rejected" so the refusal path is
# testable without the real tool. `sleep` is a mode of its own so a test can
# exercise cancellation with a child that would otherwise run for 30 s.

if [ "$1" = "sleep" ]; then
  echo "sleeping"
  # `exec` keeps the sleeping process at the child PID the test kills, so the
  # inherited stdout pipe closes immediately on cancellation.
  exec sleep 30
fi

for argument in "$@"; do
  printf '%s\n' "$argument"
done
printf 'fake builder diagnostic\n' >&2

case "$*" in
  *rejected*) exit 1 ;;
esac

exit 0
