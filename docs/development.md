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
