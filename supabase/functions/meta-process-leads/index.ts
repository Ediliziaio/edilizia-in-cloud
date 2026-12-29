import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decidiRientro, notaRientro, type ChiusuraPassata } from "../_shared/rientroLead.ts";
import { piattaformaDelLead } from "../_shared/metaPiattaforma.ts";
import { getCorsHeaders, jsonResponse, errorResponse, secureHeaders } from "../_shared/headers.ts";
import { decrypt, getEncryptionKey } from "../_shared/encryption.ts";

import { serveConMetriche } from "../_shared/withMetrics.ts";
// 16/11/2026: soglia «lead fresco» portata a 72 ore in _shared/metaLeadArretrato.ts; questo
// commento tiene la funzione nell'elenco dei file cambiati, così il deploy la ripubblica con la
// soglia nuova (una modifica solo sotto _shared non ripubblica chi la importa).
import { isLeadArretrato, notaArretrato } from "../_shared/metaLeadArretrato.ts";
import { filtroSenzaCollegamentiScaduti, MINUTI_CODA_FERMA, minutiDiAttesa } from "../_shared/metaCodaLead.ts";
import { alertOutreach } from "../_shared/outreachAlert.ts";
import { campoSettore, settoreDaRisposte } from "../_shared/metaSettoreLead.ts";
import { senzaToken } from "../_shared/senzaToken.ts";
const MAX_RETRIES = 10;
const BATCH_SIZE = 20;

/**
 * Errore di auth/permessi da Meta (code 190 = token scaduto/revocato, 10 e 200
 * = permessi mancanti). Gestito a parte dal loop: NON consuma i retry
 * dell'evento e flagga l'integrazione come token_expired (health-check avvisa +
 * UI mostra "Riconnetti").
 */
class MetaAuthError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.name = "MetaAuthError";
    this.code = code;
  }
}

/**
 * 2026-05-27 SECURITY FIX: prima accettava QUALSIASI Bearer senza validare.
 * Ora verifica che il token sia service-role o un JWT utente valido.
 */
async function verifyCronOrAuth(req: Request): Promise<void> {
  const cronSecret = Deno.env.get("CRON_SECRET");
  const reqSecret = req.headers.get("x-cron-secret");
  if (cronSecret && reqSecret === cronSecret) return;

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Response(JSON.stringify({ error: "Unauthorized: missing cron secret or JWT" }), {
      status: 401,
      headers: secureHeaders,
    });
  }
  const token = authHeader.slice(7);

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (serviceRoleKey && token === serviceRoleKey) return;

  const sbUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!sbUrl || !anonKey) {
    throw new Response(JSON.stringify({ error: "Server misconfigured" }), {
      status: 503,
      headers: secureHeaders,
    });
  }
  const client = createClient(sbUrl, anonKey);
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) {
    throw new Response(JSON.stringify({ error: "Unauthorized: invalid JWT" }), {
      status: 401,
      headers: secureHeaders,
    });
  }
}

serveConMetriche("meta-process-leads", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    await verifyCronOrAuth(req);
  } catch {
    console.error("meta-process-leads: accesso non autorizzato");
    return errorResponse("Unauthorized", 401);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const workerId = crypto.randomUUID().slice(0, 8);
    const lockTimeout = new Date(Date.now() - 5 * 60 * 1000).toISOString();

    // Unlock stale locks
    await adminClient
      .from("integration_webhook_events")
      .update({ locked_by: null, locked_at: null })
      .eq("status", "pending")
      .lt("locked_at", lockTimeout)
      .not("locked_by", "is", null);

    // Gli eventi dei collegamenti col token scaduto aspettano la riconnessione
    // fuori dal lotto: dentro occupavano i posti di tutti (_shared/metaCodaLead.ts).
    const { data: collegamentiScaduti } = await adminClient
      .from("integrations")
      .select("id")
      .eq("status", "token_expired");
    const filtroScaduti = filtroSenzaCollegamentiScaduti(
      ((collegamentiScaduti ?? []) as Array<{ id: string }>).map((c) => c.id),
    );

    // Sentinella: un lead mai tentato che aspetta da più di mezz'ora vuol dire
    // che la coda non scorre. Il cron risulta comunque riuscito, quindi senza
    // questo avviso nessuno se ne accorge (16/09: undici ore).
    try {
      let piuVecchio = adminClient
        .from("integration_webhook_events")
        .select("received_at")
        .eq("status", "pending")
        .eq("fail_count", 0);
      if (filtroScaduti) piuVecchio = piuVecchio.or(filtroScaduti);
      const { data: primo } = await piuVecchio.order("received_at", { ascending: true }).limit(1).maybeSingle();
      const attesa = minutiDiAttesa(primo?.received_at);
      if (attesa !== null && attesa > MINUTI_CODA_FERMA) {
        await alertOutreach(adminClient, {
          chiave: "lead-meta-coda-ferma",
          tipo: "lead_coda_ferma",
          ogniOre: 2,
          titolo: "Lead Facebook fermi in coda",
          testo: `Il lead più vecchio in attesa aspetta da ${attesa} minuti: i lead di Facebook delle aziende non stanno entrando nel CRM.`,
          url: "/admin/aziende",
        });
      }
    } catch (e) {
      console.warn("meta-process-leads: sentinella della coda non riuscita:", e);
    }

    // Lock a batch of pending events. Prima i lead mai tentati: uno che fallisce
    // di continuo non deve passare davanti a quelli appena arrivati.
    let lotto = adminClient
      .from("integration_webhook_events")
      .select("*")
      .eq("status", "pending")
      .lt("fail_count", MAX_RETRIES)
      .is("locked_by", null);
    if (filtroScaduti) lotto = lotto.or(filtroScaduti);
    const { data: events } = await lotto
      .order("fail_count", { ascending: true })
      .order("received_at", { ascending: true })
      .limit(BATCH_SIZE);

    if (!events || events.length === 0) {
      return jsonResponse({ processed: 0 });
    }

    // Lock events
    const eventIds = events.map((e) => e.id);
    await adminClient
      .from("integration_webhook_events")
      .update({ locked_by: workerId, locked_at: new Date().toISOString() })
      .in("id", eventIds);

    let processed = 0;
    let failed = 0;
    const successfulIntegrationIds = new Set<string>();

    for (const event of events) {
      try {
        const result = await processLeadEvent(adminClient, event);
        
        await adminClient
          .from("integration_webhook_events")
          .update({
            status: "processed",
            processed_at: new Date().toISOString(),
            locked_by: null,
            locked_at: null,
          })
          .eq("id", event.id);

        // Fire automation trigger (non-blocking)
        //
        // Un lead ARRETRATO (modulo compilato giorni fa, recuperato ora dallo
        // storico) entra nel CRM ma non sveglia le automazioni: il 12/09/2026
        // un recupero ha mandato 91 notifiche «Nuovo lead» in un'ora e mezza
        // per richieste vecchie fino a tre settimane. Chi riceve la notifica
        // deve poter presumere che il contatto sia appena arrivato.
        if (result?.contactId && result.bloccato) {
          console.log(`[meta-process-leads] rientro dopo chiusura BLOCCATO — contatto ${result.contactId}: nessuna automazione`);
        } else if (result?.contactId) {
          const triggerEvent = result.isNew ? "facebook_lead_received" : "facebook_lead_updated";
          adminClient
            .from("automation_trigger_events")
            .insert({
              company_id: event.company_id,
              trigger_event: triggerEvent,
              entity_id: result.contactId,
              entity_type: "contact",
              payload: {
                form_id: event.payload?.form_id || null,
                page_id: event.payload?.page_id || null,
                leadgen_id: event.payload?.leadgen_id || null,
                campaign_name: result.campaignName || null,
                ad_name: result.adName || null,
                adset_name: result.adsetName || null,
                platform: result.piattaforma || null,
                lead_created_time: result.createdTime || null,
                is_new_contact: result.isNew,
                // Lead recuperato dallo storico, non appena arrivato: il motore
                // automazioni lo mette in pipeline ma non manda notifiche né
                // messaggi. Vedi _shared/metaLeadArretrato.ts.
                arretrato: result.arretrato === true,
                giorni_ritardo: result.giorniRitardo ?? 0,
                // Il settore dichiarato nel modulo: le automazioni lo usano
                // nel nome dell'opportunità ({{settore}}).
                settore: result.settore ?? null,
              },
            })
            .then(
              () => console.log(`Automation trigger fired: ${triggerEvent} for contact ${result.contactId}`),
              (err: any) => console.warn("Failed to fire automation trigger:", err),
            );
        }

        processed++;
        if (event.integration_id) {
          successfulIntegrationIds.add(event.integration_id);
        }
      } catch (error) {
        const message = senzaToken(error);
        console.error(`Failed to process event ${event.id}: ${message}`);

        // Errore di auth/permessi Meta (token scaduto/revocato): NON bruciare i
        // retry. Durante la finestra di token scaduto il lead va rielaborato
        // dopo la riconnessione: flagga l'integrazione come token_expired
        // (health-check avvisa + UI mostra "Riconnetti") e lascia l'evento
        // 'pending' senza incrementare fail_count.
        if (error instanceof MetaAuthError) {
          if (event.integration_id) {
            const { data: prima } = await adminClient
              .from("integrations")
              .select("status")
              .eq("id", event.integration_id)
              .maybeSingle();
            await adminClient
              .from("integrations")
              .update({
                status: "token_expired",
                health: "critical",
                last_error_message: message.slice(0, 500),
              })
              .eq("id", event.integration_id);
            // Da qui i lead di questa azienda aspettano la riconnessione: va
            // detto subito, non alla scoperta che mancano (Ser Style, 17/09:
            // scollegata senza che nessuno lo sapesse).
            if (prima?.status !== "token_expired") {
              try {
                const { data: azienda } = await adminClient
                  .from("companies")
                  .select("name")
                  .eq("id", event.company_id)
                  .maybeSingle();
                await alertOutreach(adminClient, {
                  chiave: `lead-meta-scaduto:${event.integration_id}`,
                  tipo: "lead_collegamento_scaduto",
                  ogniOre: 24,
                  titolo: `Facebook scollegato: ${azienda?.name ?? "un'azienda"}`,
                  testo: "Meta ha rifiutato il collegamento (token scaduto o password cambiata). I lead di questa azienda restano in attesa finché non ricollega Facebook.",
                  url: "/admin/aziende",
                });
              } catch (e) {
                console.warn("meta-process-leads: avviso collegamento scaduto non inviato:", e);
              }
            }
          }
          await adminClient
            .from("integration_webhook_events")
            .update({
              status: "pending",
              locked_by: null,
              locked_at: null,
            })
            .eq("id", event.id);

          failed++;
          continue;
        }

        const newFailCount = (event.fail_count || 0) + 1;
        const newStatus = newFailCount >= MAX_RETRIES ? "failed" : "pending";

        await adminClient
          .from("integration_webhook_events")
          .update({
            fail_count: newFailCount,
            last_fail_reason: message.slice(0, 500),
            status: newStatus,
            locked_by: null,
            locked_at: null,
          })
          .eq("id", event.id);

        failed++;
      }
    }

    // Update last_sync_at ONLY for integrations with successful processing
    for (const integId of successfulIntegrationIds) {
      await adminClient
        .from("integrations")
        .update({ last_sync_at: new Date().toISOString() })
        .eq("id", integId);
    }

    return jsonResponse({ processed, failed, total: events.length });
  } catch (error) {
    console.error("meta-process-leads error:", senzaToken(error));
    return errorResponse(senzaToken(error), 500);
  }
});

// ─── Denylist import lead (cache modulo, TTL 5 min) ──────────────────────────
// Pattern (sottostringa, case-insensitive) confrontati col nome campagna/adset/
// annuncio del lead. La gestisce il super admin dalla tabella
// meta_lead_import_denylist. Questi sono il FALLBACK (identici al seed della
// migrazione) usato se la lettura fallisce o la tabella è vuota: così non si
// regredisce mai al comportamento "importa tutto".
const LEAD_DENYLIST_FALLBACK = [
  "venditor",
  "recluta",
  "assumiam",
  "lavora con noi",
  "candidat",
  "selezione personale",
  "offerta di lavoro",
];
let leadDenylistCache: { patterns: string[]; at: number } | null = null;
async function getLeadDenylistPatterns(adminClient: any): Promise<string[]> {
  const now = Date.now();
  if (leadDenylistCache && now - leadDenylistCache.at < 5 * 60 * 1000) {
    return leadDenylistCache.patterns;
  }
  try {
    const { data, error } = await adminClient
      .from("meta_lead_import_denylist")
      .select("pattern")
      .eq("is_active", true);
    if (error) throw error;
    const patterns = (data ?? [])
      .map((r: { pattern: string | null }) => String(r.pattern ?? "").toLowerCase().trim())
      .filter(Boolean);
    const result = patterns.length > 0 ? patterns : LEAD_DENYLIST_FALLBACK;
    leadDenylistCache = { patterns: result, at: now };
    return result;
  } catch (e) {
    console.warn(
      "[meta-process-leads] denylist non letta, uso fallback:",
      e instanceof Error ? e.message : e,
    );
    return LEAD_DENYLIST_FALLBACK;
  }
}

async function processLeadEvent(adminClient: any, event: any): Promise<{ contactId: string; isNew: boolean; campaignName?: string; adName?: string; adsetName?: string; piattaforma?: string; createdTime?: string; arretrato?: boolean; giorniRitardo?: number; settore?: string | null; bloccato?: boolean } | null> {
  const { company_id, integration_id, payload } = event;
  // Due formati di payload convivono in coda:
  //  - WEBHOOK: { leadgen_id, form_id, page_id } → il lead va fetchato da Graph
  //  - BACKFILL: il lead GREZZO del Graph API ({ id, field_data, ... }) —
  //    è già completo, nessun refetch necessario.
  const isBackfillPayload = !payload.leadgen_id && !!payload.id && Array.isArray(payload.field_data);
  const leadgenId = payload.leadgen_id ?? (isBackfillPayload ? payload.id : undefined);
  const formId = payload.form_id;
  const processedAt = new Date();

  if (!leadgenId || !integration_id) {
    throw new Error("Missing leadgen_id or integration_id");
  }

  // Speed-to-lead: calcola secondi tra ricezione webhook e elaborazione
  const receivedAt = event.received_at ? new Date(event.received_at) : processedAt;
  const speedToLeadSeconds = Math.round((processedAt.getTime() - receivedAt.getTime()) / 1000);

  const { data: creds } = await adminClient
    .from("integration_credentials")
    .select("access_token_encrypted, meta_page_tokens")
    .eq("integration_id", integration_id)
    .single();

  if (!creds) throw new Error("No credentials found for integration");

  const encKey = getEncryptionKey();

  // Page Access Token della pagina del lead (più permessi, richiesto per le
  // pagine in BM), altrimenti lo User Access Token. Serve anche ai lead da
  // backfill, per chiedere la piattaforma.
  const apiVersion = Deno.env.get("META_API_VERSION") || "v21.0";
  const tokenDelLead = async (): Promise<string> => {
    const pageId = payload.page_id ? String(payload.page_id) : null;
    const pageTokens = (creds as any).meta_page_tokens as Record<string, string> | null;
    if (pageId && pageTokens?.[pageId]) return await decrypt(pageTokens[pageId], encKey);
    return await decrypt(creds.access_token_encrypted, encKey);
  };

  // Gestione lead di test (iniettati da send-test-lead, senza chiamata a Meta)
  let lead: any;
  if (payload.is_test && payload._test_field_data) {
    lead = {
      id: leadgenId,
      form_id: formId,
      created_time: payload.created_time || new Date().toISOString(),
      field_data: payload._test_field_data,
      campaign_name: "TEST",
      ad_name: "TEST",
    };
  } else if (isBackfillPayload) {
    // Evento da backfill: il payload È il lead completo del Graph API.
    // Rifetcharlo fallirebbe pure (i backfill possono includere lead più
    // vecchi di 90 giorni non più leggibili singolarmente).
    lead = payload;
  } else {
    const accessToken = await tokenDelLead();
    const leadRes = await fetch(
      `https://graph.facebook.com/${apiVersion}/${leadgenId}?fields=id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id&access_token=${accessToken}`
    );
    lead = await leadRes.json();

    if (lead.error) {
      const code = lead.error.code;
      if (code === 190 || code === 10 || code === 200) {
        throw new MetaAuthError(code, `Meta API auth error (${code}): ${lead.error.message}`);
      }
      throw new Error(`Meta API error: ${lead.error.message}`);
    }
  }

  // Facebook o Instagram: richiesta a parte, così un campo rifiutato da Meta
  // non ferma l'ingresso del lead. I lead di test non la chiedono.
  let piattaforma: string | null = null;
  if (!payload.is_test) {
    try {
      piattaforma = await piattaformaDelLead(String(lead.id || leadgenId), await tokenDelLead(), apiVersion);
    } catch {
      piattaforma = null;
    }
  }

  // ─── Denylist import lead (gestibile dall'admin) ───────────────────────────
  // Un lead la cui campagna / adset / annuncio contiene un pattern in denylist
  // NON entra nel CRM clienti. Nata per le campagne di RECLUTAMENTO venditori
  // (candidati, non clienti) che inquinavano il CRM e svegliavano le automazioni
  // commerciali. Il super admin la gestisce da
  // /admin/impostazioni/meta-lead-esclusioni (tabella meta_lead_import_denylist);
  // se vuota/irraggiungibile vale il fallback in getLeadDenylistPatterns.
  // L'evento viene comunque marcato "processed" dal chiamante → niente retry.
  const testoCampagnaMeta = [lead.campaign_name, lead.adset_name, lead.ad_name]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (testoCampagnaMeta) {
    const denylist = await getLeadDenylistPatterns(adminClient);
    const hit = denylist.find((p) => testoCampagnaMeta.includes(p));
    if (hit) {
      console.log(
        `[meta-process-leads] SKIP lead in denylist (pattern="${hit}") — company=${company_id} campagna="${lead.campaign_name ?? ""}" adset="${lead.adset_name ?? ""}"`,
      );
      return null; // evento gestito: nessun contatto creato, nessun retry
    }
  }

  const actualFormId = lead.form_id || formId;

  // OPT-IN (19/10/2026, richiesta founder): dal WEBHOOK si importano i lead SOLO
  // dai moduli che l'azienda ha attivato esplicitamente (una riga meta_lead_forms
  // con status='active'). Un modulo nuovo / mai attivato NON porta dentro lead da
  // solo: va attivato in Marketing → Moduli Facebook. I lead che arrivano dal
  // BACKFILL hanno già passato decidiModulo (compreso il recupero MANUALE, che su
  // richiesta esplicita legge anche i moduli non attivati): quelli non si
  // ri-filtrano qui, altrimenti il recupero manuale non importerebbe nulla.
  if (!isBackfillPayload) {
    const { data: formCfg } = await adminClient
      .from("meta_lead_forms")
      .select("status")
      .eq("company_id", company_id)
      .eq("form_id", actualFormId)
      .maybeSingle();
    if (!formCfg || formCfg.status !== "active") {
      console.log(
        `[meta-process-leads] SKIP lead webhook da modulo non attivato (form_id=${actualFormId}) — company=${company_id}`,
      );
      return null; // evento gestito: nessun contatto, nessun retry
    }
  }

  const { data: mapping } = await adminClient
    .from("integration_field_mappings")
    .select("*")
    .eq("company_id", company_id)
    .eq("integration_id", integration_id)
    .eq("form_id", actualFormId)
    .maybeSingle();

  const fieldData: Record<string, string> = {};
  for (const field of lead.field_data || []) {
    fieldData[field.name] = Array.isArray(field.values) ? field.values[0] : field.values;
  }

  const rules = mapping?.rules || {};
  const fieldMap: Record<string, string> = rules.field_map || {};
  const defaultValues: Record<string, string> = rules.default_values || {};

  const mappedData: Record<string, string> = {};
  // Valori destinati ai campi personalizzati del CRM: la mappatura del wizard
  // usa chiavi "custom_<field_id>" (marketing_custom_fields) → finiscono in
  // marketing_contact_field_values, non su colonne del contatto.
  const customValues: Record<string, string> = {};
  for (const [metaKey, crmKey] of Object.entries(fieldMap)) {
    const v = fieldData[metaKey];
    if (v === undefined) continue;
    if (crmKey.startsWith("custom_")) {
      customValues[crmKey.slice(7)] = v;
    } else {
      mappedData[crmKey] = v;
    }
  }

  {
    // Fallback SEMPRE attivo per i campi standard ancora vuoti: la mappatura
    // esplicita può coprire solo alcuni campi (o puntare a campi custom) —
    // nome/email/telefono non devono andare persi in nessun caso.
    const pick = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        if (fieldData[k] !== undefined && fieldData[k] !== "") return fieldData[k];
      }
      return undefined;
    };
    // «name» è il campo nome dei moduli Meta più vecchi (Il Bagno Group, 15/09/2026):
    // senza, il contatto nasceva «Lead».
    const fullName = pick("full_name", "name");
    const fName = pick("first_name");
    const lName = pick("last_name");
    const mail = pick("email");
    const tel = pick("phone_number", "phone");
    const cityV = pick("city");
    const addr = pick("street_address", "address");
    const zip = pick("zip_code", "post_code", "postal_code", "zip");
    const prov = pick("province", "state", "region");
    const comp = pick("company_name", "company");
    if (fullName && !mappedData.full_name) mappedData.full_name = fullName;
    if (fName && !mappedData.first_name) mappedData.first_name = fName;
    if (lName && !mappedData.last_name) mappedData.last_name = lName;
    if (mail && !mappedData.email) mappedData.email = mail;
    if (tel && !mappedData.phone) mappedData.phone = tel;
    if (cityV && !mappedData.city) mappedData.city = cityV;
    if (addr && !mappedData.address) mappedData.address = addr;
    if (zip && !mappedData.postal_code) mappedData.postal_code = zip;
    if (prov && !mappedData.province) mappedData.province = prov;
    if (comp && !mappedData.company_name) mappedData.company_name = comp;

    // Secondo passaggio: le domande custom dei form italiani arrivano sluggate
    // da Meta ("nome_e_cognome", "numero_di_telefono", "e-mail", "città") e
    // sfuggono alle chiavi standard qui sopra → match per pattern sulla chiave
    // normalizzata (minuscole, senza accenti né simboli).
    const norm = (s: string) =>
      s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_");
    const pickLike = (test: (k: string) => boolean): string | undefined => {
      for (const [k, v] of Object.entries(fieldData)) {
        if (v !== undefined && v !== "" && test(norm(k))) return v;
      }
      return undefined;
    };
    if (!mappedData.email) {
      const v = pickLike((k) => k.includes("mail"));
      if (v) mappedData.email = v;
    }
    if (!mappedData.phone) {
      const v = pickLike((k) => k.includes("telefono") || k.includes("phone") || k.includes("cellulare") || k.includes("whatsapp"));
      if (v) mappedData.phone = v;
    }
    if (!mappedData.full_name && !mappedData.first_name) {
      const v = pickLike((k) => k.includes("nome_e_cognome") || k.includes("nome_completo") || k.includes("nominativo") || k.includes("full_name"));
      if (v) {
        mappedData.full_name = v;
      } else {
        const cognome = pickLike((k) => k.includes("cognome"));
        const nome = pickLike((k) => k.includes("nome") && !k.includes("cognome"));
        if (nome) mappedData.first_name = nome;
        if (cognome) mappedData.last_name = cognome;
      }
    }
    if (!mappedData.city) {
      const v = pickLike((k) => k === "citta" || k.includes("city") || k === "comune");
      if (v) mappedData.city = v;
    }
    if (!mappedData.address) {
      const v = pickLike((k) => k.includes("indirizzo") || k.includes("address"));
      if (v) mappedData.address = v;
    }
    if (!mappedData.postal_code) {
      const v = pickLike((k) => k === "cap" || k.includes("codice_postale") || k.includes("postal") || k.includes("zip"));
      if (v) mappedData.postal_code = v;
    }
    if (!mappedData.province) {
      const v = pickLike((k) => k.includes("provincia") || k.includes("province"));
      if (v) mappedData.province = v;
    }
  }

  let firstName = mappedData.first_name || defaultValues.first_name || "";
  let lastName = mappedData.last_name || defaultValues.last_name || "";

  if (!firstName && !lastName && mappedData.full_name) {
    const parts = mappedData.full_name.trim().split(/\s+/);
    firstName = parts[0] || "";
    lastName = parts.slice(1).join(" ") || "";
  }

  const email = (mappedData.email || defaultValues.email || "").toLowerCase().trim();
  const phone = normalizePhone(mappedData.phone || defaultValues.phone || "");
  const city = mappedData.city || defaultValues.city || null;
  const address = mappedData.address || defaultValues.address || null;
  const postalCode = mappedData.postal_code || defaultValues.postal_code || null;
  const province = mappedData.province || defaultValues.province || null;
  const companyName = mappedData.company_name || defaultValues.company_name || null;

  // ── Consenso a essere ricontattati ──────────────────────────────────────
  // I moduli Lead Ads italiani mettono quasi sempre una domanda di consenso
  // ("Acconsenti a essere ricontattato?", "Autorizzo il trattamento…"), ma NON
  // e' un campo standard di Meta: arriva in field_data come domanda custom col
  // nome che ha scelto chi ha creato il modulo. Qui la si riconosce dal nome e
  // si legge la risposta.
  //
  // Se il modulo NON chiede nulla si lascia NULL: "non lo so" e' diverso da
  // "ha detto no", e inventare un si' qui significherebbe autorizzare telefonate
  // che nessuno ha autorizzato. Un lead senza consenso resta lavorabile a mano,
  // solo il richiamo vocale automatico lo salta.
  const consensoMeta: boolean | null = (() => {
    // Un lead di prova non autorizza nessuno a telefonare: dietro non c'è una persona.
    if (payload.is_test) return null;
    const chiaviConsenso = ["consens", "privacy", "marketing", "accett", "autorizz", "ricontatt", "trattamento", "gdpr"];
    for (const [chiave, valore] of Object.entries(fieldData)) {
      const k = chiave.toLowerCase();
      if (!chiaviConsenso.some((c) => k.includes(c))) continue;
      const v = String(valore ?? "").trim().toLowerCase();
      if (!v) continue;
      if (["si", "sì", "yes", "true", "1", "acconsento", "accetto", "autorizzo", "d'accordo"].includes(v)) return true;
      if (["no", "false", "0", "non acconsento", "nego"].includes(v)) return false;
      // Risposta libera: qualsiasi cosa che inizi per "s" (si/sì/sono d'accordo)
      // vale si', il resto resta indeterminato.
      if (v.startsWith("s")) return true;
      if (v.startsWith("n")) return false;
    }
    return null;
  })();

  // Default email_or_phone: i Lead Ads italiani spesso non hanno email (solo
  // telefono) → con "email" puro quei lead non venivano mai deduplicati.
  const dedupePolicy = rules.dedupe_policy || "email_or_phone";
  const updatePolicy = rules.update_policy || "upsert";

  // Mai un contatto nel cestino: il lead lo aggiornerebbe restando invisibile a tutti.
  let existingContact = null;
  if (dedupePolicy === "email" && email) {
    const { data } = await adminClient
      .from("marketing_contacts")
      .select("id")
      .eq("company_id", company_id)
      .is("deleted_at", null)
      .eq("email", email)
      .limit(1);
    existingContact = data?.[0] || null;
  } else if (dedupePolicy === "phone" && phone) {
    const { data } = await adminClient
      .from("marketing_contacts")
      .select("id")
      .eq("company_id", company_id)
      .is("deleted_at", null)
      .eq("phone", phone)
      .limit(1);
    existingContact = data?.[0] || null;
  } else if (dedupePolicy === "email_or_phone") {
    if (email) {
      const { data } = await adminClient
        .from("marketing_contacts")
        .select("id")
        .eq("company_id", company_id)
        .is("deleted_at", null)
        .eq("email", email)
        .limit(1);
      existingContact = data?.[0] || null;
    }
    if (!existingContact && phone) {
      const { data } = await adminClient
        .from("marketing_contacts")
        .select("id")
        .eq("company_id", company_id)
        .is("deleted_at", null)
        .eq("phone", phone)
        .limit(1);
      existingContact = data?.[0] || null;
    }
  }

  const source = `Meta Lead Ads`;
  const tags = rules.tags_to_apply || [];
  const pipelineSettings = rules.pipeline_settings || {};
  // Se la mappatura punta una domanda al campo Note, il testo mappato precede
  // il riepilogo automatico delle risposte del modulo.
  const notes = [mappedData.notes, buildNotesFromFieldData(fieldData, lead)]
    .filter(Boolean)
    .join("\n\n");

  let contactId: string;

  if (existingContact && updatePolicy !== "create_only") {
    const updateData: Record<string, any> = {};
    if (updatePolicy === "overwrite_non_empty" || updatePolicy === "upsert") {
      if (firstName) updateData.first_name = firstName;
      if (lastName) updateData.last_name = lastName;
      if (phone) updateData.phone = phone;
      if (city) updateData.city = city;
      if (address) updateData.address = address;
      if (postalCode) updateData.postal_code = postalCode;
      if (province) updateData.province = province;
      if (companyName) updateData.company_name = companyName;
      // Always update attribution fields from Meta (most recent lead wins)
      updateData.attr_source = "facebook";
      updateData.attr_medium = "paid_social";
      if (lead.campaign_name) updateData.attr_campaign = lead.campaign_name;
      if (lead.ad_name) updateData.attr_content = lead.ad_name;
      if (lead.campaign_id) updateData.source_campaign_id = lead.campaign_id;
      if (lead.campaign_id) updateData.meta_campaign_id = lead.campaign_id;
      if (lead.adset_id) updateData.meta_adset_id = lead.adset_id;
      if (lead.ad_id) updateData.meta_ad_id = lead.ad_id;
      if (lead.id) updateData.meta_lead_id = lead.id;
      if (piattaforma) updateData.meta_platform = piattaforma;
      // Solo se il modulo ha davvero chiesto: un modulo senza domanda di
      // consenso non deve cancellare un si' raccolto altrove.
      if (consensoMeta !== null) {
        updateData.marketing_consent = consensoMeta;
        updateData.marketing_consent_at = new Date().toISOString();
        updateData.marketing_consent_source = `Facebook Lead Ads — modulo ${actualFormId}`;
      }
    }
    updateData.updated_at = new Date().toISOString();

    await adminClient
      .from("marketing_contacts")
      .update(updateData)
      .eq("id", existingContact.id);

    contactId = existingContact.id;
  } else if (!existingContact) {
    const { data: newContact, error: contactErr } = await adminClient
      .from("marketing_contacts")
      .insert({
        company_id,
        first_name: firstName || "Lead",
        last_name: lastName || "",
        email: email || null,
        phone: phone || null,
        city: city,
        address: address,
        postal_code: postalCode,
        province: province,
        company_name: companyName,
        source,
        notes,
        tags,
        assigned_to: pipelineSettings.owner_user_id || null,
        source_campaign_id: lead.campaign_id || lead.campaign_name || null,
        // Attribution fields from Meta Ads
        attr_source: "facebook",
        attr_medium: "paid_social",
        attr_campaign: lead.campaign_name || null,
        attr_content: lead.ad_name || null,
        meta_campaign_id: lead.campaign_id || null,
        meta_adset_id: lead.adset_id || null,
        meta_ad_id: lead.ad_id || null,
        meta_lead_id: lead.id || leadgenId,
        meta_platform: piattaforma,
        marketing_consent: consensoMeta,
        marketing_consent_at: consensoMeta === null ? null : new Date().toISOString(),
        marketing_consent_source: consensoMeta === null ? null : `Facebook Lead Ads — modulo ${actualFormId}`,
      })
      .select("id")
      .single();

    if (contactErr) throw new Error(`Failed to create contact: ${contactErr.message}`);
    contactId = newContact.id;
  } else {
    contactId = existingContact.id;
  }

  // Il settore dichiarato nel modulo (19/09/2026): se l'azienda ha un campo
  // «Settore» e la mappatura non lo riempie già, ci va la risposta — qualunque
  // sia la formulazione della domanda. Senza campo resta nelle note.
  const settore = settoreDaRisposte(fieldData);
  if (settore) {
    try {
      const { data: campi } = await adminClient
        .from("marketing_custom_fields")
        .select("id, name")
        .eq("company_id", company_id)
        .ilike("name", "%settore%");
      const idCampo = campoSettore((campi ?? []) as Array<{ id: string; name: string | null }>);
      if (idCampo && customValues[idCampo] === undefined) customValues[idCampo] = settore;
    } catch (e) {
      console.warn("meta-process-leads: campo Settore non letto:", e instanceof Error ? e.message : e);
    }
  }

  // Campi personalizzati mappati (chiavi "custom_<field_id>" nel wizard):
  // vanno in marketing_contact_field_values, la tabella letta dal CRM.
  const customEntries = Object.entries(customValues).filter(([fieldId]) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fieldId),
  );
  if (customEntries.length > 0) {
    const { error: cfvErr } = await adminClient
      .from("marketing_contact_field_values")
      .upsert(
        customEntries.map(([fieldId, value]) => ({
          contact_id: contactId,
          field_id: fieldId,
          value,
        })),
        { onConflict: "contact_id,field_id" },
      );
    if (cfvErr) {
      // Non bloccare il lead per un campo custom: contatto già creato.
      console.warn(`meta-process-leads: campi personalizzati non salvati per ${contactId}:`, cfvErr.message);
    }
  }

  // Il lead è stato compilato giorni fa e recuperato solo ora? Si scrive in
  // chiaro sull'opportunità, cosi' il commerciale non richiama pensando che
  // sia di oggi.
  const arretrato = isLeadArretrato(lead.created_time);

  // ─── Rientro dopo una chiusura (impostazione dell'integrazione Meta) ─────────
  // Chi ha la richiesta persa o abbandonata e ricompila il modulo non deve far
  // perdere tempo al team (Giulietta Baso, Green Energy, 01/10/2026). Il contatto
  // resta aggiornato qui sopra; se la regola dice «blocca» non si apre nessuna
  // opportunità e il chiamante non fa partire automazioni. Vedi _shared/rientroLead.ts.
  let rientro: ReturnType<typeof decidiRientro> = { azione: "normale", giorniDallaChiusura: null, motivo: "regola spenta" };
  try {
    const { data: impostazioni } = await adminClient
      .from("integrations")
      .select("rientro_lead_modo, rientro_lead_giorni")
      .eq("id", integration_id)
      .maybeSingle();
    if (impostazioni && impostazioni.rientro_lead_modo && impostazioni.rientro_lead_modo !== "off") {
      const { data: opp } = await adminClient
        .from("marketing_opportunities")
        .select("id, status, lost_at, stage_changed_at, updated_at")
        .eq("company_id", company_id)
        .eq("contact_id", contactId)
        .is("deleted_at", null)
        .in("status", ["open", "lost", "abandoned"])
        .order("updated_at", { ascending: false })
        .limit(50);
      const righe = (opp ?? []) as Array<{ id: string; status: string; lost_at: string | null; stage_changed_at: string | null; updated_at: string | null }>;
      const chiusure: ChiusuraPassata[] = righe
        .filter((o) => o.status !== "open")
        .map((o) => ({ status: o.status, chiusaIl: o.lost_at ?? o.stage_changed_at ?? o.updated_at }));
      rientro = decidiRientro({
        modo: impostazioni.rientro_lead_modo,
        giorni: impostazioni.rientro_lead_giorni,
        chiusure,
        aperte: righe.filter((o) => o.status === "open").length,
      });
      if (rientro.azione !== "normale") {
        const ultima = righe.find((o) => o.status !== "open");
        await adminClient.from("marketing_contact_notes").insert({
          company_id,
          contact_id: contactId,
          opportunity_id: ultima?.id ?? null,
          content: notaRientro(rientro, lead.campaign_name),
          created_by: null,
        });
      }
    }
  } catch (e) {
    // La regola non deve mai far perdere un lead: se non si legge, vale il comportamento di sempre.
    console.warn("[meta-process-leads] regola rientro non applicata:", e instanceof Error ? e.message : e);
    rientro = { azione: "normale", giorniDallaChiusura: null, motivo: "errore" };
  }

  let opportunitaId: string | null = null;
  let opportunitaErrore: string | null = null;
  if (rientro.azione !== "blocca" && pipelineSettings.pipeline_id && pipelineSettings.stage_id) {
    const { data: existingOpp } = await adminClient
      .from("marketing_opportunities")
      .select("id")
      .eq("company_id", company_id)
      .eq("contact_id", contactId)
      .eq("source", `meta_lead_${leadgenId}`)
      .limit(1);

    if (!existingOpp || existingOpp.length === 0) {
      const { data: nuovaOpp, error: oppErr } = await adminClient.from("marketing_opportunities").insert({
        company_id,
        contact_id: contactId,
        pipeline_id: pipelineSettings.pipeline_id,
        stage_id: pipelineSettings.stage_id,
        name: `Lead Ads - ${firstName} ${lastName}`.trim(),
        value: 0,
        status: "open",
        source: `meta_lead_${leadgenId}`,
        notes: arretrato ? notaArretrato(lead.created_time) : null,
        tags: [...(arretrato ? ["lead-recuperato"] : []), ...(rientro.azione === "segnala" ? ["rientro-dopo-chiusura"] : [])],
        assigned_to: pipelineSettings.owner_user_id || null,
        meta_campaign_id: lead.campaign_id || null,
        meta_adset_id: lead.adset_id || null,
        meta_ad_id: lead.ad_id || null,
        meta_lead_id: lead.id || leadgenId,
      }).select("id").maybeSingle();
      // Il contatto c'è già: non si ferma il lead, ma l'opportunità mancata resta scritta.
      opportunitaId = nuovaOpp?.id ?? null;
      if (oppErr) {
        opportunitaErrore = oppErr.message;
        console.error(`[meta-process-leads] opportunità non creata per il contatto ${contactId}:`, oppErr.message);
      }
    } else {
      opportunitaId = existingOpp[0].id;
    }
  }

  await adminClient.from("integration_audit_log").insert({
    company_id,
    actor_user_id: null,
    action: "lead_imported",
    entity_type: "marketing_contact",
    entity_id: contactId,
    metadata: {
      leadgen_id: leadgenId,
      form_id: actualFormId,
      campaign_id: lead.campaign_id || null,
      campaign_name: lead.campaign_name || null,
      adset_id: lead.adset_id || null,
      adset_name: lead.adset_name || null,
      ad_id: lead.ad_id || null,
      ad_name: lead.ad_name || null,
      dedupe: existingContact ? "updated" : "created",
      rientro: rientro.azione === "normale" ? null : { azione: rientro.azione, motivo: rientro.motivo },
      speed_to_lead_seconds: speedToLeadSeconds,
      is_test: payload.is_test || false,
      opportunity_id: opportunitaId,
      opportunity_error: opportunitaErrore,
    },
  });

  // Notifica in-app all'agente assegnato (solo per nuovi lead non di test)
  const assignedTo = pipelineSettings.owner_user_id || null;
  if (assignedTo && !existingContact && !payload.is_test) {
    const contactName = [
      firstName || "Lead",
      lastName || "",
    ].join(" ").trim();
    const campaignLabel = lead.campaign_name ? ` · ${lead.campaign_name}` : "";
    const siteUrl = Deno.env.get("SITE_URL") || "https://app.ediliziaincloud.com";

    await adminClient.from("notifications").insert({
      company_id,
      user_id: assignedTo,
      type: "meta_lead_assigned",
      title: `Nuovo lead da Meta${campaignLabel}`,
      body: `${contactName} è stato assegnato a te tramite Lead Ads.`,
      entity_type: "marketing_contact",
      entity_id: contactId,
      action_url: `${siteUrl}/azienda/marketing/contatti/${contactId}`,
    });
  }

  return {
    contactId,
    isNew: !existingContact,
    campaignName: lead.campaign_name || undefined,
    adName: lead.ad_name || undefined,
    adsetName: lead.adset_name || undefined,
    piattaforma: piattaforma || undefined,
    createdTime: lead.created_time || undefined,
    arretrato,
    giorniRitardo: arretrato ? Math.floor((Date.now() - new Date(String(lead.created_time)).getTime()) / 86_400_000) : 0,
    settore,
    bloccato: rientro.azione === "blocca",
  };
}

function normalizePhone(phone: string): string {
  if (!phone) return "";
  let normalized = phone.replace(/[^\d+]/g, "");

  // Converti 00XX → +XX
  if (normalized.startsWith("00")) {
    normalized = "+" + normalized.slice(2);
  }

  // Numero mobile italiano senza prefisso (3xx xxxxxxx/xx)
  if (/^3\d{8,9}$/.test(normalized)) {
    return "+39" + normalized;
  }

  // Numero fisso italiano senza prefisso (0xx xxxxxxx)
  if (/^0\d{6,10}$/.test(normalized)) {
    return "+39" + normalized;
  }

  // Già internazionale con +
  if (normalized.startsWith("+")) {
    return normalized;
  }

  // Numero a 10 cifre italiano (mobile 3xx o fisso 0xx) senza +39
  if (/^\d{10}$/.test(normalized) && /^[03]/.test(normalized)) {
    return "+39" + normalized;
  }

  return normalized;
}

function buildNotesFromFieldData(fieldData: Record<string, string>, lead: any): string {
  const lines: string[] = [];
  lines.push(`--- Lead Ads Import ---`);
  if (lead.campaign_name) lines.push(`Campagna: ${lead.campaign_name}`);
  if (lead.ad_name) lines.push(`Annuncio: ${lead.ad_name}`);
  if (lead.adset_name) lines.push(`Adset: ${lead.adset_name}`);
  lines.push(`Data: ${lead.created_time || new Date().toISOString()}`);
  lines.push("");
  for (const [key, value] of Object.entries(fieldData)) {
    lines.push(`${key}: ${value}`);
  }
  return lines.join("\n");
}
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
