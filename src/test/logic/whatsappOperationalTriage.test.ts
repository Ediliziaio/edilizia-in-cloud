import { classifyOperationalMessage } from "../../../supabase/functions/whatsapp-ai-processor/operationalTriage";
import { describe, expect, it } from "vitest";
import { classifyWhatsAppOperationalMessage } from "@/lib/whatsappOperationalTriage";

describe("whatsapp operational triage", () => {
  it("recognizes DDT and marks it for high-priority review", () => {
    const triage = classifyWhatsAppOperationalMessage({
      message_type: "image",
      content_text: "DDT fornitore Rossi consegna materiale in cantiere",
      processing_status: "processed",
    });

    expect(triage.intent).toBe("ddt");
    expect(triage.priority).toBe("alta");
    expect(triage.requiresReview).toBe(true);
    expect(triage.route).toContain("Magazzino");
  });

  it("recognizes daily work reports from audio-like messages", () => {
    const triage = classifyWhatsAppOperationalMessage({
      message_type: "audio",
      content_text: "Oggi abbiamo fatto posa telai 7 ore materiali usati schiuma e tasselli",
      processing_status: "processed",
    });

    expect(triage.intent).toBe("rapportino");
    expect(triage.route).toContain("Rapportini");
    expect(triage.confidence).toBeGreaterThan(0.7);
  });

  it("prefers saved AI triage when present", () => {
    const triage = classifyWhatsAppOperationalMessage({
      message_type: "text",
      content_text: "ok",
      ai_extracted_data: {
        operational_triage: {
          intent: "presenze",
          confidence: 0.93,
          priority: "media",
          requires_review: false,
          route: "Timbrature",
          title: "Timbratura confermata",
          summary: "Entrata rilevata.",
          suggested_action: "Registra ingresso.",
          signals: ["saved"],
        },
      },
    });

    expect(triage.source).toBe("saved");
    expect(triage.intent).toBe("presenze");
    expect(triage.requiresReview).toBe(false);
  });
});

describe("stessa classificazione nel bot e in Regia anche senza dati salvati", () => {
  const prove = [
    ["Quante ore ho fatto ieri?", "domanda"],
    ["A che punto è il cantiere di via Manzoni?", "domanda"],
    ["Mostra i rapportini di oggi", "domanda"],
    ["Dove sono le bolle di ieri?", "domanda"],
    ["Quanto cemento abbiamo ricevuto?", "domanda"],
    ["Avvisa l'ufficio che manca il cemento", "attivita_ufficio"],
    ["Chiedi agli acquisti di ordinare dieci sacchi", "attivita_ufficio"],
    ["Infortunio in cantiere, operaio ferito", "segnalazione"],
    ["Pericolo immediato, ponteggio instabile", "segnalazione"],
    ["C'è una perdita d'acqua, apri un ticket", "segnalazione"],
    ["Rapportino di oggi, lavorato 8 ore e montato il cartongesso", "rapportino"],
    ["Fine giornata, io otto ore e Luca sei", "rapportino"],
    ["Correggi il rapportino, erano sei ore e non otto", "rapportino"],
    ["Azi am lucrat opt ore la șantier, raport de lucru", "rapportino"],
    ["Hoy trabajé ocho horas, informe de obra", "rapportino"],
    ["Entrata ore sette e trenta", "presenze"],
    ["Timbra uscita adesso", "presenze"],
    ["DDT numero 15, consegna di mattoni", "ddt"],
    ["Scontrino benzina 45 euro", "scontrino"],
    ["Annulla", "annulla"],
    ["Confermo", "conferma"],
    ["Ciao", "unknown"],
    ["Quali foto sono arrivate ieri?", "domanda"],
    ["Quante presenze abbiamo oggi?", "domanda"],
  ] as const;

  it.each(prove)("%s → %s", (text, intent) => {
    const server = classifyOperationalMessage({ contentText: text });
    const ui = classifyWhatsAppOperationalMessage({ content_text: text });
    expect(server.intent).toBe(intent);
    expect(ui).toMatchObject({ intent, priority: server.priority, requiresReview: server.requires_review, confidence: server.confidence });
  });
});

it("una segnalazione urgente resta in revisione anche se il vocale contiene ore e materiali", () => {
  const text = "Rapportino di oggi, lavorato 8 ore, materiali usati e un operaio ferito";
  const triage = classifyWhatsAppOperationalMessage({ content_text: text, message_type: "audio" });
  expect(triage).toMatchObject({ intent: "segnalazione", priority: "alta", requiresReview: true });
});

it("una domanda su una consegna non diventa una timbratura", () => {
  expect(classifyWhatsAppOperationalMessage({ content_text: "Entrata merce, quando arriva la bolla?" }).intent).toBe("domanda");
});
