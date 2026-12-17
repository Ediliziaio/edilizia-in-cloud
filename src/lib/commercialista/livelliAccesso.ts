/**
 * I tre livelli di accesso che si danno a un commercialista, e cosa fa DAVVERO
 * ciascuno nel portale studio.
 *
 * Modulo puro: nessun React, nessun Supabase.
 */

export type AccessMode = "read_only" | "operational" | "approval_required";

// Cosa fa ogni livello DAVVERO dentro l'azienda (usePermissions.ts, puoScrivereContabilita,
// le guardie di companyRoutes e Warehouse): «Operativo» registra in contabilità e IVA,
// riconcilia la banca e modifica clienti e ticket; commesse e magazzino restano da consultare
// (le rotte di creazione e modifica rimandano indietro in modalità studio).
export const ACCESS_MODE_OPTIONS: Array<{ value: AccessMode; label: string; description: string }> = [
  {
    value: "read_only",
    label: "Solo lettura",
    description: "Guarda i dati e non cambia niente.",
  },
  {
    value: "operational",
    label: "Operativo",
    description: "Registra in contabilità e IVA, riconcilia la banca, modifica clienti e ticket. Commesse e magazzino restano da consultare.",
  },
  {
    value: "approval_required",
    label: "Con approvazione",
    description: "Consulta i dati e invia proposte di modifica. L’azienda decide quali approvare.",
  },
];

/** Dal più ristretto al più ampio. */
const DAL_PIU_RISTRETTO: AccessMode[] = ["read_only", "approval_required", "operational"];

/**
 * La delega che vale entrando in un'azienda: quella dello studio da cui si lavora.
 * Chi sta in più studi non somma i diritti: se lo studio attivo non ha una delega su
 * quell'azienda, o non si sa quale sia, vale la delega più ristretta fra quelle attive.
 */
export function delegaDelloStudio(
  righe: ReadonlyArray<{ firm_id: string; access_mode: string }>,
  studioAttivo: string | null | undefined,
): AccessMode | null {
  const valide = righe.filter((r): r is { firm_id: string; access_mode: AccessMode } => DAL_PIU_RISTRETTO.includes(r.access_mode as AccessMode));
  const dello = studioAttivo ? valide.filter((r) => r.firm_id === studioAttivo) : [];
  const scelte = (dello.length ? dello : valide).map((r) => r.access_mode);
  return DAL_PIU_RISTRETTO.find((m) => scelte.includes(m)) ?? null;
}

export type FacoltaStudio = "Sì" | "Propone" | "No";

/**
 * Cosa può fare lo studio con ogni livello, detto per quello che il codice concede davvero
 * (usePermissions, puoScrivereContabilita, le guardie di rotta e le regole del database: vedi
 * docs/area-commercialista-audit-deleghe.md). L'ultima riga vale per ogni livello: nessuna delega
 * dà la gestione degli utenti, dell'abbonamento, dei pagamenti, delle firme o degli invii.
 */
export const FACOLTA_STUDIO: ReadonlyArray<{ chiave: string; voce: string; per: Record<AccessMode, FacoltaStudio> }> = [
  { chiave: "vede", voce: "Vedere fatture, prima nota, banca, costi, commesse e documenti", per: { read_only: "Sì", approval_required: "Sì", operational: "Sì" } },
  { chiave: "propone", voce: "Proporre modifiche che approvi tu (riparto dei costi, descrizioni, richieste)", per: { read_only: "No", approval_required: "Propone", operational: "No" } },
  { chiave: "contabilita", voce: "Registrare in contabilità generale e IVA", per: { read_only: "No", approval_required: "No", operational: "Sì" } },
  { chiave: "primanota", voce: "Registrare e correggere prima nota, scadenze e costi", per: { read_only: "No", approval_required: "No", operational: "Sì" } },
  { chiave: "banca", voce: "Riconciliare i movimenti bancari", per: { read_only: "No", approval_required: "No", operational: "Sì" } },
  { chiave: "clienti", voce: "Modificare clienti e ticket", per: { read_only: "No", approval_required: "No", operational: "Sì" } },
  { chiave: "commesse", voce: "Modificare commesse e magazzino", per: { read_only: "No", approval_required: "No", operational: "No" } },
  { chiave: "riservato", voce: "Gestire utenti, abbonamento, pagamenti, firme e invii", per: { read_only: "No", approval_required: "No", operational: "No" } },
];

/** Le facoltà che cambiano passando da un livello a un altro: prima di salvare si vede solo questo. */
export function differenzeLivello(prima: AccessMode, dopo: AccessMode) {
  return FACOLTA_STUDIO.filter((f) => f.per[prima] !== f.per[dopo])
    .map((f) => ({ chiave: f.chiave, voce: f.voce, prima: f.per[prima], dopo: f.per[dopo], toglie: f.per[dopo] === "No" }));
}
