import { describe, expect, it } from "vitest";
import { conversioneClienti, indiciPercorso, perCanale, percorsoDaRiga, type RigaPercorso } from "@/lib/agenzia/kpi";
import { daVerificareOggi } from "@/lib/agenzia/segnalazioni";
import { VISTE, inVista } from "@/lib/agenzia/viste";
import type { ClienteAgenzia } from "@/lib/agenzia/riepilogo";

const riga = (p: Partial<RigaPercorso>): RigaPercorso => ({ chiave: "x", campagna: "x", canale: "meta", spesa: 0, lead: 0, contattati: 0, fissati: 0, svolti: 0, senza_esito: 0, preventivi: 0, ordini: 0, clienti: 0, valore_ordini: 0, vinte: 0, valore_vinte: 0, ...p });

describe("percorso per canale", () => {
  it("somma le campagne e ricalcola i rapporti sui totali, non media le percentuali", () => {
    // 1 su 10 e 30 su 100: media delle percentuali 20%, rapporto vero 31/110 ≈ 28%.
    const [meta] = perCanale([riga({ chiave: "a", lead: 10, clienti: 1, spesa: 100 }), riga({ chiave: "b", lead: 100, clienti: 30, spesa: 900 })]);
    expect(meta).toMatchObject({ lead: 110, clienti: 31, spesa: 1000 });
    expect(conversioneClienti(meta).valore).toBeCloseTo(31 / 110);
    expect(indiciPercorso(percorsoDaRiga(meta)).cpl.valore).toBeCloseTo(1000 / 110);
  });
  it("l'origine non nota resta un gruppo a sé", () => {
    const g = perCanale([riga({ lead: 5 }), riga({ canale: null, chiave: null, lead: 3, spesa: null })]);
    expect(g.map((r) => r.canale)).toEqual(["meta", null]);
    expect(g[1].spesa).toBeNull();
  });
  it("i valori in arrivo come testo (numeric di Postgres) si sommano come numeri", () => {
    const [g] = perCanale([riga({ valore_ordini: "1000.5" as unknown as number }), riga({ valore_ordini: "2000" as unknown as number })]);
    expect(g.valore_ordini).toBe(3000.5);
  });
});

describe("panoramica con 100 clienti (§10)", () => {
  const clienti: ClienteAgenzia[] = Array.from({ length: 100 }, (_, i): ClienteAgenzia => ({
    company_id: `c${i}`, nome: `Cliente ${i}`, logo_url: null, citta: null, propria: false, livello: "completo",
    lead: i % 7 === 0 ? 0 : 20 + (i % 40), lead_prec: 30, lead_meta: 20, lead_google: 5, lead_sito: 3, lead_altri: 2, opportunita: 10, lavorate: 8, ferme: i % 9, ore_primo_contatto: i % 50,
    appuntamenti: i % 12, vendite: i % 4, vendite_prec: 2, valore_vendite: 1000 * (i % 4), valore_vendite_prec: 2000, trattative_aperte: i % 5,
    spesa_meta: i % 3 === 0 ? 0 : 500 + i, spesa_google: i % 2 ? 100 : 0, spesa_altro: 0, giorni_senza_lead: i % 10, meta_stato: i % 11 === 0 ? "expired" : "connected", lead_giorni: [],
  }));
  it("segnalazioni e viste per 100 clienti in pochi millisecondi", () => {
    // Un giro a vuoto prima: il primo confronto fra stringhe carica le regole della lingua, e con
    // tutta la suite in parallelo quel caricamento da solo superava la soglia.
    daVerificareOggi(clienti.slice(0, 2));
    const t0 = performance.now();
    const s = daVerificareOggi(clienti);
    const perVista = VISTE.map((v) => clienti.filter((c) => inVista({ ...c, daVerificare: s.filter((x) => x.company_id === c.company_id), scheda: null, ix: { spesa: c.spesa_meta + c.spesa_google } }, v.value)).length);
    const ms = performance.now() - t0;
    expect(s.length).toBeGreaterThan(0);
    expect(perVista[0]).toBe(100);
    expect(ms).toBeLessThan(200);
  });
});
