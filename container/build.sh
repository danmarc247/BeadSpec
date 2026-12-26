#!/usr/bin/env bash
# Build and test a published Linux archive. Only the release workflow pushes the image.
set -euo pipefail
version=${1:?Usage: container/build.sh X.Y.Z}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
root=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
name="beadspec-smoke-$$"
image="beadspec-server:$version"
cleanup() {
  if [[ -n ${cid:-} ]]; then docker rm -f "$cid" >/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
cd "$work"
mkdir files

download() {
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 -o "$2" "$1"
}

archive=beadspec-server_${version}_linux_x86_64.tar.gz
url="https://github.com/danmarc247/BeadSpecPlus/releases/download/v$version/$archive"
download "$url" "$archive"
download "$url.sha256" checksum
read -r digest file < checksum
[[ $file == "$archive" && $digest =~ ^[0-9a-f]{64}$ ]]
printf '%s  %s\n' "$digest" "$archive" | sha256sum --check
tar -xzf "$archive" -C files --strip-components=1 --no-same-owner
test -s files/dist/index.html

# Keep in step with the Linux pin in scripts/test-data/install-tools.ts.
download https://github.com/gastownhall/beads/releases/download/v1.4.2/beads_1.4.2_linux_amd64.tar.gz bd.tar.gz
echo '14b7d8edd3c45a1799f45bdfdfcf1a57dd85a83ec05432d9bcc8f4eb434d676b  bd.tar.gz' | sha256sum --check
tar -xzf bd.tar.gz -C files bd LICENSE

docker build --platform linux/amd64 --tag "$image" --file "$root/Dockerfile" \
  --label "org.opencontainers.image.source=https://github.com/danmarc247/BeadSpecPlus" \
  --label "org.opencontainers.image.version=$version" files
[[ $(docker image inspect --format '{{.Config.User}}' "$image") == 65532:65532 ]]
[[ $(docker run --rm --network none "$image" --version) == "beadspec-server $version" ]]
docker run --rm --network none --entrypoint /usr/local/bin/bd "$image" --version | grep -F 'bd version 1.4.2 '

# Only initialization needs Git. Give the container an existing embedded project.
mkdir -m 700 home demo config
(
  export HOME="$work/home" BD_DISABLE_METRICS=1 DO_NOT_TRACK=1 BD_NON_INTERACTIVE=1
  cd demo
  git init --quiet --template=
  git config user.name "Container Test"
  git config user.email test@example.com
  ../files/bd init --prefix demo --role maintainer --non-interactive --skip-agents --skip-hooks --quiet
  touch .beads.gate.lock
  ../files/bd create 'Container smoke test' --type task --labels branch:main,worktree:demo,repo:demo
)

# Reflect a non-root Linux user with a read-only checkout and writable embedded database.
[[ $(id -u) != 0 ]]
cid=$(docker run -d --name "$name" --network host --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:rw,nosuid,nodev --cap-drop ALL --security-opt no-new-privileges \
  -v "$work/config:/run/beadspec" -v "$work/demo:/projects/demo:ro" \
  -v "$work/demo/.beads:/projects/demo/.beads" \
  -v "$work/demo/.beads.gate.lock:/projects/demo/.beads.gate.lock" "$image")
for _ in {1..60}; do
  [[ -s config/token ]] && break
  sleep 0.5
done
[[ $(stat -c %a config/token) == 600 ]]
bash "$root/check-http.sh" 43173 config/token /projects/demo
[[ $(ss -H -ltn 'sport = :43173' | awk '{print $4}') == 127.0.0.1:43173 ]]
