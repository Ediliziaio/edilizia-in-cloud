import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAuth } from "../_shared/auth.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
Deno.serve(async (req: Request) => {
  const cors = getCorsHeaders(req),
    reply = (data: unknown, status = 200) =>
      Response.json(data, { status, headers: cors });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    await requireAuth(req, cors);
    const body = await req.json();
    const valid = (v: unknown) =>
      typeof v === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
    if (!valid(body.company_id) || !valid(body.message_id)) {
      return reply({ error: "Richiesta non valida" }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL")!,
      header = req.headers.get("Authorization")!;
    const reader = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: {
        headers: { Authorization: header, "x-azienda-scheda": body.company_id },
      },
      auth: { persistSession: false },
    });
    const source = await reader.rpc("authorization_whatsapp_media_source", {
      _company: body.company_id,
      _message: body.message_id,
    });
    if (source.error) {
      return reply({ error: "Impossibile verificare i permessi" }, 503);
    }
    if (
      typeof source.data !== "string" ||
      !source.data.startsWith(body.company_id + "/") ||
      source.data.includes("..")
    ) return reply({ error: "Operazione non autorizzata" }, 403);
    // The bucket and path come exclusively from the persisted, authorized row.
    const service = createClient(
      url,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const signed = await service.storage.from("whatsapp-media").createSignedUrl(
      source.data,
      60,
    );
    if (signed.error || !signed.data?.signedUrl) {
      return reply({ error: "Allegato non disponibile" }, 503);
    }
    return reply({ url: signed.data.signedUrl });
  } catch (error) {
    if (error instanceof Response) return error;
    return reply({ error: "Allegato non disponibile" }, 503);
  }
});
