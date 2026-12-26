/*
 * Snippet — "Track-change notification".
 *
 * v0.2.0.
 *
 * A real Windows notification on every track change, with the cover art. That
 * is reachable directly from the page: `new Notification(title, opts)`
 * raises a genuine OS notification, and `icon` takes a URL — so the player bar's
 * own artwork can be passed straight through. No extension permission and no
 * manifest change are needed, because this uses the PAGE's Notification API
 * rather than chrome.notifications.
 *
 * WHAT IT DOES
 *   - asks the player which track is loaded and fires when that changes. The
 *     URL cannot be used for this: it only has `v=` while the player page is
 *     open, so on Home, Library or an album page it says nothing;
 *   - takes the title, artist and artwork from that same lookup;
 *   - raises one notification per change.
 *
 * DELIBERATE CHOICES
 *   - No notification on load. The first track seen only sets the baseline,
 *     otherwise opening the tab would ping you about whatever is already playing.
 *   - NO `tag`. A tagged notification makes Windows UPDATE the existing one in
 *     place: it shows the new song but never pops again. Without a tag, every
 *     change is a fresh, re-alerting notification. To keep them from piling up
 *     when skipping fast, the previous one is closed explicitly on each change
 *     (and on teardown), leaving exactly one visible at a time.
 *   - Permission is asked for on the first real gesture on the page, not at
 *     injection: Chrome only shows the prompt from a user gesture, and this
 *     script is injected from a message handler. Once the answer is denied
 *     there is no re-prompt path, so the snippet stays quiet rather than
 *     fighting it.
 */
(function () {
  "use strict";
  if (window.__ym_track_toast_loaded__) return;
  window.__ym_track_toast_loaded__ = true;

  const EXT_ID = "snippet-track-toast";
  const POLL_MS = 500;

  let armed = false;
  let poll = 0;
  let lastId = "";
  let lastName = "";
  let pendingId = "";
  let lastNotification = null;

  function currentTrack() {
    // An ad loads as its own video; it is not a track change.
    const holder = document.getElementById("movie_player");
    if (holder && holder.classList.contains("ad-showing")) return null;
    try {
      const track = window.YTMod.player.getTrack();
      return track && track.videoId ? track : null;
    } catch (e) {
      return null; // The host or the player is not ready yet.
    }
  }

  // Switching between the song and its music video changes the video id, but it
  // is still the same track to the listener.
  const nameOf = (track) => (track.title + "\n" + track.artist).toLowerCase();

  // Chrome only shows the permission prompt from a real user gesture. Injection
  // is not one, so the request waits for the first click or key press on the
  // page instead of firing from arm() and being refused outright. Once the
  // answer is denied there is no re-prompt, so a settled state is left alone.
  let permissionCleanup = null;

  function askForPermission() {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "default") return;
    let stop = null;
    const onGesture = () => {
      if (stop) stop();
      try {
        const pending = Notification.requestPermission();
        if (pending && typeof pending.then === "function") pending.then(() => {}, () => {});
      } catch (e) {}
    };
    stop = () => {
      permissionCleanup = null;
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
    };
    permissionCleanup = stop;
    window.addEventListener("pointerdown", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
  }

  function notify(info) {
    try {
      if (typeof Notification === "undefined") return;
      if (Notification.permission !== "granted") return;
      // NO tag, on purpose. A tag makes Windows UPDATE the existing notification
      // in place: the song changes, but it never pops again. Without a tag every
      // change is a fresh notification that actually alerts.
      // To stop them piling up when skipping fast, the previous one is closed
      // explicitly instead — one visible notification, and it re-alerts each time.
      if (lastNotification) {
        try { lastNotification.close(); } catch (e) {}
        lastNotification = null;
      }
      const n = new Notification(info.title || "Now playing", {
        body: info.artist || "",
        icon: info.artworkUrl || undefined,
      });
      lastNotification = n;
      n.onclick = () => {
        try { window.focus(); n.close(); } catch (e) {}
      };
    } catch (e) {}
  }

  function sync() {
    const track = currentTrack();
    if (!track) return;
    if (track.videoId === lastId) {
      pendingId = "";
      return;
    }
    // Wait for a second matching read, so a half-loaded track or one skipped
    // straight past is not announced.
    if (track.videoId !== pendingId) {
      pendingId = track.videoId;
      return;
    }
    const first = !lastId;
    const name = nameOf(track);
    const sameName = name === lastName;
    pendingId = "";
    lastId = track.videoId;
    lastName = name;
    // Baseline only: do not announce whatever was already playing.
    if (first || sameName) return;
    notify(track);
  }

  function arm() {
    if (armed) return;
    armed = true;
    askForPermission();
    sync();
    poll = window.setInterval(sync, POLL_MS);
  }

  function teardown() {
    if (!armed) return;
    armed = false;
    window.removeEventListener("message", onMessage);
    if (permissionCleanup) { permissionCleanup(); permissionCleanup = null; }
    if (poll) { window.clearInterval(poll); poll = 0; }
    if (lastNotification) {
      try { lastNotification.close(); } catch (e) {}
      lastNotification = null;
    }
    lastId = lastName = pendingId = "";
    // Cleared last: the host re-injects the script on the next enable.
    window.__ym_track_toast_loaded__ = false;
  }

  function onMessage(event) {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.id !== EXT_ID) return;
    if (data.type !== "ytmod-ext") return;
    if (data.action === "disable") teardown();
  }

  window.addEventListener("message", onMessage);

  arm();
})();
