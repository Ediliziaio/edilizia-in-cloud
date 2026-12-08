/**
 * Il preventivo col modello Bagni dell'azienda, dopo un solo «Sì» (07/12/2026).
 *
 * Gli strumenti del percorso Bagni restano gli stessi (verifica del modello, progetto con
 * modello congelato, PDF col renderer del modello, invio al solo operatore che scrive): qui
 * si concatenano invece di chiedere quattro conferme. Il primo che non riesce ferma la catena
 * e chi chiama ripiega sul computo.
 */
import type { ToolCtx, ToolResult } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { verificaModelloPreventivo } from "./verifica_modello_preventivo.ts";
import { inviaPreventivoBagno } from "./invia_preventivo_bagno.ts";
import { generaPdfModelloBagno } from "./genera_pdf_modello_bagno.ts";
import { inviaPdfModelloBagno } from "./invia_pdf_modello_bagno.ts";

const dati = (r: ToolResult) => (r.ok && r.data && typeof r.data === "object" ? r.data as Record<string, unknown> : null);

export async function preventivoBagnoAutomatico(ctx: ToolCtx, quoteId: string, modello: string): Promise<ToolResult & { passo?: string }> {
  const ferma = (passo: string, r: ToolResult) => ({ ...errResult(`bagno_${passo}`, r.ok ? "Esito non confermato." : r.user_message), passo });
  const v = await verificaModelloPreventivo(ctx, { modulo: "bagni", modello, quote_id: quoteId });
  const dv = dati(v);
  if (!dv || typeof dv.revisione_modello !== "string") return ferma("verifica", v);
  const p = await inviaPreventivoBagno(ctx, { quote_id: quoteId, modello, revisione_modello: dv.revisione_modello, revisione_preventivo: dv.revisione_preventivo ?? null });
  const dp = dati(p);
  if (!dp || typeof dp.progetto_id !== "string" || typeof dp.project_revision !== "string") return ferma("progetto", p);
  const g = await generaPdfModelloBagno(ctx, { progetto_id: dp.progetto_id, modello, revisione_progetto: dp.project_revision });
  const dg = dati(g);
  if (!dg || typeof dg.artifact_id !== "string") return ferma("pdf", g);
  // Il PDF va solo a chi scrive, che è chi lo controlla: è il «documento verificato» del percorso.
  const i = await inviaPdfModelloBagno(ctx, { artifact_id: dg.artifact_id, progetto_id: dp.progetto_id, modello,
    revisione_progetto: dp.project_revision, documento_verificato: true });
  if (!i.ok) return ferma("invio", i);
  return okResult({ progetto_bagno_id: dp.progetto_id, link: dp.link, modello, artifact_id: dg.artifact_id }, "");
}
