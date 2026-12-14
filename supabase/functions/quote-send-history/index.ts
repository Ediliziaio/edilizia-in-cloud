import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import {
  errorResponse,
  getCorsHeaders,
  jsonResponse,
} from "../_shared/headers.ts";
import {
  cronologia,
  type Evento,
  type Log,
  type Firma,
  nome,
  type Profilo,
} from "./history.ts";

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") {
    return errorResponse("Metodo non consentito", 405, cors);
  }
  try {
    const { supabaseAdmin: admin, userId } = await requireAuth(req, cors);
    const { company_id, quote_id } = await req.json();
    if (
      ![company_id, quote_id].every((v) =>
        typeof v === "string" &&
        /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v)
      )
    ) return errorResponse("Dati non validi", 400, cors);
    await requireCompanyAccess(admin, userId, company_id, cors);
    const caller = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      {
        global: {
          headers: { Authorization: req.headers.get("Authorization") ?? "" },
        },
        auth: { persistSession: false },
      },
    );
    // Prima l'accesso alla riga con il token reale, poi solo il registro di quel documento.
    const { data: q, error } = await caller.from("quotes").select(
      "id,company_id,created_by",
    )
      .eq("company_id", company_id).eq("id", quote_id).is("deleted_at", null)
      .maybeSingle();
    if (error || !q) {
      return errorResponse("Preventivo non disponibile", 404, cors);
    }
    const logs = await admin.from("email_delivery_log")
      .select("id,recipient,status,sent_at,template_type,metadata")
      .eq("company_id", q.company_id).eq("metadata->>quote_id", q.id)
      .in("template_type", ["quote_signature", "quote_pdf_semplice"])
      .order("sent_at", { ascending: false }).order("id", { ascending: false })
      .limit(51);
    if (logs.error) throw logs.error;
    const rows: Log[] = logs.data ?? [];
    let firme: Firma[] = [], eventi: Evento[] = [];
    if (
      rows.some((r) =>
        r.template_type === "quote_signature" && !r.metadata?.quote_sender_name
      )
    ) {
      const result = await admin.from("signature_requests").select(
        "id,signer_email,created_by",
      )
        .eq("company_id", q.company_id).eq("quote_id", q.id).order(
          "created_at",
          { ascending: false },
        ).limit(100);
      firme = result.data ?? [];
      if (firme.length) {
        const audit = await admin.from("fea_audit_log").select(
          "request_id,created_at",
        )
          .eq("company_id", q.company_id).eq("evento", "link_inviato").in(
            "request_id",
            firme.map((f) => f.id),
          );
        eventi = audit.data ?? [];
      }
    }
    const ids = [
      ...new Set([
        q.created_by,
        ...firme.map((f) => f.created_by),
      ].filter(Boolean)),
    ];
    const persone: Profilo[] = ids.length
      ? (await caller.from("profiles").select("id,first_name,last_name").in(
        "id",
        ids,
      )).data ?? []
      : [];
    return jsonResponse(
      {
        autore: nome(persone, q.created_by),
        invii: cronologia(rows, firme, eventi, persone).slice(0, 50),
        altri: rows.length > 50,
      },
      200,
      cors,
    );
  } catch (e) {
    if (e instanceof Response) return e;
    return errorResponse("Cronologia non disponibile", 500, cors);
  }
});
