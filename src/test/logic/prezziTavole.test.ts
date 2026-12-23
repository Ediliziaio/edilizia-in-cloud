import { describe, expect, it, vi } from "vitest";
import { prezziDaPrezzario } from "@/lib/preventivi/prezziTavole";
import { confermaPrezziIndicativi, prezzoIndicativo } from "@/lib/preventivi/riepilogoVociSilvio";
import { fonteCalcolata, quotePriceLabel } from "@/lib/preventivi/quoteProposalReview";
import { wizardAiPriceSource, wizardAiPricingFromSource } from "@/lib/preventivi/wizardAiPriceSource";
import { fontePerCliente } from "@/lib/preventivi/fontePerCliente";
import { CAMPANIA_2026, TIPI_TAVOLE } from "./_campania2026";
import { risultatiDaTavole, type VoceDaTavole } from "@/lib/preventivi/vociDaTavole";
import { applyChatResult, emptyChatDocument, patchChatLine } from "@/lib/preventivi/quoteChatDocument";
import type { QuoteChatReference } from "../../../supabase/functions/_shared/quoteConversation";

const FONTE = "a0000000-0000-4000-a000-000000000001", TURNO = "11111111-1111-4111-8111-111111111111";
const voce = (id: string, titolo: string, codiciPrezzo: string[]): VoceDaTavole => ({ id, title: titolo, description: titolo, unit: "m²", quantity: 10, quantityBasis: "Misurata", codiciPrezzo, altezza: null });
const rif = (codice: string, prezzo: number, unita = "mq", descrizione = "Controsoffitto in lastre di cartongesso"): QuoteChatReference => ({ id: `b0000000-0000-4000-a000-0000000000${String(prezzo).padStart(2, "0").slice(-2)}`, sourceId: FONTE, code: codice, description: descrizione, unit: unita, price: prezzo, sourceName: "Prezzario Campania", edition: "2026" } as QuoteChatReference);
const bozza = (voci: VoceDaTavole[]) => risultatiDaTavole(voci).reduce((d, crea) => applyChatResult(d, crea(TURNO, d.revision), TURNO, null).document, emptyChatDocument());
const archivio = (...righe: QuoteChatReference[]) => vi.fn(async (codici: string[]) => ({ references: righe.filter(r => codici.includes(r.code)) }));

describe("prezzi delle tavole dal prezzario scelto", () => {
  it("collega il primo codice nell'edizione della fonte e dichiara che l'edizione è diversa", async () => {
    const voci = [voce("tav_con_01", "CON 01 · controsoffitto continuo in cartongesso", ["CAM25_E17.010.020.A", "CAM25_E17.010.020.I"])];
    const leggi = archivio(rif("CAM26_E17.010.020.A", 44));
    const esito = await prezziDaPrezzario(bozza(voci), voci, 2026, leggi);
    expect(leggi).toHaveBeenCalledWith(["CAM26_E17.010.020.A"]);
    expect(esito.document.lines[0]).toMatchObject({ price: 44, included: false, reference: { code: "CAM26_E17.010.020.A" } });
    expect(esito.collegate).toEqual(["CON 01"]); expect(esito.edizioneDiversa).toBe(true);
  });
  it("se il primo codice è solo dell'elenco prezzi del progetto non prende il secondo, che paga altro", async () => {
    const voci = [voce("tav_par_07", "PAR 07 · parete con piombo", ["ANP.ARC.007", "CAM25_H05.010.010.B"])], leggi = archivio(rif("CAM26_H05.010.010.B", 76));
    const esito = await prezziDaPrezzario(bozza(voci), voci, 2026, leggi);
    expect(leggi).not.toHaveBeenCalled(); expect(esito.document.lines[0].price).toBeNull(); expect(esito.senzaPrezzo).toEqual(["PAR 07"]);
  });
  it("con un'unità che non c'entra il prezzo resta vuoto", async () => {
    const voci = [voce("tav_con_04", "CON 04 · controsoffitto continuo", ["CAM25_E17.060.020.A"])];
    const esito = await prezziDaPrezzario(bozza(voci), voci, 2026, archivio(rif("CAM26_E17.060.020.A", 93, "cad")));
    expect(esito.document.lines[0].price).toBeNull(); expect(esito.senzaPrezzo).toEqual(["CON 04"]);
  });
  it("non tocca una voce corretta a mano e cerca al massimo tre codici per volta", async () => {
    const voci = Array.from({ length: 7 }, (_, i) => voce(`tav_con_${i}`, `CON ${i} · controsoffitto continuo in cartongesso`, [`CAM25_E17.010.02${i}.A`]));
    const doc = patchChatLine(bozza(voci), "tav_con_0", { price: 9 }), leggi = archivio(...voci.map((_, i) => rif(`CAM26_E17.010.02${i}.A`, 40 + i)));
    const esito = await prezziDaPrezzario(doc, voci, 2026, leggi);
    expect(leggi.mock.calls.every(([c]) => c.length <= 3)).toBe(true);
    expect(esito.document.lines.map(l => l.price)).toEqual([9, 41, 42, 43, 44, 45, 46]);
  });
});

describe("i tipi delle quattro tavole sul Prezzario Campania 2026", () => {
  const voci = TIPI_TAVOLE.map(([codice, descrizione, codici]): VoceDaTavole => ({ id: `tav_${codice.toLowerCase().replace(/[^a-z\d]+/g, "_")}`, title: `${codice} · ${descrizione.split(";")[0]}`.slice(0, 200), description: descrizione, unit: "m²", quantity: 10, quantityBasis: "Misurata", codiciPrezzo: codici, altezza: 2.7 }));
  const leggi = archivio(...CAMPANIA_2026), cerca = vi.fn(async () => CAMPANIA_2026);
  const prova = async (doc = bozza(voci)) => prezziDaPrezzario(doc, voci, 2026, leggi, cerca);
  const riga = (e: Awaited<ReturnType<typeof prova>>, id: string) => e.document.lines.find(l => l.id === id)!;
  it("codice del progetto dove c'è, prezzo calcolato da confermare dove non c'è, vuoto dove non c'è niente di simile", async () => {
    const esito = await prova();
    expect(esito.collegate).toEqual(["CON 01", "CON 02", "CON 03", "CON 05", "CON 06"]);
    expect(esito.daConfermare).toEqual(["PAR 01", "PAR 02", "PAR 03", "PAR 04", "PAR 05", "PAR 06", "PAR 06bis", "PAR 07", "PAR 10", "PAR 13", "PAR 23", "CON 04"]);
    expect(esito.senzaPrezzo).toEqual(["PAR 24"]);
    expect(riga(esito, "tav_con_01")).toMatchObject({ price: 44.54, reference: { code: "CAM26_E17.010.020.A" } });
    const par = riga(esito, "tav_par_07"); expect(prezzoIndicativo(par)).toBe(true);
    expect(par).toMatchObject({ price: 114.36, included: false, manual: false, reference: null });
    expect(par.pricing!.basis).toContain("CAM26_E22.010.010.B + CAM26_H05.010.010.B"); expect(par.pricing!.basis).toContain("ANP.ARC.007");
    expect(riga(esito, "tav_par_01").pricing!.basis).toMatch(/E\.I\. 60/);
  });
  it("il codice del progetto con l'unità «mc» su un controsoffitto si propone, dicendo che l'unità non torna", async () => {
    const con = riga(await prova(), "tav_con_04"); expect(con).toMatchObject({ price: 93.17, reference: null });
    expect(con.pricing!.basis).toContain("«mc»"); expect(con.pricing!.basis).toMatch(/REI 120.*REI 60/); expect(prezzoIndicativo(con)).toBe(true);
  });
  it("dice quali codici del progetto il prezzo non comprende", async () => { expect((await prova()).nonCompresi).toEqual(["CON 01: CAM25_E17.010.020.I", "CON 02: CAM25_E17.010.020.I"]); });
  it("cerca le voci simili una volta sola, e se un prezzo è già confermato non lo tocca", async () => {
    cerca.mockClear(); const prima = await prova(); expect(cerca).toHaveBeenCalledTimes(1);
    const confermato = confermaPrezziIndicativi(prima.document, ["tav_par_01"]), dopo = await prova(confermato);
    expect(riga(dopo, "tav_par_01")).toMatchObject({ price: 52.17, manual: true }); expect(dopo.daConfermare).not.toContain("PAR 01"); expect(dopo.daConfermare).toContain("PAR 02");
  });
  it("dopo la conferma la riga dice ancora da quali codici viene; se il prezzo cambia a mano non più", async () => {
    const doc = confermaPrezziIndicativi((await prova()).document, ["tav_par_07"]), par = doc.lines.find(l => l.id === "tav_par_07")!;
    expect(par).toMatchObject({ price: 114.36, pricing: { origin: "manual" } }); expect(prezzoIndicativo(par)).toBe(false);
    expect(fonteCalcolata(par)).toBe("CAM26_E22.010.010.B + CAM26_H05.010.010.B · Prezzario Campania 2026"); expect(par.pricing!.basis).toContain("2,20/2,70"); expect(par.pricing!.basis).not.toContain("Da confermare");
    expect(fontePerCliente(wizardAiPriceSource(par))).toBeNull();
    expect(fonteCalcolata(patchChatLine(doc, "tav_par_07", { price: 120 }).lines.find(l => l.id === "tav_par_07")!)).toBeNull();
  });
  it("un altro prezzario non lascia in giro i prezzi calcolati dal primo", async () => {
    const soloPareti = voci.filter(v => v.id === "tav_par_01"), prima = await prezziDaPrezzario(bozza(soloPareti), soloPareti, 2026, leggi, cerca);
    const dopo = await prezziDaPrezzario(prima.document, soloPareti, 2026, leggi, async () => []);
    expect(dopo.document.lines[0].price).toBeNull(); expect(dopo.senzaPrezzo).toEqual(["PAR 01"]);
  });
  it("il prezzo calcolato resta riconoscibile dopo il passaggio nel computo e non si stampa al cliente", async () => {
    const par = riga(await prova(), "tav_par_07"), fonte = wizardAiPriceSource(par)!;
    expect(quotePriceLabel(par)).toBe("Stima indicativa dal prezzario"); expect(fontePerCliente(quotePriceLabel(par))).toBeNull(); expect(fonte).not.toMatch(/AI/); expect(fontePerCliente(fonte)).toBeNull();
    expect(wizardAiPricingFromSource(fonte)).toMatchObject({ origin: "ai-estimate" });
    expect(fonteCalcolata(par)).toBe("CAM26_E22.010.010.B + CAM26_H05.010.010.B · Prezzario Campania 2026");
    expect(fonteCalcolata({ ...par, pricing: wizardAiPricingFromSource(fonte) })).toBe("CAM26_E22.010.010.B + CAM26_H05.010.010.B · Prezzario Campania 2026");
  });
});
