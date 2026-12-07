import { SILVIO_TOOLS, type ToolContext } from "../../../_shared/silvioTools.ts";
import { errResult, okResult, type ToolCtx, type ToolDef, type ToolResult } from "../shared/types.ts";
import { idAttivitaValido } from "../../../../../shared/aiAttivita.ts";
import { computoDaVoci } from "../../../../../shared/computo/computoDaVoci.ts";
import { creaComputo } from "./computo_whatsapp.ts";
import { preventivoBagnoAutomatico } from "./bagnoAutomatico.ts";
import { NOMI_MODELLO_BAGNO } from "../../sceltaDocumento.ts";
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
      documento: { type: "object", description: "Impostato dal gestionale: computo o modello del modulo scelto per il lavoro." },
    },
    additionalProperties: false,
  },
  requires_grants: ["preventivi.ai"], requires_confirmation: true,
};
export async function salvaPreventivoBozza(ctx: ToolCtx, args: Record<string, unknown>): Promise<ToolResult> {
  if (!ctx.user_id || !["ufficio", "admin"].includes(ctx.kind)) return errResult("no_user", "Questo salvataggio richiede un utente dell’ufficio autorizzato.");
  const { bozza_whatsapp_id: bozza, revisione_whatsapp: revisione, invia_pdf_qui: _inviaQui, come_computo: comeComputo, documento, ...anteprima } = args;
  const doc = documento && typeof documento === "object" ? documento as Record<string, unknown> : null;
  // Il preventivo da WhatsApp è il computo metrico dell'azienda (07/12/2026), salvo un modulo
  // dedicato richiesto per nome: quello parte dalla bozza classica (verifica_modello_preventivo).
  if (comeComputo === true) {
    if (bozza === undefined && revisione === undefined) return await salvaComeComputo(ctx, anteprima, ctx.sourceMessageId, doc);
    return await salvaBozzaRipresaComeComputo(ctx, anteprima, bozza, revisione);
  }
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
  // Modello Bagni scelto per il lavoro (07/12/2026): progetto col modello e PDF in chat dopo lo stesso «Sì».
  if (doc?.tipo === "bagni" && typeof doc.modello === "string" && idAttivitaValido(result.quote_id)) {
    const bagno = await preventivoBagnoAutomatico(ctx, result.quote_id, doc.modello);
    const nome = NOMI_MODELLO_BAGNO[doc.modello] ?? doc.modello;
    if (bagno.ok) {
      const d = bagno.data as Record<string, unknown>;
      return okResult({ ...d, quote_number: result.quote_number },
        `Preventivo salvato col modello Bagni · ${nome}: ${result.items_count} voci, totale ${eur(result.total_eur)}. Il PDF del modello te l’ho mandato qui.\n${String(d.link ?? "")}`);
    }
    console.warn(JSON.stringify({ fn: "salva_preventivo_bozza", bagno_non_riuscito: bagno.passo ?? "?" }));
    const computo = await salvaComeComputo(ctx, anteprima, ctx.sourceMessageId, null);
    return computo.ok
      ? okResult(computo.data, `Il modello Bagni · ${nome} non è riuscito (${bagno.user_message}). Ho preparato il computo metrico.\n${computo.user_message}`)
      : computo;
  }
  const etichetta = result.quote_number ? `Bozza ${result.quote_number} salvata` : "Bozza salvata";
  return okResult(result, `${etichetta}: ${result.items_count} voci. Imponibile ${eur(result.subtotal_eur)}, IVA ${eur(result.vat_eur)}, totale ${eur(result.total_eur)}.`);
}

const eur = (value: number) => value.toLocaleString("it-IT", { style: "currency", currency: "EUR" });

const stabile = (v: unknown): string => Array.isArray(v) ? `[${v.map(stabile).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stabile((v as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(v);

/**
 * Bozza dettata o letta da un PDF e ripresa più tardi («Riprendi preventivo»): gli stessi controlli di
 * whatsapp_salva_bozza_preventivo (revisione, dati identici, stato «pronta», niente da verificare), poi
 * il computo con l'id della bozza e la bozza segnata come salvata.
 */
async function salvaBozzaRipresaComeComputo(ctx: ToolCtx, anteprima: Record<string, unknown>, bozza: unknown, revisione: unknown): Promise<ToolResult> {
  const riprendi = () => errResult("bozza_da_riprendere", "Riprendi la bozza WhatsApp per vedere il riepilogo o il preventivo già salvato.");
  if (!idAttivitaValido(bozza) || !Number.isInteger(revisione) || bozza !== ctx.sourceMessageId) return riprendi();
  const { data: b, error } = await ctx.supabase.from("whatsapp_preventivi_bozze").select("revisione, stato, anteprima, da_verificare, ricevuta")
    .eq("id", bozza).eq("company_id", ctx.company_id).eq("created_by", ctx.user_id).maybeSingle();
  if (error || !b || b.revisione !== revisione || stabile(b.anteprima) !== stabile(anteprima)) return riprendi();
  if (b.stato !== "pronta" || b.da_verificare !== null) {
    if (b.stato === "salvata" && b.ricevuta?.computo_id === bozza) return await salvaComeComputo(ctx, anteprima, bozza);
    return riprendi();
  }
  const esito = await salvaComeComputo(ctx, anteprima, bozza);
  if (esito.ok) {
    await ctx.supabase.from("whatsapp_preventivi_bozze").update({ stato: "salvata", ricevuta: esito.data, updated_at: new Date().toISOString() })
      .eq("id", bozza).eq("company_id", ctx.company_id).eq("revisione", revisione);
  }
  return esito;
}

/** I campi che decide il bot: il resto (condizioni, sezioni, formato) lo mette il modello dell'azienda. */
const CAMPI_DEL_BOT = ["titolo", "committente", "oggetto", "indirizzo", "clienteEmail", "clienteTelefono", "ivaModalita", "ivaAliquota", "voci"];

/** Salva le voci approvate come computo metrico nativo, a nome di chi scrive (edge computo-whatsapp). */
export async function salvaComeComputo(ctx: ToolCtx, anteprima: Record<string, unknown>, id: unknown, doc: Record<string, unknown> | null = null): Promise<ToolResult> {
  if (!idAttivitaValido(id)) return errResult("computo_senza_richiesta", "Riparti dalla richiesta del preventivo: non trovo il messaggio da collegare.");
  let computo;
  try {
    computo = computoDaVoci(anteprima, null, () => crypto.randomUUID());
  } catch (e) {
    return errResult("computo_da_completare", e instanceof Error ? e.message : "Mancano dati per il computo.");
  }
  const parziale = Object.fromEntries(CAMPI_DEL_BOT.map((k) => [k, computo.payload[k]]).filter(([, v]) => v !== undefined && v !== ""));
  let creato;
  try {
    creato = await creaComputo(ctx, String(id), parziale);
  } catch {
    creato = null;
  }
  if (!creato?.ok) {
    return errResult("computo_non_salvato", creato?.esito?.error === "non_autorizzato"
      ? "Non hai il permesso di creare preventivi: chiedi all’amministratore."
      : "Il computo non è stato salvato. Riprova tra poco: nessun documento creato.");
  }
  const totale = typeof creato.esito?.totale === "number" ? creato.esito.totale : computo.totale;
  const base = (Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com").replace(/\/$/, "");
  const link = `${base}/azienda/marketing/preventivi/computo?bozza=${encodeURIComponent(String(id))}&esistente=1`;
  const gia = creato.esito?.gia_salvato === true;
  return okResult({ computo_id: id, titolo: computo.titolo, voci: computo.voci, imponibile_eur: computo.imponibile, iva_eur: computo.iva,
    totale_eur: totale, aliquota: computo.aliquota, gia_salvato: gia, link },
    `${gia ? "Computo già salvato" : "Computo salvato in Preventivi"}: «${computo.titolo}», ${computo.voci} voci. ` +
    `Imponibile ${eur(computo.imponibile)}, IVA ${computo.aliquota}% ${eur(computo.iva)}, totale ${eur(totale)}.\n${link}` +
    (typeof doc?.modulo_suggerito === "string" && typeof doc.link_modulo === "string"
      ? `\nPer questo lavoro hai anche il modulo ${doc.modulo_suggerito}: il suo preventivo dedicato lo prepari qui ${doc.link_modulo}` : ""));
}
