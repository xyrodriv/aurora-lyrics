/* Shared add-on catalogue.
 *
 * Loaded before content.js in the YouTube Music content script, and directly by
 * the standalone add-ons window. Keep it dependency-free: the entries use
 * chrome.runtime.getURL() and nothing else from the page.
 */
(() => {
"use strict";

const APPLE_THEME_ID = "apple-music";
const APPLE_THEME_NAME = "Aurora";

const AVAILABLE = [
  {
    id: APPLE_THEME_ID,
    name: APPLE_THEME_NAME,
    builtin: true,
    author: "Aurora Lyrics",
    category: "Themes",
    stars: 5,
    tags: ["theme", "apple", "player bar", "glass", "type", "lyrics column"],
    description: "Choose how YouTube Music looks, from the player controls and lyrics column to the colors and movement of your Kawarp background.",
    version: "1.0.0",
    lastUpdated: "2026-10-23",
    settings: [],
  },
  {
    id: "ytmod-artist-profiles",
    name: "Artist Profiles",
    author: "Aurora Lyrics",
    category: "Theme Snippets",
    stars: 5,
    tags: ["theme", "artist", "profiles", "banner", "parallax", "kawarp"],
    description: "Give artist banners more room. The artist’s name sits above the bio and playback controls, with songs, albums and videos lined up below.",
    version: "1.0.0",
    lastUpdated: "2026-12-19",
    cssUrl: chrome.runtime.getURL("src/extensions/artist-profiles.css"),
    jsUrl: chrome.runtime.getURL("src/extensions/artist-profiles.js"),
    settings: [
      { key: "artistVideo", label: "Animated banners", note: "Play the artist’s moving banner when Apple Music has one. Each one downloads about 10 MB. Sends the artist’s name to Aurora.", type: "toggle", default: true },
      { key: "artistParallax", label: "Banner parallax", note: "Move the photo more slowly as you scroll.", type: "toggle", default: true },
      { key: "artistDim", label: "Dim on scroll", type: "toggle", default: true },
      { key: "artistLogos", label: "Artist logos", note: "Show the artist’s own logo instead of their name when Apple Music has one. Sends the artist’s name to Aurora.", type: "toggle", default: true },
      { key: "artistColors", label: "Use banner colors in Kawarp", note: "Requires Kawarp. A custom background still takes priority.", type: "toggle", default: true },
    ],
  },
  {
    id: "ytmod-playlists",
    name: "Playlist Pages",
    author: "Aurora Lyrics",
    category: "Theme Snippets",
    stars: 5,
    tags: ["playlist", "cover", "layout", "tracks"],
    description: "Bring your playlist cover and colors up top. Browse numbered tracks and suggestions in a full-width list on desktop.",
    version: "1.0.0",
    lastUpdated: "2026-12-21",
    cssUrl: chrome.runtime.getURL("src/extensions/playlist-pages.css"),
    jsUrl: chrome.runtime.getURL("src/extensions/collection-pages.js"),
    settings: [
      { key: "playlistColors", label: "Use playlist cover for Kawarp", note: "While browsing a playlist, use its artwork instead of the current song. Custom backgrounds take priority.", type: "toggle", default: true },
      { key: "playlistSatoshi", label: "Satoshi font", note: "Off uses YouTube Music’s font, or the Spicy Lyrics font if you turned that on.", type: "toggle", default: false },
    ],
  },
  {
    id: "ytmod-albums",
    name: "Album Pages",
    author: "Aurora Lyrics",
    category: "Theme Snippets",
    stars: 5,
    tags: ["album", "cover", "artist", "tracks"],
    description: "Give each album a backdrop drawn from its cover, with artist details and a full-width track list on desktop.",
    version: "1.0.0",
    lastUpdated: "2026-12-21",
    cssUrl: chrome.runtime.getURL("src/extensions/album-pages.css"),
    jsUrl: chrome.runtime.getURL("src/extensions/collection-pages.js"),
    settings: [
      { key: "albumSatoshi", label: "Satoshi font", note: "Off uses YouTube Music’s font, or the Spicy Lyrics font if you turned that on.", type: "toggle", default: false },
    ],
  },
  {
    id: "ytmod-dynamic",
    name: "Kawarp",
    parentTheme: APPLE_THEME_ID,
    author: "Aurora Lyrics",
    category: "Themes",
    stars: 5,
    tags: ["theme", "dynamic", "kawarp", "artwork", "audio"],
    description: "Turns the playing track into a flowing, full-page Kawarp backdrop that can react to the music.",
    version: "1.1.0",
    lastUpdated: "2026-12-04",
    website: "https://kawarp.vercel.app/",
    jsUrl: chrome.runtime.getURL("src/extensions/dynamic.js"),
    settings: [
      { key: "backgroundStyle", label: "Background style", note: "Kawarp flows the cover itself. Aurora sky draws curtains of light in its colors.", type: "select", default: "kawarp", options: [
        { value: "kawarp", label: "Kawarp" },
        { value: "sky", label: "Aurora sky" },
      ] },
      // Each style keeps its own light and grain, because the same values look
      // very different on them.
      { key: "skySpeed", label: "Speed", min: 0.25, max: 3, step: 0.05, default: 2.3, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "sky" } },
      { key: "skyWave", label: "Wave height", min: 0, max: 2, step: 0.05, default: 0.55, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "sky" } },
      { key: "skySoftness", label: "Glow softness", min: 0.5, max: 2, step: 0.05, default: 0.85, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "sky" } },
      { key: "brightness", label: "Brightness", min: 0.5, max: 1.2, step: 0.01, default: 0.75, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "kawarp" } },
      { key: "skyBrightness", label: "Brightness", min: 0.5, max: 1.2, step: 0.01, default: 0.92, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "sky" } },
      { key: "saturation", label: "Saturation", min: 0.5, max: 2.5, step: 0.05, default: 1.25, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "kawarp" } },
      { key: "skySaturation", label: "Saturation", min: 0.5, max: 2.5, step: 0.05, default: 1.45, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "sky" } },
      { key: "blurPasses", label: "Blur passes", min: 2, max: 8, step: 1, default: 8, display: "passes", visibleWhen: { key: "backgroundStyle", value: "kawarp" } },
      { key: "warpIntensity", label: "Warp intensity", min: 0.2, max: 1, step: 0.05, default: 0.60, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "kawarp" } },
      // Grain in Kawarp's final output pass. 0 turns it off; 0.1 is the shader's
      // maximum.
      { key: "dithering", label: "Dithering", min: 0, max: 0.1, step: 0.01, default: 0.02, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "kawarp" } },
      { key: "skyDithering", label: "Dithering", min: 0, max: 0.1, step: 0.01, default: 0.03, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "sky" } },
      // Never sample the live video; keep the backdrop on the track's cover
      // art even for music videos.
      { key: "kawarpCoverArtOnly", label: "Cover art only (ignore video)", type: "toggle", default: false },
      // The same artwork tints the player bar and the sliders.
      { key: "artworkAccent", label: "Artwork glow and accent colour", type: "toggle", default: true },
      // Contrast applies to the Kawarp canvas AND the blurred image, like
      // brightness/saturation above. Keep it above the collapsible custom
      // background block so it stays visible with the image controls closed.
      { key: "contrast", label: "Contrast", min: 0.6, max: 1.6, step: 0.01, default: 1.15, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "kawarp" } },
      { key: "skyContrast", label: "Contrast", min: 0.6, max: 1.6, step: 0.01, default: 1.2, display: "decimal", visibleWhen: { key: "backgroundStyle", value: "sky" } },
      // Audio reaction is opt-in because it opens a Web Audio analyser. The
      // threshold is the loudness above which the flow starts to speed up;
      // below it, the flow eases down. Keep both above the custom background
      // block so the audio controls stay together.
      { type: "header", label: "Audio reaction" },
      { key: "audioReactive", label: "React to the music", note: "Loud passages speed the flow up; quiet passages let it slow down.", type: "toggle", default: false },
      { key: "audioReactiveThreshold", label: "Loudness threshold", note: "Lower values react sooner; higher values need louder passages.", min: 0, max: 1, step: 0.01, default: 0.65, display: "percent", childOf: "audioReactive" },
      // Custom background. The blob lives in IndexedDB; the
      // key is only the boolean "an image is set and should be used".
      // The disclosure keeps the image controls out of the way until they are
      // needed, instead of letting them trail off the Kawarp sliders.
      { type: "header", label: "Custom background", collapsible: true },
      { key: "customBg", label: "Background image", type: "file", default: false },
      { key: "customBgKawarp", label: "Use Kawarp on the image", type: "toggle", default: true },
      { key: "customBgBlur", label: "Blur", min: 0, max: 60, step: 1, default: 24, display: "pixels", disabledWhen: "customBgKawarp" },
    ],
  },
  {
    id: "ytmod-spicy-lyrics",
    name: "Aurora Lyrics",
    author: "Aurora Lyrics",
    category: "Extensions",
    stars: 5,
    tags: ["lyrics", "synced", "karaoke", "ttml"],
    // Terms of Service s5: naming the upstream as a dependency is allowed ("uses
    // or is built on Spicy Lyrics is fine"), but the listing must NOT read as
    // Spicy Lyrics' own product. The disclaimer under the title carries that, and
    // the github link points to THIS project because Spikerko's repo would imply
    // origin or endorsement.
    description: "Shows the lyrics of whatever you're playing, in time with the music — the words light up as they're sung. You can make the text bigger, change how it looks, and open a full-screen lyric view.",
    disclaimer: "Not affiliated with Spicy Lyrics · Unofficial",
    version: "0.2.0",
    lastUpdated: "2026-10-07",
    github: "https://github.com/xyrodriv/aurora-lyrics",
    jsUrl: chrome.runtime.getURL("src/extensions/aurora-lyrics.js"),
    settings: [
      // The ceiling is 600%. 130% is the intended look; 145% reads too big.
      { key: "size", label: "Lyric size", min: 0.75, max: 6.0, step: 0.05, default: 1.30, display: "percent" },
      // On-device English translation of non-English lines (Chrome 138+ desktop).
      // ON by default. It may download a language pack, but
      // only when a foreign line actually appears, and that is the song where
      // the second line earns its space.
      { key: "autoTranslate", label: "English translation of foreign lyrics", type: "toggle", default: true },
      // Only songs whose lyric file carries the romanization can show it.
      { key: "romanization", label: "Romanization", note: "Shows how lyrics in other alphabets sound, for songs that have it.", type: "toggle", default: true },
      // Holds the time of the last click. A newer one makes the page offer the setup again.
      { key: "translateSetupAt", label: "Translation download", note: "Try this if translations never showed up, or you closed the popup.", type: "action", action: "Try again",
        done: "Now play a song in another language on YouTube Music and pick Set up.", needs: "Translator", missing: "This browser can't translate lyrics.",
        visibleWhen: "autoTranslate", min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
      { key: "legibilityBackdrop", label: "Dark shade behind lyrics", type: "toggle", default: false },
      // Fade the line that has just ended and recede it slightly, the way Apple
      // Music and Spicy Lyrics do. Off leaves finished lines dim but in place.
      // Spicy's version is fullscreen-only, while Aurora can apply it in the
      // panel too because the setting belongs to the lyrics.
      { key: "fadePreviousLines", label: "Fade away previous lines", type: "toggle", default: false },
      { key: "fullscreenWide", label: "Wider fullscreen", note: "Bigger cover art, longer controls and thicker buttons.", type: "toggle", default: true },
      { key: "fullscreenLyricsGradient", label: "Fullscreen lyrics gradient", note: "Dims the backdrop for easier reading.", type: "toggle", default: true },
      // In-page fullscreen: the overlay stays inside the tab,
      // so the tab strip, other tabs and the rest of the desktop keep working
      // while the fullscreen view is up. Off by default — the native behaviour
      // is unchanged until it is switched on.
      { key: "fullscreenInPage", label: "Fullscreen stays inside the tab", type: "toggle", default: false },
      // Renderer: WHICH renderer draws WHICH kind of track. Each row is a named
      // choice rather than a boolean, so the order is explicit: Spicy Lyrics
      // first, then Apple Music, Better Lyrics and Aurora Lyrics. Existing installs are
      // migrated from amllWordTracks/spicyLineTracks by the add-on. This lives
      // in its own card so the two choices read as one decision, not as two
      // unrelated toggles buried among the display settings.
      { type: "header", label: "Renderer" },
      { key: "wordRenderer", label: "Word-by-word", type: "select", default: "spicy", options: [
        { value: "spicy", label: "Spicy Lyrics" },
        { value: "amll", label: "Apple Music" },
        { value: "braccato", label: "Better Lyrics" },
      ] },
      // The wave is a Braccato line-builder switch: only offer it when Better
      // Lyrics actually owns word-by-word tracks. It sits directly under the
      // Word-by-word row and stays in the DOM collapsed, so switching to Better
      // Lyrics animates it open instead of snapping the list.
      // Both switches below belong to the Better Lyrics engine, not to a
      // particular way of slicing the track, so they show for either renderer:
      // the word-by-word one and the line-by-line one.
      { key: "braccatoLetterWave", label: "Wavy letters", type: "toggle", default: false,
        visibleWhen: [
          { key: "wordRenderer", value: "braccato" },
          { key: "lineRenderer", value: "braccato" },
        ] },
      // ON by default. The halo cost measured on the live page is inside the
      // noise (109 fps with glow, 94 without), so this is a look preference, not
      // a performance knob. Shown whenever a Braccato renderer owns the track,
      // either the word-by-word one or the line-by-line one, because both come
      // out of the same engine.
      { key: "braccatoGlow", label: "Glow on sung words", type: "toggle", default: true,
        visibleWhen: [
          { key: "wordRenderer", value: "braccato" },
          { key: "lineRenderer", value: "braccato" },
        ] },
      // Off by default, which is how Apple Music style has always looked: the
      // wave on a long word runs on after the word is over. Line-by-line tracks have
      // no word waves, so only the word-by-word renderer shows it.
      { key: "amllFitWaves", label: "Quick word waves", note: "Long words finish their wave on time", type: "toggle", default: false,
        visibleWhen: [{ key: "wordRenderer", value: "amll" }] },
      { key: "lineRenderer", label: "Line-by-line", type: "select", default: "spicy", options: [
        { value: "spicy", label: "Spicy Lyrics" },
        { value: "amll", label: "Apple Music" },
        { value: "braccato", label: "Better Lyrics" },
      ] },
      { type: "header", label: "Scrolling" },
      // Shared by Spicy, Better Lyrics and Aurora Lyrics for either timing type.
      { key: "smoothScrolling", label: "Smooth scrolling", note: "Spicy Lyrics + Better Lyrics + Aurora Lyrics", type: "toggle", default: true },
      // The early-scroll lead is the Spicy line index only - Better Lyrics
      // runs its own scroll plan from its tick.
      { key: "scrollLeadEnabled", label: "Start scrolling early", note: "Only for the Spicy Lyrics renderer", type: "toggle", default: false },
      { key: "scrollLeadMs", label: "Early scroll lead", min: 0, max: 800, step: 10, default: 250, display: "milliseconds" },
      // NOTE: the MV blurred-backdrop brightness slider lives in AURORA BLOOM
      // (ytmod-dynamic), not here — that is where the backdrop controls live.
      // Aurora Lyrics reads it cross-add-on (see handleHostMessage).
      // NOTE: aurora-lyrics.js pins the vertical position at its -80px default,
      // so a stored value cannot shift the lyrics with no UI to undo it.
      // NOTE: lyric sources have a fixed priority: Aurora Community, then Spicy
      // Lyrics, then Unison, with LRCLIB last.
    ],
  },
  {
    id: "ytmod-smooth-motion",
    name: "Aurora Flow",
    author: "Aurora Lyrics",
    category: "Snippets",
    stars: 5,
    tags: ["snippet", "animation", "motion", "transitions", "ui", "smooth"],
    description: "Browse with subtle artwork zooms and smooth playlist entrances. Song tabs follow the direction you move, and the player eases into each new track.",
    version: "1.0.0",
    lastUpdated: "2026-09-28",
    jsUrl: chrome.runtime.getURL("src/extensions/smooth-motion.js"),
    // Aurora Flow is always on; every module (left panel reflow, search
    // suggestions, page transitions, micro-interactions) is force-enabled inside
    // smooth-motion.js, so the settings panel renders empty by design.
    settings: [],
  },
  {
    id: "ytmod-animated-art",
    name: "Animated Artwork",
    author: "Aurora Lyrics",
    category: "Extensions",
    stars: 5,
    tags: ["artwork", "cover", "animated", "apple music", "fullscreen"],
    description: "Apple Music's animated album covers, on the now-playing square and behind the fullscreen lyrics. Albums without one keep their normal cover, so nothing changes for them.",
    version: "1.0.0",
    lastUpdated: "2026-11-19",
    jsUrl: chrome.runtime.getURL("src/extensions/animated-art.js"),
    // No settings: installing and enabling the card IS the switch.
    settings: [],
  },
  {
    id: "ytmod-sleep-timer",
    name: "Sleep Timer",
    author: "Aurora Lyrics",
    category: "Extensions",
    stars: 5,
    tags: ["sleep", "timer", "fade", "volume", "playback"],
    description: "Fades the music out and optionally pauses it, so playback stops itself. Pick how long until the fade starts (or end of track), how long the fade takes, and whether to pause once it reaches silence.",
    version: "1.0.0",
    lastUpdated: "2026-09-16",
    jsUrl: chrome.runtime.getURL("src/extensions/sleep-timer.js"),
    // The add-on has its own control panel in the player bar, so settings here
    // would be duplicates. An empty array renders NO Settings section at all; the
    // add-on's own internal defaults still apply.
    settings: [],
  },
  {
    id: "ytmod-pip-lyrics",
    name: "PiP Lyrics",
    author: "Aurora Lyrics",
    category: "Extensions",
    stars: 5,
    tags: ["lyrics", "pip", "picture-in-picture", "always-on-top", "window"],
    description: "Puts the synced lyrics in a floating window that stays on top while you work in another tab. Draws them with the lyric style you picked, plays the music video, and fits any window size.",
    version: "2.0.0",
    lastUpdated: "2026-12-26",
    jsUrl: chrome.runtime.getURL("src/extensions/pip-lyrics.js"),
    // No preview clip: it would show real lyric text, and redistributing
    // copyrighted lyrics in the add-on art is avoidable risk. The preview slot
    // falls back to the brand mark.
    // No options: the window follows the lyric settings of Aurora Lyrics itself.
    settings: [],
  },
  {
    id: "ytmod-next-up",
    name: "Next Up",
    author: "Aurora Lyrics",
    category: "Extensions",
    stars: 5,
    tags: ["queue", "next", "up-next", "player-bar", "playback"],
    description: "Shows what plays next in the player bar, with its cover art. Click it to skip straight to that track.",
    version: "2.0.0",
    lastUpdated: "2026-10-26",
    jsUrl: chrome.runtime.getURL("src/extensions/next-up.js"),
    settings: [
      { key: "showArt", label: "Show the cover art", type: "toggle", default: true },
    ],
  },

  /* ---- Snippets ---------------------------------------------------------
     Small standalone tweaks that are NOT add-ons, but deliberately carry the
     SAME entry shape so they reuse the whole install / enable / disable
     pipeline (loadExtensionJS + the ytmod-ext enable/disable messages) and the
     same card UI. A snippet therefore runs only while it is INSTALLED and ON,
     exactly like an add-on — it is not an always-on tweak.
     The Snippets tab is just this category; nothing else special-cases it, so
     an empty category simply renders that tab's empty state.

     Two ideas that do not work here:

     1. Keeping the song playing on dislike. YTM rates AND advances the queue
        in one motion, so jumping back makes the track visibly switch away and
        return.

     2. Revealing YTM's hidden Song/Video switch. A free account's player
        ignores the redux action SET_PLAYBACK_CONTENT_MODE, and the other
        version's video id is NOT in the page data, so the pair would have to
        be resolved through the API. */
  {
    id: "snippet-track-toast",
    name: "Track-change notification",
    author: "Aurora Lyrics",
    category: "Snippets",
    stars: 5,
    tags: ["notification", "toast", "track change", "now playing"],
    description: "Shows a notification with the song, artist and cover art whenever a new track starts.",
    version: "0.2.0",
    lastUpdated: "2026-12-26",
    jsUrl: chrome.runtime.getURL("src/extensions/snippet-track-toast.js"),
    // No art: the card falls back to its monogram tile.
    settings: [],
  },
  {
    id: "snippet-centered-home",
    name: "Centered home",
    author: "Aurora Lyrics",
    category: "Snippets",
    stars: 5,
    tags: ["home", "layout", "centered", "headers", "chips", "sidebar"],
    description: "Centers the home page section headers and the filter chips.",
    version: "0.1.0",
    lastUpdated: "2026-10-19",
    jsUrl: chrome.runtime.getURL("src/extensions/snippet-centered-home.js"),
    // No art: the card falls back to its monogram tile.
    settings: [],
  },
  {
    id: "snippet-npv-panel",
    name: "Now Playing panel (NPV)",
    author: "Aurora Lyrics",
    category: "Snippets",
    stars: 5,
    tags: ["now playing", "npv", "panel", "sidebar", "cover art"],
    description: "Adds a side panel with cover art, song details and live lyrics. It works on the home page and in the song view, and collapses to a thin edge when you want the space back.",
    version: "0.1.0",
    lastUpdated: "2026-10-18",
    jsUrl: chrome.runtime.getURL("src/extensions/snippet-npv-panel.js"),
    // No art: the card falls back to its monogram tile.
    settings: [
      // Lives here rather than on the panel itself: it is a
      // preference, not a per-session action.
      { key: "kawarp", label: "Ambient background", type: "toggle", default: true },
    ],
  },
  {
    id: "snippet-lyric-preview",
    name: "Seek bar lyrics",
    author: "Aurora Lyrics",
    category: "Snippets",
    stars: 5,
    tags: ["lyrics", "seek", "preview", "playback"],
    description: "Hover over the progress bar to see which line plays there. Works in YouTube Music and fullscreen when Aurora Lyrics has synced lyrics for the song.",
    version: "0.1.0",
    lastUpdated: "2026-12-21",
    jsUrl: chrome.runtime.getURL("src/extensions/snippet-lyric-preview.js"),
    settings: [],
  },
  {
    id: "snippet-arrow-seek",
    name: "Arrow-key seeking",
    author: "Aurora Lyrics",
    category: "Snippets",
    stars: 5,
    tags: ["keyboard", "seek", "shortcuts", "playback"],
    description: "YouTube Music ignores the arrow keys on the player, so this claims them: Left/Right seek 5 seconds, hold Shift for 15. Typing is never intercepted.",
    version: "0.1.0",
    lastUpdated: "2026-10-20",
    jsUrl: chrome.runtime.getURL("src/extensions/snippet-arrow-seek.js"),
    settings: [
      // Seconds per ArrowLeft/ArrowRight press (Shift multiplies by 3).
      { key: "step", label: "Skip step", min: 1, max: 30, step: 1, default: 5, display: "seconds" },
    ],
  },
  {
    id: "snippet-gapless-playback",
    name: "Gapless playback [experimental]",
    author: "Aurora Lyrics",
    category: "Snippets",
    stars: 5,
    tags: ["audio", "playback", "queue", "gapless", "albums"],
    description: "Prepares the next song in your queue to reduce the pause between tracks. Can also cut a silent tail of 0.8 seconds or more before moving on; measuring it downloads the current track again.",
    version: "0.2.0",
    lastUpdated: "2026-12-03",
    jsUrl: chrome.runtime.getURL("src/extensions/snippet-gapless-playback.js"),
    settings: [
      { key: "trimSilence", label: "Trim short silence at track starts", type: "toggle", default: true },
      { key: "trimEndSilence", label: "Skip silence at the end of a track", type: "toggle", default: false },
    ],
  },
];

// Add-ons start enabled on install unless the catalog opts out.
const defaultEnabledFor = (ext) => !ext || ext.defaultEnabled !== false;

const DEFAULT_YT_PREFS = {
    font: false,
    scale: 1.2,
    compact: true,
    volume: false,
    noChips: false,
    tightHome: false,
    noCaptions: false,
    wideShelves: false,
    smallTitles: false,
    libHideEmpty: false,
    libBig: false,
    libWide: false,
    exploreWide: false,
    exploreMoods: false,
    exploreNoShortcuts: false,
    // Wider column on by default too: the lyrics get a usable measure without
    // anyone finding the lever first.
    songWide: true,
    songTabs: false,
    // Which of the four player-page layouts is drawn. A string, not a switch,
    // so loadYtPrefs() normalises it by hand (see the schema pass there).
    songLayout: "default",
    darkBar: false,
    customIcons: false,
    // Off: the circle is the one filled transport button on the new bar, and
    // the theme reads cleaner with the play control matching its neighbours.
    playCircle: false,
    dock: true,
    glassChrome: false,
    noDividers: true,
    // On by default: a progress line that moves once a second reads as broken
    // next to everything else on this page.
    smoothProgress: true,
  };

// Only changed settings are stored, so a new default would also reach people who
// never touched that setting. These are the defaults they installed with.
const LYRICS_ID = "ytmod-spicy-lyrics";
const EARLIER_LYRICS_DEFAULTS = { fullscreenWide: false, braccatoLetterWave: true };

// Runs once per profile. A new install has no lyrics add-on or settings yet, so
// it gets the current defaults.
async function keepEarlierDefaults() {
  const { ytmod_earlier_defaults_kept: done, ytmod_registry: registry = {}, ytmod_settings: settings = {} } =
    await chrome.storage.local.get(["ytmod_earlier_defaults_kept", "ytmod_registry", "ytmod_settings"]);
  if (done) return;
  const update = { ytmod_earlier_defaults_kept: true };
  if (registry[LYRICS_ID] || settings[LYRICS_ID]) {
    update.ytmod_settings = {
      ...settings,
      [LYRICS_ID]: { ...EARLIER_LYRICS_DEFAULTS, ...settings[LYRICS_ID] },
    };
  }
  await chrome.storage.local.set(update);
}

// The popup, full page and player can each be the first surface opened. One run
// is shared by every caller on the same page; a failed run can be tried again.
let seeding = null;
function seedDefaults() {
  seeding ??= runSeed().catch((error) => {
    seeding = null;
    throw error;
  });
  return seeding;
}

async function runSeed() {
  await keepEarlierDefaults();
  const { ytmod_registry: registry = {}, ytmod_defaults_seeded: seeded } =
    await chrome.storage.local.get(["ytmod_registry", "ytmod_defaults_seeded"]);
  if (seeded) return;
  for (const id of ["ytmod-spicy-lyrics", "ytmod-dynamic", "ytmod-animated-art"]) {
    const ext = AVAILABLE.find((item) => item.id === id);
    registry[id] ??= { enabled: true, version: ext.version, installedAt: Date.now() };
  }
  await chrome.storage.local.set({
    ytmod_registry: registry,
    ytmod_defaults_seeded: true,
    ytmod_animated_art_seeded: true,
  });
}

window.AURORA_ADDONS = { seedDefaults, DEFAULT_YT_PREFS, APPLE_THEME_ID, AVAILABLE, defaultEnabledFor };
})();
