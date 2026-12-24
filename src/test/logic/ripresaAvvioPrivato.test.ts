import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";

const html = readFileSync("index.html","utf8");
const boot = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m => m[1].includes("function recoverBootstrap"))![1];
const replace = vi.fn();

function avvia(path: string, storage = sessionStorage) {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="root"><div id="eic-initial-spinner"></div></div><div id="eic-boot-guard" style="display:none"></div>';
  const loc = Object.assign(new URL("https://app.ediliziaincloud.com"+path), { replace, reload: vi.fn() });
  const nav = { onLine: true, serviceWorker: { getRegistrations: () => new Promise(() => {}) } };
  const win = { setTimeout, __EIC_BOOT_OK__: () => {} };
  new Function("window","location","sessionStorage","navigator","document",boot)(win,loc,storage,nav,document);
  return win;
}
afterEach(() => {
  vi.clearAllTimers(); vi.useRealTimers(); replace.mockReset(); sessionStorage.clear(); document.body.innerHTML = "";
});

it.each(["/", "/azienda/calendario?mese=12#oggi"])("lo scheletro iniziale %s resta recuperabile anche con cache bloccata", async path => {
  avvia(path);
  await vi.advanceTimersByTimeAsync(10000);
  expect(document.getElementById("eic-boot-retry")).toBeTruthy();
  await vi.advanceTimersByTimeAsync(2000);
  expect(replace).toHaveBeenCalledTimes(1);
  const target = new URL(replace.mock.calls[0][0]);
  target.searchParams.delete("__recovery");
  expect(target.pathname+target.search+target.hash).toBe(path);
});

it("non ricarica in ciclo senza storage e limita anche il reset esplicito", async () => {
  avvia("/?__recovery=1", { getItem() { throw Error("blocked"); } } as unknown as Storage);
  await vi.advanceTimersByTimeAsync(30000);
  expect(replace).not.toHaveBeenCalled();
  document.getElementById("eic-boot-reset")!.click();
  await vi.advanceTimersByTimeAsync(1600);
  expect(replace).toHaveBeenCalledTimes(1);
});

it("un avvio tardivo annulla il recupero senza toccare la pagina aperta", async () => {
  const win = avvia("/");
  await vi.advanceTimersByTimeAsync(10010);
  document.getElementById("root")!.textContent="Gestionale";
  win.__EIC_BOOT_OK__();
  await vi.advanceTimersByTimeAsync(5000);
  expect(replace).not.toHaveBeenCalled();
  expect(document.getElementById("eic-boot-guard")).toBeNull();
});

it("se manca un pezzo qualunque aspetta che torni quello, poi ricarica una volta", async () => {
  const win = avvia("/azienda") as ReturnType<typeof avvia> & {
    __EIC_RECOVER_BOOT__: (reason: string, asset: string) => void;
  };
  const inizio = Date.now();
  const fetchPezzo = vi.fn(async () => {
    const tornato = Date.now() - inizio >= 2500;
    return {
      ok: tornato,
      headers: { get: () => (tornato ? "application/javascript" : "text/html; charset=utf-8") },
      text: async () => (tornato ? "export {}" : "File non trovato."),
    };
  });
  Object.assign(win, { fetch: fetchPezzo, AbortController, clearTimeout });
  win.__EIC_RECOVER_BOOT__("asset-load-error", "https://app.ediliziaincloud.com/assets-cb3/vendor-shared-BgGdmt2N.js");
  await vi.advanceTimersByTimeAsync(2500);
  expect(fetchPezzo).toHaveBeenCalledWith("/assets-cb3/vendor-shared-BgGdmt2N.js", expect.objectContaining({ cache: "reload" }));
  expect(replace).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(replace).toHaveBeenCalledTimes(1);
});

it("se manca la mappa dei file rinfresca quella, poi ricarica una volta", async () => {
  const win = avvia("/azienda") as ReturnType<typeof avvia> & {
    __EIC_RECOVER_BOOT__: (reason: string, asset: string) => void;
  };
  const fetchMappa = vi.fn(async () => ({
    ok: true,
    headers: { get: () => "text/javascript" },
    text: async () => "(function(){})()",
  }));
  Object.assign(win, { fetch: fetchMappa, AbortController, clearTimeout });
  win.__EIC_RECOVER_BOOT__("asset-load-error", "https://app.ediliziaincloud.com/assets-cb3/mappa-a1b2c3d4.js");
  await vi.advanceTimersByTimeAsync(1300);
  expect(fetchMappa).toHaveBeenCalledWith("/assets-cb3/mappa-a1b2c3d4.js", expect.objectContaining({ cache: "reload" }));
  expect(replace).toHaveBeenCalledTimes(1);
});

it.each([true, false])("verifica il modulo prima dell'unica ricarica, ripristino %s", async ripristino => {
  const win = avvia("/admin") as ReturnType<typeof avvia> & {
    __EIC_RECOVER_BOOT__: (reason: string, asset: string) => void;
  };
  const fetchEntry = vi.fn(async () => {
    const ok = ripristino && Date.now() - start >= 5000;
    return {
      ok: true,
      headers: { get: () => ok ? "application/javascript; charset=utf-8" : "text/html" },
      text: async () => ok ? "export {}" : "<html>",
    };
  });
  const start = Date.now();
  Object.assign(win, { fetch: fetchEntry, AbortController, clearTimeout });
  win.__EIC_RECOVER_BOOT__("asset-load-error", "https://app.ediliziaincloud.com/assets-cb3/index-abc.js");
  expect(document.getElementById("eic-boot-retry")).toBeTruthy();
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetchEntry).toHaveBeenCalledTimes(2);
  expect(replace).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(20000);
  expect(fetchEntry).toHaveBeenCalledTimes(ripristino ? 3 : 4);
  expect(replace).toHaveBeenCalledTimes(1);
});
