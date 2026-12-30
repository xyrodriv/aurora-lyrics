// Album and playlist snippets share the native header layout. YouTube Music keeps
// ownership of playlist edits, sorting, lazy loading, playback and menus.
(() => {
  "use strict";
  const script = document.currentScript;
  const id = script.dataset.ymExt;
  const album = id === "ytmod-albums";
  const marker = album ? "auroraAlbum" : "auroraPlaylist";
  const imageProperty = album ? "--disc-image" : "--ym-pl-art";
  const shelfSelector = album
    ? "#secondary ytmusic-shelf-renderer [is-album-detail-page]"
    : "#secondary ytmusic-playlist-shelf-renderer";
  let heading;
  const controller = new AbortController();
  const { signal } = controller;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let page,
    header,
    art,
    owner,
    hover,
    animation,
    zoomed = false;
  let frame,
    retry,
    attempts = 0;
  const observer = new MutationObserver(schedule);
  const size = new ResizeObserver(schedule);

  function zoom(on) {
    if (on === zoomed) return;
    zoomed = on;
    const current = getComputedStyle(art).scale;
    animation?.cancel();
    if (motion.matches) return;
    animation = art.animate([{ scale: current }, { scale: on ? "1.035" : "1" }], {
      duration: on ? 330 : 290,
      easing: on ? "cubic-bezier(.22,.75,.25,1)" : "cubic-bezier(.25,.55,.32,1)",
      fill: "forwards",
    });
  }

  function clear() {
    observer.disconnect();
    size.disconnect();
    heading?.remove();
    heading = null;
    hover?.abort();
    animation?.cancel();
    zoomed = false;
    if (page) {
      delete page.dataset[marker];
      page.style.removeProperty(imageProperty);
    }
    if (owner) delete owner.dataset.ymPlCount;
    page = header = art = owner = animation = hover = null;
  }

  function update() {
    frame = 0;
    if (!script.isConnected) return dispose();
    const list = new URLSearchParams(location.search).get("list");
    const playlist = /^\/playlist\/?$/.test(location.pathname) && list;
    const isAlbum = (playlist && list.startsWith("OLAK5uy_")) || location.pathname.startsWith("/browse/MPRE");
    if (album ? !isAlbum : !playlist || isAlbum) return clear();

    const next = [
      ...document.querySelectorAll(
        "ytmusic-browse-response ytmusic-two-column-browse-results-renderer > #primary ytmusic-responsive-header-renderer",
      ),
    ].find(
      (el) =>
        el.offsetWidth &&
        el.closest("ytmusic-two-column-browse-results-renderer").querySelector(shelfSelector),
    );
    const thumb = next?.querySelector(":scope > .thumbnail");
    if (!thumb) {
      clear();
      if (++attempts < 32) retry = setTimeout(schedule, 250);
      return;
    }
    if (header !== next || art !== thumb || page !== next.closest("ytmusic-browse-response")) {
      clear();
      page = next.closest("ytmusic-browse-response");
      header = next;
      art = thumb;
      hover = new AbortController();
      const targets = [art, header.querySelector(".thumbnail-edit-button-wrapper")].filter(Boolean);
      for (const target of targets) {
        target.addEventListener(
          "pointerenter",
          (e) => {
            if (e.pointerType !== "touch") zoom(true);
          },
          { signal: hover.signal },
        );
        target.addEventListener(
          "pointerleave",
          (e) => {
            if (!targets.some((el) => el.contains(e.relatedTarget))) zoom(false);
          },
          { signal: hover.signal },
        );
      }
      art.addEventListener("load", schedule, { capture: true, signal: hover.signal });
      observer.observe(header, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["src", "srcset"],
      });
      size.observe(header);
    }
    attempts = 0;
    page.dataset[marker] = location.pathname + location.search;
    const img = art.querySelector("img");
    const src = img?.currentSrc || (img?.getAttribute("src") && img.src);
    if (src?.startsWith("https://"))
      page.style.setProperty(imageProperty, "url(" + JSON.stringify(src) + ")");
    else page.style.removeProperty(imageProperty);
    if (album) {
      const shelf = next
        .closest("ytmusic-two-column-browse-results-renderer")
        .querySelector(shelfSelector)
        .closest("ytmusic-shelf-renderer");
      if (!heading) {
        heading = document.createElement("div");
        heading.className = "aurora-disc-head";
        heading.textContent = "Tracks";
        heading.append(document.createElement("small"));
      }
      if (shelf.previousElementSibling !== heading) shelf.before(heading);
      heading.lastElementChild.textContent =
        header.querySelector(".second-subtitle-container")?.textContent.trim() || "";
      return;
    }
    // Only compact the count when an owner is present. Keep the original
    // subtitle on playlists without an owner or with interactive metadata.
    owner = header.querySelector(".facepile-container");
    const subtitle = header.querySelector(".second-subtitle-container");
    const count = subtitle?.textContent.trim();
    if (owner && owner.offsetWidth && count && !subtitle.querySelector("a,button"))
      owner.dataset.ymPlCount = count;
    else if (owner) delete owner.dataset.ymPlCount;
  }

  function schedule() {
    clearTimeout(retry);
    if (!frame && !signal.aborted) frame = requestAnimationFrame(update);
  }
  function navigate() {
    attempts = 0;
    schedule();
  }
  function dispose() {
    controller.abort();
    clearTimeout(retry);
    cancelAnimationFrame(frame);
    clear();
  }
  window.navigation?.addEventListener("currententrychange", navigate, { signal });
  for (const name of ["yt-navigate-finish", "yt-page-data-updated", "pageshow", "popstate"]) {
    window.addEventListener(name, navigate, { signal });
  }
  window.addEventListener(
    "message",
    (e) => {
      if (
        e.source === window &&
        e.origin === location.origin &&
        e.data?.id === id &&
        e.data.type === "ytmod-ext" &&
        e.data.action === "disable"
      )
        dispose();
    },
    { signal },
  );
  schedule();
})();
