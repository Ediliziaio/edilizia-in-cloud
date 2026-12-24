// MP05-FIX — SuperAdmin: breakdown spesa/margine per-azienda.

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { cn } from "@/lib/utils";
import { Building2, Loader2 } from "lucide-react";

interface CompanyStats {
  company_id: string;
  n_calls: number;
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
  company_name?: string;
}

export function AdminAiPerCompanyTable() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "ai-by-company-30d"],
    refetchInterval: 60_000,
    queryFn: async () => {
      // Costi e margini non sono più leggibili dalle tabelle grezze (GRANT per
      // colonna, 15/11/2026): li somma la funzione riservata agli admin.
      const { data: righe, error } = await supabase.rpc("admin_ai_diretta_per_azienda", { p_giorni: 30 });
      if (error) throw error;
      const rows = (righe ?? []).map((r) => ({
        company_id: r.company_id, n_calls: Number(r.n_calls ?? 0),
        cost_real_eur: Number(r.cost_real_eur ?? 0), cost_billed_eur: Number(r.cost_billed_eur ?? 0), margin_eur: Number(r.margin_eur ?? 0),
      }));

      const map = new Map<string, CompanyStats>();
      for (const r of rows) {
        const id = r.company_id as string;
        const cur = map.get(id) ?? {
          company_id: id,
          n_calls: 0,
          cost_real_eur: 0,
          cost_billed_eur: 0,
          margin_eur: 0,
        };
        cur.n_calls += r.n_calls;
        cur.cost_real_eur += Number(r.cost_real_eur ?? 0);
        cur.cost_billed_eur += Number(r.cost_billed_eur ?? 0);
        cur.margin_eur += Number(r.margin_eur ?? 0);
        map.set(id, cur);
      }

      const stats = Array.from(map.values()).sort((a, b) => b.margin_eur - a.margin_eur);

      // Lookup nomi (batch)
      if (stats.length > 0) {
        const ids = stats.map((s) => s.company_id);
        const { data: companies } = await supabase
          .from("companies")
          .select("id, name")
          .in("id", ids);
        const nameMap = new Map(
          (companies ?? []).map((c) => [c.id, c.name as string]),
        );
        for (const s of stats) s.company_name = nameMap.get(s.company_id) ?? "—";
      }

      return stats;
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data?.length) return <Card><CardContent className="p-0"><StatoVuoto icona={Building2} titolo="Nessuna chiamata AI addebitata negli ultimi 30 giorni." /></CardContent></Card>;
  return (
    <Card className="overflow-hidden"><CardContent className="p-0">
      <h2 className="border-b px-3 py-2 text-sm font-semibold">Margine per azienda, ultimi 30 giorni</h2>
      <Table>
        <TableHeader>
          <TableRow className="whitespace-nowrap">
            <TableHead>Azienda</TableHead>
            <TableHead className="text-right">Chiamate</TableHead>
            <TableHead className="text-right">Costo reale</TableHead>
            <TableHead className="text-right">Fatturato</TableHead>
            <TableHead className="text-right">Margine</TableHead>
            <TableHead className="text-right">Margine %</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((s) => (
            <TableRow key={s.company_id} className="whitespace-nowrap">
              <TableCell className="max-w-72 truncate font-medium" title={s.company_name}>{s.company_name}</TableCell>
              <TableCell className="text-right tabular-nums">{s.n_calls}</TableCell>
              <TableCell className="text-right tabular-nums">€ {s.cost_real_eur.toFixed(4)}</TableCell>
              <TableCell className="text-right tabular-nums">€ {s.cost_billed_eur.toFixed(4)}</TableCell>
              <TableCell className={cn("text-right font-medium tabular-nums", s.margin_eur < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>€ {s.margin_eur.toFixed(4)}</TableCell>
              <TableCell className="text-right tabular-nums">{s.cost_billed_eur > 0 ? ((s.margin_eur / s.cost_billed_eur) * 100).toFixed(1) : "0"}%</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </CardContent></Card>
  );
}
