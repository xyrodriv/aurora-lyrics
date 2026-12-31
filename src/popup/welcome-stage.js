// The lyric preview on the welcome page. Every style runs its real engine on the
// same demo song, driven by one clock instead of a player.
import { AMLL_CSS } from "./welcome-engines.js";

// Original demo lyrics. Each word is followed by how long it is sung, in seconds.
const SONG = [
  [0.5, "Hit:.35 play:.5 and:.25 let:.3 the:.2 room:.45 go:.4 quiet:.9"],
  [4.2, "Every:.5 word:.55 arrives:.7 right:.45 on:.3 time:1.3"],
  [8.4, "Sing:.5 it:.25 loud,:.8 sing:.5 it:.25 sideways:1"],
  [12.1, "Nobody's:.75 keeping:.55 score:.6 tonight:1"],
  [15.3, "Hold:.6 on:.4 to:.2 the:.2 last:.6 note:1.9"],
  [19.5, "Let:.35 it:.25 glow:1.7"],
  [22.1, "One:.4 more:.4 song:.7 before:.5 we:.25 go:1.5"],
];
export const SONG_LENGTH = 27;
// Open on the second line, so a sung line is already above it.
const SONG_START = 3.9;

const lines = SONG.map(([start, text]) => {
  let at = start;
  const words = text.split(" ").map((entry) => {
    const split = entry.lastIndexOf(":");
    const word = { text: entry.slice(0, split), start: at };
    at += Number(entry.slice(split + 1));
    word.end = at;
    return word;
  });
  return { start, end: at, words };
});

function addStyle(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.append(style);
}

function box(className) {
  const element = document.createElement("div");
  element.className = className;
  return element;
}

async function spicy(host) {
  const frame = document.createElement("iframe");
  frame.title = "Spicy Lyrics preview";
  frame.tabIndex = -1;
  const loaded = new Promise((resolve, reject) => {
    frame.addEventListener("load", resolve, { once: true });
    frame.addEventListener("error", reject, { once: true });
  });
  frame.src = "../spicy-lyrics-renderer/renderer.html";
  host.append(frame);
  await loaded;
  const post = (message) => frame.contentWindow?.postMessage(message, location.origin);
  const settings = { smoothScrolling: true, fadePreviousLines: true, size: 1.3 };
  post({
    type: "aurora-spicy:load",
    ...settings,
    lyrics: {
      Type: "Syllable",
      StartTime: lines[0].start,
      Content: lines.map((line) => ({
        Type: "Vocal",
        OppositeAligned: false,
        Lead: {
          StartTime: line.start,
          EndTime: line.end,
          Syllables: line.words.map((word) => ({
            Text: word.text, StartTime: word.start, EndTime: word.end, IsPartOfWord: false,
          })),
        },
      })),
    },
  });
  return {
    hideSung: (hide) => post({ type: "aurora-spicy:settings", fadePreviousLines: hide }),
    tick: (time) => post({ type: "aurora-spicy:time", positionMs: time * 1000 }),
    destroy: () => frame.remove(),
  };
}

async function amll(host) {
  addStyle("wl-amll-css", AMLL_CSS);
  // The extension's stylesheet keeps this engine hidden until the page has this class.
  document.body.classList.add("amll-active");
  const { LyricPlayer } = await import("../extensions/amll-core.js");
  const mount = box("");
  mount.id = "ym-sl-amll-host";
  host.append(mount);
  const player = new LyricPlayer();
  player.setWordFadeWidth(0.5);
  player.setAlignPosition(0.42);
  player.setOverscanPx(150);
  player.getElement().style.height = "100%";
  mount.append(player.getElement());
  const measure = () => {
    if (!mount.clientWidth || !mount.clientHeight) return;
    player.size[0] = mount.clientWidth;
    player.size[1] = mount.clientHeight;
  };
  measure();
  const observer = new ResizeObserver(() => {
    measure();
    player.calcLayout("resize");
  });
  observer.observe(mount);
  // The engine reads a space between words as its own entry.
  const time = clock();
  player.setLyricLines(lines.map((line) => ({
    startTime: line.start * 1000,
    endTime: line.end * 1000,
    translatedLyric: "",
    romanLyric: "",
    isBG: false,
    isDuet: false,
    words: line.words.flatMap((word, index) => {
      const entry = { word: word.text, startTime: word.start * 1000, endTime: word.end * 1000 };
      return index ? [{ word: " ", startTime: entry.startTime, endTime: entry.startTime }, entry] : [entry];
    }),
  })), time * 1000);
  player.calcLayout("continuous-scroll");
  player.update(0);
  player.resume();
  let last = performance.now();
  return {
    hideSung: (hide) => player.setHidePassedLines(hide),
    tick(now, jumped) {
      const stamp = performance.now();
      player.setCurrentTime(now * 1000, jumped);
      player.update(Math.min(64, stamp - last));
      last = stamp;
    },
    destroy() {
      observer.disconnect();
      player.dispose();
      mount.remove();
    },
  };
}

async function braccato(host) {
  const engine = await import("../extensions/braccato-core.js");
  addStyle("wl-braccato-css", engine.CSS
    .replace(/@import\s+url\([^)]*\)\s*;/g, "")
    .replace(/:root\b/g, ".wl-braccato"));
  const scroller = box("wl-braccato");
  const mount = box("wl-braccato-lines");
  scroller.append(mount);
  host.append(scroller);
  const renderer = engine.createLyricsRenderer({
    document,
    window,
    mount,
    layout: "scroll",
    host: {
      isViewVisible: () => true,
      isLoaderActive: () => false,
      syncAdState: () => false,
      getScrollElement: () => scroller,
      setResumeAffordanceVisible() {},
      seek() {},
      log() {},
    },
  });
  engine.setThemeSettings?.(new Map([["blyrics-letter-wave", "true"]]));
  renderer.setLyrics(lines.map((line) => ({
    startTimeMs: line.start * 1000,
    durationMs: (line.end - line.start) * 1000,
    words: line.words.map((word) => word.text).join(" "),
    agent: "v1",
    parts: line.words.map((word, index) => ({
      startTimeMs: word.start * 1000,
      durationMs: (word.end - word.start) * 1000,
      words: (index ? " " : "") + word.text,
    })),
  })), { songKey: "welcome", noLyrics: false, songwriters: [], mount });
  return {
    hideSung: (hide) => scroller.classList.toggle("wl-hide-sung", hide),
    // The trims cancel the engine's built-in lead, as the extension does.
    tick: (time) => renderer.tick(time, {
      isPlaying: heldAt === null,
      eventCreationTime: Date.now(),
      smoothScroll: true,
      globalLyricOffset: 0,
      lyricOffset: 0,
      richsyncOffsetTrim: 0.15,
      lineOffsetTrim: 0.115,
      playbackRate: 1,
      followPausedSeeks: true,
    }),
    destroy() {
      renderer.destroy?.();
      scroller.remove();
    },
  };
}

const ENGINES = { spicy, amll, braccato };

let startedAt = performance.now() - SONG_START * 1000;
let heldAt = null;
let offset = 0;
let hideSung = null;
let onFrame = null;
let lastTime = 0;
let frame = 0;
let current = null;
let request = 0;

function songTime() {
  return heldAt ?? ((performance.now() - startedAt) / 1000) % SONG_LENGTH;
}

// Where the lyrics are. A positive offset shows them later, as in the extension.
function clock() {
  return Math.max(0, Math.min(SONG_LENGTH, songTime() - offset));
}

export function seek(time) {
  if (heldAt !== null) heldAt = time;
  else startedAt = performance.now() - time * 1000;
}

export function holdSong(hold) {
  const time = songTime();
  heldAt = hold ? time : null;
  if (!hold) seek(time);
}

export function setOffset(ms) {
  offset = ms / 1000;
}

/** Whether finished lines fade away. Until this is called, each style decides. */
export function hideSungLines(hide) {
  hideSung = hide;
  current?.engine.hideSung(hide);
}

/** Calls back with the song's time on every frame. */
export function followSong(callback) {
  onFrame = callback;
}

function loop() {
  frame = requestAnimationFrame(loop);
  const time = clock();
  const jumped = Math.abs(time - lastTime) > 1;
  lastTime = time;
  current?.engine.tick(time, jumped);
  onFrame?.(songTime());
}

export function playStage() {
  if (!frame) frame = requestAnimationFrame(loop);
}

export function pauseStage() {
  cancelAnimationFrame(frame);
  frame = 0;
}

/** Crossfade the stage to another lyric style. */
export async function showStyle(stage, style) {
  const id = ++request;
  const host = box("wl-engine");
  // The engines measure their text while they mount, so the host needs its size now.
  stage.append(host);
  let engine;
  try {
    engine = await ENGINES[style](host);
  } catch (error) {
    host.remove();
    console.warn("[Aurora Lyrics] Preview unavailable:", style, error);
    return false;
  }
  if (id !== request) {
    engine.destroy();
    host.remove();
    return false;
  }
  const previous = current;
  current = { engine, host };
  if (hideSung !== null) engine.hideSung(hideSung);
  engine.tick(clock(), true);
  playStage();
  requestAnimationFrame(() => host.classList.add("shown"));
  if (previous) {
    previous.host.classList.remove("shown");
    setTimeout(() => {
      previous.engine.destroy();
      previous.host.remove();
    }, 450);
  }
  return true;
}
