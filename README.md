<p align="center">
  <img src="./previews/aurora.webp" width="100%" alt="Aurora Lyrics • Word-by-word lyrics for YouTube Music">
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/ojpjfkckobooccdoajbkojnlojggmebi?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=readme_top"><strong>Add to Chrome</strong></a> &nbsp; · &nbsp;
  <a href="https://aurora-lyrics.com/#renderers"><strong>Try the live demo</strong></a> &nbsp; · &nbsp;
  <a href="https://discord.gg/aPMnHWmP4K">Discord</a> &nbsp; · &nbsp;
  <a href="https://aurora-lyrics.com/changelog/">Changelog</a>
</p>

[![Stage Mode following the words of how to be content : (feat. halide) by Intentions in fullscreen](./previews/how-to-be-content.webp)](https://aurora-lyrics.com/#renderers)

<p align="center"><sub><strong>how to be content : (feat. halide)</strong> by Intentions &nbsp; · &nbsp; Stage Mode in YouTube Music</sub></p>

## Play a song you know by heart

[Add Aurora Lyrics to Chrome](https://chromewebstore.google.com/detail/ojpjfkckobooccdoajbkojnlojggmebi?utm_source=github&utm_medium=referral&utm_campaign=readme_install), refresh [YouTube Music](https://music.youtube.com/) and open the **Lyrics** tab. On songs with word timings, each word lights up as you hear it. For the view above, go fullscreen and turn on **Stage Mode**.

Aurora Lyrics is free and open source. YouTube Music Premium listeners can also switch between **Song** and **Video** in fullscreen when both are available. [Installation help](https://aurora-lyrics.com/install/)

## Three ways to follow the lyrics

**Spicy Lyrics** makes the letters pop and glow, **Apple Music (AMLL)** springs each line into place and **Better Lyrics (Braccato)** runs a wave through the words. [Compare them](https://aurora-lyrics.com/#renderers) on the same song in your browser.

In **Add-ons → Aurora Lyrics → Renderer**, pick a style for **Word-by-word** and another for **Line-by-line**. You can mix any of the three.

## Make YouTube Music yours

![Aurora add-ons showing a seek bar lyric preview, a Julia Wolf artist banner, Winter snowfall and a floating lyrics player](./previews/features.webp)

- **Find a verse.** Turn on Seek bar lyrics and hover over the timeline to read ahead without interrupting playback.
- **Match the artwork.** Kawarp builds a moving background from the cover. Theme Snippets let you style artist, album and playlist pages individually.
- **Keep reading.** Open PiP Lyrics to float the words over another window while you work.

<details>
<summary><strong>More playback and timing controls</strong></summary>

Try **Lyrics Only** to fill the whole screen with the words, or **Video + Lyrics** for music videos. Enable animated artwork for supported albums, check **Next Up** or let **Sleep Timer** fade the music out.

If a song feels late, adjust its offset in **Options → Sync & timing**. Use **Global timing** for a delay you hear on every track. You can share offsets for eligible music videos when global timing is set to zero.

</details>

## Help sync a song

Missing your favorite track? Choose **Request lyrics** when available to ask the community for a word-by-word sync. You can also load your own TTML or ALRC file. TTML export is limited to files you imported yourself.

[Meet the contributors](https://aurora-lyrics.com/stats/) · [Join the Discord](https://discord.gg/aPMnHWmP4K) · [Report a bug](https://github.com/xyrodriv/aurora-lyrics/issues/new/choose)

## Development

<details>
<summary><strong>Build and test the extension locally</strong></summary>

Use Node.js 22 or newer. From the repository root, run

```sh
npm run build
```

The build downloads the pinned Spicy Lyrics client SDK and the Satoshi font, verifies their SHA-256 checksums and assembles the extension. You'll need internet access. Neither file is kept in this repository because their licenses don't allow it. The standard build needs no separate dependency install.

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `build/aurora-lyrics-<version>/`. The ZIP is alongside that folder.
3. Refresh YouTube Music. After editing source files, rebuild, reload the extension and refresh the tab.

Run `npm test` to check the tracked source files and generated bundle. See [Contributing](./CONTRIBUTING.md) for development instructions.

</details>

[Development guide](./docs/development.md) · [Contributing](./CONTRIBUTING.md) · [Report a security issue](./SECURITY.md)

## Credits

- **[Spicy Lyrics](https://github.com/Spikerko/spicy-lyrics)** by Spikerko is the source of Aurora's adapted syllable renderer under AGPL-3.0. The [Spicy Lyrics client SDK](https://developers.spicylyrics.org/docs/sdk) fetches community syncs and ships unmodified under its own license.
- **[Better Lyrics](https://github.com/better-lyrics/better-lyrics)** was the starting point for Aurora Lyrics and inspired parts of its interface. [Better Lyrics on the Chrome Web Store](https://chromewebstore.google.com/detail/better-lyrics-lyrics-for/effdbpeggelllpfkjppbokhmmiinhlmg).
- **[Apple Music Like Lyrics](https://github.com/amll-dev/applemusic-like-lyrics)** powers the Apple Music renderer and its spring scrolling.
- **Community contributors** time the lyrics you see in Aurora. Each community sync credits its maker and uploader. Lyrics from the Spicy Lyrics API display the source returned by the API.

Aurora Lyrics is an independent project, unaffiliated with and not endorsed by YouTube, Spicy Lyrics, Better Lyrics or AMLL. Adapted builds must retain the applicable upstream licenses and attribution.

[AGPL-3.0 license](./LICENSE) · [Third-party notices](./THIRD-PARTY-NOTICES.txt) · [Privacy policy](./PRIVACY.md)

Aurora Lyrics is free and will stay free. [Optional tips on Cash App](https://cash.app/$ajlol101) help cover maintenance. All features are available without a tip.
