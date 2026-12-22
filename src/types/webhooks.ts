export const WEBHOOK_EVENTS = {
  "Contatti e opportunità": [
    "contact.created",
    "contact.updated",
    "contact.deleted",
    "opportunity.created",
    "opportunity.updated",
    "opportunity.stage_changed",
    "opportunity.won",
    "opportunity.lost",
  ],
  "Commesse": [
    "order.created",
    "order.status_changed",
    "order.completed",
    "order.cancelled",
  ],
  "Appuntamenti": [
    "appointment.created",
    "appointment.rescheduled",
    "appointment.cancelled",
    "appointment.completed",
  ],
  "Attività": [
    "task.created",
    "task.completed",
    "task.overdue",
  ],
  "Pagamenti": [
    "payment.received",
    "payment.failed",
  ],
} as const;

/**
 * Il nome che legge chi lavora in azienda. Il codice (`contact.created`) resta quello che riceve l'altro
 * programma nel campo `event`, quindi si mostra accanto e non si cambia mai.
 */
export const ETICHETTE_EVENTI_WEBHOOK: Record<string, string> = {
  "contact.created": "Contatto creato",
  "contact.updated": "Contatto modificato",
  "contact.deleted": "Contatto eliminato",
  "opportunity.created": "Opportunità creata",
  "opportunity.updated": "Opportunità modificata",
  "opportunity.stage_changed": "Opportunità spostata di fase",
  "opportunity.won": "Opportunità vinta",
  "opportunity.lost": "Opportunità persa",
  "order.created": "Commessa creata",
  "order.status_changed": "Stato della commessa cambiato",
  "order.completed": "Commessa conclusa",
  "order.cancelled": "Commessa annullata",
  "appointment.created": "Appuntamento creato",
  "appointment.rescheduled": "Appuntamento spostato",
  "appointment.cancelled": "Appuntamento annullato",
  "appointment.completed": "Appuntamento completato",
  "task.created": "Attività creata",
  "task.completed": "Attività completata",
  "task.overdue": "Attività scaduta",
  "payment.received": "Pagamento ricevuto",
  "payment.failed": "Pagamento bancario non riuscito",
};

export type WebhookEventType = typeof WEBHOOK_EVENTS[keyof typeof WEBHOOK_EVENTS][number];

export interface Webhook {
  id: string;
  company_id: string;
  name: string;
  url: string;
  secret?: string | null;
  is_active: boolean;
  events: string[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // Sicurezza + resilienza (migration 20261024110000)
  allowed_ips?: string[] | null;
  timeout_seconds?: number | null;
  consecutive_failures?: number | null;
  max_consecutive_failures?: number | null;
  paused_at?: string | null;
  paused_reason?: string | null;
}

export interface WebhookDelivery {
  id: string;
  webhook_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: "pending" | "success" | "failed" | "retrying";
  http_status: number | null;
  response_body: string | null;
  duration_ms: number | null;
  attempt_count: number;
  last_attempt_at: string;
  created_at: string;
  event_id?: string | null;
  occurred_at?: string | null;
  next_attempt_at?: string | null;
  lease_until?: string | null;
}
