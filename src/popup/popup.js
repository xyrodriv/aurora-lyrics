// Aurora Lyrics toolbar popup.
//
// Home is a live preview and three doors: Lyrics, Background and Add-ons. Every
// setting has one place, and the preview runs the engines YouTube Music gets.
import { AuroraSky } from "../extensions/aurora-sky.js";
import { Kawarp } from "../extensions/kawarp-core.js";
import { cancelFullFrame, fullFrame, pace, setPace } from "./frame-pace.js";
import { hideSungLines, holdSong, showStyle } from "./welcome-stage.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const MUSIC = "https://music.youtube.com/";
const LYRICS = "ytmod-spicy-lyrics";
const BACKGROUND = "ytmod-dynamic";
const FLOW = "ytmod-smooth-motion";
const BACKGROUND_PREVIEW = "aurora_background_preview";
const VERSION = chrome.runtime.getManifest().version;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const storage = chrome.storage.local;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

await window.AURORA_ADDONS.seedDefaults();
const saved = await storage.get(["ytmod_registry", "ytmod_settings", "ytmod_performance_mode", BACKGROUND_PREVIEW]);
// settings-controls.js reads the saved values from this name.
const state = globalThis.mkState = { registry: saved.ytmod_registry || {}, settings: saved.ytmod_settings || {} };

/* YouTube Music tabs */
let knownTabs = [];
async function musicTabs() {
  const tabs = await chrome.tabs.query({ url: MUSIC + "*" });
  return knownTabs = tabs.sort((a, b) => Number(b.audible) - Number(a.audible) || b.lastAccessed - a.lastAccessed);
}
// A sleeping tab may never answer, so no question waits for long.
const ask = (tab, message, limit = 1500) => Promise.race([
  chrome.tabs.sendMessage(tab.id, message).catch(() => null),
  wait(limit).then(() => null),
]);
async function broadcast(message, limit, tabs) {
  const awake = (tabs || await musicTabs()).filter((tab) => !tab.discarded);
  const replies = await Promise.all(awake.map((tab) => ask(tab, message, limit)));
  return replies.some((reply) => reply?.ok);
}

/* Saving */
const addon = (id) => window.AURORA_ADDONS.AVAILABLE.find((ext) => ext.id === id);
const isOn = (id) => !!state.registry[id]?.enabled;
let turning = 0;
async function turn(id, on) {
  const isNew = !state.registry[id];
  const record = { version: addon(id).version, installedAt: Date.now(), ...state.registry[id] };
  state.registry[id] = { ...record, enabled: on };
  turning++;
  try {
    const write = async (enabled) => {
      const { ytmod_registry: registry = {} } = await storage.get("ytmod_registry");
      await storage.set({ ytmod_registry: { ...registry, [id]: { ...record, ...registry[id], enabled } } });
    };
    // The page only switches add-ons it knows, so a new one is added first.
    if (isNew) await write(false);
    if (!(await broadcast({ type: "ytmod-setEnabled", id, on }))) await write(on);
  } finally {
    turning--;
  }
  if (turning) return;
  state.registry = (await storage.get("ytmod_registry")).ytmod_registry || {};
  sync();
}

const unsaved = new Set();
let saveTimer = 0;
let lastSave = 0;
function save(leaving) {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!unsaved.size) return;
  lastSave = Date.now();
  storage.set({ ytmod_settings: state.settings });
  // A closing popup has no time left to look the tabs up again.
  const tabs = leaving ? knownTabs : undefined;
  for (const id of unsaved) broadcast({ type: "ytmod-saveSettings", id, values: state.settings[id] }, undefined, tabs);
  unsaved.clear();
}
function change(id, values) {
  state.settings[id] = { ...valuesOf(id), ...values };
  unsaved.add(id);
  // A dragged slider changes many times a second.
  saveTimer ||= setTimeout(save, 120);
}
addEventListener("pagehide", () => save(true));
document.addEventListener("visibilitychange", () => { if (document.hidden) save(true); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const registry = changes.ytmod_registry && !turning;
  // Ignore the echo of what was just saved here.
  const settings = changes.ytmod_settings && !unsaved.size && Date.now() - lastSave > 1000;
  if (registry) state.registry = changes.ytmod_registry.newValue || {};
  if (settings) state.settings = changes.ytmod_settings.newValue || {};
  if (registry || settings) sync();
});

/* Preview */
pace(window);
const preview = $(".preview");
const stage = $("#stage");
const own = $("#own");
const engines = {};
// A saved custom image lives in YouTube Music, so the popup keeps a small copy to show.
const files = { customBg: saved[BACKGROUND_PREVIEW] || "" };

// Two sets of moving lyrics and backgrounds make a playing video stutter. While a
// song plays, the preview is a still picture that moves for a moment after a change.
let songPlaying = false;
let restTimer = 0;
let restAt = 0;
let held = null;
function wake() {
  // On a settings page there is time to see what a change does.
  restAt = Math.max(restAt, performance.now() + (page ? 3000 : 1200));
  clearTimeout(restTimer);
  if (held) {
    for (const animation of held) animation.play();
    held = null;
    holdSong(false);
    // Starting again resets each engine's clock, so the picture does not skip ahead.
    for (const engine of Object.values(engines)) if (engine.isPlaying) { engine.stop(); engine.start(); }
  }
  setPace(songPlaying ? 30 : 60);
  if (songPlaying) restTimer = setTimeout(rest, restAt - performance.now());
}
function rest() {
  holdSong(true);
  setPace(0);
  const inFrame = $("iframe", stage)?.contentDocument.getAnimations() || [];
  held = [...stage.getAnimations({ subtree: true }), ...inFrame].filter((animation) => animation.playState === "running");
  for (const animation of held) animation.pause();
}

let report = null;
let coverArt = "";
let player = "";
async function readPlayer() {
  const tabs = await musicTabs();
  const awake = tabs.filter((tab) => !tab.discarded).map((tab) => ask(tab, { type: "ytmod-diagnostics" }));
  report = null;
  for (const reply of awake) if ((report = await reply)) break;
  const playing = report?.playing ?? tabs.some((tab) => tab.audible);
  if (playing !== songPlaying) {
    songPlaying = playing;
    wake();
  }
  const track = report?.track?.title ? report.track : null;
  const next = JSON.stringify([tabs[0]?.id, !!report, track]);
  if (player === next) return;
  player = next;
  $("#song").classList.toggle("shown", !!track);
  $("#closed").classList.toggle("shown", !track);
  if (track) {
    say($("#song strong"), track.title);
    say($("#song span"), track.artist);
    const thumb = $("#song img");
    thumb.onerror = () => { thumb.onerror = null; thumb.src = "art/art.webp"; };
    thumb.src = track.art || "art/art.webp";
  } else {
    say($("#closed strong"), report ? "Nothing is playing" : tabs.length ? "YouTube Music needs a refresh" : "YouTube Music is closed");
    say($("#openMusic"), tabs.length && !report ? "Refresh" : "Open it");
  }
  coverArt = track?.art || "";
  showHealth(tabs.length);
  loadPicture();
}
$("#openMusic").onclick = async () => {
  const [tab] = await musicTabs();
  if (!tab) return chrome.tabs.create({ url: MUSIC });
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows?.update(tab.windowId, { focused: true });
  if (!report) chrome.tabs.reload(tab.id);
};

// The picture the backgrounds take their colors from.
let picture = "";
let opened = false;
async function loadPicture() {
  if (!opened) return;
  const look = valuesOf(BACKGROUND);
  const wanted = (look.customBg && files.customBg) || coverArt || "art/art.webp";
  if (picture === wanted) return;
  picture = wanted;
  own.src = wanted;
  try {
    await own.decode();
  } catch {
    if (picture !== wanted || wanted === "art/art.webp") return;
    own.src = "art/art.webp";
    await own.decode().catch(() => {});
  }
  if (picture !== wanted) return;
  wake();
  for (const engine of Object.values(engines)) engine.loadImageElement(own);
  preview.classList.add("painted");
}

function startBackground(name) {
  if (engines[name] || name === "off") return;
  const canvas = $("#" + name);
  canvas.width = 368;
  canvas.height = 236;
  try {
    engines[name] = name === "sky" ? new AuroraSky(canvas, { maxFps: 60 }) : new Kawarp(canvas, {
      warpIntensity: .6, blurPasses: 8, animationSpeed: 1, saturation: 1.25, brightness: .75, contrast: 1.15,
      outputSaturation: 1.25, dithering: .02, tintIntensity: 0, transitionDuration: 500, scale: 1,
    });
    engines[name].setMaxFps?.(60);
    if (preview.classList.contains("painted")) engines[name].loadImageElement(own);
  } catch (error) {
    console.warn("[Aurora Lyrics] Background preview unavailable", error);
  }
}
function syncBackground() {
  const shown = preview.dataset.background;
  startBackground(shown);
  for (const [name, engine] of Object.entries(engines)) {
    if (name === shown && !document.hidden && !reduced.matches) engine.start();
    else setTimeout(() => { if (name !== preview.dataset.background || document.hidden) engine.stop(); }, document.hidden ? 0 : 420);
  }
}
document.addEventListener("visibilitychange", syncBackground);

/* Segmented controls */
function segmented(group, value, pick) {
  const options = $$("button", group);
  const mark = (chosen) => {
    for (const option of options) {
      option.setAttribute("aria-checked", String(option === chosen));
      option.tabIndex = option === chosen ? 0 : -1;
    }
    group.style.setProperty("--x", chosen.offsetLeft + "px");
    group.style.setProperty("--w", chosen.offsetWidth + "px");
  };
  const choose = (option) => { mark(option); pick(option.dataset.value); };
  group.addEventListener("click", (event) => {
    const option = event.target.closest("button");
    if (option && option.getAttribute("aria-checked") !== "true") choose(option);
  });
  group.addEventListener("keydown", (event) => {
    const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!move) return;
    event.preventDefault();
    const next = options[(options.indexOf(document.activeElement) + move + options.length) % options.length];
    next.focus();
    choose(next);
  });
  const first = options.find((option) => option.dataset.value === value) || options[0];
  document.fonts.ready.then(() => {
    mark(options.find((option) => option.getAttribute("aria-checked") === "true") || first);
    fullFrame(() => group.classList.add("ready"));
  });
  mark(first);
  return (next) => mark(options.find((option) => option.dataset.value === next) || first);
}

/* Lyrics */
const valuesOf = (id) => mkValuesFor(addon(id));
// Most people stay under 200%, so the first half of the slider covers that part.
const toSize = (place) => Math.round((.75 * 8 ** (place / 100)) * 20) / 20;
const toPlace = (value) => Math.log(value / .75) / Math.log(8) * 100;
function showSize() {
  const { size } = valuesOf(LYRICS);
  // The preview is small, so very large sizes stop growing here.
  stage.style.setProperty("--lyric-size", Math.min(46, 20 * size) + "px");
  $("iframe", stage)?.contentWindow.postMessage({ type: "aurora-spicy:settings", size: Math.min(size, 2.3) }, location.origin);
}

// Every style draws its words with this font, so a custom one takes over its name.
let shownFont = "";
function useFont(root) {
  let style = $("#own-font", root);
  if (!style) {
    style = root.createElement("style");
    style.id = "own-font";
    root.head.append(style);
  }
  style.textContent = shownFont ? `@font-face { font-family: SpicyLyrics; src: url("${shownFont}"); font-weight: 100 900; }` : "";
}

let shownStyle = "";
const started = new Set();
async function showLyrics(style) {
  shownStyle = style;
  // Starting a style takes a moment, so the first time it waits until the rows have moved.
  if (page && !started.has(style)) await wait(320);
  if (shownStyle !== style) return;
  started.add(style);
  await showStyle(stage, style);
  const frame = $(".wl-engine:last-child iframe", stage);
  if (frame) {
    pace(frame.contentWindow);
    useFont(frame.contentDocument);
  }
  showSize();
  showLook();
  wake();
}

/* Background */
preview.dataset.background = isOn(BACKGROUND) ? valuesOf(BACKGROUND).backgroundStyle : "off";

/* Add-ons */
const LIST = [
  ["ytmod-animated-art", "Animated Artwork"],
  ["ytmod-next-up", "Next Up"],
  ["snippet-npv-panel", "Now Playing panel"],
  ["ytmod-pip-lyrics", "PiP Lyrics"],
  ["ytmod-sleep-timer", "Sleep Timer"],
  ["snippet-track-toast", "Song notifications"],
  ["ytmod-artist-profiles", "Artist Profiles"],
  ["ytmod-albums", "Album Pages"],
  ["ytmod-playlists", "Playlist Pages"],
  ["snippet-centered-home", "Centered home"],
  ["ytmod-smooth-motion", "Aurora Flow"],
  ["snippet-lyric-preview", "Seek bar lyrics"],
  ["snippet-arrow-seek", "Arrow-key seeking"],
  ["snippet-gapless-playback", "Gapless playback"],
];
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg>';
const tiles = {};
function toggle(label) {
  const box = document.createElement("input");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  if (label) box.setAttribute("aria-label", label);
  return box;
}
function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}
for (const [id, name] of LIST) {
  const tile = tiles[id] = make("button", "tile");
  tile.type = "button";
  tile.dataset.addon = id;
  const picture = make("span", "pic");
  picture.innerHTML = cover(addon(id));
  tile.append(picture, make("span", "title", name));
  tile.onclick = () => openAddon(id, name, tile);
}
const inTab = make("a", "in-tab", "All settings in a tab");
inTab.href = "marketplace.html";
inTab.target = "_blank";
// What you already use comes first.
function sortList() {
  const list = $("#addonList");
  const place = list.scrollTop;
  const parts = [];
  for (const on of [true, false]) {
    const chosen = LIST.filter(([id]) => isOn(id) === on).map(([id]) => tiles[id]);
    if (!chosen.length) continue;
    for (const tile of chosen) $(".pic", tile).classList.toggle("off", !on);
    const grid = make("div", "tiles");
    grid.append(...chosen);
    parts.push(make("h3", "", on ? "On" : "Off"), grid);
  }
  list.replaceChildren(...parts, inTab);
  list.scrollTop = place;
}
$("#openLyrics").onclick = (event) => openAddon(LYRICS, "Lyrics", event.currentTarget);
$("#openBackground").onclick = (event) => openAddon(BACKGROUND, "Background", event.currentTarget);

/* Settings pages. This puts the real settings in a simpler order and in plainer words. */
const PAGES = {
  [LYRICS]: [
    ["", ["wordRenderer", "size"]],
    ["Other languages", ["autoTranslate", "translateSetupAt", "romanization"]],
    ["Fullscreen", ["fullscreenWide", "fullscreenLyricsGradient", "fullscreenInPage"]],
    ["More", ["braccatoLetterWave", "braccatoGlow", "amllFitWaves", "fadePreviousLines", "legibilityBackdrop", "smoothScrolling", "scrollLeadEnabled", "scrollLeadMs", "lineRenderer", "customFont"]],
  ],
  [BACKGROUND]: [
    ["", ["backgroundStyle", "skySpeed", "warpIntensity", "brightness", "skyBrightness", "saturation", "skySaturation"]],
    ["Follow the music", ["audioReactive", "audioReactiveThreshold", "artworkAccent", "kawarpCoverArtOnly"]],
    ["Your own image", ["customBg", "customBgKawarp", "customBgBlur"]],
    ["More", ["skyWave", "skySoftness", "contrast", "skyContrast", "blurPasses", "dithering", "skyDithering"]],
  ],
};
const WORDS = {
  wordRenderer: { label: "Style", note: "" },
  size: { label: "Size" },
  braccatoLetterWave: { note: "Letters move up and down as they are sung." },
  amllFitWaves: { label: "Faster word waves", note: "Long words finish on time." },
  fadePreviousLines: { label: "Hide lines after they are sung" },
  legibilityBackdrop: { label: "Darker behind the lyrics", note: "Easier to read on bright covers." },
  autoTranslate: { label: "Translate to English", note: "Adds English under songs in other languages." },
  romanization: { label: "Show how words sound", note: "Adds English letters under Korean, Japanese and more. Only some songs have it." },
  translateSetupAt: { label: "Translations not showing?" },
  fullscreenWide: { label: "Bigger fullscreen", note: "Larger cover and controls." },
  fullscreenLyricsGradient: { label: "Darker behind fullscreen lyrics", note: "Easier to read." },
  fullscreenInPage: { label: "Keep fullscreen inside the tab" },
  smoothScrolling: { note: "" },
  scrollLeadEnabled: { label: "Scroll before the line starts", note: "", visibleWhen: { key: "wordRenderer", value: "spicy" } },
  scrollLeadMs: { label: "How early", low: "Later", high: "Sooner", visibleWhen: { all: [{ key: "wordRenderer", value: "spicy" }, "scrollLeadEnabled"] } },
  lineRenderer: { label: "Style for line-by-line songs", note: "Some songs only have timing for whole lines." },
  customFont: { key: "customFont", type: "file", label: "Your own font", accept: ".ttf,.otf,.woff,.woff2", empty: "Choose font" },
  backgroundStyle: { label: "Style", note: "" },
  skySpeed: { low: "Slow", high: "Fast" },
  skyWave: { label: "Waves", low: "Flat", high: "Tall" },
  skySoftness: { label: "Glow", low: "Sharp", high: "Soft" },
  warpIntensity: { label: "Movement", low: "Calm", high: "Wild" },
  brightness: { low: "Dark", high: "Bright" },
  skyBrightness: { low: "Dark", high: "Bright" },
  saturation: { label: "Color", low: "Gray", high: "Vivid" },
  skySaturation: { label: "Color", low: "Gray", high: "Vivid" },
  audioReactive: { label: "Move with the music", note: "Speeds up in loud parts and slows down in quiet ones." },
  audioReactiveThreshold: { label: "How loud it has to be", note: "", low: "Quiet", high: "Loud" },
  artworkAccent: { label: "Glow around the cover", note: "Colors the player to match the cover too." },
  kawarpCoverArtOnly: { label: "Ignore music videos", note: "Always use the cover for the colors." },
  customBg: { label: "Image", accept: "image/*", empty: "Choose image" },
  customBgKawarp: { label: "Make it move", note: "Turns your image into flowing color.", visibleWhen: "customBg" },
  customBgBlur: { low: "Clear", high: "Blurry", visibleWhen: { all: ["customBg", { not: "customBgKawarp" }] } },
  contrast: { low: "Soft", high: "Strong" },
  skyContrast: { low: "Soft", high: "Strong" },
  blurPasses: { label: "Blur", low: "Less", high: "More" },
  dithering: { label: "Grain", note: "Hides stripes in smooth colors.", low: "None", high: "More" },
  skyDithering: { label: "Grain", note: "Hides stripes in smooth colors.", low: "None", high: "More" },
  artistVideo: { label: "Moving banners", note: "Plays the artist's banner when there is one. Each uses about 10 MB. Sends the artist's name to Aurora." },
  artistParallax: { label: "Banner moves as you scroll", note: "" },
  artistDim: { label: "Banner darkens as you scroll" },
  artistLogos: { label: "Artist logos", note: "Shows a logo instead of the name when there is one. Sends the artist's name to Aurora." },
  artistColors: { label: "Match the background to the banner", note: "Needs Background turned on." },
  playlistColors: { label: "Match the background to the playlist", note: "Needs Background turned on." },
  playlistSatoshi: { label: "Use the Satoshi font", note: "Off matches the font on the rest of YouTube Music." },
  albumSatoshi: { label: "Use the Satoshi font", note: "Off matches the font on the rest of YouTube Music." },
  showArt: { label: "Show the cover" },
  kawarp: { label: "Moving background" },
  step: { label: "Each press skips" },
  trimSilence: { label: "Skip silence at the start" },
  trimEndSilence: { label: "Skip silence at the end" },
};
const STYLE_NAMES = { spicy: "Spicy", amll: "Apple Music", braccato: "Better Lyrics", kawarp: "Kawarp", sky: "Aurora sky" };
let page = null;

function setValue(id, setting, value) {
  const values = { [setting.key]: value };
  // One choice covers both kinds of timing, unless line-by-line is changed after it.
  if (setting.key === "wordRenderer") values.lineRenderer = value;
  change(id, values);
  sync();
}

// Both take a chosen file, or nothing to remove it, and return the value to save.
async function storeFont(file) {
  if (!file) return "";
  const data = await mkReadFontFile(file);
  await new FontFace("aurora-font-check", `url("${data}")`).load().catch(() => {
    throw Error("That font doesn't work. Try another file.");
  });
  return data;
}
async function storeImage(file) {
  const image = file ? await mkShrinkImage(file, 2560, .91) : "";
  if (!(await broadcast({ type: "aurora-background", image, name: file?.name }, 15000)))
    throw Error("Open YouTube Music to change the image.");
  files.customBg = file ? await mkShrinkImage(file, 736, .8) : "";
  storage.set({ [BACKGROUND_PREVIEW]: files.customBg });
  return !!file;
}

function buildControl(id, setting) {
  const row = make("div", "set");
  const name = make("div", "name", setting.label);
  row.append(name);
  const note = setting.note && make("small", "", setting.note);
  let update = () => {};
  if (setting.type === "toggle") {
    if (note) name.append(note);
    const box = toggle(setting.label);
    box.onchange = () => setValue(id, setting, box.checked);
    row.append(box);
    update = (value) => { box.checked = value; };
  } else if (setting.type === "select") {
    row.classList.add("tall");
    const group = make("div", "seg");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", setting.label);
    for (const option of setting.options) {
      const button = make("button", "", STYLE_NAMES[option.value] || option.label);
      button.type = "button";
      button.setAttribute("role", "radio");
      button.dataset.value = option.value;
      group.append(button);
    }
    row.append(group);
    if (note) row.append(note);
    let move;
    update = (value) => {
      if (!group.offsetWidth) return;
      if (move) move(value);
      else move = segmented(group, value, (picked) => setValue(id, setting, picked));
    };
  } else if (setting.type === "action") {
    if (note) { note.setAttribute("role", "status"); name.append(note); }
    if (setting.needs && !(setting.needs in window)) {
      note.textContent = setting.missing;
      return { setting, row, update };
    }
    const button = make("button", "small-button", setting.action);
    button.type = "button";
    button.onclick = () => { setValue(id, setting, Date.now()); say(note, setting.done); };
    row.append(button);
  } else if (setting.type === "file") {
    if (note) name.append(note);
    const problem = make("small", "problem");
    problem.setAttribute("role", "status");
    name.append(problem);
    const input = make("input");
    input.type = "file";
    input.accept = setting.accept;
    input.hidden = true;
    const choose = make("button", "small-button choose");
    const remove = make("button", "small-button remove", "Remove");
    choose.type = remove.type = "button";
    const store = setting.key === "customFont" ? storeFont : storeImage;
    const use = async (file) => {
      problem.textContent = "";
      choose.disabled = remove.disabled = true;
      if (file) say(choose, "Saving…");
      try {
        setValue(id, setting, await store(file));
      } catch (error) {
        say(problem, error.message);
        syncPage();
      }
      choose.disabled = remove.disabled = false;
    };
    choose.onclick = () => input.click();
    input.onchange = () => {
      const file = input.files[0];
      input.value = "";
      if (file) use(file);
    };
    remove.onclick = async () => { await use(null); choose.focus(); };
    const actions = make("div", "files");
    actions.append(choose, remove, input);
    row.append(actions);
    update = (value) => {
      say(choose, value ? "Change" : setting.empty);
      remove.classList.toggle("gone", !value);
    };
  } else {
    row.classList.add("tall");
    const output = make("output");
    // Numbers that mean something stay. The rest have words at both ends.
    if (!setting.low) name.append(output);
    const input = make("input");
    Object.assign(input, { type: "range" });
    const isSize = setting.key === "size";
    input.min = isSize ? 0 : setting.min;
    input.max = isSize ? 100 : setting.max;
    input.step = isSize ? .5 : setting.step;
    input.setAttribute("aria-label", setting.label);
    const read = () => isSize ? toSize(Number(input.value)) : Number(input.value);
    const paint = () => {
      const place = (input.value - input.min) / (input.max - input.min) * 100;
      input.style.setProperty("--fill", place + "%");
      const text = setting.key === "step" ? read() + (read() === 1 ? " second" : " seconds") : mkFormatSetting(setting, read());
      output.textContent = text;
      input.setAttribute("aria-valuetext", setting.low ? Math.round(place) + "%, " + setting.low + " to " + setting.high : text);
    };
    let glide = 0;
    input.onchange = save;
    input.oninput = () => { cancelFullFrame(glide); paint(); setValue(id, setting, read()); };
    const slide = make("div", "slide");
    if (setting.low) slide.append(make("span", "", setting.low), input, make("span", "", setting.high));
    else slide.append(input);
    row.append(slide);
    if (note) row.append(note);
    update = (value) => {
      if (document.activeElement === input) return paint();
      const target = isSize ? toPlace(value) : value;
      cancelFullFrame(glide);
      const from = Number(input.value);
      const began = performance.now();
      const moves = input.dataset.shown && !reduced.matches && Math.abs(from - target) >= Number(input.step);
      input.dataset.shown = "true";
      // The knob slides to a value it was given, for example after a reset.
      const step = (now) => {
        const part = moves ? Math.min(1, Math.max(0, now - began) / 280) : 1;
        input.value = from + (target - from) * (1 - (1 - part) ** 3);
        paint();
        if (part < 1) glide = fullFrame(step);
      };
      step(began);
    };
  }
  return { setting, row, update };
}

function settingsFor(id) {
  const all = addon(id).settings?.filter((setting) => setting.type !== "header") || [];
  if (id === LYRICS) all.push(WORDS.customFont);
  return all.map((setting) => ({ ...setting, ...WORDS[setting.key] }));
}

// Changed text fades in instead of swapping in one frame.
function say(element, text) {
  if (element.textContent === text) return;
  const first = !element.textContent;
  element.textContent = text;
  if (!first) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease" });
}

// Scrolls along while a section opens, so what it holds is never left below the edge.
function follow(event) {
  syncPage();
  const section = event.currentTarget;
  if (!section.open) return;
  const scroller = section.closest(".scroll");
  const until = performance.now() + 360;
  let stopped = false;
  const stop = () => { stopped = true; };
  scroller.addEventListener("wheel", stop, { once: true, passive: true });
  scroller.addEventListener("pointerdown", stop, { once: true });
  const step = () => {
    if (stopped || !section.isConnected) return;
    const view = scroller.getBoundingClientRect();
    const box = section.getBoundingClientRect();
    const need = Math.min(box.top - view.top - 8, box.bottom - view.bottom + 20);
    if (need > 0) scroller.scrollTop += need;
    if (performance.now() < until) fullFrame(step);
  };
  step();
}

function buildPage(id) {
  const list = settingsFor(id);
  const body = $("#detailBody");
  body.replaceChildren();
  const controls = [];
  if (!PAGES[id]) {
    const low = id === FLOW && saved.ytmod_performance_mode === "low";
    body.append(make("p", "about", low ? "Performance is set to Low, which keeps Aurora Flow off. You can change that in All settings." : addon(id).description));
  }
  if (!list.length) {
    body.append(make("p", "nothing", "Nothing to set up. Just turn it on or off up top."));
    return controls;
  }
  const holder = make("div", "settings");
  let target;
  for (const [title, keys] of PAGES[id] || [["Settings", list.map((setting) => setting.key)]]) {
    target = holder;
    if (title && PAGES[id]) {
      target = make("details");
      target.name = "more";
      const summary = make("summary", "", title);
      summary.insertAdjacentHTML("beforeend", ARROW);
      target.append(summary);
      target.addEventListener("toggle", follow);
      holder.append(target);
    } else if (title) holder.append(make("h3", "", title));
    for (const key of keys) {
      const control = buildControl(id, list.find((setting) => setting.key === key));
      controls.push(control);
      target.append(control.row);
    }
  }
  const reset = make("button", "reset", "Reset these settings");
  reset.type = "button";
  reset.onclick = () => {
    change(id, { ...mkDefaultsFor(addon(id)), ...(id === LYRICS && { customFont: "" }) });
    document.activeElement.blur();
    sync();
  };
  target.append(reset);
  body.append(holder);
  return controls;
}

function syncPage() {
  if (!page) return;
  const values = valuesOf(page.id);
  $("#detailOn").checked = isOn(page.id);
  const holder = $("#detailBody .settings");
  if (holder) holder.inert = !isOn(page.id);
  for (const { setting, row } of page.controls) {
    const shown = !!(mkConditionTrue(values, setting.visibleWhen) && (!setting.childOf || values[setting.childOf]));
    row.classList.toggle("gone", !shown);
    row.inert = !shown;
  }
  for (const { setting, row, update } of page.controls) if (!row.inert) update(values[setting.key]);
  $("#shot").classList.toggle("off", !isOn(page.id));
}

// These settings show up in the preview straight away.
function showLook() {
  const lyrics = valuesOf(LYRICS);
  const look = valuesOf(BACKGROUND);
  preview.classList.toggle("shade", lyrics.legibilityBackdrop);
  preview.classList.toggle("no-glow", !lyrics.braccatoGlow);
  if (shownStyle === "braccato") import("../extensions/braccato-core.js").then(({ setThemeSettings }) =>
    setThemeSettings?.(new Map([["blyrics-letter-wave", String(lyrics.braccatoLetterWave)]])));
  hideSungLines(lyrics.fadePreviousLines);
  if (engines.kawarp) for (const key of ["warpIntensity", "blurPasses", "brightness", "saturation", "contrast", "dithering"]) engines.kawarp[key] = look[key];
  engines.sky?.setOptions({
    speed: look.skySpeed, wave: look.skyWave, softness: look.skySoftness, brightness: look.skyBrightness,
    saturation: look.skySaturation, contrast: look.skyContrast, dithering: look.skyDithering,
  });
  loadPicture();
  own.classList.toggle("shown", !!(look.customBg && files.customBg && !look.customBgKawarp && preview.dataset.background !== "off"));
  own.style.filter = `blur(${look.customBgBlur / 2}px)`;
}

// Keeps every page showing the same values.
function sync() {
  wake();
  const lyrics = valuesOf(LYRICS);
  const lyricsOn = isOn(LYRICS);
  if ((lyrics.customFont || "") !== shownFont) {
    shownFont = lyrics.customFont || "";
    useFont(document);
    shownStyle = "";
  }
  if (lyrics.wordRenderer !== shownStyle) showLyrics(lyrics.wordRenderer);
  showSize();
  preview.classList.toggle("no-lyrics", !lyricsOn);
  const shown = isOn(BACKGROUND) ? valuesOf(BACKGROUND).backgroundStyle : "off";
  preview.dataset.background = shown;
  syncBackground();
  $("#lyricsNow").textContent = lyricsOn ? STYLE_NAMES[lyrics.wordRenderer] : "Off";
  $("#backgroundNow").textContent = STYLE_NAMES[shown] || "Off";
  $("#addonCount").textContent = LIST.filter(([id]) => isOn(id)).length + " on";
  showLook();
  syncPage();
}

$("#detailOn").onchange = (event) => { turn(page.id, event.target.checked); sync(); };

const detail = $("#detail");
const shot = $("#shot");
const EASE = "cubic-bezier(.22, 1, .36, 1)";
let flight = null;
// Where the big picture has to sit to cover its tile exactly.
function overTile(tile) {
  const small = $(".pic", tile).getBoundingClientRect();
  const list = $("#addonList").getBoundingClientRect();
  const scale = small.width / shot.offsetWidth;
  const above = Math.max(0, list.top - small.top) / scale;
  const below = Math.max(0, small.bottom - list.bottom) / scale;
  return {
    transform: `translate(${small.left - shot.offsetLeft}px, ${small.top - shot.offsetTop}px) scale(${scale})`,
    clipPath: `inset(${above}px 0 ${below}px round 18px)`,
  };
}
const inPlace = { transform: "none", clipPath: "inset(0 round 18px)" };
function land() {
  if (!flight) return;
  $(".pic", flight.tile).style.visibility = "";
  shot.style.visibility = "";
  flight.move.cancel();
  flight = null;
}
function fly(tile, home) {
  const { transform, clipPath } = getComputedStyle(shot);
  const from = home ? { transform, clipPath: clipPath === "none" ? inPlace.clipPath : clipPath } : overTile(tile);
  land();
  const move = shot.animate([from, home ? overTile(tile) : inPlace], { duration: reduced.matches ? 0 : home ? 300 : 360, easing: EASE, fill: "both" });
  flight = { tile, move };
  $(".pic", tile).style.visibility = "hidden";
  shot.style.visibility = "visible";
  move.onfinish = () => {
    if (home) return land();
    move.cancel();
    if (flight?.move === move) shot.style.visibility = "";
    for (const clip of $$("video", shot)) if (!reduced.matches) clip.play().catch(() => {});
  };
}

function openAddon(id, name, from) {
  const live = !!PAGES[id];
  land();
  $("#detailTitle").textContent = name;
  $("#detailOn").setAttribute("aria-label", name);
  detail.classList.add("instant");
  detail.classList.toggle("morph", !live);
  shot.innerHTML = live ? "" : cover(addon(id));
  $("#detailBody").scrollTop = 0;
  page = { id, controls: buildPage(id) };
  sync();
  void detail.offsetWidth;
  detail.classList.remove("instant");
  // The live preview stays where it is and this page slides in under it.
  preview.classList.toggle("front", live);
  open("detail", from);
  if (!live) {
    $("#addons").classList.add("under");
    fly(from, false);
  }
}

/* What's new. The notes use a little Markdown: bold, italic, code and links. */
function rich(parent, text) {
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\n]+)\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const [whole, label, href, bold, code, italic] = match;
    const node = make(href ? "a" : bold ? "b" : code ? "code" : "em", "", label || bold || code || italic);
    if (href) Object.assign(node, { href, target: "_blank", rel: "noopener noreferrer" });
    parent.append(text.slice(last, match.index), node);
    last = match.index + whole.length;
  }
  parent.append(text.slice(last));
}
function notes(release) {
  return [["New", release.features], ["Better", release.improvements], ["Fixed", release.fixes]].flatMap(([title, entries]) => {
    if (!entries?.length) return [];
    const list = make("ul");
    for (const entry of entries) {
      const item = make("li");
      rich(item, entry);
      list.append(item);
    }
    return [make("h3", "", title), list];
  });
}
async function loadNews() {
  const list = $("#newsList");
  if (list.childElementCount) return;
  const log = await fetch(chrome.runtime.getURL("changelog.json")).then((response) => response.json()).catch(() => null);
  const [latest, ...older] = (log?.releases || []).filter((release) => !release.skipped);
  if (!latest) return list.replaceChildren(make("p", "about", "No release notes available."));
  const card = make("div", "release");
  const date = new Date(latest.date + "T12:00").toLocaleDateString("en", { month: "long", day: "numeric" });
  card.append(make("strong", "", latest.title), make("span", "", "v" + latest.version + ", " + date));
  const earlier = older.slice(0, 5).map((release) => {
    const section = make("details", "release-more");
    section.name = "releases";
    const summary = make("summary");
    summary.append(make("span", "number", "v" + release.version), make("span", "name", release.title));
    summary.insertAdjacentHTML("beforeend", ARROW);
    section.append(summary, ...notes(release));
    section.addEventListener("toggle", follow);
    return section;
  });
  list.replaceChildren(card, ...notes(latest), ...(earlier.length ? [make("h3", "", "Earlier"), ...earlier] : []));
}

/* Help */
function showHealth(open) {
  const broken = !!open && !report;
  $("#helpLink").textContent = broken ? "Aurora isn't connected" : "Help";
  $("#helpLink").classList.toggle("warn", broken);
  $("#health strong").textContent = report ? "Aurora is connected" : "Aurora can't see YouTube Music";
  $("#health p").textContent = report
    ? "Lyrics missing or stuck? Refresh YouTube Music first."
    : "Open YouTube Music. If it's already open, refresh the page.";
}
function reportText() {
  const browser = "Browser:  " + (/(?:Chrome|Firefox)\/[\d.]+/.exec(navigator.userAgent)?.[0].replace("/", " ") || "unknown");
  if (!report) return ["Aurora Lyrics v" + VERSION, "YouTube Music: not connected", browser].join("\n");
  const { track, addons, error } = report;
  const styles = { standard: "Spicy Lyrics", amll: "Apple Music style", braccato: "Better Lyrics" };
  return [
    "Aurora Lyrics v" + VERSION,
    "URL:      " + (report.url || "-"),
    "Track:    " + (track?.title ? track.title + " - " + (track.artist || "unknown artist") : "nothing playing"),
    "Renderer: " + (styles[report.renderer] || report.renderer),
    "Panel:    " + (!report.panel ? "not mounted" : report.fullscreen ? "fullscreen" : "mounted"),
    "Add-ons:  " + addons.enabled + " of " + addons.installed + " on" + (addons.names.length ? " (" + addons.names.join(", ") + ")" : ""),
    "Viewport: " + report.viewport + " @" + report.dpr + "x",
    ...(error?.text ? ["Error:    [" + error.kind + "] " + error.text + " (" + Math.round((Date.now() - error.at) / 60000) + " min ago)"] : []),
    browser,
  ].join("\n");
}
$("#report").onclick = async () => {
  const label = $("#report span");
  const done = await navigator.clipboard.writeText(reportText()).then(() => true, () => false);
  say(label, done ? "Report copied" : "Couldn't copy the report");
  setTimeout(() => say(label, "Copy report"), 1800);
};

/* Screens */
const home = $("#home");
const stack = [];
function open(id, from) {
  const view = $("#" + id);
  (stack.at(-1)?.view || home).inert = true;
  stack.push({ view, from });
  view.inert = false;
  view.classList.add("open");
  home.classList.add("away");
  if (!preview.classList.contains("front")) preview.classList.add("away");
  preview.inert = true;
  $("h2", view).focus({ preventScroll: true });
}
function close() {
  const last = stack.pop();
  if (!last) return;
  last.view.classList.remove("open");
  last.view.inert = true;
  if (last.view.id === "detail") {
    const { id } = page;
    page = null;
    $("#addons").classList.remove("under");
    for (const clip of $$("#shot video")) clip.pause();
    preview.classList.remove("front");
    sortList();
    if (tiles[id]) {
      tiles[id].scrollIntoView({ block: "nearest" });
      fly(tiles[id], true);
    }
  }
  if (stack.length) stack.at(-1).view.inert = false;
  else {
    home.inert = preview.inert = false;
    home.classList.remove("away");
    preview.classList.remove("away");
  }
  last.from?.focus({ preventScroll: true });
}
for (const button of $$("[data-open]")) button.onclick = () => {
  if (button.dataset.open === "news") loadNews();
  open(button.dataset.open, button);
};
for (const button of $$("[data-back]")) button.onclick = close;
addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !stack.length || $("dialog[open]")) return;
  event.preventDefault();
  close();
});

sortList();
sync();
// Waits a moment for the song, so the preview opens in its colors.
await Promise.race([readPlayer(), wait(400)]);
opened = true;
loadPicture();
setInterval(readPlayer, 3000);
