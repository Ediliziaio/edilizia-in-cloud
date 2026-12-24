/**
 * CrmChannelRoi — il ROI per canale alla Dan Kennedy: per ogni fonte, Spesa →
 * Lead → CPL → Ricavo → ROAS, ordinato per ROAS. Verde = scala, rosso = taglia.
 *
 * Dati reali: campaign_costs (spesa per fonte), marketing_contacts (lead per
 * fonte), opportunità vinte (ricavo, attribuito alla fonte del contatto).
 * Scoped a companyId + periodo. Fail-open onesto.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Radar } from "lucide-react";
import { cn } from "@/lib/utils";
import { Riquadro } from "./Riquadro";

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n || 0));
const DAY = 24 * 60 * 60 * 1000;
const prettify = (s: string) => s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();

interface Row {
  source: string;
  spend: number;
  leads: number;
  revenue: number;
}

export function CrmChannelRoi({ companyId, days }: { companyId: string; days: number }) {
  const [nowMs] = useState(() => Date.now());
  const sinceIso = useMemo(() => new Date(nowMs - days * DAY).toISOString(), [nowMs, days]);

  const q = useQuery({
    queryKey: ["crm-dash", "channel-roi", companyId, sinceIso],
    staleTime: 60_000,
    queryFn: async (): Promise<Row[]> => {
      // Prima: contatti scaricati con limit 5000 (su 89k+ = campione arbitrario)
      // e SENZA filtro periodo, mentre la spesa era per-periodo -> CPL e lead
      // per canale sballati. Ora: revenue = vinte NEL periodo con fonte del
      // contatto (batch .in sugli id, poche righe); lead = COUNT esatto per
      // fonte NEL periodo (una head-query per fonte mostrata, <=10).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const [costs, won] = await Promise.all([
        sb.from("campaign_costs").select("source,spend_amount,date").eq("company_id", companyId).gte("date", sinceIso.slice(0, 10)),
        supabase.from("marketing_opportunities").select("value,contact_id").eq("company_id", companyId).eq("status", "won").is("deleted_at", null).gte("won_at", sinceIso).limit(5000),
      ]);

      const wonRows = (won.data ?? []) as { value: number | null; contact_id: string | null }[];
      const contactIds = [...new Set(wonRows.map((w) => w.contact_id).filter(Boolean))] as string[];
      const srcByContact = new Map<string, string>();
      if (contactIds.length > 0) {
        const { data: cRows } = await supabase
          .from("marketing_contacts")
          .select("id,source,attr_source")
          .in("id", contactIds);
        for (const c of (cRows ?? []) as { id: string; source: string | null; attr_source: string | null }[]) {
          srcByContact.set(c.id, (c.source || c.attr_source || "Diretto").trim() || "Diretto");
        }
      }

      const m = new Map<string, Row>();
      const get = (s: string) => {
        const key = s || "Diretto";
        if (!m.has(key)) m.set(key, { source: key, spend: 0, leads: 0, revenue: 0 });
        return m.get(key)!;
      };
      for (const k of (costs.error ? [] : costs.data ?? []) as { source: string | null; spend_amount: number | null }[]) {
        get((k.source || "Diretto").trim() || "Diretto").spend += k.spend_amount ?? 0;
      }
      for (const w of wonRows) {
        const s = (w.contact_id && srcByContact.get(w.contact_id)) || "Diretto";
        get(s).revenue += w.value ?? 0;
      }

      // Lead nel periodo per ciascuna fonte con spesa o ricavo (count esatto).
      const sources = [...m.keys()];
      const leadCounts = await Promise.all(
        sources.map((src) => {
          const q = supabase
            .from("marketing_contacts")
            .select("id", { count: "exact", head: true })
            .eq("company_id", companyId)
            .gte("created_at", sinceIso);
          return src === "Diretto" ? q.is("source", null) : q.eq("source", src);
        }),
      );
      sources.forEach((src, i) => {
        const r = leadCounts[i];
        m.get(src)!.leads = r.error ? 0 : r.count ?? 0;
      });
      return [...m.values()].sort((a, b) => {
        const ra = a.spend > 0 ? a.revenue / a.spend : a.revenue > 0 ? Infinity : -1;
        const rb = b.spend > 0 ? b.revenue / b.spend : b.revenue > 0 ? Infinity : -1;
        return rb - ra;
      });
    },
  });

  const rows = (q.data ?? []).filter((r) => r.spend > 0 || r.revenue > 0 || r.leads > 0).slice(0, 7);
  const anyCost = (q.data ?? []).some((r) => r.spend > 0);

  return (
    <Riquadro titolo="ROI per canale" icona={Radar} nota={`ultimi ${days} giorni · scala i verdi, taglia i rossi`} tabella inAttesa={q.isLoading}
      vuoto={rows.length === 0 && "Nessuna spesa e nessuna vendita nel periodo: registra le spese per canale per confrontarli."}
      piede={!anyCost && "Registra le spese per canale per calcolare CPL e ROAS."}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Canale</TableHead>
            <TableHead className="text-right">Spesa</TableHead>
            <TableHead className="text-right">Lead</TableHead>
            <TableHead className="text-right">CPL</TableHead>
            <TableHead className="text-right">Ricavo</TableHead>
            <TableHead className="text-right">ROAS</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const roas = r.spend > 0 ? r.revenue / r.spend : null;
            const cpl = r.leads > 0 && r.spend > 0 ? r.spend / r.leads : null;
            return (
              <TableRow key={r.source}>
                <TableCell className="font-medium">{prettify(r.source)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.spend > 0 ? eur0(r.spend) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.leads}</TableCell>
                <TableCell className="text-right tabular-nums">{cpl != null ? eur0(cpl) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.revenue > 0 ? eur0(r.revenue) : "—"}</TableCell>
                <TableCell className={cn("text-right font-semibold tabular-nums", roas == null ? "text-muted-foreground" : roas >= 3 ? "text-emerald-700 dark:text-emerald-400" : roas >= 1 ? "text-orange-700 dark:text-orange-300" : "text-red-700 dark:text-red-400")}>
                  {roas != null ? `${roas.toFixed(1)}×` : "—"}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Riquadro>
  );
}
