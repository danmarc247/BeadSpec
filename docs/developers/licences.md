# Licences

What BeadSpec contains, under which licences, and what those licences ask for. Checked on 24 December 2026 against version 0.4.2. This is a technical check, not legal advice. Points that a lawyer or an author would have to answer are marked **Open**.

## Summary

BeadSpec is under `MIT OR Apache-2.0`. No library that is linked into the program prevents that. Four Rust libraries are under MPL-2.0, which applies to their own files only. The AppImage also contains system libraries under the LGPL and the GPL.

| # | Finding | State |
|---|---|---|
| 1 | The installers contain no licence texts of the libraries. MIT, BSD, ISC, Apache-2.0 and MPL-2.0 require them. | To fix |
| 2 | The AppImage contains LGPL and GPL libraries of Ubuntu. Their copyright files are included, but not the licence texts these files refer to, and there is no offer of the source code. | Texts to fix. Source: **Open** |
| 3 | The Git history contains six instruction files of GitNexus (PolyForm Noncommercial). They were deleted on 29 May 2026; links to them are still there. | Links to fix. History: **Open** |
| 4 | The skills in `.claude/skills` from three other projects have no copyright notice. | To fix |
| 5 | The dependency graph hides the React Flow attribution. MIT allows it, but the makers ask those who hide it to subscribe. | To fix |
| 6 | Tools & Updates installs GitNexus without naming its noncommercial licence. The GitNexus setup page does name it. | Reported |
| 7 | One reference file of the Impeccable skill includes text from a project whose licence could not be determined. | **Open** |

## BeadSpec itself

- `LICENSE-MIT` and `LICENSE-APACHE` name `Copyright (c) 2026 Dean Hart`. Both are unchanged since the first release and equal to the files in [the original repository](https://github.com/boardthatpowder/BeadSpec).
- MIT requires that this copyright notice and the licence text stay in every copy. Apache-2.0 requires that notices are kept and that changed files are marked as changed (section 4). A new name for the app changes none of this: **the lines with Dean Hart stay as they are**. A line for later authors can be added below, never instead.
- Neither licence gives a right to the name or logo of the original. Apache-2.0 says so in section 6; MIT does not mention names. **Open** for Dean Hart: whether the similar name "BeadSpec+" and the original icon are welcome.
- `CONTRIBUTING.md` puts contributions under both licences.
- Most commits name Claude, an AI model, as co-author. Whether text written by an AI model has copyright differs between countries. **Open** for a lawyer. It does not change the duties towards others.

## Libraries in the program

### Rust

377 crates are linked for the three targets that are released (Linux x64, Windows x64, macOS on Apple Silicon). Tests, build scripts and procedural macros are not counted, because they are not in the program. Source: `cargo metadata --filter-platform`, normal dependencies.

| Licence | Requires | Notes |
|---|---|---|
| MIT, Apache-2.0, or a choice that includes one of them (most crates) | Copyright notice and licence text; for Apache-2.0 also the `NOTICE` file, if there is one | `tao`, `rmcp`, `gethostname`, `sync_wrapper` and `unicode-general-category` are under Apache-2.0 only |
| ISC, BSD-3-Clause, Zlib, BSL-1.0, Unicode-3.0 | Notice and text. Zlib and BSL-1.0 do not require it for compiled programs | `aws-lc-sys` and `ring` combine several of these licences |
| CC0-1.0 (`notify`) | Nothing | It grants no patent rights |
| **MPL-2.0** (`cssparser`, `selectors`, `dtoa-short`, `option-ext`) | Recipients must be told how to get the source of these files ([section 3.2](https://www.mozilla.org/MPL/2.0/)). Changes to these files would have to be published | Used unchanged, so a link to the source on crates.io is enough. MPL-2.0 does not extend to BeadSpec's own files |

`r-efi` offers the LGPL as one of three choices. It is in `Cargo.lock` but not in any released program. Some published crates have no licence file, among them `objc2`, `webview2-com`, `specta` and `selectors`. All of them name their licence in `Cargo.toml`; the texts have to come from their repositories.

### npm

179 packages are needed by the interface: 163 MIT, 10 ISC, 1 BSD-3-Clause, 1 0BSD, 3 with a choice of MIT and Apache-2.0, and the font. Output of Tailwind CSS, `tw-animate-css`, Vite and Rolldown is also in the program (all MIT). None is under a copyleft or noncommercial licence.

**React Flow** (`@xyflow/react`) is under MIT and draws a small link in the corner of a graph. `DependencyCanvas.tsx` hides it. The makers write: "We can't legally require you to keep the attribution", and: "attribution visible, no subscription needed; no attribution, please subscribe" ([policy](https://reactflow.dev/learn/troubleshooting/remove-attribution), [option](https://reactflow.dev/api-reference/types/pro-options)). It follows that hiding it does not break the licence but goes against the request of the makers. BeadSpec has no subscription, so the link should be shown.

### Fonts, icons, pictures, sample data

| Part | Source and licence | Notes |
|---|---|---|
| Inter | `@fontsource-variable/inter`, SIL Open Font License 1.1 | Needs the copyright notice and the text. Must not be sold alone. No reserved font name is declared |
| Icons in the interface | `lucide-react`, ISC; some icons come from Feather, MIT, by Cole Bemis | Both notices are in one file |
| `public/vite.svg` | Logo of Vite, left over from the project template | Not ours, and used as page icon. To be replaced by the BeadSpec icon |
| App icon, tray icon | In the first release of the original project | No other source is recorded |
| Pictures in the docs | Taken from BeadSpec with sample data | |
| Sample project Harbor | Written for BeadSpec. People and companies are invented | |

A search for source comments found no copied code. The help texts about other tools are our own. `src/lib/help/__fixtures__/cli.json` holds names of commands and options, and no help texts. The Code of Conduct is adapted from the Contributor Covenant 2.1 (CC BY 4.0) and says so.

## Additional parts of the installers

| Part | In | Licence | Requires |
|---|---|---|---|
| WebView2 loader | Windows program | [BSD style, by Microsoft](https://www.nuget.org/packages/Microsoft.Web.WebView2/) | Notice in the documentation. The crate that brings it has no such file |
| WebView2 itself | Not included. The installer gets it from Microsoft if it is missing | Terms of Microsoft | |
| NSIS start program | `.exe` installer | [zlib; LZMA part CPL 1.0 with an exception for installers](https://nsis.sourceforge.io/License) | Nothing for installers made with it |
| `nsis-tauri-utils` | `.exe` installer | MIT or Apache-2.0 | Notice |
| WiX | Makes the `.msi` | [MS-RL](https://github.com/wixtoolset/wix3) | Applies to the files of WiX |
| Rust standard library | All programs | MIT or Apache-2.0 | Notice |
| AppImage runtime, start scripts | `.AppImage` | [MIT; the runtime includes parts of libfuse, LGPL-2.1](https://github.com/AppImage/type2-runtime) | See below |
| System libraries | `.AppImage` | See below | See below |

The `.deb` and `.rpm` files contain no system libraries: they name them as dependencies. On macOS, BeadSpec uses the WebKit of the system.

### AppImage

The AppImage of 0.4.2 was unpacked. It contains the libraries of 102 packages of Ubuntu 22.04, with the copyright file of each package in `usr/share/doc`. Among them:

- LGPL: WebKitGTK, GTK, GLib, Pango, Cairo, librsvg, GStreamer, libsoup, GnuTLS and others. They are separate files that a user can replace, as the LGPL requires.
- GPL without an LGPL choice: `libjbig0` (GPL-2.0 or later) and `libayatana-indicator3-7` (GPL-3.0). `libayatana-ido3-0.4-0` names the GPL-3.0 for some files and the LGPL for others.

The GPL and the LGPL require the licence texts and access to the source code of these libraries, in the version that was used. The copyright files refer to `/usr/share/common-licenses`, a folder that is not in the AppImage. The texts have to be added. The unchanged source is in the [Ubuntu archive](https://packages.ubuntu.com/jammy/).

**Open** for a lawyer: whether a link to the archive of Ubuntu is enough, or whether the release must offer the source itself; and what the two GPL libraries mean for the AppImage as a whole. BeadSpec's own source is public under licences that are compatible with GPL-3.0. Without the AppImage the question does not arise.

## Docs site

The site contains VitePress, Vue, VueUse, MiniSearch, mark.js, focus-trap and icons from Simple Icons (MIT, except Simple Icons, which is CC0-1.0), and the font Inter (OFL-1.1). VitePress removes most notices when it builds the pages, so the site needs its own list of notices. To fix.

## Skills and prompts for coding agents

They are in the repository, not in the app. Only `src-tauri/skills` is shipped, and that is our own text.

| Files | Source | Licence | State |
|---|---|---|---|
| `.agents/skills/openspec*` | Written by the `openspec` program, [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec) | MIT | Names the licence, but not the copyright holder. To fix |
| `design-taste-frontend`, `redesign-existing-projects`, `full-output-enforcement` | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill), identical to the version of 28 April 2026 | MIT | Notice missing. To fix |
| `emil-design-eng` | [emilkowalski/skills](https://github.com/emilkowalski/skills), identical to the version of 29 June 2026 | MIT since that day | Notice missing. To fix |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 | Refers to a `NOTICE.md` that was not copied. To fix |
| `intent` and 11 skills that belong to it: `articulate`, `blueprint`, `evaluate`, `fortify`, `include`, `journey`, `localize`, `measure`, `organize`, `specify`, `strategize` | [ghaida/intent](https://github.com/ghaida/intent) | CC0-1.0 | Requires nothing |
| `openspec-beads-*`, `ruflo-swarm-dispatch`, `generate-detailed-git-commit-messages`, hooks | Came with the original project; no other source found | As BeadSpec, or MIT where the file says so | |

- The notice of Impeccable says that `typography.md` includes parts of `ehmo/typecraft-guide-skill`, "at the author's request", with the licence "see upstream repo". **Open**: we have only this statement.
- `.codex/skills/gitnexus` and `.codex/hooks/gitnexus-analyze.sh` are links to files that no longer exist. The files themselves were copies from GitNexus and are still in the Git history, here and in the original repository. PolyForm Noncommercial allows copies for noncommercial purposes if its terms or their address are passed on. That address was not included. **Open** for the maintainer, and if needed for the authors of GitNexus: whether to leave the history as it is. Removing them would mean rewriting the history.

## Tools that BeadSpec starts or installs, but does not contain

BeadSpec runs these programs as separate processes and links none of their code. If the user confirms it, BeadSpec runs the installation command of the maker or of a package manager. The user then gets the program from there, under its licence. BeadSpec passes on no copy. Showing a name in order to say what BeadSpec works with is common practice, but the MIT and Apache licences give no right to logos. BeadSpec shows none.

| Tool | By | Licence | What a user must know |
|---|---|---|---|
| [Beads](https://github.com/gastownhall/beads) | Steve Yegge and contributors | MIT | |
| [Dolt](https://github.com/dolthub/dolt) | DoltHub | Apache-2.0 | |
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) | Fission AI | MIT | Sends usage numbers unless that is switched off |
| [Gas City](https://github.com/gastownhall/gascity) | Gas City, Inc. and contributors | MIT | |
| [GitNexus](https://github.com/abhigyanpatwari/GitNexus) | Abhigyan Patwari | **PolyForm Noncommercial 1.0.0** | Not for commercial work without a separate licence from the authors |
| [Ruflo](https://github.com/ruvnet/ruflo) | ruvnet | MIT | |
| [GitHub CLI](https://github.com/cli/cli) | GitHub | MIT | |
| [Claude Code](https://github.com/anthropics/claude-code) | Anthropic | Not open source; [Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms) | Needs an account; use is charged |
| [Codex](https://github.com/openai/codex) | OpenAI | Apache-2.0 | The service has its own terms |
| [OpenCode](https://github.com/anomalyco/opencode), [Pi](https://github.com/earendil-works/pi) | opencode; Earendil | MIT | The model provider has its own terms |
| [Antigravity CLI](https://github.com/google-antigravity/antigravity-cli) | Google | No licence file found in its repository | Read the terms of Google |
| [Herdr](https://github.com/herdrdev/herdr) | Herdr | Apache-2.0 | |
| [T3 Code](https://github.com/pingdotgg/t3code) | T3 Tools | MIT, code only | Name and logo are reserved, stated in its README |
| [Paseo](https://github.com/getpaseo/paseo) | Mohamed Boudra | Apache-2.0, except third-party parts | |
| [Paradev](https://github.com/ParadevAI/Paradev) | Superset | MIT | |
| [OpenChamber](https://github.com/openchamber/openchamber) | Bohdan Triapitsyn | MIT | |
| [Orca](https://github.com/stablyai/orca) | Lovecast | MIT | Sends usage data unless that is switched off |
| [Rex](https://www.superlogical.com/rex) | Superlogical | Closed source, [own licence agreement](https://www.superlogical.com/terms) | It must not be passed on for commercial purposes. BeadSpec does not pass it on |

- **GitNexus:** BeadSpec shows an index that the user made, and can start the installation from npm. We found nothing in the licence that forbids either. The user needs a permitted purpose. BeadSpec has to say this before the installation; the setup page does, Tools & Updates does not. **Open** for the authors of GitNexus: whether a company may use BeadSpec with GitNexus for an evaluation.
- **CASS** ([coding_agent_session_search](https://github.com/Dicklesworthstone/coding_agent_session_search)), by Jeffrey Emanuel, has the MIT text plus a rider. The rider gives no rights to OpenAI, Anthropic, their affiliates, or anyone acting for them, forbids giving them access, and counts running, testing and analysing as use. BeadSpec neither uses, shows nor installs CASS. **Open** for the author or a lawyer before that changes: whether a user of Claude Code or Codex falls under the rider.
- The list of add-ons for agent environments names the licence of each add-on. BeadSpec links to them and installs none. Those without a licence may not be copied.

## How this was checked

- Rust: `cargo metadata` for each target. npm: the `package.json` files of all dependencies in `node_modules`.
- Installers: the AppImage and the `.deb` of version 0.4.2 were unpacked. The `.msi`, `.rpm` and `.dmg` were not. What they contain is concluded from the configuration.
- Other projects: the licence file in their repository, or the terms on their website, on 24 December 2026.
