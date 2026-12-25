// Spedisce gli invii di massa WhatsApp programmati (cron ogni minuto). Le regole stanno in giro.ts.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cronSecretValido } from "../_shared/cronAuth.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";
import { giroInvii } from "./giro.ts";

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

serveConMetricheRapida("process-scheduled-broadcasts", async (req) => {
  if (!cronSecretValido(req)) return json({ error: "unauthorized" }, 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const chiave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const esito = await giroInvii({
    db: createClient(url, chiave),
    spedisci: async (corpo) => {
      const r = await fetch(`${url}/functions/v1/whatsapp-send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${chiave}` },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(40_000),
      });
      return { status: r.status, corpo: await r.json() };
    },
  });
  return json(esito);
});
