// Le nuove linee richiedono anche message.sent per gli invii da telefono.
import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import { conArchivioDelServer } from "../_shared/archivioDelServer.ts";
import {
  authorizeCompanyOpenWa,
  requireCompanyOpenWaSuperAdmin,
} from "../_shared/companyOpenWaAuth.ts";
import { getOwaConfig, owaFetch } from "../_shared/openwaSend.ts";
import { leggiImpostazionePiattaformaEsito } from "../_shared/getPlatformSetting.ts";
import { createCompanyOpenWaHandler } from "../_shared/companyOpenWaHandler.ts";

const handler = createCompanyOpenWaHandler({
  authenticate: async (req) => {
    const a = await requireAuth(req, getCorsHeaders(req));
    // Gli allegati li legge solo il server, dopo il controllo sul messaggio (azione «media»).
    const server=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
    return {userId:a.userId,admin:conArchivioDelServer(a.supabaseAdmin,server,'company-openwa-media'),readClient:createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')!}},auth:{persistSession:false}})};
  },
  superAdmin: requireCompanyOpenWaSuperAdmin,
  authorize: authorizeCompanyOpenWa,
  authorizeRecord:(a,u,c,p,o)=>authorizeCompanyOpenWa(a,u,c,p,{...o,allowRowScoped:true}),
  remote: async (path, init) => {
    const cfg = await getOwaConfig();
    if (!cfg.baseUrl.startsWith("https://")) {
      throw new Error("Tenant gateway requires HTTPS");
    }
    return owaFetch(cfg, path, init, 12000);
  },
  webhook: async () => {
    const r = await leggiImpostazionePiattaformaEsito("openwa_webhook_secret");
    if (!r.letturaRiuscita || !r.valore.trim()) {
      throw new Error("Webhook secret unavailable");
    }
    return {
      url: `${
        Deno.env.get("SUPABASE_URL")
      }/functions/v1/company-openwa-webhook`,
      secret: r.valore.trim(),
    };
  },
});
Deno.serve((req) => handler(req, getCorsHeaders(req)));
