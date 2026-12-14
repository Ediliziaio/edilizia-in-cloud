import { afterEach, describe, expect, it, vi } from "vitest";
import { annotaAssetFallito, assetDaControllare, riparaCacheAssets } from "@/lib/riparaCacheAssets";

const radice = () => `${window.location.origin}/assets-cb3`;
const js = (codice = "") => new Response(codice, { headers: { "content-type": "application/javascript" } });
const html = () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
afterEach(() => vi.unstubAllGlobals());

describe("riparazione della cache degli asset", () => {
  it("prende l'indirizzo dal messaggio d'errore e toglie la query del nuovo tentativo", () => {
    annotaAssetFallito(new TypeError(`Failed to fetch dynamically imported module: ${radice()}/a.js?__chunk_retry=1`));
    annotaAssetFallito(new Error("Unable to preload CSS for /assets-cb3/a.css"));
    annotaAssetFallito(new Error("Failed to fetch dynamically imported module: https://altrove.test/assets-cb3/x.js"));
    expect(assetDaControllare()).toEqual([`${radice()}/a.js`, `${radice()}/a.css`]);
  });

  it("riscarica saltando la cache solo il file sbagliato, anche se è una dipendenza", async () => {
    const chiesti: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, opzioni?: RequestInit) => {
      chiesti.push(`${url.split("/").pop()}${opzioni?.cache === "reload" ? " reload" : ""}`);
      if (url.endsWith("/pagina.js")) return js('import{a}from"./sana.js";import"./rotta.js";export{a}');
      if (url.endsWith("/rotta.js")) return opzioni?.cache === "reload" ? js() : html();
      return js();
    }));
    await riparaCacheAssets([`${radice()}/pagina.js`], new AbortController().signal);
    expect(chiesti.sort()).toEqual(["pagina.js", "rotta.js", "rotta.js reload", "sana.js"]);
  });

  it("si ferma quando scade l'attesa", async () => {
    const chiedi = vi.fn();
    vi.stubGlobal("fetch", chiedi);
    const controllo = new AbortController();
    controllo.abort();
    await riparaCacheAssets([`${radice()}/pagina.js`], controllo.signal);
    expect(chiedi).not.toHaveBeenCalled();
  });
});

describe("il ricaricamento aspetta la riparazione, ma non per sempre", () => {
  it("ricarica dopo 8 secondi se i file non rispondono, una volta sola", async () => {
    vi.useFakeTimers();
    const replace = vi.fn();
    const vera = window;
    vi.stubGlobal("window", new Proxy(vera, { get(t, k) {
      if (k === "location") return { href: "https://app.test/azienda", origin: "https://app.test", replace };
      return Reflect.get(t, k, t);
    } }));
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    annotaAssetFallito(new Error("Failed to fetch dynamically imported module: https://app.test/assets-cb3/lento.js"));
    const recupero = await import("@/lib/chunkRecovery");
    recupero.reloadChunkForDeploy();
    await vi.advanceTimersByTimeAsync(7999);
    expect(replace).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(replace).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    sessionStorage.clear();
  });
});
