// Background half of the auto-clicker: each tab's state, the badge and the shortcuts.
// Independent of the desktop app: no WebSocket, no token. Every tab is armed, limited and stopped on its own.
(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const TRADE = /^https:\/\/www\.pathofexile\.com\/trade2\/search\//;
  const DEFAULTS = { maxClicks: 20, minutes: 30 };
  const clamp = (v, hi, fallback) => (Number.isFinite(+v) && +v >= 1 ? Math.min(Math.floor(+v), hi) : fallback);
  const active = (s) => !!s && s.state !== "stopped";

  // Messages are handled one at a time, so two tabs cannot overwrite each other's state.
  let queue = Promise.resolve();
  const enqueue = (fn) => (queue = queue.then(fn, fn).catch((e) => ({ error: String(e?.message ?? e) })));

  const all = async () => (await ext.storage.session.get("clickers")).clickers ?? {};
  const get = async (tabId) => (await all())[tabId] ?? null;
  async function set(s) {
    await ext.storage.session.set({ clickers: { ...(await all()), [s.tabId]: s } });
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

  async function stop(tabId, reason) {
    const s = await get(tabId);
    if (!active(s)) return s;
    try { await ext.tabs.sendMessage(s.tabId, { type: "clicker:stop", reason }); } catch { /* tab gone */ }
    const next = { ...s, state: "stopped", reason: reason || "หยุดเอง (stopped)" };
    await set(next);
    return next;
  }

  async function start(tabId) {
    const tab = await ext.tabs.get(tabId);
    if (!TRADE.test(tab.url ?? "")) return { error: "เปิดหน้า pathofexile.com/trade2/search ก่อน" };
    const s = await get(tabId);
    if (active(s)) return s;
    const l = await limits();
    const next = { tabId, state: "waiting", reason: "", clicks: 0, max: l.maxClicks, deadline: Date.now() + l.minutes * 60000 };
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
    const s = await get(tabId);
    if (!active(s)) return;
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
      m.type === "clicker:stop" ? () => stop(m.tabId) :
      m.type === "clicker:get" ? all : null;
    if (!job) return;
    enqueue(job).then(reply);
    return true;
  });

  ext.tabs.onRemoved.addListener((id) => enqueue(async () => {
    const { [id]: gone, ...rest } = await all();
    if (gone) await ext.storage.session.set({ clickers: rest });
  }));
  // Leaving the trade search stops it even if the page could not say so.
  ext.tabs.onUpdated.addListener((id, change) => {
    if (!change.url || TRADE.test(change.url)) return;
    enqueue(() => stop(id, "ออกจากหน้า (page left)"));
  });
  ext.commands.onCommand.addListener((command) => enqueue(async () => {
    if (command === "clicker-stop") { // the panic key stops every tab
      for (const id of Object.keys(await all())) await stop(+id, "กดปุ่มลัด (shortcut)");
      return;
    }
    if (command !== "clicker-start") return;
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (tab) await start(tab.id);
  }));
})();
