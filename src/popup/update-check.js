// Shared by the toolbar and the full What’s New page.
(() => {
  const root = document.querySelector(".update-check");
  const version = chrome.runtime.getManifest().version;
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  const button = document.createElement("button");
  button.type = "button";
  const label = document.createElement("span");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", "M20 10a8 8 0 1 0-2 7M20 4v6h-6");
  svg.append(path);
  button.append(svg, label);
  root.append(message, button);

  let pending = "";
  let busy = false;
  let result = "";
  function render() {
    message.textContent = pending ? "v" + pending + " is ready" : result || "Installed v" + version;
    label.textContent = busy
      ? pending
        ? "Updating…"
        : "Checking…"
      : pending
        ? "Update now"
        : "Check for updates";
    button.disabled = busy;
    button.setAttribute("aria-busy", String(busy));
    root.classList.toggle("ready", !!pending);
  }
  function sync(data) {
    pending = data?.from === version ? data.version : "";
    render();
  }
  button.onclick = async () => {
    if (busy) return;
    const applying = pending;
    busy = true;
    result = "";
    render();
    try {
      const reply = await chrome.runtime.sendMessage({
        type: "aurora-store-update",
        action: pending ? "apply" : "check",
        version: pending || version,
      });
      if (reply === true) return; // Chrome is reloading the extension.
      if (applying && pending === applying) {
        pending = "";
        result = "Reopen Aurora to check the version.";
      } else {
        result =
          {
            no_update: "You’re up to date",
            throttled: "Checked recently. Try again later.",
            development: "Unpacked copy. Reload it manually.",
            unsupported: "This browser can’t check for updates.",
            update_available: "Update found. Waiting for Chrome…",
          }[reply?.status] || "Couldn’t check. Try again later.";
      }
    } catch {
      result = "Couldn’t check. Try again later.";
    }
    busy = false;
    render();
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.aurora_store_update) sync(changes.aurora_store_update.newValue);
  });
  render();
  chrome.storage.local.get("aurora_store_update").then((data) => sync(data.aurora_store_update));
})();
