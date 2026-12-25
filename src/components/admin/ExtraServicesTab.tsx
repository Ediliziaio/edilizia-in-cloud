/**
 * ExtraServicesTab — P&L unificato dei servizi extra rivenduti.
 *
 * Tab "Servizi Extra" del Revenue Platform (super admin): per ogni servizio
 * (SMS, WhatsApp, Email, AI, Render) mostra ricavo incassato dalle aziende,
 * costo provider pagato dalla piattaforma e margine — "mi entrano 10€ da
 * SMS, ne ho pagati 3 al provider".
 *
 * Fonte: RPC get_extra_services_economics(_from,_to) — SECURITY DEFINER con
 * guard super_admin. WhatsApp ed Email hanno il costo provider non tracciato
 * a DB (fatturazione Meta diretta / piano Resend): mostrati come "n.d." e
 * ESCLUSI dal margine totale per non gonfiarlo.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { subDays, startOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { MessageSquare, Mail, Sparkles, Zap, Smartphone, Coins, type LucideIcon } from "lucide-react";

const eur = (v: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(v);

interface ServizioRow {
  key: string;
  label: string;
  revenue: number;
  cost: number | null;
  cost_tracked: boolean;
  cost_note?: string;
  n_operazioni: number;
}

interface EconomicsData {
  servizi: ServizioRow[];
  totals: { revenue: number; cost_tracked: number; margin_tracked: number };
}

const SERVICE_ICONS: Record<string, LucideIcon> = { sms: Smartphone, whatsapp: MessageSquare, email: Mail, ai: Zap, render: Sparkles };

type Periodo = "30d" | "mese" | "90d";

function periodoRange(p: Periodo): { from: Date; to: Date } {
  const to = new Date();
  if (p === "mese") return { from: startOfMonth(to), to };
  if (p === "90d") return { from: subDays(to, 90), to };
  return { from: subDays(to, 30), to };
}

export default function ExtraServicesTab() {
  const [periodo, setPeriodo] = useState<Periodo>("30d");

  const { data, isLoading } = useQuery({
    queryKey: ["extra-services-economics", periodo],
    queryFn: async (): Promise<EconomicsData> => {
      const { from, to } = periodoRange(periodo);
      const { data, error } = await supabase.rpc("get_extra_services_economics" as never, {
        _from: from.toISOString(),
        _to: to.toISOString(),
      } as never);
      if (error) throw error;
      const parsed = data as unknown as EconomicsData;
      return {
        servizi: (parsed.servizi ?? []).map((s) => ({
          ...s,
          revenue: Number(s.revenue ?? 0),
          cost: s.cost == null ? null : Number(s.cost),
          n_operazioni: Number(s.n_operazioni ?? 0),
        })),
        totals: {
          revenue: Number(parsed.totals?.revenue ?? 0),
          cost_tracked: Number(parsed.totals?.cost_tracked ?? 0),
          margin_tracked: Number(parsed.totals?.margin_tracked ?? 0),
        },
      };
    },
    staleTime: 2 * 60 * 1000,
  });

  const totals = data?.totals;
  const marginPct = totals && totals.revenue > 0 ? (totals.margin_tracked / totals.revenue) * 100 : 0;

  return (
    <>
      <NumeriPagina titolo="Servizi extra" icona={Coins} inAttesa={isLoading} numeri={[
        { nome: "Ricavo", valore: eur(totals?.revenue ?? 0), spiega: "Incassato dalle aziende nel periodo: servizi rivenduti oltre il piano, abbonamenti esclusi" },
        { nome: "Costo provider", valore: eur(totals?.cost_tracked ?? 0), spiega: "Telnyx + OpenRouter/OpenAI + render API" },
        { nome: "Margine", valore: eur(totals?.margin_tracked ?? 0), tono: (totals?.margin_tracked ?? 0) < 0 ? "critico" : undefined, dettaglio: `${marginPct.toFixed(1)}% sui servizi con costo tracciato` },
      ]} destra={
        <Select value={periodo} onValueChange={(v) => setPeriodo(v as Periodo)}>
          <SelectTrigger className="h-8 w-40 text-xs" aria-label="Periodo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="30d">Ultimi 30 giorni</SelectItem>
            <SelectItem value="mese">Mese corrente</SelectItem>
            <SelectItem value="90d">Ultimi 90 giorni</SelectItem>
          </SelectContent>
        </Select>
      } />

      {isLoading ? <Skeleton className="h-64 w-full rounded-xl" /> : (
        <Card className="overflow-hidden"><CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Servizio</TableHead>
                <TableHead className="text-right">Operazioni</TableHead>
                <TableHead className="text-right">Ricavo</TableHead>
                <TableHead className="text-right">Costo provider</TableHead>
                <TableHead className="text-right">Margine</TableHead>
                <TableHead className="text-right">Margine %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.servizi ?? []).map((s) => {
                const margin = s.cost_tracked && s.cost != null ? s.revenue - s.cost : null;
                const Icona = SERVICE_ICONS[s.key];
                return (
                  <TableRow key={s.key} className="whitespace-nowrap">
                    <TableCell className="font-medium"><span className="flex items-center gap-2">{Icona && <Icona className="h-4 w-4 text-muted-foreground" />}{s.label}</span></TableCell>
                    <TableCell className="text-right tabular-nums">{s.n_operazioni.toLocaleString("it-IT")}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(s.revenue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.cost_tracked && s.cost != null ? eur(s.cost) : <span className="text-muted-foreground" title={s.cost_note}>n.d.</span>}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", margin == null ? "text-muted-foreground" : margin >= 0 ? "font-medium text-emerald-700 dark:text-emerald-400" : "font-medium text-destructive")}>{margin != null ? eur(margin) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{margin != null && s.revenue > 0 ? `${((margin / s.revenue) * 100).toFixed(0)}%` : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}
      <p className="text-xs text-muted-foreground">WhatsApp ed Email: il costo provider non transita dal database (fatturazione Meta diretta / piano email), quindi resta escluso dal margine totale.</p>
    </>
  );
}
