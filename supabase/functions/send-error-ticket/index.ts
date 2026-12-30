// Segnalazioni manuali di errore. Accetta anche i vecchi client ma scarta i dettagli liberi.
import { diagnosticaPagina } from "../_shared/diagnosticaPagina.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Destinatario fisso super-admin
const SUPER_ADMIN_EMAIL = "notificheotm@gmail.com";

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405, corsHeaders);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    // ─── Auth utente — opzionale ma preferita per identificare il segnalante ──
    let userId: string | null = null;
    let userEmail: string | null = null;
    let userName: string | null = null;
    let companyId: string | null = null;
    let companyName: string | null = null;

    const authHeader = req.headers.get("Authorization");
    if (authHeader) {
      const token = authHeader.replace("Bearer ", "");
      const { data: userResp } = await supabase.auth.getUser(token);
      if (userResp.user) {
        userId = userResp.user.id;
        userEmail = userResp.user.email ?? null;

        // Profile + company name
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("first_name, last_name, company_id")
          .eq("id", userId)
          .maybeSingle();
        if (profileError) console.error("[send-error-ticket] profilo non leggibile");
        if (profile) {
          userName = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || null;
          companyId = profile.company_id as string | null;
          if (companyId) {
            const { data: comp } = await supabase
              .from("companies")
              .select("name")
              .eq("id", companyId)
              .maybeSingle();
            companyName = (comp?.name as string | null) ?? null;
          }
        }
      }
    }

    // ─── Parse body ───────────────────────────────────────────────────────
    const input = await req.json();
    if (typeof input?.error_message !== "string" || !input.error_message || typeof input.url !== "string" || !input.url) {
      return json({ error: "invalid_ticket" }, 400, corsHeaders);
    }
    const body = diagnosticaPagina(input.error_name, input.url);

    const timestamp = new Date().toISOString();
    const userLabel = userName || userEmail || "Utente anonimo";
    const companyLabel = companyName || "Azienda sconosciuta";

    // ─── Log su system_health_metrics ─────────────────────────────────────
    let ticketId: string | null = null;
    try {
      const { data: inserted, error: insertError } = await supabase
        .from("system_health_metrics")
        .insert({
          metric_type: "error_ticket_user",
          function_name: "ErrorBoundary",
          error_message: `[TICKET] ${body.error_name || "Error"}: ${body.error_message.substring(0, 400)}`,
          metadata: {
            ticket_opened: true,
            user_id: userId,
            user_name: userName,
            user_email: userEmail,
            company_id: companyId,
            company_name: companyName,
            url: body.url,
            timestamp,
          },
        })
        .select("id")
        .maybeSingle();
      if (insertError) {
        console.error("[send-error-ticket] insert_failed");
      } else if (typeof inserted?.id === "string" && inserted.id.trim()) {
        ticketId = inserted.id.trim();
      } else {
        console.error("[send-error-ticket] missing_id");
      }
    } catch {
      console.error("[send-error-ticket] insert_exception");
    }
    if (!ticketId) {
      return json({ ok: false, ticket_id: null, emailed: false, error: "ticket_unconfirmed" }, 500, corsHeaders);
    }

    // ─── Email al super admin, dal mittente comune ────────────────────────
    let emailed = false;
    try {
      const subject = `Errore EiC — ${companyLabel} — ${body.url}`;
      const html = buildEmailHtml({
        userLabel,
        userEmail,
        companyLabel,
        companyId,
        url: body.url,
        errorName: body.error_name,
        errorMessage: body.error_message,
        timestamp,
        ticketId,
      });

      const inviata = await sendEmailUnified({
        companyId: null,
        stream: "transactional",
        to: [SUPER_ADMIN_EMAIL],
        subject,
        html,
        replyTo: userEmail || undefined,
        templateName: "segnalazione_errore",
        adminClient: supabase,
        metadata: { ticket_id: ticketId, company_id: companyId },
      });
      emailed = inviata.ok;
      if (!inviata.ok) console.error("[send-error-ticket] email non inviata", inviata.status);
    } catch {
      console.error("[send-error-ticket] email send failed");
    }

    return json({ ok: true, ticket_id: ticketId, emailed }, 200, corsHeaders);
  } catch {
    console.error("[send-error-ticket] error");
    return json(
      { error: "ticket_unconfirmed" },
      500,
      corsHeaders,
    );
  }
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface EmailParams {
  userLabel: string;
  userEmail: string | null;
  companyLabel: string;
  companyId: string | null;
  url: string;
  errorName: string;
  errorMessage: string;
  timestamp: string;
  ticketId: string | null;
}

function buildEmailHtml(p: EmailParams): string {
  const path = p.url;
  const userEmailLine = p.userEmail ? ` (${escapeHtml(p.userEmail)})` : "";
  return `<!DOCTYPE html>
<html lang="it">
<head><meta charset="UTF-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:680px;margin:0 auto;padding:24px;background:#f8f9fa;color:#111">
  <div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:32px">
    <div style="display:inline-block;background:#fee2e2;color:#991b1b;padding:6px 12px;border-radius:6px;font-size:12px;font-weight:600;margin-bottom:16px">🚨 ERRORE PAGINA</div>

    <h1 style="font-size:22px;margin:0 0 8px;color:#111">Un utente ha aperto un ticket assistenza</h1>
    <p style="color:#6b7280;font-size:14px;margin:0 0 24px">Il bottone "Invia ticket" è stato cliccato dalla schermata di errore dell'app.</p>

    <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
      <tr><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;width:140px;font-size:13px">Utente</td>
          <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;font-weight:600;font-size:14px">${escapeHtml(p.userLabel)}${userEmailLine}</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;font-size:13px">Azienda</td>
          <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;font-weight:600;font-size:14px">${escapeHtml(p.companyLabel)}${p.companyId ? ` <span style="color:#9ca3af;font-weight:400;font-family:monospace;font-size:11px">${escapeHtml(p.companyId.substring(0, 8))}…</span>` : ""}</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;font-size:13px">Pagina</td>
          <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;font-family:monospace;font-size:13px;color:#dc2626">${escapeHtml(path)}</td></tr>
      <tr><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;font-size:13px">Quando</td>
          <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;font-size:13px">${escapeHtml(p.timestamp)}</td></tr>
      ${p.ticketId ? `<tr><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;font-size:13px">Ticket ID</td><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;font-family:monospace;font-size:11px">${escapeHtml(p.ticketId)}</td></tr>` : ""}
    </table>

    <h2 style="font-size:14px;margin:24px 0 8px;color:#374151">Errore</h2>
    <pre style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:12px;color:#991b1b;font-size:12px;overflow-x:auto;margin:0;white-space:pre-wrap;word-break:break-word"><strong>${escapeHtml(p.errorName || "Error")}</strong>: ${escapeHtml(p.errorMessage)}</pre>

    <p style="font-size:11px;color:#9ca3af;margin:24px 0 0;text-align:center">Inviato automaticamente da EdiliziaInCloud · ErrorBoundary</p>
  </div>
</body>
</html>`;
}

function json(payload: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
