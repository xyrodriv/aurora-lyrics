// Artist Profiles owns only the active browse page. YouTube Music retains
// inactive pages and recycles their elements across client-side navigation.
(() => {
  "use strict";
  const script = document.currentScript;
  const abort = new AbortController();
  const { signal } = abort;
  let page, header, frame, retry, settle, attempts = 0;

  function markScroller() {
    let scroller = page;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    scroller ||= document.documentElement;
    if (scroller.hasAttribute("data-ap-scroll")) return;
    unmarkScroller();
    scroller.setAttribute("data-ap-scroll", "");
  }

  function unmarkScroller() {
    document.querySelectorAll("[data-ap-scroll]").forEach(el => el.removeAttribute("data-ap-scroll"));
  }

  function clear() {
    unmarkScroller();
    resize.disconnect();
    changes.disconnect();
    if (page) {
      delete page.dataset.auroraArtist;
      page.style.removeProperty("--ap-inset");
      page.style.removeProperty("--ap-width");
      page.querySelectorAll("[data-ap-bio]").forEach(el => delete el.dataset.apBio);
    }
    page = header = null;
  }

  function measure() {
    if (!page) return;
    const content = header.querySelector(".content-container");
    const shelf = page.querySelector("ytmusic-shelf-renderer,ytmusic-carousel-shelf-renderer");
    if (!content || !shelf?.parentElement) return;
    const bounds = content.getBoundingClientRect();
    const area = shelf.parentElement.getBoundingClientRect();
    const inset = Math.max(0, bounds.left - area.left);
    const width = Math.min(bounds.width, area.width - inset);
    if (width > 0) {
      page.style.setProperty("--ap-inset", inset + "px");
      page.style.setProperty("--ap-width", width + "px");
    }
  }

  function updateBio() {
    const bio = header.querySelector("#description");
    if (!bio) return;
    const [first, wiki, license, cc] = bio.children;
    // Only compact the known YouTube Wikipedia footer. Preserve all original
    // links, translated descriptions and artist-authored text.
    const intro = first?.textContent.match(/^([\s\S]+)\n\nFrom Wikipedia \($/);
    if (intro && bio.children.length === 5 && wiki?.matches("a") && cc?.matches("a") &&
        wiki.textContent.includes("wikipedia.org/") && cc.textContent.includes("creativecommons.org/") &&
        license.textContent.includes("CC-BY-SA 3.0")) {
      bio.dataset.apBio = intro[1].trim();
    } else delete bio.dataset.apBio;
  }

  const resize = new ResizeObserver(() => {
    if (header && (!header.isConnected || !header.offsetWidth)) schedule();
    else measure();
  });
  const changes = new MutationObserver(() => {
    if (!header?.isConnected) schedule();
    else { updateBio(); measure(); }
  });
  function update() {
    frame = 0;
    if (!script.isConnected) return dispose();
    if (!/^\/(?:@[^/]+|(?:channel|browse)\/UC[\w-]{22})\/?$/.test(location.pathname)) return clear();
    const next = [...document.querySelectorAll("ytmusic-immersive-header-renderer")]
      .find(el => el.offsetWidth && el.querySelector("ytmusic-fullbleed-thumbnail-renderer img") && el.querySelector("h1 .title"));
    const parent = next?.closest("ytmusic-browse-response");
    if (!parent) {
      clear();
      if (++attempts < 30) retry = setTimeout(schedule, 300);
      return;
    }
    if (next !== header || page !== parent) {
      clear();
      header = next;
      page = parent;
      resize.observe(page);
      resize.observe(header);
      changes.observe(header, { childList: true, subtree: true, characterData: true });
      changes.observe(header.parentElement, { childList: true });
    }
    page.dataset.auroraArtist = location.pathname;
    markScroller();
    updateBio();
    measure();
    if (!page.querySelector("ytmusic-shelf-renderer,ytmusic-carousel-shelf-renderer") && ++attempts < 30)
      retry = setTimeout(schedule, 300);
  }
  function schedule() {
    clearTimeout(retry);
    if (!frame) frame = requestAnimationFrame(update);
  }
  function reset() {
    attempts = 0;
    clearTimeout(retry);
    clearTimeout(settle);
    cancelAnimationFrame(frame);
    frame = 0;
    clear();
  }
  function dispose() {
    reset();
    abort.abort();
  }
  // Music can replace the browse page with pushState/replaceState alone.
  // The URL may change before the old header has left the DOM.
  function navigate() {
    if (page?.dataset.auroraArtist !== location.pathname) reset();
    clearTimeout(settle);
    schedule();
    settle = setTimeout(schedule, 450);
  }
  window.navigation?.addEventListener("currententrychange", navigate, { signal });
  window.addEventListener("yt-navigate-start", navigate, { signal });
  for (const event of ["yt-navigate-finish", "yt-page-data-updated", "pageshow", "popstate"]) {
    window.addEventListener(event, () => { attempts = 0; schedule(); }, { signal });
  }
  window.addEventListener("message", event => {
    if (event.source === window && event.origin === location.origin &&
        event.data?.type === "ytmod-ext" && event.data.id === "ytmod-artist-profiles" &&
        event.data.action === "disable") dispose();
  }, { signal });
  schedule();
})();
