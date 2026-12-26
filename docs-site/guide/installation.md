# Installation & Building from Source

BeadSpec+ runs natively on **macOS, Windows, and Linux**, and works with projects stored locally, inside **WSL**, or on remote **SSH** hosts. It also ships a headless loopback **Web View** server (`beadspec --server`) for browser access over Tailscale Serve or SSH port forwarding.

::: warning Not Yet Notarized or Code-Signed
Pre-built installers on GitHub Releases are **not yet notarized by Apple or signed for Windows SmartScreen**. Because BeadSpec+ is open source and runs locally over your own tools, **we recommend building directly from source** whenever you have Rust and Bun installed. If you prefer a pre-built release binary, follow the one-time OS verification steps below.
:::

## Option A (Recommended): Build from Source

Building locally takes a few minutes on the first compile, verifies every dependency on your own machine, and avoids OS Gatekeeper / SmartScreen warnings completely.

### Fastest way — Tell this to your agent

If you already use **Claude Code**, **Codex**, **OpenCode**, or another coding agent, paste this prompt and let it handle the prerequisites and build for your OS:

```text
Clone https://github.com/danmarc247/BeadSpecPlus.git and build BeadSpec+ locally for my OS.
1. Check prerequisites first (git, rustc/cargo via rustup, bun >= 1.2, bd >= 1.3, and on Linux the WebKitGTK/Tauri system dev packages). Ask before running sudo or installing system packages.
2. Run `bun install` and `bun run tauri build`.
3. When the build finishes, tell me the exact path to the built app bundle or installer, and how to launch it (or run `beadspec --server` for loopback Web View).
```

### Manual prerequisites & commands

| Requirement | Version | Source |
|---|---|---|
| **Git** | Any recent | [git-scm.com](https://git-scm.com) |
| **Rust toolchain** | Stable (`rustup`) | [rustup.rs](https://rustup.rs) |
| **Bun** | `1.2+` (or Node `20+`) | [bun.sh](https://bun.sh) |
| **Beads (`bd`)** | `1.3+` (recommended `1.4+`) | [gastownhall/beads](https://github.com/gastownhall/beads) |

**Linux system packages (Debian/Ubuntu 22.04+):**
```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev pkg-config
```

### Build & Run

```bash
git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install

# Generate typed IPC bindings and build the native desktop bundle
bun run tauri build
```

Your native installer and binary will appear under `src-tauri/target/release/bundle/`.

To launch in development mode instead:
```bash
bun run tauri dev
```

To run the headless loopback Web View server (serving the built frontend at `127.0.0.1:43173`):
```bash
bun run build:no-bindings
./src-tauri/target/release/beadspec --server --port 43173 --project /path/to/your/repo
```

See [Contributing & Build Guide](../contributing/index.md) for platform-specific build notes and test commands.

---

## Option B: Pre-built Releases (GitHub)

Download the latest release from the [BeadSpec+ Releases page](https://github.com/danmarc247/BeadSpecPlus/releases/latest). In the filenames below, `*` is the release version (for example `0.6.1`). Note that installers currently use the filename `BeadSpec`.

### macOS (Apple Silicon)

Download `BeadSpec_*_aarch64.dmg`, open it, and drag `BeadSpec` to `/Applications`. (On Intel Macs, use [Option A: Build from Source](#option-a-recommended-build-from-source).)

Because the `.app` is not yet Apple-notarized, macOS Gatekeeper will block the first launch. Remove the quarantine attribute once in Terminal, then open the app normally:

```bash
xattr -dr com.apple.quarantine /Applications/BeadSpec.app
```

### Windows (64-bit)

Download `BeadSpec_*_x64_en-US.msi` or `BeadSpec_*_x64-setup.exe` and run it.

Because the installer is not yet Authenticode-signed, Windows Defender SmartScreen may show *"Windows protected your PC"*. Click **More info** → **Run anyway**.

### Linux (x86_64)

**AppImage** (works on most distributions):
```bash
chmod +x BeadSpec_*_amd64.AppImage
./BeadSpec_*_amd64.AppImage
```

**Debian / Ubuntu (`.deb`):**
```bash
sudo apt-get install -y libwebkit2gtk-4.1-0
sudo dpkg -i BeadSpec_*_amd64.deb
```

**Fedora / RHEL (`.rpm`):**
```bash
sudo rpm -U BeadSpec-*.x86_64.rpm
```

---

## Option C: In the Browser, for WSL and Linux Servers

`beadspec-server` is BeadSpec+ without a window. It runs as a service in WSL or on a Linux server, finds your projects by itself, and you open it in a web browser. It is for x86_64 with systemd, and needs no administrator rights and no desktop libraries.

**Tell this to your agent**, inside WSL or on the server:

```text
Install headless BeadSpec+ here, so that I can open it in my web browser.
1. Download https://raw.githubusercontent.com/danmarc247/BeadSpecPlus/main/scripts/headless.sh and read it.
2. Run `bash headless.sh install --projects-in <the folder with my projects>`. Do not use sudo.
3. Check it with `bash headless.sh status`, then give me the link that `bash headless.sh link` prints.
```

Or run it yourself:

```bash
curl -fsSL https://raw.githubusercontent.com/danmarc247/BeadSpecPlus/main/scripts/headless.sh | bash -s -- install
```

Without `--projects-in` or `--project`, it looks in `~/projects`, `~/Projects`, `~/code`, `~/dev` and `~/workspaces`. It shows each folder directly inside that uses Beads, OpenSpec, Gas City or GitNexus, and looks for new ones once a minute. The page `/observer` lists all projects and the tools installed on that computer.

Run the same installer with `update` to keep your projects and links. The installer uses `flock` (from util-linux) to prevent overlapping updates. It checks the systemd user service, server identity and web bundle before removing the old version. If startup fails, it restores the previous program, settings and service state. If recovery also fails, the error names the folder with the backups. Keep this folder private because it may contain your token.

The link contains the token, so keep it to yourself. It stays the same after a restart or an update.

- **WSL:** open the link in a browser on Windows. Windows stops WSL when nothing in it is in use, and the server stops with it. It starts again with WSL.
- **A remote server:** forward the port with `ssh -N -L 43173:127.0.0.1:43173 you@server`, then open the link on your computer. The server listens on `127.0.0.1` only. For a phone, see [Web View](./features/web-companion.md).

The default link opens a read-only view. With 0.7 you can [grant editor access](./features/web-companion.md#editor-access) for individual projects.

Later commands:

```bash
~/.local/share/beadspec-server/current/headless.sh link       # the address, with its token
~/.local/share/beadspec-server/current/headless.sh status
~/.local/share/beadspec-server/current/headless.sh update     # the newest release
~/.local/share/beadspec-server/current/headless.sh uninstall  # keeps your projects
```

### Linux container (0.7)

The x86_64 image includes the web server and Beads CLI. It needs no desktop. Use the native installer if you also need Git, the OpenSpec CLI, or a separate Dolt server. This example uses the 0.7.0 image once published.

Run as a regular Linux user. Replace `my-project` with a trusted project that already has an embedded Beads database. The source folder mounts read-only. Beads needs write access to its database directory and the adjacent lock file. Host networking lets your browser reach the loopback listener without publishing a port.

```bash
mkdir -p -m 700 "$HOME/.config/beadspec-container"
touch "$HOME/projects/my-project/.beads.gate.lock"
docker run -d --name beadspec --network host --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:rw,nosuid,nodev --cap-drop ALL \
  --security-opt no-new-privileges \
  -v "$HOME/.config/beadspec-container:/run/beadspec" \
  -v "$HOME/projects/my-project:/projects/my-project:ro" \
  -v "$HOME/projects/my-project/.beads:/projects/my-project/.beads" \
  -v "$HOME/projects/my-project/.beads.gate.lock:/projects/my-project/.beads.gate.lock" \
  ghcr.io/danmarc247/beadspecplus:0.7.0
docker exec beadspec /opt/beadspec/beadspec-server --link --token-file /run/beadspec/token
```

If port 43173 is already in use, append `--port 43174` to both commands. For upgrades, pull the new image, stop and remove the old container, and repeat the run command with the new tag. Keep the same configuration folder to retain your link.

---

## Install the Underlying Tools (`bd` + Optional Stack)

Only **Beads (`bd`)** is required for issue tracking. OpenSpec, Gas City, GitNexus, Ruflo, and CASS are optional and can be installed at any time from inside BeadSpec+ via **Settings → Tools & Updates → Set up all…** (locally, in WSL, or over SSH).

| Tool | Purpose | Install / Official Link |
|---|---|---|
| **[Beads (`bd`)](https://github.com/gastownhall/beads)** | Durable issue & dependency graph (required) | `brew install beads` or [GitHub Releases](https://github.com/gastownhall/beads/releases) |
| **[OpenSpec](https://openspec.dev)** | Spec-driven Markdown plans & validation | `npm i -g @fission-ai/openspec` · [GitHub](https://github.com/Fission-AI/OpenSpec) |
| **[Gas City (`gc`)](https://gascity.com)** | Multi-agent orchestration & spend metrics | [docs.gascity.com](https://docs.gascity.com) |
| **[GitNexus](https://www.npmjs.com/package/gitnexus)** | Call graph, execution flows & blast-radius impact | `npm i -g gitnexus` |
| **[Ruflo](https://github.com/ruvnet/ruflo)** | Optional shared agent memory (formerly Claude Flow) | [github.com/ruvnet/ruflo](https://github.com/ruvnet/ruflo) |

Check your Beads installation with:
```bash
bd --version
```

## First Launch

Open BeadSpec+ (it launches in **OLED black** by default; switch to Dark, Light, Cream, or System anytime under **Settings → Appearance**). The [First Setup wizard](./features/projects.md#the-first-start) lets you choose **Project Manager** or **Developer** wording, explains how the software factory stages connect, picks a project, and checks required tools.
