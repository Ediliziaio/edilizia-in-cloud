/**
 * Costi render (dentro Fatturato, Ricavi): guadagno reale per render AI, cioè costo delle API contro ricavo del
 * credito consumato FIFO. Numeri del periodo, andamento giornaliero, fornitori, prime e ultime aziende, dettaglio
 * per azienda con i margini peggiori in cima.
 */
import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { AlertTriangle, ImageIcon, RefreshCw, Loader2, TrendingUp, type LucideIcon } from "lucide-react";

import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { useRenderEconomicsGlobal, useRenderEconomicsByCompany } from "@/hooks/useRenderEconomics";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { it } from "date-fns/locale";

// ── Formatter ──────────────────────────────────────────────────────────────

const eur = (v: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(v || 0);
const eur4 = (v: number) =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 4,
    maximumFractionDigits: 4, useGrouping: "always" }).format(v || 0);
/** Percentuale all'italiana; senza ricavo non esiste. */
const pct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${v.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const num = (v: number) =>
  new Intl.NumberFormat("it-IT").format(v || 0);

const tintaMargine = (v: number) => (v < 0 ? "font-medium text-destructive" : "font-medium text-emerald-700 dark:text-emerald-400");

/** Le prime cinque aziende per un numero: un elenco corto, ogni riga apre la scheda dell'azienda. */
function MiniList({ title, icon: Icon, rows, empty }: {
  title: string;
  icon: LucideIcon;
  rows: Array<{ company_id: string; company_name: string; value: string; margine?: number }>;
  empty: string;
}) {
  return (
    <Card><CardContent className="p-3">
      <h2 className="mb-1.5 flex items-center gap-2 text-sm font-semibold"><Icon className="h-4 w-4 text-muted-foreground" />{title}</h2>
      {rows.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">{empty}</p> : (
        <ol>
          {rows.map((r, i) => (
            <li key={r.company_id}>
              <Link to={`/admin/aziende/${r.company_id}`} className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-muted/60">
                <span className="w-4 shrink-0 text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate" title={r.company_name}>{r.company_name}</span>
                <span className={cn("shrink-0 tabular-nums", r.margine != null && tintaMargine(r.margine))}>{r.value}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </CardContent></Card>
  );
}

export function RenderEconomicsTab() {
  const [days, setDays] = useState<number>(30);

  const globalQ = useRenderEconomicsGlobal(days);
  const companiesQ = useRenderEconomicsByCompany(days);

  const isLoading = globalQ.isLoading || companiesQ.isLoading;
  const isFetching = globalQ.isFetching || companiesQ.isFetching;
  const hasError = globalQ.error || companiesQ.error;

  const refetch = () => {
    void globalQ.refetch();
    void companiesQ.refetch();
  };

  const totals = globalQ.data?.totals;
  const negativeCount = globalQ.data?.companies_with_negative_margin_count ?? 0;
  const providers = globalQ.data?.provider_breakdown ?? [];
  const topVol = globalQ.data?.top_5_by_volume ?? [];
  const topMargin = globalQ.data?.top_5_by_margin ?? [];
  const botMargin = globalQ.data?.bottom_5_by_margin ?? [];
  const companies = companiesQ.data ?? [];
  const totalRenders = totals?.total_renders ?? 0;
  const avgCostPerRender = totalRenders > 0 ? (totals?.total_cost ?? 0) / totalRenders : 0;
  const avgRevenuePerRender = totalRenders > 0 ? (totals?.total_revenue ?? 0) / totalRenders : 0;
  const avgMarginPerRender = totalRenders > 0 ? (totals?.total_margin ?? 0) / totalRenders : 0;
  const negativeShare = companies.length > 0 ? (negativeCount / companies.length) * 100 : 0;

  const dailyFormatted = useMemo(() => {
    const daily = globalQ.data?.daily ?? [];
    return daily.map((d) => ({
      ...d,
      label: format(new Date(d.day), "dd MMM", { locale: it }),
    }));
  }, [globalQ.data?.daily]);

  const giorno = (d: string) => format(new Date(d), "dd MMM yyyy", { locale: it });
  const arco = globalQ.data?.period;
  const periodo = (
    <div className="flex flex-wrap items-center gap-2">
      {arco?.from && arco.to && <span className="text-xs text-muted-foreground max-sm:hidden">{giorno(arco.from)} → {giorno(arco.to)}</span>}
      <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
        <SelectTrigger className="h-8 w-40 text-xs" aria-label="Periodo"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="7">Ultimi 7 giorni</SelectItem>
          <SelectItem value="14">Ultimi 14 giorni</SelectItem>
          <SelectItem value="30">Ultimi 30 giorni</SelectItem>
          <SelectItem value="90">Ultimi 90 giorni</SelectItem>
        </SelectContent>
      </Select>
      <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={refetch} disabled={isFetching} aria-label="Aggiorna i costi dei render" title="Aggiorna i costi dei render">
        <RefreshCw className={isFetching ? "animate-spin" : ""} />
      </Button>
    </div>
  );

  return (
    <>
      {hasError && (
        <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={isFetching} onClick={refetch}>Riprova</Button>}>
          {totals && companiesQ.data ? "Aggiornamento non riuscito: sono gli ultimi dati letti." : "I costi dei render non sono stati letti del tutto: i numeri mancanti sono segnati con «—»."}
        </Avviso>
      )}

      <NumeriPagina titolo="Render" icona={ImageIcon} inAttesa={isLoading} destra={periodo} numeri={[
        { nome: "Fatti", valore: totals ? num(totalRenders) : "—" },
        { nome: "Costo", valore: totals ? eur(totals.total_cost) : "—", spiega: "Quanto paghiamo noi ai fornitori" },
        { nome: "Ricavo", valore: totals ? eur(totals.total_revenue) : "—", spiega: "Il credito render consumato dalle aziende, al prezzo a cui l'hanno comprato" },
        { nome: "Margine", valore: totals ? eur(totals.total_margin) : "—", dettaglio: totals && totals.total_revenue > 0 ? pct(totals.margin_pct) : undefined, tono: (totals?.total_margin ?? 0) < 0 ? "critico" : undefined },
        { nome: "Costo l'uno", valore: totalRenders > 0 ? eur4(avgCostPerRender) : "—" },
        { nome: "Ricavo l'uno", valore: totalRenders > 0 ? eur4(avgRevenuePerRender) : "—" },
        { nome: "Margine l'uno", valore: totalRenders > 0 ? eur4(avgMarginPerRender) : "—", tono: avgMarginPerRender < 0 ? "critico" : undefined },
        { nome: "In perdita", valore: globalQ.data ? num(negativeCount) : "—", spiega: "Aziende i cui render ci costano più di quanto pagano", tono: negativeCount > 0 ? "critico" : undefined },
      ]} />

      {!isLoading && negativeCount > 0 && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300">
          <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />
          <span><b>{negativeCount}</b>{negativeCount === 1 ? " azienda costa" : " aziende costano"} più di quanto {negativeCount === 1 ? "paga" : "pagano"} per i render{companies.length > 0 && <> ({pct(negativeShare)} di chi li usa)</>}. Sono in cima all'elenco qui sotto.</span>
        </p>
      )}
      {!isLoading && totalRenders > 0 && negativeCount === 0 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <TrendingUp className="h-4 w-4 shrink-0 text-emerald-600" />Nessuna azienda in perdita sui render in questo periodo.
        </p>
      )}

      {isLoading ? (
        <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : (
        <>
          {dailyFormatted.length > 0 && (
            <Card><CardContent className="p-3">
              <h2 className="mb-2 text-sm font-semibold">Costo e ricavo per giorno</h2>
              <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={dailyFormatted}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11 }}
                stroke="hsl(var(--muted-foreground))"
              />
              <YAxis
                tick={{ fontSize: 11 }}
                stroke="hsl(var(--muted-foreground))"
                tickFormatter={(v: number) => eur(v)}
                width={64}
              />
              <Tooltip
                formatter={(v: number) => eur4(v)}
                labelStyle={{ color: "hsl(var(--foreground))" }}
                contentStyle={{
                  backgroundColor: "hsl(var(--background))",
                  border: "1px solid hsl(var(--border))",
                }}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="cost"
                name="Costo"
                stroke="hsl(var(--destructive))"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="revenue"
                name="Ricavo"
                stroke="hsl(142 71% 45%)"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="margin"
                name="Margine"
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
              </div>
            </CardContent></Card>
          )}

          {providers.length > 0 && (
            <Card className="overflow-hidden"><CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="whitespace-nowrap">
                    <TableHead>Fornitore AI</TableHead>
                    <TableHead className="text-right">Render</TableHead>
                    <TableHead className="text-right">Costo</TableHead>
                    <TableHead className="text-right">Ricavo</TableHead>
                    <TableHead className="text-right">Margine</TableHead>
                    <TableHead className="text-right">Margine %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {providers.map((p) => {
                    const quota = p.revenue_total > 0 ? (p.margin_total / p.revenue_total) * 100 : null;
                    return (
                      <TableRow key={p.provider} className="whitespace-nowrap">
                        <TableCell className="font-medium capitalize">{p.provider}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(p.renders_count)}</TableCell>
                        <TableCell className="text-right tabular-nums">{eur(p.cost_total)}</TableCell>
                        <TableCell className="text-right tabular-nums">{eur(p.revenue_total)}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", tintaMargine(p.margin_total))}>{eur(p.margin_total)}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", quota != null && quota < 0 && "text-destructive")}>{pct(quota)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent></Card>
          )}

          <div className="grid gap-3 md:grid-cols-3">
            <MiniList title="Chi ne fa di più" icon={ImageIcon} empty="Nessun dato nel periodo."
              rows={topVol.map((c) => ({ company_id: c.company_id, company_name: c.company_name, value: num(c.renders_count) }))} />
            <MiniList title="Chi rende di più" icon={TrendingUp} empty="Nessun dato nel periodo."
              rows={topMargin.map((c) => ({ company_id: c.company_id, company_name: c.company_name, value: eur(c.margin_eur), margine: c.margin_eur }))} />
            <MiniList title="Chi rende di meno" icon={AlertTriangle} empty="Nessuna azienda con margine negativo."
              rows={botMargin.map((c) => ({ company_id: c.company_id, company_name: c.company_name, value: eur(c.margin_eur), margine: c.margin_eur }))} />
          </div>

          <Card className="overflow-hidden"><CardContent className="p-0">
            <h2 className="border-b px-3 py-2 text-sm font-semibold" title="Ordinato per margine crescente: in cima chi va guardato prima">
              Dettaglio per azienda{companies.length > 0 && <span className="font-normal text-muted-foreground"> · {companies.length} aziende, dal margine peggiore</span>}
            </h2>
            {!companiesQ.data ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">Elenco non disponibile.</p> : companies.length === 0 ? <StatoVuoto icona={ImageIcon} titolo="Nessun render in questo periodo" /> : (
              <Table>
                <TableHeader>
                  <TableRow className="whitespace-nowrap">
                    <TableHead>Azienda</TableHead>
                    <TableHead className="text-right">Render</TableHead>
                    <TableHead className="text-right">Costo</TableHead>
                    <TableHead className="text-right">Ricavo</TableHead>
                    <TableHead className="text-right">Margine</TableHead>
                    <TableHead className="text-right">Margine %</TableHead>
                    <TableHead className="text-right">Costo l'uno</TableHead>
                    <TableHead>Ultima attività</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companies.map((c) => (
                    <TableRow key={c.company_id} className="whitespace-nowrap">
                      <TableCell className="max-w-72 truncate font-medium" title={c.company_name}><Link to={`/admin/aziende/${c.company_id}`} className="hover:underline">{c.company_name}</Link></TableCell>
                      <TableCell className="text-right tabular-nums">{num(c.renders_count)}</TableCell>
                      <TableCell className="text-right tabular-nums">{eur(c.cost_total_eur)}</TableCell>
                      <TableCell className="text-right tabular-nums">{eur(c.revenue_total_eur)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", tintaMargine(c.margin_total_eur))}>{eur(c.margin_total_eur)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", c.margin_pct < 0 && "text-destructive")}>{c.revenue_total_eur > 0 ? pct(c.margin_pct) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{eur4(c.avg_cost_per_render)}</TableCell>
                      <TableCell>{c.last_activity ? format(new Date(c.last_activity), "dd MMM HH:mm", { locale: it }) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent></Card>
        </>
      )}
    </>
  );
}
