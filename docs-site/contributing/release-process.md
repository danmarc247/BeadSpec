# Release process

A tag that starts with `v` starts `.github/workflows/release.yml`. It takes the release text from `CHANGELOG.md`, makes a **draft** release and adds the installers. The draft is not public until you publish it.

## Release a version

1. **Try the macOS build.** Run the **macOS test build** workflow on GitHub and wait until it passes.
2. **Write down what changed** in `CHANGELOG.md`.
   In the changelog, move the changes from `[Unreleased]` to a new `## [X.Y.Z] - date` section. That section becomes the text of the release.
3. **Set the version** and check it:

   ```bash
   bun run version:set X.Y.Z
   bun run version:check
   node scripts/release-notes.mjs vX.Y.Z     # shows the text of the release
   ```

4. **Push** this to `main`. Wait until CI has passed on `main`: the release does not run the tests again.
5. **Tag it:**

   ```bash
   git switch main
   git pull
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

6. **Look at the draft** on the [releases page](https://github.com/danmarc247/BeadSpecPlus/releases) when the workflow has finished. All files from the table below have to be there. Install at least one.
7. **Publish it** there, or with `gh release edit vX.Y.Z --draft=false`.

### If it fails

| What happened | What to do |
|---|---|
| The tag, the version and the changelog do not agree | Nothing was built. Delete the tag, fix the files on `main`, and tag again |
| One system failed to build | Run the failed jobs again. The files are added to the draft when all systems are built and signed |
| The version is already published | The workflow stops. Release a new version instead |

## What is built

| System | Files |
|---|---|
| macOS, Apple Silicon | `.dmg`, and `.app.tar.gz` for updates |
| Windows, 64-bit x86 | `.msi`, `.exe` |
| Linux, 64-bit x86 | `.AppImage`, `.deb`, `.rpm` |
| Updates | `latest.json`, and a `.sig` file each for `.exe`, `.app.tar.gz` and `.AppImage` |

The macOS app has an ad-hoc signature and is not notarized. The Windows installers are not signed. Both systems may warn users.

## Updates

BeadSpec+ looks for the newest published release of this repository and shows its text. If the release has a `latest.json` file, copies from the Windows setup, the macOS app and the AppImage can install it after a click. They check the signature with the public key in `tauri.conf.json`. Without `latest.json`, and for the other packages, BeadSpec+ shows a command or opens the release page.

The names of the files, the app and its identifier must stay the same, or installed copies do not find or replace the new version. [Self-update](https://github.com/danmarc247/BeadSpecPlus/blob/main/docs/developers/self-update.md) lists them, and explains how to create the key, keep it safe and what happens if it is lost.

## Jobs and the signing key

`release.yml` has four jobs, so that code of packages cannot reach the signing key or the release:

| Job | What it does | Rights |
|---|---|---|
| Draft release | Checks the tag and makes the draft | Can change releases |
| Build | Builds the files of each system. Runs code of every package | Can only read the repository |
| Sign updates | Signs the finished files with `scripts/sign-update.mjs` and checks the result with the public key from `tauri.conf.json`. Installs nothing | Has the key, can only read the repository |
| Add the files to the draft | Uploads the files | Can change releases |

The key is in the secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Without them the files are not signed and the release has no `latest.json`. All actions are pinned to a commit, and no job uses a shared cache. `scripts/release-workflow.test.mjs` checks these rules.

## Test the workflow

Start the workflow by hand on `main` with **Only a test**:

```bash
gh workflow run release.yml --ref main -f test=true
```

It makes a draft with the name `release-test-<number>`. No tag is created. Do not publish the draft, and delete it afterwards with `gh release delete release-test-<number>`.
