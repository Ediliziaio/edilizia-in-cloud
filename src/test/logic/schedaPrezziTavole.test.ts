import { describe, expect, it } from "vitest";
import { nomiBreviFile } from "@/lib/preventivi/nomiBreviFile";
import { nomeBreveVoce } from "@/lib/preventivi/quoteMissingData";
import { gruppiPrezziTavole, type SchedaPrezziTavole } from "@/lib/preventivi/schedaPrezziTavole";
import { confermaPrezziIndicativi } from "@/lib/preventivi/riepilogoVociSilvio";
import { emptyChatDocument, patchChatLine, type ChatDocument, type ChatLine } from "@/lib/preventivi/quoteChatDocument";

const riga = (id: string, altro: Partial<ChatLine> = {}): ChatLine => {
  const original: ChatLine["original"] = { id, title: `${id} · parete`, description: "Doppia lastra", quantity: 10, unit: "m²", quantityBasis: "Misurata sulla tavola", referenceId: null };
  return { ...original, original, reference: null, manual: false, included: false, price: null, ...altro };
};
const rif = { id: "b0000000-0000-4000-a000-000000000044", sourceId: "d2b340f0-5fac-5c1b-a53e-9e1cd60cd899", code: "CAM26_E17.010.020.A", description: "Controsoffitto", unit: "mq", price: 44, sourceName: "Prezzario Campania 2026" };
const doc: ChatDocument = { ...emptyChatDocument(), lines: [
  riga("CON 01", { reference: rif, referenceId: rif.id, price: 44 }),
  riga("PAR 01", { price: 52.17, pricing: { origin: "ai-estimate", basis: "dal prezzario" } }),
  riga("PAR 02", { price: 60, quantity: null, pricing: { origin: "ai-estimate", basis: "dal prezzario" } }),
  riga("PAR 24"), riga("altra lavorazione")] };
const scheda: SchedaPrezziTavole = { fonte: "Prezzario Campania 2026", voci: ["CON 01", "PAR 01", "PAR 02", "PAR 24"], edizioneDiversa: false, nonCompresi: [] };
const conta = (d: ChatDocument) => Object.fromEntries(gruppiPrezziTavole(d, scheda).gruppi.map(g => [g.tipo, g.ids]));

describe("scheda dei prezzi dopo la lettura delle tavole", () => {
  it("divide le voci per quello che resta da fare, senza contare le altre del preventivo", () => {
    expect(gruppiPrezziTavole(doc, scheda).totale).toBe(4);
    expect(conta(doc)).toEqual({ progetto: ["CON 01"], confermare: ["PAR 01", "PAR 02"], "senza-prezzo": ["PAR 24"], "senza-quantita": ["PAR 02"] });
  });
  it("segue le correzioni: un prezzo confermato o scritto non resta fra quelli da fare", () => {
    const dopo = patchChatLine(confermaPrezziIndicativi(doc, ["PAR 01"]), "PAR 24", { price: 30 });
    expect(conta(dopo)).toEqual({ progetto: ["CON 01"], tuoi: ["PAR 01", "PAR 24"], confermare: ["PAR 02"], "senza-quantita": ["PAR 02"] });
  });
  it("una voce tolta o sostituita esce dal conto", () => {
    expect(gruppiPrezziTavole({ ...doc, lines: doc.lines.slice(1).map(l => l.id === "PAR 24" ? { ...l, supersededBy: ["PAR 01"] } : l) }, scheda).totale).toBe(2);
  });
});

describe("nomi corti", () => {
  it("dei file mostra solo la parte che cambia", () => {
    expect(nomiBreviFile(["VMN.02_E_A_PRG_009-A_00.pdf", "VMN.02_E_A_PRG_009-B_00.pdf", "VMN.02_E_A_PRG_011_00.pdf"])).toEqual(["009-A", "009-B", "011"]);
  });
  it("lascia il nome intero quando non c’è una parte in comune o il file è uno solo", () => {
    expect(nomiBreviFile(["Pianta casa.pdf"])).toEqual(["Pianta casa"]);
    expect(nomiBreviFile(["pareti.pdf", "controsoffitti.pdf"])).toEqual(["pareti", "controsoffitti"]);
    expect(nomiBreviFile(["pianta_piano.pdf", "pianta.pdf"])).toEqual(["pianta_piano", "pianta"]);
    expect(nomiBreviFile(["pianta.pdf", "pianta.pdf"])).toEqual(["pianta", "pianta"]);
  });
  it("della voce separa la sigla dalla descrizione, solo se la sigla è corta", () => {
    expect(nomeBreveVoce("PAR 20 · controparete anti-rx · piombo 4 mm")).toEqual({ sigla: "PAR 20", resto: "controparete anti-rx · piombo 4 mm" });
    expect(nomeBreveVoce("Fornitura e posa WC e bidet")).toEqual({ sigla: null, resto: "Fornitura e posa WC e bidet" });
    expect(nomeBreveVoce("Demolizione completa del bagno esistente · piano primo")).toEqual({ sigla: null, resto: "Demolizione completa del bagno esistente · piano primo" });
  });
});
