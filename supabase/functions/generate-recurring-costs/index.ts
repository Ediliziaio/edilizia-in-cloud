import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { dateRicorrenti } from "../_shared/ricorrenzeCosti.ts";

import { getCorsHeaders, errorResponse } from "../_shared/headers.ts";
import { cronSecretValido } from "../_shared/cronAuth.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const body = await req.json().catch(() => ({}));
    const companyId = body?.company_id;

    const isCronCall = cronSecretValido(req);
    const errore = (message: string, status: number) =>
      errorResponse(message, status, getCorsHeaders(req));

    // Le chiamate manuali mantengono il JWT anche in scrittura, incluse le policy RLS.
    const supabase = isCronCall
      ? createClient(supabaseUrl, supabaseKey)
      : createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
          global: { headers: { Authorization: authHeader ?? "" } },
        });
    if (!isCronCall) {
      if (!authHeader) {
        console.error(
          "generate-recurring-costs: accesso non autorizzato (nessun auth)",
        );
        return errore("Non autorizzato", 401);
      }
      const token = authHeader.replace("Bearer ", "");

      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser(token);
      if (authError || !user) {
        return errore("Non autorizzato", 401);
      }
      if (!companyId || typeof companyId !== "string")
        return errore("Azienda richiesta", 400);
      const [accesso, lettura] = await Promise.all([
        supabase.rpc("user_can_access_company", { p_company_id: companyId }),
        supabase.rpc("utente_sola_lettura", { p_company_id: companyId }),
      ]);
      if (
        accesso.error ||
        lettura.error ||
        accesso.data !== true ||
        lettura.data !== false
      )
        return errore("Operazione non autorizzata", 403);
    }

    // Con il segreto del cron e senza azienda (il job mensile manda solo {"scheduled": true})
    // si generano i costi di TUTTE le aziende che ne hanno di ricorrenti. Prima rispondeva
    // «company_id richiesto» e il job non aveva mai generato niente (01/10/2026). Un utente,
    // invece, deve sempre indicare la sua azienda.
    let aziende: string[] = [];
    if (companyId) {
      aziende = [String(companyId)];
    } else if (isCronCall) {
      const ids = new Set<string>();
      for (let da = 0; ; da += 500) {
        const { data, error } = await supabase
          .from("company_costs")
          .select("company_id")
          .eq("recurrence_auto", true)
          .is("annullato_il", null)
          .neq("recurrence", "once")
          .order("id")
          .range(da, da + 499);
        if (error) throw error;
        for (const row of data ?? []) ids.add(row.company_id);
        if (!data || data.length < 500) break;
      }
      aziende = [...ids];
    } else {
      return new Response(JSON.stringify({ error: "company_id richiesto" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const generaPerAzienda = async (companyId: string): Promise<number> => {
      const oggi = new Date().toLocaleDateString("sv-SE", {
        timeZone: "Europe/Rome",
      });
      const dal = oggi.slice(0, 7) + "-01";
      const al = new Date(Date.UTC(+oggi.slice(0, 4), +oggi.slice(5, 7) + 2, 0))
        .toISOString()
        .slice(0, 10);
      let createdCount = 0;
      for (let da = 0; ; da += 500) {
        const { data: recurringCosts, error } = await supabase
          .from("company_costs")
          .select("*")
          .eq("company_id", companyId)
          .eq("recurrence_auto", true)
          .is("annullato_il", null)
          .neq("recurrence", "once")
          .order("id")
          .range(da, da + 499);
        if (error) throw error;
        const toInsert = [];
        for (const cost of recurringCosts ?? []) {
          const fine =
            cost.recurrence_end_date && cost.recurrence_end_date < al
              ? cost.recurrence_end_date
              : al;
          if (fine < oggi) continue;
          for (const dueDateStr of dateRicorrenti(
            cost.due_date,
            cost.recurrence,
            dal,
            fine,
          )) {
            toInsert.push({
              company_id: companyId,
              name: cost.name,
              cost_type: cost.cost_type,
              amount: cost.amount,
              category: cost.category,
              // L'occorrenza è la materializzazione di UN mese: nasce "once".
              // Se ereditasse "monthly", il run-rate dei fissi la conterebbe come
              // un costo mensile pieno in più a ogni giro del cron (madre + N
              // occorrenze = N+1 volte la stessa voce — il ×6 trovato nelle demo).
              recurrence: "once",
              due_date: dueDateStr,
              notes: cost.notes,
              supplier_id: cost.supplier_id,
              vat_rate: cost.vat_rate,
              // L'occorrenza porta con sé TUTTO il contesto del costo base:
              // prima perdeva commessa, riparto, sede e categoria di tesoreria —
              // ogni mese generato si staccava dal cantiere.
              order_id: cost.order_id ?? null,
              order_work_phase_id: cost.order_work_phase_id ?? null,
              mezzo_id: cost.mezzo_id ?? null,
              allocations: cost.allocations ?? null,
              sede_id: cost.sede_id ?? null,
              treasury_category_id: cost.treasury_category_id ?? null,
              payment_method: cost.payment_method ?? null,
              recurrence_auto: false,
            });
          }
        }

        for (let i = 0; i < toInsert.length; i += 500) {
          const { data: inserted, error: insertError } = await supabase
            .from("company_costs")
            .upsert(toInsert.slice(i, i + 500), {
              onConflict: "company_id,name,due_date",
              ignoreDuplicates: true,
            })
            .select("id");
          if (insertError) throw insertError;
          createdCount += inserted?.length ?? 0;
        }
        if (!recurringCosts || recurringCosts.length < 500) break;
      }
      if (isCronCall) {
        const settimanaFa = new Date(Date.parse(oggi) - 7 * 86400000)
          .toISOString()
          .slice(0, 10);
        const { count, error } = await supabase
          .from("company_costs")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .eq("is_paid", false)
          .is("annullato_il", null)
          .eq("recurrence", "monthly")
          .lt("due_date", settimanaFa);
        if (error) console.warn("Controllo scadenze non disponibile");
        else if (count)
          console.log(`[ALERT] ${count} costi ricorrenti in ritardo`);
      }
      return createdCount;
    };

    let createdCount = 0;
    const falliti: string[] = [];
    for (const id of aziende) {
      try {
        createdCount += await generaPerAzienda(id);
      } catch (e) {
        // Un'azienda con un problema non ferma le altre.
        if (!isCronCall)
          return errore(
            "Generazione non completata. Verifica autorizzazioni e scadenze.",
            400,
          );
        falliti.push(id);
        console.error(
          `generate-recurring-costs: azienda ${id}:`,
          e instanceof Error ? e.message : e,
        );
      }
    }

    return new Response(
      JSON.stringify({
        success: falliti.length === 0,
        created: createdCount,
        aziende: aziende.length,
        falliti: falliti.length,
      }),
      {
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Errore imprevisto";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});
