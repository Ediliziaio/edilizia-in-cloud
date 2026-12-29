import type { StaffPermissions } from "@/components/users/PermissionsDialog";
import { officeAccessSummary } from "@/lib/users/officeAccessSummary";
import { vociAccesePerArea, type AreaRiepilogo } from "@/lib/permessi/accessiEffettivi";

/**
 * Che cosa può e non può fare una persona, in parole semplici. Le frasi sono chiavi dei dizionari: ogni frase nuova
 * va in FRASI_RIEPILOGO, che visitaTesti.test.ts controlla in tutte le lingue.
 */
export interface Riepilogo { puo: string[]; nonPuo: string[]; sezioni: string[] }

const COPPIE = {
  commesse: ["Vede tutte le commesse", "Non vede le commesse"],
  modifica: ["Crea e modifica le commesse", "Non modifica le commesse"],
  importi: ["Vede venduto e importi", "Non vede venduto e importi"],
  costi: ["Vede i costi", "Non vede i costi"],
  margini: ["Vede i margini", "Non vede i margini"],
  fatture: ["Vede fatture e pagamenti", "Non vede fatture e pagamenti"],
  personale: ["Vede i dati del personale", "Non vede i dati del personale"],
} as const;
const MAGAZZINI = "Vede solo le commesse dei suoi magazzini e le sue";
const CLIENTI_SUOI = "Nel CRM vede solo i clienti e le trattative suoi";
const SOLA_LETTURA = "Guarda soltanto: non può cambiare i dati";
const CAMPO = ["Usa l'app Lavori, sui cantieri che gli sono assegnati", "Segna ore, foto e rapportini"];
const CAMPO_SUB = "Usa l'app Lavori, sulle commesse che gli sono affidate";
const CAMPO_NO = ["Non entra nel gestionale dell'ufficio", "Non vede venduto e importi", "Non vede i margini"];
const VUOTO = "Nessun permesso acceso: entra e trova quasi tutto chiuso";

export const FRASI_RIEPILOGO: readonly string[] = [
  ...Object.values(COPPIE).flat(), MAGAZZINI, CLIENTI_SUOI, SOLA_LETTURA, ...CAMPO, CAMPO_SUB, ...CAMPO_NO, VUOTO,
];

export function riepilogoPersona(
  ruolo: string | null | undefined, permessi: StaffPermissions | null, aree: readonly AreaRiepilogo[],
): Riepilogo {
  if (ruolo === "subcontractor") return { puo: [CAMPO_SUB], nonPuo: [...CAMPO_NO], sezioni: [] };
  if (ruolo === "employee" || ruolo === "worker") return { puo: [...CAMPO], nonPuo: [...CAMPO_NO], sezioni: [] };
  if (!permessi) return { puo: [], nonPuo: [VUOTO], sezioni: [] };
  const s = officeAccessSummary(permessi);
  const puo: string[] = [], nonPuo: string[] = [];
  const riga = (vero: boolean, [si, no]: readonly [string, string]) => { (vero ? puo : nonPuo).push(vero ? si : no); };
  riga(s.orders, permessi.only_my_warehouse ? [MAGAZZINI, COPPIE.commesse[1]] : COPPIE.commesse);
  riga(s.orders && s.editOrders && !permessi.sola_lettura, COPPIE.modifica);
  riga(s.amounts, COPPIE.importi);
  riga(s.costs, COPPIE.costi);
  riga(s.margins, COPPIE.margini);
  riga(s.invoices, COPPIE.fatture);
  riga(s.payroll, COPPIE.personale);
  if (permessi.only_assigned) nonPuo.push(CLIENTI_SUOI);
  if (permessi.sola_lettura) nonPuo.push(SOLA_LETTURA);
  return { puo, nonPuo, sezioni: vociAccesePerArea(aree, permessi as unknown as Record<string, unknown>).map((a) => a.label) };
}
