// The tour: a working look-alike of the YouTube Music player that shows where
// Aurora Lyrics puts its controls. Nothing changed in here is saved.
import { AuroraSky } from "../extensions/aurora-sky.js";
import { Kawarp } from "../extensions/kawarp-core.js";
import { OPTIONS_CSS, createTimingDial } from "./welcome-engines.js";
import { SONG_LENGTH, followSong, holdSong, seek, setOffset, showStyle } from "./welcome-stage.js";

const PARTS = ["player", "options", "pin"];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

const COPY = {
  player: ["This is where your lyrics live", "Open any song on YouTube Music, then its Lyrics tab. This player works, so try it out."],
  options: ["Fix the timing, or add your own lyrics", "Options sits above the lyrics on every song. Click it."],
  opened: ["Go on, press everything", "Drag the wheel to move the lyrics earlier or later. Nothing you change here is saved."],
  pin: ["Keep Aurora Lyrics one click away", "Do this one for real, up in your browser's toolbar."],
  pinned: ["Pinned. Now open it", "Click the Aurora Lyrics icon at the top right of your browser."],
  found: ["That's where the rest lives", "Lyric styles, backgrounds and every other add-on are in that menu, any time you want them."],
};

function element(tag, properties = {}, ...children) {
  const { role, ...rest } = properties;
  const node = Object.assign(document.createElement(tag), rest);
  if (role) node.setAttribute("role", role);
  node.append(...children);
  return node;
}

// One choice out of a row of buttons, with the arrow keys moving between them.
function choices(buttons, attribute, onPick) {
  const pick = (button) => {
    for (const other of buttons) {
      other.setAttribute(attribute, String(other === button));
      other.tabIndex = other === button ? 0 : -1;
    }
    onPick(button);
  };
  buttons.forEach((button, index) => {
    button.addEventListener("click", () => pick(button));
    button.addEventListener("keydown", (event) => {
      const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!move) return;
      event.preventDefault();
      const next = buttons[(index + move + buttons.length) % buttons.length];
      next.focus();
      pick(next);
    });
  });
  return pick;
}

/* ---- the Options panel ---- */

function buildOptions(onClose) {
  document.head.append(element("style", { textContent: OPTIONS_CSS }));
  const dial = createTimingDial(setOffset);
  const action = (text, onclick, kind = "") => element("button", { type: "button", className: "ym-sl-op-btn" + kind, textContent: text, onclick });
  const row = (title, note, ...buttons) => element("div", { className: "ym-sl-op-row" },
    element("div", { className: "ym-sl-op-text" }, element("h3", { textContent: title }), note),
    element("div", { className: "ym-sl-op-actions" }, ...buttons));
  const note = (textContent) => element("p", { role: "status", textContent });

  const shared = note("When the timing is off, fix it once and everyone who plays the song gets it.");
  const share = action("Share", () => { shared.textContent = "On YouTube Music, this shares your timing for the song."; });
  const file = note("Use your own TTML, LRC or ALRC file.");
  const importButton = action("Import", () => { file.textContent = "On YouTube Music, this opens your files."; });
  const cache = note("Kept for up to 30 days.");
  const clear = action("Clear", () => { cache.textContent = "On YouTube Music, this clears the saved lyrics."; });
  const quality = note("Music videos play in the best quality YouTube Music picks.");
  const levels = ["Auto", "480p", "720p", "1080p", "1440p", "4K", "8K"].map((level) => {
    const button = action(level);
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(level === "Auto"));
    button.tabIndex = level === "Auto" ? 0 : -1;
    return button;
  });
  choices(levels, "aria-checked", (button) => {
    quality.textContent = button.textContent === "Auto"
      ? "Music videos play in the best quality YouTube Music picks."
      : `Music videos play in ${button.textContent} when they have it.`;
  });
  const group = element("div", { className: "ym-sl-op-quality", role: "radiogroup" }, ...levels);
  group.setAttribute("aria-label", "Video quality");

  const sections = [
    ["timing", "Timing", dial.el],
    ["sharing", "Sharing", element("div", { className: "ym-sl-op-share" }, element("h3", { textContent: "Help everyone else out" }), shared,
      element("div", { className: "ym-sl-op-actions" }, share))],
    ["lyrics", "Lyrics", row("Lyrics file", file, importButton), row("Cached lyrics", cache, clear)],
    ["video", "Video", element("div", { className: "ym-sl-op-share" }, element("h3", { textContent: "Video quality" }), quality, group)],
  ];
  const panes = sections.map(([id, , ...content], index) =>
    element("div", { className: "ym-sl-op-pane is-" + id, id: "tour-pane-" + id, role: "tabpanel", inert: index > 0 }, ...content));
  const tabs = sections.map(([id, label], index) => {
    const tab = element("button", { type: "button", role: "tab", textContent: label, tabIndex: index ? -1 : 0 });
    tab.setAttribute("aria-selected", String(!index));
    tab.setAttribute("aria-controls", "tour-pane-" + id);
    return tab;
  });
  const pick = choices(tabs, "aria-selected", (tab) => panes.forEach((pane, index) => { pane.inert = tabs[index] !== tab; }));
  const tablist = element("div", { className: "ym-sl-op-tabs", role: "tablist" }, ...tabs);
  tablist.setAttribute("aria-label", "Options");
  const close = element("button", { type: "button", className: "ym-sl-op-close", onclick: onClose });
  close.setAttribute("aria-label", "Close options");
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>';
  const panel = element("div", { className: "ym-sl-options-overlay ym-sl-op hidden", role: "dialog" },
    element("div", { className: "ym-sl-op-head" }, tablist, close),
    element("div", { className: "ym-sl-op-panes" }, ...panes));
  panel.setAttribute("aria-label", "Options");
  return { panel, reset: () => { pick(tabs[0]); dial.rest(); } };
}

/* ---- the tour ---- */

export function createTour(root, { back, done }) {
  const $ = (selector) => root.querySelector(selector);
  const $$ = (selector) => [...root.querySelectorAll(selector)];
  const cover = $(".yt-art canvas");
  const skyCanvas = $(".yt-sky");
  const pill = $("#tourOptions");
  const spot = $(".tour-spot");
  const app = $(".yt-app");
  let part = "player";
  let active = false;
  let art = null;
  let sky = null;
  let options = null;
  let addons = {};
  let video = false;
  let held = false;
  let watch = 0;
  let found = false;
  let pinned = false;

  function say(key) {
    const [title, text] = COPY[key];
    if ($(".tour-bar h1").textContent === title) return;
    $(".tour-bar h1").textContent = title;
    $(".tour-bar p").textContent = text;
  }

  /* ---- pictures ---- */

  function paint(colors) {
    try {
      art ||= new Kawarp(cover, {
        warpIntensity: 1, blurPasses: 3, animationSpeed: 0.9, saturation: 1.35, brightness: 0.95, contrast: 1.2,
        outputSaturation: 1.2, dithering: 0.02, tintIntensity: 0, transitionDuration: 0, scale: 1,
      });
      art.setMaxFps(30);
      art.loadImageElement(colors);
      art.renderFrame(14);
    } catch (error) {
      console.warn("[Aurora Lyrics] Tour cover unavailable", error);
    }
    // The drawing is only readable until the browser shows it, so copy it now.
    for (const thumb of $$("[data-thumb]")) thumb.getContext("2d").drawImage(art ? cover : colors, 0, 0, 80, 80);
    try {
      sky ||= new AuroraSky(skyCanvas, { maxFps: 60 });
      sky.loadImageElement(art ? cover : colors);
    } catch (error) {
      console.warn("[Aurora Lyrics] Tour background unavailable", error);
    }
  }

  function syncPictures() {
    const running = active && !document.hidden && !reduced.matches;
    if (running && !held && (video || addons["ytmod-animated-art"])) art?.start();
    else art?.stop();
    if (running && addons["ytmod-dynamic"]) sky?.start();
    else sky?.stop();
  }

  function sizeSky() {
    skyCanvas.width = Math.max(1, Math.round(innerWidth / 2));
    skyCanvas.height = Math.max(1, Math.round(innerHeight / 2));
    sky?.resize();
  }

  /* ---- the player ---- */

  const bar = $(".yt-seek");
  const time = $(".yt-time");
  const clockText = (seconds) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
  bar.max = String(SONG_LENGTH);
  function showTime(now) {
    bar.value = String(now);
    bar.style.setProperty("--played", (now / SONG_LENGTH) * 100 + "%");
    const text = clockText(now) + " / " + clockText(SONG_LENGTH);
    if (time.textContent === text) return;
    time.textContent = text;
    bar.setAttribute("aria-valuetext", text);
  }
  bar.addEventListener("input", () => seek(Number(bar.value)));

  function hold(next) {
    held = next;
    holdSong(held);
    root.classList.toggle("held", held);
    $('[data-key="play"]').setAttribute("aria-label", held ? "Play" : "Pause");
    syncPictures();
  }
  for (const key of $$("[data-key]")) {
    key.addEventListener("click", () => (key.dataset.key === "play" ? hold(!held) : seek(0)));
  }

  const pickView = choices($$("[data-av]"), "aria-checked", (button) => {
    video = button.dataset.av === "video";
    root.classList.toggle("video", video);
    syncPictures();
  });
  const tabs = $$(".yt-tabs button");
  const pickTab = choices(tabs, "aria-selected", (tab) => {
    for (const other of tabs) document.getElementById(other.getAttribute("aria-controls")).hidden = other !== tab;
  });

  /* ---- Options ---- */

  function openOptions(open) {
    options.panel.classList.toggle("hidden", !open);
    pill.setAttribute("aria-expanded", String(open));
    if (part === "options" && open) {
      root.classList.add("opened");
      app.inert = false;
      say("opened");
    }
  }
  pill.addEventListener("click", () => {
    if (part === "player") show("options");
    openOptions(options.panel.classList.contains("hidden"));
  });
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || options.panel.classList.contains("hidden")) return;
    openOptions(false);
    pill.focus();
  });

  function placeSpot() {
    if (part !== "options") return;
    const frame = $(".yt").getBoundingClientRect();
    const target = pill.getBoundingClientRect();
    spot.style.left = target.left - frame.left - 6 + "px";
    spot.style.top = target.top - frame.top - 6 + "px";
    spot.style.width = target.width + 12 + "px";
    spot.style.height = target.height + 12 + "px";
  }

  /* ---- the real toolbar ---- */

  async function readToolbar() {
    try {
      pinned = !!(await chrome.action.getUserSettings()).isOnToolbar;
      const popups = await chrome.runtime.getContexts({ contextTypes: ["POPUP"] });
      if (popups.length) found = true;
    } catch (_) {
      // Browsers without these calls keep the written steps, and Next still works.
    }
    if (part !== "pin" || !active) return;
    $('[data-task="pin"]').classList.toggle("done", pinned || found);
    $('[data-task="open"]').classList.toggle("done", found);
    $('[data-task="open"]').classList.toggle("waiting", !pinned && !found);
    say(found ? "found" : pinned ? "pinned" : "pin");
  }

  /* ---- moving through it ---- */

  function show(next) {
    part = next;
    root.dataset.part = part;
    root.classList.remove("opened");
    if (options) openOptions(false);
    // Only the part being shown can be used.
    app.inert = part !== "player";
    $(".yt-top").inert = part === "pin";
    clearInterval(watch);
    say(part);
    if (part === "options") {
      pickTab(tabs[1]);
      placeSpot();
    }
    if (part === "pin") {
      readToolbar();
      watch = setInterval(readToolbar, 400);
    }
  }

  function move(by) {
    const next = PARTS[PARTS.indexOf(part) + by];
    if (!next) return by > 0 ? done() : back();
    show(next);
    $(".tour-bar h1").focus({ preventScroll: true });
  }
  $('[data-tour="next"]').addEventListener("click", () => move(1));
  $('[data-tour="back"]').addEventListener("click", () => move(-1));
  addEventListener("resize", () => {
    if (!active) return;
    sizeSky();
    placeSpot();
  });
  document.addEventListener("visibilitychange", syncPictures);

  return {
    enter({ style, colors, addons: chosen, atEnd }) {
      active = true;
      addons = chosen;
      if (!options) {
        options = buildOptions(() => {
          openOptions(false);
          pill.focus();
        });
        root.append(options.panel);
      }
      root.classList.toggle("plain", !addons["ytmod-dynamic"]);
      sizeSky();
      paint(colors);
      pickView($('[data-av="song"]'));
      pickTab(tabs[1]);
      followSong(showTime);
      showStyle($("#tourStage"), style);
      show(atEnd ? "pin" : "player");
      syncPictures();
    },
    leave() {
      active = false;
      clearInterval(watch);
      openOptions(false);
      options.reset();
      setOffset(0);
      hold(false);
      followSong(null);
    },
  };
}
