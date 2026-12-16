# Contributing to Aurora Lyrics

Use Node.js 22 or newer, Git and a recent Chromium build. Work from the repository root.

1. Create a branch for your change.
2. Run `npm run build` and load the versioned directory under `build/` in Chrome.
3. Change the relevant [source files](./docs/development.md). Rebuild, reload the unpacked extension and refresh YouTube Music.
4. Stage only the intended files. Run `npm test` to check the staged source list, bundle and playback behavior.
5. Describe what changed, how you tested it and any remaining gaps. For visible changes, include a screenshot with private account information removed.

## Browser test

The Add-ons integration test uses an isolated browser profile and a local fixture. Install its pinned Playwright dependency and Chromium once.

```sh
npm ci
npx playwright-core install chromium
npm run build
npm run test:browser
```

Alternatively set `CHROMIUM_PATH` to an existing Chromium executable. The regular build and playback tests use Node's built-in modules.

## Before sharing

Keep the downloaded SDK, ZIPs, private keys, account exports, browser profiles and personal paths out of commits. Use a GitHub no-reply address if you want to keep your email private. Check `git diff --cached` and `git var GIT_AUTHOR_IDENT` locally before committing.

For a release, update the manifest and the first entry in [changelog.json](./changelog.json) together. Use the existing features, improvements and fixes sections. Build and test the resulting extension before distribution.
