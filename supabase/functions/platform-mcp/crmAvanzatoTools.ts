// Strumenti dell'assistente per il CRM avanzato (P1-B del masterprompt MP-MCP,
// 11/12/2026). Inventario prima di scrivere codice: cerca_contatti, crea_contatto,
// modifica_contatto, crea_lead, lista_opportunita, crea_opportunita,
// aggiorna_opportunita, lista_attivita, crea_attivita, previsione_pipeline,
// probabilita_chiusura esistevano già (index.ts/silvioTools.ts). Qui solo ciò
// che mancava, sempre sulle stesse tabelle/trigger che usa già la pagina:
// - marketing_pipelines/marketing_pipeline_stages: lo stage history è un
//   trigger (log_marketing_opportunity_stage, 20271111000030) — sposta_opportunita
//   si limita ad aggiornare stage_id, lo storico lo scrive da solo il database;
// - marketing_opportunities.tags è un array diretto sulla riga — nessuna
//   tabella di tag separata esiste per le opportunità;
// - marketing_contacts.tags: idem, array diretto;
// - marketing_contact_lists / marketing_contact_list_members: la stessa coppia
//   di tabelle di AddToListDropdown.tsx (lista + iscrizione upsert);
// - "motivo" di una perdita: le colonne vere sono lost_reason_category/
//   lost_reason/loss_notes/competitor_won su marketing_opportunities (viste nel
//   dialog del Kanban, OpportunityKanbanView.tsx) — niente tabella a parte;
// - cronologia_contatto: email passa da scheda_email_inviate(), la stessa RPC
//   di useInviiEmailScheda.ts — e come enroll_entities_in_flow (P1-B
//   automazioni) RIFIUTA il service role ("Authenticated resource-aware reader
//   required", verificato con pg_get_functiondef): serve il token dell'utente,
//   quindi solo per i collegamenti OAuth, non per le chiavi API.
//
// Scarto consapevole: WhatsApp/SMS/appuntamenti nella cronologia contatto. La
// pagina (UnifiedContactTimeline.tsx) li unisce da molte tabelle diverse SOLO
// lato client; replicarli qui è un giro a parte, non "ciò che manca" per il
// criterio di accettazione (opportunità + email + note/attività bastano a
// mostrare una linea del tempo vera). candidati_duplicati: solo email esatta
// o telefono normalizzato esatto (telefono_normalized esiste già sulla
// tabella) — niente fuzzy-match sul nome, che richiederebbe pg_trgm (nuova
// estensione, fuori scope per questo giro senza migrazione).

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, resolveCompany, UUID_RE, str, num, bool, intLimit } from "./lib.ts";

const URL_BASE_CRM = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");

/** Il database visto dall'utente collegato (OAuth): serve per scheda_email_inviate,
 *  che rifiuta il service role allo stesso modo di enroll_entities_in_flow (P1-B). */
function clienteUtenteCRM(ctx: KeyCtx): SupabaseClient {
  if (!ctx.tokenUtente) {
    throw new ToolError("Disponibile solo collegando l'assistente con l'accesso (Claude.ai o ChatGPT), non con una chiave API.");
  }
  return createClient(URL_BASE_CRM, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: `Bearer ${ctx.tokenUtente}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Stesso calcolo di inferOpportunityStatusFromStage (src/types/opportunities.ts):
 *  auto_status della fase se c'è, altrimenti il nome della fase. */
function statoDaFase(fase: { name?: string | null; auto_status?: string | null } | null, fallback: string): string {
  const esplicito = fase?.auto_status;
  if (esplicito === "open" || esplicito === "won" || esplicito === "lost" || esplicito === "abandoned") return esplicito;
  const nome = (fase?.name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (/\b(won|vint[ao]|chius[ao]\s+vint[ao])\b/.test(nome)) return "won";
  if (/\b(lost|pers[ao]|chius[ao]\s+pers[ao])\b/.test(nome)) return "lost";
  if (/\b(abbandonat[ao]|abandoned)\b/.test(nome)) return "abandoned";
  return fallback;
}

async function opportunitaDellAzienda(admin: SupabaseClient, companyId: string, id: string) {
  if (!UUID_RE.test(id)) throw new ToolError("id opportunità: UUID non valido");
  const { data, error } = await admin.from("marketing_opportunities")
    .select("id, name, status, stage_id, pipeline_id, contact_id, value, assigned_to")
    .eq("id", id).eq("company_id", companyId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!data) throw new ToolError("Opportunità non trovata in questa azienda");
  return data;
}

async function contattoDellAzienda(admin: SupabaseClient, companyId: string, id: string) {
  if (!UUID_RE.test(id)) throw new ToolError("id contatto: UUID non valido");
  const { data, error } = await admin.from("marketing_contacts")
    .select("id, first_name, last_name, email, tags, assigned_to")
    .eq("id", id).eq("company_id", companyId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!data) throw new ToolError("Contatto non trovato in questa azienda");
  return data;
}

/** "Solo staff": lo stesso vincolo di P1-A/CRM — un responsabile deve essere
 *  personale dell'azienda (riga in staff_permissions), mai un id a caso. */
async function verificaStaffDellAzienda(admin: SupabaseClient, companyId: string, userId: string) {
  if (!UUID_RE.test(userId)) throw new ToolError("responsabile: UUID utente non valido");
  const { data, error } = await admin.from("staff_permissions").select("user_id").eq("company_id", companyId).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new ToolError("Il responsabile indicato non è personale di questa azienda");
  const { data: profilo } = await admin.from("profiles").select("first_name, last_name, email").eq("id", userId).maybeSingle();
  return profilo ? `${profilo.first_name ?? ""} ${profilo.last_name ?? ""}`.trim() || profilo.email : userId;
}

export const CRM_AVANZATO_TOOLS: ToolDef[] = [
  {
    name: "lista_pipeline",
    description: "Elenca le pipeline di vendita con le loro fasi, e quante opportunità aperte ci sono in ciascuna fase.",
    scope: "opportunities:read",
    inputSchema: {
      type: "object",
      properties: { company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" } },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const { data: pipelines, error } = await admin.from("marketing_pipelines")
        .select("id, name, position, marketing_pipeline_stages(id, name, position, auto_status, win_probability)")
        .eq("company_id", company.id).order("position");
      if (error) throw error;
      const { data: conteggi } = await admin.from("marketing_opportunities")
        .select("stage_id").eq("company_id", company.id).is("deleted_at", null).eq("status", "open");
      const perFase = new Map<string, number>();
      for (const riga of conteggi ?? []) perFase.set(riga.stage_id, (perFase.get(riga.stage_id) ?? 0) + 1);
      const risultato = (pipelines ?? []).map((p: Record<string, unknown>) => ({
        id: p.id, nome: p.name,
        fasi: ((p.marketing_pipeline_stages as Array<Record<string, unknown>>) ?? [])
          .sort((a, b) => (a.position as number) - (b.position as number))
          .map((f) => ({ id: f.id, nome: f.name, auto_status: f.auto_status, opportunita_aperte: perFase.get(f.id as string) ?? 0 })),
      }));
      return { azienda: company.name, pipeline: risultato };
    },
  },
  {
    name: "sposta_opportunita",
    description: "Sposta un'opportunità a un'altra fase DELLA STESSA pipeline. Lo storico delle fasi lo tiene il database da solo. Se la fase di arrivo è 'persa', motivo_categoria è obbligatorio. Per annullare: richiama lo strumento con la fase restituita in 'fase_precedente'.",
    scope: "opportunities:write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opportunità (obbligatorio)" },
        fase_id: { type: "string", description: "UUID della fase di arrivo, nella stessa pipeline (obbligatorio)" },
        motivo: { type: "string", description: "Testo libero: finisce nel registro note del contatto, come le note di aggiorna_opportunita" },
        motivo_categoria: { type: "string", description: "Obbligatorio se la fase di arrivo è 'persa' (es. prezzo, tempistiche, concorrenza)" },
        concorrente: { type: "string", description: "Solo se persa per un concorrente" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["id", "fase_id"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const id = str(args.id);
      const faseId = str(args.fase_id);
      if (!id) throw new ToolError("id obbligatorio");
      if (!faseId || !UUID_RE.test(faseId)) throw new ToolError("fase_id: UUID non valido");
      const opp = await opportunitaDellAzienda(admin, company.id, id);
      const { data: fase, error: faseErr } = await admin.from("marketing_pipeline_stages")
        .select("id, name, auto_status, pipeline_id").eq("id", faseId).eq("company_id", company.id).maybeSingle();
      if (faseErr) throw faseErr;
      if (!fase) throw new ToolError("Fase non trovata in questa azienda");
      if (fase.pipeline_id !== opp.pipeline_id) throw new ToolError("La fase scelta appartiene a un'altra pipeline: qui si sposta solo dentro la stessa pipeline.");
      const nuovoStato = statoDaFase(fase, opp.status === "open" ? "open" : opp.status);
      const patch: Record<string, unknown> = { stage_id: faseId, updated_at: new Date().toISOString() };
      if (nuovoStato !== opp.status) patch.status = nuovoStato;
      if (nuovoStato === "lost" || nuovoStato === "abandoned") {
        const categoria = str(args.motivo_categoria);
        if (!categoria) throw new ToolError("motivo_categoria obbligatorio: questa fase chiude l'opportunità come persa.");
        patch.lost_reason_category = categoria;
        patch.lost_reason = str(args.motivo);
        patch.loss_notes = str(args.motivo);
        patch.competitor_won = str(args.concorrente);
      }
      const { data: aggiornata, error } = await admin.from("marketing_opportunities")
        .update(patch).eq("id", id).eq("company_id", company.id).select("id, name, status, stage_id").maybeSingle();
      if (error) throw error;
      if (!aggiornata) throw new ToolError("Lo spostamento non ha toccato nessuna riga: riprova.");
      const motivo = str(args.motivo);
      if (motivo) {
        await admin.from("marketing_contact_notes").insert({
          company_id: company.id, contact_id: opp.contact_id, opportunity_id: id, content: motivo, automatica: false,
        });
      }
      return { spostata: true, azienda: company.name, opportunita: aggiornata, fase_precedente: opp.stage_id, fase_nuova: faseId };
    },
  },
  {
    name: "segna_vinta",
    description: "Segna un'opportunità come vinta (status=won). Non richiede un motivo.",
    scope: "opportunities:write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opportunità (obbligatorio)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["id"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const id = str(args.id);
      if (!id) throw new ToolError("id obbligatorio");
      await opportunitaDellAzienda(admin, company.id, id);
      const { data, error } = await admin.from("marketing_opportunities")
        .update({ status: "won", updated_at: new Date().toISOString() })
        .eq("id", id).eq("company_id", company.id).select("id, name, status, value").maybeSingle();
      if (error) throw error;
      if (!data) throw new ToolError("Nessuna riga aggiornata: riprova.");
      return { vinta: true, azienda: company.name, opportunita: data };
    },
  },
  {
    name: "segna_persa",
    description: "Segna un'opportunità come persa (status=lost). motivo_categoria è obbligatorio, come nel dialog dell'app quando si trascina una scheda su una fase persa.",
    scope: "opportunities:write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opportunità (obbligatorio)" },
        motivo_categoria: { type: "string", description: "Obbligatorio: es. prezzo, tempistiche, concorrenza, non risponde" },
        motivo: { type: "string", description: "Dettaglio libero" },
        concorrente: { type: "string", description: "Solo se persa per un concorrente" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["id", "motivo_categoria"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const id = str(args.id);
      const categoria = str(args.motivo_categoria);
      if (!id) throw new ToolError("id obbligatorio");
      if (!categoria) throw new ToolError("motivo_categoria obbligatorio");
      await opportunitaDellAzienda(admin, company.id, id);
      const { data, error } = await admin.from("marketing_opportunities")
        .update({
          status: "lost", updated_at: new Date().toISOString(),
          lost_reason_category: categoria, lost_reason: str(args.motivo), loss_notes: str(args.motivo),
          competitor_won: str(args.concorrente),
        })
        .eq("id", id).eq("company_id", company.id).select("id, name, status").maybeSingle();
      if (error) throw error;
      if (!data) throw new ToolError("Nessuna riga aggiornata: riprova.");
      return { persa: true, azienda: company.name, opportunita: data };
    },
  },
  {
    name: "assegna_responsabile",
    description: "Cambia il proprietario (assigned_to) di un contatto o di un'opportunità. Il responsabile deve essere personale dell'azienda.",
    scope: "opportunities:write",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["contatto", "opportunita"], description: "Obbligatorio" },
        id: { type: "string", description: "UUID del contatto o dell'opportunità (obbligatorio)" },
        responsabile: { type: "string", description: "UUID utente, personale dell'azienda (obbligatorio)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["tipo", "id", "responsabile"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const tipo = str(args.tipo);
      const id = str(args.id);
      const responsabile = str(args.responsabile);
      if (tipo !== "contatto" && tipo !== "opportunita") throw new ToolError("tipo deve essere contatto|opportunita");
      if (!id) throw new ToolError("id obbligatorio");
      if (!responsabile) throw new ToolError("responsabile obbligatorio");
      const nomeResponsabile = await verificaStaffDellAzienda(admin, company.id, responsabile);
      const tabella = tipo === "contatto" ? "marketing_contacts" : "marketing_opportunities";
      if (tipo === "contatto") await contattoDellAzienda(admin, company.id, id);
      else await opportunitaDellAzienda(admin, company.id, id);
      const { data, error } = await admin.from(tabella)
        .update({ assigned_to: responsabile, updated_at: new Date().toISOString() })
        .eq("id", id).eq("company_id", company.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new ToolError("Nessuna riga aggiornata: riprova.");
      return { assegnato: true, azienda: company.name, tipo, id, responsabile: nomeResponsabile };
    },
  },
  {
    name: "cronologia_contatto",
    description: "Linea del tempo di un contatto: note/attività, opportunità collegate ed email inviate. Le email richiedono un collegamento con accesso (Claude.ai o ChatGPT), non una chiave API.",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        contatto: { type: "string", description: "UUID del contatto (obbligatorio)" },
        limit: { type: "number", description: "Max voci per sezione (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["contatto"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const contattoId = str(args.contatto);
      if (!contattoId) throw new ToolError("contatto obbligatorio");
      const contatto = await contattoDellAzienda(admin, company.id, contattoId);
      const limite = intLimit(args.limit, 20, 50);

      const { data: note, error: noteErr } = await admin.from("marketing_contact_notes")
        .select("id, content, automatica, created_at, opportunity_id")
        .eq("company_id", company.id).eq("contact_id", contattoId)
        .order("created_at", { ascending: false }).limit(limite);
      if (noteErr) throw noteErr;

      const { data: opportunita, error: oppErr } = await admin.from("marketing_opportunities")
        .select("id, name, status, value, created_at, stage_changed_at")
        .eq("company_id", company.id).eq("contact_id", contattoId).is("deleted_at", null)
        .order("created_at", { ascending: false }).limit(limite);
      if (oppErr) throw oppErr;

      let email: unknown[] = [];
      let emailNonDisponibili: string | null = null;
      try {
        const utente = clienteUtenteCRM(ctx);
        const { data, error } = await utente.rpc("scheda_email_inviate", { p_tipo: "contatto", p_id: contattoId, p_limite: limite });
        if (error) throw error;
        email = data ?? [];
      } catch (e) {
        emailNonDisponibili = e instanceof ToolError ? e.message : "Email non disponibili per questo collegamento.";
      }

      return {
        azienda: company.name,
        contatto: { id: contatto.id, nome: `${contatto.first_name} ${contatto.last_name ?? ""}`.trim(), email: contatto.email },
        note: note ?? [],
        opportunita: opportunita ?? [],
        email,
        email_non_disponibili: emailNonDisponibili,
      };
    },
  },
  {
    name: "candidati_duplicati",
    description: "Propone coppie di contatti probabilmente duplicati (stessa email o stesso telefono). Solo proposta: non unisce nulla, serve conferma dell'utente per farlo nell'app.",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max coppie (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const limite = intLimit(args.limit, 20, 50);
      const { data, error } = await admin.from("marketing_contacts")
        .select("id, first_name, last_name, email, telefono_normalized, created_at")
        .eq("company_id", company.id).is("deleted_at", null);
      if (error) throw error;
      const righe = data ?? [];
      const perEmail = new Map<string, typeof righe>();
      const perTelefono = new Map<string, typeof righe>();
      for (const r of righe) {
        const email = (r.email ?? "").trim().toLowerCase();
        if (email) perEmail.set(email, [...(perEmail.get(email) ?? []), r]);
        const tel = r.telefono_normalized;
        if (tel) perTelefono.set(tel, [...(perTelefono.get(tel) ?? []), r]);
      }
      const coppie: Array<{ motivo: string; chiave: string; contatti: unknown[] }> = [];
      for (const [chiave, gruppo] of perEmail) if (gruppo.length > 1) coppie.push({ motivo: "stessa email", chiave, contatti: gruppo });
      for (const [chiave, gruppo] of perTelefono) if (gruppo.length > 1) coppie.push({ motivo: "stesso telefono", chiave, contatti: gruppo });
      return { azienda: company.name, candidati: coppie.slice(0, limite), totale_trovati: coppie.length };
    },
  },
  {
    name: "gestisci_tag_contatto",
    description: "Aggiunge o rimuove un tag da un contatto.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: {
        contatto: { type: "string", description: "UUID del contatto (obbligatorio)" },
        tag: { type: "string", description: "Testo del tag (obbligatorio)" },
        azione: { type: "string", enum: ["aggiungi", "rimuovi"], description: "Default: aggiungi" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["contatto", "tag"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const contattoId = str(args.contatto);
      const tag = str(args.tag);
      const azione = str(args.azione) ?? "aggiungi";
      if (!contattoId) throw new ToolError("contatto obbligatorio");
      if (!tag) throw new ToolError("tag obbligatorio");
      if (azione !== "aggiungi" && azione !== "rimuovi") throw new ToolError("azione deve essere aggiungi|rimuovi");
      const contatto = await contattoDellAzienda(admin, company.id, contattoId);
      const attuali = contatto.tags ?? [];
      const nuovi = azione === "aggiungi"
        ? (attuali.includes(tag) ? attuali : [...attuali, tag])
        : attuali.filter((t: string) => t !== tag);
      const { data, error } = await admin.from("marketing_contacts")
        .update({ tags: nuovi, updated_at: new Date().toISOString() })
        .eq("id", contattoId).eq("company_id", company.id).select("id, tags").maybeSingle();
      if (error) throw error;
      if (!data) throw new ToolError("Nessuna riga aggiornata: riprova.");
      return { fatto: true, azienda: company.name, contatto: data };
    },
  },
  {
    name: "gestisci_lista_contatti",
    description: "Aggiunge o rimuove uno o più contatti (max 25) da una lista. Sopra 1 contatto serve prima dry_run:true, che mostra chi verrebbe toccato senza scrivere nulla; richiamalo poi con dry_run:false per eseguire.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: {
        lista: { type: "string", description: "UUID della lista (obbligatorio)" },
        contatti: { type: "array", items: { type: "string" }, description: "UUID dei contatti, max 25 (obbligatorio)" },
        azione: { type: "string", enum: ["aggiungi", "rimuovi"], description: "Default: aggiungi" },
        dry_run: { type: "boolean", description: "true per vedere l'anteprima senza scrivere (obbligatorio sopra 1 contatto, alla prima chiamata)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["lista", "contatti"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const listaId = str(args.lista);
      const azione = str(args.azione) ?? "aggiungi";
      if (!listaId || !UUID_RE.test(listaId)) throw new ToolError("lista: UUID non valido");
      if (azione !== "aggiungi" && azione !== "rimuovi") throw new ToolError("azione deve essere aggiungi|rimuovi");
      const contattiRaw = Array.isArray(args.contatti) ? args.contatti : [];
      const contatti = contattiRaw.filter((c): c is string => typeof c === "string" && UUID_RE.test(c));
      if (contatti.length === 0) throw new ToolError("contatti obbligatorio: almeno un UUID valido");
      if (contatti.length > 25) throw new ToolError("Massimo 25 contatti per chiamata");
      const dryRun = bool(args.dry_run);
      if (contatti.length > 1 && dryRun !== true && dryRun !== false) {
        throw new ToolError("Sopra 1 contatto serve dry_run:true alla prima chiamata, per vedere l'anteprima prima di scrivere.");
      }

      const { data: lista, error: listaErr } = await admin.from("marketing_contact_lists")
        .select("id, name").eq("id", listaId).eq("company_id", company.id).maybeSingle();
      if (listaErr) throw listaErr;
      if (!lista) throw new ToolError("Lista non trovata in questa azienda");

      const { data: trovati, error: contErr } = await admin.from("marketing_contacts")
        .select("id, first_name, last_name").eq("company_id", company.id).in("id", contatti).is("deleted_at", null);
      if (contErr) throw contErr;
      const trovatiIds = new Set((trovati ?? []).map((c) => c.id));
      const nonTrovati = contatti.filter((c) => !trovatiIds.has(c));

      if (dryRun === true) {
        return {
          anteprima: true, azienda: company.name, lista: lista.name, azione,
          contatti_validi: trovati ?? [], contatti_non_trovati: nonTrovati,
        };
      }

      if (nonTrovati.length > 0) throw new ToolError(`Contatti non trovati in questa azienda: ${nonTrovati.join(", ")}`);
      const idsValidi = Array.from(trovatiIds);
      if (azione === "aggiungi") {
        const { error } = await admin.from("marketing_contact_list_members")
          .upsert(idsValidi.map((id) => ({ list_id: listaId, contact_id: id })), { onConflict: "list_id,contact_id" });
        if (error) throw error;
      } else {
        const { error } = await admin.from("marketing_contact_list_members")
          .delete().eq("list_id", listaId).in("contact_id", idsValidi);
        if (error) throw error;
      }
      return {
        fatto: true, azienda: company.name, lista: lista.name, azione,
        contatti_toccati: idsValidi.length,
        annulla: `Per annullare: richiama gestisci_lista_contatti con lista=${listaId}, contatti=${JSON.stringify(idsValidi)}, azione=${azione === "aggiungi" ? "rimuovi" : "aggiungi"}`,
      };
    },
  },
];
