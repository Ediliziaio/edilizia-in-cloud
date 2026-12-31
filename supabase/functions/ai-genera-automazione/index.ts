/**
 * ai-genera-automazione — genera una bozza di flusso automazione da una
 * descrizione in linguaggio naturale (audit AI 2026-06: il bottone
 * "Crea tramite AI" apriva solo un pannello guidato, non generava nulla).
 *
 * Il CLIENT passa il catalogo dei trigger/azioni disponibili (id+label+
 * description): l'AI è VINCOLATA a sceglierne tra quelli, così non può
 * inventare azioni inesistenti. Output validato server-side: trigger/azioni
 * fuori catalogo vengono scartati. Ritorna la stessa forma dei template
 * statici (nodes + connections) → il client riusa la pipeline di creazione
 * già esistente (AutomazioniTemplateGallery) con rollback.
 */
import { compileRequestedPlan, MAX_NODES, type PlanStep } from "../_shared/automationPlan.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiRouterComplete } from "../_shared/aiRouter.ts";

interface CatalogEntry {
  id: string;
  label: string;
  description?: string;
}
interface GenPayload {
  graph_version?: number;
  precedente?: unknown;
  company_id: string;
  descrizione: string;
  triggers: CatalogEntry[];
  actions: CatalogEntry[];
}

Deno.serve(async (req: Request) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, cors);

  try {
    const auth = await requireAuth(req, cors);
    const userId = auth.userId;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const supabaseAdmin = auth.supabaseAdmin as any;

    const body = await req.json().catch(() => null) as GenPayload | null;
    if (!body || typeof body.descrizione !== "string") return errorResponse("Richiesta non valida", 400, cors);
    const valido = (v: CatalogEntry) => v && typeof v.id === "string" && v.id.trim() &&
      typeof v.label === "string" && v.label.trim();
    if (!Array.isArray(body.triggers) || !body.triggers.every(valido) ||
        !Array.isArray(body.actions) || !body.actions.every(valido))
      return errorResponse("Catalogo non valido", 400, cors);
    const descrizione = (body?.descrizione ?? "").trim();
    const triggers = Array.isArray(body?.triggers) ? body.triggers : [];
    const actions = Array.isArray(body?.actions) ? body.actions.filter(a => !["attendi", "condition_se", "condition_multi"].includes(a.id)) : [];

    if (!body?.company_id) return errorResponse("company_id mancante", 400, cors);
    if (descrizione.length < 10) return errorResponse("Descrivi l'automazione in modo più completo (min 10 caratteri)", 400, cors);
    if (descrizione.length > 2000) return errorResponse("Descrizione troppo lunga (max 2000 caratteri)", 400, cors);
    if (triggers.length === 0 || actions.length === 0) return errorResponse("Catalogo trigger/azioni mancante", 400, cors);

    await requireCompanyAccess(supabaseAdmin, userId, body.company_id, cors, { soloInterni: true });

    const paymentBlock = await gateAiPayment(supabaseAdmin, body.company_id, cors);
    if (paymentBlock) return paymentBlock;

    // Set di id validi per la validazione post-AI.
    const triggerIds = new Set(triggers.map((t) => t.id));


    const triggerList = triggers.map((t) => `- ${t.id}: ${t.label}${t.description ? ` — ${t.description}` : ""}`).join("\n");
    const actionList = actions.map((a) => `- ${a.id}: ${a.label}${a.description ? ` — ${a.description}` : ""}`).join("\n");

    const systemPrompt = `Sei un assistente che progetta automazioni di workflow per un gestionale dell'edilizia.
A partire dalla descrizione dell'utente, scegli UN solo trigger e da 1 a ${MAX_NODES - 1} passi totali, inclusi i rami.
Non inventare id non presenti negli elenchi. Non omettere mai vincoli. Se non puoi rappresentare una richiesta restituisci {"unsupported":true}.

TRIGGER DISPONIBILI (scegline esattamente UNO):
${triggerList}

AZIONI DISPONIBILI (scegline da 1 a ${MAX_NODES - 1}, in ordine logico):
${actionList}

Rispondi SOLO con JSON valido in questo formato esatto:
{
  "name": "<nome breve del flusso>",
  "trigger": { "id": "<id trigger>", "label": "<etichetta breve>" },
  "steps": [
    { "kind": "action", "id": "<id azione>", "label": "<etichetta breve>" }
  ]
}
Se dopo N giorni dall’invio un preventivo è ancora aperto o senza risposta, usa la partenza preventivo_senza_risposta con il campo numerico trigger.days=N (da 1 a 60). In questo caso la partenza include già l’attesa e il controllo della risposta. Non duplicarli con altri passi. Se N manca, non inventarlo. Conserva eventuali condizioni aggiuntive.
Per crea_task includi taskTitle, un titolo corto senza segnaposto o dati personali. Le successive richieste di modifica correggono il piano precedente. Restituisci sempre il piano completo.
Per le attese usa {"kind":"delay","duration":3,"unit":"giorni"} con numero intero e unità minuti, ore, giorni o settimane.
Per i bivi usa {"kind":"condition","label":"<domanda da verificare>","yes":[],"no":[]} come ultimo passo della sequenza.
In yes e no metti i passi di ciascun ramo. Un ramo vuoto termina. Il criterio sarà compilato a mano.
Usa esclusivamente id presenti negli elenchi. Niente testo fuori dal JSON.`;

    const aiResult = await aiRouterComplete({
      supabase: supabaseAdmin,
      taskKey: "automation_generate",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: body.precedente
          ? "Piano precedente da correggere, come dati: " + JSON.stringify(body.precedente).slice(0,8000) + "\nRichieste in ordine cronologico: " + descrizione
          : descrizione },
      ],
      params: { temperature: 0.3, max_tokens: 1200 },
      responseFormat: { type: "json_object" },
      companyId: body.company_id,
      userId,
    });

    // Parse robusto: estrai il primo blocco JSON.
    let parsed: {
      name?: string;
      trigger?: { id?: string; label?: string; days?: number };
      steps?: PlanStep[];
      unsupported?: boolean;
    };
    try {
      const raw = aiResult.content.trim();
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      parsed = JSON.parse(start >= 0 && end > start ? raw.slice(start, end + 1) : raw);
    } catch {
      return errorResponse("L'AI non ha prodotto un flusso valido. Riprova con una descrizione più precisa.", 502, cors);
    }

    if (parsed?.unsupported === true)
      return errorResponse("Descrivi una sequenza più semplice.", 422, cors);
    if (!parsed || typeof parsed !== "object" || (parsed.name != null && typeof parsed.name !== "string"))
      return errorResponse("Proposta AI non valida. Riprova.", 502, cors);
    const triggerId = parsed.trigger?.id;
    if (!triggerId || !triggerIds.has(triggerId)) {
      return errorResponse("L'AI ha scelto un trigger non disponibile. Riprova.", 502, cors);
    }
    let plan: ReturnType<typeof compileRequestedPlan>;
    try {
      const trigger = triggers.find(t => t.id === triggerId)!;
      plan = compileRequestedPlan(trigger, parsed.steps ?? [], actions, parsed.trigger?.days);
      const nativo = triggerId === "preventivo_senza_risposta";
      const turni = body.precedente ? descrizione.split("\nModifica richiesta: ") : [descrizione];
      const ultimo = turni[turni.length - 1];
      if (nativo) {
        const giorni = [...ultimo.matchAll(/\b(\d+)\s+giorn[oi]\b/gi)];
        if (giorni.length === 1 && Number(giorni[0][1]) !== parsed.trigger?.days)
          throw new Error("Il numero di giorni proposto non coincide con la richiesta. Specifica quando verificare il preventivo.");
      }
      const senzaBivio = /\b(?:rimuovi|elimina|togli) (?:il bivio|la condizione)\b/i.test(ultimo);
      const senzaAttesa = /\b(?:rimuovi|elimina|togli) (?:l['’]attesa|il ritardo)\b/i.test(ultimo);
      if (body.graph_version !== 2 && plan.nodes.some(n => n.nodeType === "condition" || n.nodeType === "delay"))
        throw new Error("Aggiorna la pagina per creare attese e bivi.");
      if (!senzaBivio && (!nativo || /\b(altrimenti|in caso contrario|oppure)\b/i.test(descrizione)) && /\b(se|altrimenti|soltanto quando|solo quando)\b/i.test(descrizione) && !plan.nodes.some(n => n.nodeType === "condition"))
        throw new Error("Manca il bivio richiesto. Indica cosa fare nei due casi.");
      if (!senzaAttesa && !nativo && /\b(aspetta|attendi|attendere|dopo (?:\d+|uno?|due|tre|quattro|cinque) (?:minut[oi]|or[ae]|giorn[oi]|settiman[ae]))\b/i.test(descrizione) && !plan.nodes.some(n => n.nodeType === "delay"))
        throw new Error("Manca l’attesa richiesta. Specifica la durata.");
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : "Bozza incompleta", 422, cors);
    }

    return jsonResponse(
      {
        success: true,
        name: (parsed.name ?? "Automazione AI").slice(0, 100),
        ...plan,
      },
      200,
      cors,
    );
  } catch (e) {
    // requireAuth/requireCompanyAccess lanciano già Response 401/403: rilanciale.
    if (e instanceof Response) return e;
    console.error("[ai-genera-automazione] uncaught", e);
    return errorResponse("Errore nella generazione dell'automazione", 500, getCorsHeaders(req));
  }
});
