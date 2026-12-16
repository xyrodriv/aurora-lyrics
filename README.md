# Aurora Lyrics

[![SNAKE EYES by Aries in Aurora Lyrics Stage Mode](./previews/snake-eyes.webp)](https://aurora-lyrics.com/#renderers)

**Word-by-word lyrics for YouTube Music.** Follow along in the Lyrics tab, open a fullscreen player, or keep a floating lyric window beside your work.

[Add to Chrome](https://chromewebstore.google.com/detail/aurora-lyrics-for-youtube/ojpjfkckobooccdoajbkojnlojggmebi?utm_source=github&utm_medium=referral&utm_campaign=readme_top) · [Try the renderers](https://aurora-lyrics.com/#renderers) · [Changelog](https://aurora-lyrics.com/changelog/) · [Discord](https://discord.gg/aPMnHWmP4K)

## Pick your lyric style

Switch between **Spicy Lyrics**, **Apple Music Like Lyrics (AMLL)** and **Better Lyrics (Braccato)**. Try all three on the same song in the [live demo](https://aurora-lyrics.com/#renderers).

- **Fullscreen** offers Stage, Hits, Video + Lyrics and Video Background layouts. YouTube Music Premium users can switch between Song and Video when both are available.
- **Timing** lets you adjust an individual track or apply a global offset. Community offsets are available for eligible music videos.
- **Community syncs** let you request lyrics and see who made a sync. Aurora also supports local TTML and ALRC files. Only your own imported TTML files can be exported.
- **Add-ons** include artwork-driven Kawarp backgrounds, animated artwork, a sleep timer, picture-in-picture lyrics, song notes and more.

For everyday use, install the extension from the [Chrome Web Store](https://chromewebstore.google.com/detail/aurora-lyrics-for-youtube/ojpjfkckobooccdoajbkojnlojggmebi). See [installation help](https://aurora-lyrics.com/install/) and the [privacy policy](./PRIVACY.md).

## Build locally

Use Node.js 22 or newer and run this from the repository root.

```sh
npm run build
```

The build fetches the pinned Spicy Lyrics client SDK, verifies its SHA-256, assembles the lyric renderer and creates both an unpacked extension and a ZIP in `build/`. It needs internet access for the SDK. No separate dependency install is required for this build.

Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select `build/aurora-lyrics-<version>/`. Refresh YouTube Music after reloading the extension.

## Development

```sh
npm test
```

Runs the source checks and tests for playback, Song/Video switching, Next Up and global timing. [Contributing](./CONTRIBUTING.md) covers the browser test and renderer build. See the [source map](./docs/development.md) for where to edit each feature.

[Report a bug](https://github.com/xyrodriv/aurora-lyrics/issues/new/choose) · [Security reports](./SECURITY.md) · [Third-party notices](./THIRD-PARTY-NOTICES.txt)

## Credits

- Aurora adapts the syllable renderer from **[Spicy Lyrics](https://github.com/Spikerko/spicy-lyrics)** by **Spikerko** under AGPL-3.0.
- The **[Spicy Lyrics client SDK](https://developers.spicylyrics.org/docs/sdk)** finds and fetches Spicy community syncs. Aurora bundles the unmodified SDK under the Spicy Lyrics Client SDK License.
- Aurora started from **[Better Lyrics](https://github.com/better-lyrics/better-lyrics)** and draws on its interface ideas and conventions. [Better Lyrics on the Chrome Web Store](https://chromewebstore.google.com/detail/better-lyrics-lyrics-for/effdbpeggelllpfkjppbokhmmiinhlmg).
- **[Apple Music Like Lyrics (AMLL)](https://github.com/amll-dev/applemusic-like-lyrics)** powers the Apple Music-style renderer and its spring scrolling.

None of them endorse or support this project.

## License

**GNU Affero General Public License v3.0**. See [`LICENSE`](./LICENSE).

Aurora Lyrics is unofficial and unaffiliated with Spicy Lyrics, Better
Lyrics, AMLL or YouTube. The upstream licence and attribution travel with any
adapted build. Lyrics fetched through the Spicy Lyrics API are credited on
screen from each response's `source` field, and community syncs name and link
their uploader and maker.

## Support

Free now and free later. Tips keep it maintained; they do not unlock anything.

- Cash App: https://cash.app/$ajlol101
