/**
 * Il computo metrico dal bot WhatsApp (07/12/2026): salvataggio e PDF passano dall'edge
 * computo-whatsapp, che usa il codice dell'app (modello dell'azienda, stampa identica a
 * «Scarica PDF»). Il PDF va solo a chi scrive, come invia_pdf_preventivo.
 */
import { errResult, okResult, type ToolCtx, type ToolResult } from "../shared/types.ts";
import { isWhatsAppReceipt } from "../../../_shared/whatsappReceipt.ts";
import { requireDocumentConversation, verifiedDocumentUrl } from "../shared/documentDestination.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ambiente() {
  const base = Deno.env.get("SUPABASE_URL"), chiave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !chiave) return null;
  return { base, intestazioni: { "Content-Type": "application/json", Authorization: `Bearer ${chiave}` } };
}

/** Crea il computo col modello dell'azienda; `parziale` = campi del bot (cliente, oggetto, IVA, voci). */
export async function creaComputo(ctx: ToolCtx, id: string, parziale: Record<string, unknown>) {
  const env = ambiente();
  if (!env || !ctx.user_id || !UUID.test(id)) return null;
  const r = await fetch(`${env.base}/functions/v1/computo-whatsapp`, { method: "POST", headers: env.intestazioni,
    body: JSON.stringify({ azione: "crea", company_id: ctx.company_id, per_utente: ctx.user_id, id, parziale }), signal: AbortSignal.timeout(30_000) });
  const esito = await r.json().catch((): null => null) as { success?: boolean; error?: string; titolo?: string; voci?: number; totale?: number | null; gia_salvato?: boolean } | null;
  return { ok: r.ok && esito?.success === true, esito };
}

const nomeFile = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\w.-]+/g, "_").slice(0, 80) || "Computo";

/** Stampa il computo e lo manda nella chat di chi l'ha chiesto. */
export async function inviaPdfComputo(ctx: ToolCtx, id: string, titolo: string): Promise<ToolResult> {
  const env = ambiente();
  if (!env || !ctx.user_id || !UUID.test(id)) return errResult("pdf_computo_non_disponibile", "Il PDF del computo non è disponibile adesso: aprilo dall’app.");
  try {
  const r = await fetch(`${env.base}/functions/v1/computo-whatsapp`, { method: "POST", headers: env.intestazioni,
    body: JSON.stringify({ azione: "pdf", company_id: ctx.company_id, per_utente: ctx.user_id, id }), signal: AbortSignal.timeout(60_000) });
  const pdf = await r.json().catch((): null => null) as { success?: boolean; pdf_path?: string; signed_url?: string } | null;
  if (!r.ok || pdf?.success !== true || typeof pdf.signed_url !== "string" || typeof pdf.pdf_path !== "string" ||
      !pdf.pdf_path.startsWith(`${ctx.company_id}/computi/${id}/`)) {
    return errResult("pdf_computo_non_generato", "Non sono riuscito a preparare il PDF del computo. Aprilo dall’app, in Preventivi.");
  }
  const link = verifiedDocumentUrl(pdf.signed_url, env.base, pdf.pdf_path);
  await requireDocumentConversation(ctx);
  const inv = await fetch(`${env.base}/functions/v1/whatsapp-send`, { method: "POST", headers: env.intestazioni,
    body: JSON.stringify({
      company_id: ctx.company_id, ...(ctx.requestId ? { idempotency_key: `computo-pdf:${ctx.requestId}:${id}` } : {}),
      wa_number_id: ctx.waNumberId || null, to: ctx.phone, type: "document",
      document: { link, filename: `${nomeFile(titolo)}.pdf`, caption: titolo },
    }), signal: AbortSignal.timeout(30_000) });
  const ricevuta = await inv.json().catch((): null => null);
  if (!inv.ok || !isWhatsAppReceipt(ricevuta)) return errResult("invio_non_confermato", "Il PDF del computo è pronto ma l’invio non è confermato: aprilo dall’app.");
  return okResult({ inviato: true, computo_id: id }, "");
  } catch {
    return errResult("pdf_computo_non_verificabile", "Il PDF del computo non è verificabile adesso: aprilo dall’app, in Preventivi.");
  }
}
