import { isValidEmailAddress, normalizeEmailAddress } from "../_shared/emailSuppression.ts";
import { applyAudience, readAudience } from "./policy.ts";

export function screenAddresses<T extends { email?: string | null }>(contacts: T[]) {
  let invalid = 0;
  const seen = new Set<string>();
  const deduped: T[] = [];
  for (const contact of contacts) {
    if (!isValidEmailAddress(contact.email)) { invalid++; continue; }
    const email = normalizeEmailAddress(contact.email);
    if (seen.has(email)) continue;
    seen.add(email);
    deduped.push({ ...contact, email });
  }
  return { unique: deduped, invalid, duplicates: contacts.length - invalid - deduped.length };
}

export async function fetchCampaignContacts(
  adminClient: any,
  companyId: string,
  segmentJson: unknown,
  recipientFilter: unknown,
  preview = false,
): Promise<{ contacts: any[]; error: { message: string } | null }> {
  const PAGE_SIZE = 1000;
  const contacts: any[] = [];
  let seg, filter;
  try {
    seg = readAudience(segmentJson);
    filter = readAudience(recipientFilter, true);
  } catch {
    return { contacts, error: { message: "Controlla i filtri del segmento prima dell’invio" } };
  }

  for (let from = 0; ; from += PAGE_SIZE) {
    let query = adminClient
      .from("marketing_contacts")
      .select(preview ? "id, email" : "id, email, first_name, last_name, phone, city, province, company_name")
      .eq("company_id", companyId)
      // colonne reali: unsubscribed (globale) + optout_email (canale email)
      .is("deleted_at", null)
      .eq("unsubscribed", false)
      .not("optout_email", "is", true)
      .not("opt_out", "is", true)
      .not("email", "is", null)
      .order("id")
      .range(from, from + PAGE_SIZE - 1);

    query = applyAudience(query, seg, filter);

    const { data, error } = await query;
    if (error) return { contacts, error };
    contacts.push(...((data ?? []) as any[]));
    if (!data || data.length < PAGE_SIZE) break;
  }

  return { contacts, error: null };
}
