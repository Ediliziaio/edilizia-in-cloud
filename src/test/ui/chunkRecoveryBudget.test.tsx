import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn() }));
const KEY = "_chunk_err_reload_v2";
const MAIN_KEY = "vite_preload_recovered_v2";
const NOW = 1796307600000;
const BASE = "https://app.test/azienda/ordini?filtro=attivi#riga";
const actualWindow = window;
const replace = vi.fn();
const getRegistrations = vi.fn();
let href: string;
async function freshDocument(url = BASE) {
  vi.resetModules();
  href = url;
  return { recovery: await import("@/lib/chunkRecovery"), ErrorBoundary: (await import("@/components/error/ErrorBoundary")).ErrorBoundary };
}
function show(ErrorBoundary: typeof import("@/components/error/ErrorBoundary").ErrorBoundary) {
  const boundary = new ErrorBoundary({ children: null });
  boundary.state = ErrorBoundary.getDerivedStateFromError(new TypeError("Failed to fetch dynamically imported module: https://app.test/old.js"));
  boundary.render();
  boundary.componentDidCatch(boundary.state.error!, { componentStack: "" });
  return boundary;
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW); vi.clearAllMocks(); sessionStorage.clear();
  href = BASE;
  vi.stubGlobal("window", new Proxy(actualWindow, { get(target, key) {
    if (key === "location") return { get href() { return href; }, replace };
    return Reflect.get(target, key, target);
  } }));
  getRegistrations.mockResolvedValue([]);
  vi.stubGlobal("navigator", { serviceWorker: { getRegistrations } });
  vi.stubGlobal("caches", { keys: async (): Promise<string[]> => [] });
});
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); });

describe("budget unico del recupero chunk", () => {
  it.each(["read-write", "write-only"])("senza storage (%s) si ferma dopo tre documenti", async (blocked) => {
    if (blocked === "read-write") vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("storage disabled"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("storage disabled"); });
    let url = BASE;
    for (let count = 0; count < 4; count++) {
      const { ErrorBoundary, recovery } = await freshDocument(url);
      expect(recovery.chunkRecoveryState().count).toBe(count);
      show(ErrorBoundary);
      await vi.advanceTimersByTimeAsync([1500, 5000, 12000, 60000][count]);
      expect(replace).toHaveBeenCalledTimes(Math.min(count + 1, 3));
      url = replace.mock.calls.at(-1)![0];
      expect(new URL(url).pathname).toBe("/azienda/ordini");
      expect(new URL(url).searchParams.get("filtro")).toBe("attivi");
      expect(new URL(url).hash).toBe("#riga");
    }
  });

  it("main vince la corsa: il timer dell'ErrorBoundary non ricarica una seconda volta", async () => {
    const { ErrorBoundary, recovery } = await freshDocument();
    show(ErrorBoundary);
    recovery.reloadChunkForDeploy();
    recovery.reloadChunkForDeploy();
    await vi.advanceTimersByTimeAsync(60000);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(new URL(replace.mock.calls[0][0]).searchParams.has("__recovery")).toBe(true);
    expect(recovery.chunkRecoveryState().count).toBe(1);
  });

  it("ErrorBoundary vince: main non scavalca la pulizia pendente né consuma un altro tentativo", async () => {
    const pending = new Promise<never>(() => {});
    getRegistrations.mockReturnValue(pending);
    const { ErrorBoundary, recovery } = await freshDocument();
    show(ErrorBoundary);
    await vi.advanceTimersByTimeAsync(1500);
    recovery.reloadChunkForDeploy();
    expect(replace).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(new URL(replace.mock.calls[0][0]).searchParams.has("_cb")).toBe(true);
    expect(recovery.chunkRecoveryState().count).toBe(1);
  });

  it("tre recuperi Vite con storage bloccato non diventano sei passando al boundary", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("disabled"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("disabled"); });
    let url = BASE;
    for (let count = 0; count < 3; count++) {
      const { recovery } = await freshDocument(url);
      recovery.reloadChunkForDeploy();
      url = replace.mock.calls.at(-1)![0];
    }
    const { ErrorBoundary, recovery } = await freshDocument(url);
    show(ErrorBoundary); recovery.reloadChunkForDeploy();
    await vi.advanceTimersByTimeAsync(60000);
    expect(replace).toHaveBeenCalledTimes(3);
  });

  it.each(["old", "future", "negative", "string", "fraction", "garbage"])("ignora un contatore invalido o scaduto: %s", async (kind) => {
    const state = kind === "old" ? { count: 3, firstAt: NOW - 300000 }
      : kind === "future" ? { count: 3, firstAt: NOW + 1 }
      : kind === "negative" ? { count: -1, firstAt: NOW }
      : kind === "string" ? { count: "3", firstAt: NOW }
      : kind === "fraction" ? { count: 1.5, firstAt: NOW }
      : null;
    sessionStorage.setItem(KEY, kind === "garbage" ? "[broken" : JSON.stringify(state));
    const raw = state ? `${kind === "string" ? JSON.stringify(state.count) : state.count}:${state.firstAt}` : "garbage";
    const { recovery } = await freshDocument(`${BASE.split('#')[0]}&_chunk_recovery=${encodeURIComponent(raw)}#riga`);
    expect(recovery.chunkRecoveryState().count).toBe(0);
  });

  it("conserva il maggiore dei due contatori precedenti e quello URL", async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ count: 1, firstAt: NOW - 4000 }));
    sessionStorage.setItem(MAIN_KEY, JSON.stringify({ count: 2, firstAt: NOW - 2000 }));
    const { recovery } = await freshDocument(`${BASE.split('#')[0]}&_chunk_recovery=3:${NOW - 1000}`);
    expect(recovery.chunkRecoveryState()).toEqual({ count: 3, firstAt: NOW - 1000 });
    recovery.reloadChunkForDeploy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("un valore numerico sopra soglia rimane chiuso", async () => {
    const { recovery } = await freshDocument(`${BASE.split('#')[0]}&_chunk_recovery=99:${NOW}`);
    expect(recovery.chunkRecoveryState().count).toBe(3);
    expect(recovery.reserveChunkRecovery()).toBeNull();
  });

  it("la rimozione di __recovery al bootstrap non perde il budget URL", async () => {
    const { recovery } = await freshDocument();
    recovery.reloadChunkForDeploy();
    const url = new URL(replace.mock.calls[0][0]);
    url.searchParams.delete("__recovery");
    sessionStorage.clear();
    const next = await freshDocument(url.href);
    expect(next.recovery.chunkRecoveryState().count).toBe(1);
  });

  it("offre subito il recupero e il click anticipa il timer senza un secondo reload", async () => {
    const { ErrorBoundary } = await freshDocument();
    render(<ErrorBoundary><MissingPage /></ErrorBoundary>);
    fireEvent.click(screen.getByRole("button", { name: "Ricarica adesso" }));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(replace).toHaveBeenCalledTimes(1);
    const url = new URL(replace.mock.calls[0][0]);
    expect(url.pathname).toBe("/azienda/ordini");
    expect(url.searchParams.get("filtro")).toBe("attivi");
    expect(url.hash).toBe("#riga");
  });

  it("il click manuale dopo il limite riparte da uno anche senza storage", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("disabled"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("disabled"); });
    const { recovery } = await freshDocument(`${BASE.split('#')[0]}&_chunk_recovery=3:${NOW}`);
    expect(recovery.reserveChunkRecovery()).toBeNull();
    expect(recovery.resetChunkRecovery()).toBe(true);
    recovery.reloadChunkForDeploy();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(new URL(replace.mock.calls[0][0]).searchParams.get("_chunk_recovery")).toBe(`1:${NOW}`);
    recovery.reloadChunkForDeploy();
    expect(replace).toHaveBeenCalledTimes(1);
  });
});

function MissingPage(): React.ReactElement {
  throw new TypeError("Failed to fetch dynamically imported module: https://app.test/old.js");
}

describe("ciclo di vita reale del boundary", () => {
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

  it.each(["unmount", "reset"])("%s prima del backoff non pulisce e non ricarica una pagina sana", async (action) => {
    const { ErrorBoundary, recovery } = await freshDocument();
    const mounted = render(<ErrorBoundary resetKey="old"><MissingPage /></ErrorBoundary>);
    expect(screen.getByText("Aggiornamento in corso…")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1499));
    if (action === "unmount") mounted.unmount();
    else mounted.rerender(<ErrorBoundary resetKey="new"><p>Pagina sana</p></ErrorBoundary>);
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(getRegistrations).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(recovery.chunkRecoveryState().count).toBe(0);
    if (action === "reset") expect(screen.getByText("Pagina sana")).toBeTruthy();
  });

  it.each(["unmount", "reset"])("%s con pulizia pendente rilascia la riserva e ignora la risposta tardiva", async (action) => {
    let resolve!: (registrations: unknown[]) => void;
    const unregister = vi.fn();
    getRegistrations.mockReturnValue(new Promise(done => { resolve = done; }));
    const { ErrorBoundary, recovery } = await freshDocument();
    const mounted = render(<ErrorBoundary resetKey="old"><MissingPage /></ErrorBoundary>);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(getRegistrations).toHaveBeenCalledTimes(1);
    if (action === "unmount") mounted.unmount();
    else mounted.rerender(<ErrorBoundary resetKey="new"><p>Pagina sana</p></ErrorBoundary>);
    resolve([{ unregister }]);
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(unregister).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(recovery.chunkRecoveryState().count).toBe(0);
    recovery.reloadChunkForDeploy();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(recovery.chunkRecoveryState().count).toBe(1);
  });

  it("il click manuale riprova dopo una navigazione annullata e invalida le callback vecchie", async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ count: 3, firstAt: NOW }));
    let resolve!: (registrations: unknown[]) => void;
    const unregister = vi.fn();
    getRegistrations.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValue([]);
    const { ErrorBoundary } = await freshDocument();
    render(<ErrorBoundary><MissingPage /></ErrorBoundary>);
    const button = screen.getByRole("button", { name: "Ricarica adesso" });
    fireEvent.click(button);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(replace).toHaveBeenCalledTimes(1); // beforeunload può lasciarci nello stesso documento.
    fireEvent.click(button);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(replace).toHaveBeenCalledTimes(2);
    resolve([{ unregister }]);
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(unregister).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(2);
    expect(new URL(replace.mock.calls[1][0]).searchParams.get("_chunk_recovery")).toBe(`1:${NOW + 1500}`);
  });
});

describe("crawler: nessun reload, nessun URL duplicato", () => {
  afterEach(() => { delete (actualWindow as unknown as { __EIC_IS_CRAWLER__?: boolean }).__EIC_IS_CRAWLER__; });

  it("con __EIC_IS_CRAWLER__ né il deploy né l'ErrorBoundary ricaricano", async () => {
    (actualWindow as unknown as { __EIC_IS_CRAWLER__?: boolean }).__EIC_IS_CRAWLER__ = true;
    const { recovery, ErrorBoundary } = await freshDocument();
    expect(recovery.reserveChunkRecovery()).toBeNull();
    recovery.reloadChunkForDeploy();
    show(ErrorBoundary);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("la regex di index.html riconosce i crawler e lascia stare i telefoni veri", async () => {
    const { readFileSync } = await import("node:fs");
    const html = readFileSync("index.html", "utf8");
    const fonte = html.match(/__EIC_IS_CRAWLER__ = (\/.+\/i)/)?.[1];
    expect(fonte).toBeTruthy();
    const re = new Function(`return ${fonte}`)() as RegExp;
    for (const ua of [
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0)",
    ]) expect(re.test(ua)).toBe(true);
    for (const ua of [
      "Mozilla/5.0 (Linux; Android 9; CUBOT X19) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0.0.0 Safari/537.36",
    ]) expect(re.test(ua)).toBe(false);
  });
});
