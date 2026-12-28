import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { aiRouterComplete } from "../_shared/aiRouter.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { esitoDaRisultatoRouter, registraEsitoLavoroAi } from "../_shared/esitoLavoroAi.ts";
import { conCostiDalleRighe } from "../_shared/costiPreventivo.mjs";
import { clientDelChiamante, richiediPermesso } from "../_shared/permessoChiamante.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  const corsH = getCorsHeaders(req);
  try {
    const { userId, supabaseAdmin } = await requireAuth(req, corsH);

    const body = await req.json();
    const {
      company_id,
      periodo_mesi = 12,
      domanda,
      solo_dati = false,
    }: {
      company_id: string;
      periodo_mesi?: number;
      domanda?: string;
      /** Solo i numeri per i riquadri in cima: non si chiama l'AI e non si paga niente. */
      solo_dati?: boolean;
    } = body;

    if (!company_id) return errorResponse("company_id obbligatorio", 400, corsH);
    await requireCompanyAccess(supabaseAdmin, userId, company_id, corsH);
    // Costi e margini di tutta l'azienda: solo chi la amministra. Nessuna schermata la chiama più.
    await richiediPermesso(clientDelChiamante(req, company_id), userId, company_id, ["__solo_amministratori__"], "vedere i margini dei preventivi", corsH);

    // Gate carta (audit AI 2026-06): strumento a costo senza controllo pagamento.
    const paymentBlock = await gateAiPayment(supabaseAdmin, company_id, corsH);
    if (paymentBlock) return paymentBlock;

    // Calculate date cutoff using proper month arithmetic
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - periodo_mesi);
    const cutoffDate = cutoff.toISOString();

    // I preventivi si leggono da `quotes`, non da `v_preventivo_analisi` (01/12/2026).
    // Quella vista è `security_invoker` e filtra su `get_my_company_id()`, che per il
    // service role è NULL: qui tornava SEMPRE zero righe e l'analisi girava a vuoto,
    // pagando la chiamata AI su un elenco vuoto. Il filtro per azienda va scritto a mano,
    // perché il service role non passa dalle regole di riga; l'appartenenza l'ha già
    // controllata `requireCompanyAccess` qui sopra.
    const { data: righeQuotes, error: prevErr } = await supabaseAdmin
      .from("quotes")
      .select(
        "id, source, subtotal, discount_percent, discount_amount, prezzo_manuale, quote_number, tipo_lavoro, status, created_at, signed_at, total, totale_costo_interno, totale_overhead, margine_totale_percentuale, client_name, client_company",
      )
      .eq("company_id", company_id)
      .in("status", ["accettata", "convertita"])
      .gte("created_at", cutoffDate)
      // Fuori i preventivi nel cestino, come fa l'elenco dei preventivi: finché la vista
      // tornava zero righe non si vedeva, ma senza questo filtro un preventivo accettato e
      // poi cestinato conterebbe nei riquadri e nel prompt, e i numeri di questa pagina
      // non tornerebbero con quelli dell'elenco.
      .is("deleted_at", null);

    if (prevErr) throw new Error(`Preventivi query error: ${prevErr.message}`);

    // Il costo che manca in testata si somma dalle righe: 0 è il valore di partenza, non un costo.
    const conCosti = await conCostiDalleRighe(supabaseAdmin, company_id, righeQuotes ?? []);

    // Stesse chiavi che la vista esponeva e che la pagina si aspetta, più il nome del
    // cliente, che nella vista non c'era: nel prompt usciva sempre «Cliente».
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const preventivi = conCosti.map((q: any) => ({
      quote_id: q.id as string,
      company_id,
      quote_number: q.quote_number as string | null,
      tipo_lavoro: q.tipo_lavoro as string | null,
      status: q.status as string | null,
      created_at: q.created_at as string | null,
      signed_at: q.signed_at as string | null,
      ricavo_totale: q.total as number | null,
      costo_totale: q.totale_costo_interno as number | null,
      overhead: q.totale_overhead as number | null,
      margine_pct: q.margine_totale_percentuale as number | null,
      cliente_nome: (q.client_company || q.client_name) as string | null,
    }));

    // Compute statistics
    const totalPreventivi = preventivi?.length ?? 0;

    const ricavoTotale = (preventivi ?? []).reduce(
      (sum: number, p: any) => sum + (p.ricavo_totale ?? 0),
      0
    );

    const marginiValidi = (preventivi ?? [])
      .map((p: any) => p.margine_pct)
      .filter((m: any) => m !== null && m !== undefined && !isNaN(m));

    // Compute actual median (not mean) to avoid outlier distortion
    const margineMediano = (() => {
      if (marginiValidi.length === 0) return 0;
      const sorted = [...marginiValidi].sort((a: number, b: number) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 !== 0
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;
    })();

    const valoreMediano = totalPreventivi > 0 ? ricavoTotale / totalPreventivi : 0;

    // Niente AI dove non serve. La pagina chiama questa funzione due volte: una al
    // caricamento per i soli riquadri in cima (`solo_dati`), una quando si chiede
    // l'analisi. Prima la prima chiamata pagava un'analisi che nessuno leggeva, e senza
    // preventivi si pagava un prompt vuoto. Un lavoro chiuso senza AI si registra, non si
    // paga (CLAUDE.md, «Ogni chiamata AI a pagamento ha un'azienda che la paga»).
    if (solo_dati || totalPreventivi === 0) {
      await registraEsitoLavoroAi(supabaseAdmin, {
        companyId: company_id,
        flusso: "analisi_preventivi",
        chiave: `${periodo_mesi}m`,
        esito: "senza_ai",
        chiamateAi: 0,
        motivo: solo_dati ? "richiesti i soli numeri" : "nessun preventivo nel periodo",
      });
      return jsonResponse({
        analisi: null,
        ai_meta: null,
        dati: {
          totalPreventivi,
          ricavoTotale,
          margineMediano,
          valoreMediano,
          preventivi: preventivi.slice(0, 30),
        },
      });
    }

    // Le righe dei preventivi servono solo al prompt: si leggono dopo il ramo qui sopra,
    // così chi chiede i soli numeri non paga nemmeno questa query.
    const quoteIds = preventivi.map((p) => p.quote_id);

    let prodottiStats: any[] | null = null;
    if (quoteIds.length > 0) {
      const { data } = await supabaseAdmin
        .from("quote_items")
        .select("name, item_category, prezzo_acquisto, quantity, unit_price, discount_percent, article_template_id")
        .in("quote_id", quoteIds)
        .not("article_template_id", "is", null)
        .limit(200);
      prodottiStats = data;
    }

    // Format preventivi for Claude
    const preventiviFormatted = (preventivi ?? [])
      .slice(0, 20)
      .map(
        (p: any) =>
          `- ${p.quote_number ?? "N/A"} | ${p.cliente_nome ?? "Cliente"} | €${(p.ricavo_totale ?? 0).toFixed(0)} | Margine:${p.margine_pct != null ? Number(p.margine_pct).toFixed(1) + "%" : "N/D"} | ${p.status} | ${p.created_at?.slice(0, 10) ?? "—"}`
      )
      .join("\n");

    // Group prodottiStats by name and compute rough margin
    const prodottiMap = new Map<
      string,
      { revenue: number; cost: number; qty: number }
    >();

    for (const item of prodottiStats ?? []) {
      const key = (item as any).name ?? "Sconosciuto";
      const existing = prodottiMap.get(key) ?? { revenue: 0, cost: 0, qty: 0 };
      const qty = (item as any).quantity ?? 0;
      const up = (item as any).unit_price ?? 0;
      const disc = (item as any).discount_percent ?? 0;
      const pa = (item as any).prezzo_acquisto ?? 0;
      existing.revenue += qty * up * (1 - disc / 100);
      existing.cost += qty * pa;
      existing.qty += qty;
      prodottiMap.set(key, existing);
    }

    const prodottiFormatted = Array.from(prodottiMap.entries())
      .map(([name, stats]) => {
        const margin =
          stats.revenue > 0
            ? (((stats.revenue - stats.cost) / stats.revenue) * 100).toFixed(1)
            : "N/D";
        return `- ${name}: ricavo €${stats.revenue.toFixed(0)}, margine ${margin}%, qty ${stats.qty.toFixed(0)}`;
      })
      .join("\n");

    // Call Claude API
    const userMessage = domanda
      ? `${domanda}\n\nDATA PREVENTIVI (ultimi ${periodo_mesi} mesi):\n${preventiviFormatted}\n\nSTATISTICHE:\nPreventivi analizzati: ${totalPreventivi}\nRicavo totale: €${ricavoTotale.toFixed(0)}\nMargine medio: ${margineMediano.toFixed(1)}%\nValore medio preventivo: €${valoreMediano.toFixed(0)}`
      : `Analizza questi dati preventivi degli ultimi ${periodo_mesi} mesi e rispondi a: 1) Quali prodotti mi fanno guadagnare di più? 2) Dove sto perdendo margine? 3) Cosa dovrei smettere di vendere? 4) Cosa dovrei spingere di più? 5) C'è qualcosa di anomalo?\n\nDATA PREVENTIVI:\n${preventiviFormatted}\n\nSTATISTICHE:\nPreventivi analizzati: ${totalPreventivi}\nRicavo totale: €${ricavoTotale.toFixed(0)}\nMargine medio: ${margineMediano.toFixed(1)}%\nValore medio: €${valoreMediano.toFixed(0)}`;

    // Migrato ad aiRouter: passa via OpenRouter, charged + ledger SuperAdmin
    let aiResult;
    try {
      const idempotencyKey = await buildStableAiIdempotencyKey("analisi_preventivi", [
        company_id,
        userId,
        periodo_mesi,
        domanda ?? null,
        userMessage,
      ]);
      aiResult = await aiRouterComplete({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        supabase: supabaseAdmin as any,
        taskKey: "preventivo_analisi",
        messages: [
          {
            role: "system",
            content: "Sei un CFO esperto di imprese edili italiane. Analizza i dati forniti e dai insights actionable concreti. Rispondi in italiano, sii diretto e specifico. Evita generalità. Usa paragrafi brevi con titoli in grassetto. Numeri formato italiano: € 1.234,56.",
          },
          { role: "user", content: userMessage },
        ],
        params: { temperature: 0.3, max_tokens: 1500 },
        companyId: company_id,
        userId,
        idempotencyKey,
      });
    } catch (err) {
      throw new Error(`AI Router error: ${err instanceof Error ? err.message : String(err)}`);
    }

    const claudeText = aiResult.content;
    if (!claudeText) {
      throw new Error("AI ha restituito una risposta vuota");
    }

    // Anche il ramo con l'AI va registrato, non solo quello senza: la chiave del lavoro è
    // il periodo, sempre la stessa, e scrivendo solo l'esito «senza_ai» questo flusso
    // sarebbe risultato per sempre chiuso senza AI in «Consumo AI del team».
    const esito = esitoDaRisultatoRouter(aiResult);
    await registraEsitoLavoroAi(supabaseAdmin, {
      companyId: company_id,
      flusso: "analisi_preventivi",
      chiave: `${periodo_mesi}m`,
      esito,
      chiamateAi: esito === "con_ai" ? 1 : 0,
    });

    return jsonResponse({
      analisi: claudeText as string,
      ai_meta: {
        model_used: aiResult.modelUsed,
        tokens_in: aiResult.promptTokens,
        tokens_out: aiResult.completionTokens,
        cost_billed_eur: aiResult.costBilledEur,
        ledger_id: aiResult.ledgerId,
      },
      dati: {
        totalPreventivi,
        ricavoTotale,
        margineMediano,
        valoreMediano,
        preventivi: preventivi.slice(0, 30),
      },
    });
  } catch (err) {
    if (err instanceof Response) return err;
    return errorResponse(err instanceof Error ? err.message : String(err));
  }
});
