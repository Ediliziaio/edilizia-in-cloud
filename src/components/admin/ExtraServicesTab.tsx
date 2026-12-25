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
import { stessoPeriodoMeseScorso } from "@/hooks/superadmin/useConfrontoRicavi";
import { supabase } from "@/integrations/supabase/client";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { variazioneSu } from "@/hooks/superadmin/useConfrontoRicavi";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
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

/** Il periodo subito prima, lungo uguale. */
function periodoPrima(p: Periodo): { from: Date; to: Date } {
  if (p === "mese") { const { dal, al } = stessoPeriodoMeseScorso(); return { from: dal, to: al }; }
  const giorni = p === "90d" ? 90 : 30, to = subDays(new Date(), giorni);
  return { from: subDays(to, giorni), to };
}

export default function ExtraServicesTab() {
  const [periodo, setPeriodo] = useState<Periodo>("30d");

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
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

  const { data: prima } = useQuery({
    queryKey: ["extra-services-economics", periodo, "prima"],
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { from, to } = periodoPrima(periodo);
      const { data, error } = await supabase.rpc("get_extra_services_economics" as never, { _from: from.toISOString(), _to: to.toISOString() } as never);
      if (error) throw error;
      return (data as unknown as EconomicsData).totals ?? null;
    },
  });

  const totals = data?.totals;
  const scorso = (v: unknown) => (prima && v != null ? ` · periodo prima: ${eur(Number(v))}` : "");
  const marginPct = totals && totals.revenue > 0 ? (totals.margin_tracked / totals.revenue) * 100 : null;

  return (
    <>
      {isError && (
        <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={isFetching} onClick={() => void refetch()}>Riprova</Button>}>
          {data ? "Aggiornamento non riuscito: sono gli ultimi dati letti." : "I servizi extra non sono stati letti."}
        </Avviso>
      )}
      <NumeriPagina titolo="Servizi extra" icona={Coins} inAttesa={isLoading} numeri={[
        { nome: "Ricavo", valore: totals ? eur(totals.revenue) : "—", variazione: variazioneSu(totals?.revenue, Number(prima?.revenue ?? 0)), spiega: `Pagato dalle aziende nel periodo oltre il piano, abbonamenti esclusi${scorso(prima?.revenue)}` },
        { nome: "Costo fornitori", valore: totals ? eur(totals.cost_tracked) : "—", spiega: `SMS, AI e render: quanto paghiamo noi${scorso(prima?.cost_tracked)}` },
        { nome: "Margine", valore: totals ? eur(totals.margin_tracked) : "—", tono: (totals?.margin_tracked ?? 0) < 0 ? "critico" : undefined, dettaglio: marginPct == null ? undefined : `${marginPct.toLocaleString("it-IT", { maximumFractionDigits: 1 })}% di tutto il ricavo`, spiega: `Solo servizi di cui conosciamo il costo${scorso(prima?.margin_tracked)}` },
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

      {isLoading ? <Skeleton className="h-64 w-full rounded-xl" /> : data && (
        <Card className="overflow-hidden"><CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Servizio</TableHead>
                <TableHead className="text-right">Operazioni</TableHead>
                <TableHead className="text-right">Ricavo</TableHead>
                <TableHead className="text-right">Costo fornitori</TableHead>
                <TableHead className="text-right">Margine</TableHead>
                <TableHead className="text-right">Margine %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.servizi.map((s) => {
                const margin = s.cost_tracked && s.cost != null ? s.revenue - s.cost : null;
                const Icona = SERVICE_ICONS[s.key];
                return (
                  <TableRow key={s.key} className="whitespace-nowrap">
                    <TableCell className="font-medium"><span className="flex items-center gap-2">{Icona && <Icona className="h-4 w-4 text-muted-foreground" />}{s.label}</span></TableCell>
                    <TableCell className="text-right tabular-nums">{s.n_operazioni.toLocaleString("it-IT")}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(s.revenue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.cost_tracked && s.cost != null ? eur(s.cost) : <span className="text-muted-foreground" title={s.cost_note}>non noto</span>}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", margin == null ? "text-muted-foreground" : margin >= 0 ? "font-medium text-emerald-700 dark:text-emerald-400" : "font-medium text-destructive")}>{margin != null ? eur(margin) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{margin != null && s.revenue > 0 ? `${((margin / s.revenue) * 100).toFixed(0)}%` : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}
      <p className="text-xs text-muted-foreground">WhatsApp lo fattura Meta e le email hanno un canone fisso: il loro costo non passa da qui e resta fuori dal margine.</p>
    </>
  );
}
