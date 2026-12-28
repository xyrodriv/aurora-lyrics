(() => {
  "use strict";

  // YouTube's player stylesheet has a volume button rule that tests an inline
  // style inside :has(). While it is loaded, Chrome spends about 12 ms on styles
  // after any inline style change on the page, so every lyric scroll frame is
  // late. YouTube Music has no such button, so the rule can be removed.
  const COSTLY_SELECTOR = /:has\([^)]*\[style/;

  // YouTube Music's own stylesheet sizes the icons on some home shelves with one
  // :has() behind another. Chrome then spends about 10 ms on styles whenever an
  // element is added or removed anywhere, which the player does around 20 times
  // in a row on every skip. Naming the icon's wrapper matches the same elements.
  const NESTED_ICON_SELECTOR = /(:not\(:has\([^()]*\)\) ):has\(> \.yt-icon-shape\)/g;

  function simplifyIconRules(sheet) {
    for (const rule of sheet.cssRules) {
      const selector = rule.selectorText;
      if (!selector?.includes(":has(> .yt-icon-shape)")) continue;
      const simpler = selector.replace(NESTED_ICON_SELECTOR, "$1.ytIconWrapperHost");
      if (simpler !== selector) rule.selectorText = simpler;
    }
  }

  function removeCostlyRules(link) {
    if (link?.localName !== "link" || link.rel !== "stylesheet") return;
    if (link.href.includes("/ytmusicweb/")) {
      try { simplifyIconRules(link.sheet); } catch (_) {}
      return;
    }
    if (!link.href.includes("/www-player.css")) return;
    try {
      const sheet = link.sheet;
      for (let index = sheet.cssRules.length - 1; index >= 0; index--) {
        if (COSTLY_SELECTOR.test(sheet.cssRules[index].selectorText || "")) sheet.deleteRule(index);
      }
    } catch (_) {} // A cross-origin or unloaded sheet cannot be edited.
  }

  // Load events do not bubble, but they can be captured on the document.
  document.addEventListener("load", (event) => removeCostlyRules(event.target), true);
  document.querySelectorAll("link[rel=stylesheet]").forEach(removeCostlyRules);
})();
