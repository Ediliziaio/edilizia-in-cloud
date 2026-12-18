import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { euroKpi, passi, percorsoDaRiga, rapporto, type RigaPercorso } from "@/lib/agenzia/kpi";

const sql = readFileSync("supabase/migrations/20291217190100_agenzia_percorso.sql", "utf8");

describe("agenzia_percorso (proposta SQL)", () => {
  it("controlla l'accesso al cliente prima di leggere, ed è chiusa ad anon", () => {
    expect(sql.indexOf("PERFORM private.agenzia_pretendi(p_azienda)")).toBeGreaterThan(sql.indexOf("BEGIN"));
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.agenzia_percorso\(uuid, date, date, text, integer\) FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.agenzia_percorso\(uuid, date, date, text, integer\) TO authenticated/);
  });
  it("accetta solo le due letture e le quattro finestre", () => {
    expect(sql).toContain("p_modo NOT IN ('coorte', 'periodo') OR p_finestra NOT IN (30, 60, 90, 180)");
  });
  it("la spesa viene da agenzia_campagne, contata una volta per campagna e giorno", () => {
    expect(sql).toContain("private.agenzia_campagne(ARRAY[p_azienda], p_dal, p_al)");
  });
  it("gli ordini si contano una volta ciascuno, anche se legati sia a opportunità sia a preventivo", () => {
    expect(sql).toContain("SELECT DISTINCT ON (r.id) r.id");
  });
});

const riga = (p: Partial<RigaPercorso>): RigaPercorso => ({ chiave: "k", campagna: "C", canale: "meta", spesa: null, lead: 10, contattati: 8, fissati: 4, svolti: 3, senza_esito: 0,
  preventivi: 2, ordini: 1, clienti: 1, valore_ordini: 5000, vinte: 1, valore_vinte: 5000, ...p });

describe("percorso lato pagina", () => {
  it("spesa assente: costi unitari n.d., non zero", () => {
    expect(euroKpi(rapporto(0, 10))).toBe("0,00 €");
    const p = percorsoDaRiga(riga({}));
    expect(p.spesa).toBe(0);
  });
  it("i passi stanno ognuno sul precedente", () => {
    expect(passi(percorsoDaRiga(riga({}))).map((x) => x.sulPrima?.valore ?? null)).toEqual([null, 0.8, 0.5, 0.75, 2 / 3]);
  });
  it("le migliaia hanno il punto anche sotto 10.000", () => {
    expect(euroKpi(rapporto(1000, 1))).toBe("1.000 €");
    expect(euroKpi(rapporto(24.27, 1))).toBe("24,27 €");
  });
});
