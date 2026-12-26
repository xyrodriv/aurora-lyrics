/* Minimal JSON POST proxy for reports and feedback.
 *
 * Why this exists: in MV3 a content script makes requests "on
 * behalf of the page origin", so it is bound by the page's CORS policy. Most
 * APIs we use send `Access-Control-Allow-Origin: *` (LRCLIB, Unison,
 * services) and work directly from the content script, so they need no
 * worker at all.
 *
 * A worker runs on the EXTENSION origin and carries host_permissions, so it is
 * not subject to the page's CORS policy - which is why the one endpoint that
 * needs a POST with a JSON body goes through here.
 *
 * The general JSON-fetch proxy that used to sit beside this was built for
 * api.deezer.com, which sent no Allow-Origin header. That host permission is
 * gone, so the proxy went with it: this worker can now only
 * reach the reporting endpoint, by host AND path.
 */

// Both hosts while old content scripts drain: the new API domain and the
// workers.dev address that installed builds still call.
const REPORT_HOSTS = new Set(["api.aurora-lyrics.com", "aurora-community-api.mitsyonsp.workers.dev"]);
const REPORT_PATH = "/v1/reports";
const REPORT_BODY_MAX = 8 * 1024;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false;
  if (message.type !== "ym-post-report") return false;

  // Reports and feedback: POST JSON to the ONE reporting endpoint, allow-listed
  // by host AND path so this proxy can never be pointed anywhere else. The
  // Discord token lives on the server; the extension never holds it.
  let url;
  try {
    url = new URL(String(message.url || ""));
  } catch (_) {
    sendResponse({ ok: false, status: 0 });
    return false;
  }
  const body = typeof message.body === "string" ? message.body : "";
  if (
    url.protocol !== "https:" ||
    !REPORT_HOSTS.has(url.hostname) ||
    url.pathname !== REPORT_PATH ||
    !body ||
    body.length > REPORT_BODY_MAX
  ) {
    sendResponse({ ok: false, status: 0 });
    return false;
  }
  fetch(url.href, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  })
    .then(async (response) => {
      let data = null;
      try {
        data = await response.json();
      } catch (_) {
        data = null;
      }
      sendResponse({ ok: response.ok, status: response.status, data });
    })
    .catch(() => sendResponse({ ok: false, status: 0 }));

  // Keep the message channel open for the async response.
  return true;
});

// Only Chrome can mark a package as ready. Remote release notes have no
// authority over installation. Keep the ready state across worker suspension.
const READY = "aurora_store_update";
const REFRESH = "aurora_update_refresh";
const INSTALLED = "aurora_update_installed";
const currentVersion = chrome.runtime.getManifest().version;
const musicOrigin = "https://music.youtube.com";
const local = chrome.storage.local;

function updateBadge(ready) {
  if (!chrome.action?.setBadgeText) return;
  chrome.action.setBadgeBackgroundColor({ color: "#e01040" });
  chrome.action.setBadgeText({ text: ready ? "•" : "" });
}
chrome.runtime.onUpdateAvailable?.addListener(async ({ version }) => {
  if (!version || version === currentVersion) return;
  const previous = (await local.get(READY))[READY];
  if (previous?.version !== version || previous.from !== currentVersion) {
    await local.set({ [READY]: { from: currentVersion, version } });
  }
  updateBadge(true);
});

// runtime.reload tears down the old worker. Only the newly installed build
// can consume this short-lived, user-initiated refresh request.
chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  const ticket = (await local.get(REFRESH))[REFRESH];
  await local.remove([READY, REFRESH, "ytmod_update_state", INSTALLED]);
  updateBadge(false);
  // Only a first install gets the welcome page. The popup can open it again.
  if (reason === "install") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("src/popup/welcome.html") });
    return;
  }
  if (reason !== "update" || !previousVersion || previousVersion === currentVersion) return;
  await local.set({ [INSTALLED]: currentVersion });
  if (
    !ticket ||
    ticket.version !== currentVersion ||
    ticket.from !== previousVersion ||
    Date.now() - ticket.created > 30000 ||
    !Number.isInteger(ticket.tabId)
  )
    return;
  try {
    const tab = await chrome.tabs.get(ticket.tabId);
    if (!tab.url || new URL(tab.url).origin !== musicOrigin || tab.url !== ticket.url || tab.pendingUrl)
      return;
    if (ticket.playback && chrome.storage.session) {
      await chrome.storage.session.set({
        auroraResume: { ...ticket.playback, tabId: tab.id, created: Date.now() },
      });
    }
    await chrome.tabs.reload(tab.id);
  } catch {
    /* The listener may have closed the tab. */
  }
});

// A manual check is only initiated from extension UI. Both pages share one
// in-flight request. onUpdateAvailable alone marks a package as installable.
let checking;
async function checkStore() {
  if (!chrome.runtime.requestUpdateCheck) return { status: "unsupported" };
  if ((await chrome.management?.getSelf?.())?.installType === "development") return { status: "development" };
  const ready = (await local.get(READY))[READY];
  if (ready?.from === currentVersion) return { status: "update_available" };
  return chrome.runtime.requestUpdateCheck();
}

let applying = false;
async function handleUpdate(message, sender) {
  const music = sender.frameId === 0 && sender.tab && new URL(sender.url).origin === musicOrigin;
  const popup =
    sender.url?.split("#")[0] === chrome.runtime.getURL("src/popup/popup.html") ||
    sender.url?.split("#")[0] === chrome.runtime.getURL("src/popup/marketplace.html");
  if (sender.id !== chrome.runtime.id || (!music && !popup)) return false;
  if (message.action === "check" && popup) {
    if (!checking)
      checking = checkStore().finally(() => {
        checking = null;
      });
    return checking;
  }
  if (message.action === "resume") {
    if (!music || !chrome.storage.session) return null;
    const { auroraResume } = await chrome.storage.session.get("auroraResume");
    if (auroraResume?.tabId !== sender.tab.id) return null;
    await chrome.storage.session.remove("auroraResume");
    return Date.now() - auroraResume.created < 30000 ? auroraResume : null;
  }
  const ready = (await local.get(READY))[READY];
  if (!ready || ready.from !== currentVersion || ready.version !== message.version || applying) return false;
  if (message.action === "later") {
    await local.set({ [READY]: { ...ready, dismissed: true } });
    return true;
  }
  if (message.action !== "apply") return false;
  applying = true;
  try {
    if (music) {
      const tab = await chrome.tabs.get(sender.tab.id);
      if (!tab.url || new URL(tab.url).origin !== musicOrigin || tab.pendingUrl) return false;
      const url = new URL(tab.url);
      const videoId = url.searchParams.get("v");
      const playback =
        url.pathname === "/watch" &&
        videoId &&
        videoId === message.videoId &&
        Number.isFinite(message.time) &&
        message.time >= 0
          ? { videoId, time: message.time, paused: !!message.paused }
          : null;
      await local.set({
        [REFRESH]: {
          from: currentVersion,
          version: ready.version,
          tabId: tab.id,
          url: tab.url,
          created: Date.now(),
          playback,
        },
      });
    } else await local.remove(REFRESH);
    return true;
  } finally {
    applying = false;
  }
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "aurora-store-update") return false;
  handleUpdate(message, sender)
    .then((result) => {
      reply(result);
      if (message.action === "apply" && result === true) chrome.runtime.reload();
    })
    .catch(() => reply(false));
  return true;
});
