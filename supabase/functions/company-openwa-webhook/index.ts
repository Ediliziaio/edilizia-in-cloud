// Gli invii dal telefono sono salvati senza attivare il bot in ingresso.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { leggiImpostazionePiattaformaEsito } from "../_shared/getPlatformSetting.ts";
import { createCompanyOpenWaWebhook } from "../_shared/companyOpenWaWebhook.ts";
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
Deno.serve(createCompanyOpenWaWebhook({
  admin,
  secret: async () => {
    const r = await leggiImpostazionePiattaformaEsito("openwa_webhook_secret");
    if (!r.letturaRiuscita || !r.valore.trim()) {
      throw new Error("Secret unavailable");
    }
    return r.valore.trim();
  },
}));
