/**
 * Un guscio solo per i dieci preventivatori di settore, e le regole che ci stanno sotto: capitoli e voci che si
 * riordinano (e restano riordinati riaprendo), cosa manca prima di inviare, i totali della barra, l'IVA mista.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { spostaCapitolo, spostaVoceNelCapitolo } from "@/lib/moduli/capitoliComputo";
import { mancanzeDelPreventivo } from "@/lib/preventivatore/mancanze";
import { totaliInBarra } from "@/lib/preventivatore/anteprima";
import { anteprimaComputo } from "@/lib/preventivatore/anteprimaComputo";
import { calcRigaImporto, calcTotaliComputo } from "@/lib/ristrutturazione/calcoli";

const voce = (id: string, capitolo: string, ordine: number) => ({ id, capitolo_nome: capitolo, ordine });
const voci = [voce("a", "Demolizioni", 0), voce("b", "Impianti", 1), voce("c", "Demolizioni", 2), voce("d", "Finiture", 3)];

describe("riordino", () => {
  it("una voce si sposta dentro il suo capitolo e `ordine`, che è ciò che si salva, segue la posizione", () => {
    const dopo = spostaVoceNelCapitolo(voci, "c", -1);
    expect(dopo.filter((v) => v.capitolo_nome === "Demolizioni").map((v) => v.id)).toEqual(["c", "a"]);
    expect(dopo.map((v) => v.ordine)).toEqual([0, 1, 2, 3]);
    expect([...dopo].sort((x, y) => x.ordine - y.ordine).map((v) => v.id)).toEqual(dopo.map((v) => v.id));
    expect(spostaVoceNelCapitolo(voci, "a", -1).map((v) => v.id)).toEqual(voci.map((v) => v.id));
  });

  it("un capitolo si sposta con tutte le sue voci, senza perderne", () => {
    const dopo = spostaCapitolo(voci, "Finiture", -1);
    expect([...new Set(dopo.map((v) => v.capitolo_nome))]).toEqual(["Demolizioni", "Finiture", "Impianti"]);
    expect(dopo.map((v) => v.id).sort()).toEqual(["a", "b", "c", "d"]);
    expect(dopo.map((v) => v.ordine)).toEqual([0, 1, 2, 3]);
    expect(spostaCapitolo(voci, "Demolizioni", -1).map((v) => v.id).sort()).toEqual(["a", "b", "c", "d"]);
  });
});

const calcoli = { calcTotaliComputo, calcRigaImporto } as Parameters<typeof anteprimaComputo>[2];
const riga = (id: string, prezzo: number | null) => ({
  id, capitolo_nome: "Opere", descrizione: id, quantita: 10, unita_misura: "mq", prezzo_unitario: prezzo, sconto_pct: 0,
}) as unknown as Parameters<typeof anteprimaComputo>[0][number];
const opzioni = { ivaDefault: 10 } as Parameters<typeof anteprimaComputo>[3];

describe("cosa manca prima di inviare", () => {
  const passi = { cliente: "cliente", voci: "computo" };
  it("cliente e voci mancanti, ognuno col passo dove si completa", () => {
    const vuoto = anteprimaComputo([], {}, calcoli, opzioni);
    expect(mancanzeDelPreventivo(vuoto, { cliente: false, voci: false }, passi).map((m) => m.passo)).toEqual(["cliente", "computo"]);
  });
  it("le voci senza prezzo si contano; col prezzo a corpo non servono", () => {
    const senza = anteprimaComputo([riga("x", 100), riga("y", 0)], {}, calcoli, opzioni);
    expect(mancanzeDelPreventivo(senza, { cliente: true, voci: true }, passi).map((m) => m.testo)).toEqual(["1 voce senza prezzo"]);
    const aCorpo = anteprimaComputo([riga("x", 100), riga("y", 0)], { prezzo_manuale: 5000 }, calcoli, opzioni);
    expect(mancanzeDelPreventivo(aCorpo, { cliente: true, voci: true }, passi)).toEqual([]);
  });
});

describe("imponibile, IVA e totale nella barra", () => {
  it("sono quelli del preventivo, sconto compreso", () => {
    const a = anteprimaComputo([riga("x", 100)], { sconto_pct: 10, iva_pct: 10 }, calcoli, opzioni);
    expect(totaliInBarra(a)).toEqual({ imponibile: 900, iva: 90, totale: 990, ivaMista: false });
  });
  it("IVA a zero: imponibile e totale coincidono, l'IVA si legge", () => {
    const a = anteprimaComputo([riga("x", 100)], { iva_pct: 0 }, calcoli, opzioni);
    expect(totaliInBarra(a)).toEqual({ imponibile: 1000, iva: 0, totale: 1000, ivaMista: false });
  });
  it("prezzo a corpo con IVA 10% e 22%: due righe, stessa somma di prima", () => {
    const mista = { version: 1, input_mode: "net", quota_10: 6000, quota_22: 4000 };
    const totali = calcTotaliComputo([], { iva_pct: 22, prezzo_manuale: 10000, prezzo_manuale_iva_mista: mista } as never);
    const a = anteprimaComputo([riga("x", 100)], { iva_pct: 22, prezzo_manuale: 10000, prezzo_manuale_iva_mista: mista } as never, calcoli, opzioni);
    const barra = totaliInBarra(a)!;
    expect(barra.iva).toBeCloseTo(totali.iva, 2);
    expect(barra.totale).toBeCloseTo(totali.totale, 2);
    expect(barra.ivaMista).toBe(true);
    expect(a.totali.filter((v) => v.id.startsWith("iva")).map((v) => v.etichetta.slice(0, 7))).toEqual(["IVA 10%", "IVA 22%"]);
  });
});

describe("dieci preventivatori, un guscio", () => {
  const moduli = ["bagni/Bagni", "climatizzazione/Climatizzazione", "elettrico/Elettrico", "fotovoltaico/Fotovoltaico", "pavimenti/Pavimenti",
    "piscine/Piscine", "ristrutturazione/Ristrutturazione", "serramenti/Serramenti", "termoidraulico/Termoidraulico", "tetti/Tetti"];
  it.each(moduli)("%s non si disegna testata, barra o piede per conto suo", (m) => {
    const s = readFileSync(`src/pages/azienda/${m}Wizard.tsx`, "utf8");
    expect(s).toContain("<GuscioEdile");
    expect(s).toContain("mancanzeDelPreventivo(");
    for (const pezzo of ["<BarraFasi", "<PiedePreventivatore", "<PannelloAnteprima", "<AnteprimaMobile", "<TestataScheda"]) expect(s).not.toContain(pezzo);
  });
  it.each(moduli.filter((m) => !/serramenti|fotovoltaico/.test(m)))("%s: la tabella dei capitoli è quella comune", (m) => {
    const [dir, nome] = m.split("/");
    expect(readFileSync(`src/components/${dir}/ComputoEditor/ComputoCapitoli${nome}.tsx`, "utf8")).toContain("TabellaCapitoli");
  });
});

describe("indirizzo dei lavori e presentazione dell'impresa non sono mai obbligatori", () => {
  const edili = ["bagni/Bagni", "climatizzazione/Climatizzazione", "elettrico/Elettrico", "pavimenti/Pavimenti", "piscine/Piscine",
    "ristrutturazione/Ristrutturazione", "termoidraulico/Termoidraulico", "tetti/Tetti"];
  it.each(edili)("%s: facoltativi, e non contano fra le cose che mancano", (m) => {
    const s = readFileSync(`src/pages/azienda/${m}Wizard/StepPdf.tsx`, "utf8");
    expect(s).toMatch(/Indirizzo dei lavori"\),\n[^\n]*\n\s*opzionale: true/);
    expect(s).toMatch(/chi siamo \/ USP\)"\),\n[^\n]*\n\s*opzionale: true/);
    expect(s).toContain("!c.ok && !c.opzionale).length");
  });
  it("serramenti: senza indirizzo PDF, firma e commessa si fanno lo stesso", () => {
    const s = readFileSync("src/components/serramenti/StepPdf.tsx", "utf8");
    expect(s).toMatch(/Indirizzo dei lavori"\),[\s\S]{0,260}facoltativo: true/);
  });
});
