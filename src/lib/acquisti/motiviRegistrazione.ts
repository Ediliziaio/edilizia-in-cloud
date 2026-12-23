/**
 * Perché le fatture non si registrano da sole, in due parole e con la pagina dove si sistema.
 * I motivi per esteso li scrive `fattura_registrazione_giudizio` nel database: qui si riconoscono
 * dall'inizio della frase. Un motivo nuovo che non è in elenco si mostra così com'è.
 */
export interface MotivoBreve { testo: string; to?: string; permesso?: "canViewBilling" | "canViewSettingsSuppliers" }

const FORNITORI = { to: "/azienda/impostazioni/fornitori", permesso: "canViewSettingsSuppliers" } as const;
const TIPI = { to: "/azienda/documenti/tipi-fornitori", permesso: "canViewBilling" } as const;

export const MOTIVI_BREVI: Array<[inizio: string, breve: MotivoBreve]> = [
  ["la fattura non porta né P.IVA", { testo: "Senza partita IVA: le registri tu" }],
  ["fornitore non in rubrica", { testo: "Fornitore non in rubrica", ...FORNITORI }],
  ["più fornitori con gli stessi identificativi", { testo: "Fornitore doppio in rubrica", ...FORNITORI }],
  ["il fornitore collegato a mano non è quello", { testo: "Fornitore diverso da quello della fattura" }],
  ["nessun conto per questo fornitore", { testo: "Fornitore senza tipo né conto di costo", ...TIPI }],
  ["nessuna commessa, e per questo fornitore", { testo: "Non si sa su quale commessa va il costo" }],
  ["la commessa è soltanto proposta", { testo: "Commessa proposta, da confermare" }],
  ["più commesse collegate", { testo: "Più commesse: la divisione la decidi tu" }],
  ["fattura divisa fra più ordini", { testo: "Divisa fra più ordini: la registri tu" }],
  ["ordine agganciato solo perché", { testo: "Ordine agganciato solo per importo, da confermare" }],
  ["l'ordine ", { testo: "Ordine senza commessa" }],
  ["imponibile, IVA e totale non tornano", { testo: "Gli importi non tornano" }],
  ["senza imponibile", { testo: "Manca l'imponibile" }],
  ["verifica manuale in attesa", { testo: "Aspetta la tua verifica" }],
  ["anomalie da guardare", { testo: "Anomalie da guardare" }],
  ["nota di credito", { testo: "Note di credito: le colleghi tu" }],
  ["autofattura", { testo: "Autofatture: hanno una strada loro" }],
  ["fattura di subappalto", { testo: "Subappalto: passa dal contratto e dal SAL" }],
  ["fattura rifiutata", { testo: "Fatture rifiutate" }],
  ["una persona aveva disfatto", { testo: "Registrazione già disfatta da una persona" }],
];

export function motivoBreve(motivo: string): MotivoBreve {
  return MOTIVI_BREVI.find(([inizio]) => motivo.startsWith(inizio))?.[1] ?? { testo: motivo };
}

/** I motivi più frequenti. Quelli che differiscono solo per il numero dell'ordine si sommano. */
export function motiviPrincipali(motivi: Array<{ motivo: string; fatture: number }>, quanti = 3) {
  const somma = new Map<string, MotivoBreve & { fatture: number }>();
  for (const m of motivi) {
    const b = motivoBreve(m.motivo);
    const c = somma.get(b.testo);
    if (c) c.fatture += m.fatture;
    else somma.set(b.testo, { ...b, fatture: m.fatture });
  }
  return [...somma.values()].sort((a, b) => b.fatture - a.fatture).slice(0, quanti);
}
