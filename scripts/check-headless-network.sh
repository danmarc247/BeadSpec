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
mkdir -p projects/example/openspec bin
# A known version proves that discovery actually started a child process.
cat >bin/gc <<'EOF'
#!/bin/sh
[ "$*" = 'version --json' ] || exit 1
echo '{"version":"1.2.345"}'
EOF
chmod +x bin/gc
export PATH="$work/bin:$PATH"
# Keep logs private. Trace destinations only, never HTTP payloads.
strace -f -s 0 -o network -e trace=accept,accept4,connect,sendto,sendmsg,sendmmsg \
  sh -c 'echo $$ >server.pid; exec "$@"' sh "$program" --projects-in "$work/projects" --port 0 --idle-timeout 60 >startup 2>diagnostics &
pid=$!
for _ in {1..100}; do
  if grep -q '^Session token:' startup; then break; fi
  sleep 0.1
done
url=$(awk '/server listening on/ {print $NF}' startup)
[[ $url =~ ^http://127\.0\.0\.1:[0-9]+$ ]]
awk '/^Session token:/ {print "Authorization: Bearer " $NF}' startup >header
invoke() {
  curl -q --noproxy '*' -fsS --max-time 30 -H @header -H 'Content-Type: application/json' \
    -d '{}' "$url/api/invoke/$1"
}
invoke list_observed_projects | jq -e --arg project "$work/projects/example" \
  '.status == "ok" and any(.data[]; . == $project)' >/dev/null
invoke list_installed_tools | jq -e \
  '.status == "ok" and any(.data[]; .id == "gc" and .version == "1.2.345")' >/dev/null
kill "$(cat server.pid)"
rm server.pid
wait "$pid"
# A missing or unreadable trace must never pass as an offline run.
grep -q 'inet_addr("127.0.0.1")' network || { echo 'No loopback activity in network trace' >&2; exit 1; }
# Check each destination individually, including multiple messages per sendmmsg.
awk -F 'sa_family=AF_INET6?[,}]' '
  { for (i = 2; i <= NF; i++) {
      if ($i !~ /inet_addr\("127\.|inet_pton\(AF_INET6, "::1"/) {
        print "Unexpected outbound network activity during local project and tool discovery" > "/dev/stderr"
        exit 1
      }
    }
  }' network
