import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { esitoInvio, etichettaInvio } from "@/lib/email/etichettaInvio";
import { inviiNonGiaNelFilo, type MessaggioStorico } from "@/lib/email/storicoScheda";

/**
 * «Aggiungi qui tutte le comunicazioni» (01/12/2026): nella scheda del contatto e in
 * quella del cliente entrano anche gli invii del registro `email_delivery_log`.
 */
describe("Il nome dell'invio", () => {
  it("dice che cosa abbiamo mandato, non il nome del modello", () => {
    expect(etichettaInvio("quote_signature")).toBe("Preventivo da firmare");
    expect(etichettaInvio("documento_send")).toBe("Documento");
  });

  it("un modello nuovo compare lo stesso, ripulito", () => {
    expect(etichettaInvio("promemoria_nuovo_tipo")).toBe("Promemoria nuovo tipo");
  });

  it("senza modello resta «Email» (le sequenze outreach non ne hanno uno)", () => {
    expect(etichettaInvio(null)).toBe("Email");
    expect(etichettaInvio("  ")).toBe("Email");
  });
});

describe("L'esito dell'invio", () => {
  it("l'apertura vince sulla consegna, e la consegna sull'invio", () => {
    expect(esitoInvio({ stato: "sent", consegnata_il: "2026-12-01", aperta_il: "2026-12-01" })).toMatchObject({ testo: "Aperta", rilievo: "aperta" });
    expect(esitoInvio({ stato: "sent", consegnata_il: "2026-12-01", aperta_il: null }).testo).toBe("Consegnata");
    expect(esitoInvio({ stato: "sent" }).testo).toBe("Inviata");
  });

  it("respinta e non partita sono segnalate come gravi", () => {
    expect(esitoInvio({ stato: "bounced" })).toEqual({ testo: "Respinta", grave: true, rilievo: "grave" });
    expect(esitoInvio({ stato: "failed" }).grave).toBe(true);
  });
});

describe("Gli invii che il filo racconta già", () => {
  const filo: MessaggioStorico[] = [
    { canale: "email", direzione: "out", controparte: "c@x.it", oggetto: "Fattura 12", testo: "", ts: "2026-12-01T10:00:00Z", ref_id: "out-1" },
    { canale: "email", direzione: "in", controparte: "c@x.it", oggetto: "Preventivo", testo: "", ts: "2026-12-01T10:00:00Z", ref_id: "in-1" },
  ];

  it("la stessa spedizione, già in casella, non si ripete", () => {
    const tenuti = inviiNonGiaNelFilo(
      [{ id: "a", oggetto: "Fattura 12", inviata_il: "2026-12-01T10:05:00Z" }],
      filo,
    );
    expect(tenuti).toEqual([]);
  });

  it("stesso oggetto ma un altro giorno è un altro invio", () => {
    const tenuti = inviiNonGiaNelFilo(
      [{ id: "a", oggetto: "Fattura 12", inviata_il: "2026-12-02T10:00:00Z" }],
      filo,
    );
    expect(tenuti.map((t) => t.id)).toEqual(["a"]);
  });

  it("un'email ricevuta con lo stesso oggetto non nasconde l'invio", () => {
    const tenuti = inviiNonGiaNelFilo(
      [{ id: "b", oggetto: "Preventivo", inviata_il: "2026-12-01T10:01:00Z" }],
      filo,
    );
    expect(tenuti.map((t) => t.id)).toEqual(["b"]);
  });
});

/**
 * Il filtro per autorizzazione vive nel database (`scheda_email_inviate`): qui si
 * controlla che la migrazione lo dica, come per `allarmeAIAgganci`. Provato dal vivo
 * il 01/12/2026 su cinque persone della stessa azienda: il titolare vede tutte e sei
 * le aree, l'amministrativa solo Fatturazione e Appuntamenti, il commerciale solo
 * Preventivi e Appuntamenti, il marketing solo Marketing e Appuntamenti, il
 * capocantiere solo Commesse e Appuntamenti.
 */
describe("Le aree delle comunicazioni stanno nel database", () => {
  const sql = readFileSync(
    resolve(process.cwd(), "supabase/migrations/20290729110000_comunicazioni_scheda_permessi.sql"),
    "utf8",
  );

  it("ogni area ha il suo permesso, e gli appuntamenti sono di tutti", () => {
    expect(sql).toMatch(/'documento\\_send',\s+'Fatturazione', 'can_view_billing'/);
    expect(sql).toMatch(/'quote\\_%',\s+'Preventivi',\s+'can_view_preventivi'/);
    expect(sql).toMatch(/'commesse%',\s+'Commesse',\s+'can_view_orders'/);
    expect(sql).toMatch(/'appuntamento%',\s+'Appuntamenti', null/);
  });

  it("il titolare non ha filtro, gli altri solo le aree che possono vedere", () => {
    expect(sql).toMatch(/if v_super or \(v_titolare and v_azienda = v_mia\) then\s+v_miei := null;/);
    expect(sql).toMatch(/\(v_miei is null or ar\.permesso is null or ar\.permesso = any\(v_miei\)\)/);
  });
});
