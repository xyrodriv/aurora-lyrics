<p align="center">
  <img src="./icons/icon128.png" width="72" height="72" alt="">
</p>
<h1 align="center">Aurora Lyrics</h1>
<p align="center">
  Word-by-word lyrics for YouTube Music.<br>
  Read along in the Lyrics tab, in fullscreen or in a floating window.
</p>
<p align="center">
  <a href="https://chromewebstore.google.com/detail/ojpjfkckobooccdoajbkojnlojggmebi?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=readme_top"><strong>Add to Chrome</strong></a> &nbsp;·&nbsp;
  <a href="https://aurora-lyrics.com/#renderers"><strong>Live demo</strong></a> &nbsp;·&nbsp;
  <a href="https://discord.gg/aPMnHWmP4K">Discord</a>
</p>

[![Stage Mode following the words of SNAKE EYES by Aries in fullscreen](./previews/snake-eyes.webp)](https://aurora-lyrics.com/#renderers)

## One song, three lyric styles

[Play the same track in all three renderers](https://aurora-lyrics.com/#renderers) directly in your browser. Switch between **Spicy Lyrics**, **Apple Music (AMLL)** and **Better Lyrics (Braccato)** as the song plays to compare how the words light up and the lines scroll.

Open the extension, then go to **Add-ons → Aurora Lyrics → Renderer**. You can use Spicy Lyrics for **Word-by-word** tracks and Apple Music for **Line-by-line** tracks, or choose any other pairing.

## Start listening

1. [Install Aurora Lyrics](https://chromewebstore.google.com/detail/ojpjfkckobooccdoajbkojnlojggmebi?utm_source=github&utm_medium=referral&utm_campaign=readme_install) and refresh any open [YouTube Music](https://music.youtube.com/) tabs.
2. Play a song and open the **Youtube Music Lyrics** tab. If the sync includes word timings, each word lights up as it's sung. Otherwise, you may see whole lines highlighted together.
3. Open fullscreen for **Stage Mode**, or enable **PiP Lyrics** in Add-ons to follow along in another window.

YouTube Music Premium listeners can also switch between **Song** and **Video** in fullscreen when both are available. Aurora Lyrics itself is free. [Installation help](https://aurora-lyrics.com/install/)

## Make the player yours

<p align="center">
  <img src="./previews/kawarp.png" width="49%" alt="Kawarp backgrounds change color with the album cover">
  <img src="./previews/add-ons.png" width="49%" alt="The Add-ons page with individual controls for artwork, lyrics and playback">
</p>

- **Fullscreen** · Try Stage or Hits for an artwork layout, or watch a music video with Video + Lyrics or Video Background.
- **Artwork** · Let Kawarp pull colors from the current cover, or turn on animated artwork for supported albums.
- **Playback** · See what's queued with Next Up, save a note on a song or let Sleep Timer fade the music out.
- **Timing** · Open **Options → Sync & timing** to adjust one track. If every song feels late on your headphones, use **Global timing** instead. You can share offsets for eligible music videos when global timing is set to zero.

## Missing a sync?

Use **Request lyrics** on eligible tracks to ask the community for a word-by-word sync. If you've already timed the song yourself, you can load a local TTML or ALRC file. TTML export is limited to files you imported yourself.

[Meet the contributors](https://aurora-lyrics.com/stats/) · [Join the Discord](https://discord.gg/aPMnHWmP4K) · [Changelog](https://aurora-lyrics.com/changelog/) · [Report a bug](https://github.com/xyrodriv/aurora-lyrics/issues/new/choose)

## Development

<details>
<summary><strong>Build and test the extension locally</strong></summary>

Use Node.js 22 or newer. From the repository root, run

```sh
npm run build
```

The build downloads the pinned Spicy Lyrics client SDK, verifies its SHA-256 checksum and assembles the extension. You'll need internet access for the SDK. The standard build needs no separate dependency install.

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `build/aurora-lyrics-<version>/`. The ZIP is alongside that folder.
3. Refresh YouTube Music. After editing source files, rebuild, reload the extension and refresh the tab.

Run `npm test` for source checks and playback tests covering timing, Next Up and Song/Video switching. See [Contributing](./CONTRIBUTING.md) for the separate browser test.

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
