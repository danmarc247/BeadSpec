#!/bin/sh
# Stands in for bd in unit tests. Answers come from files in <project>/.fake-bd and
# every call is logged there, so a test can count what the app really asked for.
data="$2/.fake-bd"
shift 2
if [ "$1" = --actor ]; then shift 2; fi
printf '%s\n' "$*" >> "$data/calls"

case "$1 $2" in
    'dep list') kind=edges ;;
    'config get') kind="config-$3" ;;
    'config set') echo "{\"value\":\"$4\"}" > "$data/config-$3" ; exit 0 ;;
    'events tail') kind=events ;;
    'vc status') kind=commit ;;
    *) kind=$1 ;;
esac

if [ -f "$data/$kind.delay" ]; then sleep "$(cat "$data/$kind.delay")"; fi
# What `show` answers after a command that failed half-way.
if [ -f "$data/$kind.failed-show" ]; then mv "$data/$kind.failed-show" "$data/show"; fi
if [ -f "$data/$kind.error" ]; then cat "$data/$kind.error" >&2; exit 1; fi

if [ "$kind" = events ]; then
    # Line N of the file is the record with seq N, as in a journal that never skips.
    tail -n "+$(($4 + 1))" "$data/events" | head -n "$6"
    exit 0
fi
# What `show` answers once this command has been carried out.
if [ -f "$data/$kind.then-show" ]; then mv "$data/$kind.then-show" "$data/show"; fi
if [ ! -f "$data/$kind" ]; then echo "fake bd has no answer for: $*" >&2; exit 1; fi
cat "$data/$kind"
# Its address is that of a server in the test. It runs until the app ends it.
if [ "$kind" = serve ]; then exec sleep 600; fi
