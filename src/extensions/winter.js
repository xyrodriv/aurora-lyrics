/* Aurora Lyrics — Winter (add-on)
   ---------------------------------------------------------------------------
   A seasonal layer for YouTube Music. The snow lives on a page-wide background
   layer underneath the app (and inside the fullscreen lyrics overlay), like the
   Kawarp backdrop.

   winter.js is page-world: content.js loads it from the catalog and sends the
   usual ytmod-settings / ytmod-ext messages. All DOM is built with createElement
   / createElementNS, never innerHTML, because YouTube Music enforces Trusted
   Types on the page world too.
   --------------------------------------------------------------------------- */
(() => {
  "use strict";

  // content.js removes the <script> on disable, but the closure can still be
  // alive for a beat. Clear the guard in teardown so a re-enable starts cleanly.
  if (window.__ym_winter_loaded__) return;
  window.__ym_winter_loaded__ = true;

  const EXT_ID = "ytmod-winter";
  const DEFAULTS = {
    pageSnow: true,
    accumulation: true,
    frostCorners: true,
    intensity: 0.5,
    wind: 0.2,
    coldLyrics: true,
    coldLyricsAllSongs: false,
    performanceMode: "balanced",
  };
  // Match the lyric pane blur and feather in styles.css.
  const LYRICS_FROST_BLUR = 8;
  const LYRICS_FROST_EDGE = 56;
  const LYRICS_FROST_RADIUS = LYRICS_FROST_BLUR * 3;
  // content.js may spend up to two storage reads (loadPerformanceMode, then
  // getExtensionSettings) before it can answer. Wait beyond both before using
  // defaults.
  const SETTINGS_FALLBACK_MS = 3600;
  const motionPreference = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  let enabled = true;
  // Nothing is built until the first settings envelope arrives, so a page load
  // cannot flash a winter layer with the wrong saved values. A short fallback
  // keeps the add-on working if content.js never answers the request.
  let settingsReady = false;
  let settingsTimer = 0;
  let settings = Object.assign({}, DEFAULTS);
  let coldLyricsMode = "off";
  let reduceMotion = !!(motionPreference && motionPreference.matches);

  let pageHost = null;
  let pageHostObserver = null;
  let fullscreenListener = false;
  let pageHostFrame = 0;
  let pageCanvas = null;
  let pageSnow = null;
  let snowFade = null;
  let fullscreenLyrics = null;
  let lyricsFrostFrame = 0;
  let lyricsFrostResize = null;
  let lyricsFrostObserver = null;
  let motionListener = null;

  const boolValue = (value, fallback) => {
    if (value == null) return fallback;
    if (typeof value === "string") return !/^(false|0|off|no)$/i.test(value.trim());
    return !!value;
  };
  const unit = (value, fallback) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.max(0, Math.min(1, numeric));
  };
  const normalize = (raw) => {
    const source = raw && typeof raw === "object" ? raw : {};
    return {
      accumulation: boolValue(source.accumulation, DEFAULTS.accumulation),
      frostCorners: boolValue(source.frostCorners, DEFAULTS.frostCorners),
      pageSnow: boolValue(source.pageSnow, DEFAULTS.pageSnow),
      intensity: unit(source.intensity, DEFAULTS.intensity),
      wind: unit(source.wind, DEFAULTS.wind),
      coldLyrics: boolValue(source.coldLyrics, DEFAULTS.coldLyrics),
      coldLyricsAllSongs: boolValue(source.coldLyricsAllSongs, DEFAULTS.coldLyricsAllSongs),
      performanceMode: typeof source.performanceMode === "string" ? source.performanceMode : DEFAULTS.performanceMode,
    };
  };

  /* ------------------------------------------------------------------
     Snow
     ------------------------------------------------------------------ */

  function createFrostSprite() {
    const sprite = document.createElement("canvas");
    const radius = LYRICS_FROST_RADIUS;
    sprite.width = sprite.height = radius * 2;
    const ctx = sprite.getContext("2d");
    const gradient = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
    for (const [distance, alpha] of [[0, 1], [1 / 3, 0.61], [2 / 3, 0.14], [1, 0]]) {
      gradient.addColorStop(distance, `rgba(236, 248, 255, ${alpha})`);
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, sprite.width, sprite.height);
    return sprite;
  }

  // Bake the soft edges and ice crystals once, never blur the whole canvas.
  function snowSprite(core, crystal = 0) {
    const sprite = document.createElement("canvas");
    const size = crystal ? 48 : 24;
    sprite.width = sprite.height = size;
    const ctx = sprite.getContext("2d");
    ctx.translate(size / 2, size / 2);
    ctx.scale(size / 48, size / 48);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 24);
    glow.addColorStop(0, "#fff");
    glow.addColorStop(core, "rgba(250,253,255,.96)");
    glow.addColorStop(core + .14, crystal ? "rgba(211,235,255,.16)" : "rgba(229,244,255,.52)");
    glow.addColorStop(.8, "rgba(193,224,255,.08)");
    glow.addColorStop(1, "rgba(193,224,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(-24, -24, 48, 48);
    if (crystal) {
      // Keep clear space between the arms even at small display sizes.
      ctx.lineWidth = crystal === 1 ? 2.9 : 2.5;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.strokeStyle = "#f6fcff";
      ctx.beginPath();
      for (let arm = 0; arm < 6; arm++) {
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -21);
        ctx.moveTo(-5, -17);
        ctx.lineTo(0, -12);
        ctx.lineTo(5, -17);
        if (crystal === 2) {
          ctx.moveTo(0, -9);
          ctx.lineTo(4.5, -7.8);
          ctx.lineTo(7.8, -4.5);
        }
        ctx.rotate(Math.PI / 3);
      }
      ctx.stroke();
    }
    return sprite;
  }

  class Snowfall {
    constructor(canvas, baseCount) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.baseCount = baseCount;
      this.mode = settings.performanceMode;
      this.sprites = [snowSprite(0.42), snowSprite(0.29), snowSprite(0.05), snowSprite(0.08, 1), snowSprite(0.08, 2)];
      this.time = 0;
      this.air = settings.wind;
      this.nextDraw = 0;
      this.intensity = settings.intensity;
      this.wind = settings.wind;
      this.enabled = false;
      this.still = reduceMotion;
      this.flakes = [];
      this.targetCount = 0;
      this.frame = 0;
      this.last = 0;
      this.w = 0;
      this.h = 0;
      this.frost = null;
      this.frostSprite = null;
      this.resize = this.resize.bind(this);
      this.tick = this.tick.bind(this);
      this.visibility = () => document.hidden ? this.stop() : this.start();
      document.addEventListener("visibilitychange", this.visibility);
      this.observer = null;
      window.addEventListener("resize", this.resize, { passive: true });
      if ("ResizeObserver" in window) {
        this.observer = new ResizeObserver(this.resize);
        this.observer.observe(canvas);
      }
      this.resize();
    }

    resize() {
      if (!this.ctx) return;
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cap = this.mode === "low" ? 1 : this.mode === "ultra" ? 2 : 1.5;
      const dpr = Math.min(window.devicePixelRatio || 1, cap);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (this.w === rect.width && this.h === rect.height &&
          this.canvas.width === width && this.canvas.height === height) return;
      // Preserve the field as the player switches between page and fullscreen.
      for (const f of this.flakes) {
        f.x *= rect.width / this.w;
        f.y *= rect.height / this.h;
      }
      this.w = rect.width;
      this.h = rect.height;
      this.canvas.width = width;
      this.canvas.height = height;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.build();
      if (this.enabled) this.draw();
    }

    flake() {
      const depth = Math.random();
      const near = depth > 0.91;
      const crystal = !near && depth > 0.56 && Math.random() < 0.17;
      const radius = 1.35 + depth * 2.9 + Math.random() * 1.1;
      return {
        x: Math.random() * this.w,
        y: Math.random() * this.h,
        r: near ? radius * 2.25 : crystal ? radius * 2.05 : radius,
        spin: crystal ? (Math.random() - 0.5) * 0.84 : 0,
        sprite: this.sprites[near ? 2 : crystal ? (Math.random() < 0.5 ? 3 : 4) : depth < 0.68 ? 0 : 1],
        speed: (17 + 50 * depth * depth) * (0.8 + Math.random() * 0.4),
        parallax: 0.5 + depth * 0.95,
        response: 1.8 + (1 - depth) * 2.2,
        vx: this.air * 72,
        vy: 0,
        sway: 4 + Math.random() * 13,
        flutter: 0.66 + Math.random() * 1.2,
        alpha: near ? 0.22 + Math.random() * 0.2 : 0.35 + depth * 0.42 + Math.random() * 0.2,
        fade: 1,
        fadeRate: 1.55 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
      };
    }

    build() {
      if (!this.w || !this.h) return;
      const scale = this.mode === "low" ? 0.55 : 1;
      const count = Math.round(this.baseCount * scale * this.intensity * 1.5);
      this.targetCount = count;
      const immediate = !this.enabled || this.still || document.hidden;
      // Keep departing flakes available for a reversal while dragging.
      while (this.flakes.length < count) {
        const flake = this.flake();
        if (!immediate) flake.fade = 0;
        this.flakes.push(flake);
      }
      if (immediate) {
        this.flakes.length = count;
        for (const flake of this.flakes) flake.fade = 1;
      }
      if (!this.flakes.length) this.stop();
      else if (this.enabled) this.start();
    }

    setMode(mode) {
      if (this.mode === mode) return;
      this.mode = mode;
      this.nextDraw = 0;
      this.resize();
      this.build();
      if (this.enabled) this.draw();
    }

    setIntensity(value) {
      if (this.intensity === value) return;
      this.intensity = value;
      this.build();
      if (this.enabled) this.draw();
    }

    setWind(value) {
      this.wind = value;
    }

    setFrost(bounds) {
      if (!bounds && !this.frost) return;
      this.frost = bounds;
      if (bounds && !this.frostSprite) this.frostSprite = createFrostSprite();
      if (this.still && this.enabled) this.draw();
    }

    setStill(still) {
      this.still = still;
      if (still) {
        this.stop();
        this.build();
        if (this.enabled) this.draw();
      } else if (this.enabled) {
        this.draw();
        this.start();
      }
    }

    setEnabled(value) {
      const next = !!value;
      // Structural mutations and the two attachment helpers can ask for the
      // same state several times. Resizing/building on a repeat restarted the
      // flakes under the pointer, so only a real transition may touch canvas.
      if (this.enabled === next) return;
      this.enabled = next;
      if (!next) {
        this.stop();
        if (this.ctx) this.ctx.clearRect(0, 0, this.w, this.h);
        return;
      }
      this.resize();
      this.draw();
      this.start();
    }

    start() {
      if (this.still || !this.enabled || this.frame || document.hidden || !this.flakes.length) return;
      this.nextDraw = 0;
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }

    stop() {
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = 0;
    }

    tick(now) {
      if (!this.enabled) {
        this.frame = 0;
        return;
      }
      // Use elapsed time for physics. Carry the deadline forward so a 144 Hz
      // display still averages 60 draws per second in Normal mode.
      const interval = this.mode === "ultra" ? 0 : 1000 / (this.mode === "low" ? 30 : 60);
      if (now + 0.5 < this.nextDraw) {
        this.frame = requestAnimationFrame(this.tick);
        return;
      }
      this.nextDraw = (now >= this.nextDraw + interval ? now : this.nextDraw) + interval;
      const dt = Math.min(Math.max(0, now - this.last) / 1000, 0.075);
      this.last = now;
      this.time += dt;
      this.air += (this.wind - this.air) * (1 - Math.exp(-dt * 2.4));
      const t = this.time;
      const longitudeScale = 2 * Math.PI / this.w;
      const breeze = 72 + 37 * Math.sin(t * 0.61) + 24 * Math.sin(t * 1.13 + 1.8);
      const gust = 0.5 + 0.5 * Math.sin(t * 0.83 - 1.4);
      let retained = this.targetCount;
      loosenSnow(t, gust, this.air);
      for (let i = 0; i < this.flakes.length; i++) {
        const f = this.flakes[i];
        if (i >= this.targetCount) {
          f.fade = Math.max(0, f.fade - dt * f.fadeRate);
          if (!f.fade) continue;
          retained = i + 1;
        } else if (f.fade < 1) {
          f.fade = Math.min(1, f.fade + dt * f.fadeRate);
        }
        // Periodic spatial waves carry gusts across the screen without a
        // direction jump when a particle wraps around the horizontal edge.
        const longitude = f.x * longitudeScale;
        const front = Math.sin(longitude - t * 1.21 + f.y * 0.002);
        const eddy = Math.cos(longitude * 2 - t * 1.85 - f.y * 0.007);
        const wind = this.air * (breeze + (28 + 72 * gust) * front + 24 * eddy);
        f.phase += dt * f.flutter;
        const side = wind + f.sway * Math.sin(f.phase);
        const lift = this.air * (17 * eddy - 26 * gust * front);
        // Larger flakes lag behind the air, then coast as the gust subsides.
        const drag = f.response * dt;
        f.vx += (side - f.vx) * drag;
        f.vy += (lift - f.vy) * drag;
        f.x += f.vx * f.parallax * dt;
        f.y += (f.speed + f.vy * f.parallax) * dt;
        if (f.y > this.h + f.r) {
          f.y = -f.r;
          f.x = Math.random() * this.w;
        }
        if (f.x > this.w + f.r) f.x -= this.w + f.r * 2;
        if (f.x < -f.r) f.x += this.w + f.r * 2;
      }
      if (retained < this.flakes.length) this.flakes.length = retained;
      this.draw();
      this.frame = retained ? requestAnimationFrame(this.tick) : 0;
    }

    draw() {
      if (!this.ctx || !this.w || !this.h) return;
      this.ctx.clearRect(0, 0, this.w, this.h);
      const frost = this.frost;
      const left = frost ? frost.left * this.w : 0;
      const right = frost ? frost.right * this.w : 0;
      const top = frost ? frost.top * this.h : 0;
      const bottom = frost ? frost.bottom * this.h : 0;
      for (const flake of this.flakes) {
        const turn = Math.cos(flake.phase * 1.3);
        const fade = flake.fade;
        if (!fade) continue;
        const opacity = fade * fade * (3 - 2 * fade);
        let alpha = flake.alpha * opacity * (0.87 + turn * 0.13);
        if (frost && flake.x > left && flake.x < right && flake.y > top && flake.y < bottom) {
          const x = Math.min(1, (flake.x - left) / LYRICS_FROST_EDGE, (right - flake.x) / LYRICS_FROST_EDGE);
          const y = Math.min(1, (flake.y - top) / LYRICS_FROST_EDGE, (bottom - flake.y) / LYRICS_FROST_EDGE);
          const softness = x * y;
          // A cached blur per flake avoids filtering the video or Kawarp every frame.
          this.ctx.globalAlpha = alpha * softness * flake.r ** 2 / (2 * LYRICS_FROST_BLUR ** 2);
          this.ctx.drawImage(this.frostSprite, flake.x - LYRICS_FROST_RADIUS, flake.y - LYRICS_FROST_RADIUS);
          this.ctx.globalAlpha = 1;
          alpha *= 1 - softness;
          if (!alpha) continue;
        }
        const rx = flake.r * (0.9 + turn * 0.1);
        this.ctx.globalAlpha = alpha;
        if (flake.spin) {
          this.ctx.save();
          this.ctx.translate(flake.x, flake.y);
          this.ctx.rotate(flake.phase * flake.spin + turn * 0.22);
          this.ctx.drawImage(flake.sprite, -rx, -flake.r, rx * 2, flake.r * 2);
          this.ctx.restore();
        } else {
          this.ctx.drawImage(flake.sprite, flake.x - rx, flake.y - flake.r, rx * 2, flake.r * 2);
        }
      }
      this.ctx.globalAlpha = 1;
    }

    destroy() {
      this.stop();
      if (this.ctx) this.ctx.clearRect(0, 0, this.w, this.h);
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      document.removeEventListener("visibilitychange", this.visibility);
      window.removeEventListener("resize", this.resize);
      this.enabled = false;
      this.flakes = [];
    }
  }

  // Render ice once at mount. The four corners sit inside the artwork, with the
  // denser crystals along the edges and only fine needles toward the center.
  function cornerIce(index) {
    const canvas = document.createElement("canvas");
    canvas.className = "ym-winter-ice";
    canvas.width = 600;
    canvas.height = 440;
    const ctx = canvas.getContext("2d");
    ctx.scale(2, 2);
    const fog = ctx.createRadialGradient(0, 0, 0, 0, 0, 218);
    fog.addColorStop(0, "rgba(198,230,255,.38)");
    fog.addColorStop(.36, "rgba(170,218,255,.11)");
    fog.addColorStop(1, "rgba(182,213,255,0)");
    ctx.fillStyle = fog;
    ctx.fillRect(0, 0, 300, 220);
    ctx.fillStyle = "#edfbff";
    const needles = [new Path2D(), new Path2D(), new Path2D()];
    function fern(x, y, angle, length, depth) {
      const dx = Math.cos(angle) * length;
      const dy = Math.sin(angle) * length;
      const path = needles[depth];
      path.moveTo(x, y);
      path.lineTo(x + dx, y + dy);
      if (!depth) return;
      for (let i = 1; i < 9; i++) {
        const t = i / 10;
        for (const side of [-1, 1]) {
          const size = length * (.13 + Math.random() * .3) * (1 - t * .75);
          fern(x + dx * t, y + dy * t, angle + side * (.69 + Math.random() * .22),
            size, depth - 1);
        }
      }
    }
    for (let i = 0; i < 17; i++) {
      const t = i / 17;
      fern(185 * t, 0, .32 + Math.random() * .95, (1 - t) * (48 + Math.random() * 74), 2);
      fern(0, 147 * t, .16 + Math.random() * .84, (1 - t) * (42 + Math.random() * 68), 2);
    }
    // Batch the tiny branches by thickness instead of issuing thousands of strokes.
    const edge = ctx.createRadialGradient(0, 0, 0, 0, 0, 208);
    edge.addColorStop(0, "#d9f4ff");
    edge.addColorStop(1, "rgba(217,244,255,0)");
    ctx.strokeStyle = edge;
    needles.forEach((path, depth) => {
      ctx.globalAlpha = .19 + depth * .1;
      ctx.lineWidth = depth * .36 + .34;
      ctx.stroke(path);
    });
    for (let i = 0; i < 1800; i++) {
      const x = Math.random() * 258, y = Math.random() ** 3 * 153;
      ctx.globalAlpha = Math.random() * .7 * (1 - x / 258) * (1 - y / 153);
      const r = .3 + Math.random() * 1.3;
      if (i % 2) ctx.fillRect(x, y, r, r);
      else ctx.fillRect(y, x * .72, r, r);
    }
    canvas.style.cssText = (index & 1 ? "right:0;" : "left:0;") +
      (index & 2 ? "bottom:0;" : "top:0;") +
      "transform:scale(" + (index & 1 ? -1 : 1) + "," + (index & 2 ? -1 : 1) + ")";
    return canvas;
  }

  function drift() {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");
    const snow = ctx.createLinearGradient(0, 0, 0, 32);
    snow.addColorStop(0, "#fff");
    snow.addColorStop(.73, "#eef9ff");
    snow.addColorStop(1, "#a4c7e4");
    ctx.fillStyle = snow;
    const phase = Math.random() * 6;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    for (let x = 0; x <= 480; x++) {
      const curve = Math.sin(Math.PI * x / 480);
      const h = 19 + Math.sin(x / 48 + phase) * 5 + Math.cos(x / 15) * 2 + Math.random() * 3;
      ctx.lineTo(x, 32 - curve * h);
    }
    ctx.lineTo(480, 32);
    ctx.fill();
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 380; i++) {
      const x = Math.random() * 480;
      ctx.globalAlpha = Math.random() * .8;
      ctx.fillRect(x, 31 - Math.random() * 26 * Math.sin(Math.PI * x / 480), 2, 2);
    }
    return canvas;
  }

  function snowBank() {
    const bank = document.createElement("div");
    bank.className = "ym-winter-bank ym-winter-cap";
    bank.setAttribute("aria-hidden", "true");
    const count = 6;
    let start = 0;
    for (let i = 0; i < count; i++) {
      const mound = drift();
      const end = i === count - 1 ? 100 : (i + .72 + Math.random() * .56) * 100 / count;
      const left = Math.max(0, start - Math.random() * 32 / count);
      mound.style.left = left + "%";
      mound.style.width = (end - left) + "%";
      mound.style.height = (45 + Math.random() * 55) + "%";
      bank.appendChild(mound);
      start = end;
    }
    return bank;
  }

  let corners = null;
  let coverBank = null;
  let mediaFrame = null;
  let nextGust = 12;

  function mountFrame() {
    const panel = fullscreenOverlay() || document.querySelector("ytmusic-player-page #main-panel");
    if (panel && mediaFrame.parentNode !== panel) panel.appendChild(mediaFrame);
  }

  function syncIce(show) {
    if (show && !mediaFrame && (settings.frostCorners || settings.accumulation)) {
      mediaFrame = document.createElement("div");
      mediaFrame.className = "ym-winter-frame";
      mediaFrame.setAttribute("aria-hidden", "true");
      mountFrame();
    }
    if (!mediaFrame) return;
    if (show && settings.frostCorners && !corners) {
      corners = document.createElement("div");
      corners.className = "ym-winter-corners";
      for (let i = 0; i < 4; i++) corners.appendChild(cornerIce(i));
      mediaFrame.appendChild(corners);
    }
    if (corners) corners.style.opacity = show && settings.frostCorners ? "1" : "0";
    if (show && settings.accumulation && !coverBank) {
      coverBank = snowBank();
      mediaFrame.appendChild(coverBank);
    }
    if (!coverBank) return;
    const visible = show && settings.accumulation && settings.intensity > 0;
    coverBank.style.opacity = visible ? "1" : "0";
    coverBank.style.setProperty("--snow-depth", String(.46 + .54 * settings.intensity));
  }

  // Use the existing wind clock. A single patch loosens in a gust, sheds
  // a handful of grains and gradually fills again.
  function loosenSnow(time, gust, wind) {
    if (!coverBank || !settings.accumulation || !settings.pageSnow || !enabled ||
        time < nextGust || gust < .88 || wind < .12 || reduceMotion) return;
    nextGust = time + 22 - wind * 14 + Math.random() * 7;
    const bank = coverBank;
    if (!bank.offsetWidth || !settings.intensity) return;
    const patches = bank.getElementsByTagName("canvas");
    const patch = patches[Math.floor(Math.random() * patches.length)];
    patch.animate([
      { transform: "scaleY(1)" },
      { transform: "scaleY(.38)", offset: .025 },
      { transform: "scaleY(.38)", offset: .11 },
      { transform: "scaleY(1)" },
    ], { duration: 13600 });
    for (let i = 0; i < 7; i++) {
      const grain = document.createElement("i");
      const x = 12 + Math.random() * 48 * wind;
      bank.appendChild(grain);
      grain.style.left = (parseFloat(patch.style.left) +
        parseFloat(patch.style.width) * (.2 + Math.random() * .6)) + "%";
      const fall = grain.animate([
        { transform: "translate(0,-4px)", opacity: 0 },
        { transform: "translate(" + x * .3 + "px,-8px)", opacity: .95, offset: .24 },
        { transform: "translate(" + x + "px,42px)", opacity: 0 },
      ], { duration: 740 + Math.random() * 530, delay: Math.random() * 175 });
      fall.onfinish = fall.oncancel = () => grain.remove();
    }
  }

  function addClass(node, name) {
    if (node && !node.classList.contains(name)) node.classList.add(name);
  }
  function removeClass(node, name) {
    if (node && node.classList.contains(name)) node.classList.remove(name);
  }

  // The fixed snow layer sits below the transparent page shell.
  // Kawarp mounts its page background as the first child of ytmusic-app and
  // paints at z-index:-1. Keep the snow in that same stacking context, after
  // the Kawarp host, so both backgrounds are behind the page but snow is not
  // swallowed by Kawarp's opaque fallback. If Kawarp is off, ytmusic-app is
  // still the correct host and the CSS gives the snow a dark base instead.
  //
  // Fullscreen is different: the lyrics add-on moves out to a fixed
  // .ym-sl-fs-overlay above ytmusic-app, whose own opaque background hid the
  // page host. Reparent the same host and canvas into that overlay while it is
  // open (styles.css paints it above Kawarp but
  // below its lyrics). On exit the overlay disappears and the observer puts the
  // host back into ytmusic-app, with the same falling canvas still running.
  function fullscreenOverlay() {
    return document.querySelector(".ym-sl-fs-overlay");
  }

  function pageHostParent() {
    return document.querySelector("ytmusic-app") || document.body;
  }

  // The mutation observer coalesces layout checks through requestAnimationFrame,
  // but native fullscreen can end while that frame is delayed. Move the host
  // synchronously on the fullscreen event, then let the observer handle the
  // overlay's async teardown.
  function onFullscreenChange() {
    if (!enabled || !settingsReady || !settings.pageSnow || !pageHost) return;
    placePageHost();
  }

  function queueLyricsFrost() {
    if (!lyricsFrostFrame) lyricsFrostFrame = requestAnimationFrame(syncLyricsFrost);
  }

  function syncLyricsFrost() {
    lyricsFrostFrame = 0;
    if (!fullscreenLyrics || !pageSnow) return;
    const overlay = fullscreenLyrics.parentElement;
    if (!overlay || overlay.matches(".ym-sl-fs-no-lyrics, .ym-sl-fs-lyrics-hidden")) {
      pageSnow.setFrost(null);
      return;
    }
    const host = pageHost.getBoundingClientRect();
    const pane = fullscreenLyrics.getBoundingClientRect();
    pageSnow.setFrost(host.width && host.height && pane.width && pane.height ? {
      left: (pane.left - host.left) / host.width,
      right: (pane.right - host.left) / host.width,
      top: (pane.top - host.top) / host.height,
      bottom: (pane.bottom - host.top) / host.height,
    } : null);
    // Follow moving layout edges. At rest, observers handle changes without a
    // geometry read in the snow animation loop.
    if (fullscreenLyrics.getAnimations().some((animation) => animation.playState === "running")) {
      queueLyricsFrost();
    }
  }

  function watchFullscreenLyrics(lyrics) {
    if (lyrics === fullscreenLyrics) return;
    if (lyricsFrostFrame) cancelAnimationFrame(lyricsFrostFrame);
    lyricsFrostFrame = 0;
    lyricsFrostResize?.disconnect();
    lyricsFrostObserver?.disconnect();
    lyricsFrostResize = null;
    lyricsFrostObserver = null;
    fullscreenLyrics = lyrics;
    if (!lyrics) {
      pageSnow?.setFrost(null);
      return;
    }
    lyricsFrostResize = new ResizeObserver(queueLyricsFrost);
    lyricsFrostResize.observe(lyrics);
    lyricsFrostResize.observe(pageHost);
    lyricsFrostObserver = new MutationObserver(queueLyricsFrost);
    lyricsFrostObserver.observe(lyrics.parentElement, { attributes: true, attributeFilter: ["class"] });
    queueLyricsFrost();
  }

  function placePageHost() {
    if (!pageHost) return;
    const fullscreen = fullscreenOverlay();
    if (mediaFrame && (!mediaFrame.isConnected || mediaFrame.closest(".ym-sl-fs-overlay") !== fullscreen)) mountFrame();
    if (fullscreen) {
      // Sit between the overlay's cover and its lyric column. The host keeps
      // its own canvas, so this move does not restart or clear the snowfall.
      const lyrics = fullscreen.querySelector(":scope > .ym-sl-fs-lyrics");
      if (lyrics) {
        if (pageHost.parentElement !== fullscreen || pageHost.nextElementSibling !== lyrics) {
          fullscreen.insertBefore(pageHost, lyrics);
        }
      } else if (pageHost.parentElement !== fullscreen) {
        fullscreen.appendChild(pageHost);
      }
      watchFullscreenLyrics(lyrics);
      return;
    }
    watchFullscreenLyrics(null);
    const parent = pageHostParent();
    const kawarpHost = document.querySelector(".ym-dynamic-page-bg-host");
    if (kawarpHost && kawarpHost.parentElement === parent) {
      if (pageHost.previousElementSibling !== kawarpHost) {
        parent.insertBefore(pageHost, kawarpHost.nextSibling);
      }
      return;
    }
    if (pageHost.parentElement !== parent) parent.appendChild(pageHost);
  }

  function checkPageHost() {
    pageHostFrame = 0;
    if (!enabled || !settingsReady || !settings.pageSnow) return;
    if (!pageHost || !pageHost.isConnected) ensurePageSnow();
    else placePageHost();
  }

  function watchPageHost() {
    if (pageHostObserver || !document.body) return;
    pageHostObserver = new MutationObserver(() => {
      if (pageHostFrame || !enabled || !settingsReady || !settings.pageSnow) return;
      // The host now lives inside ytmusic-app. A route change can replace that
      // app's children without touching body's direct children, so watch the
      // subtree; coalesce the many content mutations to one layout check.
      pageHostFrame = requestAnimationFrame(checkPageHost);
    });
    pageHostObserver.observe(document.body, { childList: true, subtree: true });
  }

  function ensurePageSnow() {
    if (!document.body) return null;
    if (!pageHost) {
      pageHost = document.createElement("div");
      pageHost.style.opacity = "0";
      pageHost.className = "ym-winter-page-bg-host";
      pageHost.setAttribute("aria-hidden", "true");
      pageCanvas = document.createElement("canvas");
      pageCanvas.className = "ym-winter-page-snow";
      pageCanvas.setAttribute("aria-hidden", "true");
      pageHost.appendChild(pageCanvas);
      pageSnow = new Snowfall(pageCanvas, 180);
      pageSnow.setStill(reduceMotion);
      watchPageHost();
      if (!fullscreenListener) {
        document.addEventListener("fullscreenchange", onFullscreenChange);
        fullscreenListener = true;
      }
    }
    placePageHost();
    addClass(document.documentElement, "ym-winter-page-bg-active");
    addClass(document.body, "ym-winter-page-bg-active");
    pageSnow.setIntensity(settings.intensity);
    pageSnow.setWind(settings.wind);
    pageSnow.setMode(settings.performanceMode);
    pageSnow.setEnabled(true);
    fadeSnow(true);
  }

  // Keep one moving field through either toggle. The inline opacity records
  // the destination, while the animation supplies the live value on reversal.
  function fadeSnow(show) {
    syncIce(show);
    const target = show ? "1" : "0";
    if (pageHost && pageHost.style.opacity === target && (show || snowFade)) return;
    const finish = () => {
      snowFade = null;
      if (show) return;
      if (enabled) removePageSnow();
      else teardown();
    };
    if (!pageHost) return finish();
    const from = snowFade ? getComputedStyle(pageHost).opacity : pageHost.style.opacity;
    if (snowFade) {
      snowFade.onfinish = null;
      snowFade.cancel();
    }
    pageHost.style.opacity = target;
    if (document.hidden || reduceMotion || from === target) return finish();
    snowFade = pageHost.animate([{ opacity: from }, { opacity: target }], {
      duration: (show ? 680 : 480) * Math.sqrt(Math.abs(Number(target) - Number(from))),
      easing: "cubic-bezier(.35, 0, .25, 1)",
    });
    snowFade.onfinish = finish;
  }

  function removePageSnow() {
    mediaFrame?.remove();
    mediaFrame = coverBank = corners = null;
    nextGust = 12;
    watchFullscreenLyrics(null);
    if (pageHostFrame) {
      cancelAnimationFrame(pageHostFrame);
      pageHostFrame = 0;
    }
    if (pageHostObserver) {
      pageHostObserver.disconnect();
      pageHostObserver = null;
    }
    if (pageSnow) {
      pageSnow.destroy();
      pageSnow = null;
    }
    if (pageHost) {
      pageHost.remove();
      pageHost = null;
    }
    pageCanvas = null;
    removeClass(document.documentElement, "ym-winter-page-bg-active");
    removeClass(document.body, "ym-winter-page-bg-active");
  }

  function syncPageSnow() {
    if (!enabled || !settingsReady) return;
    if (!settings.pageSnow) {
      fadeSnow(false);
      return;
    }
    ensurePageSnow();
  }

  function clearSettingsTimer() {
    if (!settingsTimer) return;
    window.clearTimeout(settingsTimer);
    settingsTimer = 0;
  }

  function syncColdLyrics() {
    const bus = window.YTMod?.bus;
    let next = "off";
    if (enabled && settings.coldLyrics) next = settings.coldLyricsAllSongs ? "all" : "christmas";
    if (!bus || next === coldLyricsMode) return;
    coldLyricsMode = next;
    bus.emit("winter:cold-lyrics", next);
  }

  function applySettings(raw) {
    settings = normalize(raw);
    settingsReady = true;
    clearSettingsTimer();
    syncColdLyrics();
    syncPageSnow();
  }

  function waitForSettings() {
    if (settingsReady || settingsTimer) return;
    settingsTimer = window.setTimeout(() => {
      settingsTimer = 0;
      if (settingsReady) return;
      // content.js did not answer. Use the Winter defaults.
      applySettings(DEFAULTS);
    }, SETTINGS_FALLBACK_MS);
  }

  /* ------------------------------------------------------------------
     Teardown
     ------------------------------------------------------------------ */

  function teardown() {
    enabled = false;
    syncColdLyrics();
    settingsReady = false;
    clearSettingsTimer();
    if (pageHostFrame) {
      cancelAnimationFrame(pageHostFrame);
      pageHostFrame = 0;
    }
    if (fullscreenListener) {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      fullscreenListener = false;
    }
    window.removeEventListener("message", onMessage);
    if (motionPreference && motionListener) {
      if (motionPreference.removeEventListener) motionPreference.removeEventListener("change", motionListener);
      else if (motionPreference.removeListener) motionPreference.removeListener(motionListener);
      motionListener = null;
    }
    if (pageHostObserver) {
      pageHostObserver.disconnect();
      pageHostObserver = null;
    }
    removePageSnow();
    window.__ym_winter_loaded__ = false;
  }

  function onMessage(event) {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.id !== EXT_ID) return;
    if (data.type === "ytmod-settings") {
      applySettings(data.settings);
      return;
    }
    if (data.type !== "ytmod-ext") return;
    if (data.action === "disable") {
      enabled = false;
      clearSettingsTimer();
      syncColdLyrics();
      fadeSnow(false);
      return;
    }
    if (data.action === "enable") {
      if (!enabled) window.postMessage({ type: "ytmod-settings-request", id: EXT_ID }, "*");
      enabled = true;
      if (settingsReady) {
        syncColdLyrics();
        syncPageSnow();
      }
      else waitForSettings();
    }
  }

  function onMotion(event) {
    reduceMotion = event.matches;
    if (pageSnow) pageSnow.setStill(reduceMotion);
  }

  if (motionPreference) {
    motionListener = onMotion;
    if (motionPreference.addEventListener) motionPreference.addEventListener("change", motionListener);
    else if (motionPreference.addListener) motionPreference.addListener(motionListener);
  }

  window.addEventListener("message", onMessage);
  waitForSettings();
  try {
    window.postMessage({ type: "ytmod-settings-request", id: EXT_ID }, "*");
  } catch (_) {}
})();
