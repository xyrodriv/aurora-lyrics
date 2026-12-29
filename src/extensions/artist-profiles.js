// Artist Profiles owns only the active browse page. YouTube Music retains
// inactive pages and recycles their elements across client-side navigation.
(() => {
  "use strict";
  const script = document.currentScript;
  const abort = new AbortController();
  const { signal } = abort;
  const MEDIA_API = "https://api.aurora-lyrics.com/v1/artist-logo?name=";
  const LOGO_CLASS = "ym-theme-artistLogos";
  const VIDEO_CLASS = "ym-theme-artistVideo";
  const LOGO_WAIT_MS = 4000;
  const lookups = new Map();
  const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let page, header, frame, retry, settle, attempts = 0;
  let logoFor = "", logoRetry, logoWait;
  let videoFor = "", videoRetry, banner;

  // Removing the circle brings the name back.
  function stopWaiting() {
    clearTimeout(logoWait);
    document.querySelectorAll(".ap-logo-wait").forEach(el => el.remove());
  }

  function clearLogo() {
    clearTimeout(logoRetry);
    stopWaiting();
    logoFor = "";
    document.querySelectorAll(".ap-logo").forEach(el => el.remove());
  }

  function nameKey(value) {
    const name = value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    return name.replace(/[^\p{L}\p{N}]+/gu, "") || name.replace(/\s+/g, "");
  }

  async function requestMedia(name) {
    const url = MEDIA_API + encodeURIComponent(name);
    const options = { credentials: "omit", signal };
    let response = await fetch(url, options);
    let body = await response.json();
    // Aurora's server shares Apple's search limit with other services. When it
    // is used up, search from here and send the artist IDs.
    if (body.error === "artist_ids_needed") {
      const search = await fetch("https://itunes.apple.com/search?entity=musicArtist&limit=10&country=US&term=" +
        encodeURIComponent(name), options);
      if (!search.ok) throw new Error("search " + search.status);
      const ids = (await search.json()).results
        .filter(artist => artist.artistId && nameKey(artist.artistName) === nameKey(name))
        .map(artist => artist.artistId).slice(0, 3);
      if (!ids.length) return {};
      response = await fetch(url + "&ids=" + ids.join(","), options);
      body = await response.json();
    }
    if (!response.ok) throw new Error(String(response.status));
    return body.data;
  }

  function lookUpMedia(name) {
    if (!lookups.has(name)) {
      lookups.set(name, requestMedia(name)
        .catch(() => { lookups.delete(name); return {}; }));
    }
    return lookups.get(name);
  }

  // "Song (feat. X)" and "Song - Single" are the same release on both sites.
  function titleKey(value) {
    return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/ - (?:single|ep)\s*$/, "")
      .replace(/[^\p{L}\p{N}]+/gu, "");
  }

  // Artists can share a name, so a logo or video counts only when at least two
  // releases on this page are also listed under it on Apple Music.
  function matchArtist(found) {
    const titles = new Set([...page.querySelectorAll(
      ":is(ytmusic-responsive-list-item-renderer,ytmusic-two-row-item-renderer) .title")]
      .map(el => titleKey(el.textContent)).filter(Boolean));
    return found.find(item => {
      const known = new Set(item.titles.map(titleKey));
      return [...titles].filter(title => known.has(title)).length >= 2;
    });
  }

  function isDark(color) {
    return /^#[0-9a-f]{6}$/.test(color) &&
      [1, 3, 5].every(at => parseInt(color.slice(at, at + 2), 16) < 90);
  }

  async function updateLogo() {
    if (!header) return;
    if (!document.documentElement.classList.contains(LOGO_CLASS)) {
      if (logoFor) clearLogo();
      return;
    }
    const name = header.querySelector("h1 .title")?.textContent.trim();
    const wanted = name && location.pathname + "\n" + name;
    if (!wanted || wanted === logoFor) return;
    clearLogo();
    logoFor = wanted;
    const current = () => logoFor === wanted && header?.isConnected && !signal.aborted;
    const circle = document.createElement("span");
    circle.className = "ap-logo-wait";
    circle.setAttribute("aria-hidden", "true");
    header.querySelector("h1").append(circle);
    // A slow lookup shows the name. The logo can still replace it later.
    logoWait = setTimeout(stopWaiting, LOGO_WAIT_MS);
    const { logos = [] } = await lookUpMedia(name);
    if (!current()) return;
    if (!logos.length) return stopWaiting();
    // The shelves can arrive after the banner.
    let tries = 0;
    async function show() {
      if (!current()) return;
      const logo = matchArtist(logos);
      if (!logo) {
        if (++tries < 12) logoRetry = setTimeout(show, 500);
        else stopWaiting();
        return;
      }
      if (!/^https:\/\/[a-z0-9-]+\.mzstatic\.com\//.test(logo.url)) return stopWaiting();
      const img = new Image();
      img.className = "ap-logo";
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.style.setProperty("--ap-logo", Math.round(Math.sqrt(52000 * logo.width / logo.height)));
      img.toggleAttribute("data-dark", isDark(logo.color));
      img.src = logo.url;
      const loaded = await img.decode().then(() => true, () => false);
      if (!current()) return;
      stopWaiting();
      if (loaded) header.querySelector("h1").append(img);
    }
    show();
  }

  function clearVideo() {
    clearTimeout(videoRetry);
    videoFor = "";
    if (!banner) return;
    inView.disconnect();
    banner.video.pause();
    banner.video.removeAttribute("src");
    banner.video.load();
    banner.host.remove();
    banner = null;
  }

  // Playing a video nobody can see wastes power.
  const inView = new IntersectionObserver(entries => {
    if (!banner) return;
    if (entries.at(-1).isIntersecting) banner.video.play().catch(() => {});
    else banner.video.pause();
  });

  function showVideo(url) {
    const photo = header.querySelector("ytmusic-fullbleed-thumbnail-renderer");
    if (!photo) return;
    const host = document.createElement("div");
    host.className = "ap-video";
    host.setAttribute("aria-hidden", "true");
    // YouTube Music and Aurora both look for the player with a page-wide video
    // search. The closed shadow root keeps this one out of it.
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = "video{display:block;width:100%;height:100%;object-fit:cover}";
    const video = document.createElement("video");
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;
    // The photo stays until the first frame is on screen, and for good when the
    // video cannot be loaded.
    video.addEventListener("playing", () => host.classList.add("ap-live"));
    video.addEventListener("error", () => host.classList.remove("ap-live"));
    // Lets the Dynamic background read the colors of the video.
    video.crossOrigin = "anonymous";
    video.src = url;
    shadow.append(style, video);
    photo.append(host);
    banner = { host, video };
    inView.observe(host);
  }

  async function updateVideo() {
    if (!header) return;
    if (!document.documentElement.classList.contains(VIDEO_CLASS) || lessMotion.matches || navigator.connection?.saveData) {
      if (videoFor) clearVideo();
      return;
    }
    const name = header.querySelector("h1 .title")?.textContent.trim();
    const wanted = name && location.pathname + "\n" + name;
    // YouTube Music can rebuild the photo without leaving the page.
    if (!wanted || (wanted === videoFor && (!banner || banner.host.isConnected))) return;
    clearVideo();
    videoFor = wanted;
    const current = () => videoFor === wanted && header?.isConnected && !signal.aborted;
    const { videos = [] } = await lookUpMedia(name);
    if (!videos.length) return;
    // The shelves can arrive after the banner.
    let tries = 0;
    (function show() {
      if (!current()) return;
      const found = matchArtist(videos);
      if (!found) {
        if (++tries < 12) videoRetry = setTimeout(show, 500);
      } else if (/^https:\/\/mvod\.itunes\.apple\.com\/[\w./-]+\.mp4$/.test(found.url)) showVideo(found.url);
    })();
  }

  // The Dynamic background follows the banner while it covers the photo.
  const bridge = { getVideo: () => banner?.host.classList.contains("ap-live") ? banner.video : null };
  window.__ymAuroraArtistBanner = bridge;

  function updateMedia() {
    updateLogo();
    updateVideo();
  }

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
    clearLogo();
    clearVideo();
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
    else { updateBio(); measure(); updateMedia(); }
  });
  const options = new MutationObserver(updateMedia);
  options.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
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
    updateMedia();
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
    options.disconnect();
    abort.abort();
    if (window.__ymAuroraArtistBanner === bridge) delete window.__ymAuroraArtistBanner;
  }
  // Music can replace the browse page with pushState/replaceState alone.
  // The URL may change before the old header has left the DOM.
  function navigate() {
    if (page?.dataset.auroraArtist !== location.pathname) reset();
    clearTimeout(settle);
    schedule();
    settle = setTimeout(schedule, 450);
  }
  lessMotion.addEventListener("change", updateVideo, { signal });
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
