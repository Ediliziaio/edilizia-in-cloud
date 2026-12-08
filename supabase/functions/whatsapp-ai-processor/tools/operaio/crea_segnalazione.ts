// MP02 — Segnalazione problema cantiere con urgenza.
//
// 18/10/2026: la segnalazione diventa un TICKET, come quello aperto dall'app
// Campo (fonte «campo»), e l'ufficio riceve subito l'avviso: la campanella la
// scrive già il database alla nascita del ticket, qui parte anche la notifica
// sul telefono. Prima finiva in cantiere_segnalazioni e l'«alert al titolare»
// promesso non partiva.

import type { ToolCtx, ToolResult, ToolDef } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { sceltaCantiere } from "../shared/sceltaCantiere.ts";
import { requireSiteAccess } from "../shared/siteAccess.ts";
import { allegatoOperativo } from "../shared/allegatoOperativo.ts";
import { collegaMessaggioTicket, linkTicket, salvaMessaggioTicket } from "./segui_ticket.ts";

export const creaSegnalazioneDef: Omit<ToolDef, "handler"> = {
  name: "crea_segnalazione",
  description:
    "Apre un ticket in Assistenza per un problema, intervento o manutenzione in cantiere, oppure per materiale che manca o serve " +
    "in cantiere (manca_materiale=true, con cosa e quanto nella descrizione e serve_entro se c'è una data). Usa segnala_mezzo per i veicoli e le attrezzature.",
  parameters: {
    type: "object",
    properties: {
      descrizione: { type: "string" },
      urgenza: { type: "string", enum: ["alta", "media", "bassa"] },
      tipo_problema: { type: "string", description: "Categoria: assistenza, manutenzione, sicurezza, qualità, tempistica, materiali, altro" },
      order_id: { type: "string" },
      cantiere_hint: { type: "string" },
      photo_urls: { type: "array", items: { type: "string" } },
      manca_materiale: { type: "boolean", description: "Richiesta di materiale da ordinare o portare in cantiere" },
      serve_entro: { type: "string", description: "Data entro cui serve il materiale, YYYY-MM-DD" },
    },
    required: ["descrizione"],
    additionalProperties: false,
  },
  requires_grants: ["segnalazione.write"],
};

interface Args {
  descrizione: string;
  urgenza?: "alta" | "media" | "bassa";
  tipo_problema?: string;
  order_id?: string;
  cantiere_hint?: string;
  photo_urls?: string[];
  manca_materiale?: boolean;
  serve_entro?: string;
  /** Solo dal codice (guasto di un mezzo diventato ticket): id diverso da quello del messaggio. */
  id?: string;
}

const paroleChiave = (t: string) => new Set(t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  .split(/[^a-z0-9]+/).filter(w => w.length >= 4));

/** Stessa richiesta riscritta con altre parole: almeno 3/5 delle parole lunghe in comune. */
export function stessaRichiesta(a: string, b: string): boolean {
  const x = paroleChiave(a), y = paroleChiave(b);
  if (!x.size || !y.size) return false;
  let comuni = 0;
  for (const w of x) if (y.has(w)) comuni++;
  return comuni / Math.min(x.size, y.size) >= 0.6;
}

// Urgenza dell'operaio → priorità del ticket (stessi valori dell'app Campo).
const PRIORITA: Record<string, { priorita: string; priority: string }> = {
  alta: { priorita: "alta", priority: "alta" },
  media: { priorita: "media", priority: "normale" },
  bassa: { priorita: "bassa", priority: "bassa" },
};

export async function creaSegnalazione(
  ctx: ToolCtx,
  args: Args,
): Promise<ToolResult<{ id: string; urgenza: string }>> {
  const descrizione = (args.descrizione ?? "").trim().slice(0, 5000);
  if (descrizione.length < 3) {
    return errResult(
      "descrizione_troppo_breve",
      "Dimmi meglio cosa succede (3+ caratteri).",
    );
  }

  // Il cantiere: quello indicato, oppure il più probabile (dove è oggi). Non è
  // obbligatorio: un problema senza cantiere arriva lo stesso all'ufficio.
  let orderId = args.order_id ?? null;
  let motivo: string | null = null;
  if (!orderId) {
    const scelta = await sceltaCantiere(ctx, { hint: args.cantiere_hint ?? null }).catch((): null => null);
    // Il cantiere «più probabile» (dove è oggi) solo per chi sta in cantiere. Ufficio e titolare aprono
    // ticket di clienti: senza commessa indicata il ticket resta senza (07/12/2026: «aprilo senza
    // commessa» per Mario Bianchi finiva su ORD-2026-001 di Costruzioni Rossi).
    const automatico = ctx.kind === "operaio" && !args.cantiere_hint;
    if (scelta?.proposto && (automatico || scelta.proposto.motivo === "come mi hai scritto")) {
      orderId = scelta.proposto.id;
      motivo = scelta.proposto.motivo;
    }
  }
  if (orderId) await requireSiteAccess(ctx, orderId);

  const serveEntro = /^\d{4}-\d{2}-\d{2}$/.test(args.serve_entro ?? "") ? args.serve_entro! : null;
  const urgenza = args.urgenza ?? "media";
  const priorita = PRIORITA[urgenza] ?? PRIORITA.media;
  const [{ data: ordine }, { data: dip }] = await Promise.all([
    orderId
      ? ctx.supabase.from("orders").select("order_code, description, client_name").eq("company_id", ctx.company_id).eq("id", orderId).maybeSingle()
      : Promise.resolve({ data: null }),
    ctx.employee_id
      ? ctx.supabase.from("employees").select("first_name, last_name").eq("company_id", ctx.company_id).eq("id", ctx.employee_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const cantiere = [ordine?.client_name || ordine?.description, ordine?.order_code].filter(Boolean).join(" · ");
  const chi = [dip?.first_name, dip?.last_name].filter(Boolean).join(" ") || "un operaio";
  const breve = descrizione.length > 80 ? `${descrizione.slice(0, 79)}…` : descrizione;
  const titolo = `${cantiere ? `${ordine?.order_code ?? cantiere}: ` : ""}${breve}`.slice(0, 200);
  const origine = ctx.sourceMessageId ?? ctx.requestId;

  // La stessa richiesta ripetuta poco dopo (07/12/2026: il modello riapriva «20 sacchi di colla»
  // rispondendo al messaggio successivo) non apre un secondo ticket.
  if (ctx.user_id) {
    const recenti = await ctx.supabase.from("tickets").select("id, descrizione, order_id")
      .eq("company_id", ctx.company_id).eq("created_by", ctx.user_id).eq("fonte", "campo")
      .gte("created_at", new Date(Date.now() - 30 * 60_000).toISOString()).limit(10);
    const gia = ((recenti.data ?? []) as Array<{ id: string; descrizione: string | null; order_id: string | null }>)
      .find(t => t.id !== origine && t.order_id === orderId && stessaRichiesta(t.descrizione ?? "", descrizione));
    if (gia) {
      return okResult({ id: gia.id, urgenza: args.urgenza ?? "media" },
        `Questa richiesta l'hai già mandata poco fa: l'ufficio ce l'ha.\n${linkTicket(gia.id)}`);
    }
  }

  const idTicket = args.id ?? origine;
  const { data: ticket, error } = await ctx.supabase
    .from("tickets")
    .insert({
      ...(idTicket ? { id: idTicket } : {}),
      company_id: ctx.company_id,
      order_id: orderId,
      created_by: ctx.user_id,
      // I ticket dal campo non hanno un cliente (come quelli dell'app Campo).
      customer_id: null,
      subject: titolo,
      titolo,
      descrizione,
      priorita: priorita.priorita,
      priority: priorita.priority,
      status: "aperto",
      fonte: "campo",
      // Come «Manca materiale» dell'app operai (CampoTicketNuovo): merce da ordinare e data.
      ...(args.manca_materiale ? { category: "materiale_mancante", merce_stato: "da_ordinare" }
        : args.tipo_problema ? { category: args.tipo_problema.slice(0, 60) } : {}),
      ...(args.manca_materiale && serveEntro ? { serve_entro: serveEntro } : {}),
      internal_notes: `Arrivato su WhatsApp da ${chi} (${ctx.phone}).`,
    })
    .select("id")
    .single();

  let ticketId = ticket?.id;
  if (error?.code === "23505" && idTicket) {
    const precedente = await ctx.supabase.from("tickets").select("id, descrizione, order_id, created_by")
      .eq("company_id", ctx.company_id).eq("id", idTicket).eq("fonte", "campo").maybeSingle();
    if (!precedente.error && precedente.data?.descrizione === descrizione && precedente.data.order_id === orderId &&
      precedente.data.created_by === ctx.user_id) ticketId = precedente.data.id;
  }
  if (!ticketId) return errResult("ticket_non_creato", "Non sono riuscito ad aprire la segnalazione. Riprova, oppure chiama l'ufficio se è urgente.");
  let allegato = "";
  if (ctx.mediaCorrente) {
    try {
      if (!ctx.user_id) throw new Error("ticket_autore_non_disponibile");
      const file = await allegatoOperativo(ctx, "ticket", ticketId);
      if (file) {
        await salvaMessaggioTicket(ctx, ticketId, file.origine, `📎 ${file.nome}`, file.path);
        allegato = ` ${file.tipoMedia} allegato.`;
      }
    } catch { allegato = " Il file resta disponibile nella chat WhatsApp del gestionale."; }
  }
  let rispostaDiretta = " Rispondi qui per aggiungere dettagli o chiedere lo stato.";
  try { await collegaMessaggioTicket(ctx, origine, ticketId); }
  catch { rispostaDiretta = ""; }

  const avviso = ticket?.id ? avvisaUfficio(ctx, ticketId, `${urgenza === "alta" ? "Urgente: " : ""}${args.manca_materiale ? "materiale per il cantiere" : "problema dal cantiere"}`,
    `${chi}${cantiere ? ` su ${cantiere}` : ""}: ${breve}`).catch((): undefined => undefined) : Promise.resolve();
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime) runtime.waitUntil(avviso);
  else await avviso;

  const emoji = urgenza === "alta" ? "🔴" : urgenza === "media" ? "🟠" : "🟡";
  const dove = cantiere ? ` su ${cantiere}${motivo ? ` (${motivo})` : ""}` : " con cantiere da abbinare";
  return okResult({ id: ticketId, urgenza },
    `${emoji} ${args.manca_materiale ? "Richiesta di materiale inviata all'ufficio" : "Ticket aperto in Assistenza"}${dove}` +
    `${args.manca_materiale && serveEntro ? `, serve entro il ${serveEntro.split("-").reverse().join("/")}` : ""}.${allegato}${rispostaDiretta}\n${linkTicket(ticketId)}`);
}

/**
 * La notifica sul telefono a chi in ufficio ha l'app installata e non è in
 * silenzio, con le stesse regole delle notifiche dell'app (tg_notifica_push).
 */
async function avvisaUfficio(ctx: ToolCtx, ticketId: string, titolo: string, testo: string): Promise<void> {
  // Prima chi in piattaforma ha un ruolo d'ufficio (poche centinaia), poi chi di
  // loro è di questa azienda: user_roles non ha l'azienda, e un elenco di tutte
  // le persone dell'azienda renderebbe la lettura troppo lunga.
  const { data: ruoli } = await ctx.supabase.from("user_roles").select("user_id")
    .in("role", ["company_admin", "company_staff"]);
  const conRuolo = [...new Set(((ruoli ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))];
  if (conRuolo.length === 0) return;
  const { data: persone } = await ctx.supabase.from("profiles").select("id")
    .eq("company_id", ctx.company_id).in("id", conRuolo);
  const ufficio = ((persone ?? []) as Array<{ id: string }>).map((p) => p.id);
  for (const id of ufficio) {
    const [{ data: dispositivi }, { data: silenzio }] = await Promise.all([
      ctx.supabase.rpc("utente_ha_dispositivi", { p_user: id }),
      ctx.supabase.rpc("utente_in_silenzio", { p_user: id }),
    ]);
    if (dispositivi !== true || silenzio === true) continue;
    const { data: link } = await ctx.supabase.rpc("link_notifica_per_utente", { p_user: id, p_url: `/azienda/assistenza/${ticketId}` });
    await ctx.supabase.rpc("campo_push_invia", {
      p_user_ids: [id], p_title: titolo, p_body: testo,
      p_url: typeof link === "string" && link ? link : `/azienda/assistenza/${ticketId}`, p_tag: `campo_ticket:${ticketId}`,
    });
  }
}
