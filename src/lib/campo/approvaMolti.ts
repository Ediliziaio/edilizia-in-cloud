/**
 * Approvazione dei rapportini: la regola vive qui, una volta sola.
 * La usano il singolo (DecisioneRapportino) e l'approvazione a lotti.
 * Ordine fisso: controllo costo manodopera con impronta, rilettura del rapportino,
 * verifica dei collegamenti alle fasi, UPDATE con concorrenza ottimistica.
 * Costo, avanzamento, rendiconto e giornale li fa il database nei suoi trigger.
 */
import { supabase } from "@/integrations/supabase/client";
import { loadLaborReview, recheckLaborApproval, type LaborReview } from "./loadLaborReview";
import { validateReportPhaseLinks } from "./validateReportPhaseLinks";
import { messaggioApprovazione } from "./erroreApprovazione";
import { workReportOfficeCommand } from "@/lib/authorization/workReportOffice";

export type EsitoApprovazione =
  | { id: string; esito: "approvato" }
  | { id: string; esito: "saltato"; motivo: string };

type Ctx = { companyId: string; userId: string; mostraCosti: boolean; granular?:boolean };

/** Approva UN rapportino. Lancia se qualcosa non torna: nessun passaggio si salta. */
export async function approvaUnRapportino(
  ctx: Ctx,
  rapportinoId: string,
  orderId: string,
  controllo: { fingerprint: string; acknowledged: boolean },
  traduci: (s: string) => string = (s) => s,
): Promise<void> {
  const reviewed = await recheckLaborApproval(
    { companyId: ctx.companyId, orderId, reportId: rapportinoId, showCosts: ctx.mostraCosti }, controllo.fingerprint, controllo.acknowledged);
  await scriviApprovazione(ctx, rapportinoId, orderId, reviewed, traduci);
}

/** Scrive l'approvazione della versione appena controllata: se intanto è cambiata, `updated_at` non torna e non si scrive. */
async function scriviApprovazione(
  ctx: Ctx, rapportinoId: string, orderId: string,
  reviewed: LaborReview["target"], traduci: (s: string) => string = (s) => s,
): Promise<void> {
  const { companyId, userId } = ctx;
  // Prima di rendere il rapporto economicamente efficace, verifica tutti i
  // riferimenti. Una fase estranea non va ignorata DOPO l'approvazione.
  const { data: rapp, error: reportError } = await supabase.from("campo_rapportini")
    .select("fasi_lavorate, materiali_usati, percentuale_avanzamento, lavoro_completato, firma_cliente_url")
    .eq("id", rapportinoId).eq("order_id", orderId).eq("company_id", companyId)
    .eq("updated_at", reviewed.updated_at).single();
  if (reportError) throw reportError;
  if (!rapp) throw new Error(traduci("Rapportino cambiato: aggiorna il controllo prima di approvare."));
  await validateReportPhaseLinks(companyId, orderId, rapp);
  if(ctx.granular){await workReportOfficeCommand(rapportinoId,"approve",reviewed.updated_at);return;}
  const approvalQuery = supabase
    .from("campo_rapportini")
    .update({
      stato: "approvato",
      approvato: true,
      approvato_da: userId,
      approvato_at: new Date().toISOString(),
      motivo_rifiuto: null,
      pdf_url: null,
    })
    .eq("id", rapportinoId)
    .eq("order_id", orderId)
    .eq("company_id", companyId);
  const { data: updated, error } = await (reviewed.stato == null ? approvalQuery.is("stato", null) : approvalQuery.eq("stato", reviewed.stato))
    .eq("updated_at", reviewed.updated_at)
    .select("id").maybeSingle();
  if (error) throw error;
  if (!updated) throw new Error(traduci("Rapportino non aggiornato: potrebbe essere già cambiato. Aggiorna il controllo e verifica i permessi."));
}

/**
 * Approva molti rapportini, uno alla volta e in ordine. Ognuno è indipendente: un errore
 * non ferma gli altri. Con blocchi o avvisi il rapportino si salta: gli avvisi servono
 * occhi umani e in blocco non si confermano mai.
 */
export async function approvaRapportini(
  ctx: Ctx,
  righe: ReadonlyArray<{ id: string; orderId: string }>,
  onAvanzamento?: (fatti: number, totale: number) => void,
): Promise<EsitoApprovazione[]> {
  const esiti: EsitoApprovazione[] = [];
  for (const riga of righe) {
    let esito: EsitoApprovazione;
    try {
      const review = await loadLaborReview({ companyId: ctx.companyId, orderId: riga.orderId, reportId: riga.id, showCosts: ctx.mostraCosti });
      if (review.blockers.length) {
        esito = { id: riga.id, esito: "saltato", motivo: review.blockers[0] };
      } else if (review.warnings.length) {
        esito = { id: riga.id, esito: "saltato", motivo: `Ha degli avvisi da verificare: aprilo e confermali. ${review.warnings[0]}` };
      } else {
        // Il controllo è di adesso: rifarlo subito raddoppiava le letture (998 per 60 rapportini, 28/12/2026). Nel singolo
        // invece fra il controllo e il clic passa del tempo, e lì si ripete. Il conflitto di ore lo ferma comunque il database.
        await scriviApprovazione(ctx, riga.id, riga.orderId, review.target);
        esito = { id: riga.id, esito: "approvato" };
      }
    } catch (e) {
      esito = { id: riga.id, esito: "saltato", motivo: messaggioApprovazione(e) };
    }
    esiti.push(esito);
    onAvanzamento?.(esiti.length, righe.length);
  }
  return esiti;
}
