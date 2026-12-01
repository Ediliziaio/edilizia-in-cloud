import { tenantPhone, validUuid } from "./companyOpenWaPolicy.ts";
export const COMPANY_WA_CONTEXT_PERMISSIONS: Record<string, string[]> = {
  customer: ["can_edit_customers"],
  opportunity: ["can_edit_marketing_opportunities", "can_edit_marketing"],
  appointment: ["can_edit_orders", "can_edit_marketing_opportunities"],
  quote: ["can_edit_preventivi"],
  order: ["can_edit_orders"],
  supplier: ["can_manage_suppliers"],
  employee: ["can_edit_operai", "can_edit_persone"],
  team: ["can_edit_settings_orders"],
};
export class CompanyWaContextError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
/** Company predicates apply to every hop, including referenced contacts/customers. */
export async function resolveCompanyWaContext(
  admin: any,
  company: string,
  context: { type: string; id: string },
  actor: string,
  authorize: (a: any, u: string, c: string, p: string[]) => Promise<void>,
  readClient:any=admin,
): Promise<
  { phone: string; contactId: string | null; type: string; id: string }
> {
  if (
    !COMPANY_WA_CONTEXT_PERMISSIONS[context?.type] || !validUuid(context?.id)
  ) throw new CompanyWaContextError(400, "Contesto non valido.");
  await authorize(
    admin,
    actor,
    company,
    COMPANY_WA_CONTEXT_PERMISSIONS[context.type],
  );
  const read = async (table: string, id: string) => {
    const { data, error } = await readClient.from(table).select("*").eq("id", id).eq(
      "company_id",
      company,
    ).maybeSingle();
    if (error) {
      throw new CompanyWaContextError(503, "Dati non disponibili. Riprova.");
    }
    if (!data) {
      throw new CompanyWaContextError(
        404,
        "Elemento non trovato per questa azienda.",
      );
    }
    return data;
  };
  let phone: string | null = null, contactId: string | null = null;
  const contact = async (id: string) => {
    const c = await read("marketing_contacts", id);
    if (c.optout_whatsapp) {
      throw new CompanyWaContextError(
        403,
        "Il destinatario ha rinunciato ai messaggi WhatsApp.",
      );
    }
    contactId = c.id;
    return tenantPhone(c.phone);
  };
  const customer = async (id: string) => {
    const c = await read("profiles", id);
    if (c.marketing_contact_id) {
      const fromContact = await contact(c.marketing_contact_id);
      return tenantPhone(c.phone) ?? fromContact;
    }
    return tenantPhone(c.phone);
  };
  const order = async (id: string) => {
    const o = await read("orders", id);
    return o.customer_id
      ? (await customer(o.customer_id)) ?? tenantPhone(o.client_phone)
      : tenantPhone(o.client_phone);
  };
  switch (context.type) {
    case "customer":
      phone = await customer(context.id);
      break;
    case "opportunity": {
      const o = await read("marketing_opportunities", context.id);
      if (o.contact_id) phone = await contact(o.contact_id);
      break;
    }
    case "quote": {
      const q = await read("quotes", context.id);
      phone = q.contact_id
        ? await contact(q.contact_id)
        : tenantPhone(q.client_phone);
      break;
    }
    case "order":
      phone = await order(context.id);
      break;
    case "appointment": {
      await authorize(admin, actor, company, [
        "can_view_calendar",
        "can_view_marketing_appointments",
      ]);
      const a = await read("appointments", context.id);
      if (a.assigned_to !== actor && a.created_by !== actor) {
        await authorize(admin, actor, company, ["can_view_all_team_calendar"]);
      }
      phone = a.contact_id
        ? await contact(a.contact_id)
        : a.order_id
        ? await order(a.order_id)
        : null;
      break;
    }
    case "supplier": {
      const s = await read("suppliers", context.id);
      if (s.is_active === false) {
        throw new CompanyWaContextError(409, "Fornitore non attivo.");
      }
      phone = tenantPhone(s.contact_phone ?? s.phone);
      break;
    }
    case "employee": {
      const e = await read("employees", context.id);
      if (e.role_type === "staff_interno") {
        await authorize(admin, actor, company, ["can_edit_persone"]);
      }
      if (e.is_active === false) {
        throw new CompanyWaContextError(409, "Persona non attiva.");
      }
      phone = tenantPhone(e.phone_whatsapp ?? e.phone);
      break;
    }
    case "team": {
      const t = await read("external_teams", context.id);
      if (t.is_active === false) {
        throw new CompanyWaContextError(409, "Squadra non attiva.");
      }
      phone = tenantPhone(t.phone);
      break;
    }
  }
  if (!phone) {
    throw new CompanyWaContextError(
      409,
      "Nessun numero WhatsApp valido per questo elemento.",
    );
  }
  // The native record's phone is authoritative. Never substitute a different
  // CRM contact phone just to preserve a timeline link.
  if (contactId) {
    const c = await read("marketing_contacts", contactId);
    if (tenantPhone(c.phone) !== phone) contactId = null;
  }
  return { phone, contactId, type: context.type, id: context.id };
}

export async function authorizeCompanyWaContextRecord(
  admin: any,
  company: string,
  context: { type: string; id: string },
  actor: string,
  authorize: (a: any, u: string, c: string, p: string[]) => Promise<void>,
  readClient:any=admin,
) {
  if (
    !COMPANY_WA_CONTEXT_PERMISSIONS[context?.type] || !validUuid(context?.id)
  ) throw new CompanyWaContextError(400, "Contesto non valido.");
  await authorize(
    admin,
    actor,
    company,
    COMPANY_WA_CONTEXT_PERMISSIONS[context.type],
  );
  const tables: Record<string, string> = {
    customer: "profiles",
    opportunity: "marketing_opportunities",
    appointment: "appointments",
    quote: "quotes",
    order: "orders",
    supplier: "suppliers",
    employee: "employees",
    team: "external_teams",
  };
  const { data, error } = await readClient.from(tables[context.type]).select("*").eq(
    "id",
    context.id,
  ).eq("company_id", company).maybeSingle();
  if (error) throw new CompanyWaContextError(503, "Dati non disponibili.");
  if (!data) {
    throw new CompanyWaContextError(
      404,
      "Elemento non trovato per questa azienda.",
    );
  }
  if (context.type === "employee" && data.role_type === "staff_interno") {
    await authorize(admin, actor, company, ["can_edit_persone"]);
  }
  if (context.type === "appointment") {
    await authorize(admin, actor, company, [
      "can_view_calendar",
      "can_view_marketing_appointments",
    ]);
    if (data.assigned_to !== actor && data.created_by !== actor) {
      await authorize(admin, actor, company, ["can_view_all_team_calendar"]);
    }
  }
  return data;
}
