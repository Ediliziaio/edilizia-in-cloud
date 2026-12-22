/**
 * Cosa riceve l'altro programma, evento per evento. I campi sono quelli che il database mette nel messaggio
 * (`private.global_webhook_record_event`): se lì ne cambia uno, si cambia anche qui. Li confronta il test webhookEsempi.
 */
const ID = "7b1f…", ALTRO = "2c9e…";
const CONTATTO = { id: ID, company_id: "a41c…", first_name: "Mario", last_name: "Rossi", email: "mario@example.com", phone: "+393331234567", assigned_to: ALTRO };
const OPPORTUNITA = { id: ID, company_id: "a41c…", name: "Rifacimento tetto", contact_id: ALTRO, pipeline_id: "91d0…", stage_id: "5e77…", status: "open", value: 18500, assigned_to: ALTRO };
const COMMESSA = { id: ID, company_id: "a41c…", order_code: "2026-014", status: "in_progress", status_name: "in_lavorazione", current_status_id: "c3a8…", total_amount: 24200, assigned_to: ALTRO };
const APPUNTAMENTO = { id: ID, company_id: "a41c…", title: "Sopralluogo", appointment_date: "2027-01-15", appointment_time: "09:30:00", calendar_id: "d2b6…", contact_id: ALTRO, status: "scheduled", assigned_to: ALTRO };
const ATTIVITA = { id: ID, company_id: "a41c…", title: "Richiamare il cliente", status: "da_fare", due_date: "2027-01-15", contact_id: ALTRO, assigned_to: ALTRO };

export const DATI_ESEMPIO_WEBHOOK: Record<string, Record<string, unknown>> = {
  "contact.created": CONTATTO,
  "contact.updated": CONTATTO,
  "contact.deleted": { id: ID, company_id: "a41c…" },
  "opportunity.created": OPPORTUNITA,
  "opportunity.updated": OPPORTUNITA,
  "opportunity.stage_changed": { ...OPPORTUNITA, previous_stage_id: "0f12…" },
  "opportunity.won": { ...OPPORTUNITA, status: "won" },
  "opportunity.lost": { ...OPPORTUNITA, status: "lost" },
  "order.created": COMMESSA,
  "order.status_changed": { ...COMMESSA, previous_status: "pending" },
  "order.completed": { ...COMMESSA, status: "completed", status_name: "conclusa" },
  "order.cancelled": { ...COMMESSA, status: "cancelled", status_name: "annullata" },
  "appointment.created": APPUNTAMENTO,
  "appointment.rescheduled": { ...APPUNTAMENTO, previous_date: "2027-01-14", previous_time: "15:00:00" },
  "appointment.cancelled": { ...APPUNTAMENTO, status: "cancelled" },
  "appointment.completed": { ...APPUNTAMENTO, status: "completed" },
  "task.created": ATTIVITA,
  "task.completed": { ...ATTIVITA, status: "completed" },
  "task.overdue": { id: ID, company_id: "a41c…", due_date: "2026-12-20", status: "da_fare" },
  "payment.received": { id: ID, company_id: "a41c…", invoice_id: ALTRO, amount: 1220, payment_date: "2027-01-10", payment_method: "bonifico" },
  "payment.failed": { id: ID, company_id: "a41c…", invoice_id: ALTRO, amount: 1220, currency: "EUR", direction: "out", status: "failed" },
};

export function esempioAvviso(evento: string): string {
  return JSON.stringify({ id: "5f0c1d3e-…", event: evento, timestamp: "2027-01-15T10:15:00Z", data: DATI_ESEMPIO_WEBHOOK[evento] }, null, 2);
}
