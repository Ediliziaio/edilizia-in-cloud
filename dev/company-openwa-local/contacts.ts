import { tenantPhone } from "../../supabase/functions/_shared/companyOpenWaPolicy.ts";
/** Read through the caller's RLS. Wildcards preserve formatted international numbers. */
export async function hostedPhoneContacts(
  reader: any,
  company: string,
  phone: string,
) {
  const canonical = tenantPhone(phone);
  if (!canonical) throw new Error("Invalid phone");
  const { data, error, count } = await reader.from("marketing_contacts").select(
    "id,phone,optout_whatsapp",
    { count: "exact" },
  ).eq("company_id", company).ilike(
    "phone",
    "%" + canonical.split("").join("%") + "%",
  ).range(0, 999);
  if (error || !Array.isArray(data) || count === null || count > 999) {
    throw new Error("Verifica opposizioni CRM non disponibile. Riprova.");
  }
  return data.filter((contact: any) =>
    tenantPhone(contact.phone) === canonical
  );
}
