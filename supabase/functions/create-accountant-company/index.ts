import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import { gestisci } from "./creaAzienda.ts";

/**
 * create-accountant-company — il COMMERCIALISTA (titolare o amministratore di uno studio attivo)
 * crea una nuova azienda cliente, collegata subito al suo studio con delega operativa, oppure
 * rifà l'invito al titolare (`modo: "invito"`). La logica è in creaAzienda.ts: chiave del tentativo
 * (mai due aziende), partita IVA già in uso (nessun doppione), ritiro dell'azienda se il collegamento
 * fallisce, fasi registrate in studio_prese_in_carico. Il titolare, al primo accesso, conferma la delega.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });
  const corsH = getCorsHeaders(req);
  try {
    const { userId, supabaseAdmin: admin } = await requireAuth(req, corsH);
    const body = await req.json().catch(() => ({}));
    const origine = Deno.env.get("SITE_URL") || "https://app.ediliziaincloud.com";
    // La richiesta di collegamento passa dalla RPC col token di chi chiama: stessi controlli e stesso tetto della pagina.
    const utente = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const r = await gestisci(admin, userId, body ?? {}, origine, utente);
    return jsonResponse(r.corpo, r.stato, corsH);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("create-accountant-company error:", e);
    return errorResponse("Errore interno del server", 500, corsH);
  }
});
