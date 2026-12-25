import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { campiModificati, datiDaCodiceFiscale, profiloAggiornato, pulisciProfilo, TIPI_CONTRATTO, tipiOrario, unisciAggiornamento } from "@/lib/personale/schedaPersona";
import type { HrProfilo } from "@/types/hr";

const p = (x: Partial<HrProfilo>) => x as HrProfilo;

describe("scheda persona", () => {
  it("propone solo i tipi di contratto che il database accetta", () => {
    // Valori letti dal vincolo in produzione il 22/12/2026 (hr_profili_tipo_contratto_check).
    expect(TIPI_CONTRATTO.map((x) => x.value).sort()).toEqual(["apprendistato", "collaborazione", "determinato", "indeterminato", "partita_iva", "stagionale"]);
  });
  it("il sesso usa il valore del database e non «Altro» con la maiuscola", () => {
    const f = readFileSync("src/components/hr/scheda/SchedaAnagrafica.tsx", "utf8");
    expect(f).toContain('value="altro"');
    expect(f).not.toContain('value="Altro"');
  });
  it("una sola voce per l'orario fisso e una per i turni, conservando il valore vecchio", () => {
    expect(tipiOrario("standard").map((x) => x.value)).toEqual(["standard", "flessibile", "turnista", "part_time"]);
    expect(tipiOrario("turni").map((x) => x.value)).toEqual(["fisso", "flessibile", "turni", "part_time"]);
  });
  it("vuoto e null non contano come modifica", () => {
    expect(campiModificati(p({ iban: null, ore_settimanali: null, giorni_lavorativi: null }), p({ iban: "", ore_settimanali: NaN, giorni_lavorativi: [] }))).toEqual([]);
    expect(campiModificati(p({ iban: null }), p({ iban: "x", updated_at: "altro" }))).toEqual(["iban"]);
  });
  it("unisce modifiche su campi diversi e si ferma sullo stesso campo", () => {
    const base = p({ reparto: "A", telefono: "1" });
    expect(unisciAggiornamento(base, p({ reparto: "A", telefono: "2" }), p({ reparto: "B", telefono: "1" }))).toEqual({ telefono: "2" });
    expect(unisciAggiornamento(base, p({ reparto: "A", telefono: "2" }), p({ reparto: "A", telefono: "3" }))).toBeNull();
    expect(unisciAggiornamento(base, p({ reparto: "A", telefono: "2" }), p({ reparto: "A", telefono: "2" }))).toEqual({});
  });
  it("usa la versione più recente della persona, mai una più vecchia", () => {
    const vecchia = p({ id: "1", updated_at: "2026-01-01" }), nuova = p({ id: "1", updated_at: "2026-02-01" });
    expect(profiloAggiornato(vecchia, [nuova])).toBe(nuova);
    expect(profiloAggiornato(nuova, [vecchia])).toBe(nuova);
    expect(profiloAggiornato(null, [nuova])).toBeNull();
  });
  it("pulisce i vuoti e lascia fuori ciò che ha un altro salvataggio", () => {
    expect(pulisciProfilo(p({ nome: " Ada ", tipo_contratto: "" as never, orario_tipo: "" as never, presenze_da_orario_dal: "2026-01-01" } as Partial<HrProfilo>)))
      .toEqual({ nome: "Ada", tipo_contratto: null, orario_tipo: null });
  });
  it("legge data di nascita e sesso dal codice fiscale", () => {
    const oggi = new Date("2026-12-22T12:00:00Z");
    expect(datiDaCodiceFiscale("RSSMRA85T10A562S", oggi)).toEqual({ data: "1985-12-10", sesso: "M" });
    expect(datiDaCodiceFiscale("BNCGLI05E41H501X", oggi)).toEqual({ data: "2005-05-01", sesso: "F" });
    expect(datiDaCodiceFiscale("BNCGLI05B70H501X", oggi)).toBeNull();
  });
  it("le schede non scrivono titoli in maiuscolo", () => {
    for (const f of readdirSync("src/components/hr/scheda")) {
      expect(readFileSync(`src/components/hr/scheda/${f}`, "utf8"), f).not.toMatch(/titolo=\{t\("[A-ZÀ-Ù &/]{4,}"\)\}/);
    }
  });
});
