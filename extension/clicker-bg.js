// Background half of the auto-clicker: which tab is armed, its state, the badge and the shortcuts.
// Independent of the desktop app: no WebSocket, no token. Only one tab can be armed (one character).
(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const TRADE = /^https:\/\/www\.pathofexile\.com\/trade2\/search\//;
  const DEFAULTS = { maxClicks: 20, minutes: 30 };
  const clamp = (v, hi, fallback) => (Number.isFinite(+v) && +v >= 1 ? Math.min(Math.floor(+v), hi) : fallback);
  const active = (s) => !!s && s.state !== "stopped";

  // Messages are handled one at a time, so two quick Starts cannot arm two tabs.
  let queue = Promise.resolve();
  const enqueue = (fn) => (queue = queue.then(fn, fn).catch((e) => ({ error: String(e?.message ?? e) })));

  const get = async () => (await ext.storage.session.get("clicker")).clicker ?? null;
  async function set(s) {
    await ext.storage.session.set({ clicker: s });
    const text = active(s) ? "ON" : s.failed ? "!" : "";
    try {
      await ext.action.setBadgeBackgroundColor({ color: "#ff5b1f" });
      await ext.action.setBadgeText({ tabId: s.tabId, text });
    } catch { /* tab already closed */ }
  }
  const limits = async () => {
    const l = (await ext.storage.local.get("clickerLimits")).clickerLimits ?? {};
    return { maxClicks: clamp(l.maxClicks, 200, DEFAULTS.maxClicks), minutes: clamp(l.minutes, 240, DEFAULTS.minutes) };
  };

  async function stop(reason) {
    const s = await get();
    if (!active(s)) return s;
    try { await ext.tabs.sendMessage(s.tabId, { type: "clicker:stop", reason }); } catch { /* tab gone */ }
    const next = { ...s, state: "stopped", reason: reason || "หยุดเอง (stopped)" };
    await set(next);
    return next;
  }

  async function start(tabId) {
    const tab = await ext.tabs.get(tabId);
    if (!TRADE.test(tab.url ?? "")) return { error: "เปิดหน้า pathofexile.com/trade2/search ก่อน" };
    const s = await get();
    if (active(s)) {
      if (s.tabId === tabId) return s;
      await stop("ย้ายไปแท็บอื่น (moved to another tab)");
    }
    const l = await limits();
    const next = { tabId, title: tab.title ?? "", state: "waiting", reason: "", clicks: 0, max: l.maxClicks, deadline: Date.now() + l.minutes * 60000 };
    await set(next); // saved first, so the tab's state messages are accepted
    try {
      await ext.tabs.sendMessage(tabId, { type: "clicker:start", ...l });
    } catch {
      const failed = { ...next, state: "stopped", failed: true, reason: "รีโหลดหน้าเว็บแล้วลองใหม่ (reload the page)" };
      await set(failed);
      return failed;
    }
    return next;
  }

  async function fromTab(m, tabId) {
    const s = await get();
    if (!s || s.tabId !== tabId || !active(s)) return;
    if (m.type === "clicker:ready") return set({ ...s, state: "stopped", reason: "หน้าเว็บโหลดใหม่ (page reloaded)" });
    const { state, reason, clicks, max, deadline, hidden } = m;
    await set({ ...s, state, reason, clicks, max, deadline, hidden, failed: String(reason).startsWith("error:") });
  }

  ext.runtime.onMessage.addListener((m, sender, reply) => {
    if (typeof m?.type !== "string" || !m.type.startsWith("clicker:")) return;
    if (m.type === "clicker:state" || m.type === "clicker:ready") {
      enqueue(() => fromTab(m, sender.tab?.id));
      return;
    }
    if (sender.tab) return; // controls come from the popup only
    const job =
      m.type === "clicker:start" ? () => start(m.tabId) :
      m.type === "clicker:stop" ? () => stop() :
      m.type === "clicker:get" ? get : null;
    if (!job) return;
    enqueue(job).then(reply);
    return true;
  });

  ext.tabs.onRemoved.addListener((id) => enqueue(async () => {
    const s = await get();
    if (s?.tabId === id && active(s)) await set({ ...s, state: "stopped", reason: "ปิดแท็บแล้ว (tab closed)" });
  }));
  // Leaving the trade search stops it even if the page could not say so.
  ext.tabs.onUpdated.addListener((id, change) => {
    if (!change.url || TRADE.test(change.url)) return;
    enqueue(async () => { if ((await get())?.tabId === id) await stop("ออกจากหน้า (page left)"); });
  });
  ext.commands.onCommand.addListener((command) => enqueue(async () => {
    if (command === "clicker-stop") return stop("กดปุ่มลัด (shortcut)");
    if (command !== "clicker-start") return;
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (tab) await start(tab.id);
  }));
})();
