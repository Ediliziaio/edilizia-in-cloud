import { describe, expect, it } from "vitest";
import { costoGaranzia, costoIntervento } from "@/lib/manutenzione/costoIntervento";
import { accordoQuadro } from "@/lib/orders/generali/accordoQuadro";
import { inAffitto, leggiAffitti, nomeStatoUnita, scadenzaVicina } from "@/lib/orders/generali/affitti";
import { avvisiDaMandare, contestoDaRisposta } from "@/lib/orders/generali/avvisi";
import { CONTRATTO_VUOTO, type DatiContratto } from "@/lib/orders/generali/contratto";
import { impreseDaSalvare, leggiImprese, righeImprese, testoImprese, totaleQuote } from "@/lib/orders/generali/imprese";
import type { UnitaGenerale } from "@/lib/orders/generali/unita";
import { riepilogoVendite } from "@/lib/orders/generali/unitaConti";
import { componiListino } from "@/lib/orders/generali/vendita";

describe("garanzia", () => {
  it("somma ore, trasferta e materiale dei soli interventi in garanzia", () => {
    const g = { ore_effettive: 2, durata_ore: 5, costo_orario_applicato: 30, costo_trasferta: 15, costo_materiale: 40, motivo_gratuito: "garanzia", a_pagamento: false };
    expect(costoIntervento(g)).toBe(115);
    expect(costoIntervento({ ...g, ore_effettive: null })).toBe(205);
    expect(costoGaranzia([g, { ...g, motivo_gratuito: "cortesia" }, { ...g, a_pagamento: true }, { ...g, status: "annullato" }])).toBe(115);
  });
});

describe("accordo quadro", () => {
  const r = (over = {}) => ({ generale: { id: "g", codice: null, nome: "AQ", cliente: null, clienteId: null, modello: "appalto", creataIl: null, valore: 500_000, fine: "2027-03-01", dati: { appalto: { forma: "Accordo quadro" } }, ...over }, permessi: { importi: true, costi: true, margini: true } }) as never;
  const oggi = "2026-12-22";
  it("tetto, usato, resto e avviso da novanta giorni prima", () => {
    expect(accordoQuadro(r(), { assegnato: 320_000 }, null, oggi)).toEqual({ tetto: 500_000, usato: 320_000, resta: 180_000, percentuale: 64, scadenza: "2027-03-01", mancano: 69, avviso: "scade" });
    expect(accordoQuadro(r({ fine: "2027-12-01" }), { assegnato: 320_000 }, null, oggi)?.avviso).toBeNull();
    expect(accordoQuadro(r({ fine: null }), { assegnato: 460_000 }, null, oggi)?.avviso).toBe("quasi_finito");
    expect(accordoQuadro(r(), { assegnato: 520_000 }, null, oggi)).toMatchObject({ resta: -20_000, avviso: "oltre" });
    expect(accordoQuadro(r({ fine: "2026-12-01" }), { assegnato: 1 }, null, oggi)?.avviso).toBe("scaduto");
  });
  it("il tetto scritto nel contratto vince; senza accordo quadro non c'è", () => {
    const d = { contratto: { ...CONTRATTO_VUOTO, daiDocumenti: { tettoAccordo: 400_000 } }, atti: [] } as unknown as DatiContratto;
    expect(accordoQuadro(r({ dati: {} }), { assegnato: 100_000 }, d, oggi)?.tetto).toBe(400_000);
    expect(accordoQuadro(r({ dati: { appalto: { forma: "A corpo" } } }), { assegnato: 1 }, d, oggi)).toBeNull();
  });
  it("campanella: avvisa col resto che si perde, e una commessa normale no", () => {
    const manda = (forma: string, giorno = oggi, contratto: object | null = { importo_base: 500000, data_fine_prevista: "2027-03-01", penale_giornaliera: 100 }) => avvisiDaMandare({ ...contestoDaRisposta({
      generale_id: "g", company_id: "c", destinatari: [],
      riepilogo: { generale: { id: "g", nome: "AQ strade", modello: "appalto", creata_il: "2026-12-01T09:00:00Z", valore: 500000, fine: "2027-03-01", dati: { appalto: { forma } } },
        figlie: [{ id: "f", nome: "Via Roma", importo: 100000 }], permessi: { importi: true, costi: true, margini: true } },
      contratto: { permessi: { importi: true, modifica: true }, contratto, atti: [], garanzie: [], sal: [] },
      voci: [], allegati: [], segni: [],
    }, giorno)! }).filter((a) => a.tipo === "fine_lavori");
    const [a] = manda("Accordo quadro");
    expect(a).toMatchObject({ chiave: "accordo:2027-03-01:90", urgente: false, richiede: "importi" });
    expect(a.testo.replace(/\s/g, " ")).toContain("400.000");
    expect(manda("A corpo")).toEqual([]);
    expect(manda("Accordo quadro", oggi, null).map((x) => x.chiave)).toEqual(["accordo:2027-03-01:90"]);
    expect(manda("Accordo quadro", "2027-03-05").map((x) => x.titolo)).toEqual(["Accordo quadro scaduto · AQ strade"]);
    expect(manda("A corpo", "2027-03-05").map((x) => x.chiave)).toEqual(["fine:2027-03-01:superata"]);
  });
});

describe("altre imprese", () => {
  it("si leggono, si scrivono e si contano", () => {
    expect(leggiImprese("Rossi srl: 30%\nEdil: Nord: 12,5%\nVerdi")).toEqual([{ nome: "Rossi srl", quota: 30 }, { nome: "Edil: Nord", quota: 12.5 }, { nome: "Verdi", quota: null }]);
    expect(testoImprese(righeImprese("Rossi srl: 30%\nVerdi"))).toBe("Rossi srl: 30%\nVerdi");
    expect(totaleQuote(60, leggiImprese("Rossi: 30%"))).toBe(90);
    expect(totaleQuote(60, leggiImprese("Rossi"))).toBeNull();
  });
  it("prima di salvare toglie le righe vuote e ferma quelle sbagliate", () => {
    expect(impreseDaSalvare(" \nRossi: 30%")).toBe("Rossi: 30%");
    expect(righeImprese(testoImprese([{ nome: "", quota: "" }]))).toHaveLength(1);
    expect(impreseDaSalvare("Rossi: 130%")).toBeNull();
    expect(impreseDaSalvare(": 20%")).toBeNull();
  });
});

describe("unità in affitto", () => {
  const u = (id: string, over: Partial<UnitaGenerale> = {}) => ({ orderId: id, sigla: id, nome: id, stato: "libera", listino: 200_000, trattato: null, rogito: null, divisaIl: null, movimenti: [], mq: 80, millesimi: null, ...over }) as unknown as UnitaGenerale;
  const affitto = { inquilino: "Rossi", canone: 650, dal: null as string | null, scadenza: "2027-02-01" } as const;
  const tutte = [u("A1"), u("A2", { affitto }), u("A3", { affitto, stato: "compromesso", trattato: 190_000 })];
  it("non è fra le libere, il canone si somma e una venduta resta venduta", () => {
    const v = riepilogoVendite({ unita: tutte, permessi: { importi: true, costi: true, margini: true, modifica: true } });
    expect(v).toMatchObject({ unita: 3, affittate: 1, canoni: 650, inVendita: 200_000, conteggi: { libera: 1, compromesso: 1 } });
    expect(tutte.map(nomeStatoUnita)).toEqual(["Libera", "In affitto", "Compromesso"]);
    expect(inAffitto(tutte[2])).toBe(false);
  });
  it("nel listino per le agenzie non si propone", () => {
    const d = componiListino({ azienda: { nome: "X" } as never, operazione: { nome: "Op" } as never, unita: tutte, conPrezzi: true, data: "2026-12-22" });
    expect(d.righe.map((r) => r.sigla).sort()).toEqual(["A1", "A3"]);
  });
  it("legge la risposta senza fidarsi e avvisa a novanta giorni", () => {
    expect(leggiAffitti(null).size).toBe(0);
    expect(leggiAffitti([{ order_id: "A", canone: "650", inquilino: " ", scadenza: "2027-02-01" }, {}]).get("A")).toEqual({ inquilino: null, canone: 650, dal: null, scadenza: "2027-02-01" });
    expect(scadenzaVicina(affitto, "2026-12-22")).toBe(41);
    expect(scadenzaVicina(affitto, "2026-10-01")).toBeNull();
  });
});
