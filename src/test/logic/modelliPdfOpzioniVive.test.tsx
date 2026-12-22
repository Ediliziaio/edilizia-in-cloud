// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Ogni opzione della pagina Modelli PDF deve cambiare davvero il documento (22/12/2026).
 *
 * «Righe alternate nelle tabelle» si accendeva su dieci documenti e in sette non faceva niente: nessuno se n'era
 * accorto perché il salvataggio riusciva e l'anteprima, semplicemente, restava uguale. Qui si genera il PDF vero con
 * ogni opzione cambiata e lo si confronta con quello standard.
 */
Object.defineProperty(globalThis, "fetch", { value: async (u: string) => ({ ok: true, arrayBuffer: async () => Uint8Array.from(atob(String(u).split(",")[1] ?? ""), (c) => c.charCodeAt(0)).buffer }) });
import { afterAll, beforeAll, describe, it, vi, expect } from "vitest";
import { coloreNelPdf, sfondoLeggibile } from "@/lib/modelliPdf/colori";
import { testoDocumento, testiDocumento } from "../../../supabase/functions/_shared/testoDocumento";
vi.mock("@/integrations/supabase/client", () => {
  const q: any = new Proxy(function () {}, { get: (_t, k) => k === "then" ? (r: any) => r({ data: null, error: null }) : () => q, apply: () => q });
  return { supabase: q };
});
import { TIPI_MODELLI_PDF, modelloPdfStandard, type ModelloPdf, type TipoModelloPdf } from "@/lib/modelliPdf/catalogo";
import { documentoEsempio, rendicontoEsempio, anteprimaModello, type EsempioAnteprima } from "@/lib/modelliPdf/anteprima";
import { creaPdfOperativo } from "@/lib/documentiOperativi/pdf";
const az: any = { id: "00000000-0000-4000-8000-000000000009", name: "Azienda Prova", business_name: "Azienda Prova S.r.l.", brand_primary_color: "#aa3300" };
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const VAR: Record<string, Partial<ModelloPdf>> = {
  titolo: { titolo: "TITOLO MIO" }, colore: { colore: "#00aa55" }, carattere: { carattere: "times" },
  mostraLogo: { mostraLogo: false }, scalaLogo: { scalaLogo: 150 }, allineamentoLogo: { allineamentoLogo: "right" as any }, margine: { margine: 10 }, dimensioneTesto: { dimensioneTesto: 8 },
  coloreRiquadri: { coloreRiquadri: "#ffeeaa" }, righeAlternate: { righeAlternate: true }, numerazione: { numerazione: false },
  notaPagina: { notaPagina: "NOTA" }, introduzione: { introduzione: "INTRO" }, conclusione: { conclusione: "FINE" }, condizioni: { condizioni: "COND" },
  mostraDaIndicare: { mostraDaIndicare: false }, mostraFirma: { mostraFirma: false }, etichettaFirma: { etichettaFirma: "FIRMA QUI" }, raggruppamentoPeriodo: { raggruppamentoPeriodo: "persona" },
};
const pulisci = (s: string) => s.replace(/\/(CreationDate|ModDate)[^\n>]*/g, "").replace(/\/ID\s*\[[^\]]*\]/g, "");
const h = async (tipo: any, m: ModelloPdf, esempio: EsempioAnteprima = "prezzi", logo = true) => {
  if (["rapportino", "fine_lavori", "rendiconto_appalto"].includes(tipo)) {
    const b = await anteprimaModello(tipo, m, { ...az, logo_url: logo ? PNG : null });
    const buf: ArrayBuffer = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result as ArrayBuffer); f.onerror = no; f.readAsArrayBuffer(b); });
    const grezzo = new TextDecoder("latin1").decode(buf); if (!grezzo.startsWith("%PDF") || grezzo.length < 1500) throw new Error("non PDF " + grezzo.slice(0, 40));
    return pulisci(grezzo);
  }
  const d = tipo.startsWith("rendiconto") ? rendicontoEsempio(tipo, m.raggruppamentoPeriodo) : documentoEsempio(tipo, esempio);
  return pulisci(creaPdfOperativo(d, az, logo ? PNG : undefined, m).output());
};

const RAPPORTI = ["condizioni", "mostraDaIndicare", "mostraFirma", "etichettaFirma", "raggruppamentoPeriodo"];
/** Le opzioni che su quel documento non esistono: la pagina non le mostra, tranne dove è scritto. */
const NON_PREVISTE: Record<TipoModelloPdf, string[]> = {
  materiali: ["raggruppamentoPeriodo"], servizi: ["raggruppamentoPeriodo"], richiesta: ["raggruppamentoPeriodo"],
  trasporti: ["mostraDaIndicare", "raggruppamentoPeriodo"], economia: ["mostraDaIndicare", "raggruppamentoPeriodo"],
  rapportino: RAPPORTI, fine_lavori: RAPPORTI,
  rendiconto_giorno: ["mostraDaIndicare", "raggruppamentoPeriodo"], rendiconto_periodo: ["mostraDaIndicare"],
  rendiconto_appalto: ["mostraDaIndicare", "raggruppamentoPeriodo"],
};
// L'ora entra nel PDF (anche dentro i blocchi compressi): con l'orologio che corre ogni opzione «cambiava» il documento.
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-06T12:00:00Z") }); });
afterAll(() => { vi.useRealTimers(); });
describe("ogni opzione cambia il PDF", () => {
  it.each(TIPI_MODELLI_PDF)("%s", async (tipo) => {
    const std = modelloPdfStandard(tipo);
    // Il riquadro da compilare c'è solo quando il documento parte senza prezzi.
    const esempio = tipo === "materiali" || tipo === "servizi" ? "senza_prezzi" : "prezzi";
    const base = await h(tipo, std, esempio);
    expect(await h(tipo, std, esempio)).toBe(base); // stesso modello, stesso PDF: il confronto ha senso
    const senzaEffetto: string[] = [];
    for (const [nome, valore] of Object.entries(VAR))
      if ((await h(tipo, { ...std, ...valore }, esempio)) === base) senzaEffetto.push(nome);
    expect(senzaEffetto.filter((n) => !NON_PREVISTE[tipo].includes(n))).toEqual([]);
  }, 60_000);
});

describe("righe alternate", () => {
  const operazioni = (m: Partial<ModelloPdf>, esempio: EsempioAnteprima = "prezzi") => {
    const pdf = creaPdfOperativo(documentoEsempio("materiali", esempio), az, undefined, { ...modelloPdfStandard("materiali"), ...m });
    return { pagine: pdf.getNumberOfPages(), testo: pdf.output() };
  };
  it("un documento di più pagine resta della stessa lunghezza", () => {
    const senza = operazioni({}, "lungo"), con = operazioni({ righeAlternate: true }, "lungo");
    expect(senza.pagine).toBeGreaterThan(1);
    expect(con.pagine).toBe(senza.pagine);
  }, 30_000);
});

describe("la nota di pagina lunga resta leggibile", () => {
  it("va a capo a 6,5 punti invece di rimpicciolirsi", () => {
    const nota = "Ufficio acquisti di sede centrale e succursali, acquisti@azienda-di-prova.it, telefono 02 12345678 interno 3, lunedì-venerdì";
    const pdf = creaPdfOperativo(documentoEsempio("materiali"), az, undefined, { ...modelloPdfStandard("materiali"), notaPagina: nota }).output();
    const corpi = [...pdf.matchAll(/\/F\d+ ([\d.]+) Tf/g)].map((x) => Number(x[1]));
    expect(corpi.length).toBeGreaterThan(5);
    expect(Math.min(...corpi)).toBeGreaterThanOrEqual(6);
  }, 30_000);
});

describe("i testi incollati da WhatsApp e da Word", () => {
  it("i simboli diventano l'equivalente stampabile, i pallini restano, le emoji spariscono", () => {
    expect(testoDocumento("• spessore ≥ 5 − 3 cm ✓ 😀 Łódź")).toBe("• spessore >= 5 - 3 cm Lódz");
  });
  it("quello che i caratteri del PDF non hanno si vede che manca", () => {
    expect(testoDocumento("تم العمل: 3 ore")).toMatch(/^\?+ \?+: 3 ore$/);
  });
  it("non tocca immagini e indirizzi, né gli oggetti che non sono dati", () => {
    const data = new Date(0);
    expect(testiDocumento({ logo: "data:≥", sito: "https://a.it/≥", righe: [{ d: "a ≥ b", n: 2 }], data }))
      .toEqual({ logo: "data:≥", sito: "https://a.it/≥", righe: [{ d: "a >= b", n: 2 }], data });
  });
});

describe("il colore mostrato è quello che esce", () => {
  const azienda = { id: "azienda-qualsiasi", brand_primary_color: "#aa3300" };
  it("senza scelta è il colore dell'azienda", () => {
    expect(coloreNelPdf("", azienda)).toEqual({ effettivo: "#AA3300", motivo: null });
  });
  it("uno troppo chiaro si dichiara", () => {
    expect(coloreNelPdf("#ffee00", azienda).motivo).toBe("chiaro");
    expect(coloreNelPdf("#165c55", azienda).motivo).toBeNull();
  });
  it("chi ha una grafica propria tiene la sua", () => {
    expect(coloreNelPdf("#aa3300", { id: "7c87c209-7868-42d0-ad98-6c95ac6de196" }).motivo).toBe("veste");
  });
  it("uno sfondo scuro si segnala", () => {
    expect(sfondoLeggibile("")).toBe(true);
    expect(sfondoLeggibile("#edf5f3")).toBe(true);
    expect(sfondoLeggibile("#1f3a5d")).toBe(false);
  });
});
