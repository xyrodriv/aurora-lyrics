(() => {
  "use strict";
  // Shared between YouTube Music and the extension popup.
  function mountUpdate({ version, installed, logo, embedded, readNotes, apply, dismiss }) {
    const host = document.createElement("div");
    host.id = "aurora-update-notice";
    const root = host.attachShadow({ mode: "closed" });
    const el = (tag, text, cls) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      if (cls) node.className = cls;
      return node;
    };
    const style = el(
      "style",
      `
    :host {all:initial;position:fixed;bottom:max(94px,calc(var(--ytmusic-player-bar-height,72px) + 16px));left:16px;
      z-index:2147483601;width:min(374px,calc(100vw - 32px));color:white;display:block;
      font:550 14px/1.4 Satoshi,system-ui,sans-serif;color-scheme:dark}
    :host([data-popup]) {top:58px;bottom:auto;left:16px;width:calc(100vw - 32px)}
    * {box-sizing:border-box}
    section {border-radius:20px;overflow:hidden;background:#17171e;box-shadow:0 12px 40px #0005,0 2px 8px #0002;
      transform-origin:bottom right;transition:opacity .23s,transform .34s cubic-bezier(.2,.8,.22,1)}
    .hidden {opacity:0;transform:translateY(12px) scale(.96);pointer-events:none}
    header {display:flex;align-items:center;padding:16px 16px 14px;gap:9px;
      background:radial-gradient(ellipse at 8% 0,#95203e77,transparent 76%),linear-gradient(115deg,#311724,#1c1923)}
    img {height:37px;width:37px;border-radius:11px;flex:none}
    button {border:0;background:none;font:inherit;color:inherit;cursor:pointer;padding:0;transition:background .2s,color .2s,transform .2s}
    button:focus-visible {outline:2px solid #ff8cab;outline-offset:2px}
    button:active {transform:scale(.97)}
    .summary {display:flex;gap:12px;flex:1;text-align:left;align-items:center}
    strong {display:block;font-size:16px;letter-spacing:-.035em;font-weight:800}
    small {display:flex;align-items:center;gap:6px;font-size:12px;color:#ffc0d1;margin-top:2px;font-weight:650}
    small:after {content:"";width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);transition:transform .28s}
    [aria-expanded=true] small:after {transform:rotate(225deg)}
    .close {width:27px;height:27px;border-radius:50%;font-size:20px;color:#d9cfd6;background:#ffffff0c}
    .close:hover,.later:hover {background:#ffffff18;color:#fff}
    .fold {display:grid;grid-template-rows:0fr;transition:grid-template-rows .4s cubic-bezier(.22,.78,.2,1)}
    .fold.open {grid-template-rows:1fr}
    .clip {min-height:0;overflow:hidden}
    article {padding:16px 19px 6px;max-height:min(320px,calc(100dvh - 302px));overflow:auto;overscroll-behavior:contain;
      scrollbar-width:thin;scrollbar-color:#ffffff35 transparent;transform:translateY(-9px);opacity:0;transition:opacity .2s,transform .32s}
    .open article {transform:none;opacity:1}
    .shade {position:fixed;inset:0;z-index:-1;background:#07070b99;transition:opacity .22s}
    .shade.leaving {opacity:0}
    :host([data-popup]) article {max-height:min(184px,calc(100vh - 226px))}
    h2 {font-size:21px;line-height:1.14;letter-spacing:-.04em;margin:0 0 12px}
    h3 {font-size:13px;font-weight:800;color:#ff93ae;margin:14px 0 6px}
    ul {padding-left:16px;margin:0}
    li {white-space:pre-line;margin-bottom:9px;color:#d6d5dd;font-size:13px;overflow-wrap:anywhere}
    li::marker {color:#ee6589}
    b {color:white}
    footer {display:flex;padding:12px 15px 14px;gap:10px}
    footer button {padding:9px 14px;border-radius:24px;font-weight:750;font-size:13px}
    .apply {flex:1;background:#fff;color:#17151b}
    .apply:hover {background:#ffdae6}
    .later {flex:.45;color:#e3dce4;background:#ffffff0b}
    p {margin:0;padding:0 16px 13px;font-size:12px;color:#d3c4cd}
    p:empty {display:none}
    @media(prefers-reduced-motion:reduce){* {transition:none!important}}
    :host(:not([data-popup])) {width:min(310px,calc(100vw - 32px))}
    :host(:not([data-popup])) section {transform-origin:bottom left;border-radius:16px}
    :host(:not([data-popup])) header {padding:11px 12px;gap:6px}
    :host(:not([data-popup])) img {width:31px;height:31px;border-radius:9px}
    :host(:not([data-popup])) .summary {gap:9px}
    :host(:not([data-popup])) strong {font-size:14px}
    :host(:not([data-popup])) small {font-size:11.5px}
    :host(:not([data-popup])) footer {gap:8px;padding:9px 12px 11px}
    :host(:not([data-popup])) footer button {padding:7px 9px;font-size:12px}
    :host(:not([data-popup])) article {padding:14px 15px 4px;max-height:min(265px,calc(100dvh - 232px))}
    :host(:not([data-popup])) h2 {font-size:19px}
  `,
    );
    const card = el("section", "", "hidden");
    card.setAttribute("aria-label", "Aurora Lyrics update");
    const header = el("header");
    const summary = el("button", "", "summary");
    summary.setAttribute("aria-expanded", "false");
    summary.setAttribute("aria-controls", "release");
    const img = el("img");
    img.src = logo;
    img.alt = "";
    const label = el("span");
    const hint = el("small");
    label.append(el("strong", installed ? "Aurora Lyrics updated" : "Aurora Lyrics update ready"), hint);
    summary.append(img, label);
    const close = el("button", "×", "close");
    close.setAttribute("aria-label", "Dismiss");
    header.append(summary, close);
    const fold = el("div", "", "fold");
    fold.id = "release";
    fold.inert = true;
    const clip = el("div", "", "clip");
    const article = el("article");
    article.tabIndex = 0;
    clip.append(article);
    fold.append(clip);
    const foot = el("footer");
    const later = el("button", "Later", "later");
    const action = el("button", embedded ? "Update now" : "Update & refresh", "apply");
    const status = el("p");
    status.setAttribute("role", "status");
    if (!installed) foot.append(later, action);
    card.append(header, fold);
    if (!installed) card.append(foot);
    card.append(status);
    root.append(style, card);
    const describe = () => {
      hint.textContent = "v" + version + "  ·  " + (fold.inert ? "What’s new" : "Hide changes");
    };
    describe();
    let loaded = false;
    let loading = false;
    async function showNotes() {
      if (loading) return;
      loading = true;
      article.textContent = "Loading changes…";
      const release = await readNotes().catch(() => null);
      loading = false;
      const before = article.offsetHeight;
      article.replaceChildren();
      if (!release) {
        article.textContent =
          "Release notes aren’t available yet. See What’s new in the popup after updating.";
        return;
      }
      article.append(el("h2", release.title || "What’s new"));
      for (const [key, title] of [
        ["features", "New"],
        ["improvements", "Improvements"],
        ["fixes", "Fixes"],
      ]) {
        if (!Array.isArray(release[key]) || !release[key].length) continue;
        const list = el("ul");
        for (const item of release[key]) {
          const li = el("li");
          const text = typeof item === "string" ? item : item?.text || item?.title;
          if (typeof text !== "string") continue;
          for (const [i, part] of text
            .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
            .split("**")
            .entries())
            li.append(i % 2 ? el("b", part) : document.createTextNode(part));
          list.append(li);
        }
        if (list.childElementCount) article.append(el("h3", title), list);
      }
      loaded = true;
      if (!fold.inert && !matchMedia("(prefers-reduced-motion: reduce)").matches)
        article.animate([{ height: before + "px" }, { height: article.offsetHeight + "px" }], {
          duration: 290,
          easing: "cubic-bezier(.22,.78,.2,1)",
        });
    }
    function toggle() {
      const open = fold.classList.toggle("open");
      fold.inert = !open;
      summary.setAttribute("aria-expanded", String(open));
      describe();
      if (open && !loaded) showNotes();
    }
    summary.onclick = toggle;
    let watch;
    if (!embedded) {
      const fit = () => {
        const bar = document.querySelector("ytmusic-player-bar");
        const h = bar ? innerHeight - bar.getBoundingClientRect().top : 0;
        host.style.bottom = Math.min(Math.max(24, h + 14), Math.max(16, innerHeight - 160)) + "px";
      };
      fit();
      watch = new ResizeObserver(fit);
      const bar = document.querySelector("ytmusic-player-bar");
      if (bar) watch.observe(bar);
      watch.observe(document.documentElement);
    }
    const shade = el("div", "", "shade leaving");
    function remove() {
      watch?.disconnect();
      shade.classList.add("leaving");
      if (embedded) {
        document.querySelector(".shell").inert = false;
        document.querySelector(".store-update")?.focus();
      }
      card.classList.add("hidden");
      host.inert = true;
      setTimeout(() => host.remove(), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300);
    }
    function hide() {
      remove();
      dismiss();
    }
    later.onclick = close.onclick = hide;
    root.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        if (fold.inert) hide();
        else {
          toggle();
          summary.focus();
        }
      }
    });
    action.onclick = async (e) => {
      if (!e.isTrusted || action.disabled) return;
      if (!embedded && !chrome.runtime?.id) {
        location.reload();
        return;
      }
      action.disabled = true;
      action.textContent = "Updating…";
      try {
        if (!(await apply())) throw Error();
        status.textContent = "Finishing the update…";
      } catch {
        action.textContent = "Update unavailable";
        status.textContent = "Reopen Aurora Lyrics to check the installed version.";
      }
    };
    if (embedded) {
      host.dataset.popup = "";
      root.prepend(shade);
      shade.onclick = hide;
      document.querySelector(".shell").inert = true;
      document.body.append(host);
      requestAnimationFrame(() => {
        shade.classList.remove("leaving");
        summary.focus();
      });
    } else document.body.append(host);
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.remove("hidden")));
    return { remove, toggle, expanded: () => !fold.inert };
  }
  const STORE = "aurora_store_update";
  const INSTALLED = "aurora_update_installed";
  const embedded = location.protocol.endsWith("-extension:");
  const version = chrome.runtime.getManifest().version;
  const send = (action, data = {}) =>
    chrome.runtime.sendMessage({ type: "aurora-store-update", action, ...data });
  let card, badge, showing;
  function playback() {
    const media = document.querySelector("ytmusic-player video, #movie_player video");
    if (!media || !media.readyState || document.querySelector(".ad-showing")) return {};
    return {
      videoId: new URL(location.href).searchParams.get("v"),
      time: media.currentTime,
      paused: media.paused,
    };
  }
  async function resume() {
    const saved = await send("resume");
    if (!saved) return;
    for (let i = 0; i < 40; i++) {
      if (new URL(location.href).searchParams.get("v") !== saved.videoId) return;
      const media = document.querySelector("ytmusic-player video, #movie_player video");
      if (
        media?.readyState >= 2 &&
        Number.isFinite(media.duration) &&
        !document.querySelector(".ad-showing")
      ) {
        if (media.currentTime < 5 && saved.time < media.duration) media.currentTime = saved.time;
        if (saved.paused) media.pause();
        else if (media.paused) await media.play().catch(() => {});
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  async function notesFor(target, installed) {
    const url = installed
      ? chrome.runtime.getURL("changelog.json")
      : "https://raw.githubusercontent.com/xyrodriv/aurora-lyrics/main/changelog.json";
    const res = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.releases?.find((r) => r?.version === target);
  }
  function render(ready, installed) {
    const target = ready?.from === version ? ready.version : null;
    const updated = !target && installed === version && !embedded;
    const key = target && (embedded || !ready.dismissed) ? target : updated ? version : "";
    if (showing === key) return;
    showing = key;
    card?.remove();
    card = null;
    badge?.remove();
    if (!key) return;
    function open() {
      if (card) {
        card.remove();
        card = null;
        return;
      }
      card = mountUpdate({
        version: key,
        installed: updated,
        logo: chrome.runtime.getURL("icons/icon128.png"),
        embedded,
        readNotes: () => notesFor(key, updated),
        dismiss: () => {
          card = null;
          if (chrome.runtime?.id) {
            if (updated) chrome.storage.local.remove(INSTALLED);
            else send("later", { version: key }).catch(() => {});
          }
        },
        apply: () => send("apply", { version: key, ...(embedded ? {} : playback()) }),
      });
      if (embedded) card.toggle();
    }
    if (embedded) {
      badge = document.createElement("button");
      badge.type = "button";
      badge.className = "store-update";
      badge.textContent = "Update";
      badge.title = "Aurora Lyrics v" + key + " is ready";
      badge.onclick = open;
      document.querySelector(".head .ver").after(badge);
    } else {
      open();
      if (updated)
        setTimeout(() => {
          if (showing === key && !card?.expanded() && chrome.runtime?.id)
            chrome.storage.local.remove(INSTALLED);
        }, 60000);
    }
  }
  function sync() {
    chrome.storage.local
      .get([STORE, INSTALLED])
      .then((data) => render(data[STORE], data[INSTALLED]))
      .catch(() => {});
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes[STORE] || changes[INSTALLED])) sync();
  });
  sync();
  if (!embedded && location.pathname === "/watch") resume().catch(() => {});
})();
