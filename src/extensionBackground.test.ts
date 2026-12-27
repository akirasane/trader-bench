import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import clickerSrc from "../extension/clicker-bg.js?raw";
import bridgeSrc from "../extension/background.js?raw";
import manifest from "../extension/manifest.json";

const URL_OK = "https://www.pathofexile.com/trade2/search/poe2/Standard/abc/live";
type Fn = (...a: any[]) => any;

let listeners: Record<string, Fn[]>;
let session: Record<string, any>;
let local: Record<string, any>;
let toTab: Fn & ReturnType<typeof vi.fn>;
let sockets: { close: ReturnType<typeof vi.fn> }[];

const event = (name: string) => ({ addListener: (f: Fn) => (listeners[name] ??= []).push(f) });
const fire = (name: string, ...a: unknown[]) => listeners[name]?.map((f) => f(...a));
const area = (store: () => Record<string, any>) => ({
  get: async (k: string) => ({ [k]: store()[k] }),
  set: async (o: object) => void Object.assign(store(), o),
});
const flush = () => new Promise((r) => setTimeout(r, 0));
const ask = (m: object) =>
  new Promise<any>((resolve) => fire("message", m, {}, resolve));

beforeEach(() => {
  listeners = {};
  session = {};
  local = {};
  sockets = [];
  toTab = vi.fn(async () => ({}));
  vi.stubGlobal("importScripts", undefined);
  vi.stubGlobal("WebSocket", class {
    readyState = 0;
    close = vi.fn();
    constructor() { sockets.push(this); }
  });
  vi.stubGlobal("chrome", {
    storage: { session: area(() => session), local: area(() => local), onChanged: event("changed") },
    tabs: {
      get: async (id: number) => ({ id, url: id === 9 ? "https://example.com" : URL_OK, title: `tab ${id}` }),
      sendMessage: toTab,
      query: async () => [{ id: 1 }],
      remove: vi.fn(),
      onRemoved: event("removed"),
      onUpdated: event("updated"),
      onActivated: event("activated"),
    },
    runtime: { onMessage: event("message"), getManifest: () => ({ version: "test" }) },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    commands: { onCommand: event("command") },
    alarms: { create: () => {}, onAlarm: event("alarm") },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("clicker background", () => {
  beforeEach(() => void new Function(clickerSrc)());

  it("starts without any app token or socket", async () => {
    const r = await ask({ type: "clicker:start", tabId: 1 });
    expect(r.state).toBe("waiting");
    expect(toTab).toHaveBeenCalledWith(1, { type: "clicker:start", maxClicks: 20, minutes: 30 });
    expect(sockets).toHaveLength(0);
  });

  it("refuses a tab that is not a trade search", async () => {
    expect((await ask({ type: "clicker:start", tabId: 9 })).error).toBeTruthy();
    expect(toTab).not.toHaveBeenCalled();
  });

  it("arms and stops each tab on its own", async () => {
    await Promise.all([ask({ type: "clicker:start", tabId: 1 }), ask({ type: "clicker:start", tabId: 2 })]);
    expect(session.clickers[1].state).toBe("waiting");
    expect(session.clickers[2].state).toBe("waiting");
    await ask({ type: "clicker:stop", tabId: 1 });
    expect(session.clickers[1].state).toBe("stopped");
    expect(session.clickers[2].state).toBe("waiting");
    expect(toTab).not.toHaveBeenCalledWith(2, expect.objectContaining({ type: "clicker:stop" }));
  });

  it("keeps state per tab on reload and close", async () => {
    await ask({ type: "clicker:start", tabId: 1 });
    fire("message", { type: "clicker:state", state: "stopped" }, { tab: { id: 5 } }, () => {});
    await flush();
    expect(session.clickers[1].state).toBe("waiting");
    fire("message", { type: "clicker:ready" }, { tab: { id: 1 } }, () => {});
    await flush();
    expect(session.clickers[1].state).toBe("stopped");
    fire("removed", 1);
    await flush();
    expect(session.clickers[1]).toBeUndefined();
  });

  it("stops every tab from the shortcut", async () => {
    await ask({ type: "clicker:start", tabId: 1 });
    await ask({ type: "clicker:start", tabId: 2 });
    fire("command", "clicker-stop");
    await flush();
    expect(Object.values(session.clickers).map((c: any) => c.state)).toEqual(["stopped", "stopped"]);
  });
});

describe("bridge", () => {
  it("reconnects on a token change only", async () => {
    local.token = "t";
    new Function(bridgeSrc)();
    await flush();
    expect(sockets).toHaveLength(1);
    fire("changed", { clickerLimits: {} }, "local");
    fire("changed", { clickers: {} }, "session");
    expect(sockets[0].close).not.toHaveBeenCalled();
    fire("changed", { token: {} }, "local");
    expect(sockets[0].close).toHaveBeenCalled();
  });
});

it("manifest lists only files that exist", () => {
  const files = Object.keys(import.meta.glob("../extension/*", { query: "?url" })).map((p) => p.split("/").pop());
  const used = [
    manifest.background.service_worker, ...manifest.background.scripts, manifest.action.default_popup,
    ...manifest.content_scripts.flatMap((c) => c.js), ...Object.values(manifest.icons),
  ];
  for (const f of used) expect(files).toContain(f);
});
