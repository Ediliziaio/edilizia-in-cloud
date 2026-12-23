import { describe, expect, it } from "vitest";
import { autonomiaCredito, descrizioneMovimento, giorniCompleti, tipoMovimento } from "@/lib/crediti/portafoglio";
import { nomeCompito } from "@/lib/crediti/nomiCompiti";

const ADESSO = Date.parse("2026-12-22T12:00:00Z");
const fa = (giorni: number) => new Date(ADESSO - giorni * 86_400_000).toISOString();
const t = (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v?.[k] ?? "");
const nome = (k: string) => nomeCompito(k, t);

describe("autonomia del credito", () => {
  it("divide la spesa delle ultime due settimane per 14 giorni", () => {
    const uscite = [{ amount_eur: 7, created_at: fa(14) }, { amount_eur: "7", created_at: fa(1) }];
    expect(autonomiaCredito(30, uscite, ADESSO)).toEqual({ alGiorno: 1, giorni: 30 });
  });
  it("ignora quello che è uscito prima e non inventa un ritmo se non si è speso", () => {
    expect(autonomiaCredito(30, [{ amount_eur: 50, created_at: fa(20) }], ADESSO)).toBeNull();
    expect(autonomiaCredito(30, [], ADESSO)).toBeNull();
  });
  it("chi spende da oggi non viene proiettato su una giornata sola", () => {
    expect(autonomiaCredito(10, [{ amount_eur: 3, created_at: fa(0.1) }], ADESSO)?.alGiorno).toBe(1);
  });
  it("un saldo sotto zero non dura giorni negativi", () => {
    expect(autonomiaCredito(-5, [{ amount_eur: 3, created_at: fa(1) }], ADESSO)?.giorni).toBe(0);
  });
});

describe("movimenti del registro", () => {
  const tipo = (direction: string, service: string, description: string | null) => tipoMovimento({ direction, service, description });
  it("distingue spesa, rimborso, omaggio, saldo iniziale e ricarica", () => {
    expect(tipo("out", "ai", "AI — email_triage")).toBe("deduction");
    expect(tipo("in", "email", "Rimborso invio email fallito: x")).toBe("refund");
    expect(tipo("in", "omaggio_benvenuto", "Omaggio di benvenuto: 10 €")).toBe("bonus");
    expect(tipo("in", "ai", "Credito AI in omaggio")).toBe("bonus");
    expect(tipo("in", "migrazione", null)).toBe("iniziale");
    expect(tipo("in", "email", "Ricarica Stripe")).toBe("topup");
  });
  it("al posto delle sigle del server scrive una frase", () => {
    expect(descrizioneMovimento("AI — pdf_vision_extract", t, nome)).toBe("Lettura di documenti e PDF");
    expect(descrizioneMovimento("Rimborso AI — email_estrai_allegato", t, nome)).toBe("Rimborso: Lettura degli allegati email");
    expect(descrizioneMovimento("transactional:quote_signature (over-quota 1x)", t, nome)).toBe("Email di servizio oltre la quota del piano");
    expect(descrizioneMovimento("Messaggio WhatsApp (text) verso 390000000000", t, nome)).toBe("Messaggio WhatsApp a 390000000000");
    expect(descrizioneMovimento("AI — compito_mai_visto", t, nome)).toBe("Compito mai visto");
    expect(descrizioneMovimento(null, t, nome)).toBe("—");
  });
  it("riempie con zero i giorni senza spesa", () => {
    expect(giorniCompleti([{ giorno: "2026-12-20", spent_eur: 2 }], new Date("2026-12-19T09:00:00Z"), new Date("2026-12-21T08:00:00Z")))
      .toEqual([{ giorno: "2026-12-19", spent_eur: 0 }, { giorno: "2026-12-20", spent_eur: 2 }, { giorno: "2026-12-21", spent_eur: 0 }]);
  });
});
