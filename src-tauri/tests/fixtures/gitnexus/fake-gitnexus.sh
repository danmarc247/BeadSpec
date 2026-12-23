#!/bin/sh
# Stands in for the gitnexus CLI in Rust tests. It runs in the repository, logs
# its arguments and replays the answers a test placed in .fake/:
#   <command>.<n>.out|err|code  for the n-th call of a command, else
#   <command>.out|err|code      for every call
# .fake/<command>.wait makes the command wait until that file is removed.
fake="$PWD/.fake"
command="$1"
{
  printf '%s\n' "$@"
  printf -- '--end--\n'
} >> "$fake/args"
printf '%s\n' "$GITNEXUS_NO_UPDATE_NOTIFIER" > "$fake/no-update-notifier"

echo x >> "$fake/$command.calls"
call=$(($(wc -l < "$fake/$command.calls")))
answer="$fake/$command.$call"
[ -e "$answer.out" ] || [ -e "$answer.err" ] || answer="$fake/$command"

while [ -e "$fake/$command.wait" ]; do sleep 0.05; done
printf '\n  GitNexus Fake (1.6.12)\n' >&2
[ -e "$answer.err" ] && cat "$answer.err" >&2
[ -e "$answer.out" ] && cat "$answer.out"
[ -e "$answer.code" ] && exit "$(cat "$answer.code")"
exit 0
