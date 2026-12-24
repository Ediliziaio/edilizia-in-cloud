/** Stati del registro di consegna delle email, come si leggono nella scheda azienda. */
export const STATI_EMAIL: Record<string, string> = {
  sent: "Inviata",
  delivered: "Consegnata",
  queued: "In coda",
  failed: "Fallita",
  bounced: "Respinta",
};

export const emailNonArrivata = (stato: string) => stato === "failed" || stato === "bounced";

/** Campi del registro delle modifiche, col nome che si legge. */
const NOMI_CAMPO: Record<string, string> = {
  billing_status: "Stato fatturazione",
  subscription_plan_id: "Piano abbonamento",
  status: "Stato azienda",
  payment_method: "Metodo pagamento",
  trial_ends_at: "Scadenza trial",
  feature_overrides: "Override feature",
  whitelabel_tier: "Tier white-label",
  custom_max_orders: "Limite ordini custom",
  notes: "Note interne",
  email: "Email azienda",
  phone: "Telefono",
  vat_number: "P.IVA",
  fiscal_code: "Codice fiscale",
};

export const nomeCampo = (campo: string) => NOMI_CAMPO[campo] ?? campo;
