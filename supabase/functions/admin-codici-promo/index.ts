// Codici promo del superadmin: ogni codice si crea, si accende e si spegne anche su Stripe (_shared/codiciPromo.ts).
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireRole } from "../_shared/auth.ts";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { conMetriche } from "../_shared/withMetrics.ts";
import { accendiSuStripe, clientStripe, ErrorePromo, scontoStripe, spegniSuStripe, utilizziSuStripe, type CodicePromo } from "../_shared/codiciPromo.ts";

Deno.serve(conMetriche("admin-codici-promo", async (req) => {
  const corsH = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsH });

  try {
    const { userId, supabaseAdmin: db } = await requireAuth(req, corsH);
    await requireRole(db, userId, ["super_admin"], corsH);
    const chiave = await getPlatformSetting("stripe_secret_key", "STRIPE_SECRET_KEY");
    if (!chiave) return errorResponse("Stripe non è collegato.", 400, corsH);
    const stripe = clientStripe(chiave);
    const body = await req.json().catch(() => ({}));

    const leggi = async (id: unknown): Promise<CodicePromo> => {
      const { data, error } = await db.from("promo_codes").select("*").eq("id", String(id)).maybeSingle();
      if (error) throw error;
      if (!data) throw new ErrorePromo("Codice non trovato.");
      return data as CodicePromo;
    };
    const scrivi = async (id: string, valori: Record<string, unknown>) => {
      const { error } = await db.from("promo_codes").update({ ...valori, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    };
    const accendi = async (c: CodicePromo) =>
      await scrivi(c.id, { stripe_coupon_id: await accendiSuStripe(stripe, c), is_active: true });

    if (body.azione === "crea") {
      const code = String(body.code ?? "").trim().toUpperCase();
      if (!/^[A-Z0-9_-]{2,40}$/.test(code)) throw new ErrorePromo("Nel codice usa solo lettere, numeri, trattino e trattino basso.");
      scontoStripe(body);
      const massimo = body.max_uses == null ? null : Number(body.max_uses);
      if (massimo !== null && !(Number.isInteger(massimo) && massimo > 0)) throw new ErrorePromo("Il numero di utilizzi deve essere almeno 1.");
      const fine = body.valid_until ? new Date(body.valid_until) : null;
      if (fine && !(fine.getTime() > Date.now())) throw new ErrorePromo("La scadenza deve essere nel futuro.");
      // Nasce spento: diventa attivo solo quando Stripe l'ha accettato. Se Stripe rifiuta resta in elenco, da riaccendere.
      const { data, error } = await db.from("promo_codes").insert({
        code, description: body.description || null, discount_type: body.discount_type, discount_value: Number(body.discount_value),
        max_uses: massimo, valid_until: fine?.toISOString() ?? null, is_active: false, created_by: userId,
      }).select("*").single();
      if (error?.code === "23505") throw new ErrorePromo(`Il codice ${code} esiste già.`);
      if (error) throw error;
      await accendi(data as CodicePromo);
      return jsonResponse({ ok: true }, 200, corsH);
    }

    if (body.azione === "accendi") {
      await accendi(await leggi(body.id));
      return jsonResponse({ ok: true }, 200, corsH);
    }

    if (body.azione === "spegni") {
      const c = await leggi(body.id);
      await spegniSuStripe(stripe, c);
      await scrivi(c.id, { is_active: false });
      return jsonResponse({ ok: true }, 200, corsH);
    }

    if (body.azione === "conta") {
      const { data, error } = await db.from("promo_codes").select("*").not("stripe_coupon_id", "is", null).limit(200);
      if (error) throw error;
      for (const c of data ?? []) {
        const usi = await utilizziSuStripe(stripe, c as CodicePromo);
        if (usi !== c.uses_count) await scrivi(c.id, { uses_count: usi });
      }
      return jsonResponse({ ok: true }, 200, corsH);
    }

    return errorResponse("Azione non riconosciuta.", 400, corsH);
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof ErrorePromo) return errorResponse(err.message, 400, corsH);
    console.error("[admin-codici-promo]", err);
    return errorResponse("Non riesco a salvare il codice. Riprova.", 500, corsH);
  }
}));
