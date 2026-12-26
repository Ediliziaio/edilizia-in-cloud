/** Gli invii di massa WhatsApp: chi riceve, chi no, e che nessuno riceva due volte. Nessuna rete. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DbFinto, type Riga } from "../helpers/dbFinto";
import { dentroLaFascia, giroInvii, leggiEsito, type RispostaInvio } from "../../../supabase/functions/process-scheduled-broadcasts/giro";

const ADESSO = Date.parse("2026-12-28T10:03:00Z"); // le 11:03 in Italia
const ok = (n: number): RispostaInvio => ({ status: 200, corpo: { success: true, meta_message_id: `wamid.${n}` } });

function prepara(invio: Riga = {}, persone: Riga[] = [{}, {}, {}], destinatari: Riga[] = []) {
  const db = new DbFinto({
    whatsapp_broadcasts: [{
      id: "inv", company_id: "az", status: "scheduled", scheduled_at: "2026-12-28T10:00:00Z", created_at: "2026-12-28T09:59:00Z", started_at: null, completed_at: null,
      wa_number_id: "num", template_name: "promo", template_variables: { 1: "nome" }, window_start: "09:00", window_end: "18:00", total_contacts: persone.length, ...invio,
    }],
    ai_whatsapp_numbers: [{ id: "num", company_id: "az", stato: "active", deleted_at: null }],
    wa_meta_templates: [{ company_id: "az", wa_number_id: "num", template_name: "promo", template_language: "it_IT", variables_count: 1, status: "APPROVED" }],
    marketing_contacts: persone.map((p, i) => ({ id: `c${i}`, company_id: "az", first_name: `Cliente ${i}`, opt_out: false, optout_whatsapp: false, unsubscribed: false, deleted_at: null as string | null, ...p })),
    whatsapp_broadcast_recipients: persone.map((_, i) => ({ id: `d${i}`, broadcast_id: "inv", contact_id: `c${i}`, phone: `+39000000000${i}`, status: "pending", sent_at: null as string | null, meta_message_id: null as string | null, error_message: null as string | null, ...destinatari[i] })),
  });
  let ora = ADESSO;
  const spediti: Record<string, unknown>[] = [];
  const giro = (rispondi: (n: number) => RispostaInvio | Promise<RispostaInvio> = ok) => giroInvii({
    db: db.client, adesso: () => ora, attendi: async (ms) => { ora += ms; },
    spedisci: async (corpo) => { spediti.push(corpo); return rispondi(spediti.length); },
  });
  return { db, spediti, giro, avanti: (ms: number) => { ora += ms; }, invio: () => db.righe("whatsapp_broadcasts")[0], stati: () => db.righe("whatsapp_broadcast_recipients").map((r) => r.status) };
}

it("spedisce a tutti nella lingua del modello, salva l'id di Meta e chiude", async () => {
  const p = prepara();
  await p.giro();
  expect(p.spediti).toHaveLength(3);
  expect(p.spediti[0]).toMatchObject({
    company_id: "az", wa_number_id: "num", contact_id: "c0", idempotency_key: "broadcast:inv:390000000000",
    template: { name: "promo", language: "it_IT", components: [{ type: "body", parameters: [{ type: "text", text: "Cliente 0" }] }] },
  });
  expect(p.stati()).toEqual(["sent", "sent", "sent"]);
  expect(p.db.righe("whatsapp_broadcast_recipients")[0].meta_message_id).toBe("wamid.1");
  expect(p.invio()).toMatchObject({ status: "completed", sent_count: 3, failed_count: 0 });
});

it("un invio fermo da più di un giorno non parte: si chiude col motivo", async () => {
  const p = prepara({ scheduled_at: "2026-10-01T10:00:00Z" });
  await p.giro();
  expect(p.spediti).toHaveLength(0);
  expect(p.invio().status).toBe("failed");
  expect(p.stati()).toEqual(["cancelled", "cancelled", "cancelled"]);
});

it("fuori dalla fascia oraria aspetta senza toccare niente", async () => {
  const p = prepara({ window_start: "14:00" });
  await p.giro();
  expect(p.spediti).toHaveLength(0);
  expect(p.invio().status).toBe("scheduled");
  expect(dentroLaFascia("22:00", "06:00", Date.parse("2026-12-28T22:30:00Z"))).toBe(true);
});

it("salta chi non vuole messaggi, chi è stato eliminato e chi non ha il dato del modello", async () => {
  const p = prepara({}, [{ optout_whatsapp: true }, { deleted_at: "2026-12-01T00:00:00Z" }, { first_name: " " }, { unsubscribed: true }, {}]);
  await p.giro();
  expect(p.spediti).toHaveLength(1);
  expect(p.stati()).toEqual(["skipped", "skipped", "skipped", "skipped", "sent"]);
  expect(p.db.righe("whatsapp_broadcast_recipients")[2].error_message).toBe("Manca nella scheda: Nome");
});

it("credito finito: si ferma al primo e lo scrive a tutti gli altri", async () => {
  const p = prepara();
  await p.giro(() => ({ status: 402, corpo: { error: "insufficient_credits", message: "Crediti WhatsApp esauriti" } }));
  expect(p.spediti).toHaveLength(1);
  expect(p.stati()).toEqual(["failed", "cancelled", "cancelled"]);
  expect(p.db.righe("whatsapp_broadcast_recipients")[2].error_message).toBe("Crediti WhatsApp esauriti");
  expect(p.invio()).toMatchObject({ status: "failed", failed_count: 1 });
});

it("senza risposta non si sa se è partito: resta in invio e dopo dieci minuti riprova con la stessa chiave", async () => {
  const p = prepara({}, [{}]);
  await p.giro(() => { throw new Error("rete"); });
  expect(p.stati()).toEqual(["sending"]);
  p.avanti(60_000);
  await p.giro();
  expect(p.spediti).toHaveLength(1);
  expect(p.invio().status).toBe("sending");
  p.avanti(11 * 60_000);
  await p.giro();
  expect(p.spediti.map((s) => s.idempotency_key)).toEqual(["broadcast:inv:390000000000", "broadcast:inv:390000000000"]);
  expect(p.invio().status).toBe("completed");
});

it("«Annulla» a metà ferma gli altri", async () => {
  const p = prepara();
  await p.giro((n) => { p.invio().status = "cancelled"; return ok(n); });
  expect(p.spediti).toHaveLength(1);
  expect(p.stati()).toEqual(["sent", "pending", "pending"]);
  expect(p.invio().status).toBe("cancelled");
});

it("servizio momentaneamente fermo: tornano in attesa e si riparte", async () => {
  const p = prepara();
  await p.giro(() => ({ status: 503, corpo: { code: "consent_unavailable" } }));
  expect(p.stati()).toEqual(["pending", "pending", "pending"]);
  await p.giro();
  expect(p.invio()).toMatchObject({ status: "completed", sent_count: 3 });
});

it("un invio lungo si divide fra più giri; due giri insieme non doppiano nessuno", async () => {
  const p = prepara({}, Array.from({ length: 60 }, () => ({})));
  await p.giro();
  expect(p.spediti.length).toBeLessThan(60);
  expect(p.stati()).not.toContain("sending");
  await Promise.all([p.giro(), p.giro()]);
  expect(new Set(p.spediti.map((s) => s.to)).size).toBe(60);
  expect(p.spediti).toHaveLength(60);
});

it("modello non approvato o numero scollegato: niente parte", async () => {
  for (const guasta of [(p: ReturnType<typeof prepara>) => { p.db.righe("wa_meta_templates")[0].status = "PAUSED"; }, (p: ReturnType<typeof prepara>) => { p.db.righe("ai_whatsapp_numbers")[0].stato = "suspended"; }]) {
    const p = prepara(); guasta(p); await p.giro();
    expect(p.spediti).toHaveLength(0);
    expect(p.invio().status).toBe("failed");
  }
});

it("legge gli errori: per tutti, per uno solo, già scritto", () => {
  expect(leggiEsito({ status: 502, corpo: { error: "x", meta_error: { code: 132015 } } }).tipo).toBe("ferma");
  expect(leggiEsito({ status: 502, corpo: { error: "x", meta_error: { code: 131026 } } }).tipo).toBe("fallito");
  expect(leggiEsito({ status: 409, corpo: { code: "operation_conflict" } }).tipo).toBe("saltato");
  expect(leggiEsito({ status: 403, corpo: { code: "whatsapp_opt_out" } }).tipo).toBe("saltato");
});

it("la funzione accetta solo il segreto del cron, mai un ruolo letto da un token non verificato", () => {
  const codice = readFileSync("supabase/functions/process-scheduled-broadcasts/index.ts", "utf8");
  expect(codice).toContain("if (!cronSecretValido(req))");
  expect(codice).not.toContain("atob");
});
