import { SILVIO_TOOLS, type ToolContext } from "../../../_shared/silvioTools.ts";
import { errResult, okResult, type ToolCtx, type ToolDef, type ToolResult } from "../shared/types.ts";
import { idAttivitaValido } from "../../../../../shared/aiAttivita.ts";
import { computoDaVoci } from "../../../../../shared/computo/computoDaVoci.ts";
export const salvaPreventivoBozzaDef: Omit<ToolDef, "handler"> = {
  name: "salva_preventivo_bozza",
  description: "Salva la bozza dopo la conferma di cliente, voci, quantità, unità, prezzi e IVA. Invia il PDF nella chat di chi l'ha chiesto se invia_pdf_qui è stato autorizzato. Usa i dati_da_confermare dell'anteprima.",
  parameters: {
    ...SILVIO_TOOLS.create_quote_draft.schema.function.parameters,
    properties: {
      ...SILVIO_TOOLS.create_quote_draft.schema.function.parameters.properties,
      invia_pdf_qui: { type: "boolean", description: "Attiva solo su richiesta esplicita di ricevere il PDF in questa chat." },
      bozza_whatsapp_id: { type: "string", description: "Identificativo della bozza ripresa, inserito dal gestionale." },
      revisione_whatsapp: { type: "integer", minimum: 1, description: "Revisione congelata nel riepilogo dal gestionale." },
      come_computo: { type: "boolean", description: "Impostato dal gestionale: salva come computo metrico dell'azienda." },
    },
    additionalProperties: false,
  },
  requires_grants: ["preventivi.ai"], requires_confirmation: true,
};
export async function salvaPreventivoBozza(ctx: ToolCtx, args: Record<string, unknown>): Promise<ToolResult> {
  if (!ctx.user_id || !["ufficio", "admin"].includes(ctx.kind)) return errResult("no_user", "Questo salvataggio richiede un utente dell’ufficio autorizzato.");
  const { bozza_whatsapp_id: bozza, revisione_whatsapp: revisione, invia_pdf_qui: _inviaQui, come_computo: comeComputo, ...anteprima } = args;
  // Il preventivo da WhatsApp è il computo metrico dell'azienda (07/12/2026), salvo un modulo
  // dedicato richiesto per nome: quello parte dalla bozza classica (verifica_modello_preventivo).
  if (comeComputo === true) return await salvaComeComputo(ctx, anteprima, idAttivitaValido(bozza) ? bozza : ctx.sourceMessageId);
  let result;
  if (bozza !== undefined || revisione !== undefined) {
    if (!idAttivitaValido(bozza) || !Number.isInteger(revisione) || bozza !== ctx.sourceMessageId) {
      return errResult("bozza_da_riprendere", "Riprendi la bozza WhatsApp e conferma il riepilogo aggiornato.");
    }
    const { data, error } = await ctx.supabase.rpc("whatsapp_salva_bozza_preventivo", { p_id: bozza, p_company: ctx.company_id,
      p_utente: ctx.user_id, p_revisione: revisione, p_anteprima: anteprima });
    if (error || data?.success !== true || !idAttivitaValido(data.quote_id)) {
      return errResult("bozza_da_riprendere", "Riprendi la bozza WhatsApp per vedere il riepilogo o il preventivo già salvato.");
    }
    result = data;
  } else result = await SILVIO_TOOLS.create_quote_draft.executor(anteprima, {
    supabase: ctx.supabase, companyId: ctx.company_id, userId: ctx.user_id,
    primaryRole: ctx.kind === "admin" ? "company_admin" : "company_staff", channel: "whatsapp",
  } as ToolContext);
  if (result?.error) return errResult("quote_save_unconfirmed", result.error);
  if (!bozza && idAttivitaValido(result.quote_id) && idAttivitaValido(ctx.sourceMessageId)) {
    try {
      const { error } = await ctx.supabase.from("quotes").update({ ai_richiesta_id: ctx.sourceMessageId })
        .eq("company_id", ctx.company_id).eq("id", result.quote_id).is("ai_richiesta_id", null);
      if (error) throw error;
    } catch {
      console.warn("[preventivi] Collegamento all’attività AI non disponibile");
    }
  }
  const etichetta = result.quote_number ? `Bozza ${result.quote_number} salvata` : "Bozza salvata";
  return okResult(result, `${etichetta}: ${result.items_count} voci. Imponibile ${eur(result.subtotal_eur)}, IVA ${eur(result.vat_eur)}, totale ${eur(result.total_eur)}.`);
}

const eur = (value: number) => value.toLocaleString("it-IT", { style: "currency", currency: "EUR" });

/** Salva le voci approvate come computo metrico nativo, a nome di chi scrive (whatsapp_salva_computo). */
export async function salvaComeComputo(ctx: ToolCtx, anteprima: Record<string, unknown>, id: unknown): Promise<ToolResult> {
  if (!idAttivitaValido(id)) return errResult("computo_senza_richiesta", "Riparti dalla richiesta del preventivo: non trovo il messaggio da collegare.");
  const { data: riga, error: erroreModello } = await ctx.supabase.from("computo_modelli").select("impostazioni")
    .eq("company_id", ctx.company_id).maybeSingle();
  if (erroreModello) return errResult("modello_computo_non_leggibile", "Non riesco a leggere il modello del computo dell’azienda. Riprova tra poco.");
  let computo;
  try {
    computo = computoDaVoci(anteprima, (riga?.impostazioni ?? null) as Record<string, unknown> | null, () => crypto.randomUUID());
  } catch (e) {
    return errResult("computo_da_completare", e instanceof Error ? e.message : "Mancano dati per il computo.");
  }
  const { data, error } = await ctx.supabase.rpc("whatsapp_salva_computo", {
    p_utente: ctx.user_id, p_azienda: ctx.company_id, p_id: id, p_payload: computo.payload, p_totale: computo.totale,
  });
  if (error || !data || data.id !== id) {
    return errResult("computo_non_salvato", error?.code === "42501"
      ? "Non hai il permesso di creare preventivi: chiedi all’amministratore."
      : "Il computo non è stato salvato. Riprova tra poco: nessun documento creato.");
  }
  const base = (Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com").replace(/\/$/, "");
  const link = `${base}/azienda/marketing/preventivi/computo?bozza=${encodeURIComponent(String(id))}&esistente=1`;
  const gia = data.gia_salvato === true;
  return okResult({ computo_id: id, titolo: computo.titolo, voci: computo.voci, imponibile_eur: computo.imponibile, iva_eur: computo.iva,
    totale_eur: computo.totale, aliquota: computo.aliquota, gia_salvato: gia, link },
    `${gia ? "Computo già salvato" : "Computo salvato in Preventivi"}: «${computo.titolo}», ${computo.voci} voci. ` +
    `Imponibile ${eur(computo.imponibile)}, IVA ${computo.aliquota}% ${eur(computo.iva)}, totale ${eur(computo.totale)}.\n${link}`);
}
