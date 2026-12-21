/* Hover either seek bar to preview a synced line. Playback stays native. */
(() => {
  "use strict";
  const id = "snippet-lyric-preview";
  if (window.__ymLyricPreview) return;
  window.__ymLyricPreview = true;

  const listeners = new AbortController();
  const tip = document.createElement("div");
  const words = document.createElement("span");
  const clock = document.createElement("span");
  tip.className = "ym-seek-preview";
  tip.setAttribute("aria-hidden", "true");
  words.dir = "auto";
  tip.append(words, clock);
  let bar, rail, data, videoId, duration, x, pending, refresh;
  let lines = [];

  function hide() {
    tip.classList.remove("is-visible");
  }

  function leave() {
    clearInterval(refresh);
    cancelAnimationFrame(pending);
    pending = 0;
    bar = rail = null;
    hide();
  }

  // Read the same cached payload and offset as PiP, even when enabled mid-song.
  // Only check the player while hovering, never scrape metadata on each move.
  function sync() {
    if (!bar?.isConnected) return leave();
    const api = window.YTMod;
    const payload = api?.bus?.last("lyrics:lines");
    videoId = api?.player?.getTrack()?.videoId;
    duration = api?.player?.getDurationMs();
    if (data !== payload) {
      data = payload;
      lines = !data?.staticLyrics && data?.lines
        ? data.lines.filter(l => l.text?.trim() && Number.isFinite(l.startMs) && l.endMs > l.startMs)
          .sort((a, b) => a.startMs - b.startMs)
        : [];
    }
    schedule();
  }

  function render() {
    pending = 0;
    if (!bar?.isConnected || !rail?.isConnected) return leave();
    if (!videoId || videoId !== data?.videoId || !lines.length || !(duration > 0) ||
        document.querySelector(".html5-video-player.ad-showing")) return hide();

    const rect = rail.getBoundingClientRect();
    if (!rect.width) return hide();
    const ratio = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
    const ms = duration * ratio;
    const time = ms - (Number(window.YTMod?.bus?.last("lyrics:sync")?.offsetMs) || 0);
    // Prefer the newest lead in duets. Never carry a line over an instrumental.
    const line = lines.findLast(l => l.startMs <= time && time < l.endMs);
    if (!line) return hide();

    const host = document.fullscreenElement || document.body;
    if (tip.parentNode !== host) host.appendChild(tip);
    if (words.textContent !== line.text) {
      words.textContent = line.text;
      if (tip.classList.contains("is-visible") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        words.getAnimations().forEach(a => a.cancel());
        words.animate([{ opacity: .55, transform: "translateY(2px)" }, { opacity: 1, transform: "none" }],
          { duration: 135, easing: "ease-out" });
      }
    }
    const seconds = Math.floor(ms / 1000);
    const label = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    if (label !== clock.textContent) clock.textContent = label;
    const edge = tip.offsetWidth / 2 + 12;
    tip.style.left = Math.max(edge, Math.min(x, document.documentElement.clientWidth - edge)) + "px";
    tip.style.top = (rect.top - 10) + "px";
    tip.classList.add("is-visible");
  }

  function schedule() {
    if (!pending) pending = requestAnimationFrame(render);
  }

  function point(e) {
    if (e.pointerType === "touch") return;
    const target = e.target.closest?.("ytmusic-player-bar #progress-bar, .ym-sl-fs-player-seek");
    if (!target) return;
    x = e.clientX;
    if (bar === target) return schedule();
    leave();
    bar = target;
    rail = bar.querySelector("#sliderContainer") || bar;
    sync();
    refresh = setInterval(sync, 300);
  }

  const options = { capture: true, passive: true, signal: listeners.signal };
  document.addEventListener("pointerover", point, options);
  document.addEventListener("pointermove", e => {
    if (bar) {
      x = e.clientX;
      schedule();
    }
  }, options);
  document.addEventListener("pointerout", e => {
    if (bar?.contains(e.target) && !bar.contains(e.relatedTarget)) leave();
  }, options);
  document.addEventListener("pointercancel", leave, options);
  document.addEventListener("fullscreenchange", leave, options);
  document.addEventListener("visibilitychange", leave, options);
  window.addEventListener("blur", leave, options);
  window.addEventListener("message", e => {
    if (e.origin !== location.origin || e.source !== window || e.data?.id !== id ||
        e.data.type !== "ytmod-ext" || e.data.action !== "disable") return;
    listeners.abort();
    leave();
    tip.remove();
    delete window.__ymLyricPreview;
  }, options);
})();
