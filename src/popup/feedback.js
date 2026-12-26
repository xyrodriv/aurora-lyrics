"use strict";
// The feedback form shared by the toolbar popup and the add-ons page. Any
// element with a data-feedback attribute opens it.
(() => {
  const REPORT_URL = "https://api.aurora-lyrics.com/v1/reports";
  const DISCORD_URL = "https://discord.gg/aPMnHWmP4K";
  const DRAFT = "auroraFeedbackDraft";
  const MAX = 1000;
  const TOPICS = {
    idea: ["Idea", "What should Aurora do next?"],
    bug: ["Bug", "What happened, and which song were you playing?"],
    other: ["Other", "What's on your mind?"],
  };

  const dialog = document.createElement("dialog");
  dialog.className = "fb";
  dialog.setAttribute("aria-labelledby", "fb-title");
  dialog.innerHTML = `
    <button class="fb-close" type="button" aria-label="Close feedback"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <form class="fb-form">
      <h2 id="fb-title">Send feedback</h2>
      <fieldset class="fb-topics">
        <legend>What is it about?</legend>
        ${Object.entries(TOPICS).map(([id, [label]]) =>
          `<label><input type="radio" name="topic" value="${id}"><span>${label}</span></label>`).join("")}
      </fieldset>
      <label class="fb-label" for="fb-text">Your message</label>
      <textarea id="fb-text" rows="5" maxlength="${MAX}" required aria-describedby="fb-note"></textarea>
      <p class="fb-count" aria-hidden="true"></p>
      <p class="fb-note" id="fb-note">Sends your message and Aurora version to our team. Leave out personal details. We can't reply here, so <a href="${DISCORD_URL}" target="_blank" rel="noopener noreferrer">ask on Discord</a> if you need help.</p>
      <p class="fb-error" role="alert"></p>
      <button class="fb-send" type="submit">Send feedback</button>
    </form>
    <div class="fb-done" hidden>
      <svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" pathLength="1"/><path d="M25 41l10 10 21-22" pathLength="1"/></svg>
      <h2 tabindex="-1">Feedback sent</h2>
      <p>Thanks for helping make Aurora better.</p>
      <button class="fb-send" type="button">Done</button>
    </div>`;
  document.body.append(dialog);

  const $ = (selector) => dialog.querySelector(selector);
  const form = $(".fb-form");
  const done = $(".fb-done");
  const text = $("textarea");
  const error = $(".fb-error");
  const send = $(".fb-form .fb-send");
  const topic = () => form.elements.topic.value;
  // A retry of the same message keeps its id, so the server never posts it twice.
  let attempt = { key: "", id: "" };
  let sending = false;

  const GLIDE = "cubic-bezier(.45, 0, .15, 1)";
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const moves = () => !still.matches && !document.documentElement.classList.contains("still");

  // The toolbar popup is only as tall as its content, so a short tab has to
  // grow for the form. Both ends are real heights, which lets CSS animate it.
  const popup = document.body.classList.contains("toolbar") ? document.body : null;
  let settled = 0;
  function fitPopup() {
    if (!popup) return;
    const now = popup.offsetHeight;
    popup.style.transition = "none";
    popup.style.minHeight = "";
    const own = popup.offsetHeight;
    popup.style.minHeight = now + "px";
    void popup.offsetHeight;
    popup.style.transition = "";
    const target = dialog.open ? Math.max(own, dialog.scrollHeight + 26) : own;
    popup.style.minHeight = target + "px";
    clearTimeout(settled);
    if (!dialog.open) settled = setTimeout(() => { popup.style.minHeight = ""; }, 460);
  }

  // Fade the form out, shrink the card around the message, then fade that in.
  async function showSent() {
    const from = dialog.offsetHeight;
    if (moves()) {
      await form.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: "ease", fill: "forwards" }).finished;
    }
    form.hidden = true;
    form.getAnimations().forEach((animation) => animation.cancel());
    done.hidden = false;
    if (!dialog.open) return;
    done.querySelector("h2").focus({ preventScroll: true });
    const to = dialog.offsetHeight;
    fitPopup();
    if (!moves()) return;
    dialog.classList.add("resizing");
    done.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 130, easing: "ease", fill: "backwards" });
    dialog.animate([{ height: from + "px" }, { height: to + "px" }], { duration: 420, easing: GLIDE })
      .finished.catch(() => {}).then(() => dialog.classList.remove("resizing"));
  }

  function sync() {
    text.placeholder = TOPICS[topic()][1];
    const left = MAX - text.value.length;
    $(".fb-count").textContent = left <= 200 ? left + " characters left" : "";
  }

  function saveDraft() {
    localStorage.setItem(DRAFT, JSON.stringify({ topic: topic(), message: text.value }));
  }

  function open() {
    if (dialog.open) return;
    let draft = {};
    try {
      draft = JSON.parse(localStorage.getItem(DRAFT)) || {};
    } catch {
      /* A broken draft is the same as no draft. */
    }
    form.elements.topic.value = Object.hasOwn(TOPICS, draft.topic) ? draft.topic : "idea";
    text.value = String(draft.message || "").slice(0, MAX);
    error.textContent = "";
    form.hidden = false;
    done.hidden = true;
    sync();
    dialog.showModal();
    text.focus({ preventScroll: true });
    fitPopup();
  }

  function problem(reply) {
    if (reply?.status === 429) return "You've sent a few already. Try again in an hour.";
    if (reply?.status) return "Our server couldn't take that. Your message is saved here, so try again later.";
    return "Couldn't connect. Check your internet and try again. Your message is saved here.";
  }

  async function submit() {
    const message = text.value.trim();
    if (sending) return;
    if (!message) {
      error.textContent = "Write a message first.";
      text.focus();
      return;
    }
    const key = topic() + "\n" + message;
    if (attempt.key !== key) attempt = { key, id: crypto.randomUUID() };
    sending = send.disabled = true;
    send.textContent = "Sending…";
    error.textContent = "";
    let reply = null;
    try {
      reply = await chrome.runtime.sendMessage({
        type: "ym-post-report",
        url: REPORT_URL,
        body: JSON.stringify({
          id: attempt.id,
          kind: topic() === "bug" ? "bug" : "feedback",
          version: chrome.runtime.getManifest().version,
          issues: [TOPICS[topic()][0]],
          message,
        }),
      });
    } catch {
      /* Handled below as a failed connection. */
    }
    sending = send.disabled = false;
    send.textContent = "Send feedback";
    if (!reply?.ok) {
      error.textContent = problem(reply);
      fitPopup();
      return;
    }
    localStorage.removeItem(DRAFT);
    text.value = "";
    await showSent();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  form.noValidate = true;
  form.addEventListener("input", () => {
    error.textContent = "";
    sync();
    saveDraft();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest(".fb-close, .fb-done .fb-send")) dialog.close();
  });
  dialog.addEventListener("close", fitPopup);
  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-feedback]")) open();
  });
})();
