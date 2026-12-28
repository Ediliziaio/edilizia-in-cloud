import { PREFISSO_LEAD_DI_PROVA } from "../_shared/leadDiProva.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decrypt, getEncryptionKey } from "../_shared/encryption.ts";
import { verificaScollegamento } from "../_shared/verificaScollegamento.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { inviaMessaggioSocial, iscriviPaginaMeta, messaggiSocialAttivi } from "../_shared/socialMessaggiMeta.ts";
import { sincronizzaStatisticheSocial } from "../_shared/statisticheSocialMeta.ts";
import { senzaToken } from "../_shared/senzaToken.ts";

const apiVersion = Deno.env.get("META_API_VERSION") || "v21.0";

/** Meta scrive gli account a volte come `act_123`, a volte come `123`. */
const normalizzaAct = (id: string) => (String(id).startsWith("act_") ? String(id) : `act_${id}`);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const token = authHeader.replace("Bearer ", "");
    const { data: { user: authUser }, error: claimsError } = await supabase.auth.getUser(token);
    if (claimsError || !authUser) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const { action, company_id, integration_id, page_asset_id, form_id } = body;

    // Le risposte su Instagram/Messenger partono dalla casella Conversazioni,
    // che non conosce l'integrazione: la pagina si ricava dalla persona.
    const rispostaSocial = action === "invia-messaggio-social";
    if (!company_id || (!integration_id && !rispostaSocial)) {
      return new Response(JSON.stringify({ error: "company_id and integration_id required" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // SEC FIX — SEC-CRITICAL: valida che l'utente autenticato appartenga
    // effettivamente a company_id richiesto. Prima il body.company_id era
    // user-controlled e permetteva cross-tenant read dei token Meta.
    // Accetta super_admin come bypass (cross-company per supporto).
    const [profileRes, rolesRes] = await Promise.all([
      adminClient
        .from("profiles")
        .select("company_id")
        .eq("id", authUser.id)
        .maybeSingle(),
      adminClient
        .from("user_roles")
        .select("role")
        .eq("user_id", authUser.id),
    ]);
    const userCompanyId = profileRes.data?.company_id ?? null;
    const isSuperAdmin = (rolesRes.data ?? []).some((r) => r.role === "super_admin");
    if (!isSuperAdmin && userCompanyId !== company_id) {
      console.error(
        `meta-api-proxy: tenant mismatch — user=${authUser.id} profile.company=${userCompanyId} requested=${company_id}`,
      );
      return new Response(
        JSON.stringify({ error: "Forbidden — tenant mismatch" }),
        {
          status: 403,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        },
      );
    }

    if (rispostaSocial) {
      const { contact_id, piattaforma, testo } = body;
      if (!contact_id || (piattaforma !== "instagram" && piattaforma !== "messenger")) {
        return new Response(JSON.stringify({ ok: false, error: "contact_id e piattaforma (instagram|messenger) richiesti" }), {
          status: 400,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      const esito = await inviaMessaggioSocial(
        adminClient,
        { companyId: company_id, contactId: contact_id, piattaforma, testo: String(testo ?? ""), userId: authUser.id },
        { decrypt, encKey: getEncryptionKey(), apiVersion },
      );
      // 200 anche sul rifiuto: il composer mostra il motivo (finestra 24 ore,
      // pagina scollegata…), che con un 4xx supabase-js non lascerebbe leggere.
      return new Response(JSON.stringify(esito.ok ? esito : { ok: false, error: esito.errore }), {
        status: 200,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Verifica anche che integration_id appartenga a questa company (prevenire
    // escalation: utente conosce integration_id di altra company).
    const { data: integRow } = await adminClient
      .from("integrations")
      .select("id, company_id, provider")
      .eq("id", integration_id)
      .maybeSingle();
    if (!integRow || (integRow.company_id !== company_id && !isSuperAdmin)) {
      return new Response(
        JSON.stringify({ error: "Integration not found or not owned by company" }),
        {
          status: 404,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        },
      );
    }

    // ────────────────────────────────────────────────────────────
    // RATE LIMITING — Meta Graph API: max 200 chiamate/ora/user
    // Teniamo soglia a 180 per avere margine e evitare 429
    // ────────────────────────────────────────────────────────────
    const META_HOURLY_LIMIT = 180;
    const hourStart = new Date();
    hourStart.setMinutes(0, 0, 0);
    const hourStartIso = hourStart.toISOString();
    const hourEndIso = new Date(hourStart.getTime() + 3600_000).toISOString();
    try {
      // upsert counter corrente (insert o increment)
      const { data: rateRow } = await adminClient
        .from("meta_api_rate_limit")
        .select("id, call_count, last_429_at")
        .eq("company_id", company_id)
        .eq("window_start", hourStartIso)
        .maybeSingle();

      const currentCount = rateRow?.call_count ?? 0;
      if (currentCount >= META_HOURLY_LIMIT) {
        const retryAfter = Math.ceil((hourStart.getTime() + 3600_000 - Date.now()) / 1000);
        return new Response(
          JSON.stringify({
            error: "Rate limit reached — retry later",
            retry_after_seconds: retryAfter,
            calls_this_hour: currentCount,
            limit: META_HOURLY_LIMIT,
          }),
          {
            status: 429,
            headers: {
              ...getCorsHeaders(req),
              "Content-Type": "application/json",
              "Retry-After": String(retryAfter),
            },
          },
        );
      }
      // Incrementa contatore (best-effort, no bloccante)
      if (rateRow) {
        await adminClient
          .from("meta_api_rate_limit")
          .update({ call_count: currentCount + 1, updated_at: new Date().toISOString() })
          .eq("id", rateRow.id);
      } else {
        await adminClient.from("meta_api_rate_limit").insert({
          company_id,
          integration_id,
          window_start: hourStartIso,
          window_end: hourEndIso,
          call_count: 1,
        });
      }
    } catch (rateErr) {
      // Non bloccare la request se il rate limit check fallisce (fail-open)
      console.warn("Rate limit check failed (fail-open):", (rateErr as Error).message);
    }

    // Get access token and page tokens
    const { data: creds } = await adminClient
      .from("integration_credentials")
      .select("access_token_encrypted, meta_user_id, meta_page_tokens")
      .eq("integration_id", integration_id)
      .single();

    if (!creds) {
      return new Response(JSON.stringify({ error: "No credentials found" }), {
        status: 404,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const encKey = getEncryptionKey();
    const accessToken = await decrypt(creds.access_token_encrypted, encKey);

    let result: any;

    // ISOLAMENTO MULTI-TENANT degli account pubblicitari. Il token è spesso
    // quello di un utente Meta "agenzia": /me/adaccounts restituisce gli
    // account di TUTTI i suoi clienti. Un'azienda vede e interroga solo gli
    // account che ha scelto (meta_assets.selected) — l'id in arrivo dal
    // browser non basta, altrimenti basta cambiarlo per leggere un altro cliente.
    const accountiScelti = async (): Promise<Set<string>> => {
      const { data } = await adminClient
        .from("meta_assets")
        .select("asset_id")
        .eq("integration_id", integration_id)
        .eq("company_id", company_id)
        .eq("asset_type", "ad_account")
        .eq("selected", true);
      return new Set((data ?? []).map((r: { asset_id: string }) => normalizzaAct(r.asset_id)));
    };
    const accountNonAutorizzato = () =>
      new Response(JSON.stringify({ error: "Account pubblicitario non collegato a questa azienda" }), {
        status: 403,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });

    // Graph pagina TUTTO: senza seguire "paging.next" si vede solo il primo
    // blocco e il resto sembra non esistere.
    const tuttePagine = async (url: string, giriMax = 40) => {
      const righe: any[] = [];
      let errore: string | null = null;
      let prossima: string | null = url;
      for (let giro = 0; prossima && giro < giriMax; giro++) {
        const r = await fetchWithRetry(prossima);
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) { errore = String(j.error?.message ?? `HTTP ${r.status}`); break; }
        righe.push(...(j.data ?? []));
        prossima = j.paging?.next ?? null;
      }
      return { righe, errore };
    };

    switch (action) {
      case "get-assets": {
        const pagine = await tuttePagine(
          `https://graph.facebook.com/${apiVersion}/me/accounts?fields=id,name,instagram_business_account{id,name,username}&limit=100&access_token=${accessToken}`
        );
        const pagesData = { data: pagine.righe, error: pagine.errore };
        
        const { data: dbAssets } = await adminClient
          .from("meta_assets")
          .select("*")
          .eq("integration_id", integration_id)
          .eq("company_id", company_id);

        result = {
          pages: pagesData.data || [],
          db_assets: dbAssets || [],
          errore: pagine.errore,
        };
        break;
      }

      case "get-forms": {
        if (!page_asset_id) {
          return new Response(JSON.stringify({ error: "page_asset_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const { data: pageAsset } = await adminClient
          .from("meta_assets")
          .select("*")
          .eq("id", page_asset_id)
          .eq("company_id", company_id)
          .eq("integration_id", integration_id)
          .single();

        if (!pageAsset) {
          return new Response(JSON.stringify({ error: "Page asset not found" }), {
            status: 404,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        // Get page access token from credentials (secure storage), not from meta_assets
        const pageTokens = (creds as any).meta_page_tokens || {};
        const pageAccessToken = pageTokens[pageAsset.asset_id]
          ? await decrypt(pageTokens[pageAsset.asset_id], encKey)
          : accessToken;

        // Meta ne restituisce 25 per volta e li ordina dal piu' recente: senza
        // seguire le pagine, di una pagina con anni di campagne si vedevano solo
        // gli ultimi 25 e i moduli vecchi risultavano spariti. Su BeMade e' il
        // motivo per cui un modulo del 2024 non compariva.
        const moduli: unknown[] = [];
        let erroreModuli: string | null = null;
        let paginaModuli: string | null =
          `https://graph.facebook.com/${apiVersion}/${pageAsset.asset_id}/leadgen_forms` +
          `?fields=id,name,status,questions,created_time,leads_count&limit=100&access_token=${pageAccessToken}`;
        for (let giro = 0; paginaModuli && giro < 40; giro++) {
          const r = await fetchWithRetry(paginaModuli);
          const j = await r.json().catch(() => ({}));
          // Graph risponde 200 anche quando fallisce, con l'errore nel corpo:
          // senza questo controllo l'elenco tornava vuoto e sembrava che la
          // pagina non avesse moduli.
          if (!r.ok || j.error) {
            erroreModuli = String(j.error?.message ?? `HTTP ${r.status}`);
            break;
          }
          moduli.push(...(j.data ?? []));
          paginaModuli = j.paging?.next ?? null;
        }
        const formsData = { data: moduli, error: erroreModuli };

        const { data: dbForms } = await adminClient
          .from("meta_lead_forms")
          .select("*")
          .eq("integration_id", integration_id)
          .eq("company_id", company_id);

        result = {
          forms: formsData.data || [],
          db_forms: dbForms || [],
          totale: moduli.length,
          errore: erroreModuli,
        };
        break;
      }

      case "get-form-fields": {
        if (!form_id) {
          return new Response(JSON.stringify({ error: "form_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const formRes = await fetchWithRetry(
          `https://graph.facebook.com/${apiVersion}/${form_id}?fields=id,name,questions,status&access_token=${accessToken}`
        );
        const formData = await formRes.json();

        result = { form: formData };
        break;
      }

      case "get-lead": {
        const { lead_id } = body;
        if (!lead_id) {
          return new Response(JSON.stringify({ error: "lead_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const leadRes = await fetchWithRetry(
          `https://graph.facebook.com/${apiVersion}/${lead_id}?fields=id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id&access_token=${accessToken}`
        );
        const leadData = await leadRes.json();

        result = { lead: leadData };
        break;
      }

      case "backfill-leads": {
        const { form_id: bfFormId, mode, since_date } = body;
        // «Importare contatti» (can_view_marketing_contacts.5): i lead storici
        // diventano contatti CRM in blocco. Decide il database col token
        // dell'utente; senza la funzione (DB più vecchio) resta tutto come prima.
        const { data: importOk, error: importErr } = await supabase.rpc("authorization_crm_import_check", { _company: company_id });
        if ((importErr && importErr.code !== "PGRST202") || (!importErr && importOk !== true)) {
          return new Response(JSON.stringify({ error: "Non hai il permesso di importare contatti." }), {
            status: 403,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }
        if (!bfFormId) {
          return new Response(JSON.stringify({ error: "form_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        // Find the page asset that owns this form to get the correct page token
        const { data: formRecord } = await adminClient
          .from("meta_lead_forms")
          .select("page_asset_id")
          .eq("form_id", bfFormId)
          .eq("company_id", company_id)
          .eq("integration_id", integration_id)
          .single();

        const pageTokens = (creds as any).meta_page_tokens || {};
        let bfToken = accessToken;
        let bfPageId: string | null = null;
        if (formRecord?.page_asset_id) {
          const { data: pageAsset } = await adminClient
            .from("meta_assets")
            .select("asset_id")
            .eq("id", formRecord.page_asset_id)
            .eq("company_id", company_id)
            .eq("integration_id", integration_id)
            .single();
          if (pageAsset) {
            // page_id nel payload: serve al filtro pagina dei trigger automazione
            bfPageId = pageAsset.asset_id;
            if (pageTokens[pageAsset.asset_id]) {
              bfToken = await decrypt(pageTokens[pageAsset.asset_id], encKey);
            }
          }
        }

        let url = `https://graph.facebook.com/${apiVersion}/${bfFormId}/leads?fields=id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name&limit=50&access_token=${bfToken}`;
        if (mode === "since_date" && since_date) {
          const sinceTs = Math.floor(new Date(since_date).getTime() / 1000);
          url += `&filtering=[{"field":"time_created","operator":"GREATER_THAN","value":${sinceTs}}]`;
        }

        let imported = 0;
        let nextUrl: string | null = url;

        while (nextUrl) {
          const res = await fetchWithRetry(nextUrl);
          const data = await res.json();
          const leads = data.data || [];

          for (const lead of leads) {
            await adminClient
              .from("integration_webhook_events")
              .upsert({
                company_id,
                integration_id,
                provider: "meta",
                event_type: "leadgen",
                event_id: lead.id,
                // leadgen_id/form_id espliciti: il processore li usa senza
                // dover rifetchare il lead da Graph (formato canonico).
                payload: { ...lead, leadgen_id: lead.id, form_id: bfFormId, page_id: bfPageId },
                received_at: new Date().toISOString(),
                status: "pending",
                fail_count: 0,
              }, { onConflict: "company_id,provider,event_id" });
            imported++;
          }

          nextUrl = data.paging?.next || null;
        }

        await adminClient.from("integration_audit_log").insert({
          company_id,
          actor_user_id: authUser.id,
          action: "backfill_started",
          entity_type: "form",
          entity_id: bfFormId,
          metadata: { mode, since_date, imported },
        });

        result = { imported };
        break;
      }

      case "backfill-recent": {
        // "Risolvi → I lead non vengono sincronizzati automaticamente":
        // recupera i lead degli ultimi N giorni (1-90) per TUTTI i moduli
        // attivi dell'integrazione e li rimette in coda di processamento.
        // L'upsert su (company,provider,event_id) rende l'operazione
        // idempotente: i lead già importati non vengono duplicati.
        // Finestra libera 1-90 giorni (prima erano ammessi solo 15 e 30, e
        // qualsiasi altro valore diventava 15 in silenzio): chi ha un buco di
        // poche ore non deve ripescare mezzo mese di storico.
        const giorniRichiesti = Math.round(Number(body.days));
        const days = Number.isFinite(giorniRichiesti) ? Math.min(90, Math.max(1, giorniRichiesti)) : 15;
        const sinceTs = Math.floor((Date.now() - days * 24 * 60 * 60 * 1000) / 1000);

        const { data: activeForms } = await adminClient
          .from("meta_lead_forms")
          .select("form_id, form_name, page_asset_id")
          .eq("company_id", company_id)
          .eq("integration_id", integration_id)
          .eq("status", "active");

        const pageTokens = (creds as any).meta_page_tokens || {};
        const tokenCache = new Map<string, string>();
        // page_asset_id (uuid) → asset_id Meta della pagina: finisce nel payload
        // come page_id e alimenta il filtro pagina dei trigger automazione.
        const pageIdCache = new Map<string, string | null>();
        let importedTotal = 0;
        const perForm: Array<{ form_id: string; form_name: string | null; imported: number }> = [];

        for (const form of activeForms ?? []) {
          let bfToken = accessToken;
          if (form.page_asset_id) {
            if (!tokenCache.has(form.page_asset_id)) {
              const { data: pageAsset } = await adminClient
                .from("meta_assets")
                .select("asset_id")
                .eq("id", form.page_asset_id)
                .eq("company_id", company_id)
                .eq("integration_id", integration_id)
                .maybeSingle();
              tokenCache.set(
                form.page_asset_id,
                pageAsset && pageTokens[pageAsset.asset_id]
                  ? await decrypt(pageTokens[pageAsset.asset_id], encKey)
                  : accessToken,
              );
              pageIdCache.set(form.page_asset_id, pageAsset?.asset_id ?? null);
            }
            bfToken = tokenCache.get(form.page_asset_id)!;
          }

          let imported = 0;
          let nextUrl: string | null =
            `https://graph.facebook.com/${apiVersion}/${form.form_id}/leads` +
            `?fields=id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name` +
            `&limit=50&filtering=[{"field":"time_created","operator":"GREATER_THAN","value":${sinceTs}}]` +
            `&access_token=${bfToken}`;

          while (nextUrl) {
            const res = await fetchWithRetry(nextUrl);
            const data = await res.json();
            if (data.error) {
              console.warn(`backfill-recent: form ${form.form_id} errore Graph:`, data.error?.message);
              break;
            }
            for (const lead of data.data || []) {
              await adminClient
                .from("integration_webhook_events")
                .upsert({
                  company_id,
                  integration_id,
                  provider: "meta",
                  event_type: "leadgen",
                  event_id: lead.id,
                  // leadgen_id/form_id espliciti: formato canonico per il
                  // processore (niente refetch da Graph).
                  payload: {
                    ...lead,
                    leadgen_id: lead.id,
                    form_id: form.form_id,
                    page_id: form.page_asset_id ? (pageIdCache.get(form.page_asset_id) ?? null) : null,
                  },
                  received_at: new Date().toISOString(),
                  status: "pending",
                  fail_count: 0,
                }, { onConflict: "company_id,provider,event_id" });
              imported++;
            }
            nextUrl = data.paging?.next || null;
          }

          importedTotal += imported;
          perForm.push({ form_id: form.form_id, form_name: form.form_name ?? null, imported });
        }

        await adminClient.from("integration_audit_log").insert({
          company_id,
          actor_user_id: authUser.id,
          action: "backfill_recent",
          entity_type: "integration",
          entity_id: integration_id,
          metadata: { days, forms: perForm.length, imported: importedTotal },
        });

        result = { days, forms: perForm.length, imported: importedTotal, per_form: perForm };
        break;
      }

      case "purge-unselected": {
        // ISOLAMENTO MULTI-TENANT: l'OAuth salva TUTTE le pagine visibili
        // all'utente Meta (anche quelle di ALTRI clienti dell'agenzia).
        // Confermata la selezione nel wizard, le pagine non scelte spariscono
        // da questa azienda e i loro token vengono rimossi dalla credenziale:
        // nessun utente dell'azienda può vedere o usare pagine altrui.
        const { data: unselected } = await adminClient
          .from("meta_assets")
          .select("asset_id")
          .eq("integration_id", integration_id)
          .eq("company_id", company_id)
          .eq("asset_type", "page")
          .eq("selected", false);
        const removedIds = (unselected ?? []).map((a: { asset_id: string }) => a.asset_id);
        if (removedIds.length > 0) {
          await adminClient
            .from("meta_assets")
            .delete()
            .eq("integration_id", integration_id)
            .eq("company_id", company_id)
            .eq("asset_type", "page")
            .eq("selected", false);
          const remainingTokens: Record<string, string> = { ...((creds as any).meta_page_tokens || {}) };
          for (const id of removedIds) delete remainingTokens[id];
          await adminClient
            .from("integration_credentials")
            .update({ meta_page_tokens: remainingTokens, updated_at: new Date().toISOString() })
            .eq("integration_id", integration_id);
          await adminClient.from("integration_audit_log").insert({
            company_id,
            actor_user_id: authUser.id,
            action: "assets_purged_unselected",
            entity_type: "integration",
            entity_id: integration_id,
            metadata: { provider: "meta", removed_pages: removedIds.length },
          });
        }
        // Le pagine RIMASTE (selezionate) vengono iscritte al webhook leadgen:
        // senza questa iscrizione i lead NON arrivano in tempo reale ma solo
        // col backfill manuale. Best-effort: il self-healing giornaliero di
        // meta-health-check ripara eventuali fallimenti.
        const { data: selectedPages } = await adminClient
          .from("meta_assets")
          .select("asset_id, asset_name")
          .eq("integration_id", integration_id)
          .eq("company_id", company_id)
          .eq("asset_type", "page")
          .eq("selected", true);
        // Stessa pulizia per gli account pubblicitari, ma solo quando l'azienda
        // ne ha già scelto uno: se nessuno è scelto l'elenco serve ancora
        // all'amministratore per indicare il proprio.
        let removedAdAccounts = 0;
        if ((await accountiScelti()).size > 0) {
          const { data: altrui } = await adminClient
            .from("meta_assets")
            .delete()
            .eq("integration_id", integration_id)
            .eq("company_id", company_id)
            .eq("asset_type", "ad_account")
            .eq("selected", false)
            .select("asset_id");
          removedAdAccounts = altrui?.length ?? 0;
          const scelti = [...(await accountiScelti())];
          const varianti = scelti.flatMap((id) => [id, id.replace(/^act_/, "")]);
          await adminClient
            .from("meta_ad_accounts")
            .delete()
            .eq("company_id", company_id)
            .eq("integration_id", integration_id)
            .not("ad_account_id", "in", `(${varianti.join(",")})`);
          if (removedAdAccounts > 0) {
            await adminClient.from("integration_audit_log").insert({
              company_id,
              actor_user_id: authUser.id,
              action: "assets_purged_unselected",
              entity_type: "integration",
              entity_id: integration_id,
              metadata: { provider: "meta", removed_ad_accounts: removedAdAccounts },
            });
          }
        }

        const remainingTokensMap: Record<string, string> = { ...((creds as any).meta_page_tokens || {}) };
        for (const id of removedIds) delete remainingTokensMap[id];
        let subscribed = 0;
        for (const p of selectedPages ?? []) {
          const encTok = remainingTokensMap[p.asset_id];
          if (!encTok) continue;
          try {
            const pageToken = await decrypt(encTok, encKey);
            const { data: subData, campi: campiIscritti } = await iscriviPaginaMeta(apiVersion, p.asset_id, pageToken, await messaggiSocialAttivi(adminClient));
            if (subData.error) {
              console.warn(`purge-unselected: subscribe ${p.asset_id} fallita:`, subData.error.message);
              continue;
            }
            await adminClient.from("integration_webhook_subscriptions").upsert(
              {
                company_id,
                integration_id,
                provider: "meta",
                page_id: p.asset_id,
                subscribed_fields: campiIscritti,
                status: "active",
                subscribed_at: new Date().toISOString(),
              },
              { onConflict: "integration_id,page_id" },
            );
            subscribed++;
          } catch (e) {
            console.warn(`purge-unselected: subscribe ${p.asset_id} errore:`, senzaToken(e));
          }
        }
        if (subscribed > 0) {
          await adminClient.from("integration_audit_log").insert({
            company_id,
            actor_user_id: authUser.id,
            action: "webhook_subscribed",
            entity_type: "integration",
            entity_id: integration_id,
            metadata: { pages_subscribed: subscribed, source: "wizard_confirm" },
          });
        }

        result = { success: true, removed: removedIds.length, removed_ad_accounts: removedAdAccounts, subscribed };
        break;
      }

      case "disconnect": {
        // Si scollega solo questa azienda: niente DELETE /me/permissions. Quella
        // chiamata toglie l'app all'intero profilo Facebook e invalida i token di
        // tutte le aziende collegate con lo stesso profilo (successo il 09/11/2026).
        const errore = await verificaScollegamento(req, [
          [
            "Scollegamento non confermato. Aggiorna la pagina e verifica la connessione.",
            () => adminClient
              .from("integrations")
              .update({
                status: "disconnected",
                health: "ok",
                last_error_code: null,
                last_error_message: null,
                updated_at: new Date().toISOString(),
              })
              .eq("id", integration_id),
          ],
          [
            "Scollegamento parziale. Rimozione delle credenziali non confermata.",
            () => adminClient
              .from("integration_credentials")
              .delete()
              .eq("integration_id", integration_id),
          ],
          [
            "Scollegamento parziale. Disattivazione dei moduli Meta non confermata.",
            () => adminClient
              .from("meta_lead_forms")
              .update({ status: "inactive" })
              .eq("integration_id", integration_id)
              .eq("company_id", company_id),
          ],
          [
            "Esito parziale. Registrazione dello scollegamento nel log delle attività non confermata.",
            () => adminClient.from("integration_audit_log").insert({
              company_id,
              actor_user_id: authUser.id,
              action: "integration_disconnected",
              entity_type: "integration",
              entity_id: integration_id,
              metadata: { provider: "meta" },
            }),
          ],
        ]);
        if (errore) return errore;

        result = { success: true };
        break;
      }

      case "get-ad-accounts": {
        const elenco = await tuttePagine(
          `https://graph.facebook.com/${apiVersion}/me/adaccounts?fields=id,name,account_status,currency&limit=100&access_token=${accessToken}`
        );
        const visibili: Array<{ id: string; name?: string; account_status?: number; currency?: string }> =
          elenco.righe as Array<{ id: string; name?: string; account_status?: number; currency?: string }>;

        // Solo gli account scelti da questa azienda. Prima si salvavano tutti
        // quelli visibili al token: con un utente agenzia ogni cliente si
        // ritrovava le campagne (e le spese) degli altri.
        const scelti = await accountiScelti();
        const accounts = visibili.filter((acc) => scelti.has(normalizzaAct(acc.id)));

        for (const acc of accounts) {
          await adminClient.from("meta_ad_accounts").upsert({
            company_id,
            integration_id,
            ad_account_id: acc.id,
            ad_account_name: acc.name || acc.id,
            account_status: acc.account_status || 0,
            currency: acc.currency || "EUR",
            selected: true,
            updated_at: new Date().toISOString(),
          }, { onConflict: "company_id,ad_account_id" });
        }
        // Via le righe di account non (più) scelti: le leggono il sync degli
        // insight, la creazione campagne e le automazioni.
        const tenuti = accounts.map((acc) => acc.id);
        let pulizia = adminClient
          .from("meta_ad_accounts")
          .delete()
          .eq("company_id", company_id)
          .eq("integration_id", integration_id);
        if (tenuti.length > 0) pulizia = pulizia.not("ad_account_id", "in", `(${tenuti.join(",")})`);
        await pulizia;

        result = { accounts, needs_selection: scelti.size === 0 && visibili.length > 0 };
        break;
      }

      /**
       * I Pixel visibili sui conti pubblicitari scelti dall'azienda.
       *
       * Serve a non far più copiare a mano un numero di sedici cifre da
       * Gestione Inserzioni: l'elenco arriva qui e si sceglie con un clic.
       */
      case "list-pixels": {
        const scelti = await accountiScelti();
        if (scelti.size === 0) {
          result = { pixels: [], needs_account: true };
          break;
        }
        const trovati = new Map<string, { id: string; name: string; last_fired_time: string | null }>();
        for (const act of scelti) {
          const res = await fetchWithRetry(
            `https://graph.facebook.com/${apiVersion}/${act}/adspixels?fields=id,name,last_fired_time&limit=50&access_token=${accessToken}`,
          );
          const dati = await res.json();
          if (dati?.error) {
            console.error("meta-api-proxy list-pixels", act, dati.error?.message);
            continue;
          }
          for (const px of (dati.data ?? []) as Array<{ id: string; name?: string; last_fired_time?: string }>) {
            if (!px?.id) continue;
            trovati.set(px.id, {
              id: px.id,
              name: px.name || `Pixel ${px.id}`,
              last_fired_time: px.last_fired_time ?? null,
            });
          }
        }
        result = { pixels: [...trovati.values()], needs_account: false };
        break;
      }

      case "get-campaign-insights": {
        const { ad_account_id, date_start, date_end, level: insightLevel, time_increment } = body;
        if (!ad_account_id) {
          return new Response(JSON.stringify({ error: "ad_account_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }
        if (!(await accountiScelti()).has(normalizzaAct(ad_account_id))) return accountNonAutorizzato();

        const lvl = insightLevel || "campaign";
        const increment = time_increment || "all_days";

        // Check cache (only for non-daily breakdown)
        if (increment === "all_days") {
          const { data: cached } = await adminClient
            .from("meta_insights_cache")
            .select("*")
            .eq("company_id", company_id)
            .eq("ad_account_id", ad_account_id)
            .eq("date_start", date_start)
            .eq("date_end", date_end)
            .eq("level", lvl)
            .gte("expires_at", new Date().toISOString())
            .maybeSingle();

          if (cached) {
            result = { insights: cached.payload_json, from_cache: true };
            break;
          }
        }

        const fields = "campaign_name,campaign_id,adset_name,adset_id,ad_name,ad_id,impressions,clicks,spend,ctr,cpc,cpm,frequency,actions,action_values,objective,reach";
        let insightsUrl = `https://graph.facebook.com/${apiVersion}/${ad_account_id}/insights?fields=${fields}&time_range={"since":"${date_start}","until":"${date_end}"}&level=${lvl}&limit=500&access_token=${accessToken}`;
        if (increment === "1") {
          insightsUrl += `&time_increment=1`;
        }

        const allInsights: any[] = [];
        let nextUrl: string | null = insightsUrl;
        while (nextUrl) {
          const insRes = await fetchWithRetry(nextUrl);
          const insData = await insRes.json();
          if (insData.error) {
            throw new Error(insData.error.message || JSON.stringify(insData.error));
          }
          allInsights.push(...(insData.data || []));
          nextUrl = insData.paging?.next || null;
        }

        // Cache the result (only aggregate, not daily)
        if (increment === "all_days" && allInsights.length > 0) {
          await adminClient.from("meta_insights_cache").upsert({
            company_id,
            ad_account_id,
            date_start,
            date_end,
            level: lvl,
            payload_json: allInsights,
            fetched_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
          }, { onConflict: "company_id,ad_account_id,date_start,date_end,level" });
        }

        result = { insights: allInsights, from_cache: false };
        break;
      }

      case "get-campaign-status": {
        const { ad_account_id: statusAccId } = body;
        if (!statusAccId) {
          return new Response(JSON.stringify({ error: "ad_account_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }
        if (!(await accountiScelti()).has(normalizzaAct(statusAccId))) return accountNonAutorizzato();

        const statusRes = await fetchWithRetry(
          `https://graph.facebook.com/${apiVersion}/${statusAccId}/campaigns?fields=id,name,status,objective&limit=500&access_token=${accessToken}`
        );
        const statusData = await statusRes.json();

        result = { campaigns: statusData.data || [] };
        break;
      }

      case "get-ads-report": {
        // Report completo di un account in UNA chiamata: insight a tre livelli
        // (campagne, gruppi di inserzioni, inserzioni), totali dell'account nel
        // periodo e in quello precedente, andamento giornaliero e la struttura
        // con stato, budget e creatività. I tre livelli si chiedono a Meta
        // separatamente perché copertura e frequenza non si sommano: la
        // copertura di una campagna non è la somma di quella delle inserzioni.
        const { ad_account_id: repAccId, date_start: ds, date_end: de, prev_start: ps, prev_end: pe } = body;
        if (!repAccId || !ds || !de) {
          return new Response(JSON.stringify({ error: "ad_account_id, date_start e date_end obbligatori" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }
        if (!(await accountiScelti()).has(normalizzaAct(repAccId))) return accountNonAutorizzato();

        const cacheLevel = "report_v1";
        const { data: repCached } = await adminClient
          .from("meta_insights_cache")
          .select("payload_json")
          .eq("company_id", company_id)
          .eq("ad_account_id", repAccId)
          .eq("date_start", ds)
          .eq("date_end", de)
          .eq("level", cacheLevel)
          .gte("expires_at", new Date().toISOString())
          .maybeSingle();
        if (repCached && !body.refresh) {
          result = { ...(repCached.payload_json as Record<string, unknown>), from_cache: true };
          break;
        }

        const G = `https://graph.facebook.com/${apiVersion}`;
        const tokenQs = `access_token=${accessToken}`;
        const leggiTutto = async (primo: string): Promise<any[]> => {
          const righe: any[] = [];
          let prossimo: string | null = primo;
          let giri = 0;
          while (prossimo && giri < 20) {
            const res = await fetchWithRetry(prossimo);
            const dati = await res.json();
            if (dati.error) throw new Error(dati.error.message || JSON.stringify(dati.error));
            righe.push(...(dati.data || []));
            prossimo = dati.paging?.next || null;
            giri++;
          }
          return righe;
        };
        const baseFields = "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,objective,impressions,reach,frequency,clicks,inline_link_clicks,spend,ctr,cpc,cpm,actions,action_values";
        const range = (a: string, b: string) => `time_range={"since":"${a}","until":"${b}"}`;
        const insights = (lvl: string, extra = "", a = ds, b = de) =>
          leggiTutto(`${G}/${repAccId}/insights?level=${lvl}&fields=${baseFields}${extra}&${range(a, b)}&limit=500&${tokenQs}`);

        // Le classifiche di qualità esistono solo a livello inserzione e su
        // account piccoli Meta può rifiutarle: in quel caso si riprova senza.
        const insightsAd = insights("ad", ",quality_ranking,engagement_rate_ranking,conversion_rate_ranking")
          .catch(() => insights("ad"));

        // Gli insight sono il cuore: se falliscono, fallisce il report. Il
        // resto (confronto, andamento, stato, creatività) è contorno: se Meta
        // ne rifiuta un pezzo, il report esce lo stesso e dice cosa manca.
        const avvisi: string[] = [];
        const contorno = (etichetta: string, p: Promise<any[]>) =>
          p.catch((e: Error) => {
            avvisi.push(`${etichetta}: ${e.message}`);
            return [] as any[];
          });

        const [
          adRows, adsetRows, campaignRows, accountNow, accountPrev, daily,
          campaigns, adsets, ads,
        ] = await Promise.all([
          insightsAd,
          insights("adset"),
          insights("campaign"),
          insights("account"),
          ps && pe ? contorno("periodo precedente", insights("account", "", ps, pe)) : Promise.resolve([]),
          contorno("andamento giornaliero", leggiTutto(`${G}/${repAccId}/insights?level=account&fields=impressions,reach,clicks,inline_link_clicks,spend,actions&${range(ds, de)}&time_increment=1&limit=500&${tokenQs}`)),
          contorno("campagne", leggiTutto(`${G}/${repAccId}/campaigns?fields=id,name,status,effective_status,objective,daily_budget,lifetime_budget,start_time,stop_time&limit=500&${tokenQs}`)),
          contorno("gruppi di inserzioni", leggiTutto(`${G}/${repAccId}/adsets?fields=id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,optimization_goal,start_time,end_time&limit=500&${tokenQs}`)),
          contorno("inserzioni", leggiTutto(`${G}/${repAccId}/ads?fields=id,name,adset_id,campaign_id,status,effective_status,preview_shareable_link,creative{id,thumbnail_url,image_url,title,body,call_to_action_type}&limit=200&${tokenQs}`)),
        ]);

        const payload = {
          ads_insights: adRows,
          adsets_insights: adsetRows,
          campaigns_insights: campaignRows,
          account: accountNow[0] ?? null,
          account_prev: accountPrev[0] ?? null,
          daily,
          campaigns,
          adsets,
          ads,
          avvisi,
          fetched_at: new Date().toISOString(),
        };

        // Un report incompleto non si mette in cache: al prossimo giro si riprova.
        if (avvisi.length === 0) await adminClient.from("meta_insights_cache").upsert({
          company_id,
          ad_account_id: repAccId,
          date_start: ds,
          date_end: de,
          level: cacheLevel,
          payload_json: payload,
          fetched_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        }, { onConflict: "company_id,ad_account_id,date_start,date_end,level" });

        result = { ...payload, from_cache: false };
        break;
      }

      case "send-test-lead": {
        // Inietta un lead simulato nella coda per testare il flusso end-to-end
        // senza bisogno di una campagna Meta attiva
        const { form_id: testFormId, test_data } = body;
        if (!testFormId) {
          return new Response(JSON.stringify({ error: "form_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const testLeadId = `${PREFISSO_LEAD_DI_PROVA}${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
        // Le risposte arrivano dalle domande vere del modulo: aggiungerne altre
        // nasconderebbe proprio la mappatura sbagliata che la prova deve mostrare.
        const datiRicevuti = (test_data ?? {}) as Record<string, string>;
        const defaultTestData: Record<string, string> = Object.keys(datiRicevuti).length > 0 ? datiRicevuti : {
          full_name: "Mario Rossi (TEST)",
          email: "mario.test@example.com",
          phone_number: "+39 333 0000000",
          city: "Milano",
        };

        const { error: insertErr } = await adminClient
          .from("integration_webhook_events")
          .insert({
            company_id,
            integration_id,
            provider: "meta",
            event_type: "leadgen",
            event_id: testLeadId,
            payload: {
              leadgen_id: testLeadId,
              form_id: testFormId,
              page_id: null,
              // Data scritta come la manda Meta: in secondi finiva così com'è nelle note del contatto.
              created_time: new Date().toISOString(),
              is_test: true,
              // Simula field_data come se venisse da Meta
              _test_field_data: Object.entries(defaultTestData).map(([name, value]) => ({
                name,
                values: [value],
              })),
            },
            status: "pending",
            received_at: new Date().toISOString(),
          });

        if (insertErr) throw new Error(`Test lead insert failed: ${insertErr.message}`);

        await adminClient.from("integration_audit_log").insert({
          company_id,
          action: "test_lead_sent",
          entity_type: "integration",
          entity_id: integration_id,
          metadata: { test_lead_id: testLeadId, form_id: testFormId, test_data: defaultTestData },
        });

        result = { success: true, test_lead_id: testLeadId, queued: true };
        break;
      }

      case "subscribe-webhook": {
        if (!page_asset_id) {
          return new Response(JSON.stringify({ error: "page_asset_id required" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const { data: pageAsset } = await adminClient
          .from("meta_assets")
          .select("asset_id")
          .eq("id", page_asset_id)
          .eq("company_id", company_id)
          .eq("integration_id", integration_id)
          .single();
        if (!pageAsset) {
          return new Response(JSON.stringify({ error: "Page asset not found" }), {
            status: 404,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const fbPageId = pageAsset.asset_id;
        const pageTokens = (creds as any).meta_page_tokens as Record<string, string> | null;
        if (!pageTokens?.[fbPageId]) {
          return new Response(JSON.stringify({ error: "Page token not found. Riconnetti Meta." }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }

        const pageToken = await decrypt(pageTokens[fbPageId], encKey);

        const { data: subData, campi: campiIscritti } = await iscriviPaginaMeta(apiVersion, fbPageId, pageToken, await messaggiSocialAttivi(adminClient));
        if (subData.error) throw new Error(`Meta subscription error: ${subData.error.message}`);

        await adminClient.from("integration_webhook_subscriptions").upsert(
          {
            company_id,
            integration_id,
            page_id: fbPageId,
            subscribed_fields: campiIscritti,
            status: "active",
            subscribed_at: new Date().toISOString(),
          },
          { onConflict: "integration_id,page_id" }
        );

        await adminClient.from("integration_audit_log").insert({
          company_id,
          action: "webhook_subscribed",
          entity_type: "integration",
          entity_id: integration_id,
          metadata: { page_id: fbPageId, subscribed_fields: ["leadgen"] },
        });

        result = { success: true, page_id: fbPageId };
        break;
      }

      // ── App Review: una chiamata RIUSCITA per ogni permesso mancante ──
      // Self-contained: scopre pagine/form da /me/accounts e prova più pagine
      // finché pages_read_engagement/pages_manage_ads passano (pagine di
      // proprietà diretta vs Business Manager).
      case "run-app-review-calls": {
        const out: Record<string, unknown> = {};
        const G = async (path: string) => {
          const sep = path.includes("?") ? "&" : "?";
          const r = await fetchWithRetry(`https://graph.facebook.com/${apiVersion}/${path}${sep}access_token=${accessToken}`);
          const j = await r.json();
          return { ok: r.ok, status: r.status, error: j.error?.message ?? null, data: j };
        };
        // pages_show_list (+ raccoglie page token freschi)
        const acc = await G(`me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=15`);
        out.pages_show_list = { ok: acc.ok, status: acc.status, error: acc.error };
        // business_management
        const biz = await G(`me/businesses?fields=id,name&limit=5`);
        out.business_management = { ok: biz.ok, status: biz.status, error: biz.error };

        const pages: any[] = acc.data?.data || [];
        // pages_read_engagement — prova le pagine finché una passa (token pagina)
        let pre: any = { ok: false, note: "nessuna pagina" };
        for (const p of pages) {
          const r = await fetchWithRetry(`https://graph.facebook.com/${apiVersion}/${p.id}/posts?fields=id,created_time&limit=1&access_token=${p.access_token}`);
          const j = await r.json();
          if (r.ok) { pre = { ok: true, status: r.status, page: p.name }; break; }
          pre = { ok: false, status: r.status, error: j.error?.message ?? null, page: p.name };
        }
        out.pages_read_engagement = pre;
        // pages_manage_ads — leggi leadgen_forms (token pagina); cattura un form
        let pma: any = { ok: false, note: "nessuna pagina" };
        let firstForm: string | null = null;
        for (const p of pages) {
          const r = await fetchWithRetry(`https://graph.facebook.com/${apiVersion}/${p.id}/leadgen_forms?fields=id,name&limit=1&access_token=${p.access_token}`);
          const j = await r.json();
          if (r.ok) {
            pma = { ok: true, status: r.status, page: p.name };
            if (j.data && j.data[0]) firstForm = j.data[0].id;
            if (firstForm) break;
          } else {
            pma = { ok: false, status: r.status, error: j.error?.message ?? null };
          }
        }
        out.pages_manage_ads = pma;
        // leads_retrieval — leggi i lead di un form
        if (firstForm) {
          const r = await fetchWithRetry(`https://graph.facebook.com/${apiVersion}/${firstForm}/leads?fields=id,created_time&limit=1&access_token=${accessToken}`);
          const j = await r.json();
          out.leads_retrieval = { ok: r.ok, status: r.status, error: j.error?.message ?? null };
        } else {
          out.leads_retrieval = { ok: false, note: "nessun lead form trovato sulle pagine provate" };
        }
        // Messaggi (App Review): una chiamata riuscita per permesso. Servono i
        // permessi concessi al collegamento (meta_messaggi_attivi = revisione).
        const provaPagine = async (percorso: (p: any) => string | null) => {
          let esito: any = { ok: false, note: "nessuna pagina adatta" };
          for (const p of pages) {
            const path = percorso(p);
            if (!path) continue;
            const r = await fetchWithRetry(`https://graph.facebook.com/${apiVersion}/${path}&access_token=${p.access_token}`);
            const j = await r.json();
            esito = r.ok ? { ok: true, status: r.status, page: p.name } : { ok: false, status: r.status, error: j.error?.message ?? null, page: p.name };
            if (r.ok) break;
          }
          return esito;
        };
        out.pages_messaging = await provaPagine((p) => `${p.id}/conversations?platform=messenger&fields=id,updated_time&limit=1`);
        out.instagram_basic = await provaPagine((p) => p.instagram_business_account?.id ? `${p.instagram_business_account.id}?fields=id,username` : null);
        out.instagram_manage_messages = await provaPagine((p) => p.instagram_business_account?.id ? `${p.id}/conversations?platform=instagram&fields=id,updated_time&limit=1` : null);
        result = out;
        break;
      }

      // ── Diagnostica permessi: /me/permissions (granted vs declined) ──
      case "get-permissions": {
        const permRes = await fetchWithRetry(
          `https://graph.facebook.com/${apiVersion}/me/permissions?access_token=${accessToken}`,
        );
        const permData = await permRes.json();
        if (!permRes.ok) {
          return new Response(
            JSON.stringify({ error: permData.error?.message || "Errore lettura permessi", meta_error: permData.error ?? null }),
            { status: 502, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
          );
        }
        const granted = (permData.data || []).filter((p: any) => p.status === "granted").map((p: any) => p.permission);
        const declined = (permData.data || []).filter((p: any) => p.status === "declined").map((p: any) => p.permission);
        // Salvati: la pagina Social li legge (stato_pubblicazione_social) per dire
        // se una pagina può pubblicare. Chi si è collegato prima che il
        // collegamento li salvasse aveva l'elenco vuoto.
        const { error: erroreSalvataggio } = await adminClient
          .from("integration_credentials")
          .update({ granted_scopes: granted })
          .eq("integration_id", integration_id);
        if (erroreSalvataggio) console.warn("get-permissions: permessi non salvati:", erroreSalvataggio.message);
        // Nome/username dell'utente FB collegato (per sapere quale account
        // aggiungere come Tester nell'app Meta).
        let me: any = null;
        try {
          const meRes = await fetchWithRetry(
            `https://graph.facebook.com/${apiVersion}/me?fields=id,name&access_token=${accessToken}`,
          );
          me = await meRes.json();
        } catch { /* best-effort */ }
        result = { meta_user_id: creds.meta_user_id, me, granted, declined };
        break;
      }

      // ── pages_read_engagement — post recenti della Pagina con engagement ──
      // Esercita il permesso pages_read_engagement (App Review) e alimenta il
      // pannello "Social". Accetta page_asset_id (risolto a page id) o page_id.
      case "get-page-posts": {
        let pageId: string | undefined = body.page_id;
        let assetIdForToken: string | undefined = pageId;
        if (page_asset_id) {
          const { data: pageAsset } = await adminClient
            .from("meta_assets")
            .select("asset_id")
            .eq("id", page_asset_id)
            .eq("company_id", company_id)
            .eq("integration_id", integration_id)
            .single();
          if (!pageAsset) {
            return new Response(JSON.stringify({ error: "Page asset not found" }), {
              status: 404,
              headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
            });
          }
          pageId = pageAsset.asset_id;
          assetIdForToken = pageAsset.asset_id;
        }
        if (!pageId) {
          return new Response(JSON.stringify({ error: "page_asset_id o page_id richiesto" }), {
            status: 400,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }
        // ISOLAMENTO MULTI-TENANT: un page_id grezzo va accettato SOLO se è
        // una pagina collegata (selected) a QUESTA azienda. Senza questo check
        // il token utente (che può vedere tutte le pagine gestite dall'utente
        // Meta, anche di altri clienti) leggerebbe post di pagine altrui.
        if (!page_asset_id) {
          const { data: ownedPage } = await adminClient
            .from("meta_assets")
            .select("id")
            .eq("company_id", company_id)
            .eq("integration_id", integration_id)
            .eq("asset_type", "page")
            .eq("asset_id", pageId)
            .eq("selected", true)
            .maybeSingle();
          if (!ownedPage) {
            return new Response(JSON.stringify({ error: "Pagina non collegata a questa azienda" }), {
              status: 403,
              headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
            });
          }
        }

        // Page token FRESCO: i token salvati (meta_page_tokens) possono essere
        // vecchi/non validi per le letture di contenuti (errore #10). Ne
        // richiediamo uno aggiornato col token utente (che ha pages_read_engagement),
        // con fallback allo stored e poi al token utente.
        let pageAccessToken = accessToken;
        try {
          const freshRes = await fetchWithRetry(
            `https://graph.facebook.com/${apiVersion}/${pageId}?fields=access_token&access_token=${accessToken}`,
          );
          const freshData = await freshRes.json();
          if (freshRes.ok && freshData.access_token) {
            pageAccessToken = freshData.access_token;
          } else {
            const pageTokens = (creds as any).meta_page_tokens || {};
            if (assetIdForToken && pageTokens[assetIdForToken]) {
              pageAccessToken = await decrypt(pageTokens[assetIdForToken], encKey);
            }
          }
        } catch {
          const pageTokens = (creds as any).meta_page_tokens || {};
          if (assetIdForToken && pageTokens[assetIdForToken]) {
            pageAccessToken = await decrypt(pageTokens[assetIdForToken], encKey);
          }
        }

        const fields =
          "id,message,story,created_time,permalink_url,full_picture," +
          "reactions.summary(true).limit(0),comments.summary(true).limit(0),shares";
        // Il calendario social chiede i post di un periodo (un mese, una
        // settimana): since/until in secondi, al massimo 100 post.
        const secondi = (valore: unknown): number | null => {
          if (typeof valore !== "string" && typeof valore !== "number") return null;
          const ms = typeof valore === "number" ? valore * 1000 : Date.parse(valore);
          return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
        };
        const da = secondi(body.since);
        const a = secondi(body.until);
        const quanti = Math.min(Math.max(Number(body.limit) || 10, 1), 100);
        const periodo = `${da != null ? `&since=${da}` : ""}${a != null ? `&until=${a}` : ""}`;
        const postsRes = await fetchWithRetry(
          `https://graph.facebook.com/${apiVersion}/${pageId}/posts?fields=${encodeURIComponent(fields)}&limit=${quanti}${periodo}&access_token=${pageAccessToken}`,
        );
        const postsData = await postsRes.json();
        if (!postsRes.ok) {
          return new Response(
            JSON.stringify({
              error: postsData.error?.message || "Errore lettura post pagina",
              meta_error: postsData.error ?? null,
            }),
            { status: 502, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
          );
        }
        const posts = (postsData.data || []).map((p: any) => ({
          id: p.id,
          message: p.message ?? p.story ?? "",
          created_time: p.created_time,
          permalink_url: p.permalink_url ?? null,
          image: p.full_picture ?? null,
          reactions: p.reactions?.summary?.total_count ?? 0,
          comments: p.comments?.summary?.total_count ?? 0,
          shares: p.shares?.count ?? 0,
        }));
        result = { page_id: pageId, posts };
        break;
      }

      // ── Statistiche di Pagina Facebook e profilo Instagram — «Aggiorna ora» ──
      // Stessa sincronizzazione del cron (meta-ads-sync-insights), limitata a
      // questa azienda e a questa integrazione. Legge solo le pagine scelte
      // (meta_assets.selected) dell'azienda: niente page_id dal browser.
      case "sincronizza-statistiche-social": {
        const giorniRichiesti = Number(body.giorni);
        result = await sincronizzaStatisticheSocial(adminClient, {
          apiVersion,
          companyId: company_id,
          integrationId: integration_id,
          giorni: [7, 30, 90].includes(giorniRichiesti) ? giorniRichiesti : 30,
          scadenzaMs: Date.now() + 110_000,
        });
        break;
      }

      default:
        return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), {
          status: 400,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
    }

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("meta-api-proxy error:", senzaToken(error));
    return new Response(JSON.stringify({ error: senzaToken(error) }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});

async function fetchWithRetry(url: string, options?: RequestInit, maxRetries = 3): Promise<Response> {
  for (let i = 0; i < maxRetries; i++) {
    const res = await fetch(url, options);
    if (res.status === 429 || res.status >= 500) {
      const waitMs = Math.pow(2, i) * 1000;
      console.warn(`HTTP ${res.status}, retrying in ${waitMs}ms...`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    return res;
  }
  return fetch(url, options);
}
