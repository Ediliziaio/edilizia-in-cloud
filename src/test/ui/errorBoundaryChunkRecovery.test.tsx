import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La riparazione della cache ha i suoi test: qui si provano budget e pulizia.
vi.mock("@/lib/riparaCacheAssets", () => ({ annotaAssetFallito: vi.fn(), assetDaControllare: (): string[] => [], riparaCacheAssets: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn() }));
let ErrorBoundary: typeof import("@/components/error/ErrorBoundary").ErrorBoundary;

const never = () => new Promise<never>(() => {});
const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

// Esegue render() e i timer del componente reale: nessuna copia del recupero.
// La finestra controllata permette di osservare replace senza navigare jsdom.
function showMissingChunk() {
  const boundary = new ErrorBoundary({ children: null });
  boundary.state = ErrorBoundary.getDerivedStateFromError(
    new TypeError("Failed to fetch dynamically imported module: https://app.test/assets/old.js"),
  );
  const fallback = boundary.render();
  boundary.componentDidCatch(boundary.state.error!, { componentStack: "" });
  return { boundary, fallback };
}

describe("recupero di un chunk mancante", () => {
  const replace = vi.fn();
  const getRegistrations = vi.fn();
  const keys = vi.fn();
  const deleteCache = vi.fn();
  beforeEach(async () => {
    vi.resetModules();
    ErrorBoundary = (await import("@/components/error/ErrorBoundary")).ErrorBoundary;
    vi.useFakeTimers();
    vi.clearAllMocks();
    sessionStorage.clear();
    vi.stubGlobal("window", {
      location: { href: "https://app.test/azienda/ordini?filtro=attivi#riga", replace },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    getRegistrations.mockResolvedValue([]);
    keys.mockResolvedValue([]);
    deleteCache.mockResolvedValue(true);
    vi.stubGlobal("navigator", { serviceWorker: { getRegistrations } });
    vi.stubGlobal("caches", { keys, delete: deleteCache });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it.each(["getRegistrations", "unregister", "keys", "delete"])(
    "ricarica anche se %s non termina", async (stage) => {
      if (stage === "getRegistrations") getRegistrations.mockImplementation(never);
      if (stage === "unregister") getRegistrations.mockResolvedValue([{ unregister: never }]);
      if (stage === "keys") keys.mockImplementation(never);
      if (stage === "delete") { keys.mockResolvedValue(["old"]); deleteCache.mockImplementation(never); }
      showMissingChunk();
      await vi.advanceTimersByTimeAsync(1499);
      expect(replace).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1500);
      expect(replace).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(replace).toHaveBeenCalledTimes(1);
      const url = new URL(replace.mock.calls[0][0]);
      expect(url.pathname).toBe("/azienda/ordini");
      expect(url.searchParams.get("filtro")).toBe("attivi");
      expect(url.hash).toBe("#riga");
      expect(url.searchParams.has("_cb")).toBe(true);
      expect(JSON.parse(sessionStorage.getItem("_chunk_err_reload_v2")!).count).toBe(1);
    },
  );

  it("con pulizia conclusa ricarica senza aspettare la scadenza", async () => {
    const unregister = vi.fn().mockResolvedValue(true);
    getRegistrations.mockResolvedValue([{ unregister }]);
    keys.mockResolvedValue(["old"]);
    showMissingChunk();
    await vi.advanceTimersByTimeAsync(1500);
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith("old");
    expect(replace).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15000);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it.each(["reject", "throw"])("ricarica se la pulizia fallisce: %s", async (mode) => {
    getRegistrations.mockImplementation(() => {
      if (mode === "throw") throw Error("SW unavailable");
      return Promise.reject(Error("SW unavailable"));
    });
    showMissingChunk();
    await vi.advanceTimersByTimeAsync(1500);
    expect(replace).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15000);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("la risoluzione tardiva non provoca una seconda navigazione", async () => {
    const pending = deferred();
    getRegistrations.mockReturnValue(pending.promise);
    showMissingChunk();
    await vi.advanceTimersByTimeAsync(3000);
    expect(replace).toHaveBeenCalledTimes(1);
    pending.resolve([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("più render dello stesso errore prenotano un solo recupero", async () => {
    const { boundary } = showMissingChunk();
    boundary.render();
    boundary.render();
    await vi.advanceTimersByTimeAsync(15000);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStorage.getItem("_chunk_err_reload_v2")!).count).toBe(1);
  });

  it("mantiene il backoff e si ferma dopo tre tentativi", async () => {
    for (const [count, delay] of [[0, 1500], [1, 5000], [2, 12000]]) {
      vi.resetModules();
      ErrorBoundary = (await import("@/components/error/ErrorBoundary")).ErrorBoundary;
      sessionStorage.setItem("_chunk_err_reload_v2", JSON.stringify({ count, firstAt: Date.now() }));
      showMissingChunk();
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(replace).toHaveBeenCalledTimes(count);
      await vi.advanceTimersByTimeAsync(1);
      expect(replace).toHaveBeenCalledTimes(count + 1);
    }
    vi.resetModules();
    ErrorBoundary = (await import("@/components/error/ErrorBoundary")).ErrorBoundary;
    showMissingChunk();
    await vi.advanceTimersByTimeAsync(60000);
    expect(replace).toHaveBeenCalledTimes(3);
  });

  it("gli errori applicativi normali non ricaricano la pagina", async () => {
    const boundary = new ErrorBoundary({ children: null });
    boundary.state = ErrorBoundary.getDerivedStateFromError(Error("Errore dati"));
    boundary.render();
    await vi.advanceTimersByTimeAsync(60000);
    expect(replace).not.toHaveBeenCalled();
  });
});
