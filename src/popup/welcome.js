import { Kawarp } from "../extensions/kawarp-core.js";
import { playStage, pauseStage, showStyle } from "./welcome-stage.js";
import { createTour } from "./welcome-tour.js";

const LYRICS = "ytmod-spicy-lyrics";
const TOUR = 3;
const LAST_STEP = 4;
const EASE = "cubic-bezier(.22, 1, .36, 1)";
const GLIDE = "cubic-bezier(.77, 0, .175, 1)";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const body = document.body;

/* ---- saved choices ---- */

const storage = chrome.storage.local;
const state = { style: "spicy", addons: { "ytmod-dynamic": true, "ytmod-animated-art": true } };

async function loadChoices() {
  await window.AURORA_ADDONS.seedDefaults();
  const { ytmod_registry: registry = {}, ytmod_settings: settings = {} } =
    await storage.get(["ytmod_registry", "ytmod_settings"]);
  state.style = settings[LYRICS]?.wordRenderer || "spicy";
  for (const id of Object.keys(state.addons)) state.addons[id] = !!registry[id]?.enabled;
}

// One write at a time, so two quick picks cannot overwrite each other.
let writing = Promise.resolve();
function save(key, change) {
  writing = writing
    .then(async () => {
      const { [key]: value = {} } = await storage.get(key);
      change(value);
      await storage.set({ [key]: value });
    })
    .catch((error) => console.warn("[Aurora Lyrics] Could not save your choice", error));
}

function saveStyle(style) {
  save("ytmod_settings", (settings) => {
    settings[LYRICS] = { ...settings[LYRICS], wordRenderer: style, lineRenderer: style };
  });
}

function saveAddon(id, enabled) {
  save("ytmod_registry", (registry) => {
    const { version } = window.AURORA_ADDONS.AVAILABLE.find((item) => item.id === id);
    registry[id] = { version, installedAt: Date.now(), ...registry[id], enabled };
  });
}

/* ---- background ---- */

// Kawarp normally flows the colors of the album cover. These stand in for one.
const COLORS = {
  spicy: ["#2a0618", "#e01040", "#ff7a4d", "#7a1050"],
  amll: ["#1b0a35", "#c2185b", "#ff6f91", "#5a35c8"],
  braccato: ["#06182e", "#d81b60", "#2f7fd6", "#ff8a65"],
};

const backdrop = $("#backdrop");
let kawarp = null;

function palette([base, ...blobs]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const paint = canvas.getContext("2d");
  paint.fillStyle = base;
  paint.fillRect(0, 0, 256, 256);
  const spots = [[70, 80, 130], [205, 190, 120], [215, 50, 110]];
  blobs.forEach((color, index) => {
    const [x, y, radius] = spots[index];
    const blob = paint.createRadialGradient(x, y, 0, x, y, radius);
    blob.addColorStop(0, color);
    blob.addColorStop(1, color + "00");
    paint.fillStyle = blob;
    paint.fillRect(0, 0, 256, 256);
  });
  return canvas;
}

function sizeBackdrop() {
  // A soft backdrop looks the same at half size and costs a quarter of the pixels.
  const scale = Math.min(devicePixelRatio || 1, 1.5) / 2;
  backdrop.width = Math.max(1, Math.round(innerWidth * scale));
  backdrop.height = Math.max(1, Math.round(innerHeight * scale));
}

function startBackdrop() {
  sizeBackdrop();
  try {
    kawarp = new Kawarp(backdrop, {
      warpIntensity: 0.6, blurPasses: 8, animationSpeed: reduced.matches ? 0.1 : 1,
      saturation: 1.25, brightness: 0.75, contrast: 1.15, outputSaturation: 1.25,
      dithering: 0.02, tintIntensity: 0, transitionDuration: 1200, scale: 1,
    });
  } catch (error) {
    // Without WebGL the page keeps its plain gradient.
    console.warn("[Aurora Lyrics] Moving background unavailable", error);
    return;
  }
  kawarp.setMaxFps(60);
  kawarp.loadImageElement(palette(COLORS[state.style] || COLORS.spicy));
  addEventListener("resize", sizeBackdrop);
}

let restTimer = 0;
function syncBackdrop() {
  // The switch only previews its effect on its own step and the last one.
  const on = state.addons["ytmod-dynamic"] || step < 2;
  body.classList.toggle("still", !on);
  clearTimeout(restTimer);
  // The tour covers the page and brings its own background.
  if (step === TOUR) restTimer = setTimeout(() => kawarp?.stop(), 500);
  else if (on && !document.hidden) kawarp?.start();
  else restTimer = setTimeout(() => kawarp?.stop(), 900);
}

/* ---- steps ---- */

let step = 0;
const steps = $$(".step").sort((a, b) => a.dataset.step - b.dataset.step);

function parts(section) {
  return [...section.children].flatMap((child) =>
    child.matches(".styles, .moods") ? [...child.children].filter((item) => !item.matches(".picked")) : [child]);
}

function enter(section, direction, delay = 0) {
  if (reduced.matches) return;
  if (section.id === "tour") {
    section.animate([{ opacity: 0, transform: "scale(1.03)" }, { opacity: 1, transform: "none" }], { duration: 520, easing: EASE });
    return;
  }
  parts(section).forEach((item, index) => {
    item.animate(
      [
        { opacity: 0, transform: `translate3d(${direction * 44}px, 0, 0)`, filter: "blur(8px)" },
        { opacity: 1, transform: "none", filter: "blur(0)" },
      ],
      { duration: 620, delay: delay + index * 55, easing: EASE, fill: "backwards" },
    );
  });
  // The ring belongs to a card, so it waits until the cards are there.
  section.querySelector(".picked")?.animate([{ opacity: 0 }, { opacity: 1 }],
    { duration: 400, delay: delay + 420, easing: "ease", fill: "backwards" });
}

function leave(section, direction) {
  if (reduced.matches) return;
  section.classList.add("leaving");
  const exit = section.animate(
    [
      { opacity: 1, transform: "none", filter: "blur(0)" },
      { opacity: 0, transform: `translate3d(${direction * -36}px, 0, 0)`, filter: "blur(6px)" },
    ],
    { duration: 240, easing: EASE },
  );
  exit.finished.catch(() => {}).then(() => section.classList.remove("leaving"));
}

function go(next) {
  next = Math.max(0, Math.min(LAST_STEP, next));
  if (next === step) return;
  endIntro();
  const direction = next > step ? 1 : -1;
  const last = step;
  const from = steps[step];
  const to = steps[next];
  step = next;
  leave(from, direction);
  from.inert = true;
  to.inert = false;
  body.dataset.step = String(step);
  for (const item of $$("header, main, .scrubber")) item.inert = step === TOUR;
  if (last === TOUR) {
    tour.leave();
    showStyle($("#stage"), state.style);
  }
  if (step === TOUR) tour.enter({ style: state.style, colors: palette(COLORS[state.style]), addons: state.addons, atEnd: last > step });
  enter(to, direction, 120);
  to.querySelector("h1").focus({ preventScroll: true });
  scrollTo(0, 0);
  syncSteps();
  syncBackdrop();
  if (stageRuns()) playStage();
  else setTimeout(() => stageRuns() || pauseStage(), 600);
  if (step === 1) movePicked(false);
}

function stageRuns() {
  return step < 2 || step === TOUR;
}

function syncSteps() {
  body.style.setProperty("--progress", String(step / LAST_STEP));
  for (const button of $$(".scrubber button")) {
    const own = Number(button.dataset.go);
    button.classList.toggle("reached", own <= step);
    if (own === step) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  }
  $("#skip").hidden = step === LAST_STEP;
}

/* ---- style picker ---- */

const radios = $$("[data-style]");
const picked = $(".picked");

function movePicked(animate) {
  const card = radios.find((radio) => radio.getAttribute("aria-checked") === "true") || radios[0];
  picked.style.transition = animate ? "" : "none";
  picked.style.width = card.offsetWidth + "px";
  picked.style.height = card.offsetHeight + "px";
  picked.style.transform = `translate(${card.offsetLeft}px, ${card.offsetTop}px)`;
}

function syncStyle() {
  for (const radio of radios) {
    const on = radio.dataset.style === state.style;
    radio.setAttribute("aria-checked", String(on));
    radio.tabIndex = on ? 0 : -1;
  }
}

function pickStyle(style) {
  if (style === state.style) return;
  state.style = style;
  syncStyle();
  movePicked(true);
  saveStyle(style);
  kawarp?.loadImageElement(palette(COLORS[style]));
  showStyle($("#stage"), style);
}

$("#styles").addEventListener("click", (event) => {
  const radio = event.target.closest("[data-style]");
  if (radio) pickStyle(radio.dataset.style);
});
$("#styles").addEventListener("keydown", (event) => {
  const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!move) return;
  event.preventDefault();
  const index = radios.indexOf(document.activeElement);
  const next = radios[(index + move + radios.length) % radios.length];
  next.focus();
  pickStyle(next.dataset.style);
});

/* ---- mood switches ---- */

const switches = $$("[data-addon]");

function syncMood() {
  for (const button of switches) button.setAttribute("aria-checked", String(state.addons[button.dataset.addon]));
  body.classList.toggle("still-cover", !state.addons["ytmod-animated-art"]);
}

for (const button of switches) {
  button.addEventListener("click", () => {
    const id = button.dataset.addon;
    state.addons[id] = !state.addons[id];
    saveAddon(id, state.addons[id]);
    syncMood();
    syncBackdrop();
  });
}

/* ---- opening ---- */

let intro = [];
function endIntro() {
  if (!body.classList.contains("intro")) return;
  body.classList.remove("intro");
  for (const animation of intro) animation.finish();
  intro = [];
}

function playIntro() {
  if (reduced.matches) return endIntro();
  // The logo draws itself in the middle of the page, then travels to its corner.
  const logo = $("#logo");
  const place = logo.getBoundingClientRect();
  const size = 148;
  const x = innerWidth / 2 - (place.left + place.width / 2);
  const y = innerHeight / 2 - (place.top + place.height / 2);
  const middle = `translate(${x}px, ${y}px) scale(${size / place.width})`;
  const travel = logo.animate(
    [{ transform: middle }, { transform: middle, offset: 0.62, easing: GLIDE }, { transform: "none" }],
    { duration: 2350, fill: "backwards" },
  );
  intro.push(travel);
  setTimeout(() => {
    if (!body.classList.contains("intro")) return;
    body.classList.remove("intro");
    enter(steps[0], 1);
  }, 1750);
}

/* ---- wiring ---- */

const tour = createTour($("#tour"), { back: () => go(TOUR - 1), done: () => go(TOUR + 1) });

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-go]");
  if (target) go(Number(target.dataset.go));
});
$("#skip").addEventListener("click", () => go(LAST_STEP));
addEventListener("resize", () => movePicked(false));
document.addEventListener("visibilitychange", () => {
  syncBackdrop();
  if (document.hidden) pauseStage();
  else if (stageRuns()) playStage();
});

try {
  await loadChoices();
} catch (error) {
  console.warn("[Aurora Lyrics] Could not read your settings", error);
}
if (!COLORS[state.style]) state.style = "spicy";
syncStyle();
syncMood();
syncSteps();
startBackdrop();
syncBackdrop();
playIntro();
showStyle($("#stage"), state.style);
