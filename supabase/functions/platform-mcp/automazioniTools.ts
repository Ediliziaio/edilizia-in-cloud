// P1-B del masterprompt MP-MCP — "Automazioni" (automation_flows e tabelle
// collegate: automation_nodes, automation_connections, automation_enrollments,
// automation_execution_log, automation_dead_letter — tutte già esistenti,
// nessuna tabella nuova).
//
// "Stessa strada della pagina", non una copia della logica:
// - crea_automazione (da descrizione) chiama ai-genera-automazione (la stessa
//   edge function di CreaAutomazioneAIDialog.tsx) e replica i suoi stessi
//   INSERT su automation_flows/nodes/connections, sempre in bozza;
// - iscrivi_contatto/rimuovi_contatto passano dal token dell'utente collegato
//   (OAuth, non chiave API): enroll_entities_in_flow e l'UPDATE su
//   automation_enrollments li chiama già così AdminSupportChatSheet-style la
//   pagina (BulkEnrollAutomationDropdown.tsx, WorkflowCronologia.tsx), e la
//   RPC stessa rifiuta esplicitamente il service role ("Authenticated
//   resource-aware reader required") — qui non è un limite nostro, è la
//   stessa barriera che la pagina già rispetta;
// - duplica_automazione replica l'INSERT di AutomationFlowsList.tsx
//   (flow+nodi+collegamenti), sempre in bozza.
//
// Scarto consapevole: crea_automazione "da modello" non è costruito. I
// modelli (AutomazioniTemplateGallery.tsx) sono un catalogo statico
// TypeScript lato frontend (src/lib/flow-templates), non una tabella: usarli
// da qui vorrebbe dire duplicare il catalogo o importare codice pensato per
// il browser dentro una edge function. Solo "da descrizione" (AI) in questo
// giro — il masterprompt lo offre come alternativa, non come requisito di
// entrambe le strade.
//
// modifica_automazione tocca solo i campi di testata (nome, descrizione,
// stop_on_reply, allow_reentry, finestra oraria) e SOLO su una bozza — una
// automazione pubblicata si edita nel builder (nuova versione), come dice il
// masterprompt stesso ("Solo bozze"): non si costruisce qui un editor di nodi.
//
// attiva_automazione controlla solo le regole strutturali più gravi (flusso
// vuoto, azione senza tipo, connessioni circolari) — non l'intera
// validateForPublish del builder (oggetto/corpo email, testo SMS, filtri
// trigger, probe delle funzionalità custom field): quei controlli più fini
// restano nel builder, dove il flusso va comunque rifinito prima di contare
// su un'attivazione da assistente per casi delicati.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, resolveCompany, UUID_RE, str, bool, intLimit } from "./lib.ts";

const URL_BASE_AUTOMAZIONI = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");

/** Chiamata a un'altra nostra funzione come servizio (stesso schema di aziendaTools.ts). */
async function funzioneInternaAutomazioni(nome: string, corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const risposta = await fetch(`${URL_BASE_AUTOMAZIONI}/functions/v1/${nome}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
    body: JSON.stringify(corpo),
  });
  const dati = await risposta.json().catch(() => ({})) as Record<string, unknown>;
  if (!risposta.ok) throw new ToolError(String(dati.error ?? dati.message ?? `Errore ${risposta.status} da ${nome}`));
  return dati;
}

/** Il database visto dall'utente collegato (OAuth): serve per enroll_entities_in_flow,
 *  che rifiuta esplicitamente il service role. */
function clienteUtenteAutomazioni(ctx: KeyCtx): SupabaseClient {
  if (!ctx.tokenUtente) {
    throw new ToolError('Disponibile solo collegando l\'assistente con l\'accesso (Claude.ai o ChatGPT): questa azione passa dal permesso dell\'utente, non da una chiave API.');
  }
  return createClient(URL_BASE_AUTOMAZIONI, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: `Bearer ${ctx.tokenUtente}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const campoAziendaAutomazioni = { type: "string", description: 'Nome o UUID azienda, oppure "piattaforma". Per le aziende disponibili consulta guida_piattaforma.' };
const campoFlusso = { type: "string", description: "Nome o UUID dell'automazione." };

async function risolviFlusso(admin: SupabaseClient, companyId: string, raw: unknown) {
  const testo = str(raw);
  if (!testo) throw new ToolError('Parametro "flusso" obbligatorio (nome o UUID)');
  const q = admin.from("automation_flows").select("*").eq("company_id", companyId).is("deleted_at", null);
  const { data } = UUID_RE.test(testo) ? await q.eq("id", testo).limit(1) : await q.ilike("name", `%${testo}%`).limit(5);
  if (!data || data.length === 0) throw new ToolError(`Nessuna automazione «${testo}» trovata in questa azienda`);
  if (data.length > 1) throw new ToolError(`Più automazioni corrispondono a «${testo}»: ${data.map((f) => f.name).join(", ")}. Specifica meglio o usa l'UUID.`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return data[0] as any;
}

/** Trova un ciclo nel grafo nodo→nodo (DFS, colore bianco/grigio/nero).
 *  Esportata solo per il test di unità (nessun import dal resto del server). */
export function haCicli(nodeIds: string[], archi: { from: string; to: string }[]): boolean {
  const adiacenza = new Map<string, string[]>();
  for (const id of nodeIds) adiacenza.set(id, []);
  for (const a of archi) adiacenza.get(a.from)?.push(a.to);
  const stato = new Map<string, 0 | 1 | 2>(); // 0=bianco 1=grigio 2=nero
  const visita = (id: string): boolean => {
    stato.set(id, 1);
    for (const vicino of adiacenza.get(id) ?? []) {
      const s = stato.get(vicino) ?? 0;
      if (s === 1) return true;
      if (s === 0 && visita(vicino)) return true;
    }
    stato.set(id, 2);
    return false;
  };
  for (const id of nodeIds) {
    if ((stato.get(id) ?? 0) === 0 && visita(id)) return true;
  }
  return false;
}

async function risolviContatti(admin: SupabaseClient, companyId: string, voci: string[]) {
  const trovati: { id: string; nome: string }[] = [];
  const nonTrovati: string[] = [];
  for (const voce of voci) {
    const q = admin.from("marketing_contacts").select("id, first_name, last_name, email").eq("company_id", companyId);
    const { data } = UUID_RE.test(voce) ? await q.eq("id", voce).limit(1)
      : voce.includes("@") ? await q.eq("email", voce).limit(1)
      : await q.or(`first_name.ilike.%${voce}%,last_name.ilike.%${voce}%`).limit(2);
    if (!data || data.length === 0) { nonTrovati.push(voce); continue; }
    if (data.length > 1) { nonTrovati.push(`${voce} (ambiguo)`); continue; }
    const c = data[0];
    trovati.push({ id: c.id, nome: [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || c.id });
  }
  return { trovati, nonTrovati };
}

export const AUTOMAZIONI_TOOLS: ToolDef[] = [
  {
    name: "lista_automazioni",
    description: "Elenca le automazioni (flussi) di un'azienda: stato, cartella, iscritti attivi, errori recenti non risolti.",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        company: campoAziendaAutomazioni,
        stato: { type: "string", enum: ["draft", "published", "archived"] },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      let q = admin.from("automation_flows").select("id, name, status, category, folder_id, version, updated_at")
        .eq("company_id", company.id).is("deleted_at", null).order("updated_at", { ascending: false }).limit(intLimit(args.limit, 20, 50));
      const stato = str(args.stato);
      if (stato) q = q.eq("status", stato);
      const { data: flussi, error } = await q;
      if (error) throw new ToolError(error.message);
      const ids = (flussi ?? []).map((f) => f.id);
      const conteggi: Record<string, { iscritti_attivi: number; errori: number }> = {};
      if (ids.length > 0) {
        const { data: iscrizioni } = await admin.from("automation_enrollments").select("flow_id, status").in("flow_id", ids).eq("company_id", company.id);
        for (const r of iscrizioni ?? []) {
          conteggi[r.flow_id] ??= { iscritti_attivi: 0, errori: 0 };
          if (["active", "waiting", "paused"].includes(r.status)) conteggi[r.flow_id].iscritti_attivi++;
        }
        const { data: errori } = await admin.from("automation_dead_letter").select("flow_id").in("flow_id", ids).eq("company_id", company.id).is("resolved_at", null);
        for (const r of errori ?? []) { conteggi[r.flow_id] ??= { iscritti_attivi: 0, errori: 0 }; conteggi[r.flow_id].errori++; }
      }
      return {
        azienda: company.name,
        automazioni: (flussi ?? []).map((f) => ({ ...f, ...(conteggi[f.id] ?? { iscritti_attivi: 0, errori: 0 }) })),
      };
    },
  },
  {
    name: "dettaglio_automazione",
    description: "Dettaglio di un'automazione: nodi, collegamenti, versione, ultime esecuzioni ed errori non risolti.",
    scope: "contacts:read",
    inputSchema: { type: "object", properties: { company: campoAziendaAutomazioni, flusso: campoFlusso }, required: ["flusso"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      const { data: nodi } = await admin.from("automation_nodes").select("id, node_type, label, config_json").eq("flow_id", flow.id).eq("company_id", company.id);
      const { data: archi } = await admin.from("automation_connections").select("from_node_id, to_node_id, label").eq("flow_id", flow.id).eq("company_id", company.id);
      const { data: ultimeEsecuzioni } = await admin.from("automation_execution_log")
        .select("node_type, status, error_message, created_at").eq("flow_id", flow.id).eq("company_id", company.id)
        .order("created_at", { ascending: false }).limit(20);
      const { count: erroriNonRisolti } = await admin.from("automation_dead_letter")
        .select("id", { count: "exact", head: true }).eq("flow_id", flow.id).eq("company_id", company.id).is("resolved_at", null);
      return {
        azienda: company.name,
        automazione: { id: flow.id, nome: flow.name, stato: flow.status, versione: flow.version, categoria: flow.category,
          descrizione: flow.description, stop_on_reply: flow.stop_on_reply, allow_reentry: flow.allow_reentry,
          finestra_oraria: flow.time_window_active ? { da: flow.time_window_from, a: flow.time_window_to } : null },
        nodi: nodi ?? [], collegamenti: archi ?? [],
        ultime_esecuzioni: ultimeEsecuzioni ?? [], errori_non_risolti: erroriNonRisolti ?? 0,
      };
    },
  },
  {
    name: "esecuzioni_automazione",
    description: "Iscrizioni e log di esecuzione di un'automazione, con filtri per contatto, stato e periodo.",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        company: campoAziendaAutomazioni, flusso: campoFlusso,
        contatto: { type: "string", description: "Email, nome o UUID del contatto" },
        stato: { type: "string", enum: ["active", "paused", "completed", "canceled", "waiting", "removed", "failed"] },
        dal: { type: "string", description: "YYYY-MM-DD" }, al: { type: "string", description: "YYYY-MM-DD" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
      },
      required: ["flusso"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      let q = admin.from("automation_enrollments").select("id, entity_id, entity_type, status, created_at, updated_at")
        .eq("flow_id", flow.id).eq("company_id", company.id).order("created_at", { ascending: false }).limit(intLimit(args.limit, 20, 50));
      const stato = str(args.stato);
      if (stato) q = q.eq("status", stato);
      const dal = str(args.dal); if (dal) q = q.gte("created_at", dal);
      const al = str(args.al); if (al) q = q.lt("created_at", al);
      const contattoVoce = str(args.contatto);
      if (contattoVoce) {
        const { trovati } = await risolviContatti(admin, company.id, [contattoVoce]);
        if (trovati.length === 0) throw new ToolError(`Contatto «${contattoVoce}» non trovato in questa azienda`);
        q = q.eq("entity_id", trovati[0].id);
      }
      const { data: iscrizioni, error } = await q;
      if (error) throw new ToolError(error.message);
      const { data: log } = await admin.from("automation_execution_log")
        .select("node_type, status, error_message, created_at").eq("flow_id", flow.id).eq("company_id", company.id)
        .order("created_at", { ascending: false }).limit(intLimit(args.limit, 20, 50));
      return { azienda: company.name, automazione: flow.name, iscrizioni: iscrizioni ?? [], esecuzioni: log ?? [] };
    },
  },
  {
    name: "crea_automazione",
    description: "Genera una bozza di automazione da una descrizione, con l'AI (stesso motore della pagina). Nasce sempre in bozza, mai attiva.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: { company: campoAziendaAutomazioni, descrizione: { type: "string", description: "Cosa deve fare l'automazione, in linguaggio naturale" } },
      required: ["descrizione"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const descrizione = str(args.descrizione);
      if (!descrizione) throw new ToolError("descrizione obbligatoria");
      const risultato = await funzioneInternaAutomazioni("ai-genera-automazione", { company_id: company.id, descrizione }) as {
        success?: boolean; name?: string; error?: string;
        nodes?: { id: string; nodeType: string; posX: number; posY: number; configJson: Record<string, unknown>; label: string }[];
        connections?: { fromId: string; toId: string }[];
      };
      if (!risultato?.success || !risultato.nodes?.length) throw new ToolError(risultato?.error || "Generazione non riuscita");
      const { data: flow, error: flowErr } = await admin.from("automation_flows").insert({
        name: risultato.name || "Automazione AI", company_id: company.id, status: "draft",
        description: descrizione.slice(0, 280), created_by: ctx.created_by,
        category: "generale", config_json: { generated_by: "ai", prompt: descrizione.slice(0, 500) },
      }).select("id, name").single();
      if (flowErr || !flow) throw new ToolError(flowErr?.message ?? "Impossibile creare il flusso");
      const idMap: Record<string, string> = {};
      const nodeInserts = risultato.nodes.map((n) => {
        const nuovoId = crypto.randomUUID();
        idMap[n.id] = nuovoId;
        return { id: nuovoId, flow_id: flow.id, company_id: company.id, node_type: n.nodeType, position_x: n.posX, position_y: n.posY, config_json: n.configJson, label: n.label };
      });
      const { error: nodesErr } = await admin.from("automation_nodes").insert(nodeInserts);
      if (nodesErr) throw new ToolError(nodesErr.message);
      if (risultato.connections?.length) {
        const connInserts = risultato.connections
          .map((c) => ({ id: crypto.randomUUID(), flow_id: flow.id, company_id: company.id, from_node_id: idMap[c.fromId], to_node_id: idMap[c.toId] }))
          .filter((c) => c.from_node_id && c.to_node_id);
        if (connInserts.length) {
          const { error: connErr } = await admin.from("automation_connections").insert(connInserts);
          if (connErr) throw new ToolError(connErr.message);
        }
      }
      return { creata: true, azienda: company.name, automazione: { id: flow.id, nome: flow.name, stato: "draft", nodi: nodeInserts.length } };
    },
  },
  {
    name: "modifica_automazione",
    description: "Modifica i campi di testata di una bozza (nome, descrizione, stop_on_reply, allow_reentry, finestra oraria). Solo bozze: un'automazione pubblicata si modifica nel builder, con una nuova versione.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: {
        company: campoAziendaAutomazioni, flusso: campoFlusso,
        nome: { type: "string" }, descrizione: { type: "string" },
        stop_on_reply: { type: "boolean" }, allow_reentry: { type: "boolean" },
        finestra_oraria_da: { type: "string", description: "HH:MM" }, finestra_oraria_a: { type: "string", description: "HH:MM" },
      },
      required: ["flusso"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      if (flow.status !== "draft") throw new ToolError(`L'automazione «${flow.name}» è ${flow.status === "published" ? "pubblicata" : "archiviata"}: le bozze si modificano qui, una pubblicata si modifica nel builder (nuova versione).`);
      const aggiornamenti: Record<string, unknown> = {};
      const nome = str(args.nome); if (nome) aggiornamenti.name = nome;
      const descrizione = str(args.descrizione); if (descrizione !== null) aggiornamenti.description = descrizione;
      const stopOnReply = bool(args.stop_on_reply); if (stopOnReply !== null) aggiornamenti.stop_on_reply = stopOnReply;
      const allowReentry = bool(args.allow_reentry); if (allowReentry !== null) aggiornamenti.allow_reentry = allowReentry;
      const da = str(args.finestra_oraria_da); const a = str(args.finestra_oraria_a);
      if (da || a) { aggiornamenti.time_window_active = true; if (da) aggiornamenti.time_window_from = da; if (a) aggiornamenti.time_window_to = a; }
      if (Object.keys(aggiornamenti).length === 0) throw new ToolError("Nessun campo da modificare");
      const { error } = await admin.from("automation_flows").update(aggiornamenti).eq("id", flow.id).eq("company_id", company.id);
      if (error) throw new ToolError(error.message);
      return { modificata: true, azienda: company.name, automazione: flow.name };
    },
  },
  {
    name: "attiva_automazione",
    description: "Pubblica una bozza di automazione, dopo aver controllato che il flusso non sia vuoto, senza azioni incomplete o cicli.",
    scope: "actions:sensitive",
    conferma: true,
    inputSchema: { type: "object", properties: { company: campoAziendaAutomazioni, flusso: campoFlusso }, required: ["flusso"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      if (flow.status === "published") return { attivata: true, azienda: company.name, automazione: flow.name, nota: "era già pubblicata" };
      const { data: nodi, error: nodiErr } = await admin.from("automation_nodes").select("id, node_type, config_json").eq("flow_id", flow.id).eq("company_id", company.id);
      if (nodiErr) throw new ToolError(nodiErr.message);
      const { data: archi } = await admin.from("automation_connections").select("from_node_id, to_node_id").eq("flow_id", flow.id).eq("company_id", company.id);
      const problemi: string[] = [];
      const haTrigger = (nodi ?? []).some((n) => n.node_type === "trigger");
      const haPasso = (nodi ?? []).some((n) => n.node_type !== "trigger");
      if (!haTrigger && !haPasso) problemi.push("Il flusso è vuoto: aggiungi un trigger o almeno un'azione.");
      if (haTrigger && !haPasso) problemi.push("Aggiungi almeno un'azione dopo il trigger.");
      const azioneIncompleta = (nodi ?? []).find((n) => {
        if (n.node_type !== "action") return false;
        const cfg = (n.config_json ?? {}) as Record<string, unknown>;
        return !cfg.action_type && !cfg.item_id && !cfg.itemId;
      });
      if (azioneIncompleta) problemi.push("Completa tutte le azioni (ognuna deve avere un tipo) prima di pubblicare.");
      if (haCicli((nodi ?? []).map((n) => n.id), (archi ?? []).map((a) => ({ from: a.from_node_id, to: a.to_node_id })))) {
        problemi.push("Il flusso contiene connessioni circolari.");
      }
      if (problemi.length > 0) throw new ToolError(`Impossibile pubblicare «${flow.name}»: ${problemi.join(" ")} Rifinisci nel builder prima di riprovare.`);
      const { error } = await admin.from("automation_flows").update({ status: "published", version: flow.version + 1 }).eq("id", flow.id).eq("company_id", company.id);
      if (error) throw new ToolError(error.message);
      return { attivata: true, azienda: company.name, automazione: flow.name };
    },
  },
  {
    name: "metti_in_pausa",
    description: "Rimette in bozza un'automazione pubblicata: nessuna nuova iscrizione, le iscrizioni già attive restano come sono.",
    scope: "contacts:write",
    conferma: true,
    inputSchema: { type: "object", properties: { company: campoAziendaAutomazioni, flusso: campoFlusso }, required: ["flusso"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      if (flow.status !== "published") return { in_pausa: true, azienda: company.name, automazione: flow.name, nota: "non era pubblicata" };
      const { error } = await admin.from("automation_flows").update({ status: "draft" }).eq("id", flow.id).eq("company_id", company.id);
      if (error) throw new ToolError(error.message);
      return { in_pausa: true, azienda: company.name, automazione: flow.name };
    },
  },
  {
    name: "iscrivi_contatto",
    description: "Iscrive uno o più contatti a un'automazione pubblicata. Oltre 5 contatti richiede prima dry_run=true per vedere chi verrebbe iscritto.",
    scope: "actions:sensitive",
    inputSchema: {
      type: "object",
      properties: {
        company: campoAziendaAutomazioni, flusso: campoFlusso,
        contatti: { type: "array", items: { type: "string" }, description: "Email, nome o UUID di ciascun contatto" },
        dry_run: { type: "boolean", description: "Obbligatorio (true) se contatti è più di 5: non iscrive, mostra solo chi verrebbe iscritto" },
      },
      required: ["flusso", "contatti"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      const voci = Array.isArray(args.contatti) ? args.contatti.map((v) => str(v)).filter((v): v is string => !!v) : [];
      if (voci.length === 0) throw new ToolError("contatti obbligatorio (almeno uno)");
      const dryRun = bool(args.dry_run) ?? false;
      if (voci.length > 5 && !dryRun) throw new ToolError(`${voci.length} contatti: con più di 5 serve prima dry_run=true per vedere chi verrebbe iscritto.`);
      const { trovati, nonTrovati } = await risolviContatti(admin, company.id, voci);
      if (dryRun) return { dry_run: true, azienda: company.name, automazione: flow.name, iscriverebbe: trovati, non_trovati: nonTrovati };
      if (flow.status !== "published") throw new ToolError(`«${flow.name}» non è pubblicata: attivala prima di iscrivere contatti.`);
      if (trovati.length === 0) throw new ToolError("Nessun contatto trovato tra quelli indicati");
      const utente = clienteUtenteAutomazioni(ctx);
      const { data, error } = await utente.rpc("enroll_entities_in_flow", { p_flow_id: flow.id, p_entity_ids: trovati.map((t) => t.id), p_entity_type: "contact" });
      if (error) throw new ToolError(error.message);
      const esito = (data ?? {}) as { enrolled?: number; skipped?: number };
      return { azienda: company.name, automazione: flow.name, iscritti: esito.enrolled ?? 0, saltati: esito.skipped ?? 0, non_trovati: nonTrovati };
    },
  },
  {
    name: "rimuovi_contatto",
    description: "Rimuove l'iscrizione di un contatto da un'automazione (lo tira fuori dal flusso).",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: { company: campoAziendaAutomazioni, flusso: campoFlusso, contatto: { type: "string", description: "Email, nome o UUID del contatto" } },
      required: ["flusso", "contatto"], additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      const contattoVoce = str(args.contatto);
      if (!contattoVoce) throw new ToolError("contatto obbligatorio");
      const { trovati } = await risolviContatti(admin, company.id, [contattoVoce]);
      if (trovati.length === 0) throw new ToolError(`Contatto «${contattoVoce}» non trovato in questa azienda`);
      const utente = clienteUtenteAutomazioni(ctx);
      const { data, error } = await utente.from("automation_enrollments")
        .update({ status: "removed" }).eq("flow_id", flow.id).eq("company_id", company.id).eq("entity_id", trovati[0].id)
        .in("status", ["active", "waiting", "paused"]).select("id");
      if (error) throw new ToolError(error.message);
      if (!data || data.length === 0) throw new ToolError(`${trovati[0].nome} non ha un'iscrizione attiva in «${flow.name}»`);
      return { rimosso: true, azienda: company.name, automazione: flow.name, contatto: trovati[0].nome };
    },
  },
  {
    name: "duplica_automazione",
    description: "Duplica un'automazione (nodi e collegamenti compresi) in una nuova bozza.",
    scope: "contacts:write",
    inputSchema: { type: "object", properties: { company: campoAziendaAutomazioni, flusso: campoFlusso, nome: { type: "string" } }, required: ["flusso"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const flow = await risolviFlusso(admin, company.id, args.flusso);
      const nome = str(args.nome) ?? `${flow.name} (copia)`;
      const { data: nuovo, error: flowErr } = await admin.from("automation_flows").insert({
        company_id: company.id, name: nome, description: flow.description, status: "draft",
        created_by: ctx.created_by, folder_id: flow.folder_id, category: flow.category,
        config_json: flow.config_json ?? null, bulk_trigger_config: flow.bulk_trigger_config ?? null,
      }).select("id, name").single();
      if (flowErr || !nuovo) throw new ToolError(flowErr?.message ?? "Impossibile duplicare");
      const { data: nodi } = await admin.from("automation_nodes").select("*").eq("flow_id", flow.id).eq("company_id", company.id);
      if (nodi && nodi.length > 0) {
        const idMap: Record<string, string> = {};
        const nuoviNodi = nodi.map((n) => { const id = crypto.randomUUID(); idMap[n.id] = id; return { id, flow_id: nuovo.id, company_id: company.id, node_type: n.node_type, position_x: n.position_x, position_y: n.position_y, config_json: n.config_json, label: n.label }; });
        const { error: nodesErr } = await admin.from("automation_nodes").insert(nuoviNodi);
        if (nodesErr) throw new ToolError(nodesErr.message);
        const { data: archi } = await admin.from("automation_connections").select("*").eq("flow_id", flow.id).eq("company_id", company.id);
        if (archi && archi.length > 0) {
          const nuoviArchi = archi.map((a) => ({ flow_id: nuovo.id, company_id: company.id, from_node_id: idMap[a.from_node_id], to_node_id: idMap[a.to_node_id], label: a.label })).filter((a) => a.from_node_id && a.to_node_id);
          if (nuoviArchi.length > 0) {
            const { error: connErr } = await admin.from("automation_connections").insert(nuoviArchi);
            if (connErr) throw new ToolError(connErr.message);
          }
        }
      }
      return { duplicata: true, azienda: company.name, automazione: { id: nuovo.id, nome: nuovo.name, stato: "draft" } };
    },
  },
];
