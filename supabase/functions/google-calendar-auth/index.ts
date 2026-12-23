import { teamCalendar } from "./team.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { getEncryptionKey, encrypt, decrypt } from "../_shared/encryption.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";

import { getCorsHeaders } from "../_shared/headers.ts";
import { creaStateFirmato, leggiStateFirmato } from "../_shared/oauthState.ts";
import { puoGestireCalendari } from "../_shared/permessiCalendari.ts";

// 2026-05-27 (BUG #2): mancavano scope userinfo.email + userinfo.profile.
// Senza questi, la chiamata a /oauth2/v2/userinfo ritornava 403
// "Insufficient Permission" → userInfo={} → google_account_email NULL.
// `openid` è raccomandato per la conformità OIDC.
const SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
].join(" ");

function getSupabaseAdmin() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

// encrypt/decrypt/getEncryptionKey imported from _shared/encryption.ts

async function getRedirectUri(): Promise<string> {
  // Il ritorno da Google può passare da un dominio nostro
  // (google_oauth_callback_base = https://app.ediliziaincloud.com/oauth, vedi
  // functions/oauth): Google verifica l'app solo se ogni indirizzo di ritorno
  // sta su un dominio di cui dimostriamo la proprietà, e supabase.co non lo è.
  // Finché l'impostazione è vuota resta l'indirizzo di sempre: si accende
  // solo dopo aver registrato il nuovo indirizzo nella console Google.
  const base = (await getPlatformSetting("google_oauth_callback_base", "GOOGLE_OAUTH_CALLBACK_BASE") ?? "").trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(base)) return `${base}/google-calendar-auth?action=callback`;
  return `${Deno.env.get("SUPABASE_URL")!}/functions/v1/google-calendar-auth?action=callback`;
}

// ---- ACTION HANDLERS ----

/** Link di prenotazione libero, con la stessa forma di src/lib/bookingLinks.ts. */
// deno-lint-ignore no-explicit-any
async function slugLibero(admin: any, nome: string): Promise<string | null> {
  const base = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72) || "calendario";
  let candidato = base;
  for (let tentativo = 0; tentativo < 20; tentativo++) {
    const { data } = await admin.from("marketing_calendars").select("id").eq("booking_slug", candidato).limit(1);
    if (!data || data.length === 0) return candidato;
    candidato = `${base}-${Math.random().toString(36).slice(2, 6)}`;
  }
  return null;
}

/** L'indirizzo già collegato: la pagina di accesso lo propone, così non si ricollega per sbaglio un altro account. */
function indirizzoProposto(v: unknown): string | null {
  return typeof v === "string" && v.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(v) ? v : null;
}

async function handleStart(req: Request, userId: string, companyId: string, busyOnly: boolean, loginHint: string | null): Promise<Response> {
  const clientId = await getPlatformSetting("google_calendar_client_id", "GOOGLE_CALENDAR_CLIENT_ID");
  if (!clientId) {
    return new Response(JSON.stringify({ error: "Google Calendar non configurato. Contatta l'amministratore." }), {
      status: 400,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }

  const redirectUri = await getRedirectUri();
  const appOrigin = req.headers.get("origin") || undefined;
  const state = await creaStateFirmato({ userId, companyId, appOrigin, busyOnly });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  if (loginHint) params.set("login_hint", loginHint);

  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  return new Response(JSON.stringify({ url }), {
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

async function handleCallback(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error || !code || !stateParam) {
    return buildCallbackHtml("error", error || "Missing code");
  }

  const state = await leggiStateFirmato(stateParam);
  if (!state) {
    return buildCallbackHtml("error", "Collegamento scaduto o non valido: riprova");
  }
  // L'accesso all'azienda si ricontrolla al ritorno: può essere stato tolto
  // nei minuti passati su Google.
  // deno-lint-ignore no-explicit-any
  if (!(await canAccessCompany(getSupabaseAdmin() as any, state.userId, state.companyId))) {
    return buildCallbackHtml("error", "Accesso all'azienda non consentito", state.appOrigin);
  }

  const clientId = await getPlatformSetting("google_calendar_client_id", "GOOGLE_CALENDAR_CLIENT_ID");
  const clientSecret = await getPlatformSetting("google_calendar_client_secret", "GOOGLE_CALENDAR_CLIENT_SECRET");
  const redirectUri = await getRedirectUri();

  // Exchange code for tokens
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    console.error("Token exchange failed:", err);
    return buildCallbackHtml("error", "Token exchange failed", state.appOrigin);
  }

  const tokens = await tokenRes.json();
  const encKey = getEncryptionKey();

  // Get user info from Google
  const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(15000),
  });
  const userInfo = userInfoRes.ok ? await userInfoRes.json() : {};

  const admin = getSupabaseAdmin();

  // Salva la scelta firmata prima che il cron possa leggere la nuova connessione.
  if (state.busyOnly === true) {
    const owner = { company_id: state.companyId, user_id: state.userId };
    const privacy = { event_privacy: "busy_only", import_google_events_to_crm: false };
    const db = admin.from("google_calendar_settings");
    const result = await db.upsert({ ...owner, ...privacy, primary_calendar_id: "primary" },
      { onConflict: "company_id,user_id", ignoreDuplicates: true });
    if (result.error) return buildCallbackHtml("error", "Privacy non salvata", state.appOrigin);
    const saved = await admin.from("google_calendar_settings").update(privacy)
      .match(owner).select("user_id").single();
    if (saved.error || !saved.data) return buildCallbackHtml("error", "Privacy non salvata", state.appOrigin);
  }

  // Upsert connection
  const { error: upsertErr } = await admin
    .from("google_calendar_connections")
    .upsert(
      // 2026-05-27 (BUG CRITICO): encrypt è async — senza await il DB
      // salvava "[object Promise]" come token cifrato → connessione corrotta
      // dal momento OAuth. Risultato: google_account_email NULL e sync
      // permanentemente 401. Fix: await su ogni encrypt/decrypt asincrono.
      {
        company_id: state.companyId,
        user_id: state.userId,
        google_account_email: userInfo.email || null,
        google_sub: userInfo.id || null,
        access_token_encrypted: await encrypt(tokens.access_token, encKey),
        refresh_token_encrypted: tokens.refresh_token ? await encrypt(tokens.refresh_token, encKey) : null,
        token_expires_at: tokens.expires_in
          ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
          : null,
        status: "connected",
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "company_id,user_id" }
    );

  if (upsertErr) {
    console.error("Upsert connection error:", upsertErr);
    return buildCallbackHtml("error", "Database error", state.appOrigin);
  }

  // Ensure settings row exists. 2026-05-26: defaultiamo `primary_calendar_id`
  // a "primary" (keyword Google per il calendario di default dell'utente) così
  // la sync function ha sempre un calendar id valido senza richiedere allo
  // user di fare manualmente "Seleziona calendario" dopo OAuth.
  await admin.from("google_calendar_settings").upsert(
    {
      company_id: state.companyId,
      user_id: state.userId,
      connection_id: undefined, // will be linked after
      primary_calendar_id: "primary",
    },
    { onConflict: "company_id,user_id", ignoreDuplicates: true }
  );

  // Link connection_id to settings
  const { data: conn } = await admin
    .from("google_calendar_connections")
    .select("id")
    .eq("company_id", state.companyId)
    .eq("user_id", state.userId)
    .single();

  if (conn) {
    await admin
      .from("google_calendar_settings")
      .update({ connection_id: conn.id })
      .eq("company_id", state.companyId)
      .eq("user_id", state.userId);
  }

  // 2026-05-27 (richiesta utente): se ruolo venditore/company_admin/salesperson
  // e l'utente NON ha già un marketing_calendar personale → crealo
  // automaticamente con name = "Calendario {Nome Cognome}" e
  // owner_id = userId. Da quel momento gli appointment creati su quel
  // calendar marketing vengono auto-pushati sul SUO Google Calendar.
  try {
    const { data: roles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", state.userId);
    const roleNames = new Set((roles ?? []).map((r: { role?: string }) => r.role));
    const isSalespersonOrAdmin =
      roleNames.has("salesperson") ||
      roleNames.has("company_admin") ||
      roleNames.has("super_admin") ||
      roleNames.has("company_staff");

    if (isSalespersonOrAdmin) {
      // Cerca calendar esistente — sia attivo che disattivato (post-disconnect).
      // BUG (Il Bagno Group, 21/09/2026): il filtro cercava solo
      // calendar_type='personal'. Chi aveva già un calendario ma di un altro
      // tipo (es. importato come "event") non veniva trovato: si creava un
      // SECONDO calendario per la stessa persona, con lo stesso Google
      // collegato. Successo per Christian/Katia/William/Giusy — tutti e
      // quattro avevano il calendario originale con calendar_type='event'.
      // "Esistente" ora significa: questa persona ha già un calendario in
      // quest'azienda, qualunque sia il tipo — is_active prima, poi il più
      // recente.
      const { data: existingCal } = await admin
        .from("marketing_calendars")
        .select("id, is_active")
        .eq("company_id", state.companyId)
        .eq("owner_id", state.userId)
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      // Il calendario personale e' agganciato al calendario principale di
      // questo account: cosi' il passo 3 del calendario dice dove finiscono gli
      // appuntamenti invece di mostrare "nessun collegamento" mentre in realta'
      // ci vanno lo stesso. Per Google l'id del calendario principale e' l'email.
      //
      // Il nome lo chiediamo a Google: scrivere "Principale" sarebbe la stessa
      // parola per tutti, e nell'elenco dei calendari non distinguerebbe niente
      // ("Appuntamenti Lavoro" dice molto di piu').
      let nomePrincipale = "Principale";
      try {
        const r = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary", {
          headers: { Authorization: `Bearer ${tokens.access_token}` },
          signal: AbortSignal.timeout(8000),
        });
        if (r.ok) {
          const cal = await r.json() as { summary?: string };
          if (cal.summary) nomePrincipale = cal.summary;
        }
      } catch (e) {
        console.warn("[google-calendar-auth] nome del calendario principale non letto:", e instanceof Error ? e.message : String(e));
      }
      const aggancio = conn && userInfo.email
        ? { external_provider: "google", external_connection_id: conn.id, external_calendar_id: userInfo.email, external_calendar_name: nomePrincipale }
        : {};

      // Se esiste ma è disattivato (utente aveva fatto disconnect) → riattiva
      if (existingCal) {
        const { data: dettaglio } = await admin
          .from("marketing_calendars")
          .select("external_connection_id")
          .eq("id", existingCal.id)
          .maybeSingle();
        const senzaAggancio = !(dettaglio as { external_connection_id?: string | null } | null)?.external_connection_id;
        await admin
          .from("marketing_calendars")
          .update({
            ...(existingCal.is_active ? {} : { is_active: true }),
            ...(senzaAggancio ? aggancio : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("id", existingCal.id);
        if (!existingCal.is_active) console.log(`[google-calendar-auth] re-activated marketing_calendar ${existingCal.id} for user ${state.userId}`);
      } else {
        // Nome: priorità nome utente da userinfo Google, fallback profiles
        let displayName = `${userInfo.given_name ?? ""} ${userInfo.family_name ?? ""}`.trim();
        if (!displayName) {
          const { data: profile } = await admin
            .from("profiles")
            .select("first_name, last_name")
            .eq("id", state.userId)
            .maybeSingle();
          const p = profile as { first_name?: string; last_name?: string } | null;
          displayName = `${p?.first_name ?? ""} ${p?.last_name ?? ""}`.trim();
        }
        if (!displayName && userInfo.email) {
          displayName = String(userInfo.email).split("@")[0];
        }
        if (!displayName) displayName = "Utente";

        const calendarName = `Calendario ${displayName}`;
        // Come un calendario creato dalla pagina: link di prenotazione e orari
        // di partenza lun-ven 9-18. Prima nasceva senza l'uno e senza gli
        // altri, e il link pubblico non mostrava nessuna fascia libera.
        const bookingSlug = await slugLibero(admin, calendarName);
        const { data: creato, error: calErr } = await admin
          .from("marketing_calendars")
          .insert({
            company_id: state.companyId,
            name: calendarName,
            calendar_type: "personal",
            owner_id: state.userId,
            created_by: state.userId,
            is_active: true,
            duration_minutes: 30,
            booking_slug: bookingSlug,
            ...aggancio,
          })
          .select("id")
          .single();
        if (calErr || !creato) {
          console.warn("[google-calendar-auth] auto-create marketing_calendar failed:", calErr?.message);
        } else {
          const { error: orariErr } = await admin.from("marketing_calendar_availability").insert(
            [0, 1, 2, 3, 4, 5, 6].map((giorno) => ({
              company_id: state.companyId,
              calendar_id: creato.id,
              day_of_week: giorno,
              start_time: "09:00",
              end_time: "18:00",
              is_enabled: giorno >= 1 && giorno <= 5,
              specific_date: null,
            })),
          );
          if (orariErr) console.warn("[google-calendar-auth] orari di partenza non creati:", orariErr.message);
          console.log(`[google-calendar-auth] auto-created marketing_calendar "${calendarName}" for user ${state.userId}`);
        }
      }
    }
  } catch (autoCalErr) {
    console.warn("[google-calendar-auth] marketing_calendar auto-link failed (non-critical):", autoCalErr);
  }

  // FASE 4: Auto-register webhook watch after successful OAuth
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  try {
    await fetch(`${supabaseUrl}/functions/v1/google-calendar-webhook?action=register_watch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({ companyId: state.companyId, userId: state.userId }),
    });
  } catch (e) {
    console.warn("Auto watch registration failed (non-critical):", e);
  }

  // Prima sincronizzazione subito dopo il collegamento, così la pagina non
  // resta vuota. Prima la chiamata non aveva "action" (400) e passava con una
  // chiave che il gateway di google-calendar-sync non accetta.
  {
    const { error: svegliaErr } = await getSupabaseAdmin().rpc("calendario_esterno_sveglia", {
      p_funzione: "google-calendar-sync",
      p_action: "full-sync",
      p_body: { userId: state.userId, companyId: state.companyId },
    });
    if (svegliaErr) console.warn("Auto initial sync failed (non-critical):", svegliaErr.message);
  }

  return buildCallbackHtml("success", undefined, state.appOrigin);
}

async function handleDisconnect(req: Request, userId: string, companyId: string): Promise<Response> {
  const admin = getSupabaseAdmin();

  // Try to revoke token first
  const { data: conn } = await admin
    .from("google_calendar_connections")
    .select("id, access_token_encrypted")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .single();

  if (conn?.access_token_encrypted) {
    try {
      const encKey = getEncryptionKey();
      const token = await decrypt(conn.access_token_encrypted, encKey);
      await fetch(`https://oauth2.googleapis.com/revoke?token=${token}`, { method: "POST", signal: AbortSignal.timeout(10000) });
    } catch (e) {
      console.warn("Token revoke failed (non-critical):", e);
    }
  }

  // Delete all related data
  await admin.from("google_calendar_busy_slots").delete().eq("company_id", companyId).eq("user_id", userId);
  await admin.from("google_calendar_event_map").delete().eq("company_id", companyId).eq("user_id", userId);

  // 2026-09-08: tutto quello che puntava a questa connessione e restava
  // appeso nel vuoto. Le squadre continuavano a risultare collegate a un
  // calendario irraggiungibile (la sincronizzazione delle pose falliva in
  // silenzio a ogni giro) e i canali di notifica restavano a nome di una
  // connessione cancellata.
  if (conn?.id) {
    await admin.from("google_calendar_watches").delete().eq("connection_id", conn.id);
    await admin
      .from("external_teams")
      .update({ google_connection_id: null, google_calendar_id: null, google_sync_enabled: false })
      .eq("company_id", companyId)
      .eq("google_connection_id", conn.id);
    await admin
      .from("marketing_calendars")
      .update({ external_provider: null, external_connection_id: null, external_calendar_id: null, external_calendar_name: null })
      .eq("company_id", companyId)
      .eq("external_connection_id", conn.id);
    await admin.from("google_calendar_order_events").delete().eq("google_connection_id", conn.id);
  }

  await admin.from("google_calendar_settings").delete().eq("company_id", companyId).eq("user_id", userId);
  await admin.from("google_calendar_connections").delete().eq("company_id", companyId).eq("user_id", userId);

  // 2026-05-27 (audit fix): il calendario auto-collegato al Google di questa
  // persona va disattivato al disconnect, altrimenti altri utenti aziendali
  // vedono un calendario "Calendario Mario" che non sincronizza più nulla →
  // confusione. Soft-delete (is_active=false) invece di DELETE per preservare
  // lo storico degli appointment già fissati su quel calendar. Al re-OAuth la
  // logica di sopra lo ritrova e lo riattiva.
  //
  // Fino al 21/09/2026 il filtro era ristretto a calendar_type='personal':
  // stesso presupposto sbagliato del blocco di collegamento qui sopra (un
  // calendario importato con un altro tipo restava "attivo" ma silenziosamente
  // scollegato). Ora si guarda solo il proprietario, come al collegamento.
  await admin
    .from("marketing_calendars")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("company_id", companyId)
    .eq("owner_id", userId);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

/**
 * Rinnova l'access token di UNA connessione e lo restituisce in chiaro.
 * Usata sia dal refresh esplicito sia da list-calendars quando l'admin chiede
 * i calendari di una connessione che non è la sua.
 */
async function refreshConnectionTokens(
  conn: { id: string; refresh_token_encrypted: string | null; token_expires_at: string | null },
): Promise<{ ok: true; accessToken: string } | { ok: false; status: number; error: string }> {
  const admin = getSupabaseAdmin();
  const encKey = getEncryptionKey();
  if (!conn.refresh_token_encrypted) return { ok: false, status: 400, error: "No refresh token" };

  const clientId = await getPlatformSetting("google_calendar_client_id", "GOOGLE_CALENDAR_CLIENT_ID");
  const clientSecret = await getPlatformSetting("google_calendar_client_secret", "GOOGLE_CALENDAR_CLIENT_SECRET");
  const refreshToken = await decrypt(conn.refresh_token_encrypted, encKey);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!tokenRes.ok) {
    await admin
      .from("google_calendar_connections")
      .update({ status: "token_expired", last_error: "Refresh token failed" })
      .eq("id", conn.id);
    return { ok: false, status: 401, error: "Refresh failed" };
  }

  const tokens = await tokenRes.json();
  await admin
    .from("google_calendar_connections")
    .update({
      access_token_encrypted: await encrypt(tokens.access_token, encKey),
      token_expires_at: tokens.expires_in
        ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
        : conn.token_expires_at,
      status: "connected",
      last_error: null,
    })
    .eq("id", conn.id);
  return { ok: true, accessToken: tokens.access_token };
}

async function handleRefresh(req: Request, userId: string, companyId: string): Promise<Response> {
  const admin = getSupabaseAdmin();
  const { data: conn } = await admin
    .from("google_calendar_connections")
    .select("id, refresh_token_encrypted, token_expires_at")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .single();
  if (!conn) {
    return new Response(JSON.stringify({ error: "No refresh token" }), {
      status: 400,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
  const r = await refreshConnectionTokens(conn);
  if (!r.ok) {
    return new Response(JSON.stringify({ error: r.error }), {
      status: r.status,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
  return new Response(JSON.stringify({ success: true }), {
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

async function handleListCalendars(
  req: Request,
  userId: string,
  companyId: string,
  connectionId?: string | null,
): Promise<Response> {
  const admin = getSupabaseAdmin();
  const encKey = getEncryptionKey();
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });

  // Di norma: la connessione di chi chiede. Con connectionId: una connessione
  // dell'azienda scelta dall'admin (pagina Calendari lavori). Il controllo di
  // ruolo sta QUI e non nella RLS, perché la funzione usa la service key.
  let query = admin.from("google_calendar_connections").select("*").eq("company_id", companyId);
  query = connectionId ? query.eq("id", connectionId) : query.eq("user_id", userId);
  const { data: conn } = await query.maybeSingle();
  if (!conn) return respond({ error: "Not connected" }, 404);

  if (connectionId && conn.user_id !== userId) {
    // Prima: ruolo admin in QUALSIASI azienda. Ora il permesso sui calendari
    // in QUESTA azienda (staff autorizzato compreso).
    if (!(await puoGestireCalendari(admin, userId, companyId))) {
      return respond({ error: "Serve il permesso di gestire i calendari per leggere quelli di un altro account" }, 403);
    }
  }

  let accessToken = await decrypt(conn.access_token_encrypted, encKey);
  if (conn.token_expires_at && new Date(conn.token_expires_at) < new Date()) {
    const r = await refreshConnectionTokens(conn);
    if (!r.ok) return respond({ error: r.error }, r.status);
    accessToken = r.accessToken;
  }

  const calendars = [];
  let pageToken: string | undefined;
  do {
    const url = new URL("https://www.googleapis.com/calendar/v3/users/me/calendarList");
    url.searchParams.set("maxResults","250");
    if (pageToken) url.searchParams.set("pageToken",pageToken);
    const calRes = await fetch(url, {headers:{Authorization: `Bearer ${accessToken}`},signal:AbortSignal.timeout(15000)});
    if (!calRes.ok) return respond({error:"Failed to fetch calendars"},502);
    const page = await calRes.json();
    for (const c of page.items ?? []) calendars.push({
      id:c.id, summary:c.summary, primary:!!c.primary, backgroundColor:c.backgroundColor, accessRole:c.accessRole,
    });
    pageToken=page.nextPageToken;
  } while (pageToken);

  return new Response(JSON.stringify({ calendars }), {
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

/**
 * 2026-05-26: PRIMA tornavamo HTML inline con <script> per fare postMessage al
 * parent. PROBLEMA: il gateway Supabase forza `Content-Type: text/plain` e
 * `Content-Security-Policy: default-src 'none'; sandbox` su tutte le edge
 * functions con verify_jwt=false → l'HTML veniva mostrato come testo grezzo
 * nel popup (vedi screenshot utente).
 *
 * FIX: redirect 302 a una pagina React hostata su app.ediliziaincloud.com che
 * fa il postMessage + close. Cloudflare Pages serve la pagina con il giusto
 * CSP (script-src 'self' 'unsafe-inline') e content-type text/html.
 */
function buildCallbackRedirect(status: string, error?: string, appOrigin?: string): Response {
  const siteUrl = appOrigin || Deno.env.get("SITE_URL") || "https://app.ediliziaincloud.com";
  const params = new URLSearchParams({
    status,
    ...(error ? { error } : {}),
    provider: "google_calendar",
  });
  const redirectTo = `${siteUrl.replace(/\/$/, "")}/azienda/impostazioni/integrazioni/calendar-callback?${params.toString()}`;
  return new Response(null, {
    status: 302,
    headers: { Location: redirectTo },
  });
}

// Backward-compat alias: tutti i call site esistenti continuano a funzionare.
const buildCallbackHtml = buildCallbackRedirect;

// ---- MAIN HANDLER ----

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    // Callback is GET (redirect from Google)
    if (req.method === "GET") {
      const url = new URL(req.url);
      if (url.searchParams.has("code") || url.searchParams.has("error")) {
        return handleCallback(req);
      }
      return new Response("OK", { headers: getCorsHeaders(req) });
    }

    // All other actions are POST with JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const userId = userData.user.id;
    const body = await req.json();
    const { action, companyId } = body;

    if (!companyId) {
      return new Response(JSON.stringify({ error: "companyId required" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // P0 Security: validate the active tenant, including multi-company access.
    const admin = getSupabaseAdmin();
    if (!(await canAccessCompany(admin, userId, companyId))) {
      return new Response(JSON.stringify({ error: "Company mismatch" }), {
        status: 403,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    switch (action) {
      case "team-preview":
      case "team-overview":
      case "team-save":
        return await teamCalendar(req,admin,userId,companyId,body,id=>handleListCalendars(req,userId,companyId,id));
      case "start":
        return handleStart(req, userId, companyId, body.busyOnly === true, indirizzoProposto(body.loginHint));
      case "disconnect": {
        // Scheda utente lato admin: scollegare il calendario di un collega.
        // Prima la pagina cancellava la riga dal browser: la RLS lo impediva
        // in silenzio (nessun errore, collegamento ancora lì) e comunque non
        // si revocava il token né si toglieva il canale Google.
        const bersaglio = typeof body.userId === "string" && body.userId ? body.userId : userId;
        if (bersaglio !== userId && !(await puoGestireCalendari(admin, userId, companyId))) {
          return new Response(JSON.stringify({ error: "Serve il permesso di gestire i calendari per scollegare quello di un collega" }), {
            status: 403,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          });
        }
        return handleDisconnect(req, bersaglio, companyId);
      }
      case "refresh":
        return handleRefresh(req, userId, companyId);
      case "list-calendars":
        return handleListCalendars(req, userId, companyId, body.connectionId ?? null);
      default:
        return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), {
          status: 400,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
    }
  } catch (e) {
    console.error("google-calendar-auth error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Internal error" }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});
