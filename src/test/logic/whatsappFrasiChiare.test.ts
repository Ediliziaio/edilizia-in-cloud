import { describe, expect, it } from "vitest";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";
import { problemiNumero } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { attesaDa } from "@/lib/whatsapp/attesa";
import { categoriaModello, invioFermo, nomeModello, statoDestinatario, statoInvio } from "@/lib/whatsapp/modelli";

const testi = (n: Parameters<typeof problemiNumero>[0]) => problemiNumero(n).map((p) => p.testo);

describe("numeri WhatsApp: cosa non va e cosa fare", () => {
  it("tace se è tutto a posto o se il numero è stato tolto", () => {
    expect(testi({ stato: "active", webhook_verified: true, quality_rating: "GREEN" })).toEqual([]);
    expect(testi({ stato: "removed", webhook_verified: false })).toEqual([]);
  });
  it("sospeso, collegamento da verificare e segnalazioni dicono anche il rimedio", () => {
    expect(testi({ stato: "suspended", webhook_verified: false })).toEqual([expect.stringContaining("Ricollegalo")]);
    expect(testi({ stato: "active", webhook_verified: false, quality_rating: "RED" })).toEqual([
      expect.stringContaining("potrebbero non arrivare"), expect.stringContaining("Ferma gli invii di massa"),
    ]);
  });
});

it("un invio programmato e mai partito si riconosce dopo mezz'ora, non prima", () => {
  const adesso = Date.parse("2026-12-25T12:00:00Z");
  const invio = { status: "scheduled", started_at: null as string | null, scheduled_at: "2026-12-25T11:00:00Z" };
  expect(invioFermo(invio, adesso)).toBe(true);
  expect(invioFermo({ ...invio, scheduled_at: "2026-12-25T11:45:00Z" }, adesso)).toBe(false);
  expect(invioFermo({ ...invio, status: "completed" }, adesso)).toBe(false);
  // Fuori dalla fascia oraria (ora italiana) sta aspettando, non è fermo: le 12 UTC sono le 13.
  expect(invioFermo({ ...invio, window_start: "14:00", window_end: "18:00" }, adesso)).toBe(false);
  expect(invioFermo({ ...invio, window_start: "12:45", window_end: "18:00" }, adesso)).toBe(false);
  expect(invioFermo({ ...invio, window_start: "09:00", window_end: "18:00" }, adesso)).toBe(true);
});

it("nomi leggibili dei modelli e attesa in breve", () => {
  expect(nomeModello("promo_infissi_primavera")).toBe("Promo infissi primavera");
  expect(attesaDa(new Date(Date.now() - 3 * 3_600_000 - 60_000).toISOString())).toBe("3 h");
});

it("le frasi che arrivano a t() da una variabile ci sono in tutte le lingue", () => {
  const frasi = new Set([
    ...["suspended", "pending", "active"].flatMap((stato) => ["RED", "YELLOW"].flatMap((quality_rating) => testi({ stato, quality_rating, webhook_verified: false }))),
    ...["scheduled", "sending", "completed", "failed", "cancelled", "draft"].map((s) => statoInvio(s).nome),
    ...["pending", "sending", "sent", "delivered", "read", "replied", "failed", "skipped", "cancelled"].map(statoDestinatario),
    ...["MARKETING", "UTILITY", "AUTHENTICATION"].map(categoriaModello),
  ]);
  const mancanti = Object.entries({ ro, sq, arMA, arEG, de, fr, en, es }).flatMap(([l, d]) => [...frasi].filter((f) => !d[f]).map((f) => `${l}: ${f}`));
  expect(mancanti).toEqual([]);
});
