# Development guide

| Area | Files |
| --- | --- |
| Content injection, playback and the YouTube Music interface | `src/content/` |
| Add-ons and renderer integrations | `src/extensions/` |
| Lyric loading, timing and fullscreen UI | `src/aurora-lyrics/` |
| Extension popup and Add-ons page | `src/popup/` |
| Service worker | `src/background/` |
| Isolated Spicy renderer | `src/spicy-lyrics-renderer/` |
| Build and packaging | `scripts/` |
| Regression tests | `tests/` |

## Main lyric bundle

Edit the [numbered fragments](../src/aurora-lyrics/README.md) and regenerate `src/extensions/aurora-lyrics.js` with `node scripts/build-aurora-lyrics.mjs`. Include the regenerated bundle with its source changes. The build script defines the order because the fragments share one scope.

## Spicy renderer and client SDK

The iframe renderer's built JS and CSS are checked in. Normal Chrome builds reuse them. To rebuild the iframe itself, set `SPICY_LYRICS_SRC` to the absolute path of the matching upstream Spicy Lyrics 6.5.10 source directory ending in `src`, set `AURORA_ESBUILD` to an installed esbuild package path, and run `node src/spicy-lyrics-renderer/build.mjs`.

The separate API client SDK is downloaded during packaging and excluded from Git. If the CDN digest changes, review the upstream build and [license](https://github.com/spicylyrics/client-sdk/blob/main/LICENSE) before updating the pin in `scripts/spicy-sdk-config.mjs` and the third-party notices.

## Release continuity

The 1.11.0 baseline still checks the original public repository for updates. Keep that endpoint accessible to installed clients. A private repository cannot serve as the public update feed. The website is maintained separately.

## Prepare a GitHub release

1. On main, match the version in `manifest.json` to the first entry in `changelog.json`. Include a date, title and a summary or at least one feature, improvement or fix.
2. Open [Actions → Create release](https://github.com/xyrodriv/aurora-lyrics/actions/workflows/release.yml). Select **Run workflow** on **main**.
3. Choose **stable** or **beta**. For beta, enter a positive beta number, starting at 1. For example, version 1.12.0 and beta number 2 produce `v1.12.0-beta.2`. Beta affects the GitHub prerelease flag, tag, notes and ZIP name. The extension keeps its numeric Chrome version and uses the same build as stable for that commit.
4. Open the draft from the run summary or [Releases](https://github.com/xyrodriv/aurora-lyrics/releases). Verify the target commit, notes and both attachments. Download both files together and run `sha256sum -c SHA256SUMS.txt` on Linux or compare `Get-FileHash .\aurora-lyrics-1.12.0.zip` on Windows with the checksum. Substitute your ZIP name.
5. Publish manually when ready. Chrome Web Store submission, the website and Discord are separate.

Only manual runs on main can create drafts. Existing drafts, releases and tags are never replaced. If a draft upload was interrupted, inspect the draft before removing an incomplete one and rerunning. Use a new version or beta number for an already published release.

For a local preview, run `npm run build` and then `python scripts/prepare_release.py stable build/preview` with Python 3.10 or newer. Choose a fresh output directory each time. This generates the notes, ZIP and checksum locally without contacting GitHub.
