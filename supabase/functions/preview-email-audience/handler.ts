import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { getSuppressedEmailMap } from "../_shared/emailSuppression.ts";
import { fetchCampaignContacts, screenAddresses } from "../send-email-campaign/audience.ts";
import { sentIds } from "../send-email-campaign/policy.ts";

// Solo lettura. Nessuna chiamata alla funzione di invio, neppure in caso di errore.
export async function previewAudience(req: Request): Promise<Response> {
  const headers = { ...getCorsHeaders(req), "Cache-Control": "no-store" };
  const fail = (status: number) => Response.json({ error: "Verifica non disponibile" }, { headers, status });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return fail(405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    if (!(await db.auth.getUser()).data.user) return fail(401);
    const input = await req.json();
    if (!input.campaignId || !input.companyId || !("segment" in input)) return fail(400);
    const { data: row, error } = await db.from("email_campaigns")
      .select("id,company_id,recipient_filter,reinvio_di").eq("id", input.campaignId)
      .eq("company_id", input.companyId).single();
    if (error || !row || row.reinvio_di) return fail(403);
    const result = await fetchCampaignContacts(db, row.company_id, input.segment, row.recipient_filter, true);
    if (result.error) return fail(400);
    const { unique, invalid, duplicates } = screenAddresses(result.contacts);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    // La spedizione usa il ruolo di servizio. Una visibilità CRM parziale
    // non deve produrre una conferma per un pubblico più piccolo del reale.
    const actual = await fetchCampaignContacts(admin, row.company_id, input.segment, row.recipient_filter, true);
    if (actual.error || actual.contacts.length !== result.contacts.length ||
        actual.contacts.some((r, i) => r.id !== result.contacts[i].id || r.email !== result.contacts[i].email)) {
      return fail(409);
    }
    const blocked = await getSuppressedEmailMap(admin, unique.map(r => r.email), row.company_id, "marketing", true);
    const sent = await sentIds((from,to) => admin.from("email_logs").select("contact_id")
      .eq("company_id", row.company_id).eq("campaign_id", row.id)
      .in("status", ["delivered","sent","opened","clicked"]).order("id").range(from,to));
    const allowed = unique.filter(r => !blocked.has(r.email));
    const remaining = allowed.filter(r => !sent.has(r.id));
    return Response.json({
      candidates: result.contacts.length, invalid, duplicates, suppressed: unique.length - allowed.length,
      alreadySent: allowed.length - remaining.length, eligible: remaining.length,
    }, { headers });
  } catch { return fail(503); }
}
