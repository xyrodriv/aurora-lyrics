/*
 * PiP Lyrics: Aurora Lyrics in a floating, always-on-top window.
 *
 * The lyrics are drawn by the same renderer the panel is using. The panel shares
 * its content, settings and converters on the bus ("lyrics:pip"), and the engines
 * themselves run inside the floating window (pip-engines.js), because the page's
 * animation frames stop while its tab is in the background.
 *
 * The window is a separate document: fonts, styles and listeners all have to be
 * set up in it again. Everything one window owns lives in createSession().
 *
 * Runs in the page world (injected as <script src>).
 */
(function () {
  "use strict";
  // A second injection while this one is still live would duplicate the player-
  // bar button, the bus subscriptions and the message listener. The host removes
  // the <script> on disable, so teardown() releases this flag for the re-enable.
  if (window.__ym_pip_lyrics_loaded__) return;
  window.__ym_pip_lyrics_loaded__ = true;
  // Console branding: a red Aurora badge on every log, shaped like the
  // coloured tags Better Lyrics prints. Bound helpers keep the real call
  // site in DevTools instead of pointing at a wrapper.
  const AURORA_BADGE = "background:#dc2626;color:#fff;padding:1px 5px;border-radius:3px;font-weight:600";
  const alWarn = console.warn.bind(console, "%cAurora Lyrics", AURORA_BADGE);


  const EXT_ID = "ytmod-pip-lyrics";
  const SCRIPT_URL = (document.currentScript && document.currentScript.src) || "";
  const FONT_BASE = SCRIPT_URL ? new URL("fonts/", SCRIPT_URL).href : "";

  // False once the host has disabled the add-on. A pending whenYTMod() poll must
  // not bring the button or the subscriptions back after that.
  let active = true;

  // Bar glyph: a screen with the mini player docked in its corner. `iconParts`
  // rather than Material's one filled path, so it carries the bar's own 2.4
  // round weight (see addPlayerBarButton in public-api.js) instead of YouTube
  // Music's speaker-box shape.
  const ICON_PIP_PARTS = [
    { d: "M6 5h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z" },
    {
      d: "M13.7 12.2h3.4a1.1 1.1 0 0 1 1.1 1.1v2a1.1 1.1 0 0 1-1.1 1.1h-3.4a1.1 1.1 0 0 1-1.1-1.1v-2a1.1 1.1 0 0 1 1.1-1.1Z",
      mode: "fill",
    },
  ];

  /* ---- fullscreen transport glyphs ---------------------------------------
     The same icons as the fullscreen player in 08-fullscreen-controls. */
  const FS_STROKE = 2.6;
  const fsThick = (parts) => parts.map((part) => ({
    tag: part.tag,
    attrs: Object.assign(
      {
        fill: "none",
        stroke: "currentColor",
        "stroke-width": String(FS_STROKE),
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      },
      part.attrs
    ),
  }));
  const FS_SKIP_D = "M 19.467 19.905 C 20.008 19.905 20.463 19.746 21.005 19.426 L 33.61 12.023 C 34.533 11.482 35 10.817 35 9.993 C 35 9.158 34.545 8.53 33.61 7.977 L 21.005 0.574 C 20.463 0.254 19.998 0.094 19.456 0.094 C 18.374 0.094 17.475 0.917 17.475 2.418 L 17.475 9.49 C 17.315 8.898 16.873 8.408 16.135 7.977 L 3.529 0.574 C 3 0.254 2.533 0.094 1.993 0.094 C 0.911 0.094 0 0.917 0 2.418 L 0 17.582 C 0 19.083 0.91 19.906 1.993 19.906 C 2.533 19.906 3 19.746 3.529 19.426 L 16.135 12.023 C 16.861 11.593 17.315 11.088 17.475 10.485 L 17.475 17.582 C 17.475 19.083 18.386 19.906 19.467 19.906 L 19.467 19.905 Z";
  const PART_ICON_SHUFFLE = fsThick([
    { tag: "path", attrs: { d: "M3 17h2.4c2.1 0 3.4-1.2 4.6-3l3.1-4c1.2-1.8 2.5-3 4.6-3H20" } },
    { tag: "path", attrs: { d: "M3 7h2.4c2.1 0 3.4 1.2 4.6 3l3.1 4c1.2 1.8 2.6 3 4.6 3H20" } },
    { tag: "path", attrs: { d: "M17.2 4.3 20.2 7l-3 2.7" } },
    { tag: "path", attrs: { d: "M17.2 14.3 20.2 17l-3 2.7" } },
  ]);
  const PART_ICON_REPEAT = [
    { tag: "g", children: fsThick([
      { tag: "path", attrs: { d: "M3 9.5V8.5A3.5 3.5 0 0 1 6.5 5H20" } },
      { tag: "path", attrs: { d: "M17.2 2.3 20.2 5l-3 2.7" } },
      { tag: "path", attrs: { d: "M21 14.5v1A3.5 3.5 0 0 1 17.5 19H4" } },
      { tag: "path", attrs: { d: "M6.8 16.3 3.8 19l3 2.7" } },
    ]) },
  ];
  const PART_ICON_REPEAT_ONE = fsThick([
    { tag: "path", attrs: { d: "M11.1 10.4 12.8 9.2v5.9" } },
    { tag: "path", attrs: { d: "M10.9 15.1h3.8" } },
  ]);

  /* ---- play / pause morph -------------------------------------------------
     Ported from 08-fullscreen-controls: the glyph is TWO rounded quads that are
     interpolated point-by-point and re-emitted as path data every frame, so
     pause's two bars BECOME the play triangle instead of crossfading. Same
     shapes, same 260ms, same cubic ease. */
  const FS_PLAY_MORPH_MS = 260;
  const FS_PLAY_PAUSE_SHAPES = [
    { p: [2, 0, 8, 0, 8, 20, 2, 20], r: [2, 2, 2, 2] },
    { p: [10, 0, 16, 0, 16, 20, 10, 20], r: [2, 2, 2, 2] },
  ];
  const FS_PLAY_TRIANGLE_SHAPES = [
    { p: [2, 0, 9.5, 5, 9.5, 15, 2, 20], r: [2.2, 0, 0, 2.2] },
    { p: [6, 2.67, 17, 10, 6, 17.33, 6, 10], r: [0, 3.2, 0, 0] },
  ];
  function fsPlayMorphEase(t) {
    return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  function fsRoundedQuadPath(points, radii) {
    let d = "";
    for (let i = 0; i < 4; i++) {
      const pi = ((i + 3) % 4) * 2;
      const ci = i * 2;
      const ni = ((i + 1) % 4) * 2;
      const px = points[pi], py = points[pi + 1];
      const cx = points[ci], cy = points[ci + 1];
      const nx = points[ni], ny = points[ni + 1];
      const r = radii[i] || 0;
      const prevLen = Math.hypot(cx - px, cy - py);
      const nextLen = Math.hypot(nx - cx, ny - cy);
      const prevR = prevLen > 0 ? Math.min(r, prevLen / 2) : 0;
      const nextR = nextLen > 0 ? Math.min(r, nextLen / 2) : 0;
      const sx = prevLen > 0 ? cx + (px - cx) * (prevR / prevLen) : cx;
      const sy = prevLen > 0 ? cy + (py - cy) * (prevR / prevLen) : cy;
      const ex = nextLen > 0 ? cx + (nx - cx) * (nextR / nextLen) : cx;
      const ey = nextLen > 0 ? cy + (ny - cy) * (nextR / nextLen) : cy;
      d += (i === 0 ? "M" : "L") + sx.toFixed(2) + " " + sy.toFixed(2);
      d += "Q" + cx.toFixed(2) + " " + cy.toFixed(2) +
        " " + ex.toFixed(2) + " " + ey.toFixed(2);
    }
    return d + " Z";
  }
  function pipDrawPlayMorph(button, t) {
    const paths = button.querySelectorAll(".ym-pip-play-morph");
    if (paths.length < 2) return;
    for (let i = 0; i < 2; i++) {
      const from = FS_PLAY_PAUSE_SHAPES[i];
      const to = FS_PLAY_TRIANGLE_SHAPES[i];
      const points = [];
      const radii = [];
      for (let j = 0; j < 8; j++) points.push(from.p[j] + (to.p[j] - from.p[j]) * t);
      for (let j = 0; j < 4; j++) radii.push(from.r[j] + (to.r[j] - from.r[j]) * t);
      paths[i].setAttribute("d", fsRoundedQuadPath(points, radii));
    }
  }
  // t = 0 is pause (two bars), t = 1 is play (triangle), exactly as fullscreen.
  function pipSetPlayMorph(button, action, immediate) {
    if (!button) return;
    // Only on a change: calling this again would restart the ease from where it is.
    if (button.dataset.playState === action && immediate !== true) return;
    button.dataset.playState = action;
    label(button, action === "play" ? "Play" : "Pause");
    const target = action === "play" ? 1 : 0;
    let state = button.__pipPlayMorph;
    if (!state) state = button.__pipPlayMorph = { t: target, raf: 0 };
    const view = button.ownerDocument.defaultView;
    if (state.raf) { view.cancelAnimationFrame(state.raf); state.raf = 0; }
    const from = state.t;
    const reduced = view.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (immediate === true || reduced || Math.abs(target - from) < .001) {
      state.t = target;
      pipDrawPlayMorph(button, target);
      return;
    }
    const start = view.performance.now();
    const step = (now) => {
      if (!button.isConnected) { state.raf = 0; return; }
      const progress = Math.min(1, (now - start) / FS_PLAY_MORPH_MS);
      state.t = from + (target - from) * fsPlayMorphEase(progress);
      pipDrawPlayMorph(button, state.t);
      if (progress < 1) state.raf = view.requestAnimationFrame(step);
      else { state.t = target; state.raf = 0; }
    };
    state.raf = view.requestAnimationFrame(step);
  }
  function pipPlayMorphSvg(doc) {
    const svg = partSvg(doc, [], "0 0 18 20");
    for (let i = 0; i < 2; i++) {
      const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", "ym-pip-play-morph");
      path.setAttribute("d", fsRoundedQuadPath(
        FS_PLAY_PAUSE_SHAPES[i].p, FS_PLAY_PAUSE_SHAPES[i].r
      ));
      path.setAttribute("fill", "currentColor");
      svg.appendChild(path);
    }
    return svg;
  }

  // Build an SVG from part descriptors. Attributes are set one by one so the
  // stroke parts keep fill:none without a stylesheet rule having to fight the
  // generic "button svg { fill: currentColor }".
  function partSvg(doc, parts, viewBox, extraClass) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", viewBox || "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (extraClass) svg.setAttribute("class", extraClass);
    const add = (parent, part) => {
      const el = doc.createElementNS(NS, part.tag);
      const attrs = part.attrs || {};
      for (const key of Object.keys(attrs)) el.setAttribute(key, attrs[key]);
      if (part.children) part.children.forEach((child) => add(el, child));
      parent.appendChild(el);
      return el;
    };
    parts.forEach((part) => add(svg, part));
    return svg;
  }

  const KAWARP_OPTIONS = {
    warpIntensity: 1,
    blurPasses: 6,
    animationSpeed: 0.5,
    saturation: 1.5,
    // Dithering is the fixed kawarp-core default, not a user setting.
    transitionDuration: 1000,
    tintIntensity: 0,
    scale: 1.08,
    maxFps: 60,
  };

  // Ask the artwork CDN for a big thumbnail instead of the 60px bar one.
  function hiResArt(url) {
    if (!url || typeof url !== "string") return url;
    // Video thumbnails have a fixed size, and asking for another gives a 404.
    if (/^https?:\/\/i\d*\.ytimg\.com\//.test(url)) return url;
    if (/=w\d+(-h\d+)?/.test(url)) return url.replace(/=w\d+(-h\d+)?/, "=w1024-h1024");
    return url + "=w1024-h1024";
  }

  function player() {
    return (window.YTMod && window.YTMod.player) || null;
  }

  let whenYTModTries = 0;
  function whenYTMod(callback) {
    if (!active) return;
    if (window.YTMod && window.YTMod.player) return callback();
    // ~40s, then stop, or a page where the panel never loads keeps a 200ms timer
    // alive for the life of the tab.
    if (whenYTModTries++ >= 200) {
      alWarn("YTMod API never appeared; PiP Lyrics is not starting.");
      return;
    }
    setTimeout(() => whenYTMod(callback), 200);
  }

  function supported() {
    return typeof window.documentPictureInPicture !== "undefined" &&
           typeof window.documentPictureInPicture.requestWindow === "function";
  }

  function fontFaces() {
    if (!FONT_BASE) return "";
    const faces = [
      [400, "LyricsRegular.woff2"],
      [500, "LyricsMedium.woff2"],
      [600, "LyricsSemibold.woff2"],
      [700, "LyricsBold.woff2"],
    ];
    // PiP is a separate document and needs its own Satoshi declaration.
    const satoshi =
      "@font-face{font-family:'Satoshi';font-style:normal;font-weight:300 900;" +
      "font-display:swap;src:url('" + FONT_BASE + "Satoshi-Variable.woff2') format('woff2');}";
    return satoshi + faces.map(([weight, file]) =>
      "@font-face{font-family:'SpicyLyrics';font-style:normal;font-weight:" + weight +
      ";font-display:swap;src:url('" + FONT_BASE + file + "') format('woff2');}"
    ).join("");
  }

  function makeEl(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }


  const EASE = "cubic-bezier(.22, 1, .36, 1)";
  // Blocks that change place start gently: a fast start covers so much ground in
  // its first frame that it looks like a jump.
  const MOVE_EASE = "cubic-bezier(.45, 0, .25, 1)";
  const MOVE_MS = 520;

  const CSS = `
    @property --stage-end { syntax: "<length>"; inherits: false; initial-value: 30px; }
    @property --feather { syntax: "<number>"; inherits: false; initial-value: 0; }
    .pip-doc, .pip-doc body { margin: 0; height: 100%; overflow: hidden; background: #0d0c0e; }
    .pip {
      --ease: cubic-bezier(.22, 1, .36, 1);
      --edge: 16px;
      position: fixed;
      inset: 0;
      display: grid;
      box-sizing: border-box;
      overflow: hidden;
      isolation: isolate;
      color: #fff;
      font: 500 13px/1.3 "Satoshi", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      user-select: none;
    }
    .pip *, .pip *::before, .pip *::after { box-sizing: border-box; }
    .pip [hidden] { display: none !important; }

    .pip-kawarp {
      position: absolute;
      inset: 0;
      z-index: -2;
      width: 100%;
      height: 100%;
      opacity: 0;
      filter: brightness(.5);
      transition: opacity .6s ease-out;
    }
    .pip-kawarp.ready { opacity: 1; }

    /* ---- picture ---- */
    .pip-media {
      grid-area: media;
      position: relative;
      width: var(--media-w);
      height: var(--media-h);
      overflow: hidden;
      border-radius: 10px;
      background: rgba(255, 255, 255, .06);
      transform-origin: 0 0;
    }
    .pip-cover, .pip-cover img, .pip-video {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .pip-video { opacity: 0; transition: opacity .3s ease-out; }
    /* Not before its first frame, or the cover would blink out to nothing. */
    .pip[data-video="on"] .pip-video.live { opacity: 1; }
    /* The last frame of a video that has just gone, fading over what replaces it. */
    .pip .pip-ghost { position: absolute; inset: 50% auto auto 50%; z-index: 1; max-width: none; object-fit: cover; translate: -50% -50%; }
    .pip[data-media="thumb"] .pip-media { width: 44px; height: 44px; border-radius: 7px; }
    .pip[data-media="top"] .pip-media { border-radius: 0; }
    .pip[data-media="solo"] .pip-media, .pip[data-media="side"] .pip-media {
      box-shadow: 0 14px 40px rgba(0, 0, 0, .42);
      transition: box-shadow .5s ease;
    }
    .pip[data-media="behind"] .pip-media {
      position: absolute;
      inset: 0;
      z-index: -1;
      width: 100%;
      height: 100%;
      border-radius: 0;
      background: #000;
    }
    .pip-media::after {
      content: "";
      position: absolute;
      inset: 0;
      background: rgba(8, 7, 9, .62);
      opacity: 0;
      transition: opacity .3s ease-out;
    }
    .pip[data-media="behind"][data-lyrics="on"] .pip-media::after { opacity: 1; }

    /* ---- title ---- */
    .pip-head { grid-area: head; display: flex; align-items: center; gap: 8px; min-width: 0; height: 44px; }
    .pip-names { flex: 1; min-width: 0; }
    .pip-title, .pip-artist { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pip-title { font-size: 15px; font-weight: 700; letter-spacing: -.01em; }
    .pip-artist { color: rgba(255, 255, 255, .66); }
    .pip-artist:empty { display: none; }

    /* ---- buttons ---- */
    .pip-icon {
      display: grid;
      flex: none;
      place-items: center;
      width: 34px;
      height: 34px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: none;
      color: inherit;
      cursor: pointer;
      transition: transform .16s var(--ease), background-color .16s ease, color .2s ease, opacity .2s ease;
    }
    .pip-icon svg { width: 19px; height: 19px; overflow: visible; }
    .pip-icon:active { transform: scale(.92); }
    .pip :is(button, input):focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    @media (hover: hover) { .pip-icon:hover { background: rgba(255, 255, 255, .12); } }
    .pip-stage-toggle { margin-right: -6px; color: rgba(255, 255, 255, .6); }
    .pip-stage-toggle[data-on="true"] { color: #fff; }
    .pip-stage-toggle svg { width: 23px; height: 20px; }
    .pip-stage-toggle path { transform-box: view-box; transform-origin: center; transition: transform .36s cubic-bezier(.2, .85, .25, 1); }
    .pip-stage-frame { transform: scale(.86); }
    .pip-stage-toggle[data-on="true"] .pip-stage-frame { transform: scale(1.06); }
    .pip-stage-toggle[data-on="true"] .pip-stage-wave { transform: scaleY(1.32); }
    .pip-like svg path { fill: transparent; transition: fill .2s ease; }
    .pip-like[data-on="true"] svg path { fill: currentColor; }
    .pip-play { width: 46px; height: 46px; }
    .pip-play svg { width: 24px; height: 27px; }
    .pip-skip { width: 40px; height: 40px; }
    .pip-skip svg { width: 27px; height: 16px; }
    .pip-prev svg { transform: scaleX(-1); }
    .pip-toggle { color: rgba(255, 255, 255, .5); }
    .pip-toggle[data-on="true"] { color: #fff; }
    .pip-toggle::after {
      content: "";
      position: absolute;
      width: 4px;
      height: 4px;
      margin-top: 28px;
      border-radius: 50%;
      background: currentColor;
      opacity: 0;
      transition: opacity .2s ease;
    }
    .pip-toggle[data-on="true"]::after { opacity: 1; }
    .pip-repeat-one { opacity: 0; transition: opacity .2s ease; }
    .pip-repeat[data-mode="one"] .pip-repeat-one { opacity: 1; }
    .pip-off { opacity: 0; transition: opacity .16s ease; }
    [data-off="true"] .pip-off, .pip-video-toggle[data-on="false"] .pip-off { opacity: 1; }
    [data-off="true"] .pip-wave { opacity: 0; }

    /* ---- controls ---- */
    .pip-controls { grid-area: controls; container-type: inline-size; min-width: 0; }
    .pip-seek { position: relative; display: flex; align-items: center; gap: 9px; height: 24px; }
    .pip-time {
      min-width: 28px;
      color: rgba(255, 255, 255, .66);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .pip-seek > .pip-time:nth-of-type(2) { text-align: right; }
    .pip-seek > .pip-range { transform-origin: 0 0; }
    .pip-range {
      appearance: none;
      flex: 1;
      min-width: 0;
      height: 20px;
      margin: 0;
      background: none;
      cursor: pointer;
    }
    .pip-range::-webkit-slider-runnable-track {
      height: 4px;
      border-radius: 4px;
      background: linear-gradient(90deg, #fff var(--fill, 0%), rgba(255, 255, 255, .24) var(--fill, 0%));
      transition: height .16s var(--ease);
    }
    .pip-range:is(:hover, :active)::-webkit-slider-runnable-track { height: 7px; }
    .pip-range::-webkit-slider-thumb { appearance: none; width: 12px; height: 7px; background: none; }
    .pip-tip {
      position: absolute;
      bottom: 26px;
      left: 0;
      padding: 3px 7px;
      border-radius: 6px;
      background: #fff;
      color: #111;
      font-size: 11px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      opacity: 0;
      transform: translate(-50%, 3px);
      transition: opacity .14s ease, transform .16s var(--ease);
      pointer-events: none;
    }
    .pip-tip.on { opacity: 1; transform: translate(-50%, 0); }
    .pip-row { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 50px; }
    .pip-side { display: flex; align-items: center; min-width: 0; }
    .pip-transport { display: flex; align-items: center; gap: 4px; }
    .pip-volume { justify-content: flex-end; gap: 4px; }
    .pip-volume .pip-range {
      flex: 0 1 60px;
      transition: opacity .2s ease-out, display .2s allow-discrete;
      @starting-style { opacity: 0; }
    }
    /* Line the glyphs up with the edge of the text, not their round hit areas. */
    .pip-like, .pip-mute { margin-right: -7px; }
    .pip-video-toggle { margin-left: -7px; }
    /* The next song, in the corner that is empty while there are no lyrics. */
    .pip-next {
      display: none;
      align-items: center;
      gap: 9px;
      min-width: 0;
      max-width: 100%;
      margin-right: 12px;
      padding: 0;
      border: 0;
      border-radius: 6px;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      opacity: 0;
      transition: transform .16s var(--ease), opacity .25s ease-out, display .25s allow-discrete;
    }
    .pip[data-media="solo"] .pip-next:not([hidden]) {
      display: flex;
      opacity: 1;
      @starting-style { opacity: 0; }
    }
    .pip-next:active { transform: scale(.97); }
    .pip-next img { flex: none; width: 32px; height: 32px; border-radius: 5px; object-fit: cover; }
    .pip-next-names { min-width: 0; font-size: 11px; line-height: 1.35; }
    .pip-next-names > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pip-next-label { color: rgba(255, 255, 255, .6); }
    .pip-next-title { font-weight: 700; color: rgba(255, 255, 255, .86); transition: color .16s ease; }
    @media (hover: hover) { .pip-next:hover .pip-next-title { color: #fff; } }
    @container (max-width: 440px) {
      .pip-next img, .pip .pip-video-toggle:not([hidden]) + .pip-next { display: none !important; }
    }
    @container (max-width: 370px) { .pip .pip-next { display: none !important; } }
    @container (max-width: 420px) { .pip-volume .pip-range { display: none; opacity: 0; } }
    @container (max-width: 310px) {
      .pip-transport { gap: 0; }
      .pip-toggle { width: 30px; height: 30px; }
      .pip-skip { width: 36px; height: 36px; }
      .pip-play { width: 42px; height: 42px; }
    }
    @container (max-width: 225px) { .pip-toggle { display: none; } }

    /* ---- lyrics ---- */
    .pip-stage {
      grid-area: stage;
      position: relative;
      min-width: 0;
      min-height: 0;
      margin: 0 calc(-1 * var(--edge));
      overflow: hidden;
    }
    /* Every renderer keeps its own side padding. Take it back out, so the words
       start on the same edge as the title. */
    .pip-engine { --inset: 0px; position: absolute; inset: 0 calc(var(--edge) - var(--inset)); animation: pip-engine-in .3s ease-out; }
    @keyframes pip-engine-in { from { opacity: 0; } }
    .pip-engine[data-renderer="spicy"] { --inset: 22px; }
    .pip-engine[data-renderer="amll"] { --inset: 20px; }
    .pip-engine[data-renderer="braccato"] { --inset: 24px; }
    .pip-panel { position: absolute; inset: 0; animation: none !important; }
    .pip-panel::before, .pip-panel::after { display: none; }
    .pip-spicy { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: none; color-scheme: normal; }
    .pip.ad .pip-engine { opacity: .25; }
    .pip-stage {
      -webkit-mask-image: linear-gradient(transparent, #000 26px, #000 calc(100% - var(--stage-end)), transparent calc(100% - var(--stage-end) + 30px));
      mask-image: linear-gradient(transparent, #000 26px, #000 calc(100% - var(--stage-end)), transparent calc(100% - var(--stage-end) + 30px));
    }
    #ym-sl-panel.pip-panel .ym-sl-braccato { padding-inline: 14px; }
    #ym-sl-panel.pip-panel #ym-sl-amll-host {
      visibility: visible;
      pointer-events: auto;
      --amll-lp-font-size: calc(clamp(17px, 7.2cqw, 40px) * var(--ym-sl-amll-scale, 1));
    }
    #ym-sl-panel.pip-panel #ym-sl-amll-host :is(.FmKaba_bgWrapper, .FmKaba_lyricBgLine) { visibility: revert-layer !important; }
    .pip-skeleton {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 22px;
      padding: 0 var(--edge);
      opacity: 0;
      transition: opacity .2s ease-out;
      pointer-events: none;
    }
    .pip[data-state="loading"] .pip-skeleton { opacity: 1; transition-delay: .25s; }
    .pip-skeleton i { height: 20px; border-radius: 6px; background: rgba(255, 255, 255, .1); animation: pip-wait 1.4s ease-in-out infinite alternate; }
    .pip-skeleton i:nth-child(2) { animation-delay: .12s; }
    .pip-skeleton i:nth-child(3) { animation-delay: .24s; }
    .pip-skeleton i:nth-child(4) { animation-delay: .36s; }
    .pip-skeleton i:nth-child(5) { animation-delay: .48s; }
    .pip:not([data-state="loading"]) .pip-skeleton i { animation: none; }
    @keyframes pip-wait { to { opacity: .45; } }
    .pip-jump {
      position: absolute;
      bottom: 34px;
      left: 50%;
      z-index: 6;
      padding: 8px 14px;
      border: 0;
      border-radius: 99px;
      background: #fff;
      color: #111;
      font: 700 12px/1 "Satoshi", system-ui, sans-serif;
      cursor: pointer;
      opacity: 0;
      transform: translate(-50%, 8px);
      transition: opacity .16s ease, transform .22s var(--ease);
    }
    .pip-jump.on { opacity: 1; transform: translate(-50%, 0); }
    .pip-jump.on:active { transform: translate(-50%, 0) scale(.97); }
    .pip-sheet {
      position: absolute;
      inset: 0;
      overflow-y: auto;
      padding: 34px 0 60px;
      scrollbar-width: none;
      font-family: var(--ym-sl-lyric-font, "SpicyLyrics"), "Satoshi", sans-serif;
      font-size: calc(clamp(16px, 5.4cqw, 28px) * var(--scale, 1));
      font-weight: 700;
      line-height: 1.3;
      user-select: text;
    }
    .pip-sheet-line { margin: 0 0 .7em; }
    .pip-sheet-line > .line-singer { display: block; margin-bottom: .2em; font-size: .5em; opacity: .7; }
    .pip-sheet-translation { display: block; margin-top: .15em; font-size: .62em; font-weight: 600; opacity: .7; }
    .pip-sheet-translation:empty { display: none; }

    .pip-notice { grid-area: notice; color: rgba(255, 255, 255, .66); text-align: center; }
    .pip-notice:empty, .pip[data-lyrics="on"] .pip-notice { display: none; }

    /* ---- stack ---- */
    .pip[data-layout="stack"] {
      grid-template: "media head" auto "stage stage" minmax(0, 1fr) "controls controls" auto / auto minmax(0, 1fr);
      column-gap: 11px;
      padding: 14px var(--edge) 8px;
    }
    .pip[data-layout="stack"][data-media="top"] {
      grid-template: "media" auto "head" auto "stage" minmax(0, 1fr) "controls" auto / minmax(0, 1fr);
      padding-top: 0;
    }
    .pip[data-media="top"] .pip-media { margin: 0 calc(-1 * var(--edge)) 10px; }
    .pip[data-layout="stack"][data-media="behind"] {
      grid-template: "head" auto "stage" minmax(0, 1fr) "controls" auto / minmax(0, 1fr);
    }

    /* ---- wide ---- */
    .pip[data-layout="wide"] {
      --edge: 24px;
      grid-template:
        ". stage" minmax(0, 1fr)
        "media stage" auto
        "head stage" auto
        "controls stage" auto
        "end stage" minmax(0, 1fr) / var(--column) minmax(0, 1fr);
      column-gap: 28px;
      padding: 0 var(--edge);
    }
    .pip[data-layout="wide"] .pip-head { margin-top: 14px; }

    /* ---- stage mode: the picture fills its side and melts into the backdrop ---- */
    .pip[data-media="hero"] .pip-media {
      position: absolute;
      left: 0;
      top: 0;
      z-index: -1;
      margin: 0;
      border-radius: 0;
      --feather: 1;
    }
    /* Also on while the picture leaves, so its soft edge never snaps to a hard one. */
    .pip[data-feather] .pip-media {
      -webkit-mask-image: linear-gradient(var(--feather-to), #000 46%,
        rgba(0, 0, 0, calc(1 - .15 * var(--feather))) 58%,
        rgba(0, 0, 0, calc(1 - .5 * var(--feather))) 74%,
        rgba(0, 0, 0, calc(1 - .85 * var(--feather))) 89%,
        rgba(0, 0, 0, calc(1 - var(--feather))) 100%);
      transition: --feather ${MOVE_MS}ms ease;
    }
    .pip[data-feather="down"] .pip-media { --feather-to: to bottom; }
    .pip[data-feather="side"] .pip-media { --feather-to: to right; }
    /* Bigger than the box where the box crops it, so the hidden part is there to
       be uncovered when the box changes shape. */
    .pip[data-media="hero"] .pip-cover img, .pip[data-media="hero"] .pip-video {
      inset: 50% auto auto 50%;
      width: var(--pic-w);
      height: var(--pic-h);
      max-width: none;
      translate: -50% -50%;
    }
    .pip[data-media="hero"] .pip-video:not(.pip-ghost) { width: var(--clip-w); height: var(--clip-h); }
    .pip[data-media="hero"] .pip-media::after {
      background: linear-gradient(transparent 42%, rgba(8, 7, 9, .62));
      opacity: 1;
    }
    .pip[data-layout="stack"][data-media="hero"] {
      grid-template: "." calc(var(--media-h) - 66px) "head" auto "stage" minmax(0, 1fr) "controls" auto / minmax(0, 1fr);
      padding-top: 0;
    }
    /* Under a cover the lyrics run to the bottom of the window, and the controls
       come in over them on hover. */
    .pip[data-layout="stack"][data-media="hero"][data-video="off"] .pip-controls {
      position: relative;
      z-index: 1;
      transition: opacity .28s ease;
    }
    .pip[data-layout="stack"][data-media="hero"][data-video="off"] .pip-head > .pip-icon { transition: transform .16s var(--ease), background-color .16s ease, opacity .28s ease; }
    .pip[data-layout="stack"][data-media="hero"][data-video="off"]:not(.awake, :has(:focus-visible)) :is(.pip-controls, .pip-head > .pip-icon) { opacity: 0; }
    .pip[data-layout="stack"][data-media="hero"][data-video="off"]:not([data-hold]) .pip-stage {
      grid-row: 3 / 5;
      margin-bottom: -8px;
      --stage-end: 116px;
      transition: --stage-end .28s ease;
    }
    .pip[data-layout="stack"][data-media="hero"][data-video="off"]:not([data-hold], .awake, :has(:focus-visible)) .pip-stage { --stage-end: 30px; }
    .pip[data-layout="stack"][data-media="hero"][data-video="off"] .pip-jump { bottom: 96px; }
    /* The current line sits higher here (data-lift). Spicy and Apple Music keep it
       at a set share of their own height (--line), so starting them above the
       visible area puts it at --line-y without leaving a gap at the bottom. */
    .pip-stage[data-lift] .pip-engine { top: min(0px, (var(--line-y) - var(--line) * 100%) / (1 - var(--line))); }
    .pip-engine { --line: 0; --line-y: 0px; }
    .pip-engine[data-renderer="spicy"] { --line: .36; --line-y: 62px; }
    .pip-engine[data-renderer="amll"] { --line: .42; --line-y: 62px; }
    /* Better Lyrics cannot scroll its first line down, so it moves its own target. */
    .pip-stage[data-lift] #ym-sl-panel.pip-panel .ym-sl-braccato { padding-top: 0; --blyrics-target-scroll-pos-ratio: .22; }
    /* A video on top keeps its whole picture, and only its last bit fades. The
       title would sit on the video, so just the buttons are left, on hover. */
    .pip[data-video="on"][data-feather="down"] .pip-media {
      -webkit-mask-image: linear-gradient(#000 70%,
        rgba(0, 0, 0, calc(1 - .2 * var(--feather))) 79%,
        rgba(0, 0, 0, calc(1 - .6 * var(--feather))) 89%,
        rgba(0, 0, 0, calc(1 - var(--feather))) 100%);
    }
    .pip[data-layout="stack"][data-media="hero"][data-video="on"] {
      grid-template: "." calc(var(--media-h) - 14px) "stage" minmax(0, 1fr) "controls" auto / minmax(0, 1fr);
    }
    .pip[data-layout="stack"][data-media="hero"][data-video="on"] .pip-head {
      position: absolute;
      grid-area: auto;
      left: var(--edge);
      right: var(--edge);
      top: calc(var(--media-h) - 58px);
      z-index: 1;
    }
    .pip-names { transition: opacity .2s ease, visibility .2s; }
    .pip[data-layout="stack"][data-media="hero"][data-video="on"] .pip-names { opacity: 0; visibility: hidden; }
    .pip[data-layout="stack"][data-media="hero"][data-video="on"]:not(.awake, :has(:focus-visible)) .pip-head > .pip-icon { opacity: 0; }
    .pip[data-layout="stack"][data-media="hero"][data-video="on"]:not(.awake, :has(:focus-visible)) .pip-media::after { opacity: 0; }
    /* The lyrics stay where they were until they have faded out. */
    .pip[data-hold] .pip-stage {
      position: absolute;
      grid-area: auto;
      left: var(--stage-left);
      top: var(--stage-top);
      width: var(--stage-width);
      height: var(--stage-height);
      margin: 0 !important;
    }
    .pip[data-layout="wide"][data-media="hero"] {
      grid-template: ". stage" minmax(0, 1fr) "head stage" auto "controls stage" auto / var(--column) minmax(0, 1fr);
      padding-bottom: 10px;
    }
    .pip[data-layout="wide"][data-media="hero"] .pip-stage { margin-bottom: -10px; }
    /* Away from the window only the title stays, down in the corner. */
    .pip[data-layout="wide"][data-media="hero"] :is(.pip-head, .pip-controls) {
      transition: opacity .28s ease, transform .5s cubic-bezier(.45, 0, .25, 1);
    }
    .pip[data-layout="wide"][data-media="hero"]:not(.awake, :has(:focus-visible)) .pip-controls { opacity: 0; }
    .pip[data-layout="wide"][data-media="hero"]:not(.awake, :has(:focus-visible)) .pip-head { transform: translateY(70px); }
    .pip[data-layout="wide"][data-media="hero"] .pip-head > .pip-icon { transition: transform .16s var(--ease), background-color .16s ease, opacity .28s ease; }
    .pip[data-layout="wide"][data-media="hero"]:not(.awake, :has(:focus-visible)) .pip-head > .pip-icon { opacity: 0; }

    /* ---- no lyrics: the picture takes over ---- */
    .pip[data-media="solo"], .pip[data-layout="wide"][data-media="solo"] {
      grid-template:
        "." minmax(0, 1fr)
        "media" auto
        "head" auto
        "notice" auto
        "controls" auto
        "end" minmax(0, 1fr) / var(--column);
      justify-content: center;
      padding: 0 20px;
    }
    .pip[data-media="solo"] .pip-stage {
      position: absolute;
      grid-area: auto;
      margin: 0;
      left: var(--stage-left);
      top: var(--stage-top);
      z-index: -1;
      width: var(--stage-width);
      height: var(--stage-height);
      opacity: 0;
      visibility: hidden;
      transition: opacity .2s ease-out, visibility .2s;
    }
    .pip[data-media="solo"] .pip-head { margin-top: 14px; }
    .pip[data-media="solo"] .pip-media { justify-self: center; }
    .pip[data-media="solo"] .pip-notice { padding: 6px 0 2px; text-align: left; }

    /* ---- mini ---- */
    .pip[data-layout="mini"] {
      --edge: 12px;
      grid-template: "stage" minmax(0, 1fr) / minmax(0, 1fr);
      padding: 0 var(--edge);
    }
    .pip[data-layout="mini"] .pip-head, .pip[data-layout="mini"] .pip-controls {
      position: absolute;
      left: 0;
      right: 0;
      z-index: 5;
      padding: 0 var(--edge);
      opacity: 0;
      transition: opacity .18s ease-out, transform .28s var(--ease);
    }
    .pip[data-layout="mini"] .pip-head {
      top: 0;
      height: 52px;
      background: linear-gradient(rgba(8, 7, 9, .92), rgba(8, 7, 9, .8) 70%, transparent);
      transform: translateY(-12px);
    }
    .pip[data-layout="mini"] .pip-controls {
      bottom: 0;
      padding-top: 14px;
      background: linear-gradient(transparent, rgba(8, 7, 9, .86) 26%);
      transform: translateY(14px);
    }
    .pip[data-layout="mini"]:is(.awake, :has(:focus-visible)) :is(.pip-head, .pip-controls) { opacity: 1; transform: none; }
    .pip[data-layout="mini"][data-media="thumb"] .pip-media { display: none; }
    /* Where the song is, while the controls are away. */
    .pip[data-layout="mini"]::after {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2px;
      background: #fff;
      opacity: .7;
      transform: scaleX(var(--played, 0));
      transform-origin: 0 0;
      transition: opacity .18s ease;
    }
    .pip[data-layout="mini"].awake::after { opacity: 0; }
    .pip[data-layout="mini"] .pip-row { height: 44px; }
    .pip[data-layout="mini"][data-lyrics="none"][data-media="thumb"] {
      grid-template: "media" auto "names" auto "notice" auto / minmax(0, 1fr);
      place-content: center;
      justify-items: center;
      gap: 8px;
    }
    .pip[data-layout="mini"][data-lyrics="none"] .pip-stage { display: none; }
    .pip[data-layout="mini"][data-lyrics="none"][data-media="thumb"] .pip-media { display: block; width: min(38vh, 38vw); height: min(38vh, 38vw); }
    .pip[data-layout="mini"][data-media="behind"] .pip-notice { display: none; }

    @media (prefers-reduced-motion: reduce) {
      .pip *, .pip *::before, .pip *::after { animation: none !important; }
      .pip[data-layout="mini"] :is(.pip-head, .pip-controls) { transform: none; }
    }
  `;

  function button(doc, className, name, icon) {
    const el = makeEl(doc, "button", className);
    el.type = "button";
    el.appendChild(icon);
    label(el, name);
    return el;
  }
  function label(el, name) {
    if (el.title === name) return;
    el.title = name;
    el.setAttribute("aria-label", name);
  }
  function slider(doc, name, max) {
    const input = makeEl(doc, "input", "pip-range");
    input.type = "range";
    input.min = "0";
    input.max = String(max);
    input.value = "0";
    input.setAttribute("aria-label", name);
    return input;
  }
  // Paint the part of a slider that is behind its thumb.
  function fill(input) {
    input.style.setProperty("--fill", (Number(input.value) / Number(input.max)) * 100 + "%");
  }
  function skipIcon(doc) {
    return partSvg(doc, [{ tag: "path", attrs: { d: FS_SKIP_D, fill: "currentColor" } }], "0 0 35 20");
  }
  // className marks strokes a state shows or hides, like the slash on a muted speaker.
  function strokeIcon(doc, paths) {
    return partSvg(doc, paths.map(([d, className]) => ({
      tag: "path",
      attrs: Object.assign({
        d, fill: "none", stroke: "currentColor", "stroke-width": "2.2", "stroke-linecap": "round", "stroke-linejoin": "round",
      }, className ? { class: className } : null),
    })));
  }
  // The same glyph as fullscreen's Stage Mode button.
  function stageIcon(doc) {
    const path = (className, d) => ({ tag: "path", attrs: {
      class: className, d, fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round",
    } });
    return partSvg(doc, [
      path("pip-stage-frame", "M8 4H5a2 2 0 0 0-2 2v2.5 M20 4h3a2 2 0 0 1 2 2v2.5 M3 15.5V18a2 2 0 0 0 2 2h3 M25 15.5V18a2 2 0 0 1-2 2h-3"),
      ...[2, 5, 8, 4, 2].map((height, i) => path("pip-stage-wave", `M${8 + i * 3} ${12 - height / 2}v${height}`)),
    ], "0 0 28 24");
  }
  const ICON_HEART = [["M12 20.2C7.6 16.9 3.5 13.6 3.5 9.4A4.6 4.6 0 0 1 8.1 4.8c1.6 0 3 .8 3.9 2.1.9-1.3 2.3-2.1 3.9-2.1a4.6 4.6 0 0 1 4.6 4.6c0 4.2-4.1 7.5-8.5 10.8Z"]];
  const ICON_VIDEO = [["M5.5 6h8A2.5 2.5 0 0 1 16 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 3 15.5v-7A2.5 2.5 0 0 1 5.5 6Z"], ["m16 11 5-3v8l-5-3"], ["M4 3.5 20.5 20.5", "pip-off"]];
  const ICON_SPEAKER = [["M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z"], ["M15.5 9.2a4 4 0 0 1 0 5.6", "pip-wave"], ["M18.3 6.5a8 8 0 0 1 0 11", "pip-wave"], ["m16 9.5 5 5m0-5-5 5", "pip-off"]];

  /* ---- lyric engines --------------------------------------------------------
     Each one draws the same content the panel draws, through the panel's own
     converters (the "lyrics:pip" bridge), with its code running in this window.
     They share one shape:
       tick(lyricMs, paused)  every frame
       translations()         translated text arrived or changed
       settings()             a lyric setting changed
       jump()                 return to the current line
       destroy() */

  const ENGINE_LABELS = { spicy: "Spicy Lyrics", amll: "Apple Music", braccato: "Better Lyrics" };

  // The wrapper the panel's stylesheet expects around a renderer.
  function enginePanel(doc, host, extraClass) {
    const panel = makeEl(doc, "div", "ym-sl-panel SpicyRenderer pip-panel" + (extraClass ? " " + extraClass : ""));
    panel.id = "ym-sl-panel";
    const container = makeEl(doc, "div", "LyricsContainer");
    panel.appendChild(container);
    host.appendChild(panel);
    return { panel, container };
  }

  async function createAmll(ctx, host, content) {
    const { win, doc, bridge } = ctx;
    const mod = await ctx.engines.amll();
    if (!ctx.alive(host)) return null;
    ctx.addCss("amll", bridge.amll.css());
    const { container } = enginePanel(doc, host);
    const surface = makeEl(doc, "div");
    surface.id = "ym-sl-amll-host";
    const align = bridge.amll.alignPosition;
    surface.style.setProperty("--amll-align-y", align * 100 + "%");
    container.appendChild(surface);

    let textScale = bridge.settings().textScale;
    surface.style.setProperty("--ym-sl-amll-scale", String(textScale));
    const player = new mod.LyricPlayer();
    player.setNativeLineMotion(false);
    player.setFitWordEffects(bridge.settings().fitWordEffects);
    player.setHidePassedLines(bridge.settings().fadePreviousLines);
    player.setWordFadeWidth(0.5);
    player.setAlignPosition(align);
    player.setOverscanPx(150);
    player.getElement().style.height = "100%";
    surface.appendChild(player.getElement());
    const rebuild = player.rebuildLyricView.bind(player);
    player.rebuildLyricView = (time) => {
      const result = rebuild(time);
      bridge.amll.labelSingers(player);
      return result;
    };
    bridge.amll.guardSize(player);

    // The engine measures its own element while it is still detached, so give it
    // the real viewport now and on every resize.
    const measure = (layout) => {
      const width = surface.clientWidth;
      const height = surface.clientHeight;
      if (!width || !height) return;
      player.size[0] = width;
      player.size[1] = height;
      if (!layout) return;
      try { player.layoutCalculator.updateUnmeasuredHeights(player.defaultLineHeight); } catch (e) {}
      try { player.calcLayout("resize"); } catch (e) {}
    };
    measure(false);
    const sizes = new win.ResizeObserver(() => measure(true));
    sizes.observe(surface);

    const lines = bridge.amll.lines(content);
    if (!lines.length) { sizes.disconnect(); throw new Error("No timed lines for the Apple Music renderer."); }
    const ownBackgrounds = bridge.amll.configure(player, content, lines);
    const gradient = mod.LyricLineRenderMode.GRADIENT;
    const at = ctx.lyricMs();
    player.setLyricLines(lines, at);
    if (ownBackgrounds) bridge.amll.timeBackgrounds(player, gradient, at);
    player.calcLayout("continuous-scroll");
    player.update(0);
    bridge.amll.labelSingers(player);
    bridge.amll.refreshTranslations(player);
    const credits = bridge.credits(content);
    if (credits) player.getBottomLineElement().appendChild(credits);

    surface.addEventListener("click", (event) => {
      const element = event.target.closest(".FmKaba_lyricLine");
      const group = element && (player.currentLyricGroups || [])
        .find((item) => item && item.mainLine && item.mainLine.getElement() === element);
      if (!group) return;
      const line = group.mainLine.getLine();
      bridge.seekLyric(line.__ymSeekStartMs ?? line.startTime);
      player.resetScroll();
    });

    let last = 0;
    return {
      tick(ms, paused) {
        const now = win.performance.now();
        const delta = last ? Math.min(64, now - last) : 16;
        last = now;
        if (paused === player.getIsPlaying()) {
          if (paused) player.pause();
          else player.resume();
        }
        player.setCurrentTime(ms, false);
        if (ownBackgrounds) bridge.amll.timeBackgrounds(player, gradient, ms);
        player.update(delta);
        ctx.setJump(!!player.scrollState.isAutoAlignSuspended);
      },
      translations() { bridge.amll.refreshTranslations(player); },
      settings() {
        const next = bridge.settings();
        player.setFitWordEffects(next.fitWordEffects);
        player.setHidePassedLines(next.fadePreviousLines);
        if (next.textScale === textScale) return;
        const ratio = next.textScale / textScale;
        textScale = next.textScale;
        surface.style.setProperty("--ym-sl-amll-scale", String(textScale));
        player.rescaleText(ratio);
      },
      jump() { player.resetScroll(); },
      destroy() {
        sizes.disconnect();
        try { player.dispose(); } catch (e) {}
      },
    };
  }

  async function createBraccato(ctx, host, content) {
    const { win, doc, bridge } = ctx;
    const mod = await ctx.engines.braccato();
    if (!ctx.alive(host)) return null;
    ctx.addCss("braccato", bridge.braccato.css(mod.CSS));
    const { panel, container } = enginePanel(doc, host, "BraccatoRenderer");
    const scroller = makeEl(doc, "div", "LyricsContent");
    const mount = makeEl(doc, "div", "ym-sl-braccato");
    scroller.appendChild(mount);
    container.appendChild(scroller);

    const renderer = mod.createLyricsRenderer({
      document: doc,
      window: win,
      mount,
      layout: "scroll",
      host: {
        isViewVisible: () => !bridge.adActive(),
        isLoaderActive: () => false,
        syncAdState: () => bridge.adActive(),
        getScrollElement: () => scroller,
        setResumeAffordanceVisible: (visible) => ctx.setJump(!!visible),
        seek: (seconds) => bridge.seekLyric(Number(seconds) * 1000),
        log() {},
      },
    });

    let lyrics = [];
    const lineElements = () => {
      const list = mount.querySelector(".blyrics-container");
      return list ? [...list.children].filter((el) => el.classList.contains("blyrics--line")) : [];
    };
    const translate = () => {
      lineElements().forEach((element, index) => {
        const text = lyrics[index] && lyrics[index].translation;
        if (text) mod.injectTranslation(doc, element, text, bridge.braccato.translationLanguage);
        else mod.removeTranslation?.(element);
      });
    };
    const fill = () => {
      const settings = bridge.settings();
      panel.classList.toggle("ym-sl-no-glow", !settings.glow);
      panel.classList.toggle("ym-sl-hide-sung", settings.fadePreviousLines);
      panel.classList.toggle("ym-sl-depth-blur", settings.performanceMode !== "low");
      scroller.style.setProperty("--ym-sl-lyrics-scale", String(settings.size));
      // Read when a line is built, so this has to come before setLyrics.
      mod.setThemeSettings?.(new Map([["blyrics-letter-wave", String(settings.letterWave)]]));
      lyrics = bridge.braccato.lyrics(content);
      renderer.setLyrics(lyrics, {
        songKey: bridge.songKey(),
        noLyrics: !lyrics.length,
        songwriters: bridge.songwriters(),
        mount,
      });
      lineElements().forEach((element, index) => {
        element.querySelector(":scope > .line-singer")?.remove();
        const label = bridge.singerLabel(lyrics[index] && lyrics[index].singer);
        if (label) element.prepend(label);
      });
      bridge.braccato.romanize(doc, renderer.lines, lyrics, mod.injectRomanization);
      translate();
      const list = mount.querySelector(".blyrics-container");
      list?.querySelectorAll(":scope > .blyrics-credits").forEach((el) => el.remove());
      const credits = list && bridge.credits(content);
      if (credits) {
        credits.classList.add("blyrics-credits");
        list.appendChild(credits);
      }
      renderer.relayout();
    };
    fill();

    let lastAt = 0;
    let lastMs = -1000;
    let waves = bridge.settings().letterWave;
    return {
      tick(ms) {
        const now = win.performance.now();
        // The engine's sweeps are compositor animations. The panel drives it at
        // this same rate; a jump in time never waits.
        if (Math.abs(ms - lastMs) < 250 && now - lastAt < bridge.braccato.driveIntervalMs) return;
        lastAt = now;
        lastMs = ms;
        renderer.tick(ms / 1000, bridge.braccato.tickOptions(Date.now()));
      },
      translations() {
        lyrics = bridge.braccato.lyrics(content);
        translate();
        renderer.relayout();
      },
      settings() {
        const settings = bridge.settings();
        if (settings.letterWave !== waves) {
          waves = settings.letterWave;
          fill();
          return;
        }
        panel.classList.toggle("ym-sl-no-glow", !settings.glow);
        panel.classList.toggle("ym-sl-hide-sung", settings.fadePreviousLines);
        panel.classList.toggle("ym-sl-depth-blur", settings.performanceMode !== "low");
        scroller.style.setProperty("--ym-sl-lyrics-scale", String(settings.size));
        renderer.relayout();
      },
      jump() { renderer.resumeAutoscroll(); },
      resize() { renderer.relayout(); },
      destroy() { renderer.destroy(); },
    };
  }

  // Spicy Lyrics itself runs in an extension frame, exactly as it does in the
  // panel. Resolves once the frame has accepted the lyrics.
  function createSpicy(ctx, host, content) {
    const { win, doc, bridge } = ctx;
    return new Promise((resolve, reject) => {
      const frame = makeEl(doc, "iframe", "pip-spicy");
      frame.title = "Spicy Lyrics";
      const send = (message) => ctx.engines.post(frame, message);
      let ready = false;
      let lastMs = -1;
      const stop = () => {
        win.clearTimeout(timer);
        win.removeEventListener("message", onMessage);
        frame.remove();
      };
      const fail = (message) => {
        stop();
        reject(new Error(message));
      };
      const engine = {
        tick(ms) {
          if (ms === lastMs) return;
          lastMs = ms;
          send({ type: "aurora-spicy:time", positionMs: ms });
        },
        translations() { send({ type: "aurora-spicy:translations", translations: bridge.spicy.translations() }); },
        settings() { send(Object.assign({ type: "aurora-spicy:settings" }, bridge.settings())); },
        jump() { send({ type: "aurora-spicy:jumpToCurrent" }); },
        destroy: stop,
      };
      const onMessage = (event) => {
        if (event.source !== frame.contentWindow) return;
        const data = event.data || {};
        if (data.type === "aurora-spicy:ready" && !ready) {
          ready = true;
          win.clearTimeout(timer);
          engine.translations();
          resolve(engine);
        } else if (data.type === "aurora-spicy:jump") {
          ctx.setJump(data.visible === true);
        } else if (data.type === "aurora-spicy:seek") {
          bridge.seekLyric(data.positionMs);
        } else if (data.type === "aurora-spicy:togglePlay") {
          player()?.togglePlay?.();
        } else if (data.type === "aurora-spicy:request") {
          bridge.openRequest();
        } else if (data.type === "aurora-spicy:error") {
          if (ready) ctx.engineFailed(new Error(data.message || "Spicy Lyrics stopped."));
          else fail(data.message || "Spicy Lyrics could not read these lyrics.");
        }
      };
      win.addEventListener("message", onMessage);
      const timer = win.setTimeout(() => fail("Spicy Lyrics did not start."), 5000);
      frame.addEventListener("load", () => {
        const settings = bridge.settings();
        send(Object.assign(bridge.spicy.load(content), settings));
        send(Object.assign({ type: "aurora-spicy:time", positionMs: ctx.lyricMs() }, settings));
      });
      frame.src = bridge.spicy.url;
      host.appendChild(frame);
    });
  }

  // Lyrics with no timing: a plain sheet that drifts along with the song and
  // stops drifting for a while when it is scrolled by hand.
  function createPlain(ctx, host, content) {
    const { win, doc, bridge } = ctx;
    const { panel } = enginePanel(doc, host);
    panel.replaceChildren();
    const sheet = makeEl(doc, "div", "pip-sheet");
    const rows = [];
    content.forEach((line, index) => {
      const text = bridge.lineText(line);
      if (!text.trim()) return;
      const row = makeEl(doc, "p", "pip-sheet-line");
      row.dir = "auto";
      const singer = bridge.singerLabel(line.Singer);
      if (singer) row.appendChild(singer);
      row.appendChild(doc.createTextNode(text));
      const translation = makeEl(doc, "span", "pip-sheet-translation");
      row.appendChild(translation);
      rows.push({ index, translation });
      sheet.appendChild(row);
    });
    const credits = bridge.credits(content);
    if (credits) sheet.appendChild(credits);
    panel.appendChild(sheet);
    const translations = () => rows.forEach((row) => { row.translation.textContent = bridge.translation(row.index); });
    const settings = () => sheet.style.setProperty("--scale", String(bridge.settings().textScale));
    translations();
    settings();
    let heldUntil = 0;
    let lastTop = -1;
    const hold = () => { heldUntil = win.performance.now() + 6000; };
    sheet.addEventListener("wheel", hold, { passive: true });
    sheet.addEventListener("pointerdown", hold, { passive: true });
    return {
      tick(ms, paused) {
        const duration = Number(player()?.getDurationMs?.()) || 0;
        if (paused || !duration || win.performance.now() < heldUntil) return;
        const top = Math.round((sheet.scrollHeight - sheet.clientHeight) * Math.min(1, ms / duration));
        if (top === lastTop) return;
        lastTop = top;
        sheet.scrollTop = top;
      },
      translations,
      settings,
      jump() { heldUntil = 0; },
      destroy() {},
    };
  }

  const ENGINES = { spicy: createSpicy, amll: createAmll, braccato: createBraccato, plain: createPlain };

  /* ---- window layout --------------------------------------------------------
     Three shapes, picked from the window's size:
       mini   lyrics only; the title and controls come in over them on hover
       stack  title, lyrics, controls from top to bottom
       wide   cover or video with its controls on the left, lyrics on the right
     A music video gets the best spot each shape has. When a stacked window has
     no height to spare it plays behind the lyrics instead of squeezing them. */
  const STORE_KEY = "aurora-pip";
  const HEAD_HEIGHT = 52;
  const CONTROLS_HEIGHT = 78;
  const STAGE_MIN_HEIGHT = 150;

  function pickLayout(w, h) {
    if (w >= 600 && h >= 300 && w / h >= 1.25) return "wide";
    if (h < 360 || w < 280) return "mini";
    return "stack";
  }

  // Where the picture goes and how big it is, from the window alone, so the
  // answer can never depend on what is currently on screen and flip back.
  function pickMedia(layout, w, h, hasLyrics, ratio, stageMode) {
    const video = ratio > 0;
    const shape = video ? ratio : 1;
    if (layout === "mini") return { place: video ? "behind" : "thumb", width: 0, height: 0 };
    if (stageMode && hasLyrics) {
      if (layout === "wide") return { place: "hero", width: w * 0.54, height: h, column: w * 0.46 - 24 };
      const height = video ? w / shape : Math.min(w, h * 0.52);
      return { place: "hero", width: w, height: Math.min(height, h - CONTROLS_HEIGHT - STAGE_MIN_HEIGHT) };
    }
    if (layout === "wide" && hasLyrics) {
      const room = h - 48 - HEAD_HEIGHT - CONTROLS_HEIGHT - 32;
      const width = Math.min(w * (video ? 0.5 : 0.42), room * shape);
      return { place: "side", width, height: width / shape, column: Math.max(236, width) };
    }
    if (hasLyrics) {
      if (!video) return { place: "thumb", width: 0, height: 0 };
      const height = Math.min(w / shape, h * 0.46);
      const left = h - height - HEAD_HEIGHT - CONTROLS_HEIGHT - 44;
      return left >= STAGE_MIN_HEIGHT ? { place: "top", width: w, height } : { place: "behind", width: 0, height: 0 };
    }
    const room = h - 40 - HEAD_HEIGHT - CONTROLS_HEIGHT - 48;
    const width = Math.min(w - 40, room * shape, 560);
    return { place: "solo", width, height: width / shape, column: Math.min(w - 40, Math.max(260, width)) };
  }

  function readStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function writeStore(patch) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(Object.assign(readStore(), patch))); } catch (e) {}
  }

  // The tab's own player video. A song without a picture still leaves an empty
  // element behind, so it has to have real dimensions.
  function findLiveVideo() {
    const video = document.querySelector("ytmusic-player video") ||
      document.querySelector("#movie_player video");
    return video && video.videoWidth > 0 ? video : null;
  }

  // YTMod's flag can lag a pause by a moment; the element itself cannot.
  function playerPaused() {
    const media = [...document.querySelectorAll("video")].find((el) => el.duration > 1 && el.readyState >= 2);
    return media ? media.paused : !!player()?.isPaused?.();
  }

  function clock(ms) {
    const total = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
  }

  /* ---- one open window ------------------------------------------------------
     Everything that belongs to a window lives in its session, so closing it
     cannot leave a timer, a frame loop or a captured video behind. */
  function createSession(win) {
    const doc = win.document;
    const store = readStore();
    const cleanups = [];
    const on = (target, type, handler, options) => {
      target.addEventListener(type, handler, options);
      cleanups.push(() => target.removeEventListener(type, handler, options));
    };
    const reduced = () => win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let closed = false;

    // ---- document
    doc.title = "Aurora Lyrics";
    doc.documentElement.lang = document.documentElement.lang || "en";
    doc.documentElement.classList.add("pip-doc");
    const sheets = new Map();
    const addCss = (name, text) => {
      if (sheets.has(name)) return;
      const style = doc.createElement("style");
      style.textContent = text;
      // The shell always stays last, so its rules win a tie.
      doc.head.insertBefore(style, sheets.get("shell") || null);
      sheets.set(name, style);
    };
    addCss("shell", fontFaces() + CSS);

    const root = makeEl(doc, "div", "pip");
    let canvas = makeEl(doc, "canvas", "pip-kawarp");
    const media = makeEl(doc, "div", "pip-media");
    const cover = makeEl(doc, "div", "pip-cover");
    const mirror = makeEl(doc, "video", "pip-video");
    mirror.muted = true;
    mirror.playsInline = true;
    media.append(cover, mirror);

    const head = makeEl(doc, "div", "pip-head");
    const names = makeEl(doc, "div", "pip-names");
    const title = makeEl(doc, "div", "pip-title");
    const artist = makeEl(doc, "div", "pip-artist");
    names.append(title, artist);
    const like = button(doc, "pip-icon pip-like", "Like", strokeIcon(doc, ICON_HEART));
    const stageToggle = button(doc, "pip-icon pip-stage-toggle", "Stage Mode", stageIcon(doc));
    head.append(names, stageToggle, like);

    const stage = makeEl(doc, "div", "pip-stage");
    const skeleton = makeEl(doc, "div", "pip-skeleton");
    [78, 54, 88, 63, 71].forEach((width) => {
      const bar = makeEl(doc, "i");
      bar.style.width = width + "%";
      skeleton.appendChild(bar);
    });
    const jump = makeEl(doc, "button", "pip-jump", "Jump to current");
    jump.type = "button";
    jump.inert = true;
    stage.append(skeleton, jump);
    const notice = makeEl(doc, "div", "pip-notice");
    notice.setAttribute("role", "status");

    const controls = makeEl(doc, "div", "pip-controls");
    const seekRow = makeEl(doc, "div", "pip-seek");
    const now = makeEl(doc, "span", "pip-time", "0:00");
    const total = makeEl(doc, "span", "pip-time", "0:00");
    const seek = slider(doc, "Seek", 1000);
    const tip = makeEl(doc, "div", "pip-tip");
    seekRow.append(now, seek, total, tip);
    const row = makeEl(doc, "div", "pip-row");
    const videoToggle = button(doc, "pip-icon pip-video-toggle", "Hide video", strokeIcon(doc, ICON_VIDEO));
    const shuffle = button(doc, "pip-icon pip-toggle pip-shuffle", "Shuffle", partSvg(doc, PART_ICON_SHUFFLE));
    const prev = button(doc, "pip-icon pip-skip pip-prev", "Previous", skipIcon(doc));
    const play = button(doc, "pip-icon pip-play", "Pause", pipPlayMorphSvg(doc));
    const next = button(doc, "pip-icon pip-skip", "Next", skipIcon(doc));
    const repeat = button(doc, "pip-icon pip-toggle pip-repeat", "Repeat", partSvg(doc, PART_ICON_REPEAT.concat(PART_ICON_REPEAT_ONE)));
    repeat.querySelectorAll("svg > path").forEach((path) => path.classList.add("pip-repeat-one"));
    const left = makeEl(doc, "div", "pip-side");
    const upNext = makeEl(doc, "button", "pip-next");
    upNext.type = "button";
    upNext.hidden = true;
    const upNextArt = makeEl(doc, "img");
    upNextArt.alt = "";
    const upNextNames = makeEl(doc, "span", "pip-next-names");
    const upNextTitle = makeEl(doc, "span", "pip-next-title");
    upNextNames.append(makeEl(doc, "span", "pip-next-label", "Up next"), upNextTitle);
    upNext.append(upNextArt, upNextNames);
    left.append(videoToggle, upNext);
    const middle = makeEl(doc, "div", "pip-transport");
    middle.append(shuffle, prev, play, next, repeat);
    const right = makeEl(doc, "div", "pip-side pip-volume");
    const mute = button(doc, "pip-icon pip-mute", "Mute", strokeIcon(doc, ICON_SPEAKER));
    const volume = slider(doc, "Volume", 100);
    right.append(volume, mute);
    row.append(left, middle, right);
    controls.append(seekRow, row);

    root.append(canvas, media, head, stage, notice, controls);
    doc.body.appendChild(root);

    // ---- playback
    const lyricMs = () => {
      const position = player()?.getPositionMs?.();
      if (!Number.isFinite(position)) return null;
      return Math.max(0, position - (bridge ? bridge.offsetMs(position) : 0));
    };
    const skipTo = (deltaMs) => {
      const p = player();
      const position = p?.getPositionMs?.();
      if (!Number.isFinite(position)) return;
      const duration = Number(p.getDurationMs?.()) || Infinity;
      p.seek(Math.max(0, Math.min(duration - 500, position + deltaMs)));
      win.setTimeout(refresh, 60);
    };
    const togglePlay = () => {
      player()?.togglePlay?.();
      win.setTimeout(refresh, 60);
    };
    const setVolume = (value) => {
      const level = Math.max(0, Math.min(1, value));
      if (!bridge?.setVolume(level)) {
        const p = player();
        if (level > 0 && p?.getVolume?.().muted) p.setMuted(false);
        p?.setVolume?.(level);
      }
      refresh();
    };
    const readVolume = () => {
      const info = player()?.getVolume?.() || {};
      const level = bridge?.volume() ?? (Number.isFinite(info.media) ? info.media : (Number(info.slider) || 0) / 100);
      return { level, muted: !!info.muted };
    };
    const toggleMute = () => {
      if (!bridge?.toggleMute()) player()?.setMuted?.(!readVolume().muted);
      refresh();
    };
    const toggleLike = () => {
      if (!bridge) return;
      const liked = bridge.toggleLike();
      setLiked(liked);
      likeHeldUntil = win.performance.now() + 1500;
      if (liked && !reduced()) {
        like.firstChild.animate(
          [{ transform: "scale(.7)" }, { transform: "scale(1.22)", offset: 0.45 }, { transform: "scale(1)" }],
          { duration: 420, easing: EASE }
        );
      }
    };
    let likeHeldUntil = 0;
    const setLiked = (liked) => {
      if (like.dataset.on === String(liked)) return;
      like.dataset.on = String(liked);
      like.setAttribute("aria-pressed", String(liked));
      label(like, liked ? "Remove like" : "Like");
    };

    // Clicking a control must not leave focus on it, or Space would press that
    // control again instead of pausing. Tabbing to one still works.
    on(root, "mousedown", (event) => { if (event.target.closest("button")) event.preventDefault(); });
    on(play, "click", togglePlay);
    on(prev, "click", () => player()?.previous?.());
    on(next, "click", () => player()?.next?.());
    on(upNext, "click", () => player()?.next?.());
    on(like, "click", toggleLike);
    on(mute, "click", toggleMute);
    on(shuffle, "click", () => { kit?.clickPlayerButton?.("shuffle"); win.setTimeout(refresh, 80); });
    on(repeat, "click", () => {
      kit?.clickPlayerButton?.("repeat");
      if (!reduced()) {
        repeat.firstChild.animate(
          [{ transform: "rotate(0deg)" }, { transform: "rotate(180deg)" }],
          { duration: 420, easing: EASE }
        );
      }
      win.setTimeout(refresh, 80);
    });
    on(videoToggle, "click", () => {
      const mode = bridge?.playbackMode() || "";
      const show = videoToggle.dataset.on !== "true";
      // With both versions available this is YouTube Music's own switch.
      // Otherwise it only hides the picture here.
      if (mode) bridge.setPlaybackMode(show ? "video" : "song");
      if (show || !mode) {
        store.video = show;
        writeStore({ video: show });
      }
      syncVideo();
      arrange(true);
      win.setTimeout(refresh, 80);
    });
    const toggleStage = () => {
      if (stageToggle.hidden) return;
      store.stage = !store.stage;
      writeStore({ stage: store.stage });
      arrange(true);
    };
    on(stageToggle, "click", toggleStage);
    on(jump, "click", () => { engine?.jump(); setJump(false); });

    let seeking = false;
    const showTip = () => {
      const at = Number(seek.value) / 1000;
      const text = clock(at * (Number(player()?.getDurationMs?.()) || 0));
      tip.textContent = text;
      tip.style.left = seek.offsetLeft + at * seek.offsetWidth + "px";
      tip.classList.add("on");
    };
    on(seek, "input", () => { seeking = true; fill(seek); showTip(); });
    on(seek, "change", () => {
      const duration = Number(player()?.getDurationMs?.()) || 0;
      if (duration) player().seek(Math.round((Number(seek.value) / 1000) * duration));
      tip.classList.remove("on");
      // Hold the thumb until the player has taken the new position.
      win.setTimeout(() => { seeking = false; }, 350);
    });
    // Dragging already moved the thumb, so refresh() sees nothing left to paint.
    on(volume, "input", () => { fill(volume); setVolume(Number(volume.value) / 100); });
    [seek, volume].forEach((input) => on(input, "pointerup", () => win.setTimeout(() => input.blur(), 0)));

    const onKey = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === " " && target.closest?.("button:focus-visible")) return;
      const inRange = target.localName === "input";
      const actions = {
        " ": togglePlay,
        k: togglePlay,
        ArrowLeft: () => (event.shiftKey ? player()?.previous?.() : skipTo(-5000)),
        ArrowRight: () => (event.shiftKey ? player()?.next?.() : skipTo(5000)),
        ArrowUp: () => setVolume(readVolume().level + 0.05),
        ArrowDown: () => setVolume(readVolume().level - 0.05),
        n: () => player()?.next?.(),
        p: () => player()?.previous?.(),
        m: toggleMute,
        l: toggleLike,
        s: toggleStage,
      };
      if (!actions[key] || (inRange && key.startsWith("Arrow"))) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat && !key.startsWith("Arrow")) return;
      actions[key]();
    };
    on(doc, "keydown", onKey, true);
    // A click inside a renderer's frame takes the keyboard with it. Take it back
    // so the shortcuts keep working.
    on(win, "blur", () => win.setTimeout(() => {
      if (!closed && doc.activeElement?.localName === "iframe") win.focus();
    }, 0));

    on(doc.documentElement, "mouseenter", () => root.classList.add("awake"));
    on(doc.documentElement, "mouseleave", () => root.classList.remove("awake"));

    // ---- layout
    let shape = "";
    let hasLyrics = true;
    let videoOn = false;
    // Every block that keeps its size travels on its own. Moving the rows as a
    // whole would leave their contents to jump when a row changes width.
    const BLOCKS = [media, names, stageToggle, like, now, seek, total, left, middle, right];
    const STRETCHED = [media, seek];
    function arrange(animate, resizing) {
      const w = win.innerWidth;
      const h = win.innerHeight;
      if (!w || !h) return;
      const layout = pickLayout(w, h);
      const ratio = videoOn && mirror.videoWidth ? mirror.videoWidth / mirror.videoHeight : videoOn ? 16 / 9 : 0;
      const spot = pickMedia(layout, w, h, hasLyrics, ratio, store.stage === true);
      // Without lyrics there is nothing to share the window with, and a mini
      // window has no room for a second picture layout.
      stageToggle.hidden = !hasLyrics || layout === "mini";
      const staged = String(store.stage === true);
      if (stageToggle.dataset.on !== staged) {
        stageToggle.dataset.on = staged;
        stageToggle.setAttribute("aria-pressed", staged);
        label(stageToggle, store.stage ? "Exit Stage Mode" : "Enter Stage Mode");
      }
      const nextShape = [layout, spot.place, hasLyrics, videoOn].join("|");
      const changed = nextShape !== shape;
      const move = animate && shape && (changed || !resizing) && !reduced();
      // Measured with any running move applied, so an interrupted one carries on
      // from where it is.
      const before = move ? BLOCKS.map((el) => el.getBoundingClientRect()) : null;
      const radius = move ? parseFloat(win.getComputedStyle(media).borderTopLeftRadius) || 0 : 0;
      const wasBeside = root.dataset.media === "thumb";
      const hero = spot.place === "hero";
      win.clearTimeout(featherTimer);
      if (hero) root.dataset.feather = layout === "wide" ? "side" : "down";
      else if (!move) delete root.dataset.feather;
      else featherTimer = win.setTimeout(() => { delete root.dataset.feather; }, MOVE_MS + 40);
      const namesFrom = move ? win.getComputedStyle(names).opacity : "1";
      const stageFrom = move ? win.getComputedStyle(stage).opacity : "1";
      const hold = move && changed && hasLyrics && root.dataset.lyrics === "on";
      if (changed) {
        win.clearTimeout(holdTimer);
        delete root.dataset.hold;
        if (stageBox && hold) {
          // Still fading from the previous change: keep that place.
          root.dataset.hold = "";
        } else if (shape && root.dataset.lyrics === "on" && (!hasLyrics || hold)) {
          // The lyrics fade out where they were instead of leaving at once.
          const box = stage.getBoundingClientRect();
          ["left", "top", "width", "height"].forEach((side) => root.style.setProperty("--stage-" + side, box[side] + "px"));
          if (hold) root.dataset.hold = "";
        }
        stageBox = hold;
        lifted = layout === "stack" && hero && !videoOn;
        if (!hold) stage.toggleAttribute("data-lift", lifted);
        shape = nextShape;
        root.dataset.layout = layout;
        root.dataset.media = spot.place;
        root.dataset.lyrics = hasLyrics ? "on" : "none";
        root.dataset.video = videoOn ? "on" : "off";
        document.documentElement.dataset.ymPipLayout = layout + " " + spot.place;
      }
      root.style.setProperty("--media-w", Math.round(spot.width) + "px");
      root.style.setProperty("--column", Math.round(spot.column || 0) + "px");
      root.style.setProperty("--media-h", Math.round(spot.height) + "px");
      if (hero) {
        const clip = Math.max(spot.width, spot.height * (ratio || 1));
        root.style.setProperty("--pic-w", Math.max(spot.width, spot.height) + "px");
        root.style.setProperty("--pic-h", Math.max(spot.width, spot.height) + "px");
        root.style.setProperty("--clip-w", clip + "px");
        root.style.setProperty("--clip-h", clip / (ratio || 1) + "px");
      }
      if (ghost) sizeGhost(spot);
      if (!move) return;
      const timing = { id: "pip-move", duration: MOVE_MS, easing: MOVE_EASE };
      const blocks = BLOCKS.concat(cover, mirror, ghost || [], changed ? stage : []);
      blocks.forEach((el) => el.getAnimations().forEach((animation) => { if (animation.id === "pip-move") animation.cancel(); }));
      const after = BLOCKS.map((el) => el.getBoundingClientRect());
      BLOCKS.forEach((el, index) => {
        const from = before[index];
        const to = after[index];
        if (!from.width || !to.width) return;
        const sx = STRETCHED.includes(el) ? from.width / to.width : 1;
        const sy = el === media ? from.height / to.height : 1;
        // The right-hand group stays pinned to the right edge.
        const dx = el === right || el === total ? from.right - to.right : from.left - to.left;
        const dy = from.top - to.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) return;
        el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transform: "none" }], timing);
        // Scaling would blow the corners up too. Kept apart from the transform,
        // which can then run off the main thread.
        if (el === media) {
          media.animate([{ borderRadius: `${radius / sx}px / ${radius / sy}px` }, {}], timing);
          if (Math.abs(sx / sy - 1) > 0.01) {
            keepShape(cover, 1, from, to, timing);
            keepShape(mirror, ratio || 1, from, to, timing);
            if (ghost) keepShape(ghost, ghost.width / ghost.height, from, to, timing);
          }
        }
      });
      // Going between beside the cover and under it, the title would cross the
      // picture. It is out of sight for that part of the way.
      const beside = spot.place === "thumb";
      if (layout !== "mini" && wasBeside !== beside) {
        names.animate([
          { opacity: namesFrom },
          { opacity: 0, offset: beside ? 0.45 : 0.06 },
          { opacity: 0, offset: beside ? 0.94 : 0.55 },
          {},
        ], timing);
      }
      // The lyrics have re-wrapped, so they fade in, once the picture has mostly
      // cleared the way.
      if (hold) {
        const out = stage.animate([{ opacity: stageFrom }, { opacity: 0 }], { id: "pip-move", duration: 200, fill: "forwards", easing: "ease-out" });
        holdTimer = win.setTimeout(() => {
          stageBox = false;
          delete root.dataset.hold;
          stage.toggleAttribute("data-lift", lifted);
          // The renderer lays its lines out again here, while nothing shows.
          stage.animate([{ opacity: 0 }, { opacity: 1 }], { id: "pip-move", duration: 320, delay: 50, fill: "backwards", easing: "ease-out" });
          out.cancel();
        }, 250);
      } else if (changed && hasLyrics) {
        stage.animate([{ opacity: 0 }, { opacity: 1 }], { id: "pip-move", duration: 260, delay: MOVE_MS * 0.45, fill: "backwards", easing: "ease-out" });
      }
    }
    // While the box changes shape, undo its stretching on the picture inside, so
    // the picture is only cropped differently and never squashed.
    function keepShape(el, shapeRatio, from, to, timing) {
      const size = (w, h) => Math.max(w / shapeRatio, h);
      const frames = Array.from({ length: 25 }, (_, i) => {
        const at = i / 24;
        const w = from.width + (to.width - from.width) * at;
        const h = from.height + (to.height - from.height) * at;
        const scale = size(w, h) / size(to.width, to.height);
        return { transform: `scale(${(scale * to.width) / w}, ${(scale * to.height) / h})` };
      });
      el.animate(frames, timing);
    }
    let featherTimer = 0;
    let holdTimer = 0;
    let stageBox = false; // the lyrics are fading out in their old place
    let lifted = false; // the current line belongs higher; applied once they have faded out
    let saveTimer = 0;
    on(win, "resize", () => {
      arrange(true, true);
      win.clearTimeout(saveTimer);
      saveTimer = win.setTimeout(() => writeStore({ width: win.innerWidth, height: win.innerHeight }), 400);
    });
    const stageSize = new win.ResizeObserver(() => engine?.resize?.());
    stageSize.observe(stage);
    cleanups.push(() => stageSize.disconnect());

    // ---- cover and title
    let shownTrack = null;
    let shownArt = "";
    function swapText(el, text) {
      if (el.textContent === text) return;
      const first = !el.textContent;
      if (first || reduced()) { el.textContent = text; return; }
      el.getAnimations().forEach((animation) => animation.cancel());
      el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], { duration: 130, easing: "ease-out" })
        .finished.then(() => {
          el.textContent = text;
          el.animate([{ opacity: 0, transform: "translateY(7px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE });
        }, () => { el.textContent = text; });
    }
    function showCover(url) {
      if (url === shownArt) return;
      shownArt = url;
      if (!url) { cover.replaceChildren(); return; }
      const image = makeEl(doc, "img");
      image.alt = "";
      image.decoding = "async";
      image.src = hiResArt(url);
      // Wait for the pixels: fading in an undecoded image flashes the old one.
      image.decode().catch(() => {}).then(() => {
        if (closed || url !== shownArt) return;
        const old = [...cover.children];
        cover.appendChild(image);
        if (!old.length || reduced()) { old.forEach((el) => el.remove()); return; }
        image.animate([{ opacity: 0, transform: "scale(1.05)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: EASE })
          .finished.catch(() => {}).then(() => old.forEach((el) => el.remove()));
      });
    }
    function syncTrack() {
      const track = player()?.getTrack?.();
      // Between two songs the player reports nothing for a moment.
      if (!track && shownTrack) return;
      shownTrack = track ? track.videoId || track.title : null;
      const name = track?.title || "Nothing playing";
      swapText(title, name);
      swapText(artist, track?.artist || "");
      title.title = name;
      showCover(track?.artworkUrl || "");
    }

    // ---- next song
    let nextReadAt = -Infinity;
    let nextReadFor = null;
    function syncNext() {
      if (hasLyrics) return;
      // The queue rarely changes within a song, so once a second is plenty.
      const at = win.performance.now();
      if (at - nextReadAt < 1000 && nextReadFor === shownTrack) return;
      nextReadAt = at;
      nextReadFor = shownTrack;
      const track = player()?.getNextTrack?.();
      upNext.hidden = !track?.title;
      if (upNext.hidden) return;
      label(upNext, `Play next: ${track.title}${track.artist ? " by " + track.artist : ""}`);
      swapText(upNextTitle, track.title);
      const art = track.artworkUrl || "";
      if (upNextArt.getAttribute("src") === art) return;
      upNextArt.hidden = !art;
      if (art) upNextArt.src = art;
      else upNextArt.removeAttribute("src");
    }
    on(upNextArt, "error", () => { upNextArt.hidden = true; });

    // ---- music video
    // A mirror fed by the tab's player. Moving the real element here would take
    // the picture away from YouTube Music and can stop its playback.
    let source = null;
    let sourceUrl = "";
    let stream = null;
    let goneTicks = 0;
    let lastFrameAt = 0;
    let ghost = null;
    let ghostTimer = 0;
    let videoTurn = 0; // counts new videos, so the backdrop fades between them
    const leaveGhost = () => {
      if (closed || !videoOn || !mirror.videoWidth || reduced()) return;
      const scale = Math.min(1, 960 / mirror.videoWidth);
      const last = makeEl(doc, "canvas", "pip-ghost");
      last.width = Math.round(mirror.videoWidth * scale);
      last.height = Math.round(mirror.videoHeight * scale);
      try { last.getContext("2d").drawImage(mirror, 0, 0, last.width, last.height); } catch (e) { return; }
      ghost?.remove();
      ghost = last;
      sizeGhost({ width: media.offsetWidth, height: media.offsetHeight });
      media.appendChild(ghost);
      // Another video fades it as soon as it has a picture. This is for no video.
      win.clearTimeout(ghostTimer);
      ghostTimer = win.setTimeout(fadeGhost, 1200);
    };
    function sizeGhost(spot) {
      const w = spot.width || media.offsetWidth;
      const h = spot.height || media.offsetHeight;
      const ratio = ghost.width / ghost.height;
      const width = Math.max(w, h * ratio);
      ghost.style.width = width + "px";
      ghost.style.height = width / ratio + "px";
    }
    function fadeGhost() {
      win.clearTimeout(ghostTimer);
      const leaving = ghost;
      if (!leaving) return;
      leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, fill: "forwards", easing: "ease" })
        .finished.catch(() => {}).then(() => {
          leaving.remove();
          if (ghost === leaving) ghost = null;
        });
    }
    on(mirror, "loadeddata", () => {
      mirror.classList.add("live");
      videoTurn++;
      fadeGhost();
      syncBackdrop();
    });
    const releaseVideo = () => {
      leaveGhost();
      mirror.classList.remove("live");
      stream?.getTracks().forEach((track) => track.stop());
      mirror.srcObject = null;
      source = null;
      stream = null;
      videoOn = false;
    };
    const watchFrames = () => {
      lastFrameAt = win.performance.now();
      if (!closed) mirror.requestVideoFrameCallback(watchFrames);
    };
    mirror.requestVideoFrameCallback?.(watchFrames);
    function syncVideo() {
      const live = findLiveVideo();
      const mode = bridge?.playbackMode() || "";
      const shown = store.video !== false && mode !== "song";
      videoToggle.hidden = !live && !mode;
      const wanted = live && shown ? live : null;
      videoToggle.dataset.on = String(shown);
      label(videoToggle, mode ? (shown ? "Switch to song" : "Switch to video") : (shown ? "Hide video" : "Show video"));
      if (!wanted) {
        if (!source) return;
        // A song change blanks the player for a moment. Do not fold the video
        // away and bring it back in between two music videos.
        if (shown && ++goneTicks < 6) return;
        releaseVideo();
        arrange(true);
        fadeGhost();
        return;
      }
      goneTicks = 0;
      // YouTube Music plays the next video in the same element. That gives the
      // stream a new track, which the mirror does not pick up by itself.
      const ended = stream && (sourceUrl !== wanted.currentSrc ||
        !stream.getVideoTracks().some((track) => track.readyState === "live" && mirror.srcObject?.getTrackById(track.id)));
      if (source === wanted && !ended) {
        // The browser can stop decoding a background tab's picture. Show the
        // cover instead of a frozen frame until it comes back.
        const stalled = !playerPaused() && win.performance.now() - lastFrameAt > 4000;
        if (videoOn === stalled) { videoOn = !stalled; arrange(true); }
        return;
      }
      releaseVideo();
      try {
        stream = wanted.captureStream();
        source = wanted;
        sourceUrl = wanted.currentSrc;
        lastFrameAt = win.performance.now();
        // The sound stays in the tab.
        mirror.srcObject = new win.MediaStream(stream.getVideoTracks());
        mirror.play().catch(() => {});
        videoOn = true;
      } catch (e) {
        // Protected videos cannot be captured. The cover stays up.
        stream = null;
        source = wanted;
      }
      arrange(true);
    }
    on(mirror, "resize", () => arrange(true));

    // ---- backdrop
    let kawarp = null;
    let kawarpStyle = "";
    let backdropKey = "";
    const backdropSettings = () => {
      try { return window.__ymAuroraDynamic.getSettings(); } catch (e) { return {}; }
    };
    // Follows the background style picked for the page. A canvas cannot change
    // its kind of WebGL context, so a new style gets a new canvas.
    async function syncBackdropStyle() {
      if (!engines) return;
      const settings = backdropSettings();
      const style = settings.backgroundStyle === "sky" ? "sky" : "kawarp";
      if (style !== kawarpStyle) {
        kawarpStyle = style;
        const module = await engines[style]();
        if (closed || style !== kawarpStyle) return;
        if (kawarp) {
          kawarp.dispose();
          const fresh = makeEl(doc, "canvas", "pip-kawarp");
          canvas.replaceWith(fresh);
          canvas = fresh;
          backdropKey = "";
        }
        const Backdrop = module.default || module.Kawarp;
        kawarp = new Backdrop(canvas, KAWARP_OPTIONS);
        sizeBackdrop();
      }
      if (style !== "sky" || !kawarp) return;
      const look = {
        brightness: settings.brightness,
        contrast: settings.contrast,
        outputSaturation: settings.saturation,
        dithering: settings.dithering,
        speed: settings.skySpeed,
        wave: settings.skyWave,
        softness: settings.skySoftness,
        animationSpeed: playerPaused() ? 0 : KAWARP_OPTIONS.animationSpeed,
      };
      const now = kawarp.getOptions();
      if (Object.keys(look).some((key) => look[key] !== now[key])) kawarp.setOptions(look);
    }
    const sizeBackdrop = () => {
      // The picture is all blur, so it never needs the window's full pixels.
      const scale = Math.min(1, 640 / Math.max(win.innerWidth, win.innerHeight, 1));
      canvas.width = Math.max(1, Math.round(win.innerWidth * scale));
      canvas.height = Math.max(1, Math.round(win.innerHeight * scale));
      kawarp?.resize();
      kawarp?.renderFrame();
    };
    function syncBackdrop() {
      if (!kawarp) return;
      const still = bridge?.settings().performanceMode === "low";
      const hidden = root.dataset.media === "behind";
      const from = videoOn ? "video" + videoTurn : shownArt;
      const key = [from, still, hidden].join("|");
      if (key === backdropKey || (!from && !hidden)) return;
      const sourceChanged = backdropKey.split("|")[0] !== from;
      backdropKey = key;
      if (hidden) { kawarp.stop(); return; }
      if (sourceChanged || !kawarp.isPlaying) {
        if (videoOn) {
          // Loaded afresh for every video, which makes it fade in from the last.
          kawarp.unloadVideo();
          try { kawarp.loadVideo(mirror, { sampleWidth: 72, sampleHeight: 128, smoothing: 120, frameRate: 24 }); } catch (e) {}
        } else {
          kawarp.unloadVideo();
          kawarp.loadImage(hiResArt(from)).then(() => {
            if (closed) return;
            kawarp.renderFrame();
            canvas.classList.add("ready");
          }, () => {});
        }
      }
      if (still) kawarp.stop();
      else kawarp.start();
      canvas.classList.toggle("ready", canvas.classList.contains("ready") || videoOn);
    }

    // ---- lyrics
    let bridge = null;
    let engines = null;
    let engine = null;
    let host = null;
    let mounted = "";
    let mountedContent = null;
    let settingsKey = "";
    let build = 0;
    function setJump(visible) {
      if (jump.inert === !visible) return;
      jump.inert = !visible;
      jump.classList.toggle("on", visible);
    }
    const unmount = () => {
      build++;
      try { engine?.destroy(); } catch (e) { alWarn("PiP renderer cleanup failed.", e); }
      engine = null;
      host?.remove();
      host = null;
      mounted = "";
      mountedContent = null;
      setJump(false);
    };
    async function mount(renderer, content, failed) {
      unmount();
      const token = build;
      const target = makeEl(doc, "div", "pip-engine");
      stage.insertBefore(target, skeleton);
      target.dataset.renderer = renderer;
      host = target;
      const ctx = {
        win, doc, bridge, engines, addCss, lyricMs, setJump, keydown: onKey,
        alive: (el) => !closed && token === build && el === host,
        engineFailed: (error) => fallBack(error),
      };
      const fallBack = (error) => {
        if (closed || token !== build) return;
        alWarn(`PiP could not draw with ${ENGINE_LABELS[renderer] || "the plain sheet"}.`, error);
        const tried = failed.concat(renderer);
        const next = ["spicy", "plain"].find((name) => !tried.includes(name));
        const key = mounted;
        if (next) mount(next, content, tried);
        mounted = key;
        mountedContent = content;
      };
      try {
        const made = await ENGINES[renderer](ctx, target, content);
        if (!made) return;
        if (!ctx.alive(target)) { made.destroy(); return; }
        engine = made;
        const position = lyricMs();
        if (position !== null) made.tick(position, playerPaused());
        made.translations();
        setState("ready");
        document.documentElement.dataset.ymPipRenderer = renderer;
      } catch (error) {
        fallBack(error);
      }
    }
    // loading, ready, none
    let state = "";
    function setState(value, text) {
      if (notice.textContent !== (text || "")) notice.textContent = text || "";
      if (state === value) return;
      state = value;
      root.dataset.state = value;
      // While a song loads the window keeps its shape, so it moves once at most.
      if (value !== "loading") showLyrics(value === "ready");
    }
    function showLyrics(value) {
      if (hasLyrics === value) return;
      hasLyrics = value;
      arrange(true);
    }
    function syncLyrics() {
      if (!engines) return;
      if (!bridge) {
        // The lyrics add-on is off, or has not started yet.
        if (win.performance.now() > 4000) setState("none", "Turn on Aurora Lyrics to see lyrics here.");
        return;
      }
      addCss("panel", bridge.css());
      const problem = bridge.notice();
      const content = bridge.content();
      const published = window.YTMod?.bus?.last?.("lyrics:lines");
      const current = content && content.length && published?.trackKey === bridge.trackKey();
      if (problem !== null || !current) {
        if (mounted) unmount();
        if (problem !== null) setState("none", problem);
        else setState("loading");
        return;
      }
      const renderer = bridge.isStatic() ? "plain" : bridge.renderer();
      // The romanized rows are part of the lines, so that setting needs new ones.
      const key = [renderer, bridge.songKey(), bridge.romanization()].join("|");
      const settings = bridge.settings();
      const nextSettings = JSON.stringify(settings);
      if (key !== mounted || content !== mountedContent) {
        settingsKey = nextSettings;
        const same = mounted === key;
        // Before the renderer starts, because it measures the space it gets.
        showLyrics(true);
        const pending = mount(ENGINES[renderer] ? renderer : "spicy", content, []);
        mounted = key;
        mountedContent = content;
        if (!same) setState("loading");
        return pending;
      }
      if (nextSettings !== settingsKey) {
        settingsKey = nextSettings;
        try { engine?.settings(); } catch (e) { alWarn("PiP could not apply a lyric setting.", e); }
      }
    }

    // ---- refresh
    let frame = 0;
    let errors = 0;
    const loop = () => {
      frame = win.requestAnimationFrame(loop);
      if (!engine || bridge.adActive()) return;
      const position = lyricMs();
      if (position === null) return;
      try {
        engine.tick(position, paused);
        errors = 0;
      } catch (error) {
        // One bad frame, while lines are being swapped, is not worth a fallback.
        if (++errors === 1) alWarn("PiP renderer missed a frame.", error);
      }
    };
    let paused = playerPaused();
    const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
    function refresh() {
      if (closed) return;
      const p = player();
      if (!p) return;
      paused = playerPaused();
      syncBackdropStyle().catch((error) => alWarn("PiP could not change its background.", error));
      pipSetPlayMorph(play, paused ? "play" : "pause", false);
      const duration = Number(p.getDurationMs?.()) || 0;
      const position = Number(p.getPositionMs?.()) || 0;
      if (!seeking) {
        text(now, clock(position));
        text(total, clock(duration));
        const value = String(duration ? Math.round((Math.min(position, duration) / duration) * 1000) : 0);
        if (seek.value !== value) { seek.value = value; fill(seek); }
        root.style.setProperty("--played", String(duration ? Math.min(1, position / duration) : 0));
      }
      const { level, muted } = readVolume();
      const shownLevel = String(Math.round((muted ? 0 : level) * 100));
      if (volume.value !== shownLevel) { volume.value = shownLevel; fill(volume); }
      const silent = muted || level === 0;
      if (mute.dataset.off !== String(silent)) {
        mute.dataset.off = String(silent);
        label(mute, silent ? "Unmute" : "Mute");
      }
      if (kit?.readPlayerToggle) {
        const shuffled = kit.readPlayerToggle("shuffle") === "on";
        if (shuffle.dataset.on !== String(shuffled)) {
          shuffle.dataset.on = String(shuffled);
          shuffle.setAttribute("aria-pressed", String(shuffled));
        }
        const mode = kit.readPlayerToggle("repeat") || "off";
        if (repeat.dataset.mode !== mode) {
          repeat.dataset.mode = mode;
          repeat.dataset.on = String(mode !== "off");
          label(repeat, { all: "Repeat all", one: "Repeat one" }[mode] || "Repeat");
        }
      }
      if (bridge && win.performance.now() > likeHeldUntil) setLiked(bridge.liked());
      root.classList.toggle("ad", !!bridge?.adActive());
      syncTrack();
      syncVideo();
      syncLyrics();
      syncNext();
      syncBackdrop();
    }

    fill(seek);
    fill(volume);
    arrange(false);
    bridge = window.YTMod?.bus?.last?.("lyrics:pip") || null;
    refresh();
    pipSetPlayMorph(play, paused ? "play" : "pause", true);
    const timer = win.setInterval(refresh, 250);
    loop();

    loadEngines(win).then((loaded) => {
      if (closed) return;
      engines = loaded;
      syncLyrics();
      return syncBackdropStyle().then(() => {
        if (closed) return;
        on(win, "resize", sizeBackdrop);
        syncBackdrop();
      });
    }).catch((error) => alWarn("PiP could not start its renderers.", error));

    return {
      win,
      refresh,
      setBridge(value) { bridge = value; refresh(); },
      translations() {
        try { engine?.translations(); } catch (e) { alWarn("PiP could not show a translation.", e); }
      },
      destroy() {
        closed = true;
        win.cancelAnimationFrame(frame);
        win.clearInterval(timer);
        win.clearTimeout(saveTimer);
        win.clearTimeout(featherTimer);
        win.clearTimeout(holdTimer);
        win.clearTimeout(ghostTimer);
        unmount();
        releaseVideo();
        try { kawarp?.dispose(); } catch (e) {}
        cleanups.forEach((undo) => undo());
      },
    };
  }

  // The engines have to run in the window that shows them, so they are loaded by
  // a module script inside it. See pip-engines.js.
  function loadEngines(win) {
    return new Promise((resolve, reject) => {
      const url = new URL("pip-engines.js", SCRIPT_URL).href;
      const script = win.document.createElement("script");
      script.type = "module";
      script.src = win.trustedTypes
        ? win.trustedTypes.createPolicy("aurora-lyrics-pip", { createScriptURL: (value) => value }).createScriptURL(url)
        : url;
      win.addEventListener("aurora-pip-engines", () => resolve(win.auroraPipEngines), { once: true });
      script.addEventListener("error", () => reject(new Error("pip-engines.js did not load.")));
      win.document.head.appendChild(script);
    });
  }

  /* ---- the panel while PiP is open ----------------------------------------- */
  let pipPanelView = null;
  let dockedOptionsWasHidden = true;

  function setMainPanelPipView(open) {
    // The tab panel can be detached while YTM re-renders the watch page (it is
    // moved around, not rebuilt), and getElementById cannot see a detached tree.
    // Fall back to the view's own parent so a PiP closed during that re-render
    // still puts the Options card back instead of leaving it inside a panel that
    // will reappear later still showing "PiP is open".
    const panel = document.getElementById("ym-sl-panel") ||
      (pipPanelView && pipPanelView.parentElement);
    if (!panel) return;
    // Same detached-tree reason as above: the card travels inside the view, so
    // look there when it is not reachable from the live document.
    const overlay = document.querySelector(".ym-sl-options-overlay") ||
      (pipPanelView && pipPanelView.querySelector(".ym-sl-options-overlay"));
    if (open) {
      panel.classList.add("ym-pip-open");
      if (pipPanelView && pipPanelView.parentElement !== panel) {
        // YTM rebuilt the tab around a detached panel: carry the view (and the
        // docked card inside it) across instead of making a second one.
        panel.appendChild(pipPanelView);
      } else if (!pipPanelView) {
        pipPanelView = document.createElement("div");
        pipPanelView.className = "ym-pip-open-view";
        pipPanelView.id = "ym-pip-open-view";
        const title = document.createElement("div");
        title.className = "ym-pip-open-title";
        title.textContent = "PiP is open";
        const note = document.createElement("div");
        note.className = "ym-pip-open-note";
        note.textContent = "The lyrics are in the floating window. Adjust sync, offset, or the lyric file below — changes apply immediately.";
        pipPanelView.append(title, note);
        panel.appendChild(pipPanelView);
      }
      if (overlay && overlay.parentElement !== pipPanelView) {
        dockedOptionsWasHidden = overlay.classList.contains("hidden");
        overlay.classList.remove("hidden");
        overlay.classList.add("ym-sl-options-docked");
        pipPanelView.appendChild(overlay);
      }
    } else {
      panel.classList.remove("ym-pip-open");
      if (overlay && pipPanelView && overlay.parentElement === pipPanelView) {
        overlay.classList.remove("ym-sl-options-docked");
        // Restore the exact state it had before docking: if the user had the
        // floating card open, it comes back open; otherwise it comes back closed.
        if (dockedOptionsWasHidden) overlay.classList.add("hidden");
        document.body.appendChild(overlay);
      }
      // remove() works on a detached panel too (isConnected would be false there
      // and leave the view behind, so the panel would come back still saying PiP
      // is on).
      if (pipPanelView) pipPanelView.remove();
      pipPanelView = null;
    }
  }

  /* ---- open, close, lifecycle ----------------------------------------------- */
  let session = null;
  let btnHandle = null;
  let kit = null; // the panel's shuffle and repeat controls
  let subscriptions = [];

  const lastBridge = () => window.YTMod?.bus?.last?.("lyrics:pip") || null;

  function onPipClosed() {
    if (!session) return;
    session.destroy();
    session = null;
    const data = document.documentElement.dataset;
    delete data.ymPipRenderer;
    delete data.ymPipLayout;
    lastBridge()?.setOpen(false);
    setMainPanelPipView(false);
    btnHandle?.setActive(false);
  }

  function openPip() {
    // requestWindow needs the click that got us here, so nothing may come first.
    const { width, height } = readStore();
    documentPictureInPicture.requestWindow({ width: width || 480, height: height || 620 }).then((win) => {
      if (!active) { win.close(); return; }
      win.addEventListener("pagehide", onPipClosed);
      try {
        session = createSession(win);
      } catch (error) {
        win.close();
        throw error;
      }
      lastBridge()?.setOpen(true);
      setMainPanelPipView(true);
      btnHandle?.setActive(true);
    }).catch((error) => {
      alWarn("The PiP window did not open.", error);
      btnHandle?.setActive(false);
    });
  }

  function closePip() {
    const win = session?.win;
    onPipClosed();
    if (win && !win.closed) win.close();
  }

  function start() {
    if (!supported()) return;
    const bus = window.YTMod.bus;
    if (bus) {
      // replay: these may have been published before this add-on loaded.
      subscriptions = [
        bus.on("lyrics:renderer", (payload) => { if (payload) kit = payload; }, { replay: true }),
        bus.on("lyrics:pip", (payload) => {
          if (!session || !payload) return;
          payload.setOpen(true);
          session.setBridge(payload);
        }),
        bus.on("lyrics:lines", () => session?.refresh()),
        bus.on("lyrics:settings", () => session?.refresh()),
        bus.on("lyrics:translations", () => session?.translations()),
      ];
    }
    btnHandle = window.YTMod.addPlayerBarButton?.({
      id: "pip-lyrics",
      label: "Lyrics in picture-in-picture",
      iconParts: ICON_PIP_PARTS,
      onClick: () => (session ? closePip() : openPip()),
    }) || null;
  }

  function teardown() {
    active = false;
    window.removeEventListener("message", onMessage);
    subscriptions.forEach((unsubscribe) => unsubscribe?.());
    subscriptions = [];
    closePip();
    btnHandle?.remove();
    btnHandle = null;
    window.__ym_pip_lyrics_loaded__ = false;
  }

  // Removed in teardown(): the <script> goes away on disable, but this listener
  // would otherwise survive it.
  function onMessage(event) {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (data?.id === EXT_ID && data.type === "ytmod-ext" && data.action === "disable") teardown();
  }
  window.addEventListener("message", onMessage);

  whenYTMod(start);
})();
