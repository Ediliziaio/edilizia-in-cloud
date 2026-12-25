/** Stable identities. Labels are presentation only, never filter or storage keys. */
export const CUSTOM_FIELD_OBJECTS = [
  ["contact", "Contatto"], ["customer", "Cliente e committente"], ["opportunity", "Opportunità"], ["appointment", "Appuntamento"],
  ["order", "Ordine"], ["invoice", "Fattura"], ["quote", "Preventivo"], ["ticket", "Ticket"],
  ["task", "Task"], ["employee", "Dipendente"], ["candidato", "Candidato (Selezione)"],
  ["colloquio", "Colloquio Candidato"], ["warehouse", "Magazzino"], ["user", "Utente"],
  ["salesperson", "Venditore"], ["external_team", "Squadra Esterna"], ["supplier", "Fornitore"],
  ["ordini_variazione", "Ordine di Variazione"], ["giornale_lavori", "Giornale dei Lavori"],
  ["pos_document", "POS – Sicurezza"], ["duvri_document", "DUVRI – Sicurezza"],
  ["intervento", "Intervento / Assistenza"], ["rapportino", "Rapportino Intervento"],
  ["impianto", "Impianto Cliente"], ["contratto_manutenzione", "Contratto Manutenzione"],
  ["piano_manutenzione", "Piano Manutenzione"], ["subappaltatore", "Subappaltatore"],
  ["contratto_subappalto", "Contratto Subappalto"], ["sal_subappaltatore", "SAL Subappaltatore"],
  ["ordine_acquisto", "Ordine Acquisto (OdA)"], ["ddt_ricezione", "Bolla ricezione merce"],
  ["costo_aziendale", "Costo Aziendale"], ["company", "Azienda / Profilo"],
  ["product", "Prodotto (Articolo)"], ["family", "Famiglia Prodotto"],
  ["tariffa", "Tariffa / Manodopera"], ["catalog_category", "Categoria Listino"],
] as const;

export const OBJECT_NAME_MAP: Record<string, string> = Object.fromEntries(CUSTOM_FIELD_OBJECTS);
export const GROUP_OPTIONS = [{ value: "all", label: "Tutto" }, ...CUSTOM_FIELD_OBJECTS.map(([value, label]) => ({ value, label }))];
export const RENDERED_OBJECT_TYPES = new Set<string>([
  "customer", "contact", "opportunity", "appointment", "task", "employee", "warehouse",
  "ordini_variazione", "giornale_lavori", "duvri_document", "quote", "order",
  "supplier", "subappaltatore", "impianto", "ticket",
]);
export const isObjectRendered = (type: string) => RENDERED_OBJECT_TYPES.has(type);

/**
 * Gli oggetti di cui un testo sa leggere il campo: per gli altri non esiste una variabile da copiare.
 * Stesso elenco del motore dei testi (`resolveAutomationCustomConfig` in _shared/automationCustomFields.ts).
 */
const OGGETTI_CON_VARIABILE = new Set(["contact", "opportunity", "appointment", "order", "quote", "task", "employee", "warehouse"]);
export const haVariabile = (type: string) => OGGETTI_CON_VARIABILE.has(type);

/** Dove si usa il valore, oltre alla scheda in cui si compila. */
export function usoDelCampo(type: string): string {
  if (type === "contact") return "Si usa anche in email e automazioni";
  // L'azione «Aggiorna campo» non scrive su queste due schede.
  if (type === "employee" || type === "warehouse") return "Si legge anche nelle automazioni";
  return haVariabile(type) ? "Si usa anche nelle automazioni" : "";
}

/** I nomi che le persone vedono nel menu dell'app, dove l'etichetta storica dell'oggetto è diversa. */
const NOMI_IN_APP: Record<string, string> = { order: "Commessa", task: "Attività", ticket: "Assistenza" };
export const nomeOggetto = (type: string) => NOMI_IN_APP[type] ?? OBJECT_NAME_MAP[type] ?? type;

export function fieldObjectType(field: { objectType?: string; uniqueKey: string }): string {
  return field.objectType ?? field.uniqueKey.match(/^\{\{\s*([a-z_]+)\./)?.[1] ?? "";
}

export function toSnakeCase(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/**
 * La variabile di un campo dell'azienda, legata al suo id: non cambia se cambia il nome.
 * Vuota dove nessun testo la leggerebbe.
 */
export function customFieldKey(field: { id: string; name: string; object_type: string }): string {
  if (!haVariabile(field.object_type)) return "";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const key = uuid.test(field.id) ? `custom_${field.id.replace(/-/g, "")}` : toSnakeCase(field.name);
  return `{{ ${field.object_type}.${key} }}`;
}
