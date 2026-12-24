/**
 * Chi può leggere il file della chat che Silvio archivia in una commessa (24/12/2026).
 *
 * order_attachments.access_scope nasce «riservato»: senza indicarlo il documento lo vedevano solo gli
 * amministratori, e il cliente mai, anche quando Silvio rispondeva «visibile anche al cliente».
 * La regola è quella dei caricamenti dell'app. Silvio però scrive col service role, che il database non
 * ferma: i diritti di chi parla si controllano qui, con le stesse voci di private.office_company_rights.
 */
import { ambitoConsentito, ambitoDaNome, type AmbitoDocumento, type DirittiAmbito } from "../../../src/lib/commesse/ambitoDocumento.ts";

const AMMINISTRATORI = ["super_admin", "company_admin"];

/** null = i permessi non sono stati letti: nel dubbio non si archivia. */
function dirittiDiChiParla(chi: { primaryRole: string; staffPermissions?: Record<string, unknown> | null }): DirittiAmbito | null {
  if (AMMINISTRATORI.includes(chi.primaryRole)) return { isAdmin: true, canViewCosts: true, canViewOrderAmounts: true };
  const p = chi.staffPermissions;
  if (!p) return null;
  return {
    isAdmin: false,
    canViewCosts: p.can_view_costs === true || p.can_manage_purchasing === true,
    canViewOrderAmounts: p.can_view_order_amounts === true,
  };
}

const CHI_LO_LEGGE: Record<AmbitoDocumento, string> = {
  operativo: "chi segue la commessa",
  vendita: "chi vede gli importi di vendita",
  costi: "chi vede i costi",
  riservato: "solo gli amministratori",
};

export function ambitoAllegatoSilvio(
  chi: { primaryRole: string; staffPermissions?: Record<string, unknown> | null },
  file: { nome: string; tipo?: string | null; visibileAlCliente: boolean },
): { ambito: AmbitoDocumento; leggono: string } | { errore: string } {
  const diritti = dirittiDiChiParla(chi);
  if (!diritti) return { errore: "Non riesco a verificare i tuoi permessi sui documenti. Nessun file archiviato." };
  const proposto = ambitoDaNome(file.nome, file.tipo);
  // Il cliente non legge «costi» né «riservato»: un file che deve vedere si ferma a «vendita».
  const ambito = ambitoConsentito(file.visibileAlCliente && proposto !== "operativo" ? "vendita" : proposto, diritti);
  // Un «riservato» non si allarga oltre «costi»: a chi non li vede il database lo rifiuterebbe, qui lo si dice.
  if (ambito === "costi" && !diritti.canViewCosts) {
    return { errore: `«${file.nome}» sembra un documento con i costi o i margini dell'azienda: lo può archiviare solo chi vede i costi, o un amministratore.` };
  }
  return { ambito, leggono: CHI_LO_LEGGE[ambito] };
}
