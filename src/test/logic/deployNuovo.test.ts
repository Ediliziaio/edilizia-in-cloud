import { describe, expect, it } from "vitest";
import { deployNuovo, scriptPrincipale } from "@/lib/deployNuovo";

const html = (hash: string) => `<!doctype html><html><head><script type="module" crossorigin src="/assets/index-${hash}.js"></script></head><body></body></html>`;
const risposta = (corpo: string, ok = true) => (async () => ({ ok, text: async () => corpo })) as unknown as typeof fetch;

describe("deployNuovo", () => {
  it("legge lo script principale", () => {
    expect(scriptPrincipale(html("AbC123"))).toBe("/assets/index-AbC123.js");
    expect(scriptPrincipale("<html></html>")).toBeNull();
  });
  it("stessa versione online: non si ricarica (modulo rotto su questo browser)", async () => {
    expect(await deployNuovo(risposta(html("aaa")), "/assets/index-aaa.js")).toBe(false);
  });
  it("versione nuova online: si ricarica", async () => {
    expect(await deployNuovo(risposta(html("bbb")), "/assets/index-aaa.js")).toBe(true);
  });
  it("senza rete o risposta strana: non si ricarica", async () => {
    expect(await deployNuovo((async () => { throw new TypeError("Load failed"); }) as unknown as typeof fetch, "/assets/index-aaa.js")).toBe(false);
    expect(await deployNuovo(risposta("", false), "/assets/index-aaa.js")).toBe(false);
  });
  it("in sviluppo (nessun hash) si ricarica come prima", async () => {
    expect(await deployNuovo(risposta(""), null)).toBe(true);
  });
});

describe("deployNuovo: pagina coi nomi stabili", () => {
  const pagina = (versione: string, avviata = "") => `<!doctype html><html><head>
    <!-- versione: <script type="module" crossorigin src="/assets-cb3/index-${versione}.js"></script> -->
    <link rel="preload" as="script" crossorigin href="/assets-cb3/index-nuovo${versione}.js">
    <script defer fetchpriority="high" src="/assets-cb3/mappa-${versione}.js"></script>${avviata}</head><body></body></html>`;
  // Quello che la mappa inserisce in fondo alla testata quando l'app parte.
  const partita = '<script type="importmap">{}</script><script type="module" crossorigin="" src="/assets-cb3/index-altronome.js"></script>';

  it("il nome della versione è quello del commento, anche ad app partita", () => {
    expect(scriptPrincipale(pagina("Uno12345"))).toBe("/assets-cb3/index-Uno12345.js");
    document.documentElement.innerHTML = pagina("Uno12345", partita);
    expect(scriptPrincipale(document.documentElement.outerHTML)).toBe("/assets-cb3/index-Uno12345.js");
  });
  it("stessa versione: non si ricarica. Versione nuova: si ricarica", async () => {
    const attuale = scriptPrincipale(pagina("Uno12345", partita));
    expect(await deployNuovo(risposta(pagina("Uno12345")), attuale)).toBe(false);
    expect(await deployNuovo(risposta(pagina("Due12345")), attuale)).toBe(true);
  });
  it("una pagina pubblica della stessa versione non sembra un aggiornamento, e una scheda aperta da prima sì", async () => {
    const pubblica = '<script type="module" crossorigin src="/assets-cb3/index-Uno12345.js"></script>';
    expect(await deployNuovo(risposta(pubblica), scriptPrincipale(pagina("Uno12345", partita)))).toBe(false);
    expect(await deployNuovo(risposta(pagina("Uno12345")), "/assets-cb3/index-Vecchio1.js")).toBe(true);
  });
});

describe("deployNuovo: cartella degli asset con suffisso", () => {
  it("riconosce /assets-cb3/index-…", () => {
    expect(scriptPrincipale('<script type="module" crossorigin src="/assets-cb3/index-DhodoIQa.js"></script>')).toBe("/assets-cb3/index-DhodoIQa.js");
  });
});
