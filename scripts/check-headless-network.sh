#!/usr/bin/env bash
# Exercise real Linux server startup and local tool discovery, including descendants.
set -euo pipefail
program=$(realpath "${1:-src-tauri/target/debug/beadspec-server}")
work=$(mktemp -d)
cleanup() {
  if [ -f "$work/server.pid" ]; then
    kill "$(cat "$work/server.pid")" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
cd "$work"
export SHELL=/bin/sh HOME=$work XDG_CONFIG_HOME=$work/config XDG_DATA_HOME=$work/data
mkdir -p projects/example/openspec
# Keep logs private. Trace destinations only, never HTTP payloads.
strace -f -s 0 -o network -e trace=connect,sendto,sendmsg,sendmmsg \
  sh -c 'echo $$ >server.pid; exec "$@"' sh "$program" --projects-in "$work/projects" --port 0 --idle-timeout 60 >startup 2>diagnostics &
pid=$!
for _ in {1..100}; do
  if grep -q '^Session token:' startup; then break; fi
  sleep 0.1
done
url=$(awk '/server listening on/ {print $NF}' startup)
[[ $url =~ ^http://127\.0\.0\.1:[0-9]+$ ]]
awk '/^Session token:/ {print "Authorization: Bearer " $NF}' startup >header
for command in list_observed_projects list_installed_tools; do
  curl --noproxy '*' -fsS --max-time 30 -H @header -H 'Content-Type: application/json' \
    -d '{}' "$url/api/invoke/$command" | jq -e '.status == "ok" and (.data | type == "array")' >/dev/null
done
kill "$(cat server.pid)"
rm server.pid
wait "$pid"
if grep -E 'sa_family=AF_INET6?[,}]' network | grep -Ev 'inet_addr\("127\.|inet_pton\(AF_INET6, "::1"' >unexpected; then
  echo 'Unexpected outbound network activity during local project and tool discovery' >&2
  exit 1
fi
