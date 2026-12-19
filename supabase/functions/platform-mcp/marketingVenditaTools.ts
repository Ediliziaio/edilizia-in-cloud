// Strumenti dell'assistente per marketing e vendita (P1-D del masterprompt
// MP-MCP, 11/12/2026). Principio del masterprompt: prima l'inventario.
// Esistevano già previsione_pipeline, preventivi_da_ricontattare,
// richieste_preventivo, performance_mensile, email_conversazioni,
// posta_da_lavorare (silvioTools.ts/aziendaTools.ts) — questo file non li
// duplica, costruisce solo ciò che mancava.
//
// Scarto consapevole importante — riepilogo_campagne/performance_canali SENZA
// spesa/costo-per-lead di Meta. Controllato il 11/12/2026 su dati veri:
// - le colonne piatte di `meta_insights_cache` (spend_cents, leads,
//   cost_per_lead_cents) sono SEMPRE NULL in produzione — nessuna riga le
//   popola davvero;
// - il payload nidificato del livello `report_v1` (il formato che la pagina
//   usa, via l'azione `get-ads-report` di `meta-api-proxy` + il modello
//   `src/lib/metaAdsReportModel.ts`) ha, nella riga più recente controllata,
//   UNA SOLA chiave di primo livello ("ads", un array) — diverso dal tipo
//   `AdsReportPayload` del codice (`ads_insights`/`campaigns_insights`/…).
//   Costruire su un formato che diverge dal codice senza capire perché
//   sarebbe indovinare, non leggere l'inventario — esattamente il tipo di
//   errore che CLAUDE.md chiede di evitare. Chiamare dal vivo l'azione
//   `get-ads-report` significherebbe anche una chiamata reale a Meta
//   dall'assistente, mai fatta finora da questo server.
// Quindi: i due strumenti usano l'attribuzione che il CRM registra DA SOLO,
// affidabile e già sullo schema — `marketing_opportunities.meta_campaign_id`
// (lead e opportunità per campagna) e `marketing_contacts.source`/
// `attr_source` (canale) — senza spesa Meta. Chi vuole la spesa continua a
// usare la pagina Pubblicità (gli annunci li gestisce il titolare: vedi
// CLAUDE.md/memoria, qui restiamo in lettura).
//
// Scarto consapevole — "Super admin: le stesse viste su tutte le aziende" NON
// costruito come vista aggregata. resolveCompany supporta già company:
// "piattaforma" per leggere il CRM della piattaforma con questi stessi
// strumenti, uno alla volta: un ciclo automatico su TUTTE le aziende è un
// giro a parte (serve lista_aziende + un limite di chiamate), lasciato a chi
// userà questi strumenti con lista_aziende nel frattempo.
//
// Interpretazione: il bullet unico "calendario_marketing: lettura e creazione"
// del masterprompt diventa due strumenti (lista_calendario_marketing,
// crea_contenuto_marketing), come il resto del server fa ovunque (lista_x/
// crea_x), invece di un parametro "azione" che mischia lettura e scrittura.
//
// Scope: bozza_email_campagna e crea_contenuto_marketing non inviano/pubblicano
// nulla (bozza soltanto) — non serve lo scope sensibile "email:send". Non
// esiste però uno scope "email:write"/"marketing:write" in lib.ts
// (scopesPerLivello): riuso "contacts:write", stessa scelta già fatta per le
// scritture CRM-adiacenti (crea_lead, crea_reclamo, P1-B automazioni).

import { type KeyCtx, type ToolDef, ToolError, resolveCompany, UUID_RE, str, num, intLimit } from "./lib.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

function giorniFa(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString();
}
function oreFa(n: number): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - n);
  return d.toISOString();
}
function giorniDaOra(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString();
}

/** lead_da_richiamare: contatti creati da più di `ore` ore senza nessuna
 *  attività registrata dopo la creazione. */
async function trovaLeadDaRichiamare(admin: SupabaseClient, companyId: string, ore: number, limite: number) {
  const cutoff = oreFa(ore);
  const { data, error } = await admin.from("marketing_contacts")
    .select("id, first_name, last_name, email, phone, source, created_at, last_activity_at")
    .eq("company_id", companyId).is("deleted_at", null)
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(limite * 3); // si filtra dopo (last_activity_at<=created_at): un margine evita di tornare con poco
  if (error) throw error;
  return (data ?? [])
    .filter((c) => !c.last_activity_at || c.last_activity_at <= c.created_at)
    .slice(0, limite);
}

/** follow_up_dovuti: opportunità aperte ferme da più di `giorni` giorni (nessun cambio di fase). */
async function trovaFollowUpDovuti(admin: SupabaseClient, companyId: string, giorni: number, limite: number) {
  const cutoff = giorniFa(giorni);
  const { data, error } = await admin.from("marketing_opportunities")
    .select("id, name, value, contact_id, stage_id, stage_changed_at, created_at, assigned_to, contact:marketing_contacts(first_name, last_name, email)")
    .eq("company_id", companyId).eq("status", "open").is("deleted_at", null)
    .or(`stage_changed_at.lt.${cutoff},and(stage_changed_at.is.null,created_at.lt.${cutoff})`)
    .order("stage_changed_at", { ascending: true, nullsFirst: true })
    .limit(limite);
  if (error) throw error;
  return data ?? [];
}

/** preventivi_in_scadenza: preventivi inviati con scadenza entro `giorni` giorni. */
async function trovaPreventiviInScadenza(admin: SupabaseClient, companyId: string, giorni: number, limite: number) {
  const { data, error } = await admin.from("quotes")
    .select("id, quote_number, client_name, client_email, total, expires_at, contact_id")
    .eq("company_id", companyId).eq("status", "inviata")
    .not("expires_at", "is", null)
    .lte("expires_at", giorniDaOra(giorni))
    .order("expires_at", { ascending: true })
    .limit(limite);
  if (error) throw error;
  return data ?? [];
}

export const MARKETING_VENDITA_TOOLS: ToolDef[] = [
  {
    name: "riepilogo_campagne",
    description: "Riepilogo delle campagne Meta per lead e opportunità CRM (attribuzione dal CRM, non la spesa di Meta: vedi la pagina Pubblicità per i costi).",
    scope: "stats:read",
    inputSchema: {
      type: "object",
      properties: {
        periodo_giorni: { type: "number", description: "Giorni indietro per i lead/opportunità contati (default 30, max 180)" },
        limit: { type: "number", description: "Max campagne (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const giorni = intLimit(args.periodo_giorni, 30, 180);
      const limite = intLimit(args.limit, 20, 50);
      const dal = giorniFa(giorni);
      const { data: campagne, error } = await admin.from("meta_campaigns")
        .select("id, meta_campaign_id, name, status, objective, daily_budget_cents, lifetime_budget_cents")
        .eq("company_id", company.id).order("created_at", { ascending: false }).limit(limite);
      if (error) throw error;
      const idsMeta = (campagne ?? []).map((c) => c.meta_campaign_id).filter((v): v is string => !!v);
      const leadPerCampagna = new Map<string, number>();
      const oppPerCampagna = new Map<string, { opportunita: number; vinte: number; valore_vinto: number }>();
      if (idsMeta.length > 0) {
        const { data: lead } = await admin.from("marketing_contacts")
          .select("meta_campaign_id").eq("company_id", company.id).is("deleted_at", null)
          .gte("created_at", dal).in("meta_campaign_id", idsMeta);
        for (const r of lead ?? []) leadPerCampagna.set(r.meta_campaign_id as string, (leadPerCampagna.get(r.meta_campaign_id as string) ?? 0) + 1);
        const { data: opp } = await admin.from("marketing_opportunities")
          .select("meta_campaign_id, status, value").eq("company_id", company.id).is("deleted_at", null)
          .gte("created_at", dal).in("meta_campaign_id", idsMeta);
        for (const r of opp ?? []) {
          const c = r.meta_campaign_id as string;
          const prev = oppPerCampagna.get(c) ?? { opportunita: 0, vinte: 0, valore_vinto: 0 };
          prev.opportunita += 1;
          if (r.status === "won") { prev.vinte += 1; prev.valore_vinto += Number(r.value ?? 0); }
          oppPerCampagna.set(c, prev);
        }
      }
      const risultato = (campagne ?? []).map((c) => ({
        id: c.id, nome: c.name, stato: c.status, obiettivo: c.objective,
        lead_crm: c.meta_campaign_id ? (leadPerCampagna.get(c.meta_campaign_id) ?? 0) : 0,
        ...(c.meta_campaign_id ? (oppPerCampagna.get(c.meta_campaign_id) ?? { opportunita: 0, vinte: 0, valore_vinto: 0 }) : { opportunita: 0, vinte: 0, valore_vinto: 0 }),
      }));
      return { azienda: company.name, periodo_giorni: giorni, campagne: risultato, nota: "Lead/opportunità dal CRM; la spesa è solo nella pagina Pubblicità." };
    },
  },
  {
    name: "lead_meta_ricevuti",
    description: "Lead arrivati dai moduli Meta (Lead Ads), con filtro su qualità e periodo.",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        periodo_giorni: { type: "number", description: "Default 7, max 90" },
        qualita_minima: { type: "number", description: "ai_score minimo (0-100), se vuoi filtrare" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const giorni = intLimit(args.periodo_giorni, 7, 90);
      let q = admin.from("marketing_contacts")
        .select("id, first_name, last_name, email, phone, meta_campaign_id, meta_adset_id, meta_ad_id, ai_score, ai_score_tier, created_at")
        .eq("company_id", company.id).is("deleted_at", null)
        .not("meta_lead_id", "is", null)
        .gte("created_at", giorniFa(giorni))
        .order("created_at", { ascending: false })
        .limit(intLimit(args.limit, 20, 50));
      const qualita = num(args.qualita_minima);
      if (qualita !== null) q = q.gte("ai_score", qualita);
      const { data, error } = await q;
      if (error) throw error;
      return { azienda: company.name, periodo_giorni: giorni, lead: data ?? [] };
    },
  },
  {
    name: "lista_calendario_marketing",
    description: "Elenca i contenuti social programmati/in bozza (calendario marketing).",
    scope: "stats:read",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["draft", "scheduled", "processing", "published", "failed", "review"] },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      let q = admin.from("social_posts")
        .select("id, text, platforms, status, scheduled_at, argomento, created_at")
        .eq("company_id", company.id)
        .order("scheduled_at", { ascending: true, nullsFirst: false })
        .limit(intLimit(args.limit, 20, 50));
      const status = str(args.status);
      if (status) q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw error;
      return { azienda: company.name, contenuti: data ?? [] };
    },
  },
  {
    name: "crea_contenuto_marketing",
    description: "Crea un contenuto social in bozza (status=draft): non viene pubblicato né programmato, usa anteprima_post_social prima di chiedere la revisione.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: {
        testo: { type: "string", description: "Testo del post (obbligatorio)" },
        piattaforme: { type: "array", items: { type: "string" }, description: "Es. [\"facebook\",\"instagram\"] (obbligatorio)" },
        hashtag: { type: "array", items: { type: "string" } },
        argomento: { type: "string" },
        data_proposta: { type: "string", description: "Data/ora proposta (ISO), resta in bozza comunque" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["testo", "piattaforme"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const testo = str(args.testo);
      if (!testo) throw new ToolError("testo obbligatorio");
      const piattaforme = Array.isArray(args.piattaforme) ? args.piattaforme.filter((p): p is string => typeof p === "string") : [];
      if (piattaforme.length === 0) throw new ToolError("piattaforme obbligatorio: almeno una");
      const hashtag = Array.isArray(args.hashtag) ? args.hashtag.filter((h): h is string => typeof h === "string") : [];
      const { data, error } = await admin.from("social_posts").insert({
        company_id: company.id, text: testo, platforms: piattaforme, hashtags: hashtag,
        content_type: "post", platform_texts: {}, status: "draft",
        argomento: str(args.argomento), scheduled_at: str(args.data_proposta),
        created_by: ctx.created_by,
      }).select("id, text, platforms, status").single();
      if (error) throw error;
      return { creato: true, azienda: company.name, contenuto: data };
    },
  },
  {
    name: "performance_canali",
    description: "Confronta i canali di provenienza dei lead (CRM: source/attr_source) nel periodo: lead, opportunità, vinte, tasso di chiusura.",
    scope: "opportunities:read",
    inputSchema: {
      type: "object",
      properties: {
        periodo_giorni: { type: "number", description: "Default 30, max 180" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const giorni = intLimit(args.periodo_giorni, 30, 180);
      const dal = giorniFa(giorni);
      const { data: contatti, error: contErr } = await admin.from("marketing_contacts")
        .select("id, source, attr_source").eq("company_id", company.id).is("deleted_at", null).gte("created_at", dal);
      if (contErr) throw contErr;
      const canaleDiContatto = new Map<string, string>();
      const perCanale = new Map<string, { lead: number; opportunita: number; vinte: number; perse: number; valore_vinto: number }>();
      const riga = (canale: string) => {
        if (!perCanale.has(canale)) perCanale.set(canale, { lead: 0, opportunita: 0, vinte: 0, perse: 0, valore_vinto: 0 });
        return perCanale.get(canale)!;
      };
      for (const c of contatti ?? []) {
        const canale = (c.attr_source || c.source || "non specificato").trim() || "non specificato";
        canaleDiContatto.set(c.id, canale);
        riga(canale).lead += 1;
      }
      const idsContatti = Array.from(canaleDiContatto.keys());
      if (idsContatti.length > 0) {
        const { data: opp } = await admin.from("marketing_opportunities")
          .select("contact_id, status, value").eq("company_id", company.id).is("deleted_at", null)
          .gte("created_at", dal).in("contact_id", idsContatti);
        for (const o of opp ?? []) {
          const canale = canaleDiContatto.get(o.contact_id as string);
          if (!canale) continue;
          const r = riga(canale);
          r.opportunita += 1;
          if (o.status === "won") { r.vinte += 1; r.valore_vinto += Number(o.value ?? 0); }
          if (o.status === "lost") r.perse += 1;
        }
      }
      const risultato = Array.from(perCanale.entries()).map(([canale, r]) => ({
        canale, ...r,
        tasso_chiusura: r.vinte + r.perse > 0 ? Math.round((r.vinte / (r.vinte + r.perse)) * 1000) / 10 : null,
      })).sort((a, b) => b.lead - a.lead);
      return { azienda: company.name, periodo_giorni: giorni, canali: risultato };
    },
  },
  {
    name: "bozza_email_campagna",
    description: "Crea la bozza di una campagna email (status=draft): non invia nulla, l'invio a una lista lo fa una persona nell'app.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "Nome interno della campagna (obbligatorio)" },
        oggetto: { type: "string", description: "Oggetto dell'email (obbligatorio)" },
        html: { type: "string", description: "Contenuto HTML (obbligatorio, anche minimo: si completa nell'app)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["nome", "oggetto", "html"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const nome = str(args.nome);
      const oggetto = str(args.oggetto);
      const html = str(args.html);
      if (!nome) throw new ToolError("nome obbligatorio");
      if (!oggetto) throw new ToolError("oggetto obbligatorio");
      if (!html) throw new ToolError("html obbligatorio");
      const { data, error } = await admin.from("email_campaigns").insert({
        company_id: company.id, name: nome, subject: oggetto, html_content: html,
        status: "draft", type: "regular", send_mode: "manual", created_by: ctx.created_by,
      }).select("id, name, subject, status").single();
      if (error) throw error;
      return { creata: true, azienda: company.name, campagna: data };
    },
  },
  {
    name: "lead_da_richiamare",
    description: "Contatti nuovi senza nessuna attività registrata da più di N ore (speed to lead).",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        ore: { type: "number", description: "Default 24, max 720" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const ore = intLimit(args.ore, 24, 720);
      const limite = intLimit(args.limit, 20, 50);
      const lead = await trovaLeadDaRichiamare(admin, company.id, ore, limite);
      return { azienda: company.name, ore, lead };
    },
  },
  {
    name: "follow_up_dovuti",
    description: "Opportunità aperte ferme da più di N giorni (nessun cambio di fase).",
    scope: "opportunities:read",
    inputSchema: {
      type: "object",
      properties: {
        giorni: { type: "number", description: "Default 7, max 180" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const giorni = intLimit(args.giorni, 7, 180);
      const limite = intLimit(args.limit, 20, 50);
      const opportunita = await trovaFollowUpDovuti(admin, company.id, giorni, limite);
      return { azienda: company.name, giorni, opportunita };
    },
  },
  {
    name: "preventivi_in_scadenza",
    description: "Preventivi inviati con scadenza entro N giorni.",
    scope: "quotes:read",
    inputSchema: {
      type: "object",
      properties: {
        giorni: { type: "number", description: "Default 7, max 60" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const giorni = intLimit(args.giorni, 7, 60);
      const limite = intLimit(args.limit, 20, 50);
      const preventivi = await trovaPreventiviInScadenza(admin, company.id, giorni, limite);
      return { azienda: company.name, giorni, preventivi };
    },
  },
  {
    name: "rapporto_vendite",
    description: "Rapporto della settimana: nuovi lead, appuntamenti, preventivi, chiusure, tasso di chiusura.",
    scope: "stats:read",
    inputSchema: {
      type: "object",
      properties: {
        giorni: { type: "number", description: "Default 7 (la settimana), max 90" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const giorni = intLimit(args.giorni, 7, 90);
      const dal = giorniFa(giorni);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const conta = async (tabella: string, extra: (q: any) => any): Promise<number> => {
        const base = admin.from(tabella).select("id", { count: "exact", head: true }).eq("company_id", company.id).gte("created_at", dal);
        const { count, error } = await extra(base);
        if (error) throw error;
        return count ?? 0;
      };
      const nuoviLead = await conta("marketing_contacts", (q) => q.is("deleted_at", null));
      const preventivi = await conta("quotes", (q) => q);
      const appuntamenti = await conta("appointments", (q) => q.neq("status", "annullato"));
      const chiusure = await conta("marketing_opportunities", (q) => q.eq("status", "won").is("deleted_at", null));
      const perse = await conta("marketing_opportunities", (q) => q.eq("status", "lost").is("deleted_at", null));
      const tassoChiusura = chiusure + perse > 0 ? Math.round((chiusure / (chiusure + perse)) * 1000) / 10 : null;
      return { azienda: company.name, giorni, nuovi_lead: nuoviLead, appuntamenti, preventivi, chiusure, perse, tasso_chiusura: tassoChiusura };
    },
  },
  {
    name: "prossime_azioni",
    description: "Cosa fare oggi in vendita: unisce lead da richiamare, follow-up dovuti e preventivi in scadenza in un elenco ordinato, con motivo e azione suggerita. Nessun invio parte da qui.",
    scope: "opportunities:read",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max voci totali (default 15, max 40)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const limite = intLimit(args.limit, 15, 40);
      const [lead, opportunita, preventivi] = await Promise.all([
        trovaLeadDaRichiamare(admin, company.id, 24, limite),
        trovaFollowUpDovuti(admin, company.id, 7, limite),
        trovaPreventiviInScadenza(admin, company.id, 3, limite),
      ]);
      const ore = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3_600_000;
      const azioni: Array<{ tipo: string; titolo: string; motivo: string; azione_suggerita: string; urgenza: number; riferimento: string }> = [];
      for (const l of lead) azioni.push({
        tipo: "lead_da_richiamare",
        titolo: `${l.first_name} ${l.last_name ?? ""}`.trim(),
        motivo: `Nuovo lead senza attività da ${Math.round(ore(l.created_at))} ore`,
        azione_suggerita: "Chiamare o scrivere per il primo contatto",
        urgenza: ore(l.created_at), riferimento: l.id,
      });
      for (const o of opportunita) {
        const ultimo = (o as Record<string, unknown>).stage_changed_at as string | null ?? (o as Record<string, unknown>).created_at as string;
        azioni.push({
          tipo: "follow_up_dovuto",
          titolo: o.name,
          motivo: `Opportunità ferma da ${Math.round(ore(ultimo) / 24)} giorni`,
          azione_suggerita: "Ricontattare per far avanzare la trattativa",
          urgenza: ore(ultimo), riferimento: o.id,
        });
      }
      for (const p of preventivi) {
        const scadeIn = (new Date(p.expires_at as string).getTime() - Date.now()) / 3_600_000;
        azioni.push({
          tipo: "preventivo_in_scadenza",
          titolo: p.quote_number ?? p.client_name ?? p.id,
          motivo: scadeIn > 0 ? `Scade tra ${Math.round(scadeIn / 24)} giorni` : "Già scaduto",
          azione_suggerita: "Richiamare per chiudere prima della scadenza",
          urgenza: 10_000 - scadeIn, // più vicino alla scadenza (o già scaduto) = più urgente
          riferimento: p.id,
        });
      }
      azioni.sort((a, b) => b.urgenza - a.urgenza);
      return { azienda: company.name, azioni: azioni.slice(0, limite).map(({ urgenza, ...resto }) => resto) };
    },
  },
];
