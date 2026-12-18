/**
 * I casi della revisione del 18/12 che stanno nella pagina: soglia della «spesa senza lead» (B6),
 * attività riconosciuta dalla segnalazione salvata (B12), venduto su base piccola (B11).
 */
import { describe, expect, it } from "vitest";
import type { AttivitaAgenzia } from "@/lib/agenzia/lavoro";
import { avvisiCliente, type ClienteAgenzia } from "@/lib/agenzia/riepilogo";
import { contestoDaSchede, segnalazioniCliente, sogliaSpesaSenzaLead } from "@/lib/agenzia/segnalazioni";
import { linkSeguito, seguitoAperto, tipoDaAttivita } from "@/lib/agenzia/seguito";
import { confrontoStorico, type Valori } from "@/lib/agenzia/storico";

// La serie dei lead copre tutto il mese, anche i giorni che devono ancora venire.
const dicembre = Array.from({ length: 31 }, (_, i) => ({ giorno: `2026-12-${String(i + 1).padStart(2, "0")}`, lead: 0 }));
const cliente = (p: Partial<ClienteAgenzia> = {}): ClienteAgenzia => ({
  company_id: "c1", nome: "Serramenti Nord", logo_url: null, citta: null, propria: false, livello: "completo",
  lead: 0, lead_prec: 0, lead_meta: 0, lead_google: 0, lead_sito: 0, lead_altri: 0, opportunita: 0, lavorate: 0, ferme: 0, ore_primo_contatto: null,
  appuntamenti: 0, vendite: 0, vendite_prec: 0, valore_vendite: 0, valore_vendite_prec: 0, trattative_aperte: 0,
  spesa_meta: 0, spesa_google: 0, spesa_altro: 0, giorni_senza_lead: null, meta_stato: "connected", lead_giorni: dicembre, ...p,
});
const spesaSenzaLead = (c: ClienteAgenzia, oggi: Date, cpl: number | null = null) =>
  segnalazioniCliente(c, { cplObiettivo: cpl, oggi }).some((s) => s.id.endsWith(":spesa-senza-lead"));

describe("B6: spesa attiva, nessun lead", () => {
  it("il primo del mese 8 € non sono un allarme", () => {
    expect(spesaSenzaLead(cliente({ spesa_meta: 8 }), new Date(2026, 11, 1))).toBe(false);
  });
  it("sotto i tre giorni di periodo non scatta, nemmeno con tanta spesa", () => {
    expect(spesaSenzaLead(cliente({ spesa_meta: 400 }), new Date(2026, 11, 2))).toBe(false);
    expect(spesaSenzaLead(cliente({ spesa_meta: 400 }), new Date(2026, 11, 3))).toBe(true);
  });
  it("la soglia è il doppio del costo per lead obiettivo, mai sotto 30 €", () => {
    expect(sogliaSpesaSenzaLead()).toBe(50);
    expect(sogliaSpesaSenzaLead({ cplObiettivo: 10 })).toBe(30);
    expect(sogliaSpesaSenzaLead({ cplObiettivo: 60 })).toBe(120);
    expect(spesaSenzaLead(cliente({ spesa_meta: 100 }), new Date(2026, 11, 10), 60)).toBe(false);
    expect(spesaSenzaLead(cliente({ spesa_meta: 130 }), new Date(2026, 11, 10), 60)).toBe(true);
  });
  it("gli avvisi della scheda cliente usano la stessa soglia", () => {
    const c = cliente({ spesa_meta: 40 });
    const ctx = contestoDaSchede([{ company_id: "c1", costo_lead: 15 }])(c);
    expect(avvisiCliente(c, ctx).map((a) => a.testo)).toContain("Spesa attiva, nessun lead nel periodo");
    expect(avvisiCliente(c, { ...ctx, cplObiettivo: 40 }).map((a) => a.testo)).not.toContain("Spesa attiva, nessun lead nel periodo");
  });
});

describe("B12: l'attività nata da una segnalazione", () => {
  const att = (x: Partial<AttivitaAgenzia>): AttivitaAgenzia => ({ id: "t1", company_id: "c1", azienda: "Serramenti Nord", titolo: "Richiamare tutti entro venerdì", note: null,
    scadenza: null, ripete: "mai", assegnata_a: null, persona: null, creata_il: "2026-12-17T08:00:00Z", fatta_il: null, ...x });
  const [s] = segnalazioniCliente(cliente({ ferme: 3, lead: 20 }), { oggi: new Date(2026, 11, 10) });

  it("si riconosce dalla segnalazione salvata anche col titolo cambiato", () => {
    expect(seguitoAperto(s, [att({ segnalazione: "senza-risposta" })])?.id).toBe("t1");
    expect(seguitoAperto(s, [att({ segnalazione: "calo-lead" })])).toBeNull();
    expect(tipoDaAttivita(att({ segnalazione: "senza-risposta" }))).toBe("senza-risposta");
  });
  it("il link porta la segnalazione al modulo", () => {
    expect(new URLSearchParams(linkSeguito(s, new Date(2026, 11, 10)).split("?")[1]).get("seg")).toBe("senza-risposta");
  });
});

describe("B11: il venduto rispetto al solito", () => {
  const v = (x: Partial<Valori> = {}): Valori => ({ lead: 100, appuntamenti: 30, vendite: 10, valore: 50000, spesa: 2000, ...x });
  it("con poche vendite prima niente percentuale sul venduto", () => {
    const prima = [v({ vendite: 1, valore: 8000 }), v({ vendite: 2, valore: 9000 }), v({ vendite: 1, valore: 4000 })].map((valori) => ({ valori, giorni: 30 }));
    const r = confrontoStorico(v({ vendite: 1, valore: 3000 }), 30, prima).find((x) => x.chiave === "valore")!;
    expect(r.scarto).toBeNull();
    expect(r.nota).toBe("Base piccola");
  });
  it("con abbastanza vendite sì", () => {
    const prima = [v(), v(), v()].map((valori) => ({ valori, giorni: 30 }));
    expect(confrontoStorico(v({ valore: 40000 }), 30, prima).find((x) => x.chiave === "valore")!.scarto).toBeCloseTo(-0.2);
  });
});
