/**
 * Dashboard Marketing (23/12/2026): chi clicca su «12 lead mai contattati» deve trovare quei 12.
 * Prima il collegamento apriva «non contattati da 48 ore»: un altro elenco, con un altro numero.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applicaAssegnati, applicaPresetContatti, ePresetContatti, leggiAssegnati, leggiPeriodoArrivo, PRESET_CONTATTI } from "@/lib/marketing/presetContatti";
import { strisciaDallIndirizzo } from "@/lib/marketingOpportunities";

const leggi = (percorso: string) => readFileSync(percorso, "utf8");
const ORA = Date.parse("2026-12-23T10:00:00Z");
const fa = (ore: number) => new Date(ORA - ore * 3_600_000).toISOString();

function finta() {
  const passi: unknown[][] = [];
  const query: Record<string, unknown> = {};
  for (const nome of ["gte", "lt", "lte", "is", "or", "in"]) {
    query[nome] = (...valori: unknown[]) => { passi.push([nome, ...valori]); return query; };
  }
  return { query, passi };
}

describe("Contatti: gli elenchi pronti aperti dalle dashboard", () => {
  it("«mai contattati» è la regola del conteggio: arrivati fra 30 giorni e 2 ore fa, nessuna attività", () => {
    const { query, passi } = finta();
    applicaPresetContatti(query, "mai_contattati", ORA);
    expect(passi).toEqual([["gte", "created_at", fa(30 * 24)], ["lt", "created_at", fa(2)], ["is", "last_activity_at", null]]);

    const conteggio = leggi("supabase/migrations/20281021223000_dashboard_marketing_attivita_e_da_fare.sql");
    const regola = conteggio.slice(conteggio.indexOf("lead_fermi as ("), conteggio.indexOf("app_da_esitare as ("));
    expect(regola).toContain("mc.last_activity_at is null");
    expect(regola).toContain("mc.created_at < now() - interval '2 hours' and mc.created_at >= now() - interval '30 days'");
  });

  it("i due elenchi di prima restano com'erano", () => {
    const due = finta();
    applicaPresetContatti(due.query, "stale_2h", ORA);
    expect(due.passi).toEqual([["gte", "created_at", fa(7 * 24)], ["lte", "created_at", fa(2)], ["is", "last_activity_at", null]]);
    const quarantotto = finta();
    applicaPresetContatti(quarantotto.query, "stale", ORA);
    expect(quarantotto.passi).toEqual([["or", `last_activity_at.is.null,last_activity_at.lte.${fa(48)}`]]);
  });

  it("un valore inventato nell'indirizzo non è un elenco pronto", () => {
    for (const v of ["", undefined, "toString", "stale2"]) expect(ePresetContatti(v)).toBe(false);
    for (const v of Object.keys(PRESET_CONTATTI)) expect(ePresetContatti(v)).toBe(true);
  });

  it("con un commerciale scelto nella dashboard l'elenco è solo il suo; testo a caso si ignora", () => {
    const uno = "d2000000-0000-4000-a000-000000000010";
    const due = "d2000000-0000-4000-a000-000000000011";
    expect(leggiAssegnati(`${uno},${due}`)).toEqual([uno, due]);
    expect(leggiAssegnati(`${uno},x) or 1=1`)).toEqual([uno]);
    expect(leggiAssegnati("")).toEqual([]);
  });

  it("«nessuno» sono i lead senza commerciale e senza operatore; altrimenti contano le persone scelte", () => {
    const passi: unknown[] = [];
    const q: Record<string, unknown> = {};
    for (const passo of ["is", "in"]) q[passo] = (...v: unknown[]) => { passi.push([passo, ...v]); return q; };
    const uno = "d2000000-0000-4000-a000-000000000010";
    applicaAssegnati(q, "nessuno");
    expect(passi).toEqual([["is", "assigned_to", null], ["is", "call_center_id", null]]);
    passi.length = 0;
    applicaAssegnati(q, uno);
    applicaAssegnati(q, "");
    expect(passi).toEqual([["in", "assigned_to", [uno]]]);
  });

  it("il periodo della dashboard: dal primo istante del primo giorno alla fine dell'ultimo", () => {
    const periodo = leggiPeriodoArrivo("2026-11-24..2026-12-23")!;
    expect(periodo.start).toBe(new Date(2026, 10, 24).toISOString());
    expect(periodo.end).toBe(new Date(2026, 11, 24).toISOString());
    expect(periodo.mese).toBe(false);
  });

  it("?mese=2026-12 resta il mese intero, e il testo storto non filtra niente", () => {
    expect(leggiPeriodoArrivo("2026-12")).toMatchObject({ start: new Date(2026, 11, 1).toISOString(), end: new Date(2027, 0, 1).toISOString(), mese: true });
    for (const v of ["", undefined, "2026-13", "2026-12-23..2026-11-24", "2026-02-31..2026-03-02", "ieri..oggi"]) expect(leggiPeriodoArrivo(v)).toBeNull();
  });

  it("la pagina usa questa regola, dice quale elenco è e lo toglie tutto insieme", () => {
    const pagina = leggi("src/pages/azienda/marketing/MarketingContacts.tsx");
    expect(pagina).toContain("applicaPresetContatti(query, presetContatti)");
    expect(pagina).toContain("applicaAssegnati(query, assegnati)");
    expect(pagina).toContain("t(PRESET_CONTATTI[presetContatti])");
    expect(pagina).toMatch(/nonRicordare: \[[^\]]*"filter"[^\]]*"assegnati"[^\]]*\]/);
  });
});

describe("Opportunità: «ferme» apre l'elenco delle ferme", () => {
  it("?ferme=1 accende «In stallo», senza niente resta tutto", () => {
    expect(strisciaDallIndirizzo(new URLSearchParams("status=open&ferme=1"))).toBe("stallo");
    expect(strisciaDallIndirizzo(new URLSearchParams("status=open"))).toBeNull();
    expect(strisciaDallIndirizzo(new URLSearchParams("ferme=0"))).toBeNull();
  });
  it("la pagina lo legge all'apertura e poi pulisce l'indirizzo", () => {
    const pagina = leggi("src/pages/azienda/marketing/MarketingOpportunities.tsx");
    expect(pagina).toContain("useState<FiltroStrip>(() => strisciaDallIndirizzo(searchParamsRaw))");
    expect(pagina).toMatch(/keysToStrip = \[[^\]]*"ferme"[^\]]*\]/);
  });
});
