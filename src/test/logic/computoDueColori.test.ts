import { describe, expect, it } from "vitest";
import { bozzaVuota, voceVuota, vociDaBozza } from "@/lib/computo/editorNativo";
import { generaComputoPdf } from "@/lib/computo/esportaComputo";
import { leggiModelloComputo, modelloComputoDiSerie, vesteDalModello } from "@/lib/computo/modelloComputo";
import { intestazioneDocumentoComputo } from "@/lib/computo/documentoComputo";
import { creaTema, secondarioDelModello } from "@/components/preventivi/pdf/temaDocumento";

/**
 * Il computo a due colori (docs/piano-colori-azienda-20261221.md, fase 3): senza secondario il PDF
 * resta identico a prima; con il secondario cambiano filetti, numeri, totali e sopratitolo.
 */
const bozza = () => ({ ...bozzaVuota(), voci: [
  { ...voceVuota(), id: "a", numero: "1", capitolo: "Demolizioni", descrizione: "Rimozione pavimento", quantita: "20", prezzo: "12" },
  { ...voceVuota(), id: "b", numero: "2", capitolo: "Demolizioni", descrizione: "Rimozione rivestimento", quantita: "15", prezzo: "10" },
  { ...voceVuota(), id: "c", numero: "3", capitolo: "Pavimenti", descrizione: "Posa gres", quantita: "20", prezzo: "45" },
  { ...voceVuota(), id: "d", numero: "4", capitolo: "Pavimenti", descrizione: "Battiscopa", quantita: "18", prezzo: "9" },
] });

/** Il PDF senza le date e l'identificativo, che cambiano a ogni generazione. */
async function pdf(impaginazione: "editoriale" | "primus" | "elenco-prezzi", coloreSecondario?: string) {
  const veste = { ...vesteDalModello(modelloComputoDiSerie()), coloreSecondario };
  const doc = await generaComputoPdf(vociDaBozza(bozza()), { titolo: "Computo", impaginazione, colore: "#1E3A5F", veste });
  return doc.output().replace(/\/(CreationDate|ModDate) \(D:[^)]*\)/g, "").replace(/\/ID \[[^\]]*\]/g, "");
}

describe("computo a due colori", () => {
  it("il tema senza secondario coincide col principale in ogni derivato", () => {
    const t = creaTema({ primario: "#1E3A5F" });
    expect(t.secondario).toBe(t.marca);
    expect(t.inchiostroSecondario).toBe(t.inchiostroMarca);
    expect(t.fondoSecondario).toBe(t.fondo);
    expect(t.tintaSecondaria).toBe(t.tinta);
    expect(t.tintaSecondariaForte).toBe(t.tintaForte);
  });

  it("il documento del computo (app, WhatsApp, Silvio) porta fino al PDF il secondario dell'azienda", async () => {
    const intestazione = (coloreSecondario?: string | null) =>
      intestazioneDocumentoComputo(bozza(), { companyId: "c", azienda: "Impresa Demo", colore: "#1E3A5F", coloreSecondario });
    expect(intestazione("#C2410C").coloreSecondario).toBe("#C2410C");
    const stampa = async (secondario?: string | null) => (await generaComputoPdf(vociDaBozza(bozza()), intestazione(secondario))).output()
      .replace(/\/(CreationDate|ModDate) \(D:[^)]*\)/g, "").replace(/\/ID \[[^\]]*\]/g, "");
    const senza = await stampa();
    expect(await stampa(null)).toBe(senza);
    expect(await stampa("#C2410C")).not.toBe(senza);
  });

  it("un secondario giallo chiaro diventa un inchiostro leggibile sul bianco", () => {
    const t = creaTema({ primario: "#1E3A5F", secondario: "#FDE047" });
    expect(t.secondario).toBe("#FDE047");
    expect(t.inchiostroSecondario).not.toBe("#FDE047");
  });

  it("i modelli già salvati leggono il secondario vuoto", () => {
    expect(leggiModelloComputo({ colorePrimario: "#244C3A" }).coloreSecondario).toBe("");
    expect(leggiModelloComputo({ coloreSecondario: "#C2410C" }).coloreSecondario).toBe("#C2410C");
    expect(leggiModelloComputo({ coloreSecondario: "arancione" }).coloreSecondario).toBe("");
  });

  it.each(["editoriale", "primus", "elenco-prezzi"] as const)("%s: senza secondario il PDF è quello di prima; col secondario cambia", async (impaginazione) => {
    const senza = await pdf(impaginazione);
    expect(await pdf(impaginazione, "")).toBe(senza);
    expect(await pdf(impaginazione, "#1E3A5F")).toBe(senza);
    expect(await pdf(impaginazione, "#C2410C")).not.toBe(senza);
  }, 60_000);
});

describe("preventivi: il secondario dei modelli (fase 4)", () => {
  it("i secondari di serie dei seed valgono vuoto: il tema resta quello del marchio", () => {
    expect(secondarioDelModello("#3B82F6")).toBeNull();
    expect(secondarioDelModello("#3b82f6")).toBeNull();
    expect(secondarioDelModello("#F97316")).toBeNull();
    expect(secondarioDelModello(null)).toBeNull();
    expect(secondarioDelModello("")).toBeNull();
    const senza = creaTema({ primario: "#1E40AF" });
    const conSeed = creaTema({ primario: "#1E40AF", secondario: secondarioDelModello("#3B82F6") });
    expect(conSeed).toEqual(senza);
  });

  it("un secondario scelto passa e fa i filetti", () => {
    expect(secondarioDelModello("#22C55E")).toBe("#22C55E");
    const t = creaTema({ primario: "#166534", secondario: secondarioDelModello("#B8860B") });
    expect(t.fondo).not.toBe(t.fondoSecondario);
    expect(t.inchiostroSecondario).not.toBe(t.inchiostroMarca);
  });
});
