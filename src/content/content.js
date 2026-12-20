/*
 * Aurora Lyrics content script for music.youtube.com. Add-ons are managed by the extension popup and page.

 *
 * TRUSTED TYPES: YouTube Music enforces a TrustedHTML policy that blocks EVERY
 * string-to-HTML/XML sink — innerHTML, insertAdjacentHTML, AND DOMParser for
 * both text/html and application/xml. So ALL DOM is built with
 * createElement/appendChild/textContent/createElementNS only. Never use innerHTML.
 */

(() => {
  "use strict";
  // Console branding: a red Aurora badge on every log, shaped like the
  // coloured tags Better Lyrics prints. Bound helpers keep the real call
  // site in DevTools instead of pointing at a wrapper.
  const AURORA_BADGE = "background:#dc2626;color:#fff;padding:1px 5px;border-radius:3px;font-weight:600";
  const alLog = console.log.bind(console, "%cAurora Lyrics", AURORA_BADGE);
  const alDebug = console.debug.bind(console, "%cAurora Lyrics", AURORA_BADGE);

  /* ---- DOM helpers (Trusted-Types safe) ---- */
  const $ = (s, r) => (r || document).querySelector(s);

  // Expose the extension root to PAGE-world snippets (they are injected as
  // <script src> and have no chrome.runtime). data-* is readable across worlds.
  try { document.documentElement.dataset.ymExtBase = chrome.runtime.getURL(""); } catch (_) {}

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2).toLowerCase(), v);
      else e.setAttribute(k, v);
    }
    for (const kid of kids) {
      if (kid == null) continue;
      e.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    }
    return e;
  }

  function svgIcon(d) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("fill-rule", "evenodd");
    svg.appendChild(p);
    return svg;
  }
  const ICON_CLOSE = "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z";
  const ICON_CHEVRON = "M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z";

  /* ---- storage (chrome.storage.local; async) ----
     Every read goes through safeStorageGet, because the plain
     `chrome.storage.local.get(key, cb)` form has a failure mode that leaves the
     callback NEVER called.

     Once the extension is reloaded or updated, the content script already running
     in an open tab is orphaned. From that moment every chrome.* call either throws
     "Extension context invalidated" or silently drops its callback.

     So: never trust the callback to arrive. Check lastError, catch the synchronous
     throw, and time the read out. Track failures so migrations never overwrite unread data.

     The two permanent-lyrics helpers below are the deliberate exception: they
     reject so the UI can report a failed read, and safeStorageGet only resolves. */
  const STORAGE_TIMEOUT_MS = 1500;
  let storageReadFailed = false;
  function safeStorageGet(key, fallback) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const done = (value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(value);
      };
      const fail = (why) => {
        storageReadFailed = true;
        console.warn(`[YTMod] chrome.storage read of "${key}" failed (${why}). The extension was probably reloaded — refresh this tab.`);
        done(fallback);
      };
      timer = setTimeout(() => fail("timed out, callback never fired"), STORAGE_TIMEOUT_MS);
      try {
        chrome.storage.local.get(key, (r) => {
          if (chrome.runtime.lastError) {
            fail(chrome.runtime.lastError.message);
            return;
          }
          const value = r ? r[key] : undefined;
          done(value == null ? fallback : value);
        });
      } catch (err) {
        // "Extension context invalidated" throws synchronously, right here.
        fail((err && err.message) || "context invalidated");
      }
    });
  }
  function safeStorageSet(payload) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const done = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve();
      };
      timer = setTimeout(() => {
        console.warn("[YTMod] chrome.storage write timed out; the extension was probably reloaded.");
        done();
      }, STORAGE_TIMEOUT_MS);
      try {
        chrome.storage.local.set(payload, () => {
          if (chrome.runtime.lastError) {
            console.warn("[YTMod] chrome.storage write failed:", chrome.runtime.lastError.message);
          }
          done();
        });
      } catch (err) {
        console.warn("[YTMod] chrome.storage write threw:", (err && err.message) || err);
        done();
      }
    });
  }
  const getReg = () => safeStorageGet("ytmod_registry", {});
  const setReg = (reg) => safeStorageSet({ ytmod_registry: reg });
  // Performance mode. GLOBAL, not per add-on: one governor over
  // the three Kawarp backdrops (page, Now Playing rail, fullscreen), so it is
  // stored once and mirrored into every add-on's settings envelope by
  // postExtensionSettings(). Add-ons treat it as a cap on top of their own
  // toggles; nothing here flips a user's add-on switch behind their back.
  const PERFORMANCE_KEY = "ytmod_performance_mode";
  const PERFORMANCE_MODES = ["ultra", "normal", "low"];
  // Add-ons Low mode takes out entirely. Aurora Flow is pure motion — page
  // transitions, panel reflow, micro-interactions — so it is the one add-on
  // where a slower machine buys back real frames by losing it. It has no on/off
  // switch of its own (once installed it is always on), so a "disabled" record
  // would leave a row that still says Installed with nothing running; Low
  // UNINSTALLS it instead and remembers that it did, so Normal/Ultra puts it
  // back and nothing the user removed themselves is ever reinstalled

  const LOW_MODE_SUSPENDED = ["ytmod-smooth-motion"];
  const PERF_SUSPENDED_KEY = "ytmod_perf_suspended";
  let performanceMode = "ultra";
  let performanceModeReady = null;
  const normalizePerformanceMode = (value) => {
    const mode = String(value || "").toLowerCase();
    return PERFORMANCE_MODES.indexOf(mode) === -1 ? "ultra" : mode;
  };
  const lowModeBlocks = (id) =>
    performanceMode === "low" && LOW_MODE_SUSPENDED.indexOf(id) !== -1;
  const lowModeNotice = (id) => {
    const ext = findAvail(id);
    return "Performance mode is set to Low. Choose Normal or Ultra in Settings to use " +
      (ext ? ext.name : "this add-on") + ".";
  };
  const getPerformanceSuspended = () => safeStorageGet(PERF_SUSPENDED_KEY, {});
  const setPerformanceSuspended = (map) => safeStorageSet({ [PERF_SUSPENDED_KEY]: map });
  // Removes an add-on without the "restart required" notice: the governor is not
  // the user uninstalling something, and its teardown is the same one the normal
  // path sends. Mirrors uninstall() minus the UI, the toast and the scrim.
  async function suspendAddon(id) {
    const reg = await getReg();
    if (!reg[id]) return;
    applyExtension(id, false);
    delete reg[id];
    await setReg(reg);
    await removeExtensionSettings(id);
    await bgDel(id);
  }

  // Puts back one Low removed. Re-added at enabled:true because that is the only
  // state Aurora Flow ever has.
  async function restoreSuspendedAddon(id) {
    const ext = findAvail(id);
    const reg = await getReg();
    if (!ext || reg[id]) return;
    reg[id] = { enabled: true, version: ext.version || "?", installedAt: Date.now() };
    await setReg(reg);
    applyExtension(id, true);
  }

  // Applies the mode's add-on restrictions: out on the way into Low, back on the
  // way out. Runs BEFORE the registry is applied at boot, so Low never mounts an
  // add-on just to tear it down.
  async function applyPerformanceRestrictions(mode) {
    const suspended = (await getPerformanceSuspended()) || {};
    const reg = await getReg();
    let dirty = false;
    if (mode === "low") {
      for (const id of LOW_MODE_SUSPENDED) {
        if (!reg[id]) continue;
        // Quiet: the mode toast is the notification, not a second one.
        await suspendAddon(id);
        suspended[id] = true;
        dirty = true;
      }
    } else {
      const ids = Object.keys(suspended);
      for (const id of ids) {
        // Only what Low removed — the map never holds anything the user
        // uninstalled for their own reasons.
        if (!reg[id]) await restoreSuspendedAddon(id);
        delete suspended[id];
      }
      if (ids.length) dirty = true;
    }
    if (dirty) await setPerformanceSuspended(suspended);
  }
  const loadPerformanceMode = () => {
    if (!performanceModeReady) {
      performanceModeReady = safeStorageGet(PERFORMANCE_KEY, "ultra").then((value) => {
        performanceMode = normalizePerformanceMode(value);
        return performanceMode;
      });
    }
    return performanceModeReady;
  };
  const storePerformanceMode = (value) => {
    performanceMode = normalizePerformanceMode(value);
    performanceModeReady = Promise.resolve(performanceMode);
    return safeStorageSet({ [PERFORMANCE_KEY]: performanceMode });
  };
  // Re-post every enabled add-on's settings so a mode change lands immediately
  // instead of on the next track change or reload.
  const pushPerformanceMode = async () => {
    const reg = await getReg();
    for (const id of Object.keys(reg)) {
      if (!reg[id] || !reg[id].enabled) continue;
      const ext = findAvail(id);
      if (!ext) continue;
      const settings = await getExtensionSettings(ext);
      postExtensionSettings(id, settings);
    }
  };
  const performanceLabel = (mode) => mode.charAt(0).toUpperCase() + mode.slice(1);
  async function choosePerformanceMode(raw) {
    const mode = normalizePerformanceMode(raw);
    await storePerformanceMode(mode);
    await pushPerformanceMode();
    await applyPerformanceRestrictions(mode);
    toast("Performance: " + performanceLabel(mode));
  }

  const EXT_SETTINGS_KEY = "ytmod_settings";
  const GLOBAL_TIMING_KEY = "aurora_global_offset_ms";

  // The panel previews input locally. Persist only a committed user gesture.
  function saveGlobalTiming(event) {
    if (!event.isTrusted) return;
    const selector = event.type === "change" ? "input.ym-sl-global-range" : "button.ym-sl-global-reset";
    const control = event.target.closest?.(".ym-sl-global-timing " + selector);
    if (!control) return;
    const ms = event.type === "change" ? control.valueAsNumber : 0;
    if (Number.isFinite(ms)) {
      chrome.storage.local.set({ [GLOBAL_TIMING_KEY]: Math.max(-2000, Math.min(2000, Math.round(ms / 10) * 10)) });
    }
  }
  document.addEventListener("change", saveGlobalTiming, true);
  document.addEventListener("click", saveGlobalTiming, true);
  // Audio reaction shipped its threshold at 50% and then 30% while it was being
  // tuned; the final default is 65%. Profiles that enabled it before this
  // change have one of those old defaults saved, so move that untouched old
  // default once instead of leaving them on a value they never chose.
  const KAWARP_AUDIO_DEFAULT_KEY = "ytmod_kawarp_audio_default_65";
  let kawarpAudioDefaultMigration = null;
  let extensionSettingsStore = null;
  let extensionSettingsWrite = Promise.resolve();
  const getExtensionSettingsStore = () => {
    if (extensionSettingsStore) return Promise.resolve(extensionSettingsStore);
    return safeStorageGet(EXT_SETTINGS_KEY, {}).then((value) => {
      extensionSettingsStore = value || {};
      return extensionSettingsStore;
    });
  };
  const migrateKawarpAudioDefault = () => {
    if (kawarpAudioDefaultMigration) return kawarpAudioDefaultMigration;
    // Queue behind any settings write that is already in flight, and keep the
    // marker and the rewritten store in one storage write. If that write fails
    // or times out, neither lands, so the next read retries instead of leaving
    // the old 50% value marked as migrated.
    const task = extensionSettingsWrite.then(async () => {
      const migrated = await safeStorageGet(KAWARP_AUDIO_DEFAULT_KEY, false);
      if (migrated) return;
      const store = await getExtensionSettingsStore();
      // A failed storage read falls back to an empty object. Never write that
      // back: it would erase every add-on's settings along with the migration.
      if (storageReadFailed) return;
      const saved = store["ytmod-dynamic"] || {};
      const next = Object.assign({}, store);
      const savedThreshold = Number(saved.audioReactiveThreshold);
      if (savedThreshold === 0.3 || savedThreshold === 0.5) {
        next["ytmod-dynamic"] = Object.assign({}, saved, { audioReactiveThreshold: 0.65 });
        extensionSettingsStore = next;
      }
      await safeStorageSet({
        [KAWARP_AUDIO_DEFAULT_KEY]: true,
        [EXT_SETTINGS_KEY]: next,
      });
    });
    extensionSettingsWrite = task.catch(() => {});
    kawarpAudioDefaultMigration = task.catch(() => {});
    return kawarpAudioDefaultMigration;
  };
  const settingNumber = (setting, value) => {
    const numeric = Number(value);
    const fallback = Number(setting.default);
    const clamped = Number.isFinite(numeric) ? numeric : fallback;
    return Math.min(Number(setting.max), Math.max(Number(setting.min), clamped));
  };
  const settingValue = (setting, value) => {
    if (setting.type === "text") {
      const text = value == null ? "" : String(value);
      return text.slice(0, Number(setting.maxLength) || 200);
    }
    if (setting.type === "toggle") {
      if (typeof value === "string") {
        return !/^(false|0|off|no)$/i.test(value.trim());
      }
      return value == null ? Boolean(setting.default) : Boolean(value);
    }
    if (setting.type === "select") {
      const allowed = (setting.options || []).map((option) => String(option.value));
      const chosen = value == null ? "" : String(value);
      return allowed.indexOf(chosen) !== -1 ? chosen : String(setting.default);
    }
    if (setting.type === "file") {
      // ⭐ Boolean, NOT a number. Without this branch a file setting fell through
      // to settingNumber(), which turns `false` into 0 and then clamps against
      // undefined min/max — producing NaN. NaN is falsy, so the custom background
      // switched itself off the moment settings were re-read (panel reopen, page
      // reload), which looked like "it reverts to Kawarp".
      // The blob itself lives in IndexedDB; this key only means "an image is set".
      if (typeof value === "string") return !/^(false|0|off|no|)$/i.test(value.trim());
      return value === true || value === 1;
    }
    return settingNumber(setting, value);
  };
  const getExtensionDefaults = (ext) => Object.fromEntries(
    (ext.settings || [])
      // Section headers (type:"header") are display-only and have no key, so
      // they must be filtered out before Object.fromEntries or the result
      // would contain a junk `undefined` key that breaks getExtensionSettings.
      .filter((setting) => setting.type !== "header")
      .map((setting) => [setting.key, settingValue(setting, setting.default)])
  );
  const getExtensionSettings = async (ext) => {
    await migrateKawarpAudioDefault();
    const store = await getExtensionSettingsStore();
    const defaults = getExtensionDefaults(ext);
    const saved = store[ext.id] || {};
    const out = Object.fromEntries(
      Object.keys(defaults).map((key) => {
        const setting = ext.settings.find((item) => item.key === key);
        return [key, settingValue(setting, saved[key] == null ? defaults[key] : saved[key])];
      })
    );
    // One-time migration from the old pair of Renderer toggles. The new catalog
    // has wordRenderer/lineRenderer, but an install saved before them still has
    // only the booleans; moving them here means the add-on never sees a default
    // that silently overwrites the user's old choice.
    const savedTrue = (value) => value === true || value === 1 || String(value).toLowerCase() === "true";
    if (saved.wordRenderer == null && savedTrue(saved.amllWordTracks)) out.wordRenderer = "amll";
    if (saved.lineRenderer == null && savedTrue(saved.spicyLineTracks)) out.lineRenderer = "spicy";
    // Keys outside the add-on catalog (the custom font block) have no `setting`
    // descriptor, so the loop above drops them. Without this they vanish on the
    // next open: the panel then claims "default font" while the lyrics still use
    // the custom face, and Default can no longer clear it.
    if (saved.customFont != null) out.customFont = saved.customFont;
    return out;
  };
  /* ---- bridge payload limits ------------------------------------------------
     chrome.storage.local is shared by every add-on, so a page-world script that
     could write arbitrary ids, keys and sizes could fill the quota and break
     every other write (lyric cache, owner tokens, settings) — a functional DoS,
     not just junk. Settings are limited to the keys the catalog declares; caches
     and lyrics files get hard byte caps. */
  const SETTINGS_MAX_BYTES = 64 * 1024;
  const CACHE_MAX_BYTES = 2 * 1024 * 1024;
  const LYRICS_MAX_BYTES = 4 * 1024 * 1024;
  const LYRICS_FILE_MAX_BYTES = 512 * 1024;
  const byteSize = (value) => {
    try { return JSON.stringify(value).length; } catch (_) { return Infinity; }
  };
  const sanitizeExtensionSettings = (id, values, trustedFont = false) => {
    const ext = findAvail(String(id || ""));
    if (!ext) throw new Error("unknown add-on: " + id);
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      throw new Error("add-on settings must be an object");
    }
    const allowed = new Set(
      (ext.settings || []).filter((s) => s && s.type !== "header" && s.key).map((s) => s.key)
    );
    // The custom-font block writes outside the settings list (see getExtensionSettings).
    allowed.add("customFont");
    const out = {};
    for (const key of Object.keys(values)) {
      if (!allowed.has(key) || values[key] === undefined) continue;
      out[key] = values[key];
    }
    // Only extension UI may supply an uploaded font larger than the page-world limit.
    const { customFont, ...rest } = out;
    const uploaded = trustedFont && id === "ytmod-spicy-lyrics" &&
      typeof customFont === "string" && customFont.length < 11200000 &&
      /^data:font\/(ttf|otf|woff2?);base64,[A-Za-z0-9+/]+=*$/.test(customFont);
    if (byteSize(uploaded ? rest : out) > SETTINGS_MAX_BYTES) throw new Error("add-on settings payload too large");
    return out;
  };
  const saveExtensionSettings = (id, values, trustedFont = false) => {
    // Reachable from the page world (window.YTMod.saveExtensionSettings), so the
    // id and keys are checked before anything reaches chrome.storage.
    let safeValues;
    try {
      safeValues = sanitizeExtensionSettings(id, values, trustedFont);
    } catch (err) {
      return Promise.reject(err);
    }
    extensionSettingsWrite = extensionSettingsWrite.catch(() => {}).then(async () => {
      const store = await getExtensionSettingsStore();
      extensionSettingsStore = Object.assign({}, store, { [id]: Object.assign({}, safeValues) });
      await chrome.storage.local.set({ [EXT_SETTINGS_KEY]: extensionSettingsStore }).catch(error => {
        extensionSettingsStore = store;
        throw error;
      });
    });
    // A theme's settings ARE its styling, so they take effect immediately rather
    // than on the next page load. Saved first, classed second: if the write is
    // interrupted the classes stay consistent with what the panel is showing.
    const ext = findAvail(id);
    if (ext && ext.cssUrl) applyThemeOptions(ext, values);
    return extensionSettingsWrite;
  };
  const removeExtensionSettings = (id) => {
    extensionSettingsWrite = extensionSettingsWrite.catch(() => {}).then(async () => {
      const store = await getExtensionSettingsStore();
      const next = Object.assign({}, store);
      delete next[id];
      extensionSettingsStore = next;
      await new Promise((res) => chrome.storage.local.set({ [EXT_SETTINGS_KEY]: extensionSettingsStore }, res));
    });
    return extensionSettingsWrite;
  };
  const postExtensionSettings = (id, settings) => {

    // performanceMode rides along in EVERY add-on's envelope: it is one global
    // governor (see PERFORMANCE_KEY above), and this is the only chokepoint every
    // settings post passes through.
    window.postMessage({
      type: "ytmod-settings",
      id,
      settings: Object.assign({}, settings, { performanceMode }),
    }, "*");
  };
  const PERMANENT_LYRICS_KEY = "ytmod_spicy_lyrics_ttml";
  let permanentLyricsWrite = Promise.resolve();
  const getPermanentLyrics = (trackKey) => new Promise((resolve, reject) => {
    chrome.storage.local.get(PERMANENT_LYRICS_KEY, (r) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      const file = r[PERMANENT_LYRICS_KEY]?.[trackKey];
      // Legacy TTML imports were saved as raw XML strings.
      resolve(typeof file === "string" || ((file?.format === "lrc" || file?.format === "alf" || file?.format === "alrc") && typeof file.text === "string") ? file : null);
    });
  });
  const writePermanentLyrics = (trackKey, file) => {
    if (typeof trackKey !== "string" || !trackKey || trackKey.length > 200) {
      return Promise.reject(new Error("invalid lyrics track key"));
    }
    if (file !== null && (file === undefined || byteSize(file) > LYRICS_FILE_MAX_BYTES)) {
      return Promise.reject(new Error("lyrics payload too large"));
    }
    const write = permanentLyricsWrite.then(() => new Promise((resolve, reject) => {
      chrome.storage.local.get(PERMANENT_LYRICS_KEY, (r) => {
        const error = chrome.runtime.lastError;
        if (error) {
          reject(new Error(error.message));
          return;
        }
        const saved = Object.assign({}, r[PERMANENT_LYRICS_KEY] || {});
        if (file === null) delete saved[trackKey];
        else saved[trackKey] = file;
        if (byteSize(saved) > LYRICS_MAX_BYTES) {
          reject(new Error("stored lyrics are at their size limit"));
          return;
        }
        chrome.storage.local.set({ [PERMANENT_LYRICS_KEY]: saved }, () => {
          const error = chrome.runtime.lastError;
          if (error) reject(new Error(error.message));
          else resolve();
        });
      });
    }));
    permanentLyricsWrite = write.catch(() => {});
    return write;
  };
  // ---- Spicy Lyrics API cache -----------------------------------------------
  // The /v1/lyrics endpoint is rate-limited. Entries carry a 30-day `exp`
  // (SPICY_CACHE_TTL_MS in the page script — the ToS s7 ceiling; upstream's
  // 3-day window was dropped on purpose). This side only stores the object;
  // expiry is enforced by the page script, which sweeps on every read. Stored
  // as one object so
  // a single read/write covers the whole cache; entries carry their own
  // `exp` stamp and are dropped lazily on read.
  const SPICY_CACHE_KEY = "ytmod_spicy_lyrics_cache";
  // The cache is read at most once per page load, so a byte count here is cheap
  // — and it was the only way to tell a genuinely empty cache apart from one
  // that failed to load, which is what a "resolver ran but the API never fired"
  // report looks like from the page world.
  const getSpicyCache = async () => {
    const saved = await safeStorageGet(SPICY_CACHE_KEY, null);
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      console.debug(`[YTMod] Spicy cache loaded: ${Object.keys(saved).length} entries.`);
      return saved;
    }
    console.debug("[YTMod] Spicy cache empty or unreadable; starting fresh.");
    return {};
  };
  const setSpicyCache = (cache) => new Promise((res, rej) => {
    if (!cache || typeof cache !== "object" || Array.isArray(cache) || byteSize(cache) > CACHE_MAX_BYTES) {
      rej(new Error("Spicy cache payload rejected"));
      return;
    }
    const count = Object.keys(cache).length;
    chrome.storage.local.set({ [SPICY_CACHE_KEY]: cache }, () => {
      // A dropped entry here means the page world handed us an object it could
      // not serialise (a cycle, or a structured-clone-hostile value), which
      // silently costs a re-fetch on the next play. Reject so the page keeps
      // its dirty bit and can retry instead of assuming the write landed.
      if (chrome.runtime.lastError) {
        const message = chrome.runtime.lastError.message;
        console.warn(`[YTMod] Spicy cache write FAILED (${count} entries):`, message);
        rej(new Error(message));
        return;
      }
      console.debug(`[YTMod] Spicy cache stored: ${count} entries.`);
      res();
    });
  });
  const clearSpicyCache = () => new Promise((res) => {
    chrome.storage.local.remove(SPICY_CACHE_KEY, () => {
      if (chrome.runtime.lastError) {
        console.warn("[YTMod] Spicy cache clear failed:", chrome.runtime.lastError.message);
      } else {
        console.debug("[YTMod] Spicy cache cleared.");
      }
      res();
    });
  });
  // ---- Aurora Community TTML cache -----------------------------------------
  // Kept separate from the Spicy cache: community rows are keyed by YouTube
  // video id and must not be swept by the Spicy cache version. The page script
  // owns the 30-day expiry; this side only stores the object.
  const COMMUNITY_CACHE_KEY = "ytmod_aurora_community_cache";
  const getCommunityCache = async () => {
    const saved = await safeStorageGet(COMMUNITY_CACHE_KEY, null);
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  };
  const setCommunityCache = (cache) => new Promise((res, rej) => {
    if (!cache || typeof cache !== "object" || Array.isArray(cache) || byteSize(cache) > CACHE_MAX_BYTES) {
      rej(new Error("Aurora Community cache payload rejected"));
      return;
    }
    chrome.storage.local.set({ [COMMUNITY_CACHE_KEY]: cache }, () => {
      if (chrome.runtime.lastError) {
        const message = chrome.runtime.lastError.message;
        console.warn("[YTMod] Aurora Community cache write failed:", message);
        rej(new Error(message));
        return;
      }
      res();
    });
  });
  // ---- Unison TTML/LRC cache -----------------------------------------------
  // Unison is community-fed and can return either TTML or LRC. Keep its cache
  // separate for the same reason as the other stores: a cache-version bump for
  // one provider must not invalidate another provider's rows. The page script
  // owns TTLs and pruning; this side only persists the object.
  const UNISON_CACHE_KEY = "ytmod_unison_lyrics_cache";
  const getUnisonCache = async () => {
    const saved = await safeStorageGet(UNISON_CACHE_KEY, null);
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  };
  const setUnisonCache = (cache) => new Promise((res, rej) => {
    if (!cache || typeof cache !== "object" || Array.isArray(cache) || byteSize(cache) > CACHE_MAX_BYTES) {
      rej(new Error("Unison cache payload rejected"));
      return;
    }
    chrome.storage.local.set({ [UNISON_CACHE_KEY]: cache }, () => {
      if (chrome.runtime.lastError) {
        const message = chrome.runtime.lastError.message;
        console.warn("[YTMod] Unison cache write failed:", message);
        rej(new Error(message));
        return;
      }
      res();
    });
  });
  const LRCLIB_ORIGIN = "https://lrclib.net";
  const LRCLIB_PATHS = new Set(["/api/get", "/api/search"]);
  const LRCLIB_CLIENT = (() => {
    try {
      const version = chrome.runtime.getManifest().version;
      return version ? `Aurora Lyrics v${version}` : "Aurora Lyrics";
    } catch (_) {
      return "Aurora Lyrics";
    }
  })();
  const UNISON_ORIGIN = "https://unison.boidu.dev";
  const UNISON_PATHS = new Set(["/lyrics"]);
  const fetchLRCLIB = async (rawUrl) => {
    const url = new URL(String(rawUrl || ""));
    if (url.origin !== LRCLIB_ORIGIN || !LRCLIB_PATHS.has(url.pathname)) {
      throw new Error("Unsupported LRCLIB endpoint.");
    }
    const response = await fetch(url.href, {
      headers: { Accept: "application/json", "X-User-Agent": LRCLIB_CLIENT },
      credentials: "omit",
    });
    return {
      ok: response.ok,
      status: response.status,
      data: response.ok ? await response.json() : null,
    };
  };
  const fetchUnison = async (rawUrl) => {
    const url = new URL(String(rawUrl || ""));
    if (url.origin !== UNISON_ORIGIN || !UNISON_PATHS.has(url.pathname)) {
      throw new Error("Unsupported Unison endpoint.");
    }
    const response = await fetch(url.href, {
      headers: { Accept: "application/json" },
      credentials: "omit",
    });
    return {
      ok: response.ok,
      status: response.status,
      data: response.ok ? await response.json() : null,
    };
  };
  /* ---- toast notifications (install / enable / disable) ---- */
  let toastBox;
  function toast(msg) {
    if (!toastBox) {
      toastBox = h("div", { id: "ym-toasts" });
      document.body.appendChild(toastBox);
    }
    const t = h("div", { class: "ym-toast", text: msg });
    toastBox.appendChild(t);
    requestAnimationFrame(() => t.classList.add("show"));
    setTimeout(() => {
      t.classList.remove("show");
      setTimeout(() => t.remove(), 320);
    }, 2600);
  }

  // Inject CSS via a <style> element (Trusted-Types safe: textContent, not innerHTML).
  function injectCSS(css) {
    const s = document.createElement("style");
    // Marked so the YouTube page's type scaler never rewrites our own sheets
    // (see ytSheetIsOurs). Theme CSS carries no type today, but a future one
    // could, and silently resizing the panel from YTM's rules is not a trade
    // anyone asked for.
    s.setAttribute("data-ym-owned", "1");
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
    return s;
  }

  // The catalogue is shared with the toolbar popup; it must be loaded first
  // (see manifest.json and src/popup/popup.html).
  if (!window.AURORA_ADDONS) {
    throw new Error("addons-catalog.js must load before content.js");
  }
  const {
    APPLE_THEME_ID,
    APPLE_THEME_NAME,
    AVAILABLE,
    defaultEnabledFor = (ext) => !ext || ext.defaultEnabled !== false,
  } = window.AURORA_ADDONS;
  const findAvail = (id) => AVAILABLE.find((a) => a.id === id);

  /* ---- applied-style cache (for disable/uninstall) ----
     An extension may ship CSS (injected via injectCSS) and/or JS (a page-world
     script loaded from jsUrl / inline js, so it can use window.YTMod). Both are
     tracked separately and torn down on disable. */
  const applied = {};
  // A theme ships as a FILE (cssUrl) rather than an inline string: a theme is
  // something you write and keep editing, and inlining it here would mean
  // rebuilding the content script for every colour change.
  //
  // It is FETCHED and injected as a <style>, not <link>ed. A <link> to a
  // chrome-extension:// URL is a cross-origin stylesheet request made by the
  // page, and when that is refused the failure is silent: the element sits in
  // the DOM, the file is served, and not one rule applies (the
  // link was present and correct while #player-bar-background kept its 0px
  // border). Fetching from the content script's own origin and writing the text
  // into a <style> is the same path the base stylesheet already takes, and it is
  // the one that demonstrably applies.
  function injectCSSFile(id, url) {
    if (!isBundledAsset(url)) {
      console.warn("[YTMod] refused a theme stylesheet outside the extension:", url);
      return null;
    }
    const style = document.createElement("style");
    style.dataset.ymExt = id;
    (document.head || document.documentElement).appendChild(style);
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.text();
      })
      .then((css) => {
        style.textContent = css;
        console.debug("[YTMod] theme stylesheet applied:", id, css.length + " chars");
      })
      .catch((err) => console.warn("[YTMod] theme stylesheet failed to load:", url, err));
    return style;
  }
  /* Only ONE CSS theme may be live at a time: two stylesheets fighting over the
     same player chrome is not a look, it is a bug. Enabling a theme switches off
     any other enabled theme, and the REGISTRY is written before anything is
     applied — otherwise the boot loop would re-apply both after a reload. */
  async function makeThemeExclusive(id) {
    const ext = findAvail(id);
    if (!ext || !ext.cssUrl) return;
    const reg = await getReg();
    let changed = false;
    for (const otherId of Object.keys(reg)) {
      if (otherId === id) continue;
      const other = findAvail(otherId);
      if (!other || !other.cssUrl || !reg[otherId].enabled) continue;
      reg[otherId].enabled = false;
      applyExtension(otherId, false);
      changed = true;
    }
    if (changed) await setReg(reg);
  }
  /* Theme options are CSS classes on <html>, one per toggle setting:
     ym-theme-<key>. Every rule in a theme stylesheet is gated on one, so a part
     that is switched off costs no rules and no repaint, and a second theme could
     ship its own options without touching this code. */
  const THEME_CLASS_PREFIX = "ym-theme-";
  function applyThemeOptions(ext, values) {
    if (!ext || !ext.cssUrl) return;
    const root = document.documentElement;
    for (const setting of ext.settings || []) {
      if (setting.type !== "toggle" || !setting.key) continue;
      root.classList.toggle(THEME_CLASS_PREFIX + setting.key, !!(values && values[setting.key]));
    }
  }
  function clearThemeOptions() {
    const root = document.documentElement;
    for (const name of Array.from(root.classList)) {
      if (name.indexOf(THEME_CLASS_PREFIX) === 0) root.classList.remove(name);
    }
  }
  /* ---- add-on asset trust boundary ------------------------------------------
     window.YTMod is page-world, so ANY script already running on
     music.youtube.com can register an add-on. Without this check that turns a
     single page-world foothold into persistent remote code: install() records
     the id in chrome.storage, so the <script src> below would be re-created on
     every future page load. Only files this extension ships may load, so a
     registration cannot point at a URL the page world controls. */
  function isBundledAsset(value) {
    if (typeof value !== "string" || !value) return false;
    try {
      const base = chrome.runtime.getURL("");
      return new URL(value, base).href.startsWith(base);
    } catch (_) {
      return false;
    }
  }
  function isTrustedAddonManifest(ext) {
    if (!ext || typeof ext !== "object") return false;
    if (ext.jsUrl != null && !isBundledAsset(ext.jsUrl)) return false;
    if (ext.cssUrl != null && !isBundledAsset(ext.cssUrl)) return false;
    if (ext.js != null && typeof ext.js !== "string") return false;
    if (ext.css != null && typeof ext.css !== "string") return false;
    return true;
  }
  function loadExtensionJS(ext) {
    const s = document.createElement("script");
    if (ext.jsUrl) {
      if (!isBundledAsset(ext.jsUrl)) {
        console.warn("[YTMod] refused an add-on script outside the extension:", ext.jsUrl);
        return null;
      }
      s.src = ext.jsUrl;
    }
    else if (ext.js) s.textContent = ext.js;
    else return null;
    s.className = "ym-ext-script";
    s.dataset.ymExt = ext.id;
    // The page-world bundle cannot call chrome.runtime.getManifest(). Stamp the
    // version where it can read it (document.currentScript.dataset).
    try {
      if (chrome.runtime && typeof chrome.runtime.getManifest === "function") {
        s.dataset.ymVersion = chrome.runtime.getManifest().version;
      }
    } catch (_) {}
    (document.head || document.documentElement).appendChild(s);
    return s;
  }
  function applyExtension(id, on) {
    const ext = findAvail(id);
    if (!ext) return;
    if (on) {
      if (ext.css && !applied[id + "_css"]) applied[id + "_css"] = injectCSS(ext.css);
      if (ext.cssUrl && !applied[id + "_css"]) applied[id + "_css"] = injectCSSFile(id, ext.cssUrl);
      if (ext.cssUrl) getExtensionSettings(ext).then((values) => applyThemeOptions(ext, values));
      if ((ext.jsUrl || ext.js) && !applied[id + "_js"]) {
        applied[id + "_js"] = loadExtensionJS(ext);
        window.postMessage({ type: "ytmod-ext", id, action: "enable" }, "*");
      }
    } else {
      if (ext.cssUrl) clearThemeOptions();
      if (applied[id + "_css"]) { try { applied[id + "_css"].remove(); } catch (e) {} delete applied[id + "_css"]; }
      // Post even if this content-script lifecycle did not create the node: an
      // old page-world instance can survive a reload and still owns its listener.
      if (ext.jsUrl || ext.js) {
        window.postMessage({ type: "ytmod-ext", id, action: "disable" }, "*");
      }
      if (applied[id + "_js"]) {
        const node = applied[id + "_js"];
        delete applied[id + "_js"];
        setTimeout(() => { try { node.remove(); } catch (e) {} }, 60);
      }
    }
  }              // bumped on open; guards stale close/Send callbacks
  const REPORT_DISCORD_URL = "https://discord.gg/wsZxTSnaMa";

  /* ===== custom background storage =====================
     A user-uploaded backdrop can be many megabytes, so it lives in IndexedDB —
     localStorage has a ~5MB cap and syncs badly (rule 7 in DEVELOPERS/IDEAS).
     One store, keyed by add-on id. Only the BLOB is stored; the settings row
     keeps a boolean so the extension knows one exists. */
  const BG_DB_NAME = "aurora-bg";
  const BG_DB_STORE = "images";
  const BG_MAX_EDGE = 2560;
  let bgDbPromise = null;

  function bgDb() {
    if (bgDbPromise) return bgDbPromise;
    bgDbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(BG_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(BG_DB_STORE)) db.createObjectStore(BG_DB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (_) { resolve(null); }
    });
    return bgDbPromise;
  }

  async function bgStore(mode, fn) {
    const db = await bgDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(BG_DB_STORE, mode);
        const store = tx.objectStore(BG_DB_STORE);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }

  const bgPut = (key, record) => bgStore("readwrite", (st) => st.put(record, key));
  const bgDel = (key) => bgStore("readwrite", (st) => st.delete(key));

  // Downscale on import so a 40MP photo does not cost 200MB of VRAM. Anything
  // already small enough is stored untouched (no needless re-encode).
  async function bgPrepare(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const scale = Math.min(1, BG_MAX_EDGE / Math.max(w, h));
      if (scale >= 1 && file.size <= 8 * 1024 * 1024) return { blob: file, w, h };
      const cw = Math.max(1, Math.round(w * scale));
      const ch = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      canvas.getContext("2d").drawImage(img, 0, 0, cw, ch);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      return { blob: blob || file, w: cw, h: ch };
    } catch (_) {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function install(id) {
    const ext = findAvail(id);
    if (!ext || ext.comingSoon) return;
    if (!isTrustedAddonManifest(ext)) {
      console.warn("[YTMod] refused to install an add-on with non-bundled assets:", id);
      return;
    }
    // Defense in depth: the rail, the detail button and the page-world API all
    // arrive here, and Low mode must refuse all three.
    if (lowModeBlocks(id)) { toast(lowModeNotice(id)); return; }
    const reg = await getReg();
    const enabled = defaultEnabledFor(ext);
    reg[id] = { enabled, version: ext.version || "?", installedAt: Date.now() };
    await setReg(reg);
    if (enabled) {
      await makeThemeExclusive(id);
      applyExtension(id, true);
    } else {
      // Clear any script still attached from a previous installation.
      applyExtension(id, false);
    }
    toast((ext.name || id) + (enabled ? " installed" : " installed (off)"));

    console.debug("[YTMod] installed extension:", id, enabled ? "enabled" : "off");
  }

  async function setEnabled(id, on) {
    const reg = await getReg();
    if (!reg[id]) return;
    reg[id].enabled = on;
    await setReg(reg);
    if (on) await makeThemeExclusive(id);
    applyExtension(id, on);
    const e = findAvail(id);
    toast((e ? e.name : id) + (on ? " enabled" : " disabled"));
    console.debug("[YTMod] extension", id, on ? "enabled" : "disabled");
  }

  /* ---- "restart required" notice ---------------------------------------
     Uninstalling sends the add-on a teardown message, but a page-world script
     cannot reliably undo everything it attached: observers, timers, injected
     <style> nodes and patched prototypes all survive their own teardown. A page
     reload is the only honest reset, so we ASK for one instead of claiming the
     removal is complete and leaving the user with half-removed code. */
  let restartScrim = null;
  let restartTextEl = null;

  function hideRestartRequired() {
    if (restartScrim) restartScrim.classList.add("hidden");
  }

  function showRestartRequired(name) {
    if (!restartScrim) {
      restartScrim = h("div", { class: "ym-restart-scrim hidden" });
      const card = h("div", {
        class: "ym-restart-card",
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": "ym-restart-title",
      });
      card.appendChild(h("div", { class: "ym-restart-badge", "aria-hidden": "true", text: "\u27f3" }));
      card.appendChild(h("h2", { class: "ym-restart-title", id: "ym-restart-title", text: "Restart YouTube Music" }));
      restartTextEl = h("p", { class: "ym-restart-text" });
      card.appendChild(restartTextEl);
      card.appendChild(h("p", {
        class: "ym-restart-note",
        text: "Everything else you have installed keeps working \u2014 only a reload clears the leftover code.",
      }));
      const actions = h("div", { class: "ym-restart-actions" });
      const later = h("button", { class: "ym-restart-later", type: "button", text: "Later" });
      const now = h("button", { class: "ym-restart-now", type: "button", text: "Restart now" });
      later.addEventListener("click", hideRestartRequired);
      now.addEventListener("click", () => {
        try { location.reload(); } catch (e) {}
      });
      actions.append(later, now);
      card.appendChild(actions);
      restartScrim.appendChild(card);
      // Click-outside and Escape both mean "Later" — never trap the user.
      restartScrim.addEventListener("click", (ev) => {
        if (ev.target === restartScrim) hideRestartRequired();
      });
      document.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape" && restartScrim && !restartScrim.classList.contains("hidden")) {
          hideRestartRequired();
        }
      });
      document.body.appendChild(restartScrim);
    }
    restartTextEl.textContent = (name || "The add-on") +
      " was removed. Some of its code can stay loaded until the page reloads, so restart YouTube Music to finish removing it.";
    restartScrim.classList.remove("hidden");
    const nowBtn = restartScrim.querySelector(".ym-restart-now");
    if (nowBtn && typeof nowBtn.focus === "function") nowBtn.focus();
  }

  async function uninstall(id) {
    const reg = await getReg();
    if (!reg[id]) return;
    const ext = findAvail(id);
    applyExtension(id, false);
    delete reg[id];
    await setReg(reg);
    await removeExtensionSettings(id);
    // Drop any uploaded background too, or the blob outlives the add-on.
    await bgDel(id);

    showRestartRequired(ext ? ext.name : id);
    console.debug("[YTMod] uninstalled extension:", id);
  }

  // Promote registerExtension to a top-level function so the page-world bridge
  // (which performs the real chrome.storage work) can call it.
  async function registerExtension(manifest) {
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
      throw new Error("registerExtension needs a manifest object");
    }
    const id = typeof manifest.id === "string" ? manifest.id.trim() : "";
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(id)) {
      throw new Error("registerExtension: invalid add-on id");
    }
    // Inline code cannot be checked against anything, so it is refused here: only
    // the bundled catalog may supply it, and nothing in it does. Remote URLs are
    // refused too, which is the whole point of the trust boundary above.
    if (manifest.js != null || manifest.css != null) {
      throw new Error("registerExtension: inline code is not allowed");
    }
    if (manifest.jsUrl != null && !isBundledAsset(manifest.jsUrl)) {
      throw new Error("registerExtension: jsUrl must be a chrome-extension:// asset");
    }
    if (manifest.cssUrl != null && !isBundledAsset(manifest.cssUrl)) {
      throw new Error("registerExtension: cssUrl must be a chrome-extension:// asset");
    }
    if (!findAvail(id)) AVAILABLE.push(Object.assign({}, manifest, { id }));
    return install(id);
  }

  // Bridge from the page-world public API (src/content/public-api.js). It posts
  // {type:"ytmod-cmd"} messages; we perform the isolated-world work (chrome.storage,
  // registry) and post {type:"ytmod-resp"} back.
  window.addEventListener("message", (e) => {
    // Only the page-world API (public-api.js) is allowed to drive this bridge.
    // Without the source/origin check a cross-origin iframe could post the same
    // ytmod-cmd messages and write settings or permanent lyrics.
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d) return;
    if (d.type === "ytmod-settings-request" && typeof d.id === "string") {
      const ext = findAvail(d.id);
      if (ext && ext.settings) {
        // The mode must be known BEFORE the first envelope goes out, or an add-on
        // that mounts early would start in Ultra and never be corrected.
        loadPerformanceMode()
          .then(() => getExtensionSettings(ext))
          .then(async (settings) => {
            if (d.id === "ytmod-spicy-lyrics") {
              const ms = await safeStorageGet(GLOBAL_TIMING_KEY, null);
              const legacy = (await getExtensionSettingsStore())[d.id]?.globalOffsetMs;
              settings.globalOffsetMs = ms ?? legacy ?? 0;
              if (ms == null && legacy != null && !storageReadFailed) {
                await chrome.storage.local.set({ [GLOBAL_TIMING_KEY]: legacy });
              }
            }
            postExtensionSettings(d.id, settings);
          });
      }
      return;
    }
    if (d.type !== "ytmod-cmd") return;
    const { id, method, args } = d;
    const respond = (ok, result) => { if (id) window.postMessage({ type: "ytmod-resp", id, ok, result }, "*"); };
    (async () => {
      try {
        let r;
        switch (method) {

          case "install": await install(args[0]); r = true; break;
          case "setExtensionEnabled": await setEnabled(args[0], args[1]); r = true; break;
          case "saveExtensionSettings": await saveExtensionSettings(args[0], args[1]); r = true; break;
          case "getRegistry": r = await getReg(); break;
          case "getAvailable": r = AVAILABLE.slice(); break;
          case "registerExtension": r = await registerExtension(args[0]); break;
          case "getPermanentLyrics": r = await getPermanentLyrics(args[0]); break;
          case "setPermanentLyrics": await writePermanentLyrics(args[0], args[1]); r = true; break;
          case "removePermanentLyrics": await writePermanentLyrics(args[0], null); r = true; break;
          case "getSpicyCache": r = await getSpicyCache(); break;
          case "setSpicyCache": await setSpicyCache(args[0]); r = true; break;
          case "clearSpicyCache": await clearSpicyCache(); r = true; break;
          case "getCommunityCache": r = await getCommunityCache(); break;
          case "setCommunityCache": await setCommunityCache(args[0]); r = true; break;
          case "getUnisonCache": r = await getUnisonCache(); break;
          case "setUnisonCache": await setUnisonCache(args[0]); r = true; break;
          case "fetchLRCLIB": r = await fetchLRCLIB(args[0]); break;
          case "fetchUnison": r = await fetchUnison(args[0]); break;
          default: throw new Error("unknown method " + method);
        }
        respond(true, r);
      } catch (err) {
        respond(false, String(err && err.message ? err.message : err));
      }
    })();
  });

  // Inject the page-world public API so `window.YTMod` is reachable from the DevTools
  // console (and other page-world scripts). Must run after the bridge listener above
  // is registered.
  function injectPublicAPI() {
    const s = document.createElement("script");
    s.src = chrome.runtime.getURL("src/content/public-api.js");
    s.onload = () => s.remove();
    (document.head || document.documentElement).appendChild(s);
  }

  // Discord invite, rendered as a RAIL card above Home — the
  // same styling as the add-on rows, so it reads as part of the rail rather than
  // as a banner inside the home content. Reuses REPORT_DISCORD_URL so the invite
  // lives in exactly one place.
  const MK_DISCORD_PATH = "M20.317 4.369a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.249a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.036A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.099.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.331c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";

  /* ===== player bar icons =================================
     YouTube Music draws its player bar from Material glyphs. These are ours, in
     the same thick rounded language as the fullscreen transport: solid heads and
     triangles where Apple Music uses them, a 2.4 round-capped stroke for the
     line work (2.6 for the shuffle/repeat pair), all on the 24x24 grid YTM's own
     <svg> already uses. Only the
     svg's CHILDREN are replaced, so the button, its size, its colour, its
     hover/press states and its aria-label stay exactly YTM's — the icon is the
     only thing that changes.

     YTM re-renders an icon whenever its state changes (play <-> pause, repeat
     off/all/one, a pressed thumb), which drops our parts. One MutationObserver
     on the bar repaints whatever fell back, and the state key stored on the svg
     makes a settled pass free: a matching key with our parts still in place
     writes nothing, so the observer cannot loop.

     State is read from the DOM YTM already owns — aria-pressed on the thumbs,
     the volume slider's aria-valuenow, the media element's paused flag. The one
     exception is repeat-one, which YTM publishes only in the button's localized
     title; in a non-English UI the numeral falls back to the plain loop. */
  const YT_ICON_STROKE = 2.4;
  // 2.6 is the fullscreen transport's stroke. Only the shuffle / repeat toggle
  // pair uses it in the bar; the solid transport glyphs keep their own weight.
  const YT_ICON_THICK_STROKE = 2.6;
  function ytIconStroke(d, extra) {
    return {
      tag: "path",
      attrs: Object.assign({
        d,
        fill: "none",
        stroke: "currentColor",
        "stroke-width": String(YT_ICON_STROKE),
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }, extra || {}),
    };
  }
  function ytIconThick(parts) {
    return parts.map((part) => ({
      tag: part.tag,
      attrs: Object.assign({
        fill: "none",
        stroke: "currentColor",
        "stroke-width": String(YT_ICON_THICK_STROKE),
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }, part.attrs),
      children: part.children,
    }));
  }
  // Skip / play / pause now use the fullscreen transport's geometry verbatim.
  // The fullscreen icons live on a 35x20 (skip) or 18x20 (play) grid, so the
  // painter wraps them in a transform that fits that grid into YTM's 24x24 svg.
  // Keeping the wrapper separate means turning the switch off can restore the
  // stock viewBox and paths without any rounding drift.
  const YT_NEXT_PATH = "M 19.467 19.905 C 20.008 19.905 20.463 19.746 21.005 19.426 L 33.61 12.023 C 34.533 11.482 35 10.817 35 9.993 C 35 9.158 34.545 8.53 33.61 7.977 L 21.005 0.574 C 20.463 0.254 19.998 0.094 19.456 0.094 C 18.374 0.094 17.475 0.917 17.475 2.418 L 17.475 9.49 C 17.315 8.898 16.873 8.408 16.135 7.977 L 3.529 0.574 C 3 0.254 2.533 0.094 1.993 0.094 C 0.911 0.094 0 0.917 0 2.418 L 0 17.582 C 0 19.083 0.91 19.906 1.993 19.906 C 2.533 19.906 3 19.746 3.529 19.426 L 16.135 12.023 C 16.861 11.593 17.315 11.088 17.475 10.485 L 17.475 17.582 C 17.475 19.083 18.386 19.906 19.467 19.906 L 19.467 19.905 Z";
  const YT_ICON_PREV = [
    { tag: "path", attrs: { d: YT_NEXT_PATH, fill: "currentColor", "fill-rule": "nonzero", transform: "rotate(180 17.5 10)" } },
  ];
  const YT_ICON_NEXT = [
    { tag: "path", attrs: { d: YT_NEXT_PATH, fill: "currentColor", "fill-rule": "nonzero" } },
  ];
  // The fullscreen play/pause morph's two endpoints. At rest the player bar
  // shows the same rounded triangle / rounded pause bars, not a second icon set.
  const YT_PLAY_PAUSE_SHAPES = [
    { p: [2, 0, 8, 0, 8, 20, 2, 20], r: [2, 2, 2, 2] },
    { p: [10, 0, 16, 0, 16, 20, 10, 20], r: [2, 2, 2, 2] },
  ];
  const YT_PLAY_TRIANGLE_SHAPES = [
    { p: [2, 0, 9.5, 5, 9.5, 15, 2, 20], r: [2.2, 0, 0, 2.2] },
    { p: [6, 2.67, 17, 10, 6, 17.33, 6, 10], r: [0, 3.2, 0, 0] },
  ];
  function ytRoundedQuadPath(points, radii) {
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
  const YT_PLAY_MORPH_MS = 260;
  function ytPlayMorphEase(t) {
    return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  // Both endpoints are always in the SVG. The state moves their points, so
  // play/pause is one shape changing rather than two glyphs swapping.
  const YT_ICON_PLAY_PAUSE = YT_PLAY_TRIANGLE_SHAPES.map((shape) => ({
    tag: "path",
    attrs: {
      class: "ym-pb-play-morph",
      d: ytRoundedQuadPath(shape.p, shape.r),
      fill: "currentColor",
      "fill-rule": "nonzero",
    },
  }));
  function ytDrawPlayMorph(svg, t) {
    const paths = svg.querySelectorAll(".ym-pb-play-morph");
    if (paths.length < 2) return;
    for (let i = 0; i < 2; i++) {
      const from = YT_PLAY_PAUSE_SHAPES[i];
      const to = YT_PLAY_TRIANGLE_SHAPES[i];
      const points = [];
      const radii = [];
      for (let j = 0; j < 8; j++) {
        points.push(from.p[j] + (to.p[j] - from.p[j]) * t);
      }
      for (let j = 0; j < 4; j++) {
        radii.push(from.r[j] + (to.r[j] - from.r[j]) * t);
      }
      paths[i].setAttribute("d", ytRoundedQuadPath(points, radii));
    }
  }
  // The allocation-free state lives on the host/button, not the SVG: YTM can
  // replace the whole svg when playback starts, and the next one has to pick up
  // the morph where the old one left off.
  function ytSetPlayMorph(svg, action, immediate) {
    if (!svg) return;
    const paths = svg.querySelectorAll(".ym-pb-play-morph");
    if (paths.length < 2) return;
    const layer = svg.closest("yt-icon-button") || svg.closest("button") || svg;
    const target = action === "play" ? 1 : 0;
    if (layer.__ymPlayMorphRaf) {
      cancelAnimationFrame(layer.__ymPlayMorphRaf);
      layer.__ymPlayMorphRaf = 0;
    }
    const from = typeof layer.__ymPlayMorphT === "number" ? layer.__ymPlayMorphT : target;
    if (immediate === true || !ytMotionOK() || Math.abs(target - from) < .001) {
      layer.__ymPlayMorphT = target;
      ytDrawPlayMorph(svg, target);
      return;
    }
    const start = performance.now();
    const step = (now) => {
      if (!svg.isConnected) {
        layer.__ymPlayMorphRaf = 0;
        return;
      }
      const progress = Math.min(1, (now - start) / YT_PLAY_MORPH_MS);
      const t = from + (target - from) * ytPlayMorphEase(progress);
      layer.__ymPlayMorphT = t;
      ytDrawPlayMorph(svg, t);
      if (progress < 1) {
        layer.__ymPlayMorphRaf = requestAnimationFrame(step);
      } else {
        layer.__ymPlayMorphT = target;
        layer.__ymPlayMorphRaf = 0;
      }
    };
    layer.__ymPlayMorphRaf = requestAnimationFrame(step);
  }
  function ytInitPlayMorph(svg, action, host, control) {
    const layer = host || control || svg;
    if (layer.__ymPlayMorphRaf) {
      cancelAnimationFrame(layer.__ymPlayMorphRaf);
      layer.__ymPlayMorphRaf = 0;
    }
    const target = action === "play" ? 1 : 0;
    const carry = typeof layer.__ymPlayMorphT === "number" ? layer.__ymPlayMorphT : target;
    ytDrawPlayMorph(svg, carry);
    if (Math.abs(carry - target) < .001) {
      layer.__ymPlayMorphT = target;
      return;
    }
    ytSetPlayMorph(svg, action, false);
  }
  function ytCancelPlayMorph(layer) {
    if (!layer) return;
    if (layer.__ymPlayMorphRaf) {
      cancelAnimationFrame(layer.__ymPlayMorphRaf);
      layer.__ymPlayMorphRaf = 0;
    }
    delete layer.__ymPlayMorphT;
    delete layer.__ymPlayIntent;
  }
  // Fit the fullscreen icon grids into YTM's 24-unit box without touching the
  // stock viewBox (which has to survive the custom-icon switch).
  const YT_ICON_TRANSFORM = {
    prev: "translate(0 5.142857) scale(0.685714)",
    next: "translate(0 5.142857) scale(0.685714)",
    // Keep the transport's geometry, but don't let it fill the bar's taller
    // 40px play button: 0.84 gives the icon a 28px height, just above the
    // 24px skips, instead of the old 40px slab.
    play: "translate(4.44 3.6) scale(0.84)",
    pause: "translate(4.44 3.6) scale(0.84)",
  };
  // The fullscreen transport's shuffle and repeat, byte-for-byte from
  // FS_ICON_SHUFFLE / FS_ICON_REPEAT in 08-fullscreen-controls.jsfrag. Keep the
  // two in sync: the bar and the fullscreen chip should read as one icon set.
  const YT_ICON_SHUFFLE = ytIconThick([
    { tag: "path", attrs: { d: "M3 17h2.4c2.1 0 3.4-1.2 4.6-3l3.1-4c1.2-1.8 2.5-3 4.6-3H20" } },
    { tag: "path", attrs: { d: "M3 7h2.4c2.1 0 3.4 1.2 4.6 3l3.1 4c1.2 1.8 2.6 3 4.6 3H20" } },
    { tag: "path", attrs: { d: "M17.2 4.3 20.2 7l-3 2.7" } },
    { tag: "path", attrs: { d: "M17.2 14.3 20.2 17l-3 2.7" } },
  ]);
  // The two rails are separate groups so the click can move each one around the
  // loop on its own. The numeral always exists and is crossfaded by the
  // data-ym-repeat-one flag, so repeat-one never swaps the glyph.
  const YT_REPEAT_ONE_PARTS = ytIconThick([
    { tag: "path", attrs: { d: "M11.1 10.4 12.8 9.2v5.9" } },
    { tag: "path", attrs: { d: "M10.9 15.1h3.8" } },
  ]);
  const YT_ICON_REPEAT = [
    {
      tag: "path",
      attrs: {
        class: "ym-pb-repeat-track",
        d: "M3 9.5V8.5A3.5 3.5 0 0 1 6.5 5H20.2A1.6 1.6 0 0 1 21.8 6.6V14.5H21V15.5A3.5 3.5 0 0 1 17.5 19H3.8A1.6 1.6 0 0 1 2.2 17.4V9.5H3Z",
        pathLength: "100",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "2.6",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      },
    },
    {
      tag: "g",
      attrs: { class: "ym-pb-repeat-rail ym-pb-repeat-rail-top" },
      children: ytIconThick([
        { tag: "path", attrs: { d: "M3 9.5V8.5A3.5 3.5 0 0 1 6.5 5H20" } },
        { tag: "path", attrs: { d: "M17.2 2.3 20.2 5l-3 2.7" } },
      ]),
    },
    {
      tag: "g",
      attrs: { class: "ym-pb-repeat-rail ym-pb-repeat-rail-bottom" },
      children: ytIconThick([
        { tag: "path", attrs: { d: "M21 14.5v1A3.5 3.5 0 0 1 17.5 19H4" } },
        { tag: "path", attrs: { d: "M6.8 16.3 3.8 19l3 2.7" } },
      ]),
    },
    {
      tag: "g",
      attrs: { class: "ym-pb-repeat-one" },
      children: YT_REPEAT_ONE_PARTS,
    },
    {
      tag: "g",
      attrs: { class: "ym-pb-repeat-head ym-pb-repeat-head-top" },
      children: ytIconThick([
        { tag: "path", attrs: { d: "M17.2 2.3 20.2 5l-3 2.7" } },
      ]),
    },
    {
      tag: "g",
      attrs: { class: "ym-pb-repeat-head ym-pb-repeat-head-bottom" },
      children: ytIconThick([
        { tag: "path", attrs: { d: "M6.8 16.3 3.8 19l3 2.7" } },
      ]),
    },
  ];
  // Speaker with the waves the volume level deserves. The body is solid, like
  // the system glyph; only the waves are strokes so they stay one weight.
  const YT_VOLUME_BODY = {
    tag: "path",
    attrs: {
      d: "M4 9.5h3.2L12 5.8v12.4l-4.8-3.7H4Z",
      fill: "currentColor",
      stroke: "currentColor",
      "stroke-width": "1.3",
      "stroke-linejoin": "round",
    },
  };
  const YT_ICON_VOLUME_HIGH = [
    YT_VOLUME_BODY,
    ytIconStroke("M15.2 9.4a4.4 4.4 0 0 1 0 5.2", { "stroke-width": "2" }),
    ytIconStroke("M18 6.6a8 8 0 0 1 0 10.8", { "stroke-width": "2" }),
  ];
  const YT_ICON_VOLUME_LOW = [
    YT_VOLUME_BODY,
    ytIconStroke("M15.4 9.3a4.6 4.6 0 0 1 0 5.4", { "stroke-width": "2" }),
  ];
  const YT_ICON_VOLUME_MUTE = [
    YT_VOLUME_BODY,
    ytIconStroke("M15.4 9.7l5 4.6", { "stroke-width": "2.1" }),
    ytIconStroke("M20.4 9.7l-5 4.6", { "stroke-width": "2.1" }),
  ];
  // One closed thumb: the cuff is part of the outline, so the pressed state can
  // simply fill the same path instead of needing a second shape. Dislike is the
  // same path turned over, which keeps the pair exactly symmetrical.
  const YT_LIKE_PATH = "M5.8 20A1.8 1.8 0 0 1 4 18.2v-5.4A1.8 1.8 0 0 1 5.8 11h2.9l2.8-4.7a1.95 1.95 0 0 1 3.6 1.2l-.55 3.7h4.1a2 2 0 0 1 1.97 2.4l-1.02 4.3A2.55 2.55 0 0 1 16.97 20H5.8Z";
  const YT_LIKE_FLIP = "translate(0 24) scale(1 -1)";
  function ytIconThumb(on, flip) {
    const attrs = {
      d: YT_LIKE_PATH,
      fill: on ? "currentColor" : "none",
      stroke: "currentColor",
      "stroke-width": on ? "1.2" : "2.1",
      "stroke-linejoin": "round",
    };
    if (flip) attrs.transform = YT_LIKE_FLIP;
    return { tag: "path", attrs };
  }
  const YT_ICON_MORE = [5, 12, 19].map((cx) => ({
    tag: "circle",
    attrs: { cx: String(cx), cy: "12", r: "1.7", fill: "currentColor" },
  }));
  const YT_ICON_PARTS = {
    prev: YT_ICON_PREV,
    next: YT_ICON_NEXT,
    play: YT_ICON_PLAY_PAUSE,
    pause: YT_ICON_PLAY_PAUSE,
    shuffle: YT_ICON_SHUFFLE,
    repeat: YT_ICON_REPEAT,
    "volume-high": YT_ICON_VOLUME_HIGH,
    "volume-low": YT_ICON_VOLUME_LOW,
    "volume-mute": YT_ICON_VOLUME_MUTE,
    like: [ytIconThumb(false, false)],
    likeOn: [ytIconThumb(true, false)],
    dislike: [ytIconThumb(false, true)],
    dislikeOn: [ytIconThumb(true, true)],
    more: YT_ICON_MORE,
  };

  function ytPlayerBar() {
    // 2026 rollout: the bar is now <ytmusic-miniplayer>, slotted into the app
    // layout where <ytmusic-player-bar> used to be. Both are supported; the
    // new host wins whenever it is mounted.
    return document.querySelector("ytmusic-miniplayer") ||
      document.querySelector("ytmusic-player-bar");
  }
  function ytIsMiniBar(bar) {
    return !!bar && bar.tagName.toLowerCase() === "ytmusic-miniplayer";
  }
  // Prefer the button's label: YTM flips it in the same click task, so the
  // microtask repaint sees the new state. The media element can still report the
  // old paused value for a frame, which used to leave the wrong icon until the
  // next track if the repaint happened before playback actually changed.
  function ytPlayerPaused() {
    const bar = ytPlayerBar();
    const btn = bar && (bar.querySelector("yt-icon-button.play-pause-button") ||
      bar.querySelector("button[aria-label='Pause'], button[aria-label='Play'], button[aria-label='pause'], button[aria-label='play']"));
    const inner = btn && btn.querySelector("button");
    const label = (btn && (btn.getAttribute("title") || btn.getAttribute("aria-label"))) ||
      (inner && inner.getAttribute("aria-label")) || "";
    if (/\bplay\b/i.test(label)) return true;
    if (/\bpause\b/i.test(label)) return false;
    const video = document.querySelector("ytmusic-player video, #movie_player video, video");
    if (video) return video.paused === true;
    return !/pause/i.test(label);
  }
  function ytRepeatLabel(btn) {
    if (!btn) return "";
    const inner = btn.querySelector("button");
    return btn.getAttribute("title") ||
      btn.getAttribute("aria-label") ||
      (inner && (inner.getAttribute("aria-label") || inner.getAttribute("title"))) || "";
  }
  function ytRepeatIsOne(btn) {
    return /\bone\b|\b1\b/i.test(ytRepeatLabel(btn));
  }
  function ytRepeatIsOn(btn) {
    const label = ytRepeatLabel(btn);
    return !!label && !/\boff\b/i.test(label);
  }
  function ytShuffleIsOn(btn) {
    if (!btn) return false;
    const inner = btn.matches("button") ? null : btn.querySelector("button");
    const controls = [btn, inner].filter(Boolean);
    for (const el of controls) {
      const pressed = el.getAttribute("aria-pressed");
      if (pressed === "true") return true;
      if (pressed === "false") return false;
    }
    const label = ytRepeatLabel(btn).toLowerCase();
    const suffix = label.replace(/^shuffle\b/, "").trim();
    if (suffix) return !/\boff\b/.test(suffix);
    // YTM leaves the shuffle label alone and signals the mode by brightening
    // the control from grey to white. Read the button's own colour, not the
    // SVG's (the custom glyph is force-white).
    for (const el of controls) {
      const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(getComputedStyle(el).color || "");
      if (m) return Number(m[1]) + Number(m[2]) + Number(m[3]) > 600;
    }
    return false;
  }
  function ytVolumeLevel() {
    // Muting does not always zero the slider: YTM remembers the volume it will
    // restore, so the media element is the authority on silence.
    const video = document.querySelector("ytmusic-player video, #movie_player video, video");
    if (video && video.muted === true) return "mute";
    const bar = ytPlayerBar();
    const slider = bar && (bar.querySelector("#volume-slider") ||
      bar.querySelector("input[aria-label='Volume']"));
    const raw = slider ? (slider.getAttribute("aria-valuenow") || slider.value) : 100;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return "mute";
    return value < 45 ? "low" : "high";
  }

  const YT_ICON_JOBS = [
    ["yt-icon-button.previous-button", () => "prev"],
    ["yt-icon-button.next-button", () => "next"],
    ["yt-icon-button.play-pause-button", () => (ytPlayerPaused() ? "play" : "pause")],
    ["yt-icon-button.shuffle", () => "shuffle"],
    ["yt-icon-button.expand-shuffle", () => "shuffle"],
    ["yt-icon-button.repeat", () => "repeat"],
    ["yt-icon-button.volume", () => "volume-" + ytVolumeLevel()],
    ["yt-icon-button.expand-volume", () => "volume-" + ytVolumeLevel()],
  ];

  function ytAppendIconPart(parent, part) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", part.tag);
    const attrs = part.attrs || {};
    for (const name in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, name)) el.setAttribute(name, attrs[name]);
    }
    el.setAttribute("data-ym-part", "1");
    parent.appendChild(el);
    for (const child of part.children || []) ytAppendIconPart(el, child);
  }

  // YTM replaces the repeat SVG when the mode changes, which would make an SVG
  // numeral pop in instead of crossfading. Keep the numeral on a small overlay
  // owned by the button/host; it survives those SVG swaps, so the same opacity
  // and scale transition as the fullscreen chip can run in place.
  function ytEnsureRepeatBadge(target) {
    let badge = null;
    for (const child of target.children) {
      if (child.classList && child.classList.contains("ym-pb-repeat-badge")) {
        badge = child;
        break;
      }
    }
    if (badge) return badge;
    badge = document.createElement("span");
    badge.className = "ym-pb-repeat-badge";
    badge.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("focusable", "false");
    for (const part of YT_REPEAT_ONE_PARTS) ytAppendIconPart(svg, part);
    badge.appendChild(svg);
    target.appendChild(badge);
    return badge;
  }

  function ytRemoveRepeatBadge(target) {
    if (!target) return;
    for (const child of Array.from(target.children)) {
      if (child.classList && child.classList.contains("ym-pb-repeat-badge")) {
        target.removeChild(child);
      }
    }
  }

  function ytPaintIcon(svg, key) {
    if (!svg) return;
    const control = svg.closest("button");
    const host = svg.closest("yt-icon-button");
    // A click starts the morph immediately, but YTM can take a few hundred ms
    // before it flips the label (and replaces the svg) while it starts the
    // stream. Keep painting the clicked target until that catches up, so an
    // unrelated repaint cannot snap the play triangle back mid-morph.
    if (key === "play" || key === "pause") {
      const layer = host || control;
      const intent = layer && layer.__ymPlayIntent;
      if (intent) {
        const actual = key;
        if (performance.now() - intent.at < 900) {
          if (intent.action === actual) {
            delete layer.__ymPlayIntent;
          } else {
            key = intent.action;
          }
        } else {
          delete layer.__ymPlayIntent;
        }
      }
    }
    const parts = YT_ICON_PARTS[key];
    if (!parts) return;
    // The wrapper is where YTM paints its circular hover fill and where the
    // Smooth Motion add-on applies its scale. Mark both layers so the custom
    // glyph can opt out of those surfaces without touching the stock set.
    if (host) host.classList.add("ym-pb-icon");
    if (control) control.classList.add("ym-pb-icon");
    // The repeat glyph always ships both rails and the numeral. The state rides
    // on the wrapper and button so the numeral overlay can crossfade in place
    // instead of the whole glyph being replaced when YTM fills repeat-one.
    const repeat = key === "repeat";
    const shuffle = key === "shuffle";
    const layers = [host, control].filter(Boolean);
    for (const layer of layers) {
      layer.classList.toggle("ym-pb-repeat", repeat);
      layer.classList.toggle("ym-pb-shuffle", shuffle);
      if (!repeat) {
        delete layer.dataset.ymRepeatOne;
        delete layer.dataset.ymRepeatOn;
        ytRemoveRepeatBadge(layer);
      }
    }
    if (repeat) {
      const source = host || control;
      const one = ytRepeatIsOne(source);
      const on = ytRepeatIsOn(source);
      for (const layer of layers) {
        layer.dataset.ymRepeatOne = String(one);
        layer.dataset.ymRepeatOn = String(on);
      }
      // The button is the stable layer here: YTM swaps the repeat SVG, but the
      // button itself survives the mode change, and it is always visible even
      // when the host uses a slotted custom-element template.
      const badgeTarget = control || host;
      if (badgeTarget) ytEnsureRepeatBadge(badgeTarget);
    }
    if (shuffle) {
      const on = ytShuffleIsOn(host || control);
      for (const layer of layers) layer.dataset.ymShuffleOn = String(on);
    } else {
      for (const layer of layers) delete layer.dataset.ymShuffleOn;
    }
    // Play/pause keeps its morph paths across state changes. Only the two
    // points move; replacing the glyph here would kill the transition.
    if ((key === "play" || key === "pause") &&
        svg.querySelectorAll(".ym-pb-play-morph").length === 2) {
      const current = svg.getAttribute("data-ym-icon");
      svg.setAttribute("data-ym-icon", key);
      if (current !== key) ytSetPlayMorph(svg, key, false);
      return;
    }
    // Ours, and the right state: nothing to do. This is what stops the
    // observer from repainting its own work on every pass.
    if (svg.getAttribute("data-ym-icon") === key && svg.querySelector("[data-ym-part]")) return;
    // YTM's own paths stay in the svg, hidden by CSS while we own it: they are
    // what the switch hands back, and hidden they still receive YouTube's
    // play/pause updates, so turning the custom set off shows the CURRENT
    // glyph rather than the one from page load.
    for (const node of Array.from(svg.children)) {
      if (node.getAttribute("data-ym-part")) svg.removeChild(node);
    }
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.setAttribute("data-ym-part", "1");
    const transform = YT_ICON_TRANSFORM[key];
    if (transform) group.setAttribute("transform", transform);
    svg.appendChild(group);
    for (const part of parts) ytAppendIconPart(group, part);
    svg.setAttribute("data-ym-icon", key);
    if (key === "play" || key === "pause") ytInitPlayMorph(svg, key, host, control);
  }

  // The mini-player bar has no `yt-icon-button` wrappers: each control is a Wiz
  // <button> whose only stable identity is its aria-label. Same glyph set, same
  // painter — only the lookup differs. Unmapped controls (Playback Speed,
  // Rewind 10, Fast forward 30) keep YouTube's own icons.
  const YT_MINI_ICON_JOBS = [
    [/^shuffle$/i, () => "shuffle"],
    [/^repeat/i, () => "repeat"],
    [/^(play|pause)$/i, () => (ytPlayerPaused() ? "play" : "pause")],
    [/^previous$/i, () => "prev"],
    [/^next$/i, () => "next"],
    [/^(mute|unmute)$/i, () => "volume-" + ytVolumeLevel()],
    [/^more$/i, () => "more"],
  ];

  function ytPaintMiniPlayerIcons(bar) {
    const buttons = bar.querySelectorAll("button[aria-label]");
    for (const button of buttons) {
      const label = (button.getAttribute("aria-label") || "").trim();
      const job = YT_MINI_ICON_JOBS.find(([re]) => re.test(label));
      if (job) {
        ytPaintIcon(button.querySelector("svg"), job[1](button));
        continue;
      }
      // Like/dislike stay YouTube's here. The new bar draws the like button with
      // an ANIMATED Lottie icon on a 48-unit viewBox, not the 24-unit svg every
      // other control uses — painting our glyph into it rendered half-size in
      // the corner and hid the animation. Unpaint anything a previous pass left
      // there so the stock icon comes back.
      if (button.hasAttribute("aria-pressed")) ytUnpaintIcon(button.querySelector("svg"));
    }
  }

  function ytUnpaintIcon(svg) {
    if (!svg) return;
    const control = svg.closest("button");
    const host = svg.closest("yt-icon-button");
    // Clean the markers even when YTM already stripped data-ym-icon. Otherwise
    // an unpainted mini-bar like/dislike button keeps .ym-pb-icon, and the rule
    // that hides stock paths paints an empty button on the next custom pass.
    if (host) {
      host.classList.remove("ym-pb-icon", "ym-pb-repeat", "ym-pb-shuffle");
      delete host.dataset.ymRepeatOne;
      delete host.dataset.ymRepeatOn;
      delete host.dataset.ymShuffleOn;
      ytRemoveRepeatBadge(host);
      ytCancelPlayMorph(host);
    }
    if (control) {
      control.classList.remove("ym-pb-icon", "ym-pb-repeat", "ym-pb-shuffle", "is-looping");
      delete control.dataset.ymRepeatOne;
      delete control.dataset.ymRepeatOn;
      delete control.dataset.ymShuffleOn;
      ytRemoveRepeatBadge(control);
      ytCancelPlayMorph(control);
      if (control.__ymIconTimer) {
        window.clearTimeout(control.__ymIconTimer);
        control.__ymIconTimer = 0;
      }
    }
    if (!svg.getAttribute("data-ym-icon")) return;
    for (const node of Array.from(svg.children)) {
      if (node.getAttribute("data-ym-part")) svg.removeChild(node);
    }
    svg.removeAttribute("data-ym-icon");
  }

  function ytMotionOK() {
    return !(window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  // One-shot click feedback: repeat walks its two rails around the loop. The
  // class is temporary; the resting state always stays the plain glyph.
  function ytAnimateBarToggle(button, cls) {
    if (!button || !ytMotionOK()) return;
    if (button.__ymIconTimer) {
      window.clearTimeout(button.__ymIconTimer);
      button.__ymIconTimer = 0;
    }
    button.classList.remove(cls);
    void button.offsetWidth;
    button.classList.add(cls);
    button.__ymIconTimer = window.setTimeout(() => {
      button.classList.remove(cls);
      button.__ymIconTimer = 0;
    }, 820);
  }

  // If YTM never actually starts (or the click lands while it is busy), the
  // optimistic morph has to return to the real state instead of staying on the
  // shape the user asked for.
  let ytPlayReconcileTimer = 0;
  function ytSchedulePlayReconcile() {
    if (ytPlayReconcileTimer) window.clearTimeout(ytPlayReconcileTimer);
    ytPlayReconcileTimer = window.setTimeout(() => {
      ytPlayReconcileTimer = 0;
      if (!ytIconObserver) return;
      const bar = ytPlayerBar();
      if (!bar) return;
      const button = bar.querySelector("yt-icon-button.play-pause-button button") ||
        bar.querySelector("button[aria-label='Play' i], button[aria-label='Pause' i]");
      if (!button) return;
      const svg = button.querySelector("svg[data-ym-icon='play'], svg[data-ym-icon='pause']");
      if (!svg) return;
      const layer = button.closest("yt-icon-button") || button;
      delete layer.__ymPlayIntent;
      const video = document.querySelector("ytmusic-player video, #movie_player video, video");
      const action = video ? (video.paused ? "play" : "pause") :
        (ytPlayerPaused() ? "play" : "pause");
      if (svg.getAttribute("data-ym-icon") === action) return;
      svg.setAttribute("data-ym-icon", action);
      ytSetPlayMorph(svg, action, false);
    }, 900);
  }

  // Delegated from the bar so YTM can replace the button/svg without us having
  // to reattach a listener inside the painter's hot path.
  function ytInstallIconInteractions(bar) {
    if (bar.__ymIconClick) return;
    const onClick = (event) => {
      const target = event.target;
      if (!target || !target.closest) return;
      const clicked = target.closest("button");
      if (clicked && bar.contains(clicked)) {
        const playSvg = clicked.querySelector("svg[data-ym-icon='play'], svg[data-ym-icon='pause']");
        if (playSvg) {
          const layer = clicked.closest("yt-icon-button") || clicked;
          const action = playSvg.getAttribute("data-ym-icon") === "pause" ? "play" : "pause";
          layer.__ymPlayIntent = { action: action, at: performance.now() };
          playSvg.setAttribute("data-ym-icon", action);
          ytSetPlayMorph(playSvg, action, false);
          ytSchedulePlayReconcile();
          return;
        }
      }
      const button = target.closest("button.ym-pb-repeat, button.ym-pb-shuffle");
      if (!button || !bar.contains(button)) return;
      if (button.classList.contains("ym-pb-repeat")) {
        ytAnimateBarToggle(button, "is-looping");
        return;
      }
      // Shuffle has no label state to observe; YTM only changes the control's
      // colour. Flip the local state for instant feedback, then re-read the real
      // colour once YTM has handled the click.
      button.dataset.ymShuffleOn = String(button.dataset.ymShuffleOn !== "true");
      const syncShuffle = () => { if (ytIconObserver) ytPaintPlayerIcons(); };
      window.setTimeout(syncShuffle, 0);
      window.setTimeout(syncShuffle, 120);
    };
    bar.addEventListener("click", onClick, true);
    bar.__ymIconClick = onClick;
  }

  function ytPaintPlayerIcons() {
    const bar = ytPlayerBar();
    if (!bar) return;
    if (ytIsMiniBar(bar)) {
      ytPaintMiniPlayerIcons(bar);
      return;
    }
    for (const job of YT_ICON_JOBS) {
      const buttons = bar.querySelectorAll(job[0]);
      for (const button of buttons) {
        ytPaintIcon(button.querySelector("svg"), job[1](button));
      }
    }
    const middle = bar.querySelector(".middle-controls-buttons");
    if (!middle) return;
    const thumbs = middle.querySelectorAll("ytmusic-like-button-renderer button[aria-pressed]");
    if (thumbs[0]) {
      ytPaintIcon(thumbs[0].querySelector("svg"),
        thumbs[0].getAttribute("aria-pressed") === "true" ? "likeOn" : "like");
    }
    if (thumbs[1]) {
      ytPaintIcon(thumbs[1].querySelector("svg"),
        thumbs[1].getAttribute("aria-pressed") === "true" ? "dislikeOn" : "dislike");
    }
    const menu = middle.querySelector("ytmusic-menu-renderer button");
    if (menu) ytPaintIcon(menu.querySelector("svg"), "more");
  }

  let ytIconObserver = null;
  let ytIconTimer = 0;
  let ytSpinnerObserver = null;
  let ytSpinnerTimer = 0;
  let ytSpinnerWasVisible = false;
  const YT_SPINNER_DELAY_MS = 2000;

  // YTM flashes its buffering spinner while the play command is still being
  // accepted, then swaps it for the pause icon. A short spin is not information;
  // keep the morph visible and only reveal the spinner if the wait is real.
  function ytSpinnerWanted(bar) {
    const container = bar && bar.querySelector(".spinner-container");
    if (!container) return false;
    const spinner = container.querySelector("#buffering-spinner");
    return container.hidden !== true && (!spinner || spinner.hidden !== true);
  }
  function ytClearSpinnerGrace(bar) {
    if (ytSpinnerTimer) {
      window.clearTimeout(ytSpinnerTimer);
      ytSpinnerTimer = 0;
    }
    if (bar) delete bar.dataset.ymSpinnerHold;
  }
  function ytSyncSpinnerGrace() {
    const bar = ytPlayerBar();
    if (!bar || !ytSpinnerObserver) return;
    const wanted = ytSpinnerWanted(bar);
    if (!wanted) {
      ytSpinnerWasVisible = false;
      ytClearSpinnerGrace(bar);
      return;
    }
    if (ytSpinnerWasVisible) return;
    ytSpinnerWasVisible = true;
    bar.dataset.ymSpinnerHold = "true";
    if (ytSpinnerTimer) window.clearTimeout(ytSpinnerTimer);
    ytSpinnerTimer = window.setTimeout(() => {
      ytSpinnerTimer = 0;
      const current = ytPlayerBar();
      if (!current || !ytSpinnerObserver) return;
      if (!ytSpinnerWanted(current)) {
        ytSpinnerWasVisible = false;
      }
      delete current.dataset.ymSpinnerHold;
    }, YT_SPINNER_DELAY_MS);
  }
  function ytAttachSpinnerGrace(bar) {
    if (ytSpinnerObserver || !bar) return;
    ytSpinnerWasVisible = ytSpinnerWanted(bar);
    ytSpinnerObserver = new MutationObserver(ytSyncSpinnerGrace);
    ytSpinnerObserver.observe(bar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "aria-hidden"],
    });
  }

  function ytSchedulePlayerIcons(records) {
    if (ytIconTimer) return;
    // Both play/pause morphs update their own SVG paths.
    if (records.every((record) => record.attributeName === "d" &&
      (record.target.parentElement?.classList.contains("ym-sl-phone-transport-icon") ||
       record.target.classList.contains("ym-pb-play-morph")))) return;
    // Repaint in the SAME microtask turn as YTM's DOM change. The old 60ms
    // timeout let YouTube's stock glyph paint for a few frames before ours
    // came back — the flash on play/pause and repeat. Microtasks run before
    // the next paint, so the stock icon never gets a frame to show.
    ytIconTimer = 1;
    queueMicrotask(() => {
      ytIconTimer = 0;
      if (!ytIconObserver) return;
      ytPaintPlayerIcons();
    });
  }

  function ytAttachIconObserver() {
    if (ytIconObserver) return true;
    const bar = ytPlayerBar();
    if (!bar) return false;
    ytInstallIconInteractions(bar);
    ytAttachSpinnerGrace(bar);
    ytIconTimer = 0;
    ytIconObserver = new MutationObserver(ytSchedulePlayerIcons);
    // Scoped to the bar, not <body>: the lyrics repaint every frame, and an
    // observer there would wake this module on every word.
    ytIconObserver.observe(bar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed", "aria-valuenow", "title", "aria-label", "d"],
    });
    ytPaintPlayerIcons();
    return true;
  }

  let ytIconPoll = 0;
  function ytStartPlayerIcons() {
    if (ytAttachIconObserver()) return;
    // A cold load builds the bar after the content script runs. Poll until it
    // lands, then stop: the bar itself lives for the whole session. One poller
    // only — applyYtPrefs() calls this on every settings change.
    if (ytIconPoll) return;
    let tries = 0;
    ytIconPoll = window.setInterval(() => {
      if (ytAttachIconObserver() || ++tries > 40) {
        window.clearInterval(ytIconPoll);
        ytIconPoll = 0;
      }
    }, 250);
  }

  // The switch's off path. Our parts out and the key cleared, the stock paths
  // the painter left in place paint again — and the observer goes with them, so
  // nothing repaints the set back on.
  function ytStopPlayerIcons() {
    if (ytIconObserver) ytIconObserver.disconnect();
    ytIconObserver = null;
    // The repaint flag is a queued microtask guard, not a timeout id. The
    // queued callback checks ytIconObserver and bails once the switch is off.
    ytIconTimer = 0;
    if (ytIconPoll) {
      window.clearInterval(ytIconPoll);
      ytIconPoll = 0;
    }
    if (ytSpinnerObserver) ytSpinnerObserver.disconnect();
    ytSpinnerObserver = null;
    if (ytSpinnerTimer) {
      window.clearTimeout(ytSpinnerTimer);
      ytSpinnerTimer = 0;
    }
    if (ytPlayReconcileTimer) {
      window.clearTimeout(ytPlayReconcileTimer);
      ytPlayReconcileTimer = 0;
    }
    ytSpinnerWasVisible = false;
    const bar = ytPlayerBar();
    if (bar) delete bar.dataset.ymSpinnerHold;
    if (!bar) return;
    for (const svg of bar.querySelectorAll("svg[data-ym-icon]")) ytUnpaintIcon(svg);
    // YTM can rebuild an SVG between our marker and the switch. Sweep the
    // overlay and wrapper markers too, so turning custom icons off never
    // leaves a bare numeral span behind.
    for (const badge of bar.querySelectorAll(".ym-pb-repeat-badge")) badge.remove();
    for (const layer of bar.querySelectorAll(".ym-pb-icon")) {
      layer.classList.remove("ym-pb-icon", "ym-pb-repeat", "ym-pb-shuffle", "is-looping");
      delete layer.dataset.ymRepeatOne;
      delete layer.dataset.ymRepeatOn;
      delete layer.dataset.ymShuffleOn;
      ytCancelPlayMorph(layer);
    }
  }

  /* ===== YouTube page =====================================
     Settings for YouTube Music ITSELF — not for the lyrics, and deliberately NOT
     part of an add-on. They get their own rail page and their own storage key so
     they keep working with every add-on uninstalled, Aurora Lyrics included.

     Both are applied to <html>: YTM rebuilds the inside of ytmusic-app
     constantly, but the root survives, so neither can be dropped by a re-render.
     applyYtPrefs() is idempotent, so boot and every change can just call it. */
  const YT_PREFS_KEY = "ytmod_youtube_prefs";
  const YT_FONT_CLASS = "ym-yt-font";
  const YT_COMPACT_CLASS = "ym-yt-compact";
  const YT_VOLUME_CLASS = "ym-yt-volume";
  // Home levers. Classes on <html> for the same reason as the
  // rest: YouTube rebuilds the browse page constantly, the root never goes away,
  // and a switch that is off costs no rules at all.
  const YT_NOCHIPS_CLASS = "ym-yt-nochips";
  const YT_TIGHT_CLASS = "ym-yt-tight-home";
  const YT_NOCAPTIONS_CLASS = "ym-yt-no-captions";
  const YT_WIDE_CLASS = "ym-yt-wide-shelves";
  const YT_SMALLTITLES_CLASS = "ym-yt-small-titles";
  const YT_LIBEMPTY_CLASS = "ym-yt-lib-noempty";
  const YT_LIBBIG_CLASS = "ym-yt-lib-big";
  const YT_LIBWIDE_CLASS = "ym-yt-lib-wide";
  // Explore. No route class exists for this page — <html> only
  // gets one for the Library — so these are scoped in CSS by the components
  // only Explore renders (:has() on the shortcut grid / the genre carousel),
  // and the switches are simply inert elsewhere.
  const YT_EXPLOREWIDE_CLASS = "ym-yt-explore-wide";
  const YT_EXPLOREMOODS_CLASS = "ym-yt-explore-moods";
  const YT_EXPLORENOSHORTCUTS_CLASS = "ym-yt-explore-noshortcuts";
  // Song view: the column beside the cover art. Both are
  // layout-only, so they are classes like the rest and cost nothing when off.
  const YT_SONGWIDE_CLASS = "ym-yt-song-wide";
  const YT_SONGTABS_CLASS = "ym-yt-song-tabs";
  // Song view layouts. One class per NON-default layout; the
  // default is the absence of a class, so it contributes no rules at all.
  const YT_SONGLAYOUT_PREFIX = "ym-yt-song-layout-";
  const SONG_LAYOUTS = [
    { id: "default", label: "Default", hint: "Cover left · lyrics right" },
    { id: "split", label: "Lyrics left", hint: "Lyrics left · cover right" },
    { id: "lyrics", label: "Lyrics only", hint: "No cover, full-width lyrics" },
    { id: "art", label: "Cover art only", hint: "The lyrics column is hidden" },
  ];
  // Anything stored before this lever existed, or a value from a build that
  // shipped a different set, lands on the default rather than on no layout.
  const songLayoutNormalized = (value) =>
    SONG_LAYOUTS.some((layout) => layout.id === value) ? value : "default";
  // Player-bar and chrome levers, carried over from the retired Aurora theme
  //. Same contract as the rest of this page: a class on <html>
  // and a switch that is off contributes no rules at all.
  const YT_DARKBAR_CLASS = "ym-yt-dark-bar";
  // The custom glyph set is a switch now. Off, the painter is
  // stopped and the player bar keeps YouTube's own icons AND its own spacing.
  const YT_CUSTOMICONS_CLASS = "ym-yt-custom-icons";
  const YT_DOCK_CLASS = "ym-yt-dock";
  const YT_GLASSCHROME_CLASS = "ym-yt-glass-chrome";
  const YT_NODIVIDERS_CLASS = "ym-yt-no-dividers";
  // The class only hands the seek knob over to the progress painter below; the
  // animation itself is the rAF loop that runs while the switch is on.
  const YT_SMOOTHPROGRESS_CLASS = "ym-yt-smooth-progress";
  // The 2026 mini-player bar is the only surface that fills play/pause with a
  // tonal circle; this class takes that surface away while the switch is off.
  const YT_FLATPLAY_CLASS = "ym-yt-flat-play";
  const YT_SCALE_MIN = 0.85;
  const YT_SCALE_MAX = 1.2;
  // The Apple Music look is the shipped default, so every switch it owns is ON
  // and the two that are a matter of taste are off: the glass top bar and side
  // nav, and the transparent album-art chrome that goes with it. Type sits at
  // 120% — the stock size read small next to the wider column.
  // The home/library/explore levers stay off: those pages are YouTube's own.
  const { DEFAULT_YT_PREFS } = window.AURORA_ADDONS;
  let ytPrefs = Object.assign({}, DEFAULT_YT_PREFS);
  // Profiles saved before hold these values. Kept ONLY to recognise
  // one that never touched a switch: it gets the new defaults, while anything
  // customised is left alone (see loadYtPrefs). Never applied as a value.
  const LEGACY_YT_PREFS = {
    font: false,
    scale: 1,
    compact: false,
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
    songWide: true,
    songTabs: false,
    songLayout: "default",
    darkBar: true,
    customIcons: true,
    dock: true,
    glassChrome: true,
    noDividers: true,
  };
  const YT_DEFAULTS_REV_KEY = "ytmod_youtube_defaults_rev";
  const YT_DEFAULTS_REV = 1;
  const matchesLegacyYtPrefs = (saved) =>
    Object.keys(LEGACY_YT_PREFS).every((key) => saved[key] === LEGACY_YT_PREFS[key]);

  const clampYtScale = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULT_YT_PREFS.scale;
    return Math.round(Math.min(YT_SCALE_MAX, Math.max(YT_SCALE_MIN, n)) * 100) / 100;
  };

  // Preserve the base size for lyrics when scaling the YouTube Music interface.
  // Captured rather than hard-coded at 10px: if YouTube ever changes its base,
  // the pin follows instead of drifting.
  let ytRootBase = 0;
  // Last compact state actually painted, so the resize nudge below only fires
  // on a real flip instead of on every boot and every slider tick.
  let ytCompactApplied = null;
  // Same idea for the wider lyrics column: flipping it changes the player
  // page's split, which YouTube only re-fits on a resize.
  let ytSongWideApplied = null;
  // Same, for the layout: every layout is a different split, so flipping one
  // needs the same refit the wider column does.
  let ytSongLayoutApplied = null;

  function applyYtPrefs() {
    const root = document.documentElement;
    if (!ytRootBase) {
      ytRootBase = parseFloat(getComputedStyle(root).fontSize) || 10;
      root.style.setProperty("--ym-yt-root-fs", ytRootBase + "px");
    }
    root.classList.toggle(YT_FONT_CLASS, ytPrefs.font === true);
    const compact = ytPrefs.compact === true;
    root.classList.toggle(YT_COMPACT_CLASS, compact);
    root.classList.toggle(YT_VOLUME_CLASS, ytPrefs.volume === true);
    root.classList.toggle(YT_NOCHIPS_CLASS, ytPrefs.noChips === true);
    root.classList.toggle(YT_TIGHT_CLASS, ytPrefs.tightHome === true);
    root.classList.toggle(YT_NOCAPTIONS_CLASS, ytPrefs.noCaptions === true);
    root.classList.toggle(YT_WIDE_CLASS, ytPrefs.wideShelves === true);
    root.classList.toggle(YT_SMALLTITLES_CLASS, ytPrefs.smallTitles === true);
    root.classList.toggle(YT_LIBEMPTY_CLASS, ytPrefs.libHideEmpty === true);
    root.classList.toggle(YT_LIBBIG_CLASS, ytPrefs.libBig === true);
    root.classList.toggle(YT_LIBWIDE_CLASS, ytPrefs.libWide === true);
    root.classList.toggle(YT_EXPLOREWIDE_CLASS, ytPrefs.exploreWide === true);
    root.classList.toggle(YT_EXPLOREMOODS_CLASS, ytPrefs.exploreMoods === true);
    root.classList.toggle(YT_EXPLORENOSHORTCUTS_CLASS, ytPrefs.exploreNoShortcuts === true);
    const songWide = ytPrefs.songWide === true;
    root.classList.toggle(YT_SONGWIDE_CLASS, songWide);
    root.classList.toggle(YT_SONGTABS_CLASS, ytPrefs.songTabs === true);
    const songLayout = songLayoutNormalized(ytPrefs.songLayout);
    for (const layout of SONG_LAYOUTS) {
      root.classList.toggle(
        YT_SONGLAYOUT_PREFIX + layout.id,
        layout.id === songLayout && layout.id !== "default"
      );
    }
    root.classList.toggle(YT_DARKBAR_CLASS, ytPrefs.darkBar === true);
    const customIcons = ytPrefs.customIcons === true;
    root.classList.toggle(YT_CUSTOMICONS_CLASS, customIcons);
    if (customIcons) ytStartPlayerIcons();
    else ytStopPlayerIcons();
    root.classList.toggle(YT_FLATPLAY_CLASS, ytPrefs.playCircle !== true);
    root.classList.toggle(YT_DOCK_CLASS, ytPrefs.dock === true);
    root.classList.toggle(YT_GLASSCHROME_CLASS, ytPrefs.glassChrome === true);
    root.classList.toggle(YT_NODIVIDERS_CLASS, ytPrefs.noDividers === true);
    const smoothProgress = ytPrefs.smoothProgress === true;
    root.classList.toggle(YT_SMOOTHPROGRESS_CLASS, smoothProgress);
    // public-api.js observes this class and paints using the page's song clock.
    // The capsule needs the selected tab's box the moment the lever turns on,
    // not at the next tab switch. One frame, because the class has to paint
    // before anything can be measured.
    const measureSong = () => songTabGeometry();
    if (window.requestAnimationFrame) window.requestAnimationFrame(measureSong);
    else window.setTimeout(measureSong, 0);
    // A wider column is a different player-page split, and YouTube sizes the
    // video (and re-centres the cover) from that split only when a resize tells
    // it to. First paint counts too, not just a flip: the class can be on long
    // before the player page mounts. Two follow-ups catch the lazy tracker that
    // lands after the frame.
    if (ytSongWideApplied !== songWide || ytSongLayoutApplied !== songLayout) {
      const refit = () => window.dispatchEvent(new Event("resize"));
      if (window.requestAnimationFrame) window.requestAnimationFrame(refit);
      else window.setTimeout(refit, 0);
      window.setTimeout(refit, 180);
      window.setTimeout(refit, 420);
    }
    ytSongWideApplied = songWide;
    ytSongLayoutApplied = songLayout;
    // Turning the filter on has to mark the cards that are ALREADY on screen;
    // the watcher below only sees what renders after it is armed.
    if (ytPrefs.libHideEmpty) ytTagEmptyPlaylists();
    // YTM measures its player page once in JS and stores the height inline, so
    // a CSS-only change to the bars would leave that page sized for the old
    // chrome. A resize is the event it already listens for.
    if (ytCompactApplied !== null && ytCompactApplied !== compact) {
      const nudge = () => window.dispatchEvent(new Event("resize"));
      if (window.requestAnimationFrame) window.requestAnimationFrame(nudge);
      else window.setTimeout(nudge, 0);
    }
    ytCompactApplied = compact;
    // The optional player font is provided by the Spicy Lyrics stylesheet.
    if (ytPrefs.font) ensurePageFonts();
    // Two levers, because YouTube's type is split: the rem rules follow this
    // root (inline, or YTM's `html { font-size: 10px }` would win), while the
    // px majority is rewritten in the CSSOM below. At 100% the property is
    // removed rather than written back, so the page is exactly as YTM shipped it.
    if (Math.abs(ytPrefs.scale - 1) > 0.001) {
      root.style.fontSize = (ytRootBase * ytPrefs.scale).toFixed(2) + "px";
    } else {
      root.style.removeProperty("font-size");
    }
    // rem rules follow the root above; the px majority follows this one.
    if (Math.abs(ytPrefs.scale - 1) > 0.001) {
      ytCollectScaleTargets();
      ytApplyScale();
      ytWatchSheets();
    } else if (ytScaleTargets) {
      ytApplyScale();
    }
  }

  /* ---- the px half of the interface scale --------------------------------
     YouTube Music authors almost all of its type in fixed px (16px guide
     entries, 14px row titles, 12px bylines), so scaling the rem root alone
     left the app looking untouched. The px declarations are rewritten in the
     LIVE CSSOM instead:
     every font-size, plus every custom property whose name mentions font-size
     (YTM sizes whole component families from tokens such as
     --ytmusic-responsive-font-size), gets multiplied. The normal cascade —
     inheritance included — does the rest, and nothing is hard-coded, so a
     component YouTube ships next month is covered for free.

     Originals are captured ONCE and always multiplied from that snapshot, so
     dragging the slider can never compound the scale. At 100% every touched
     declaration is written back and the page is YouTube's again. */
  let ytScaleTargets = null;
  const ytScaleSheets = new WeakSet();
  let ytScaleObserver = null;
  let ytScalePassTimer = 0;

  function ytSheetIsOurs(sheet) {
    const node = sheet.ownerNode;
    // Content-script CSS is not listed in document.styleSheets at all, and
    // adopted stylesheets belong to the page. No owner node = not ours to touch.
    if (!node) return true;
    if (node.getAttribute && node.getAttribute("data-ym-owned")) return true;
    if (/^ym-/.test(String(node.id || ""))) return true;
    return /^(chrome|moz|safari-web)-extension:/.test(String(node.href || ""));
  }

  function ytHarvestRules(rules) {
    for (const rule of rules) {
      // Grouping rules (@media, @supports) carry no declarations of their own.
      if (!rule.style) {
        if (rule.cssRules && rule.cssRules.length) ytHarvestRules(rule.cssRules);
        continue;
      }
      // Aurora's own UI keeps its type whichever sheet it lands in.
      if (rule.selectorText && rule.selectorText.indexOf("ym-") !== -1) continue;
      const style = rule.style;
      const size = String(style.getPropertyValue("font-size") || "").trim();
      if (/^\d+(\.\d+)?px$/.test(size) && parseFloat(size) > 0) {
        ytScaleTargets.push({
          style,
          prop: "font-size",
          px: parseFloat(size),
          priority: style.getPropertyPriority("font-size"),
        });
      }
      for (const prop of style) {
        if (!prop.startsWith("--") || prop.toLowerCase().indexOf("font-size") === -1) continue;
        const value = String(style.getPropertyValue(prop) || "").trim();
        if (!/^\d+(\.\d+)?px$/.test(value)) continue;
        ytScaleTargets.push({
          style,
          prop,
          px: parseFloat(value),
          priority: style.getPropertyPriority(prop),
        });
      }
    }
  }

  function ytCollectScaleTargets() {
    if (!ytScaleTargets) ytScaleTargets = [];
    for (const sheet of Array.from(document.styleSheets)) {
      if (ytScaleSheets.has(sheet)) continue;
      if (ytSheetIsOurs(sheet)) { ytScaleSheets.add(sheet); continue; }
      let rules = null;
      // Throws for cross-origin sheets, and a freshly added <link> is listed
      // before its CSS is parsed. Neither is marked as done: a later pass can
      // still find rules in the second case.
      try { rules = sheet.cssRules; } catch (_) { continue; }
      if (!rules || !rules.length) continue;
      ytScaleSheets.add(sheet);
      try { ytHarvestRules(rules); } catch (_) {}
    }
  }

  function ytApplyScale() {
    if (!ytScaleTargets || !ytScaleTargets.length) return;
    const scale = ytPrefs.scale;
    for (const target of ytScaleTargets) {
      try {
        // Priority is passed through: setProperty() without it would silently
        // drop an !important and change which rule wins.
        target.style.setProperty(target.prop, (target.px * scale).toFixed(2) + "px", target.priority);
      } catch (_) {}
    }
  }

  // YTM lazy-loads stylesheet chunks as you navigate. Without this, a page
  // reached after boot keeps its stock type while everything else scales.
  function ytWatchSheets() {
    if (ytScaleObserver || !document.head || !window.MutationObserver) return;
    const pass = () => {
      if (ytPrefs.scale === 1) return;
      ytCollectScaleTargets();
      ytApplyScale();
    };
    ytScaleObserver = new MutationObserver(() => {
      pass();
      // A <link> shows up in the DOM before its rules do, and the load itself
      // fires no mutation; one delayed look picks the sheet up once it parses.
      if (ytScalePassTimer) clearTimeout(ytScalePassTimer);
      ytScalePassTimer = window.setTimeout(() => {
        ytScalePassTimer = 0;
        pass();
      }, 1500);
    });
    ytScaleObserver.observe(document.head, { childList: true });
  }

  async function loadYtPrefs() {
    const saved = await safeStorageGet(YT_PREFS_KEY, null);
    const defaultsRev = Number(await safeStorageGet(YT_DEFAULTS_REV_KEY, 0)) || 0;
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      // Read through the schema instead of naming the keys. The first three
      // home switches were added to the page and to applyYtPrefs() but not
      // here, so they painted the page and then came back Off on the next
      // load; a schema pass cannot drift again.
      const next = Object.assign({}, DEFAULT_YT_PREFS);
      for (const key of Object.keys(DEFAULT_YT_PREFS)) {
        if (key === "scale") next.scale = clampYtScale(saved.scale);
        else if (key === "songLayout") next.songLayout = songLayoutNormalized(saved.songLayout);
        else if (typeof saved[key] === "boolean") next[key] = saved[key];
      }
      ytPrefs = next;
      // The shipped look changed on (every Apple Music switch on,
      // glass chrome off, type at 120%). A profile still holding the old set
      // exactly never chose any of it, so it moves to the new defaults; one
      // customised switch keeps the whole set it was using. Runs once.
      if (defaultsRev < YT_DEFAULTS_REV && matchesLegacyYtPrefs(saved)) {
        ytPrefs = Object.assign({}, DEFAULT_YT_PREFS);
      }
    } else {
      // One-time migration from the build where this switch lived in Aurora
      // Lyrics' own settings. Without it, updating would quietly switch the font
      // back off under anyone who had already turned it on.
      const store = await getExtensionSettingsStore();
      const legacy = store["ytmod-spicy-lyrics"];
      if (legacy && legacy.youtubeFont === true) {
        ytPrefs = Object.assign({}, DEFAULT_YT_PREFS, { font: true });
      }
    }
    if (defaultsRev < YT_DEFAULTS_REV) {
      await safeStorageSet({ [YT_DEFAULTS_REV_KEY]: YT_DEFAULTS_REV });
    }
    applyYtPrefs();
    // Armed once at boot; it stays idle unless the Library filter is on.
    ytWatchEmptyPlaylists();
  }

  // Dragging the size slider fires an input event per pixel; without this every
  // one of them was a storage write.
  let ytSaveTimer = 0;
  function saveYtPrefs() {
    clearTimeout(ytSaveTimer);
    ytSaveTimer = window.setTimeout(() => {
      // Same schema pass as the loader, for the same reason.
      const out = {};
      for (const key of Object.keys(DEFAULT_YT_PREFS)) out[key] = ytPrefs[key];
      chrome.storage.local.set({ [YT_PREFS_KEY]: out });
    }, 200);
  }

  /* ---- Library cards: which ones are empty -------------------------------
     YouTube prints "0 tracks" in the subtitle of an empty playlist and nothing
     in the element itself, so CSS cannot filter them — the class has to be
     spent from script. Only the subtitle is read, and only while the switch is
     on, so the cost is one text scan per browse re-render.

     LIMIT: the match is the English string. A localized YouTube would print
     "0 Titel" and nothing would be hidden — the rest of this panel is English
     too, so the switch simply does nothing there rather than hiding the wrong
     cards. */
  const ytEmptyRe = /(^|[\s\u2022·])0\s+(tracks?|songs?|episodes?)\b/i;
  let ytEmptyObserver = null;
  let ytEmptyTimer = 0;

  function ytTagEmptyPlaylists() {
    if (!ytPrefs.libHideEmpty) return;
    const cards = document.querySelectorAll("ytmusic-grid-renderer ytmusic-two-row-item-renderer");
    for (const card of cards) {
      const sub = card.querySelector(".subtitle");
      const empty = !!(sub && ytEmptyRe.test(sub.textContent || ""));
      if (card.classList.contains("ym-yt-empty") !== empty) card.classList.toggle("ym-yt-empty", empty);
    }
  }

  function ytWatchEmptyPlaylists() {
    if (ytEmptyObserver || !window.MutationObserver) return;
    ytEmptyObserver = new MutationObserver(() => {
      if (!ytPrefs.libHideEmpty) return;
      clearTimeout(ytEmptyTimer);
      ytEmptyTimer = window.setTimeout(ytTagEmptyPlaylists, 150);
    });
    ytEmptyObserver.observe(document.body, { childList: true, subtree: true });
  }

  // Load the fonts used by the player and update notices.
  function ensurePageFonts() {
    try {
      if (!document.getElementById("ym-font")) {
        const fontLink = document.createElement("link");
        fontLink.id = "ym-font";
        fontLink.rel = "stylesheet";
        fontLink.href = chrome.runtime.getURL("src/extensions/fonts/spicy-lyrics.css");
        document.head.appendChild(fontLink);
      }
      // Satoshi is shared by credits and notices.

      if (!document.getElementById("ym-panel-font")) {
        const style = document.createElement("style");
        style.id = "ym-panel-font";
        style.textContent = '@font-face{font-family:"Satoshi";src:url("' +
          chrome.runtime.getURL("src/extensions/fonts/Satoshi-Variable.woff2") +
          '") format("woff2");font-weight:300 900;font-style:normal;font-display:swap}';
        document.head.appendChild(style);
      }
    } catch (_) {}
  }

  const ICON_GITHUB =
    "M12 2C6.48 2 2 6.48 2 12c0 4.42 2.87 8.17 6.84 9.5.5.09.66-.22.66-.48 0-.24-.01-.87-.01-1.7-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02.8-.22 1.65-.33 2.5-.34.85.01 1.7.12 2.5.34 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.94.36.31.68.92.68 1.85 0 1.34-.01 2.42-.01 2.75 0 .27.16.58.67.48A10.02 10.02 0 0 0 22 12c0-5.52-4.48-10-10-10z"; // closing should feel snappy, not a mirror of the open

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  /* ---- diagnostics for the toolbar popup -----------------------------------
     The popup cannot read the page; a content script is the only bridge. So it
     asks for ONE snapshot and renders that — nothing here mutates the page or
     persists anything. Errors are captured because "it broke on this song" is
     useless without the message, and the last few are the only ones a user can
     still see by the time they open the popup. */
  const DIAG_ERROR_MAX = 3;
  const diagErrors = [];
  function recordDiagError(kind, message) {
    const text = String(message == null ? "" : message).replace(/\s+/g, " ").trim().slice(0, 200);
    if (!text) return; // resource load errors carry no message - not ours to report
    diagErrors.push({ kind, text, at: Date.now() });
    if (diagErrors.length > DIAG_ERROR_MAX) diagErrors.shift();
  }
  window.addEventListener("error", (e) => recordDiagError("error", e && e.message), true);
  window.addEventListener("unhandledrejection", (e) => {
    const reason = e && e.reason;
    recordDiagError("promise", reason && reason.message ? reason.message : reason);
  }, true);

  function readPlayerBarTrack() {
    const clean = (el) => (el && el.textContent ? el.textContent.replace(/\s+/g, " ").trim() : "");
    // New bar: one track-info block whose byline is "artist • album • year".
    const mini = document.querySelector("ytmusic-miniplayer");
    if (mini) {
      const byline = mini.querySelector(".ytmusicTrackInfoByline");
      const links = byline ? Array.from(byline.querySelectorAll("a")).map(clean).filter(Boolean) : [];
      const img = mini.querySelector("img.ytmusicTrackInfoThumbnail") || mini.querySelector("img");
      const src = img && (img.currentSrc || img.getAttribute("src"));
      return {
        title: clean(mini.querySelector(".ytmusicTrackInfoTitle")),
        artist: links.length ? links[0] : clean(byline).split("•")[0].trim(),
        art: src && /^https?:/.test(src) ? src : "",
      };
    }
    const bar = document.querySelector("ytmusic-player-bar");
    const byline = bar && bar.querySelector(".byline");
    let artist = "";
    if (byline) {
      const links = Array.from(byline.querySelectorAll("a")).map(clean).filter(Boolean);
      artist = links.length ? links[0] : clean(byline);
    }
    const img = (bar && (bar.querySelector("img.image") || bar.querySelector("img"))) ||
      document.querySelector("#song-image img");
    const src = img && img.getAttribute("src");
    return {
      title: clean(bar && bar.querySelector(".title")),
      artist,
      art: src && /^https?:/.test(src) ? src : "",
    };
  }

  async function buildDiagnostics() {
    const reg = (await getReg()) || {};
    const installed = Object.keys(reg);
    const enabled = installed.filter((id) => reg[id] && reg[id].enabled);
    return {
      version: (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "",
      url: location.href,
      track: readPlayerBarTrack(),
      paused: ytPlayerPaused(),
      // Which renderer the page is actually running, and where the panel lives.
      // The panel class is the only truthful source for Better Lyrics: the body
      // class still says simple when Braccato owns the track.
      renderer: document.querySelector("#ym-sl-panel.AuroraRenderer") ? "aurora"
        : document.querySelector("#ym-sl-panel.BraccatoRenderer")
        ? "braccato"
        : document.body && document.body.classList.contains("amll-active")
          ? "amll"
          : "standard",
      panel: !!document.querySelector("#ym-sl-panel"),
      fullscreen: !!document.querySelector(".ym-sl-fs-overlay"),
      addons: {
        installed: installed.length,
        enabled: enabled.length,
        names: enabled.map((id) => (findAvail(id) || {}).name || id),
      },
      error: diagErrors.length ? diagErrors[diagErrors.length - 1] : null,
      // Layout bugs are almost always size-dependent, and the popup cannot see
      // the page's viewport (its own is the popup's).
      viewport: window.innerWidth + " x " + window.innerHeight,
      dpr: window.devicePixelRatio || 1,
    };
  }

  /* ---- messages from the popup and the standalone panel ---- */
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[YT_PREFS_KEY]) {
      const prefs = changes[YT_PREFS_KEY].newValue || {};
      for (const key of Object.keys(DEFAULT_YT_PREFS)) {
        const value = prefs[key] ?? DEFAULT_YT_PREFS[key];
        if (key === "scale") ytPrefs.scale = clampYtScale(value);
        else if (key === "songLayout") ytPrefs.songLayout = songLayoutNormalized(value);
        else if (typeof value === "boolean") ytPrefs[key] = value;
      }
      applyYtPrefs();
    }

    if (changes[GLOBAL_TIMING_KEY]) {
      postExtensionSettings("ytmod-spicy-lyrics", { globalOffsetMs: changes[GLOBAL_TIMING_KEY].newValue ?? 0 });
    }

  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === "aurora-player") {
      const selectors = {
        prev: '.previous-button,button[aria-label*="previous" i]',
        next: '.next-button,button[aria-label="next" i],button[aria-label^="next song" i]',
        toggle: '.play-pause-button,button[aria-label="Play" i],button[aria-label="Pause" i]',
      };
      if (!Object.hasOwn(selectors, msg.command)) return false;
      const control = ytPlayerBar()?.querySelector(selectors[msg.command]);
      if (control) (control.querySelector("button") || control).click();
      sendResponse({ ok: !!control });
      return false;
    }
    if (msg.type === "aurora-background") {
      // Background uploads are stored under the player origin.
      (async () => {
        if (!msg.image) return bgDel("ytmod-dynamic");
        if (msg.image.length > 12000000 || !/^data:image\/(jpeg|png|webp);base64,/.test(msg.image)) throw Error("Invalid image");
        const blob = await (await fetch(msg.image)).blob();
        const prepared = await bgPrepare(blob);
        if (!prepared) throw Error("Cannot decode image");
        await bgPut("ytmod-dynamic", { ...prepared, name: String(msg.name).slice(0, 180), bytes: prepared.blob.size });
      })().then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    }
    if (msg.type === "ytmod-setEnabled") {

      // The panel lists the whole catalogue, so "on" for something that was never
      // installed has to install it: setEnabled() returns early for an id with no
      // registry entry, and the switch would flip back with nothing to show for it.
      getReg()
        .then((reg) => (reg && reg[msg.id] ? setEnabled(msg.id, msg.on) : (msg.on ? install(msg.id) : null)))
        .then(() => { sendResponse({ ok: true }); })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    else if (msg.type === "ytmod-install" && typeof msg.id === "string") {
      install(msg.id)
        .then(() => { sendResponse({ ok: true }); })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    else if (msg.type === "ytmod-saveSettings" && typeof msg.id === "string") {
      const trustedFont = sender.id === chrome.runtime.id &&
        sender.url?.startsWith(chrome.runtime.getURL("src/popup/"));
      saveExtensionSettings(msg.id, msg.values || {}, trustedFont)
        .then(() => {
          postExtensionSettings(msg.id, msg.values || {});

          sendResponse({ ok: true });
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    else if (msg.type === "ytmod-uninstall" && typeof msg.id === "string") {
      uninstall(msg.id)
        .then(() => { sendResponse({ ok: true }); })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    else if (msg.type === "ytmod-performance") {
      choosePerformanceMode(msg.mode)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    else if (msg.type === "ytmod-ping") {
      sendResponse({ ok: true });
    }
    else if (msg.type === "ytmod-addons") {
      // The popup's Add-ons tab: the WHOLE catalogue, not only what is installed,
      // so the list is the same set the marketplace shows. "installed" is what
      // separates a row that would install from one that would just switch on.
      getReg()
        .then((reg) => {
          // Aurora theme is a page with no on/off switch of its own (it is on
          // by default), so listing it here would offer a switch that does not
          // correspond to anything the marketplace shows.
          const items = AVAILABLE.filter((ext) => ext.id !== APPLE_THEME_ID).map((ext) => ({
            id: ext.id,
            name: ext.name || ext.id,
            category: ext.category || "Extensions",
            installed: !!(reg && reg[ext.id]),
            enabled: !!(reg && reg[ext.id] && reg[ext.id].enabled),
            soon: !!ext.comingSoon,
          }));
          sendResponse({ items });
        })
        .catch(() => sendResponse(null));
      return true;
    }
    else if (msg.type === "ytmod-diagnostics") {
      // Async reply: keep the channel open, and never leave the popup hanging
      // on a rejected promise (it would show "checking" forever).
      buildDiagnostics()
        .then((snapshot) => sendResponse(snapshot))
        .catch(() => sendResponse(null));
      return true;
    }
  });

  /* ---- update notice ------------------------------------------------------
     Chrome owns the install step: an extension cannot install its own update,
     so this only ever INFORMS the user.

     Two modes:
       "updated"   - the running version changed since we last looked. Notes come
                     from the BUNDLED changelog.json, so this works offline and
                     can never be wrong about its own version.
       "available" - a newer version exists upstream. A bundled file only knows
                     about itself, so this needs the network: it reads the SAME
                     changelog.json from its raw GitHub URL.

     Every failure is silent on purpose. Offline, rate limited, or a private repo
     all mean "show nothing" — never a broken or empty card. */
  const UPDATE_STORAGE_KEY = "ytmod_update_state";
  const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
  const UPDATE_REMOTE_URL = "https://raw.githubusercontent.com/xyrodriv/aurora-lyrics/main/changelog.json";
  const UPDATE_REPO_URL = "https://github.com/xyrodriv/aurora-lyrics";
  const UPDATE_FETCH_TIMEOUT_MS = 6000;

  // Persistent top-bar banner (the "waiting for update" notice). Separate from
  // the dismissible popup: this stays until the installed version catches up.
  let updateIndicatorEl = null;
  let updateIndicatorPosIv = null;
  let lastAvailableRelease = null;

  // safeStorageSet takes the payload object itself, so the state has to be
  // nested under its key here. Writing it flat silently stored top-level
  // `lastSeenVersion`, which the getter below never read back — every load
  // looked like a first run and the notice never fired.
  const saveUpdateState = (state) => safeStorageSet({ [UPDATE_STORAGE_KEY]: state });

  function runningVersion() {
    try {
      const v = chrome.runtime.getManifest().version;
      return typeof v === "string" && v ? v : null;
    } catch (err) {
      return null; // orphaned content script: the extension was reloaded
    }
  }

  // Numeric compare, never string compare: "0.5.10" must sort above "0.5.9".
  function compareVersions(a, b) {
    const pa = String(a || "").split(".");
    const pb = String(b || "").split(".");
    for (let i = 0; i < 3; i++) {
      const na = parseInt(pa[i], 10) || 0;
      const nb = parseInt(pb[i], 10) || 0;
      if (na !== nb) return na > nb ? 1 : -1;
    }
    return 0;
  }

  function releaseList(changelog) {
    return changelog && Array.isArray(changelog.releases) ? changelog.releases : [];
  }

  function findRelease(changelog, version) {
    return releaseList(changelog).find((r) => r && r.version === version) || null;
  }

  function newestRelease(changelog) {
    let best = null;
    for (const r of releaseList(changelog)) {
      if (!r || typeof r.version !== "string") continue;
      if (!best || compareVersions(r.version, best.version) > 0) best = r;
    }
    return best;
  }

  async function readBundledChangelog() {
    try {
      const url = chrome.runtime.getURL("changelog.json");
      const res = await fetch(url, { cache: "no-store" });
      alDebug("update check: changelog fetch " + url + " -> " + res.status);
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      alDebug("update check: changelog fetch threw " + ((err && err.message) || err));
      return null;
    }
  }

  async function readRemoteChangelog() {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), UPDATE_FETCH_TIMEOUT_MS);
      const res = await fetch(UPDATE_REMOTE_URL, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      return null;
    }
  }

  /* Release notes use a deliberately small Markdown subset: **bold**,
     *italic*, `code` and [label](https://url) links. It is parsed into DOM
     nodes rather than HTML, so a release note still cannot inject markup into
     YouTube Music. The same helper paints the modal and the Changelogs page. */
  function appendUpdateText(parent, raw, depth) {
    const text = typeof raw === "string" ? raw : "";
    if (!text) return;
    if ((depth || 0) > 3) {
      parent.appendChild(document.createTextNode(text));
      return;
    }
    const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\n]+)\*/g;
    let last = 0;
    let match;
    while ((match = re.exec(text))) {
      if (match.index > last) {
        parent.appendChild(document.createTextNode(text.slice(last, match.index)));
      }
      if (match[1]) {
        const link = h("a", {
          href: match[2],
          target: "_blank",
          rel: "noopener noreferrer",
        });
        appendUpdateText(link, match[1], (depth || 0) + 1);
        parent.appendChild(link);
      } else if (match[3]) {
        const strong = h("strong");
        appendUpdateText(strong, match[3], (depth || 0) + 1);
        parent.appendChild(strong);
      } else if (match[4]) {
        parent.appendChild(h("code", { text: match[4] }));
      } else if (match[5]) {
        const em = h("em");
        appendUpdateText(em, match[5], (depth || 0) + 1);
        parent.appendChild(em);
      }
      last = re.lastIndex;
    }
    if (last < text.length) {
      parent.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  function updateReleaseDate(value) {
    if (typeof value !== "string" || !value) return "";
    const date = new Date(value + "T00:00:00");
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  let updateModalOpen = false;
  function showUpdateModal(opts) {
    if (updateModalOpen) return false;
    const release = opts.release || {};
    const version = opts.version || release.version || "";
    const isUpdated = opts.mode === "updated";
    const dismiss = typeof opts.onDismiss === "function" ? opts.onDismiss : null;
    let closed = false;

    let overlay = null;
    const previousFocus = document.activeElement;
    // aria-modal promises the page behind is unavailable. Without this trap Tab
    // walked straight into the YouTube Music page behind the card.
    const focusables = () => overlay ? Array.from(overlay.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.getClientRects().length) : [];
    const onKey = (e) => {
      if (e.key === "Escape") { close(); return; }
      if (e.key !== "Tab" || !overlay) return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = !overlay.contains(active);
      if (e.shiftKey && (outside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (outside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKey);
      if (overlay && overlay.isConnected) {
        const cardEl = overlay.querySelector(".ym-upd-card");
        if (cardEl) cardEl.classList.add("ym-upd-leaving");
        overlay.classList.add("ym-upd-leaving");
        const remove = (event) => {
          // animationend bubbles: a child (the card's own leaving animation)
          // must not remove the overlay mid-close.
          if (event && event.target !== overlay) return;
          overlay.removeEventListener("animationend", remove);
          if (overlay && overlay.isConnected) overlay.remove();
        };
        overlay.addEventListener("animationend", remove);
        setTimeout(remove, 400); // fallback in case animationend never fires
      }
      updateModalOpen = false;
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === "function") {
        try { previousFocus.focus({ preventScroll: true }); } catch (_) {}
      }
    };
    const dismissAndClose = () => {
      close();
      if (dismiss) Promise.resolve(dismiss()).catch(() => {});
    };

    const body = h("div", { class: "ym-upd-body" });
    const sections = [["New", release.features], ["Improvements", release.improvements], ["Fixed", release.fixes]]
      .map((entry) => ({
        title: entry[0],
        items: Array.isArray(entry[1])
          ? entry[1].filter((item) => typeof item === "string" && item.trim())
          : [],
      }))
      .filter((section) => section.items.length);

    const aside = h("aside", { class: "ym-upd-aside" });
    if (version) {
      aside.appendChild(h("div", { class: "ym-upd-vmeta" },
        h("span", { class: "ym-upd-vlabel", text: isUpdated ? "Installed version" : "Available version" }),
        h("strong", { class: "ym-upd-ver", text: "v" + version }),
        release.date ? h("span", { class: "ym-upd-date", text: updateReleaseDate(release.date) }) : null
      ));
    }
    const links = h("div", { class: "ym-upd-links" });
    links.appendChild(h("a", {
      class: "ym-upd-link ym-upd-discord",
      href: REPORT_DISCORD_URL,
      target: "_blank",
      rel: "noopener noreferrer",
      title: "Join the Aurora Lyrics Discord",
    }, svgIcon(MK_DISCORD_PATH), h("span", { text: "Join the Discord" })));
    links.appendChild(h("a", {
      class: "ym-upd-link",
      href: UPDATE_REPO_URL,
      target: "_blank",
      rel: "noopener noreferrer",
      title: isUpdated ? "Read the release notes on GitHub" : "View this release on GitHub",
    }, svgIcon(ICON_GITHUB), h("span", { text: isUpdated ? "Release notes on GitHub" : "View on GitHub" })));
    aside.appendChild(links);

    if (!isUpdated) {
      aside.appendChild(h("p", { class: "ym-upd-hint", text:
        "Chrome installs updates on its own, usually within a few hours. " +
        "There's nothing to install yourself." }));
    }
    body.appendChild(aside);

    const notes = h("div", { class: "ym-upd-notes" });
    if (sections.length) {
      for (const section of sections) {
        const ul = h("ul", { class: "ym-upd-list" });
        for (const item of section.items) {
          const li = h("li");
          appendUpdateText(li, item);
          ul.appendChild(li);
        }
        notes.appendChild(h("section", { class: "ym-upd-block" },
          h("div", { class: "ym-upd-blockhead" },
            h("p", { class: "ym-upd-sect", text: section.title })
          ), ul));
      }
    } else if (!release.title) {
      notes.appendChild(h("p", { class: "ym-upd-empty", text: "No release notes for this version yet." }));
    }
    // A release whose notes are only its title (no New/Fixed bullets) must not
    // leave an empty padded block under that title.
    if (notes.childElementCount) body.appendChild(notes);

    const ok = h("button", { class: "ym-upd-btn primary", type: "button",
      text: isUpdated ? "Got it" : "OK" });
    ok.addEventListener("click", dismissAndClose);
    const foot = h("div", { class: "ym-upd-foot" },
      h("p", { class: "ym-upd-foot-note", text: isUpdated
        ? "Thanks for using Aurora Lyrics."
        : "You can keep listening while Chrome updates." }),
      ok
    );

    const x = h("button", { class: "ym-upd-close", type: "button", title: "Close", "aria-label": "Close" });
    x.appendChild(svgIcon(ICON_CLOSE));
    x.addEventListener("click", dismissAndClose);

    const heading = h("div", { class: "ym-upd-heading" },
      h("h2", { class: "ym-upd-title", text: isUpdated ? "Aurora Lyrics updated" : "Updating soon" }),
      release.title ? h("p", { class: "ym-upd-sub", text: release.title }) : null
    );
    ensurePageFonts();
    // A release whose notes are only its title has no second column to fill, so
    // the card drops the notes/aside split and reads as one deliberate block.
    const cardClass = "ym-upd-card " + (isUpdated ? "is-updated" : "is-available") +
      (sections.length ? "" : " is-notes-empty");
    const card = h("div", { class: cardClass, role: "dialog", "aria-modal": "true",
      "aria-label": isUpdated ? "Aurora Lyrics updated" : "A newer version of Aurora Lyrics is on the way" },
      h("div", { class: "ym-upd-head" }, heading, x),
      body,
      foot
    );

    overlay = h("div", { class: "ym-upd-overlay" }, card);
    // Clicks on the overlay (but not bubbled from the card) dismiss — replaces
    // the old backdrop element the dark overlay used to provide.
    overlay.addEventListener("click", (e) => { if (e.target === overlay) dismissAndClose(); });
    document.body.appendChild(overlay);
    updateModalOpen = true;
    document.addEventListener("keydown", onKey);
    ok.focus();
    return true;
  }

  async function runUpdateCheck() {
    const version = runningVersion();
    if (!version) return;
    const state = (await safeStorageGet(UPDATE_STORAGE_KEY, {})) || {};
    const dismissed = Array.isArray(state.dismissed) ? state.dismissed : [];
    // A pending update is shown as a persistent top-bar banner, separate from
    // the dismissible popup. It stays until the installed version catches up.
    if (state.pendingUpdate) {
      if (compareVersions(state.pendingUpdate, version) > 0) {
        showUpdateIndicator(state.pendingUpdate);
      } else {
        await saveUpdateState(Object.assign({}, state, { pendingUpdate: null, pendingRelease: null }));
        hideUpdateIndicator();
      }
    }
    // console.debug is hidden unless the console filter is set to Verbose, so
    // this stays out of the way for real users but is there when diagnosing.
    alDebug("update check: running v" + version +
      ", previously seen " + (state.lastSeenVersion || "nothing"));

    // First run on this profile: record the version and stay quiet. Otherwise
    // every existing user would get an "updated" card the day this ships.
    if (!state.lastSeenVersion) {
      alDebug("update check: first run, recording v" + version + " and staying quiet");
      await saveUpdateState(Object.assign({}, state, { lastSeenVersion: version }));
      return;
    }

    if (state.lastSeenVersion !== version) {
      const release = findRelease(await readBundledChangelog(), version);
      await saveUpdateState(Object.assign({}, state, { lastSeenVersion: version }));
      alDebug("update check: changelog entry for v" + version + " -> " + (release ? "found" : "MISSING"));
      if (release) {
        showUpdateModal({ mode: "updated", version: version, release: release });
      } else {
        alDebug("changelog.json has no entry for v" + version);
      }
      return;
    }

    const now = Date.now();
    if (Number.isFinite(state.lastCheckAt) && now - state.lastCheckAt < UPDATE_CHECK_INTERVAL_MS) return;

    const latest = newestRelease(await readRemoteChangelog());
    if (!latest) {
      await saveUpdateState(Object.assign({}, state, { lastCheckAt: now }));
      return;
    }
    if (compareVersions(latest.version, version) <= 0) {
      await saveUpdateState(Object.assign({}, state, { lastCheckAt: now }));
      return;
    }
    if (dismissed.indexOf(latest.version) !== -1) {
      await saveUpdateState(Object.assign({}, state, { lastCheckAt: now }));
      return;
    }
    await saveUpdateState(Object.assign({}, state, {
      lastCheckAt: now,
      pendingUpdate: latest.version,
      pendingRelease: latest
    }));
    lastAvailableRelease = latest;
    showUpdateIndicator(latest.version);
    showUpdateModal({
      mode: "available",
      version: latest.version,
      release: latest,
      onDismiss: async () => {
        const s = (await safeStorageGet(UPDATE_STORAGE_KEY, {})) || {};
        const d = Array.isArray(s.dismissed) ? s.dismissed : [];
        if (d.indexOf(latest.version) === -1) d.push(latest.version);
        if (d.length > 12) d.splice(0, d.length - 12);
        await saveUpdateState(Object.assign({}, s, { dismissed: d }));
      }
    });
  }

  function showUpdateIndicator(version) {
    if (updateIndicatorEl) return;
    const banner = h("div", {
      class: "ym-upd-banner",
      role: "status",
      "aria-label": "A newer version of Aurora Lyrics is on the way",
      title: "A newer version of Aurora Lyrics is on the way - Chrome installs it automatically, or restart Chrome to fetch now"
    });
    const logo = h("div", { class: "ym-upd-banner-logo", "aria-hidden": "true" });
    try {
      const logoSrc = chrome.runtime.getURL("assets/manifest-logo.webp");
      const pre = new Image();
      pre.onload = () => { logo.style.backgroundImage = 'url("' + logoSrc + '")'; };
      pre.onerror = () => {};
      pre.src = logoSrc;
    } catch (_) {}
    const text = h("div", { class: "ym-upd-banner-text" },
      h("div", { class: "ym-upd-banner-title", text: "Update soon" }),
      h("div", { class: "ym-upd-banner-sub", text: "v" + version })
    );
    banner.appendChild(logo);
    banner.appendChild(text);
    const closeBtn = h("button", {
      class: "ym-upd-banner-close",
      type: "button",
      "aria-label": "Dismiss update reminder",
      title: "Dismiss",
      text: "×"
    });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissUpdateIndicator();
    });
    banner.appendChild(closeBtn);
    banner.addEventListener("click", openAvailableFromIndicator);
    document.body.appendChild(banner);
    updateIndicatorEl = banner;
    // The player navigation can mount after the update check.

    if (!positionBanner(banner)) {
      let tries = 0;
      updateIndicatorPosIv = setInterval(() => {
        tries++;
        if (positionBanner(banner) || tries > 40) {
          clearInterval(updateIndicatorPosIv);
          updateIndicatorPosIv = null;
        }
      }, 300);
    }
  }

  function positionBanner(banner) {
    const nav = document.querySelector("ytmusic-nav-bar #right-content, ytmusic-nav-bar ytmusic-cast-button");
    if (!nav || !nav.offsetWidth) {
      banner.style.top = "72px";
      banner.style.right = "16px";
      return false;
    }

    try {
      const r = nav.getBoundingClientRect();
      banner.style.top = Math.round(r.top) + "px";
      banner.style.right = (window.innerWidth - r.left + 8) + "px";
      return true;
    } catch (_) {
      banner.style.top = "16px";
      banner.style.right = "16px";
      return true;
    }
  }

  async function openAvailableFromIndicator() {
    let s = {};
    try { s = (await safeStorageGet(UPDATE_STORAGE_KEY, {})) || {}; } catch (_) {}
    const rel = s.pendingRelease || lastAvailableRelease;
    if (!rel) return;
    showUpdateModal({
      mode: "available",
      version: rel.version,
      release: rel,
      onDismiss: async () => {
        const cur = (await safeStorageGet(UPDATE_STORAGE_KEY, {})) || {};
        const d = Array.isArray(cur.dismissed) ? cur.dismissed : [];
        if (d.indexOf(rel.version) === -1) d.push(rel.version);
        if (d.length > 12) d.splice(0, d.length - 12);
        await saveUpdateState(Object.assign({}, cur, { dismissed: d }));
      }
    });
  }

  // The x shrinks while it is HELD, which the stylesheet does with :active, so
  // the dip happens during the click instead of after it.
  // All that is left here is the chip's fade once the click lands.
  function animateBannerOut(banner, done) {
    if (!banner || typeof banner.animate !== "function" || reducedMotion()) { done(); return; }
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      done();
    };
    const anim = banner.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: 300, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }
    );
    anim.onfinish = finish;
    window.setTimeout(finish, 420); // in case the tab is backgrounded mid-fade
  }

  function hideUpdateIndicator() {
    if (updateIndicatorPosIv) { clearInterval(updateIndicatorPosIv); updateIndicatorPosIv = null; }
    const el = updateIndicatorEl;
    updateIndicatorEl = null;
    if (!el || !el.parentNode) return;
    animateBannerOut(el, () => { if (el.parentNode) el.parentNode.removeChild(el); });
  }

  // Dismiss the persistent banner for good: hide it and clear the pending state
  // (plus record the version as dismissed) so neither the banner nor the modal
  // re-surfaces for this version on the next load.
  async function dismissUpdateIndicator() {
    hideUpdateIndicator();
    try {
      const s = (await safeStorageGet(UPDATE_STORAGE_KEY, {})) || {};
      const d = Array.isArray(s.dismissed) ? s.dismissed : [];
      if (s.pendingUpdate && d.indexOf(s.pendingUpdate) === -1) d.push(s.pendingUpdate);
      if (d.length > 12) d.splice(0, d.length - 12);
      await saveUpdateState(Object.assign({}, s, { pendingUpdate: null, pendingRelease: null, dismissed: d }));
    } catch (_) {}
  }

  /* ---- remember last watch-page tab (always on) ----
     YTM always reopens on its default tab; it never restores the tab you were
     last on. This remembers the last tab you selected (Up next / Lyrics /
     Related / ...) in chrome.storage.local and re-selects it on each new video.
     Intentionally NOT a snippet: wants this as general, always-on behaviour
     with no toggle. The tab is matched by label first, then by index, so it
     survives the Lyrics tab mounting a beat after the page settles. */
  const LAST_TAB_KEY = "ytmod_last_watch_tab";

  function isWatchPage() {
    try {
      return /(\/watch([?#]|$)|[?&]v=)/.test(location.href);
    } catch (e) {
      return false;
    }
  }
  function watchTabBar() {
    return (
      document.querySelector("ytmusic-player-page tp-yt-paper-tabs.tab-header-container") ||
      document.querySelector("ytmusic-player-page tp-yt-paper-tabs") ||
      document.querySelector("tp-yt-paper-tabs.tab-header-container") ||
      document.querySelector("tp-yt-paper-tabs")
    );
  }
  function watchTabs() {
    const bar = watchTabBar();
    if (!bar) return null;
    const tabs = Array.from(bar.querySelectorAll("tp-yt-paper-tab"));
    return tabs.length ? { bar, tabs } : null;
  }
  function tabLabel(tab) {
    return (tab.getAttribute("name") || (tab.textContent || "").trim()).toLowerCase();
  }
  function currentVideoId() {
    try {
      const u = new URL(location.href);
      return u.searchParams.get("v") || u.pathname;
    } catch (e) {
      return location.href;
    }
  }

  let rltAppliedFor = null; // video id we've already applied the remembered tab for
  let rltSaveEnabled = false; // only record user changes AFTER we've applied
  let rltPending = null; // remembered identity we still want to apply
  let rltLoading = false; // guards the async storage read

  function rltSelect(tab) {
    try { tab.click(); } catch (e) {}
  }
  function rltApplyRemembered() {
    if (!isWatchPage()) {
      rltAppliedFor = null;
      rltSaveEnabled = false;
      rltPending = null;
      return;
    }
    const found = watchTabs();
    if (!found) return;
    const id = currentVideoId();
    if (rltAppliedFor === id && !rltPending) return;
    if (!rltPending && !rltLoading) {
      rltLoading = true;
      safeStorageGet(LAST_TAB_KEY, null).then((saved) => {
        rltLoading = false;
        if (!saved) {
          rltAppliedFor = id;
          rltSaveEnabled = true;
          return;
        }
        rltPending = saved;
        rltTryApply();
      });
      return;
    }
    rltTryApply();
  }
  function rltTryApply() {
    const found = watchTabs();
    if (!found) return;
    const { tabs } = found;
    const id = currentVideoId();
    let target = null;
    if (rltPending && typeof rltPending === "object") {
      target =
        tabs.find((t) => tabLabel(t) === rltPending.label) ||
        (rltPending.index >= 0 && tabs[rltPending.index] ? tabs[rltPending.index] : null);
    } else if (typeof rltPending === "string") {
      target = tabs.find((t) => tabLabel(t) === rltPending);
    }
    if (!target) {
      // Remembered tab not present yet (e.g. the Lyrics tab mounts after load).
      // Keep pending so navigation / the observer re-applies when it shows, but
      // let the user override in the meantime.
      rltSaveEnabled = true;
      return;
    }
    if (target.classList.contains("iron-selected")) {
      rltPending = null;
      rltAppliedFor = id;
      rltSaveEnabled = true;
      return;
    }
    rltSaveEnabled = false; // suppress the select we are about to trigger
    rltSelect(target);
    rltPending = null;
    rltAppliedFor = id;
    setTimeout(() => { rltSaveEnabled = true; }, 0);
  }
  function rltOnSelect(e) {
    if (!rltSaveEnabled) return;
    const tab = e && e.detail && e.detail.item;
    if (!tab || typeof tab.matches !== "function" || !tab.matches("tp-yt-paper-tab")) return;
    const found = watchTabs();
    if (!found) return;
    const identity = { label: tabLabel(tab), index: found.tabs.indexOf(tab) };
    rltPending = null;
    rltAppliedFor = currentVideoId();
    safeStorageSet({ [LAST_TAB_KEY]: identity });
  }
  /* ---- song view: the tab capsule's geometry ------------------------------
     paper-tabs positions its selection bar with a percentage transform, which
     can draw a line but never a capsule: scaleX turns the corner radius into an
     ellipse. The capsule itself is CSS; it only needs the selected tab's real
     box, published here as two custom properties. Re-measured on every
     selection, resize and player-page rebuild — a couple of layout reads, and
     only while the lever is on. */
  function songTabGeometry() {
    if (!ytPrefs.songTabs) return;
    const strip = watchTabBar();
    if (!strip) return;
    const selected =
      strip.querySelector("tp-yt-paper-tab.iron-selected") ||
      strip.querySelector('tp-yt-paper-tab[aria-selected="true"]');
    // Zero width means the strip is still hidden (mini player, page building).
    if (!selected || !selected.offsetWidth) return;
    strip.style.setProperty("--ym-song-tab-x", selected.offsetLeft + "px");
    strip.style.setProperty("--ym-song-tab-w", selected.offsetWidth + "px");
  }

  function rltBindBar() {
    const bar = watchTabBar();
    if (bar && !bar.__rltBound) {
      bar.addEventListener("iron-select", rltOnSelect);
      // Separate listener: the capsule must follow even the programmatic
      // re-select this module does, which is deliberately not saved.
      bar.addEventListener("iron-select", () => {
        songTabGeometry();
        requestAnimationFrame(songTabGeometry);
      });
      bar.__rltBound = true;
      songTabGeometry();
    }
  }
  function initRememberLastWatchTab() {
    rltBindBar();
    rltApplyRemembered();
    const root = document.querySelector("ytmusic-player-page") || document.body;
    if (root) {
      let obsRaf = 0;
      const obs = new MutationObserver(() => {
        if (obsRaf) return;
        obsRaf = setTimeout(() => {
          obsRaf = 0;
          rltBindBar();
          rltApplyRemembered();
          songTabGeometry();
        }, 250);
      });
      obs.observe(root, { childList: true, subtree: true });
    }
    window.addEventListener("resize", songTabGeometry);
    document.addEventListener("yt-navigate-finish", () => {
      rltAppliedFor = null;
      rltSaveEnabled = false;
      rltPending = null;
      rltApplyRemembered();
      songTabGeometry();
    });
    window.addEventListener("popstate", () => {
      rltAppliedFor = null;
      rltSaveEnabled = false;
      rltPending = null;
      rltApplyRemembered();
    });
  }

  /* ---- song view: the layout switcher -------------------------------------
     The player page is one flex row — #main-panel (cover or video) and
     #side-panel (tabs + the panel under them) — and the four layouts are that
     row's geometry, nothing else. Three of them are classes on <html> (see
     applyYtPrefs); this module is only the control that picks one.

     It is a pill in the empty band above both panels, NOT a fifth tab. Two
     reasons: paper-tabs sizes its labels with `fit-container`, so a foreign
     child inside #tabsContent would be measured into the selection geometry;
     and in "Cover art only" the tab column that would hold it does not exist,
     which would leave the switcher invisible in the one layout it cannot be
     left from. The pill is anchored to ytmusic-player-page (already a
     positioned element, and the parent of both panels), so it survives all
     four. */
  let songLayoutEl = null;
  let songLayoutBtn = null;
  let songLayoutMenu = null;

  // Each layout gets a 22×16 diagram: lyrics as text lines, the picture as a
  // filled block. Drawn rather than described, because the label alone cannot
  // say which side the cover ends up on.
  function songLayoutGlyph(id) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 22 16");
    svg.setAttribute("class", "ym-song-layout-glyph");
    svg.setAttribute("aria-hidden", "true");
    const block = (x, y, w, hgt, cls) => {
      const r = document.createElementNS(NS, "rect");
      r.setAttribute("x", x);
      r.setAttribute("y", y);
      r.setAttribute("width", w);
      r.setAttribute("height", hgt);
      r.setAttribute("rx", "1.5");
      r.setAttribute("class", cls);
      svg.appendChild(r);
    };
    if (id === "split") {
      block(1, 3, 8, 1.8, "ln");
      block(1, 7.1, 8, 1.8, "ln");
      block(1, 11.2, 5.5, 1.8, "ln");
      block(11.5, 2, 9.5, 12, "art");
    } else if (id === "lyrics") {
      block(1, 2.6, 20, 1.8, "ln");
      block(1, 7.1, 20, 1.8, "ln");
      block(1, 11.6, 13.5, 1.8, "ln");
    } else if (id === "art") {
      block(2, 1.5, 18, 13, "art");
    } else {
      block(1, 2, 12, 12, "art");
      block(15.5, 3, 5.5, 1.8, "ln");
      block(15.5, 7.1, 5.5, 1.8, "ln");
      block(15.5, 11.2, 3.5, 1.8, "ln");
    }
    return svg;
  }

  function songLayoutOutside(event) {
    if (songLayoutEl && !songLayoutEl.contains(event.target)) songLayoutOpen(false);
  }

  function songLayoutOnKey(event) {
    if (event.key !== "Escape") return;
    songLayoutOpen(false);
    if (songLayoutBtn) songLayoutBtn.focus();
  }

  function songLayoutOpen(on) {
    if (!songLayoutEl || !songLayoutMenu || !songLayoutBtn) return;
    on = on === true;
    songLayoutMenu.hidden = !on;
    songLayoutBtn.setAttribute("aria-expanded", on ? "true" : "false");
    songLayoutEl.classList.toggle("open", on);
    // Document-level listeners exist only while the menu is open, so the page
    // pays nothing for a control most people open once.
    document.removeEventListener("pointerdown", songLayoutOutside, true);
    document.removeEventListener("keydown", songLayoutOnKey, true);
    if (!on) return;
    document.addEventListener("pointerdown", songLayoutOutside, true);
    document.addEventListener("keydown", songLayoutOnKey, true);
    const current = songLayoutMenu.querySelector('[aria-checked="true"]') ||
      songLayoutMenu.querySelector("[data-layout]");
    if (current && current.focus) current.focus();
  }

  /* ---- motion -------------------------------------------------------------
     A layout change is a hard cut in CSS: a panel goes `display: none`, the
     other takes its place, and `order` swaps instantly — none of those can be
     transitioned. So the transition is split in two beats, and each half is a
     property that CAN be:

       1. the panel that is leaving DISSOLVES first (opacity + blur) while the
          layout is still the old one, so the thing being removed never moves;
       2. the layout is applied, then whatever is visible SHARPENS into place
          from a little blurred + dimmed, which covers the geometry jump.

     A swap where both panels stay (default <-> lyrics-left) has nothing to
     dissolve: the same two panels change places, so they SLIDE past each other
     instead (a FLIP in songLayoutSlideIntoPlace). Nothing fades there — nothing
     is appearing or disappearing. */
  const SONG_LAYOUT_DISSOLVE_MS = 300;
  const SONG_LAYOUT_REBUILD_MS = 220;
  const SONG_LAYOUT_SLIDE_MS = 420;
  const SONG_LAYOUT_ENTER_MS = 520;
  const SONG_LAYOUT_MOTION_CLASSES = [
    "ym-song-panel-dissolve",
    "ym-song-panel-settle",
    "ym-song-panel-enter",
    "ym-song-panel-swap",
  ];

  let songLayoutSwapTimer = 0;
  let songLayoutReleaseFrame = 0;
  let songLayoutEnterTimer = 0;
  let songLayoutCleanupTimer = 0;
  let songLayoutReleaseTimer = 0;

  function songLayoutPanels() {
    const content = $("ytmusic-player-page > .content") || $("#player-page > .content");
    if (!content) return null;
    return {
      main: content.querySelector(":scope > #main-panel"),
      side: content.querySelector(":scope > #side-panel"),
    };
  }

  function songLayoutVisible(panel) {
    return !!panel && getComputedStyle(panel).display !== "none";
  }

  // Cancels an in-flight transition and strips its classes, so a second pick
  // can never inherit half a dissolve or a stale offset.
  function songLayoutStopMotion() {
    if (songLayoutSwapTimer) {
      clearTimeout(songLayoutSwapTimer);
      songLayoutSwapTimer = 0;
    }
    if (songLayoutReleaseFrame && window.cancelAnimationFrame) {
      window.cancelAnimationFrame(songLayoutReleaseFrame);
    }
    songLayoutReleaseFrame = 0;
    if (songLayoutEnterTimer) {
      clearTimeout(songLayoutEnterTimer);
      songLayoutEnterTimer = 0;
    }
    if (songLayoutCleanupTimer) {
      clearTimeout(songLayoutCleanupTimer);
      songLayoutCleanupTimer = 0;
    }
    if (songLayoutReleaseTimer) {
      clearTimeout(songLayoutReleaseTimer);
      songLayoutReleaseTimer = 0;
    }
    const panels = songLayoutPanels();
    if (!panels) return;
    for (const panel of [panels.main, panels.side]) {
      if (!panel) continue;
      panel.classList.remove(...SONG_LAYOUT_MOTION_CLASSES);
      panel.style.removeProperty("transform");
    }
  }

  /* The mirror swap (default <-> lyrics-left) has nothing to dissolve — the
     same two panels change places. `order` cannot be transitioned, so this is
     a FLIP: the layout is applied, each panel is offset back to where it just
     was with a transform, and the transform is released so the stylesheet's
     transition carries it home. Both slide at once, in opposite directions. */
  function songLayoutSlideIntoPlace(moves) {
    const sliding = [];
    for (const move of moves) {
      if (!move.panel) continue;
      const dx = Math.round(move.from.left - move.panel.getBoundingClientRect().left);
      if (Math.abs(dx) < 1) continue;
      move.panel.style.transform = "translateX(" + dx + "px)";
      sliding.push(move.panel);
    }
    if (!sliding.length) return;
    // One layout read so the offset is the position that paints.
    void sliding[0].offsetWidth;
    for (const panel of sliding) panel.classList.add("ym-song-panel-swap");
    const settle = () => {
      for (const panel of sliding) panel.style.removeProperty("transform");
    };
    const cleanup = () => {
      for (const panel of sliding) {
        panel.classList.remove("ym-song-panel-swap");
        panel.style.removeProperty("transform");
      }
    };
    if (window.requestAnimationFrame) {
      songLayoutReleaseFrame = window.requestAnimationFrame(() => {
        songLayoutReleaseFrame = window.requestAnimationFrame(settle);
      });
    } else {
      window.setTimeout(settle, 16);
    }
    // The class holds the transition; it outlives the motion (and is the
    // deadline if the tab never produces frames).
    if (songLayoutCleanupTimer) clearTimeout(songLayoutCleanupTimer);
    songLayoutCleanupTimer = window.setTimeout(() => {
      songLayoutCleanupTimer = 0;
      cleanup();
    }, SONG_LAYOUT_SLIDE_MS + 280);
  }

  // Adds the start state, lets the browser paint it once, then removes it so
  // the base transition carries both panels to their real look. Without the
  // two frames the class is added and removed inside one style recalc and the
  // transition never runs.
  function songLayoutReleaseMotion(panels, className) {
    const list = panels.filter((panel) => panel && songLayoutVisible(panel));
    if (!list.length) return;
    for (const panel of list) panel.classList.add(className);
    const release = () => {
      songLayoutReleaseFrame = 0;
      for (const panel of list) panel.classList.remove(className);
    };
    if (window.requestAnimationFrame) {
      songLayoutReleaseFrame = window.requestAnimationFrame(() => {
        songLayoutReleaseFrame = window.requestAnimationFrame(release);
      });
    } else {
      window.setTimeout(release, 16);
    }
    // A hidden or throttled tab can go a long time without a frame, and these
    // classes hold a half-faded panel on screen — so the release also has a
    // deadline. Removing a class that is already gone is a no-op.
    if (songLayoutReleaseTimer) clearTimeout(songLayoutReleaseTimer);
    songLayoutReleaseTimer = window.setTimeout(() => {
      songLayoutReleaseTimer = 0;
      release();
    }, 700);
  }

  /* A panel that was `display: none` has no previous rendered style, and a
     transition between "not rendered" and "rendered" is exactly the case
     browsers skip — which is why a panel arriving from "cover art only" used to
     snap in with no fade. A keyframe ANIMATION starts on the first frame the
     element is rendered, so the arrival is a real animation, not a transition. */
  function songLayoutPlayEnter(panels) {
    const list = panels.filter((panel) => panel && songLayoutVisible(panel));
    if (!list.length) return;
    for (const panel of list) {
      panel.classList.remove("ym-song-panel-enter");
      // Reflow so a repeat play of the same class restarts instead of being a no-op.
      void panel.offsetWidth;
      panel.classList.add("ym-song-panel-enter");
    }
    if (songLayoutEnterTimer) clearTimeout(songLayoutEnterTimer);
    songLayoutEnterTimer = window.setTimeout(() => {
      songLayoutEnterTimer = 0;
      for (const panel of list) panel.classList.remove("ym-song-panel-enter");
    }, SONG_LAYOUT_ENTER_MS);
  }

  function songLayoutSet(id) {
    const next = songLayoutNormalized(id);
    const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const panels = songLayoutPanels();
    if (ytPrefs.songLayout === next && !songLayoutSwapTimer) {
      syncSongLayoutPicker();
      return;
    }
    songLayoutStopMotion();
    // The pill answers the click immediately; the page follows, and on the
    // animated path it follows once the outgoing panel has dissolved.
    ytPrefs.songLayout = next;
    syncSongLayoutPicker();

    const commit = () => {
      songLayoutSwapTimer = 0;
      applyYtPrefs();
      saveYtPrefs();
      syncSongLayoutPicker();
    };

    if (!panels || !panels.main || !panels.side || reduced) {
      commit();
      return;
    }

    const before = { main: songLayoutVisible(panels.main), side: songLayoutVisible(panels.side) };
    // What the next layout shows. "lyrics only" keeps the tab column and drops
    // the cover; "cover art only" is the mirror of that; the other two show both.
    const after = { main: next !== "lyrics", side: next !== "art" };
    const leaving = [];
    const arriving = [];
    const moved = [];
    for (const key of ["main", "side"]) {
      if (before[key] && !after[key]) leaving.push(panels[key]);
      else if (!before[key] && after[key]) arriving.push(panels[key]);
      else if (before[key] && after[key]) moved.push(panels[key]);
    }

    if (leaving.length) {
      // One beat: the panel that is going dissolves in the layout it still
      // belongs to, so it never has to move anywhere first.
      for (const panel of leaving) panel.classList.add("ym-song-panel-dissolve");
      songLayoutSwapTimer = window.setTimeout(() => {
        commit();
        for (const panel of leaving) panel.classList.remove("ym-song-panel-dissolve");
        // The survivor only changed geometry (a column that widens, a column
        // that slides over): it sharpens back rather than sliding, because a
        // width cannot be transitioned. A panel that was hidden ARRIVES.
        songLayoutReleaseMotion(moved, "ym-song-panel-settle");
        songLayoutPlayEnter(arriving);
      }, SONG_LAYOUT_DISSOLVE_MS);
      return;
    }

    if (arriving.length) {
      // Nothing leaves, but the arrangement changes shape (one panel has to
      // appear and the other grows or shrinks by hundreds of pixels). The
      // survivors dip for a beat, the layout swaps while they are soft, and
      // the new panel animates in — the alternative is a hard width jump.
      for (const panel of moved) panel.classList.add("ym-song-panel-settle");
      songLayoutSwapTimer = window.setTimeout(() => {
        commit();
        for (const panel of moved) panel.classList.remove("ym-song-panel-settle");
        songLayoutPlayEnter(arriving);
      }, SONG_LAYOUT_REBUILD_MS);
      return;
    }

    // Both panels stay and only change places: nothing fades, they slide.
    const beforeRects = {
      main: panels.main.getBoundingClientRect(),
      side: panels.side.getBoundingClientRect(),
    };
    commit();
    songLayoutSlideIntoPlace(moved.map((panel) => ({
      panel,
      from: beforeRects[panel === panels.main ? "main" : "side"],
    })));
  }

  /* The pill belongs to the tab strip, so it sits at that strip's right edge
     rather than the page's. In "lyrics only" the column is narrower than the
     page and centred — a page-anchored pill would float hundreds of pixels away
     from the tabs it opens. With no strip on screen ("cover art only") the
     stylesheet's page-padding default is the fallback, which is where the pill
     already sits in the two-column layouts. */
  function syncSongLayoutAnchor() {
    if (!songLayoutEl) return;
    const page = songLayoutEl.parentElement;
    const strip = $("ytmusic-player-page #side-panel > tp-yt-paper-tabs");
    if (!page || !strip || !strip.offsetWidth) {
      songLayoutEl.style.removeProperty("right");
      return;
    }
    const pageBox = page.getBoundingClientRect();
    const stripBox = strip.getBoundingClientRect();
    songLayoutEl.style.right = Math.max(0, Math.round(pageBox.right - stripBox.right)) + "px";
  }

  function syncSongLayoutPicker() {
    if (!songLayoutEl) return;
    const active = songLayoutNormalized(ytPrefs.songLayout);
    const entry = SONG_LAYOUTS.find((layout) => layout.id === active) || SONG_LAYOUTS[0];
    const name = songLayoutBtn.querySelector(".ym-song-layout-name");
    if (name) name.textContent = entry.label;
    const slot = songLayoutBtn.querySelector(".ym-song-layout-glyph-slot");
    if (slot) {
      slot.textContent = "";
      slot.appendChild(songLayoutGlyph(active));
    }
    for (const item of Array.from(songLayoutMenu.querySelectorAll("[data-layout]"))) {
      item.setAttribute("aria-checked", item.getAttribute("data-layout") === active ? "true" : "false");
    }
    songLayoutBtn.setAttribute("aria-label", "Song view layout: " + entry.label);
    syncSongLayoutAnchor();
  }

  function buildSongLayoutPicker() {
    songLayoutBtn = h("button", {
      class: "ym-song-layout-btn",
      type: "button",
      "aria-haspopup": "true",
      "aria-expanded": "false",
      title: "Song view layout",
    });
    songLayoutBtn.appendChild(h("span", { class: "ym-song-layout-glyph-slot" }));
    songLayoutBtn.appendChild(h("span", { class: "ym-song-layout-name" }));
    const chevron = svgIcon(ICON_CHEVRON);
    chevron.setAttribute("class", "ym-song-layout-chev");
    songLayoutBtn.appendChild(chevron);

    songLayoutMenu = h("div", { class: "ym-song-layout-menu", role: "menu", hidden: "" });
    for (const layout of SONG_LAYOUTS) {
      const item = h("button", {
        class: "ym-song-layout-item",
        type: "button",
        role: "menuitemradio",
        "aria-checked": "false",
        "data-layout": layout.id,
      });
      item.appendChild(songLayoutGlyph(layout.id));
      item.appendChild(h("span", { class: "ym-song-layout-text" },
        h("span", { class: "ym-song-layout-item-label", text: layout.label }),
        h("span", { class: "ym-song-layout-item-hint", text: layout.hint })
      ));
      item.addEventListener("click", () => {
        songLayoutSet(layout.id);
        songLayoutOpen(false);
        if (songLayoutBtn) songLayoutBtn.focus();
      });
      songLayoutMenu.appendChild(item);
    }

    songLayoutEl = h("div", { class: "ym-song-layout" }, songLayoutBtn, songLayoutMenu);
    songLayoutBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      songLayoutOpen(songLayoutMenu.hidden);
    });
    return songLayoutEl;
  }

  // Mounted on every player-page rebuild, and cheap when it is already there:
  // a connected parent element short-circuits before touching the DOM.
  function ensureSongLayoutPicker() {
    if (!isWatchPage()) return;
    const page = $("#player-page") || $("ytmusic-player-page");
    if (!page) return;
    if (!songLayoutEl) {
      buildSongLayoutPicker();
      syncSongLayoutPicker();
    }
    if (songLayoutEl.parentElement !== page) page.appendChild(songLayoutEl);
    // The strip moves when the layout does (and on resize), so the anchor is
    // re-measured here as well as on a pick.
    syncSongLayoutAnchor();
  }

  function initSongLayoutPicker() {
    ensureSongLayoutPicker();
    const root = $("ytmusic-player-page") || document.body;
    let raf = 0;
    new MutationObserver(() => {
      if (raf) return;
      raf = window.setTimeout(() => {
        raf = 0;
        ensureSongLayoutPicker();
      }, 250);
    }).observe(root, { childList: true, subtree: true });
    window.addEventListener("resize", ensureSongLayoutPicker);
    document.addEventListener("yt-navigate-finish", () => {
      ensureSongLayoutPicker();
      syncSongLayoutPicker();
    });
  }

  /* ---- boot ---- */
  /* ---- current artwork as a custom property -------------------------------
     A theme cannot read an <img> src from CSS, so the cover URL is published as
     --ym-art on the root element and a theme turns it into a backdrop:
         background-image: var(--ym-art)
     The selector chain above runs on every observed mutation; the property is
     written only when the URL actually changes, so a settled track writes
     nothing at all.
     Aurora Bloom paints its own canvas backdrop and ignores it, so the property
     is inert until a theme asks for it. */
  let publishedArtUrl = "";
  function publishArtUrl() {
    const img =
      document.querySelector("ytmusic-miniplayer img.ytmusicTrackInfoThumbnail") ||
      document.querySelector("ytmusic-miniplayer img") ||
      document.querySelector("ytmusic-player-bar img.image") ||
      document.querySelector("ytmusic-player-bar img") ||
      document.querySelector("ytmusic-player-page #song-image img") ||
      document.querySelector("#song-image img") ||
      document.querySelector("ytmusic-player-page img");
    const src = (img && (img.currentSrc || img.src)) || "";
    if (!src || src === publishedArtUrl) return;
    publishedArtUrl = src;
    document.documentElement.style.setProperty("--ym-art", 'url("' + src + '")');
  }

  /* ---- start with the guide collapsed -------------------------------------
     YouTube Music restores its own guide preference on load, and an expanded
     guide is 240px of Home/Explore eating the page for the whole session. When
     the EXPANDED guide is what rendered, click YTM's own toggle instead of
     hiding nodes: the click runs through the component, so its internal model,
     the page offsets and the button's aria-expanded stay in agreement, and the
     animation still plays.

     This runs ONCE per page load and stops as soon as the state is right, so
     expanding the guide by hand later in the session is respected. Polling is
     needed because the guide renders after the player does; 12 tries is about
     five seconds, after which the layout is settled either way. */
  function startGuideCollapsed() {
    let tries = 0;
    const timer = setInterval(() => {
      tries++;
      const expanded = document.querySelector("#guide-wrapper");
      const mini = document.querySelector("#mini-guide");
      const isExpanded =
        expanded &&
        expanded.offsetWidth > 100 &&
        getComputedStyle(expanded).visibility !== "hidden";
      if (isExpanded) {
        const button =
          document.querySelector("ytmusic-nav-bar #guide-button") ||
          document.querySelector("#guide-button");
        if (button && typeof button.click === "function") {
          button.click();
          clearInterval(timer);
          console.debug("[YTMod] guide collapsed on load");
          return;
        }
      } else if (mini && mini.offsetWidth > 0) {
        clearInterval(timer); // already collapsed, nothing to do
        return;
      }
      if (tries >= 12) clearInterval(timer);
    }, 400);
  }
  async function boot() {
    injectPublicAPI(); // expose window.YTMod (page world) before any JS extension loads
    // Keep --ym-art current. The src swap fires on the existing node for most
    // track changes, but YTM replaces the node itself on some navigations, so
    // both childList and src attributes are observed.
    try {
      const artObserver = new MutationObserver(publishArtUrl);
      artObserver.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["src"],
      });
    } catch (_) {}
    publishArtUrl();
    startGuideCollapsed();
    // The stored value can still turn them off; this early start is only so the
    // default (on) paints without waiting for storage.
    if (ytPrefs.customIcons) ytStartPlayerIcons();
    await window.AURORA_ADDONS.seedDefaults();
    const reg = await getReg();
    let registryChanged = false;
    for (const removedId of ["ytmod-rose", "ytmod-compact"]) {
      if (reg[removedId]) {
        delete reg[removedId];
        registryChanged = true;
      }
    }
    // Generic sweep for every OTHER row the catalog no longer knows. Deleting an
    // add-on from AVAILABLE (as the discord-presence attempt was) leaves its
    // installed record behind: applyExtension() bails on an unknown id so nothing
    // loads, the marketplace has no card to uninstall it from, and every count
    // (home "installed", the popup's add-on line) keeps including a phantom that
    // shows up as a bare id. Its settings and background go with it, exactly as a
    // real uninstall would.
    for (const id of Object.keys(reg)) {
      if (findAvail(id)) continue;
      delete reg[id];
      registryChanged = true;
      try { await removeExtensionSettings(id); } catch (_) {}
      try { await bgDel(id); } catch (_) {}
      console.debug("[YTMod] dropped orphaned add-on record:", id);
    }
    if (registryChanged) await setReg(reg);
    // BEFORE the add-ons mount: a Low mode that suspends one of them must not
    // start it first and tear it down a tick later. Same read the Settings page
    // uses, and it is memoised, so this costs nothing.
    await applyPerformanceRestrictions(await loadPerformanceMode());
    // Re-read: the governor writes the registry when it switches an add-on off,
    // and mounting from the pre-governor copy would start it anyway.
    const bootReg = await getReg();
    for (const id in bootReg) if (bootReg[id].enabled) applyExtension(id, true);

    await loadPerformanceMode();

    await loadYtPrefs();

    runUpdateCheck();

    // Always-on personalisation: reopen the watch-page tab you last used.
    initRememberLastWatchTab();
    // Always-on, too: the layout of the player page, from a pill beside the tabs.
    initSongLayoutPicker();

    alLog("booted v" + (runningVersion() || "unknown"));
  }

  if (document.readyState === "complete" || document.readyState === "interactive") setTimeout(boot, 600);
  else window.addEventListener("load", () => setTimeout(boot, 600));
})();
