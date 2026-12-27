const ext = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

// Desktop app bridge (optional).
ext.storage.local.get("token").then(({ token }) => { if (token) $("t").value = token; });
$("s").onclick = async () => {
  await ext.storage.local.set({ token: $("t").value.trim() });
  $("m").textContent = "บันทึกแล้ว";
};

// Auto-clicker.
const TRADE = /^https:\/\/www\.pathofexile\.com\/trade2\/search\//;
const LABEL = { waiting: "กำลังรอปุ่ม", clicking: "กำลังคลิก", paused: "พัก (teleporting)", stopped: "หยุดอยู่" };
let armed = false;

ext.storage.local.get("clickerLimits").then(({ clickerLimits: l }) => {
  $("max").value = l?.maxClicks ?? 20;
  $("min").value = l?.minutes ?? 30;
});
const saveLimits = () => ext.storage.local.set({ clickerLimits: { maxClicks: +$("max").value, minutes: +$("min").value } });
$("max").onchange = saveLimits;
$("min").onchange = saveLimits;
ext.commands.getAll().then((all) => {
  $("key").textContent = all.find((c) => c.name === "clicker-stop")?.shortcut || "(ยังไม่ตั้งปุ่มลัด)";
});

const currentTab = async () => (await ext.tabs.query({ active: true, currentWindow: true }))[0];

$("go").onclick = async () => {
  if (armed) await ext.runtime.sendMessage({ type: "clicker:stop", tabId: (await currentTab()).id });
  else {
    await saveLimits();
    const tab = await currentTab();
    const r = await ext.runtime.sendMessage({ type: "clicker:start", tabId: tab.id });
    if (r?.error) { $("cr").textContent = r.error; return; }
  }
  await refresh();
};

async function refresh() {
  try {
    const tab = await currentTab();
    const tabs = await ext.runtime.sendMessage({ type: "clicker:get" });
    const c = tabs?.[tab?.id];
    const others = Object.values(tabs ?? {}).filter((s) => s.tabId !== tab?.id && s.state !== "stopped").length;
    armed = !!c && c.state !== "stopped";
    const here = TRADE.test(tab?.url ?? "");
    $("go").textContent = armed ? "หยุด (Stop)" : "เริ่ม (Start)";
    $("go").disabled = !armed && !here;
    const left = armed ? Math.max(0, Math.ceil((c.deadline - Date.now()) / 1000)) : 0;
    $("cs").textContent = [
      LABEL[c?.state ?? "stopped"] ?? c.state,
      c && `${c.clicks}/${c.max} คลิก`,
      armed && `เหลือ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`,
      others && `เปิดอยู่อีก ${others} แท็บ`,
      armed && c.hidden && "แท็บถูกซ่อน อาจช้า",
    ].filter(Boolean).join(" · ");
    $("cr").textContent = !armed && !here ? "เปิดหน้า pathofexile.com/trade2/search ก่อน" : c?.reason ?? "";
  } catch { $("cs").textContent = "background ไม่ทำงาน (ลองรีโหลด extension)"; }

  try {
    const r = await ext.runtime.sendMessage({ type: "status" });
    const off = !$("t").value;
    $("st").textContent = r ? `สถานะ: ${off ? "ไม่ได้ใช้" : r.status} · extension ${r.version}` : "สถานะ: ไม่มีคำตอบจาก background";
  } catch { $("st").textContent = "สถานะ: background ไม่ทำงาน (ลองรีโหลด extension)"; }
}
refresh();
setInterval(refresh, 1000);
