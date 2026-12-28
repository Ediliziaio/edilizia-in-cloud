import { requireAuth, requireRole } from "../_shared/auth.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { conMetriche } from "../_shared/withMetrics.ts";

/** Una lettura fallita non è un elenco vuoto: la pagina deve dirlo. */
function letto<T>(risposta: { data: T; error: { message: string } | null }, cosa: string): T {
  if (risposta.error) {
    console.error(`get-security-report: ${cosa}`, risposta.error.message);
    throw new Error(`Lettura non riuscita: ${cosa}`);
  }
  return risposta.data;
}

/**
 * Nomi delle persone di un'azienda. Le sessioni e le azioni puntano ad auth.users, non a profiles: i nomi si
 * leggono a parte, solo per chi è dell'azienda (anche con accesso da un'altra).
 */
async function nomiPersone(db: any, companyId: string, ids: (string | null)[]) {
  const cercati = [...new Set(ids.filter((id): id is string => !!id))];
  const nomi = new Map<string, { first_name: string | null; last_name: string | null; email: string | null }>();
  if (!cercati.length) return nomi;
  const campi = "id, first_name, last_name, email";
  const righe: any[] = letto(await db.from("profiles").select(campi).eq("company_id", companyId).in("id", cercati), "nomi") ?? [];
  const mancanti = cercati.filter((id) => !righe.some((r) => r.id === id));
  if (mancanti.length) {
    const ospiti: any[] = letto(
      await db.from("multi_company_access").select("user_id").eq("company_id", companyId).in("user_id", mancanti),
      "accessi",
    ) ?? [];
    if (ospiti.length) {
      righe.push(...(letto(await db.from("profiles").select(campi).in("id", ospiti.map((o) => o.user_id)), "nomi") as any[] ?? []));
    }
  }
  for (const { id, ...persona } of righe) nomi.set(id, persona);
  return nomi;
}

Deno.serve(conMetriche("get-security-report", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  const corsH = getCorsHeaders(req);
  try {
    const { userId, supabaseAdmin } = await requireAuth(req, corsH);
    await requireRole(supabaseAdmin, userId, ["company_admin", "super_admin"], corsH);

    const body = await req.json().catch(() => ({}));
    const { section } = body; // overview, sessions, login_attempts, audit_log, users_security

    // Get actor's company_id
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("company_id")
      .eq("id", userId)
      .single();

    if (!profile?.company_id) {
      return new Response(JSON.stringify({ error: "No company found" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const companyId = profile.company_id;
    const result: Record<string, unknown> = {};

    // --- OVERVIEW ---
    if (!section || section === "overview") {
      // Active sessions count
      const { count: activeSessions } = await supabaseAdmin
        .from("user_sessions")
        .select("*", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("is_active", true);

      // Failed login attempts last 24h
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: failedAttempts24h } = await supabaseAdmin
        .from("login_attempts")
        .select("*", { count: "exact", head: true })
        .eq("success", false)
        .gte("created_at", since24h)
        .in("user_id", (
          await supabaseAdmin
            .from("profiles")
            .select("id")
            .eq("company_id", companyId)
        ).data?.map((p: any) => p.id) || []);

      // Gli accessi bloccati NON si contano più qui: stavano su
      // `profiles.locked_until`, che l'anti-forza-bruta non scrive più dal run-2
      // dell'audit (il blocco vive in `login_attempts`, per coppia email+IP).
      // Il riepilogo diceva quindi sempre «0 bloccati» anche con gente chiusa
      // fuori davvero. Adesso la pagina li chiede a `accessi_bloccati()`, che
      // guarda dove il blocco sta per davvero.

      // Users without 2FA when company enforces it
      const { data: company } = await supabaseAdmin
        .from("companies")
        .select("enforce_2fa, max_failed_attempts, password_expiry_days")
        .eq("id", companyId)
        .single();

      // Users with expired passwords
      let expiredPasswordCount = 0;
      if (company?.password_expiry_days && company.password_expiry_days > 0) {
        const expiryDate = new Date(
          Date.now() - company.password_expiry_days * 24 * 60 * 60 * 1000
        ).toISOString();

        const { count } = await supabaseAdmin
          .from("profiles")
          .select("*", { count: "exact", head: true })
          .eq("company_id", companyId)
          .or(`password_changed_at.is.null,password_changed_at.lt.${expiryDate}`);

        expiredPasswordCount = count || 0;
      }

      // Total users
      const { count: totalUsers } = await supabaseAdmin
        .from("profiles")
        .select("*", { count: "exact", head: true })
        .eq("company_id", companyId);

      result.overview = {
        active_sessions: activeSessions || 0,
        failed_attempts_24h: failedAttempts24h || 0,
        total_users: totalUsers || 0,
        expired_passwords: expiredPasswordCount,
        company_settings: company,
      };
    }

    // --- SESSIONS ---
    if (!section || section === "sessions") {
      const sessions: any[] = letto(await supabaseAdmin
        .from("user_sessions")
        .select("*")
        .eq("company_id", companyId)
        .order("started_at", { ascending: false })
        .limit(100), "sessioni") ?? [];

      const nomi = await nomiPersone(supabaseAdmin, companyId, sessions.map((s) => s.user_id));
      result.sessions = sessions.map((s) => ({ ...s, profiles: nomi.get(s.user_id) ?? null }));
    }

    // --- LOGIN ATTEMPTS ---
    if (section === "login_attempts") {
      const companyUsers = letto(await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("company_id", companyId), "persone");

      const userIds = companyUsers?.map((u: any) => u.id) || [];

      const attempts = letto(await supabaseAdmin
        .from("login_attempts")
        .select("*")
        .in("user_id", userIds)
        .order("created_at", { ascending: false })
        .limit(200), "tentativi");

      result.login_attempts = attempts || [];
    }

    // --- AUDIT LOG ---
    if (section === "audit_log") {
      const logs: any[] = letto(await supabaseAdmin
        .from("user_audit_log")
        .select("*")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(200), "azioni") ?? [];

      const nomi = await nomiPersone(supabaseAdmin, companyId, logs.flatMap((l) => [l.actor_id, l.target_user_id]));
      result.audit_log = logs.map((l) => ({ ...l, actor: nomi.get(l.actor_id) ?? null, target: nomi.get(l.target_user_id) ?? null }));
    }

    // --- USERS SECURITY STATUS ---
    if (section === "users_security") {
      const { data: users, error: erroreUtenti } = await supabaseAdmin
        .from("profiles")
        .select("id, first_name, last_name, email, last_login_at, last_login_ip, failed_login_count, locked_until, require_2fa, password_changed_at")
        .eq("company_id", companyId)
        .order("last_login_at", { ascending: false, nullsFirst: false });

      letto({ data: users, error: erroreUtenti }, "persone");
      result.users_security = users || [];
    }

    return new Response(JSON.stringify(result), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("get-security-report error:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
}));
