// L'indirizzo a tempo di un video delle guide, solo per chi è entrato nel gestionale.
// Lo spazio «video-guide» non ha regole di lettura dal browser: si passa da qui.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, jsonResponse } from "../_shared/headers.ts";

const NOME = /^(guide|operative)\/[A-Za-z0-9_-]{1,140}\.mp4$/;

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return jsonResponse({ error: "Metodo non ammesso" }, 405, cors);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
  const servizio = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: chi, error } = await servizio.auth.getUser(jwt);
  if (error || !chi.user || chi.user.is_anonymous) return jsonResponse({ error: "Accedi per vedere il video" }, 401, cors);
  const file = ((await req.json().catch(() => ({}))) as { file?: unknown }).file;
  if (typeof file !== "string" || !NOME.test(file)) return jsonResponse({ error: "Video non valido" }, 400, cors);
  const firma = await servizio.storage.from("video-guide").createSignedUrl(file, 3600);
  if (firma.error) return jsonResponse({ error: "Video non disponibile" }, 404, cors);
  return jsonResponse({ url: firma.data.signedUrl }, 200, cors);
});
