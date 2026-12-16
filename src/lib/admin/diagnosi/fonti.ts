import { supabase } from "@/integrations/supabase/client";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import {
  day,
  rome,
  type Job,
  type Deal,
  type Quote,
  type Due,
} from "./indicatori";
type RecordKey = { company_id: string; id: string };
type Slice<T> = PromiseLike<{
  data: T[] | null;
  error: unknown;
  count: number | null;
}>;
export async function collect<T extends RecordKey>(
  company: string,
  read: (start: number, end: number) => Slice<T>,
) {
  const result: T[] = [];
  const ids = new Set<string>();
  let expected: number | undefined;
  do {
    const { error, count, data } = await read(
      result.length,
      result.length + 499,
    );
    if (
      error ||
      !data ||
      count == null ||
      (expected !== undefined && count !== expected) ||
      (!data.length && count > 0)
    )
      throw Error("Fonte incompleta");
    expected = count;
    for (const item of data) {
      if (item.company_id !== company || ids.has(item.id))
        throw Error("Perimetro non verificato");
      ids.add(item.id);
      result.push(item);
    }
  } while (result.length < expected);
  if (result.length !== expected) throw Error("Conteggio non coerente");
  return result;
}
export function sources(company: string, today: string, days: number) {
  const start = day(today, 1 - days);
  return {
    jobs: async (signal: AbortSignal) => {
      const orders = await collect<RecordKey & { created_at: string }>(
        company,
        (a, b) =>
          supabase
            .from("orders")
            .select("id,company_id,created_at", { count: "exact" })
            .eq("company_id", company)
            .is("deleted_at", null)
            .gte("created_at", day(start, -1))
            .order("id")
            .range(a, b)
            .abortSignal(signal),
      );
      const ids = new Set(
        orders
          .filter((o) => {
            const d = rome(new Date(o.created_at));
            return d >= start && d <= today;
          })
          .map((o) => o.id),
      );
      const total = ids.size;
      const rows = await leggiEconomiaCommesse<RecordKey & Job>([...ids], {
        signal,
        companyId: company,
        colonne:
          "company_id,id,preventivo_totale,consuntivo,margine,movimenti_magazzino_senza_costo",
      });
      for (const r of rows)
        if (r.company_id !== company || !ids.delete(r.id))
          throw Error("Perimetro commesse non verificato");
      return { rows, total };
    },
    sales: (signal: AbortSignal) =>
      collect<RecordKey & Deal>(company, (a, b) =>
        supabase
          .from("marketing_opportunities")
          .select("id,company_id,status,won_at,lost_at,source", {
            count: "exact",
          })
          .eq("company_id", company)
          .is("deleted_at", null)
          .in("status", ["won", "lost"])
          .order("id")
          .range(a, b)
          .abortSignal(signal),
      ),
    margins: (signal: AbortSignal) =>
      collect<RecordKey & Quote>(company, (a, b) =>
        supabase
          .from("quotes")
          .select(
            "id,company_id,parent_quote_id,revision_number,created_at,status,totale_costo_interno,margine_pct_snapshot",
            { count: "exact" },
          )
          .eq("company_id", company)
          .is("deleted_at", null)
          .order("id")
          .range(a, b)
          .abortSignal(signal),
      ),
    cash: (signal: AbortSignal) =>
      collect<RecordKey & Due>(company, (a, b) =>
        supabase
          .from("scadenze")
          .select(
            "id,company_id,amount,paid_amount,due_date,status,tipo,direction,is_previsionale",
            { count: "exact" },
          )
          .eq("company_id", company)
          .in("status", ["da_pagare", "parziale"])
          .order("id")
          .range(a, b)
          .abortSignal(signal),
      ),
    more: async (signal: AbortSignal) => {
      const requests = [
        supabase
          .from("order_work_phases")
          .select("id,orders!inner(company_id,deleted_at)", {
            count: "exact",
            head: true,
          })
          .eq("company_id", company)
          .eq("orders.company_id", company)
          .is("orders.deleted_at", null)
          .lt("end_date", today)
          .neq("status", "completata")
          .is("completata_il", null),
        supabase
          .from("purchase_orders")
          .select("id", { count: "exact", head: true })
          .eq("company_id", company)
          .in("status", ["inviato", "confermato", "parziale"])
          .lt("expected_delivery_date", today)
          .is("actual_delivery_date", null),
        supabase
          .from("hr_giornate")
          .select("id", { count: "exact", head: true })
          .eq("company_id", company)
          .gte("data", start)
          .lte("data", today)
          .eq("anomalia", true),
        supabase
          .from("customer_complaints")
          .select("id", { count: "exact", head: true })
          .eq("company_id", company)
          .is("resolved_at", null)
          .gte("created_at", start)
          .lt("created_at", day(today, 1)),
        supabase
          .from("company_costs")
          .select("id", { count: "exact", head: true })
          .eq("company_id", company)
          .is("annullato_il", null)
          .is("order_id", null)
          .gte("created_at", start)
          .lt("created_at", day(today, 1)),
      ];
      return Promise.all(
        requests.map(async (q) => {
          const { count, error } = await q.abortSignal(signal);
          return error ? null : count;
        }),
      );
    },
  };
}
