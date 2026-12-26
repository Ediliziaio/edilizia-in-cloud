/** Il registro delle azioni in parole semplici. Il nome tecnico resta nel dettaglio della riga. */
const AZIONI: Record<string, string> = {
  "plan.change": "Cambiato il piano", "company.update": "Modificati i dati dell’azienda", "company_status_change": "Cambiato lo stato dell’azienda",
  "invoice.view": "Aperta una fattura", "feature_flag.toggle": "Cambiata una funzionalità", feature_flag_access: "Cambiato l’accesso a una funzionalità",
  "impersonation.start": "Entrato nell’azienda", "impersonation.stop": "Uscito dall’azienda", "impersonation.end": "Uscito dall’azienda",
  "user.reset_password": "Reimpostata la password di un utente", "user.delete": "Eliminato un utente",
  "platform_user.delete": "Eliminato un utente del team", "platform_user.reset_password": "Reimpostata la password di un utente del team", permissions_updated: "Cambiati i permessi",
  "multi_company_user.delete": "Eliminato un utente con più aziende", "multi_company_access.revoke": "Tolto l’accesso a un’azienda",
  "portal_course.grant.bulk": "Dato l’accesso a un corso", "portal_course.grant.revoke": "Tolto l’accesso a un corso",
  subscription_plan_create: "Creato un piano", subscription_plan_update: "Modificato un piano", subscription_plan_delete: "Eliminato un piano", subscription_plan_duplicate: "Duplicato un piano",
  admin_export_company_data: "Scaricati i dati di un’azienda", export_company_data: "Scaricati i dati di un’azienda", process_deletion: "Eseguita una cancellazione dati",
};
const TABELLE: Record<string, string> = {
  companies: "azienda", profiles: "utente", user_roles: "ruolo di un utente", platform_settings: "impostazione di piattaforma", subscription_plans: "piano",
  plan_feature_defaults: "funzionalità di un piano", company_feature_overrides: "eccezione di un’azienda", orders: "commessa", customers: "cliente",
  invoices: "fattura", documenti_fiscali: "documento fiscale", employees: "dipendente", company_addons: "aggiunta di un’azienda", platform_announcements: "annuncio",
};
const OPERAZIONI: Record<string, string> = { INSERT: "Nuovo dato", UPDATE: "Modifica", DELETE: "Eliminazione" };

export const TIPO_REGISTRO: Record<string, string> = { central: "Dati", admin: "Azione admin", flag: "Funzionalità" };

export function azioneLeggibile(azione: string): string {
  if (AZIONI[azione]) return AZIONI[azione];
  const dato = /^(INSERT|UPDATE|DELETE) (\S+)$/.exec(azione);
  if (dato) return `${OPERAZIONI[dato[1]]}: ${TABELLE[dato[2]] ?? dato[2].replaceAll("_", " ")}`;
  const testo = azione.replace(/[._]+/g, " ").trim();
  return testo ? testo.charAt(0).toUpperCase() + testo.slice(1) : "—";
}

const SEGRETO = /(_key|_secret|_token|_pass|_password|_pin)$|^(password|token|secret|pin|api_?key|value_encrypted)$/i;
const NON_SEGRETO = /(public|publishable|anon|site)_key$|_key_set$/i;
const eSegreto = (nome: string) => SEGRETO.test(nome) && !NON_SEGRETO.test(nome);

/** Toglie i valori di chiavi, password e token: nel registro si legge che sono cambiati, non quali sono. */
export function senzaSegreti(dati: unknown): unknown {
  if (Array.isArray(dati)) return dati.map(senzaSegreti);
  if (!dati || typeof dati !== "object") return dati;
  const riga = dati as Record<string, unknown>;
  // Un'impostazione è fatta di `key` e `value`: il segreto sta in `value`, il suo nome in `key`.
  const impostazioneSegreta = typeof riga.key === "string" && eSegreto(riga.key);
  return Object.fromEntries(Object.entries(riga).map(([nome, valore]) =>
    [nome, valore != null && valore !== "" && typeof valore !== "boolean" && (eSegreto(nome) || (impostazioneSegreta && nome === "value")) ? "•••• nascosto" : senzaSegreti(valore)]));
}
