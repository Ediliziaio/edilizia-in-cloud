// La ricerca delle guide è incerta: fra i titoli che ha trovato, un modello indica quelli giusti.
// Costo della piattaforma, mai addebitato alle aziende (docs/ai-addebiti-censimento.md). Qui non si salva il testo: lo registra la pagina.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, jsonResponse } from "../_shared/headers.ts";
import { aiRouterComplete } from "../_shared/aiRouter.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import { leggiRichiesta, leggiScelte, messaggi } from "../_shared/sceltaGuida.ts";

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return jsonResponse({ error: "Metodo non ammesso" }, 405, cors);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
  const servizio = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: chi, error } = await servizio.auth.getUser(jwt);
  if (error || !chi.user || chi.user.is_anonymous) return jsonResponse({ error: "Accesso richiesto" }, 401, cors);
  // Per spegnerla senza ripubblicare: la ricerca continua con il solo motore.
  if (Deno.env.get("GUIDE_SCELTA_AI") === "off") return jsonResponse({ scelte: null }, 200, cors);
  const richiesta = leggiRichiesta(await req.json().catch(() => null));
  if (!richiesta) return jsonResponse({ error: "Richiesta non valida" }, 400, cors);
  const limite = await checkRateLimit({ functionName: "guida-scelta", callerId: chi.user.id, maxCalls: 60, windowSeconds: 3600 });
  if (!limite.allowed) return jsonResponse({ scelte: null }, 200, cors);
  // Prima Sonnet: su 180 domande difficili mette al primo posto la guida giusta 165 volte, Haiku 156. Haiku è la riserva.
  for (const [modello, attesa] of [["anthropic/claude-sonnet-5.6", 9000], ["anthropic/claude-haiku-5.5", 6000]] as const) try {
    const { content } = await aiRouterComplete({
      supabase: servizio,
      taskKey: "guida_scelta",
      forceModel: modello,
      messages: messaggi(richiesta),
      // Il ragionamento breve sta dentro max_tokens. Con 300, il 31/12/2026, 9 risposte su 50 sono tornate vuote:
      // si paga ciò che il modello usa (in media 164 token), quindi il tetto largo non alza il costo delle altre.
      params: { reasoning: { effort: "low" }, max_tokens: 1200, timeoutMs: attesa },
      modelloUnico: true,
      preferLowLatency: true,
      motivo: "ricerca guide incerta",
    });
    const scelte = leggiScelte(content ?? "", richiesta.titoli.length);
    if (scelte) return jsonResponse({ scelte }, 200, cors);
  } catch (e) {
    console.error("[guida-scelta]", modello, e instanceof Error ? e.message : "errore");
  }
  return jsonResponse({ scelte: null }, 200, cors);
});
