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

6. **Look at the draft** on the [releases page](https://github.com/danmarc247/BeadSpec/releases) when the workflow has finished. All files from the table below have to be there. Install at least one.
7. **Publish it** there, or with `gh release edit vX.Y.Z --draft=false`.

### If it fails

| What happened | What to do |
|---|---|
| The tag, the version and the changelog do not agree | Nothing was built. Delete the tag, fix the files on `main`, and tag again |
| One system failed to build | Run the failed job again. It adds its files to the same draft |
| The version is already published | The workflow stops. Release a new version instead |

## What is built

| System | Files |
|---|---|
| macOS, Apple Silicon | `.dmg` |
| Windows, 64-bit x86 | `.msi`, `.exe` |
| Linux, 64-bit x86 | `.AppImage`, `.deb`, `.rpm` |

The macOS app has an ad-hoc signature and is not notarized. The Windows installers are not signed. Both systems may warn users.

## Updates

Users update by hand. The updater plugin is part of the app, but nothing calls it, and releases have no `latest.json`. Its address in `src-tauri/tauri.conf.json` still points to the upstream project. Change that before the updater is turned on. Otherwise users of this fork would be offered upstream versions.

## Secrets

The workflow reads `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. They are for signing updates, which are not in use.
