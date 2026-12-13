import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

// main can deploy Edge Functions before the separate DB rollout. During that gap
// preserve the old sender only for companies with no customer-care line at all.
export async function checkSendConsent(
  db: SupabaseClient,
  company: string,
  phone: string,
  care: boolean,
) {
  const consent = await db.rpc("wa_care_consent", {
    p_company: company,
    p_phone: phone,
  });
  if (!consent.error) return consent.data === true ? "allowed" : "blocked";
  if (care || consent.error.code !== "PGRST202") return "unavailable";

  const probe = await db.from("wa_care_block").select("company_id").limit(0);
  if (probe.error?.code !== "PGRST205") return "unavailable";
  const lines = await db
    .from("ai_whatsapp_numbers")
    .select("id")
    .eq("company_id", company)
    .eq("purpose", "assistenza")
    .limit(1);
  if (lines.error || lines.data?.length !== 0) return "unavailable";

  const contact = await db.rpc("contatto_da_telefono", {
    p_company_id: company,
    p_telefono: phone,
  });
  if (contact.error) return "unavailable";
  if (contact.data === null) return "allowed";
  const crm = await db
    .from("marketing_contacts")
    .select("opt_out,optout_whatsapp,unsubscribed")
    .eq("company_id", company)
    .eq("id", contact.data)
    .maybeSingle();
  if (crm.error || !crm.data) return "unavailable";
  return crm.data.opt_out || crm.data.optout_whatsapp || crm.data.unsubscribed
    ? "blocked"
    : "allowed";
}
