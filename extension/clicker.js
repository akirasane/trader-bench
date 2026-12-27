// Auto-clicker for "Travel to Hideout" on PoE2 trade search pages. Does nothing until the popup or a
// shortcut starts it. Works without the desktop app. It never changes the site's DOM.
// Automated clicking breaks GGG's Terms of Use and can get the account banned.
(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  if (window.__poe2benchClicker) return;
  window.__poe2benchClicker = true;

  const POLL_MS = 220, PAUSE_MS = 1800, MAX_TRIES = 3;
  const delayMs = () => Math.floor(Math.random() * 180) + 90;
  const BUTTON = ".btn.direct-btn", TOAST = ".poe-toast-trade--type-error";

  let running = false, timer = null, state = "stopped", reason = "";
  let clicks = 0, max = 0, deadline = 0;
  let current = null;            // listing being clicked: { key, btn, text, tries, at }
  let done = new Set();          // listing keys already handled
  let oldToasts = new WeakSet(); // error toasts that were on the page before Start

  const snapshot = () => ({ state, reason, clicks, max, deadline, hidden: document.hidden });
  function report() {
    // A reloaded or removed extension leaves this script behind: it must not keep clicking.
    try {
      if (!ext.runtime?.id) return halt();
      ext.runtime.sendMessage({ type: "clicker:state", ...snapshot() })?.catch?.(() => {});
    } catch { halt(); }
  }
  function halt() {
    running = false;
    clearTimeout(timer);
    timer = null;
    current = null;
    document.removeEventListener("keydown", onKey, true);
  }
  function stop(why) {
    if (!running) return;
    halt();
    state = "stopped";
    reason = why;
    report();
  }
  function enter(next) {
    if (state === next) return;
    state = next;
    report();
  }
  // The only place a timer is created, so there is never more than one.
  function after(ms, fn) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!running) return;
      if (!ext.runtime?.id) return halt();
      if (Date.now() >= deadline) return stop("หมดเวลา (time limit)");
      const toast = [...document.querySelectorAll(TOAST)].find((t) => !oldToasts.has(t));
      if (toast) {
        const title = toast.querySelector(".poe-toast-trade__title") ?? toast;
        return stop(`error: ${title.textContent.trim().slice(0, 120)}`);
      }
      fn();
    }, ms);
  }

  const disabled = (b) => b.disabled || b.classList.contains("disabled");
  // The listing id is stable across re-renders; the button itself is the fallback.
  const keyOf = (b) => b.closest(".row[data-id]")?.dataset.id ?? b;

  function find() {
    return [...document.querySelectorAll(BUTTON)]
      .find((b) => !disabled(b) && !done.has(keyOf(b)) && !/whisper/i.test(b.textContent));
  }
  function finish() {
    done.add(current.key);
    current = null;
    if (clicks >= max) return stop("ครบจำนวนคลิก (click limit)");
  }

  function seek() {
    const btn = find();
    if (!btn) { enter("waiting"); return after(POLL_MS, seek); }
    const key = keyOf(btn);
    current = { key, btn, text: btn.textContent, tries: 0, at: 0 };
    aim();
  }
  function aim() {
    enter("clicking");
    after(delayMs(), () => {
      const { key, btn } = current;
      if (!btn.isConnected || disabled(btn) || keyOf(btn) !== key) { current = null; return seek(); }
      current.text = btn.textContent;
      if (current.tries === 0) clicks++; // retries on the same listing do not count
      current.tries++;
      current.at = Date.now();
      btn.click();
      report();
      after(POLL_MS, settle);
    });
  }
  // After a click, wait for the site to react before doing anything else.
  function settle() {
    const { btn, text, tries, at } = current;
    if (!btn.isConnected || disabled(btn)) {
      enter("paused");
      finish();
      if (running) after(PAUSE_MS, seek);
      return;
    }
    if (btn.textContent === text && Date.now() - at < PAUSE_MS) return after(POLL_MS, settle);
    if (tries < MAX_TRIES) return aim();
    finish();
    if (running) after(POLL_MS, seek);
  }

  function onKey(e) {
    if (e.key === "Escape") stop("กด Esc");
  }

  function start(maxClicks, minutes) {
    if (running) return;
    running = true;
    clicks = 0;
    max = maxClicks;
    deadline = Date.now() + minutes * 60000;
    reason = "";
    done = new Set();
    oldToasts = new WeakSet(document.querySelectorAll(TOAST));
    document.addEventListener("keydown", onKey, true);
    state = "waiting";
    report();
    after(0, seek);
  }

  ext.runtime.onMessage.addListener((m, _sender, reply) => {
    if (m?.type === "clicker:start") start(m.maxClicks, m.minutes);
    else if (m?.type === "clicker:stop") stop(m.reason || "หยุดเอง (stopped)");
    else return;
    reply(snapshot());
  });
  document.addEventListener("visibilitychange", () => { if (running) report(); });
  window.addEventListener("pagehide", () => stop("ออกจากหน้า (page left)"));
  try { ext.runtime.sendMessage({ type: "clicker:ready" })?.catch?.(() => {}); } catch { /* no background yet */ }
})();
