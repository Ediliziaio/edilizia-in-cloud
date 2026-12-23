import { describe, expect, it } from "vitest";
import { ETICHETTE_SUPERFICIE, annoValido, chiedeAnnoEPiani, domandeRistrutturazione, passoDatiCompleto } from "@/lib/moduli/passoDati";
import { specialita } from "@/lib/moduli-vendita/settori";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";

const conModello = (modelId: string, altro: object = {}) => ({ modello_snapshot: { modelId }, tipo_intervento: "altro", ...altro });

describe("passo 2: quali domande", () => {
  it("anno e piani non si chiedono per bagni, pavimenti e giardini, piscine", () => {
    for (const m of ["bagni", "pavimenti", "piscine"] as const)
      expect(chiedeAnnoEPiani(m)).toEqual({ anno: false, piani: false });
    expect(chiedeAnnoEPiani("tetti")).toEqual({ anno: true, piani: true });
  });
  it("ristrutturazione: ogni modello chiede solo ciò che gli serve", () => {
    expect(domandeRistrutturazione("tende-sole")).toEqual({ immobile: true, superficie: null, vani: false, altezza: false, anno: false, piani: false });
    expect(domandeRistrutturazione("pergola-telo").superficie).toBe("coprire");
    expect(domandeRistrutturazione("carta-da-parati")).toMatchObject({ superficie: "rivestire", vani: false, piani: false });
    expect(domandeRistrutturazione(undefined)).toMatchObject({ superficie: "immobile", vani: true, anno: true, piani: true });
  });
  it("lavori specialistici: la superficie torna dove si lavora a m², e solo lì", () => {
    const tutti = specialita;
    expect(tutti.some((s) => s.unit === "mq")).toBe(true);
    for (const s of tutti) expect(domandeRistrutturazione(s.id).superficie, s.id).toBe(s.unit === "mq" ? "intervento" : null);
  });
  it("le etichette della superficie sono tradotte in tutte le lingue", () => {
    for (const diz of [en, ro, sq, de, fr, es, arMA, arEG] as Record<string, string>[])
      for (const frase of Object.values(ETICHETTE_SUPERFICIE)) expect(diz[frase], frase).toBeTruthy();
  });
  it("anno: niente anni a metà o nel futuro lontano", () => {
    const oggi = new Date("2026-12-22");
    expect([1, 19, 197, 2030, 9999, 1975.5].some((a) => annoValido(a, oggi))).toBe(false);
    expect([1000, 1620, 1975, 2029].every((a) => annoValido(a, oggi))).toBe(true);
  });
});

describe("passo 2: quando è completo", () => {
  it("il solo tipo di immobile o di intervento non basta", () => {
    expect(passoDatiCompleto("bagni", { immobile_tipo: "appartamento", tipo_intervento: "rifacimento_completo" })).toBe(false);
    expect(passoDatiCompleto("tetti", conModello("rifacimento", { immobile_tipo: "villa" }))).toBe(false);
    expect(passoDatiCompleto("bagni", null)).toBe(false);
  });
  it("conta la misura utile al lavoro", () => {
    expect(passoDatiCompleto("bagni", conModello("completo", { immobile_superficie_mq: 6 }))).toBe(true);
    expect(passoDatiCompleto("tetti", conModello("lattoneria", { perimetro_ml: 40 }))).toBe(true);
    expect(passoDatiCompleto("climatizzazione", { tipo_intervento: "nuovo_impianto", numero_unita_interne: 3 })).toBe(true);
    expect(passoDatiCompleto("elettrico", conModello("completo", { numero_punti: 60 }))).toBe(true);
    expect(passoDatiCompleto("termoidraulico", conModello("terminali", { immobile_superficie_mq: 90 }))).toBe(false);
    expect(passoDatiCompleto("piscine", conModello("nuova", { immobile_superficie_mq: 32 }))).toBe(false);
    expect(passoDatiCompleto("piscine", conModello("nuova", { immobile_superficie_mq: 32, immobile_piani: 150 }))).toBe(true);
    expect(passoDatiCompleto("ristrutturazione", conModello("tende-sole", { immobile_tipo: "appartamento" }))).toBe(true);
    expect(passoDatiCompleto("ristrutturazione", conModello("cappotto", { immobile_tipo: "villa" }))).toBe(false);
  });
});
