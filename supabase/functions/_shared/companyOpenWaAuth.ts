import { assertWhatsAppAction, WhatsAppPermissionError } from "./authorizationWhatsApp.ts";
import { requireRole } from "./auth.ts";
import { verifyCompanyAccess } from "./companyAuth.ts";

function denied(): never {
  throw new Response(
    JSON.stringify({
      error: "Non autorizzato per questa azienda o operazione.",
    }),
    { status: 403, headers: { "Content-Type": "application/json" } },
  );
}
async function activeProfile(admin: any, user: string) {
  const { data, error } = await admin.from("profiles").select("is_blocked").eq(
    "id",
    user,
  ).maybeSingle();
  if (error || !data || data.is_blocked) denied();
}
/** Applied to administrative requests too: a valid JWT cannot bypass a block. */
export async function requireCompanyOpenWaSuperAdmin(admin: any, user: string) {
  await activeProfile(admin, user);
  await requireRole(admin, user, ["super_admin"], {});
}
export async function authorizeCompanyOpenWa(
  admin:any,user:string,company:string,permissions:string[],options:{allowRowScoped?:boolean;capability?:1|2|3|4;capabilities?:(1|2|3|4)[];read?:boolean}={},
) {
  await activeProfile(admin, user);
  const { data: roles, error } = await admin.from("user_roles").select("role")
    .eq("user_id", user);
  if (error) denied();
  if (roles?.some((r: any) => r.role === "super_admin")) {
    await requireRole(admin, user, ["super_admin"], {});
    return;
  }
  try {
    await verifyCompanyAccess(admin, user, company);
  } catch {
    denied();
  }
  const scoped=await admin.from('staff_permissions').select('*').eq('company_id',company).eq('user_id',user).maybeSingle();
  if(scoped.error)denied();
  if((scoped.data?.only_assigned===true||scoped.data?.only_my_warehouse===true)&&!options.allowRowScoped)denied();
  if (options.capability || options.capabilities) {
    for (const capability of options.capabilities ?? [options.capability!]) {
      try {
        if (await assertWhatsAppAction(admin, company, user, capability, options.read === true)) return;
      } catch (error) {
        if (options.capabilities && error instanceof WhatsAppPermissionError && error.status === 403) continue;
        if (error instanceof WhatsAppPermissionError) throw new Response(JSON.stringify({ error: error.message }), { status: error.status, headers: { "Content-Type": "application/json" } });
        throw error;
      }
    }
  }
  for (const permission of permissions) {
    if(scoped.data?.sola_lettura===true&&/^can_(edit|manage|approve|delete)_/.test(permission))continue;
    const { data, error } = await admin.rpc("has_permission_for_company", {
      _user_id: user,
      _permission: permission,
      _company_id: company,
    });
    if (!error && data === true) return;
  }
  denied();
}
