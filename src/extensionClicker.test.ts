import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import src from "../extension/clicker.js?raw";

type Listener = (m: unknown, s: unknown, reply: (r: unknown) => void) => void;
let onMessage: Listener;
let sent: { type: string; state?: string; reason?: string; clicks?: number }[];

const send = (m: unknown) => onMessage(m, {}, () => {});
const start = (maxClicks = 20, minutes = 30) => send({ type: "clicker:start", maxClicks, minutes });
const last = () => sent[sent.length - 1];

function row(id: string, text = "Travel to Hideout") {
  const div = document.createElement("div");
  div.className = "row";
  div.dataset.id = id;
  div.innerHTML = `<button class="btn direct-btn"></button>`;
  const btn = div.querySelector("button")!;
  btn.textContent = text;
  const click = vi.fn();
  btn.onclick = click;
  document.querySelector(".resultset")!.append(div);
  return { btn, click };
}
function toast(title: string) {
  document.body.insertAdjacentHTML("beforeend", `<div class="poe-toast-trade--type-error"><span class="poe-toast-trade__title">${title}</span></div>`);
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `<div class="resultset"></div>`;
  sent = [];
  (window as unknown as { __poe2benchClicker?: boolean }).__poe2benchClicker = false;
  vi.stubGlobal("chrome", {
    runtime: {
      id: "test",
      sendMessage: (m: never) => { sent.push(m); return Promise.resolve(); },
      onMessage: { addListener: (f: Listener) => { onMessage = f; } },
    },
  });
  new Function(src)();
});
afterEach(() => {
  send({ type: "clicker:stop" });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("auto-clicker", () => {
  it("does nothing until started", () => {
    const a = row("a");
    vi.advanceTimersByTime(5000);
    expect(a.click).not.toHaveBeenCalled();
  });

  it("clicks after the delay, then moves to the next listing without removing anything", () => {
    const a = row("a"), b = row("b");
    a.click.mockImplementation(() => { a.btn.disabled = true; });
    start();
    start(); // a second Start must not stack clicks
    vi.advanceTimersByTime(89);
    expect(a.click).not.toHaveBeenCalled();
    vi.advanceTimersByTime(181);
    expect(a.click).toHaveBeenCalledTimes(1);
    a.btn.disabled = false;
    vi.advanceTimersByTime(10000);
    expect(b.click).toHaveBeenCalled();
    expect(document.querySelectorAll(".btn.direct-btn")).toHaveLength(2);
  });

  it("tries a listing that does not react at most 3 times", () => {
    const a = row("a");
    start();
    vi.advanceTimersByTime(30000);
    expect(a.click).toHaveBeenCalledTimes(3);
    expect(last().clicks).toBe(1);
  });

  it("stops at the click limit", () => {
    const a = row("a"), b = row("b");
    a.click.mockImplementation(() => { a.btn.disabled = true; });
    start(1);
    vi.advanceTimersByTime(10000);
    expect(b.click).not.toHaveBeenCalled();
    expect(last().state).toBe("stopped");
  });

  it("stops at the time limit", () => {
    start(20, 1);
    vi.advanceTimersByTime(61000);
    expect(last().state).toBe("stopped");
    const a = row("a");
    vi.advanceTimersByTime(5000);
    expect(a.click).not.toHaveBeenCalled();
  });

  it("never clicks a whisper button", () => {
    const a = row("a", "Direct Whisper");
    start();
    vi.advanceTimersByTime(5000);
    expect(a.click).not.toHaveBeenCalled();
  });

  it("stops on a new error toast but ignores one already there", () => {
    toast("old");
    const a = row("a");
    start();
    vi.advanceTimersByTime(300);
    expect(a.click).toHaveBeenCalledTimes(1);
    toast("You must be in a town or Hideout area");
    vi.advanceTimersByTime(5000);
    expect(a.click).toHaveBeenCalledTimes(1);
    expect(last().reason).toContain("Hideout");
  });

  it.each([
    ["Esc", () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))],
    ["a stop message", () => send({ type: "clicker:stop" })],
  ])("%s cancels a pending click", (_name, cancel) => {
    const a = row("a");
    start();
    vi.advanceTimersByTime(10);
    cancel();
    vi.advanceTimersByTime(5000);
    expect(a.click).not.toHaveBeenCalled();
  });
});
