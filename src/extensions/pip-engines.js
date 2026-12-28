/*
 * Runs inside the picture-in-picture document as a module script.
 *
 * Each engine has to be loaded in this realm, not in the YouTube Music page:
 * its animation frames and resize observers belong to the window that created
 * them, and the page's stop while its tab is in the background, which is
 * exactly when the picture-in-picture window is being watched.
 */
// Better Lyrics looks this up to tell the browser's own animate() from YouTube
// Music's polyfill. This window has no polyfill, but the engine also relies on
// the entry to start a line's clock without waiting for a frame.
globalThis[Symbol.for("aurora-lyrics.native-element-animate")] = Element.prototype.animate;

window.auroraPipEngines = {
  amll: () => import("./amll-core.js"),
  braccato: () => import("./braccato-core.js"),
  kawarp: () => import("./kawarp-core.js"),
  sky: () => import("./aurora-sky.js"),
  // The Spicy frame only accepts messages sent by its own parent window. A
  // message posted from the page realm carries the page as its source.
  post(frame, message) {
    frame.contentWindow?.postMessage(message, "*");
  },
};
window.dispatchEvent(new Event("aurora-pip-engines"));
