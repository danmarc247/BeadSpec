#!/bin/sh
# A bd that only knows its version and `init`. What `init` does is in the file "init" next to
# the link this was started through. A link is used because a script that was just written can
# still be open in another test, and then it cannot be started.
if [ "$1" = --version ]; then echo 'bd version 1.4.1'; exit 0; fi
. "$(dirname "$0")/init"
