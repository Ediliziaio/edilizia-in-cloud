/**
 * email-imap-test — verifica credenziali IMAP/SMTP custom
 *
 * Body: { connection_id: string }   ← record già salvato in email_oauth_connections
 *   oppure (test prima del salvataggio):
 *   { imap_host, imap_port, imap_secure, imap_username, password,
 *     smtp_host, smtp_port, smtp_secure, email_address }
 *
 * Effettua:
 *   1. IMAP LOGIN + LOGOUT (verifica autenticazione + raggiungibilità)
 *   2. SMTP EHLO (verifica raggiungibilità port)
 *
 * Aggiorna last_test_ok / last_test_at / last_test_error sul record.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { imapTestConnection, smtpTestConnection } from "../_shared/imapSmtpClient.ts";
import { assertEmailAction, assertEmailConnection, emailAuthorizationResponse } from "../_shared/authorizationEmail.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface InlineConfig {
  imap_host: string;
  imap_port: number;
  imap_secure: boolean;
  imap_username: string;
  password: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_secure?: boolean;
  email_address?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  // Auth user
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace("Bearer ", "");
  const { data: userRes } = await supabase.auth.getUser(token);
  const userId = userRes?.user?.id;
  if (!userId) {
    return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
  }

  let body: { connection_id?: string; company_id?: string } & Partial<InlineConfig> = {};
  try { body = await req.json(); } catch { /* empty */ }

  let cfg: InlineConfig;
  let connectionId: string | null = null;

  if (body.connection_id) {
    connectionId = body.connection_id;
    // Verifica ownership e carica credentials decifrate
    const { data: ownership } = await supabase
      .from("email_oauth_connections")
      .select("user_id, provider, company_id, email_address")
      .eq("id", connectionId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!ownership) {
      return jsonResponse({ ok: false, error: "Connection not found" }, 404);
    }
    if (ownership.provider !== "imap") {
      return jsonResponse({ ok: false, error: "Solo connessioni IMAP" }, 400);
    }
    try {
      await assertEmailAction(supabase, ownership.company_id, userId, "email_caselle.1");
      await assertEmailAction(supabase, ownership.company_id, userId, "email_caselle.3");
    } catch (error) { return emailAuthorizationResponse(error, CORS); }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: creds } = await (supabase as any).rpc("email_imap_get_credentials", {
      p_connection_id: connectionId,
    });
    if (!creds || creds.length === 0) {
      return jsonResponse({ ok: false, error: "Credentials not found" }, 404);
    }
    const c = creds[0];
    cfg = {
      imap_host: c.imap_host,
      imap_port: c.imap_port,
      imap_secure: c.imap_secure,
      imap_username: c.imap_username || c.email_address,
      password: c.password,
      email_address: c.email_address,
      smtp_host: c.smtp_host,
      smtp_port: c.smtp_port,
      smtp_secure: c.smtp_secure,
    };
  } else if (body.imap_host && body.password) {
    let companyId = body.company_id;
    if (!companyId) {
      const { data: profile } = await supabase.from("profiles").select("company_id").eq("id", userId).maybeSingle();
      companyId = profile?.company_id ?? undefined;
    }
    if (!companyId || !(await canAccessCompany(supabase, userId, companyId))) {
      return jsonResponse({ ok: false, error: "company_access_denied" }, 403);
    }
    try { await assertEmailConnection(supabase, companyId, userId, "imap", body.email_address ?? body.imap_username ?? null); }
    catch (error) { return emailAuthorizationResponse(error, CORS); }
    cfg = {
      imap_host: body.imap_host,
      imap_port: body.imap_port ?? 993,
      imap_secure: body.imap_secure ?? true,
      imap_username: body.imap_username || body.email_address || "",
      password: body.password,
      email_address: body.email_address,
      smtp_host: body.smtp_host,
      smtp_port: body.smtp_port,
      smtp_secure: body.smtp_secure,
    };
  } else {
    return jsonResponse({ ok: false, error: "connection_id or inline config required" }, 400);
  }

  // 1) IMAP (ricezione) — bloccante: senza IMAP non si legge nulla.
  try {
    await imapTestConnection({
      host: cfg.imap_host,
      port: cfg.imap_port,
      secure: cfg.imap_secure,
      username: cfg.imap_username,
      password: cfg.password,
    });
  } catch (e) {
    const msg = `IMAP (ricezione): ${e instanceof Error ? e.message : String(e)}`;
    if (connectionId) {
      await supabase.rpc("email_imap_record_test", {
        p_connection_id: connectionId, p_ok: false, p_error: msg.slice(0, 500),
      });
    }
    return jsonResponse({ ok: false, imap_ok: false, smtp_ok: false, error: msg }, 400);
  }

  // 2) SMTP (invio) — testato solo se l'host è fornito. Verifica host/porta/AUTH
  //    SENZA inviare email, così "Test connessione" garantisce anche l'invio.
  let smtpOk = false;
  let smtpError: string | null = null;
  if (cfg.smtp_host && cfg.smtp_port) {
    const r = await smtpTestConnection({
      host: cfg.smtp_host,
      port: cfg.smtp_port,
      secure: cfg.smtp_secure ?? false,
      username: cfg.imap_username,
      password: cfg.password,
    });
    smtpOk = r.ok;
    if (!r.ok) smtpError = `SMTP (invio): ${r.error ?? "verifica fallita"}`;
  }

  const allOk = smtpError === null;
  if (connectionId) {
    await supabase.rpc("email_imap_record_test", {
      p_connection_id: connectionId,
      p_ok: allOk,
      p_error: smtpError ? smtpError.slice(0, 500) : null,
    });
  }

  if (smtpError) {
    // IMAP ok ma SMTP no: l'utente potrà ricevere ma non inviare → segnaliamo.
    return jsonResponse({ ok: false, imap_ok: true, smtp_ok: false, error: smtpError }, 400);
  }
  return jsonResponse({
    ok: true,
    imap_ok: true,
    smtp_ok: smtpOk,
    message: smtpOk ? "Connessione IMAP e SMTP verificate" : "Connessione IMAP verificata",
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}
