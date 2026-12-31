// Runs the preview's engines at a lower, shared rate, or not at all.
// Drawing them in the same frame lets the browser rest in between, so a video
// playing in YouTube Music stays smooth.
const windows = new Set();
let interval = 1000 / 30;

// The popup's own movement keeps the screen's full rate.
export const fullFrame = window.requestAnimationFrame.bind(window);
export const cancelFullFrame = window.cancelAnimationFrame.bind(window);

/** Zero holds every waiting frame until the pace is set again. */
export function setPace(fps) {
  interval = fps ? 1000 / fps : 0;
  for (const entry of windows) {
    if (entry.view.closed) windows.delete(entry);
    else entry.schedule();
  }
}

export function pace(view) {
  const nextFrame = view.requestAnimationFrame.bind(view);
  const waiting = new Map();
  let lastId = 0;
  let scheduled = false;

  // The wall clock is the same in a frame and its parent, so they stay in step.
  const untilNext = () => interval - ((performance.timeOrigin + performance.now()) % interval);
  function run(time) {
    scheduled = false;
    if (!interval) return;
    const callbacks = [...waiting.values()];
    waiting.clear();
    for (const callback of callbacks) {
      try {
        callback(time);
      } catch (error) {
        reportError(error);
      }
    }
  }
  function schedule() {
    if (scheduled || !interval || !waiting.size) return;
    scheduled = true;
    view.setTimeout(() => nextFrame(run), untilNext());
  }
  view.requestAnimationFrame = (callback) => {
    waiting.set(++lastId, callback);
    schedule();
    return lastId;
  };
  view.cancelAnimationFrame = (id) => { waiting.delete(id); };
  windows.add({ view, schedule });
}
