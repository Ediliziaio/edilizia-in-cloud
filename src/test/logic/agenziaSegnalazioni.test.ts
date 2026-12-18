import { describe, expect, it } from "vitest";
import type { ClienteAgenzia } from "@/lib/agenzia/riepilogo";
import { criticitaReport, daVerificareOggi, datiInsufficienti, segnalazioniCliente } from "@/lib/agenzia/segnalazioni";

const cliente = (p: Partial<ClienteAgenzia> = {}): ClienteAgenzia => ({
  company_id: "c1", nome: "Serramenti Nord", logo_url: null, citta: null, propria: false, livello: "completo",
  lead: 40, lead_prec: 40, lead_meta: 40, lead_google: 0, lead_sito: 0, lead_altri: 0, opportunita: 10, lavorate: 10, ferme: 0, ore_primo_contatto: 2,
  appuntamenti: 8, vendite: 2, vendite_prec: 2, valore_vendite: 20000, valore_vendite_prec: 20000, trattative_aperte: 4,
  spesa_meta: 1000, spesa_google: 0, spesa_altro: 0, giorni_senza_lead: 0, meta_stato: "connected", lead_giorni: [], ...p,
});

describe("Da verificare oggi", () => {
  it("un cliente in ordine non genera segnalazioni", () => {
    expect(segnalazioniCliente(cliente())).toEqual([]);
  });
  it("chi non condivide i numeri non viene giudicato", () => {
    expect(segnalazioniCliente(cliente({ livello: "senza_permesso", ferme: 20 }))).toEqual([]);
  });
  it("il collegamento rotto viene prima di tutto, con responsabile Integrazioni", () => {
    const s = daVerificareOggi([cliente({ company_id: "a", ferme: 30 }), cliente({ company_id: "b", meta_stato: "expired" })]);
    expect(s[0]).toMatchObject({ company_id: "b", tipo: "dati", responsabile: "Integrazioni" });
  });
  it("lead senza risposta: casi, confronto e azione", () => {
    const [s] = segnalazioniCliente(cliente({ ferme: 18, ore_primo_contatto: 30 }));
    expect(s).toMatchObject({ grave: true, casi: 18, responsabile: "Call center" });
    expect(s.osservato).toBe("18 lead degli ultimi 30 giorni senza un tentativo registrato");
    expect(s.confronto).toBe("Mediana del primo contatto: 30 ore");
    expect(s.pagina).toContain("stato=senza_risposta");
  });
  it("un calo su base piccola non è un giudizio di rendimento", () => {
    expect(segnalazioniCliente(cliente({ lead: 2, lead_prec: 8 }))).toEqual([]);
    expect(segnalazioniCliente(cliente({ lead: 20, lead_prec: 40 })).map((s) => s.id)).toEqual(["c1:calo-lead"]);
  });
  it("spesa senza lead è un problema di dati, non di rendimento", () => {
    const [s] = segnalazioniCliente(cliente({ lead: 0, lead_prec: 30 }));
    expect(s).toMatchObject({ tipo: "dati", grave: true });
  });
  it("pochi lead e nessuna spesa: dati insufficienti, nessun avviso", () => {
    const c = cliente({ lead: 3, lead_prec: 2, spesa_meta: 0 });
    expect(segnalazioniCliente(c)).toEqual([]);
    expect(datiInsufficienti([c])).toHaveLength(1);
  });
});

describe("criticità del report al cliente", () => {
  it("al massimo tre, le gravi prima, anche senza livello d'accesso nei dati salvati", () => {
    const c = cliente({ meta_stato: "expired", ferme: 9, lead: 0, lead_prec: 30, livello: undefined as never });
    const r = criticitaReport(c);
    expect(r.length).toBeGreaterThan(0);
    expect(r.length).toBeLessThanOrEqual(3);
    expect(r[0]).toMatchObject({ grave: true, responsabile: "Integrazioni" });
  });
  it("cliente in ordine: nessuna criticità", () => {
    expect(criticitaReport(cliente())).toEqual([]);
  });
});
