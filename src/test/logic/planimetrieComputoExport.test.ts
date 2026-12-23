import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import type { Elemento, Planimetria } from "../../../shared/planimetrie/modello.ts";
import { csvComputoPlanimetria, pdfComputoPlanimetria, preparaComputoPlanimetria } from "@/lib/planimetrie/computoPlanimetriaExport";

function progetto() {
  const doc = structuredClone(trilocale) as unknown as Planimetria;
  const liv = doc.livelli[0], variante = liv.proposte[0];
  liv.riscontroScala = { stato: "da_verificare" };
  const punto = (tipo: Elemento["tipo"], n: number): Elemento => ({
    id: `p${n}`, tipo, etichetta: tipo, stato: "nuovo", rotazione: 0, larghezza: 50, profondita: 45, posizione: { x: 100 + n * 20, y: 150 }, origine: "stimata",
  });
  variante.elementi = [punto("caldaia", 1), punto("pompa_calore", 2), punto("split", 3), punto("unita_esterna", 4), punto("scarico", 5),
    punto("termosifone", 6), punto("quadro_elettrico", 7), punto("lavabo", 8)];
  const id = `impianto-${liv.id}-elementi:nuovo:split.numero`;
  variante.prezziLavorazioni = { [id]: { importo: 630, unita: "cad", fonte: "Listino confermato", tariffa: "CL03" } };
  return { doc, variante, opzioni: { varianteId: variante.id, versione: 4, includiPrezzi: true, modoImpianti: "rifacimento" as const } };
}

describe("computo esportabile della proposta", () => {
  it("mantiene i conteggi dei dispositivi, sospende le misure metriche e valorizza solo prezzi assegnati", () => {
    const {doc, opzioni} = progetto();
    const c = preparaComputoPlanimetria(doc, opzioni), righe = c.capitoli.flatMap(g => g.righe);
    for (const descrizione of ["Caldaia", "Pompa di calore", "Unità interna split", "Unità esterna climatizzatore"]) expect(righe.find(r => r.descrizione === descrizione)?.quantita).toBe(1);
    const tubo = righe.find(r => r.descrizione === "Tubi linea frigorifera");
    expect(tubo?.quantita).toBeNull();
    expect(tubo?.quantitaIndicativa).toBeGreaterThan(0);
    expect(c.totale).toBe(630);
    expect(c.vociQuotate).toBe(1);
    expect(c.daMisurare).toBeGreaterThan(0);
    const csv = csvComputoPlanimetria(c);
    expect(csv).toContain("Rifacimento delle reti rappresentate");
    expect(csv).toContain("CL03");
    expect(csv).toContain("Misure di riferimento");
    expect(csv).toContain(" · Perimetro");
    expect(csv).toContain("Da quantificare");
    const privato = preparaComputoPlanimetria(doc, { ...opzioni, includiPrezzi: false });
    expect(privato.totale).toBeNull();
    expect(csvComputoPlanimetria(privato)).not.toMatch(/Prezzo unitario|CL03|Listino confermato|630/);
  });

  it("isola la variante, impedisce nuove demolizioni implicite e segnala tratti sospesi", () => {
    const {doc, opzioni, variante} = progetto();
    variante.muri = variante.muri.filter(m => m.stato !== "da_demolire");
    variante.aperture = [];
    variante.elementi = variante.elementi.filter(e => e.tipo === "split");
    const c = preparaComputoPlanimetria(doc, opzioni);
    // Una parete o un'apertura sparita senza essere segnata «da demolire» non diventa una demolizione.
    // Gli apparecchi di oggi che il progetto non ha più si smontano: è così che l'editor li toglie.
    const demolizioni = c.capitoli.filter(g => g.nome === "Demolizioni").flatMap(g => g.righe);
    expect(demolizioni.length).toBeGreaterThan(0);
    expect(demolizioni.filter(r => !r.id.startsWith("rimozione-"))).toEqual([]);
    expect(c.avvisi.join(" ")).toMatch(/unità esterna clima/);
    expect(() => preparaComputoPlanimetria(doc, { ...opzioni, varianteId: "assente" })).toThrow(/proposta/);
  });

  it("genera un PDF multipagina dalle righe reali con caratteri italiani", async () => {
    const {doc, opzioni} = progetto();
    const originale: Planimetria = process.env.TEST_PLANIMETRIA_JSON ? JSON.parse(readFileSync(process.env.TEST_PLANIMETRIA_JSON, "utf8")) : doc;
    const computo = preparaComputoPlanimetria(originale, { ...opzioni, varianteId: originale.livelli[0].proposte[0].id });
    const file = await PDFDocument.load(await pdfComputoPlanimetria(computo));
    expect(file.getPageCount()).toBeGreaterThan(1);
    expect(file.getTitle()).toContain(originale.titolo);
  }, 20000);
});
