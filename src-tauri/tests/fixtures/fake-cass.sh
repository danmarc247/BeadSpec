#!/bin/sh
# Stands in for CASS, written from its public documentation only. It answers with the files in
# the .fake-cass folder of the folder it runs in: `<command>` is printed, and `<command>.error`
# is printed to stderr and ends the call with the code in `<command>.exit`. Each call is one
# line in `calls`, with the variables that keep CASS from updating anything automatically.
data="$PWD/.fake-cass"
printf 'refresh=%s|update=%s|prompt=%s|%s\n' "$CASS_AUTO_REFRESH" "$CASS_SKIP_UPDATE" \
  "$CODING_AGENT_SEARCH_NO_UPDATE_PROMPT" "$(printf '%s|' "$@" | tr '\n' ' ')" >> "$data/calls"

# Without a command, the real program opens its own window in the terminal and starts reading.
if [ $# -eq 0 ]; then echo "started without a command" >> "$data/calls"; exit 99; fi

name="${1#--}"
if [ -f "$data/$name.wait" ]; then
  cat "$data/$name.wait" >&2
  exec sleep 60
fi
# Holds the call until the test removes the file.
while [ -f "$data/$name.hold" ]; do sleep 0.02; done
if [ -f "$data/$name" ]; then cat "$data/$name"; fi
if [ -f "$data/$name.error" ]; then cat "$data/$name.error" >&2; fi
if [ -f "$data/$name.exit" ]; then exit "$(cat "$data/$name.exit")"; fi
