// P1-A del masterprompt MP-MCP — "Chat di assistenza".
//
// Due domini distinti, da non confondere:
//  - support_conversations/support_messages: la chat piattaforma↔azienda (un
//    titolare scrive a EiC, EiC risponde). Una sola conversazione per azienda
//    (company_id è UNIQUE). Ambito SOLO piattaforma: l'azienda ha già la sua
//    UI per questa chat (SupportChatSheet.tsx), non le serve un assistente AI
//    per parlare con se stessa.
//  - support_tickets: i ticket che un'azienda riceve dai SUOI clienti (aperti
//    oggi solo da assistenza-ai-processor via WhatsApp). Ambito SOLO azienda,
//    con can_view_tickets/can_edit_tickets (REGOLE_STRUMENTI) — stesso
//    permesso già usato da crea_reclamo per la stessa tabella.
//
// SLA: sla_response_due_at/sla_resolution_due_at/first_response_at si
// impostano ora nel trigger handle_support_message_conversation (migrazione
// di questa sessione). "Superato" si calcola QUI, al volo, non si legge la
// colonna sla_response_breached/sla_resolution_breached: quelle restano in
// tabella ma non sono più scritte da nessuno (un valore scritto una volta e
// mai aggiornato torna falso col passare del tempo — lo stesso guasto che
// l'assenza di calcolo produceva prima).
//
// "Rispondere" a un support_ticket (il cliente dell'azienda) resta FUORI
// ambito di proposito: la sezione 3 del masterprompt esclude WhatsApp e SMS,
// ed è quel canale che il cliente ha usato. chiudi_ticket_assistenza registra
// solo una nota interna di come è stato risolto, non manda nulla al cliente.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, PLATFORM_COMPANY_ID, resolveCompany, str, intLimit } from "./lib.ts";

const campoAzienda = { type: "string", description: 'Nome o UUID azienda, oppure "piattaforma" per il CRM del superadmin. Per le aziende disponibili consulta guida_piattaforma.' };

/** Marcatore nel campo notes di tasks che lega l'attività alla conversazione dell'azienda. */
function marcatoreConversazione(companyId: string): string {
  return `[conversazione:${companyId}]`;
}

async function conversazioneDellAzienda(admin: SupabaseClient, companyId: string) {
  const { data, error } = await admin.from("support_conversations")
    .select("status, priority, internal_notes, resolved_at, created_at, updated_at, sla_response_due_at, sla_resolution_due_at, first_response_at")
    .eq("company_id", companyId).maybeSingle();
  if (error) throw new ToolError(error.message);
  return data;
}

function calcolaSla(conv: { first_response_at: string | null; resolved_at: string | null; sla_response_due_at: string | null; sla_resolution_due_at: string | null } | null) {
  if (!conv) return { risposta_superata: false, risoluzione_superata: false };
  const ora = Date.now();
  return {
    risposta_superata: !conv.first_response_at && !!conv.sla_response_due_at && ora > Date.parse(conv.sla_response_due_at),
    risoluzione_superata: !conv.resolved_at && !!conv.sla_resolution_due_at && ora > Date.parse(conv.sla_resolution_due_at),
  };
}

/** Cambia stato/priorità della conversazione con lo stesso upsert della pagina admin
 *  (AdminSupportChatSheet.tsx): company_id è UNIQUE, quindi crea la riga se manca. */
async function aggiornaConversazione(
  admin: SupabaseClient, ctx: KeyCtx, companyId: string,
  updates: Record<string, unknown>, notaSistema?: string,
) {
  const { error } = await admin.from("support_conversations")
    .upsert({ company_id: companyId, ...updates }, { onConflict: "company_id" });
  if (error) throw new ToolError(error.message);
  if (notaSistema) {
    await admin.from("support_messages").insert({
      company_id: companyId, sender_id: ctx.created_by, sender_role: "super_admin",
      message: notaSistema,
    });
  }
}

export const ASSISTENZA_PIATTAFORMA_TOOLS: ToolDef[] = [
  {
    name: "assistenza_leggi",
    description: "Conversazione completa di assistenza di un'azienda: tutti i messaggi, priorità, stato, scadenze SLA e l'eventuale attività CRM collegata (assistenza_crea_task).",
    scope: "platform:read",
    inputSchema: { type: "object", properties: { company: campoAzienda }, required: ["company"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const conv = await conversazioneDellAzienda(admin, company.id);
      const { data: messaggi, error } = await admin.from("support_messages")
        .select("id, sender_role, message, created_at")
        .eq("company_id", company.id).order("created_at", { ascending: true }).limit(200);
      if (error) throw new ToolError(error.message);
      const { data: task } = await admin.from("tasks")
        .select("id, title, status, created_at")
        .eq("company_id", PLATFORM_COMPANY_ID).ilike("notes", `%${marcatoreConversazione(company.id)}%`)
        .order("created_at", { ascending: false }).limit(5);
      return {
        azienda: company.name,
        stato: conv?.status ?? "nessuna conversazione",
        priorita: conv?.priority ?? null,
        note_interne: conv?.internal_notes ?? null,
        sla: calcolaSla(conv),
        messaggi: (messaggi ?? []).map((m) => ({ da: m.sender_role, quando: m.created_at, testo: m.message })),
        attivita_crm_collegate: task ?? [],
      };
    },
  },
  {
    name: "assistenza_risposte_pronte",
    description: "Elenca le risposte pronte (support_canned_responses) per proporre una bozza prima di assistenza_rispondi.",
    scope: "platform:read",
    inputSchema: { type: "object", properties: { categoria: { type: "string" } }, additionalProperties: false },
    handler: async (admin, _ctx, args) => {
      let q = admin.from("support_canned_responses").select("id, title, content, category, shortcut").order("sort_order", { ascending: true, nullsFirst: false });
      const categoria = str(args.categoria);
      if (categoria) q = q.eq("category", categoria);
      const { data, error } = await q.limit(50);
      if (error) throw new ToolError(error.message);
      return { risposte: data ?? [] };
    },
  },
  {
    name: "assistenza_rispondi",
    description: "Scrive una risposta nella chat di assistenza di un'azienda, come super admin. Mostra prima il testo esatto e chiedi conferma.",
    scope: "platform:write",
    conferma: true,
    inputSchema: {
      type: "object",
      properties: { company: campoAzienda, messaggio: { type: "string", description: "Testo della risposta" } },
      required: ["company", "messaggio"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const messaggio = str(args.messaggio);
      if (!messaggio) throw new ToolError("messaggio obbligatorio");
      const { data, error } = await admin.from("support_messages").insert({
        company_id: company.id, sender_id: ctx.created_by, sender_role: "super_admin", message: messaggio,
      }).select("id, created_at").single();
      if (error) throw new ToolError(error.message);
      return { inviata: true, azienda: company.name, id: data.id, quando: data.created_at };
    },
  },
  {
    name: "assistenza_chiudi",
    description: "Segna la conversazione di assistenza di un'azienda come risolta.",
    scope: "platform:write",
    inputSchema: {
      type: "object",
      properties: { company: campoAzienda, nota: { type: "string", description: "Nota facoltativa, visibile in chat all'azienda" } },
      required: ["company"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const nota = str(args.nota);
      await aggiornaConversazione(admin, ctx, company.id,
        { status: "resolved", resolved_at: new Date().toISOString() },
        nota ? `[Sistema] Conversazione risolta — ${nota}` : "[Sistema] Conversazione contrassegnata come risolta");
      return { chiusa: true, azienda: company.name };
    },
  },
  {
    name: "assistenza_riapri",
    description: "Riapre una conversazione di assistenza già risolta.",
    scope: "platform:write",
    inputSchema: { type: "object", properties: { company: campoAzienda }, required: ["company"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      await aggiornaConversazione(admin, ctx, company.id, { status: "open", resolved_at: null }, "[Sistema] Conversazione riaperta");
      return { riaperta: true, azienda: company.name };
    },
  },
  {
    name: "assistenza_priorita",
    description: "Cambia la priorità della conversazione di assistenza di un'azienda.",
    scope: "platform:write",
    inputSchema: {
      type: "object",
      properties: { company: campoAzienda, priorita: { type: "string", enum: ["low", "normal", "high", "urgent"] } },
      required: ["company", "priorita"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const priorita = str(args.priorita);
      if (!priorita || !["low", "normal", "high", "urgent"].includes(priorita)) throw new ToolError("priorita deve essere low, normal, high o urgent");
      await aggiornaConversazione(admin, ctx, company.id, { priority: priorita });
      return { aggiornata: true, azienda: company.name, priorita };
    },
  },
  {
    name: "assistenza_crea_task",
    description: "Trasforma una chat di assistenza in un'attività del CRM della piattaforma, con il riferimento alla conversazione.",
    scope: "platform:write",
    inputSchema: {
      type: "object",
      properties: {
        company: campoAzienda,
        titolo: { type: "string" },
        nota: { type: "string" },
      },
      required: ["company", "titolo"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const titolo = str(args.titolo);
      if (!titolo) throw new ToolError("titolo obbligatorio");
      const nota = str(args.nota);
      const notes = `${nota ? nota + "\n\n" : ""}${marcatoreConversazione(company.id)} — azienda: ${company.name}`;
      const { data, error } = await admin.from("tasks").insert({
        company_id: PLATFORM_COMPANY_ID, title: titolo, notes, priority: "normale", created_by: ctx.created_by,
      }).select("id, title, status").single();
      if (error) throw new ToolError(error.message);
      return { creata: true, azienda: company.name, attivita: data };
    },
  },
];

// ── Ambito azienda: i ticket che l'azienda riceve dai SUOI clienti ─────────
const STATI_TICKET = ["aperto", "in_lavorazione", "risolto", "chiuso"] as const;

function righeTicket() {
  return "id, numero_progressivo, titolo, descrizione, urgenza, categoria, stato, source, assigned_to, note_risoluzione, created_at, updated_at, resolved_at";
}

export const ASSISTENZA_AZIENDA_TOOLS: ToolDef[] = [
  {
    name: "lista_ticket_assistenza",
    description: "Elenca i ticket di assistenza ricevuti dai clienti dell'azienda (aperti oggi solo via WhatsApp, mai gestiti finché non li leggi/chiudi qui).",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        stato: { type: "string", enum: STATI_TICKET },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      if (!ctx.company_id) throw new ToolError("Strumento disponibile solo per i collegamenti di un'azienda");
      let q = admin.from("support_tickets").select(righeTicket())
        .eq("company_id", ctx.company_id).order("created_at", { ascending: false }).limit(intLimit(args.limit, 20, 50));
      const stato = str(args.stato);
      if (stato) q = q.eq("stato", stato);
      const { data, error } = await q;
      if (error) throw new ToolError(error.message);
      return { ticket: data ?? [] };
    },
  },
  {
    name: "ticket_assistenza",
    description: "Dettaglio di un ticket di assistenza dell'azienda.",
    scope: "contacts:read",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      if (!ctx.company_id) throw new ToolError("Strumento disponibile solo per i collegamenti di un'azienda");
      const id = str(args.id);
      if (!id) throw new ToolError("id obbligatorio");
      const { data, error } = await admin.from("support_tickets").select(righeTicket())
        .eq("company_id", ctx.company_id).eq("id", id).maybeSingle();
      if (error) throw new ToolError(error.message);
      if (!data) throw new ToolError("Ticket non trovato per questa azienda");
      return data;
    },
  },
  {
    name: "chiudi_ticket_assistenza",
    description: "Segna un ticket di assistenza come risolto, con una nota interna su come è stato risolto. Non manda nulla al cliente: il canale (WhatsApp) resta fuori da questo strumento.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, nota_risoluzione: { type: "string" } },
      required: ["id"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      if (!ctx.company_id) throw new ToolError("Strumento disponibile solo per i collegamenti di un'azienda");
      const id = str(args.id);
      if (!id) throw new ToolError("id obbligatorio");
      const { data, error } = await admin.from("support_tickets")
        .update({ stato: "risolto", resolved_at: new Date().toISOString(), note_risoluzione: str(args.nota_risoluzione) })
        .eq("company_id", ctx.company_id).eq("id", id)
        .select("id, titolo, stato").maybeSingle();
      if (error) throw new ToolError(error.message);
      if (!data) throw new ToolError("Ticket non trovato per questa azienda");
      return { chiuso: true, ticket: data };
    },
  },
  {
    name: "riapri_ticket_assistenza",
    description: "Riapre un ticket di assistenza già risolto o chiuso.",
    scope: "contacts:write",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      if (!ctx.company_id) throw new ToolError("Strumento disponibile solo per i collegamenti di un'azienda");
      const id = str(args.id);
      if (!id) throw new ToolError("id obbligatorio");
      const { data, error } = await admin.from("support_tickets")
        .update({ stato: "aperto", resolved_at: null })
        .eq("company_id", ctx.company_id).eq("id", id)
        .select("id, titolo, stato").maybeSingle();
      if (error) throw new ToolError(error.message);
      if (!data) throw new ToolError("Ticket non trovato per questa azienda");
      return { riaperto: true, ticket: data };
    },
  },
];
