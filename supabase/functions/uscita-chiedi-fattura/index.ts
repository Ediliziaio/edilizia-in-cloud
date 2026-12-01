/**
 * uscita-chiedi-fattura — l'email che chiede al fornitore la fattura che non ci
 * è mai arrivata (01/12/2026, lotto 4 del piano Ri.Ba.).
 *
 * Nella coda delle uscite senza documento ci sono righe che non hanno nessun
 * documento candidato: quel bonifico uscito è l'unica traccia che esista di una
 * fattura che non abbiamo. Qui si scrive l'email per chiederla — con la data,
 * l'importo e la causale del movimento, che sono i soli riferimenti che il
 * fornitore può riconoscere — e la rilegge e la manda una persona. L'AI scrive
 * il testo e nient'altro: non decide a chi, non decide se mandarla.
 *
 * POST { movimento_id: uuid, fornitore_id?: uuid }
 * → { oggetto, testo, destinatario: { nome, email } , modello }
 *
 * L'azienda la decide il server, leggendo il movimento (mai il corpo della
 * richiesta): è la regola di `docs/ai-addebiti-censimento.md`. Il costo passa
 * da `aiRouterComplete`, quindi è addebitato all'azienda che lo ha chiesto, e
 * la chiave di idempotenza è il movimento: riaprire lo stesso suggerimento non
 * si paga due volte.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import { aiRouterComplete } from "../_shared/aiRouter.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const euro = (n: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(n);

const dataIt = (d: string | null) => {
  if (!d) return "";
  const [a, m, g] = d.split("-");
  return g && m && a ? `${g}/${m}/${a}` : d;
};

Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsH });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, corsH);

  try {
    const { userId, supabaseAdmin: admin } = await requireAuth(req, corsH);
    const body = await req.json().catch(() => ({}));
    const movimentoId = typeof body?.movimento_id === "string" ? body.movimento_id : "";
    const fornitoreId = typeof body?.fornitore_id === "string" ? body.fornitore_id : null;
    if (!UUID.test(movimentoId)) return errorResponse("movimento_id mancante o non valido", 400, corsH);
    if (fornitoreId && !UUID.test(fornitoreId)) return errorResponse("fornitore_id non valido", 400, corsH);

    // Client con il token dell'utente: se le regole di riga non gli fanno
    // vedere il movimento, non lo vede nemmeno questa funzione. È così che si
    // stabilisce l'azienda, non dal corpo della richiesta.
    const utente = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization")! } } },
    );

    const { data: mov } = await utente
      .from("bank_transactions")
      .select("id, company_id, booking_date, amount, description, currency")
      .eq("id", movimentoId)
      .maybeSingle();
    if (!mov) return errorResponse("Movimento non disponibile", 404, corsH);
    if (Number(mov.amount) >= 0) return errorResponse("Non è un'uscita", 400, corsH);

    const companyId: string = mov.company_id;

    // Lo stesso permesso che la coda chiede per mostrarsi.
    const { data: puo } = await utente.rpc("puo_gestire_scadenze", { _company_id: companyId });
    if (puo !== true) return errorResponse("Non hai il permesso di gestire i pagamenti", 403, corsH);

    let fornitore: { name: string | null; email: string | null; contact_email: string | null } | null = null;
    if (fornitoreId) {
      const { data } = await utente
        .from("suppliers")
        .select("name, email, contact_email")
        .eq("id", fornitoreId)
        .eq("company_id", companyId)
        .maybeSingle();
      fornitore = data ?? null;
    }

    const { data: azienda } = await utente
      .from("companies")
      .select("name")
      .eq("id", companyId)
      .maybeSingle();

    const importo = euro(Math.abs(Number(mov.amount)));
    const data = dataIt(mov.booking_date);
    const causale = String(mov.description ?? "").slice(0, 300);

    const system = `Scrivi l'email con cui un'impresa edile italiana chiede a un proprio fornitore la fattura di un pagamento che ha già fatto.
Il tono è quello di chi lavora con quel fornitore da tempo: cortese, breve, concreto. Niente «Spettabile», niente formule da circolare, niente scuse e niente toni di sollecito o di contestazione: non è un ritardo del fornitore, è una fattura che a noi non risulta arrivata.
Devi: dire che il pagamento è partito (data e importo), riportare la causale del bonifico come riferimento, chiedere la fattura (o la copia, se l'hanno già emessa) e chiedere di controllare che l'indirizzo PEC o SDI a cui la mandano sia quello giusto.
Da 4 a 7 frasi, paragrafi brevi. NON inventare numeri di fattura, date di scadenza o importi diversi da quelli che ti sono dati. NON aggiungere la firma: la mette chi manda.
Rispondi ESCLUSIVAMENTE con JSON valido: {"oggetto":"...","testo":"..."}`;

    const utenteMsg = [
      `Chi scrive: ${azienda?.name ?? "la nostra azienda"}.`,
      fornitore?.name ? `Fornitore: ${fornitore.name}.` : "Fornitore: non indicato.",
      `Pagamento uscito dal conto il ${data || "(data non disponibile)"} per ${importo}.`,
      causale ? `Causale del movimento in banca: «${causale}».` : "",
      "Di questo pagamento non risulta nessuna fattura registrata.",
    ].filter(Boolean).join("\n");

    const result = await aiRouterComplete({
      supabase: admin,
      taskKey: "uscita_chiedi_fattura",
      messages: [
        { role: "system", content: system },
        { role: "user", content: utenteMsg },
      ],
      responseFormat: { type: "json_object" },
      companyId,
      userId,
      params: { temperature: 0.4, max_tokens: 700 },
      // Rileggere lo stesso suggerimento non richiama il provider: la bozza è
      // la stessa, e non si paga due volte (censimento AI §9).
      idempotencyKey: `uscita_chiedi_fattura:${movimentoId}`,
      cacheKey: `uscita_chiedi_fattura:${movimentoId}`,
      cacheTtlDays: 7,
    });

    let parsed: { oggetto?: string; testo?: string } = {};
    try {
      parsed = JSON.parse(result.content);
    } catch {
      parsed = { testo: String(result.content ?? "").trim() };
    }

    return jsonResponse({
      ok: true,
      oggetto: String(parsed.oggetto ?? `Fattura del pagamento del ${data}`).slice(0, 200),
      testo: String(parsed.testo ?? "").slice(0, 4000),
      destinatario: {
        nome: fornitore?.name ?? null,
        email: fornitore?.email ?? fornitore?.contact_email ?? null,
      },
      modello: result.modelUsed,
    }, 200, corsH);
  } catch (e) {
    if (e instanceof Response) return e;
    const msg = e instanceof Error ? e.message : "Errore nella scrittura dell'email";
    console.error("[uscita-chiedi-fattura]", msg);
    return errorResponse(msg, 500, corsH);
  }
});
