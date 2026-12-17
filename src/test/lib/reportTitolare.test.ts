import { describe, expect, it } from "vitest";
import { periodoDaCodice } from "@/lib/commercialista/chiusuraPeriodo";
import type { ControlloRevisione } from "@/lib/commercialista/revisioneMese";
import type { MeseCliente } from "@/lib/commercialista/schedaCliente";
import {
  coperturaDati, criticitaIniziali, criticitaProposte, erroriCriticita, fasceVerso, numeriPeriodo, testoVariazione,
} from "@/lib/commercialista/reportTitolare";

const oggi = new Date(2026, 11, 17);
const mese = (m: string, emesse: number, ricevute: number, da = 0): MeseCliente => ({
  mese: `${m}-01`, emesse: 2, emesse_imponibile: emesse, emesse_iva: emesse * 0.1, ricevute: 3, ricevute_imponibile: ricevute, ricevute_iva: ricevute * 0.22, da_contabilizzare: da, chiuso: false,
});
const nov = periodoDaCodice("2026-11", oggi)!, t3 = periodoDaCodice("2026-T3", oggi)!;
const controllo = (c: Partial<ControlloRevisione>): ControlloRevisione => ({ chiave: "banca", label: "Banca", breve: "B", cosa: "", stato: "verificato", salvato: "verificato", riaperto: [], segnali: [], info: [], aperti: 0, riga: null, spuntaVecchia: false, fuoriIncarico: null, numeri: {}, ...c });

describe("numeri del periodo", () => {
  it("somma i mesi del trimestre e li confronta con lo stesso trimestre dell'anno prima", () => {
    const n = numeriPeriodo([mese("2026-07", 100, 50), mese("2026-08", 200, 50), mese("2026-09", 300, 50, 2), mese("2026-10", 999, 999),
      mese("2025-07", 100, 0), mese("2025-08", 100, 0), mese("2025-09", 200, 0)], t3);
    expect(n.emesse).toEqual({ documenti: 6, imponibile: 600, iva: 60 });
    expect(n.emessePrima?.imponibile).toBe(400);
    expect(n.varEmesse).toBe(50);
    expect(n.varRicevute).toBeNull(); // l'anno prima gli acquisti erano zero: non calcolabile
    expect(testoVariazione(n.varRicevute)).toBe("non calcolabile");
    expect(n.daContabilizzare).toBe(2);
  });
  it("senza i mesi dell'anno prima non inventa il confronto", () => {
    const n = numeriPeriodo([mese("2026-11", 100, 10)], nov);
    expect(n.emessePrima).toBeNull();
    expect(n.varEmesse).toBeNull();
  });
});

it("le fasce sono sempre quattro, nell'ordine, sommate sul residuo", () => {
  const f = fasceVerso([{ verso: "entrata", fascia: "oltre_90", quante: 2, residuo: 300.555 }, { verso: "entrata", fascia: "1_30", quante: 1, residuo: 100 }, { verso: "uscita", fascia: "1_30", quante: 9, residuo: 9 }], "entrata");
  expect(f.fasce.map((x) => [x.value, x.residuo])).toEqual([["1_30", 100], ["31_60", 0], ["61_90", 0], ["oltre_90", 300.56]]);
  expect(f).toMatchObject({ totale: 400.56, quante: 3 });
});

it("la copertura è completa solo con controlli conclusi, niente riaperto, niente da contabilizzare e revisione chiusa", () => {
  const n = numeriPeriodo([mese("2026-11", 100, 10, 3)], nov);
  const c = coperturaDati([controllo({}), controllo({ chiave: "f24", label: "Scadenze e F24", stato: "in_lavorazione" })], n, false);
  expect(c.completa).toBe(false);
  expect(c.righe).toEqual([
    "1 controlli su 2 conclusi; mancano scadenze e f24.",
    "3 fatture ricevute ancora da contabilizzare: gli acquisti possono crescere.",
    "Revisione non ancora chiusa: i numeri possono cambiare.",
  ]);
  expect(coperturaDati([controllo({})], numeriPeriodo([mese("2026-11", 1, 1)], nov), true).completa).toBe(true);
  expect(coperturaDati(null, null, true).righe[0]).toMatch(/non è stata letta/);
});

describe("criticità proposte", () => {
  it("dalla più grave, con il motivo in cifre; i crediti da oltre 90 giorni pesano di più", () => {
    const n = numeriPeriodo([mese("2026-11", 1000, 1500, 2), mese("2025-11", 4000, 0)], nov);
    const p = criticitaProposte({ numeri: n, fasce: [{ verso: "entrata", fascia: "oltre_90", quante: 1, residuo: 15000 }], scaduti: null,
      controlli: [controllo({ stato: "attesa_impresa", label: "Documenti del periodo" })], banca: { da_lavorare: 4 } });
    expect(p.map((x) => x.chiave)).toEqual(["crediti_scaduti", "calo_fatturato", "attesa_impresa", "acquisti_oltre_vendite", "da_contabilizzare", "banca"]);
    expect(p[0].motivo).toMatch(/di cui 15\.000\s€ da oltre 90 giorni/);
    expect(p[1].motivo).toMatch(/\(-75%\)/);
  });
  it("quello che non è stato letto non diventa una criticità, né uno zero", () => {
    expect(criticitaProposte({ numeri: null, fasce: null, scaduti: null, controlli: null, banca: null })).toEqual([]);
  });
  it("si parte da quelle salvate, altrimenti dalle tre più gravi; titolo e motivo sono obbligatori", () => {
    const p = criticitaProposte({ numeri: null, fasce: null, scaduti: [{ id: "x", verso: "uscita", descrizione: null, scadenza: "2026-01-01", residuo: 10, quante: 1, totale: 10 }], controlli: null, banca: { da_lavorare: 1 } });
    expect(criticitaIniziali(null, p)).toEqual([
      { chiave: "debiti_scaduti", titolo: "Fornitori da pagare in ritardo", motivo: expect.stringMatching(/^10\s€ di debiti scaduti\.$/), azione: "Verificare se sono già pagati o concordare un piano.", responsabile: "impresa", scadenza: null },
      expect.objectContaining({ chiave: "banca" }),
    ]);
    const salvate = [{ chiave: "a_mano", titolo: "Mio", motivo: "Perché sì", azione: "", responsabile: "studio", scadenza: null as string | null }];
    expect(criticitaIniziali({ stato: "bozza", commento: null, criticita: salvate, revisione: 2, aggiornato_da: null, aggiornato_il: null, consegnato_da: null, consegnato_il: null }, p)).toBe(salvate);
    expect(erroriCriticita([{ ...salvate[0], titolo: " ", motivo: "no" }])).toEqual(["Criticità 1: manca il titolo.", "Criticità 1: scrivi il motivo."]);
  });
});
