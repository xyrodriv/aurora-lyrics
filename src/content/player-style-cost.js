(() => {
  "use strict";

  // YouTube's player stylesheet has a volume button rule that tests an inline
  // style inside :has(). While it is loaded, Chrome spends about 12 ms on styles
  // after any inline style change on the page, so every lyric scroll frame is
  // late. YouTube Music has no such button, so the rule can be removed.
  const COSTLY_SELECTOR = /:has\([^)]*\[style/;

  function removeCostlyRules(link) {
    if (link?.localName !== "link" || !link.href.includes("/www-player.css")) return;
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
