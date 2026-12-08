import { describe, expect, it } from "vitest";
import { normalizeVoiceProposal } from "@/lib/campo/voiceProposal";
describe("Le proposte AI non decidono ore o permessi", () => {
  it("scarta campi decisionali, ore fuori scala e materiali malformati", () => {
    const p = normalizeVoiceProposal({ trascrizione: " Posa ", dati_estratti: { lavorazione: "Pavimento", ore_lavorate: 40, stato: "approvato", presenze: [{ ore: 8 }], percentuale: 100, materiali: [null, { nome: "Malta", quantita: "otto" }, { nome: "Malta", quantita: 2, unita: "sacco" }] } });
    expect(p.dati_estratti).toEqual({ lavorazione: "Pavimento", note: "", materiali: [{ nome: "Malta", quantita: 2, unita: "sacco" }] }); expect(p.trascrizione).toBe("Posa");
  });
  it("null, array e campi incompleti non fanno bloccare il modulo", () => {
    expect(normalizeVoiceProposal(null).trascrizione).toBe(""); expect(normalizeVoiceProposal({ dati_estratti: { materiali: "inventato" } }).dati_estratti.materiali).toEqual([]);
  });
  it("non precompila ore che non sono state dichiarate", () => {
    expect(normalizeVoiceProposal({ dati_estratti: {} }).dati_estratti).not.toHaveProperty("ore_lavorate");
  });
});

describe("Fatti informativi della proposta vocale", () => {
  it("conserva sicurezza, incidenti, qualità e lingua senza promuoverli ad approvazioni", () => {
    const p = normalizeVoiceProposal({ trascrizione: " Ponteggio instabile ", dati_estratti: {
      sicurezza_alert: { rilevato: true, tipo: "near_miss", descrizione: " Una tavola si è mossa ", gravita: "alta", approvato: true },
      incidenti_segnalati: [" Pezzo danneggiato ", null, 2, ""], qualita_auto_valutazione: "da_rivedere", lingua_originale: "ro",
      stato: "approvato", company_id: "altra", order_id: "altro", avanzamento: 100,
    } });
    expect(p.dati_estratti).toMatchObject({
      sicurezza_alert: { rilevato: true, tipo: "near_miss", descrizione: "Una tavola si è mossa", gravita: "alta" },
      incidenti_segnalati: ["Pezzo danneggiato"], qualita_auto_valutazione: "da_rivedere", lingua_originale: "ro",
    });
    expect(p.dati_estratti.sicurezza_alert).not.toHaveProperty("approvato");
    for (const k of ["stato", "company_id", "order_id", "avanzamento"]) expect(p.dati_estratti).not.toHaveProperty(k);
  });

  it("non converte stringhe e valori inventati in rischi o certificazioni", () => {
    const p = normalizeVoiceProposal({ dati_estratti: {
      sicurezza_alert: { rilevato: "false", tipo: "tutto_conforme", gravita: "nessuna" },
      incidenti_segnalati: { approvato: true }, qualita_auto_valutazione: "certificata", lingua_originale: "<script>",
    } });
    for (const k of ["sicurezza_alert", "incidenti_segnalati", "qualita_auto_valutazione", "lingua_originale"]) expect(p.dati_estratti).not.toHaveProperty(k);
    expect(normalizeVoiceProposal({ dati_estratti: { sicurezza_alert: { rilevato: false } } }).dati_estratti.sicurezza_alert).toEqual({ rilevato: false });
  });

  it("mantiene un evento rilevato anche se tipo e gravità sono sconosciuti", () => {
    expect(normalizeVoiceProposal({ dati_estratti: { sicurezza_alert: { rilevato: true, tipo: "inventato", gravita: 10, descrizione: " Controllare " } } }).dati_estratti.sicurezza_alert)
      .toEqual({ rilevato: true, descrizione: "Controllare" });
  });

  it("limita testi ed elenchi informativi e ignora oggetti o array al posto dei record", () => {
    const p = normalizeVoiceProposal({ dati_estratti: {
      sicurezza_alert: { rilevato: true, descrizione: "a".repeat(5000) },
      incidenti_segnalati: Array.from({ length: 60 }, () => "b".repeat(4000)),
    } });
    expect(p.dati_estratti.sicurezza_alert?.descrizione).toHaveLength(2000);
    expect(p.dati_estratti.incidenti_segnalati).toHaveLength(20);
    expect(p.dati_estratti.incidenti_segnalati?.[0]).toHaveLength(1000);
    expect(normalizeVoiceProposal({ dati_estratti: [] }).dati_estratti).toEqual({ lavorazione: "", note: "", materiali: [] });
  });
});
