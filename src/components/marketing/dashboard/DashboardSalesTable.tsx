import { Fragment, memo, type ReactNode } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trophy, TrendingUp, TrendingDown } from "lucide-react";
import type { SalesPerformance } from "@/hooks/useMarketingDashboard";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fmt, fmtCur } from "./utils";
import { fatturatoMedioTeam, scostamentoDallaMedia, showRateRiga, showRateTeamDalleRighe, tassoTestoDashboard, vinteSuChiuseRiga } from "./tassiDashboard";
import { percentuale } from "@/lib/kpi/definizioniComuni";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  sales: SalesPerformance[] | undefined;
  isLoading: boolean;
  compact?: boolean;
  /** dal percorso dei lead: lead arrivati, tempo al primo contatto (ore) e vendite di quei lead */
  percorso?: Map<string, { arrivati: number; ore: number | null; vinti: number }>;
  /** l'obiettivo è del MESE: con un altro periodo il confronto non vale e non si mostra */
  mostraObiettivo?: boolean;
  /** I tassi del team calcolati nel database sui totali (non la media dei tassi delle righe). `null` = nessun dato. */
  team?: { vinteSuChiuse: number | null; showRateEsitati: number | null };
}

interface SalesTarget {
  user_id: string;
  target_revenue: number;
  target_contracts: number;
  target_appointments: number;
}

function TargetProgress({ value, target }: { value: number; target: number }) {
  if (!target || target <= 0) return <span className="text-xs text-muted-foreground">—</span>;
  const pct = Math.min(Math.round((value / target) * 100), 100);
  const color = pct >= 80 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-500" : "bg-red-500";
  
  return (
    <div className="flex items-center gap-1.5 min-w-[80px]">
      <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn("text-[10px] font-semibold tabular-nums",
        pct >= 80 && "text-emerald-600 dark:text-emerald-400",
        pct >= 50 && pct < 80 && "text-amber-600 dark:text-amber-400",
        pct < 50 && "text-red-600 dark:text-red-400"
      )}>{pct}%</span>
    </div>
  );
}

export const DashboardSalesTable = memo(function DashboardSalesTable({ sales, isLoading, compact, percorso, mostraObiettivo = true, team }: Props) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  // Obiettivi del MESE in corso (prima erano «settimanali»: una riga per
  // persona senza mese, cioè un obiettivo solo per sempre).
  const oggi = new Date();
  const anno = oggi.getFullYear();
  const mese = oggi.getMonth() + 1;
  const { data: targets } = useQuery({
    queryKey: ["obiettivi-venditori-mese", companyId, anno, mese],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sales_targets")
        .select("user_id, target_revenue, target_contracts, target_appointments")
        .eq("company_id", companyId!)
        .eq("year", anno)
        .eq("month", mese);
      if (error) throw error;
      return (data || []) as SalesTarget[];
    },
    enabled: !!companyId,
    staleTime: 60_000,
  });

  // Colonne a scelta (07/12/2026).
  const colonne = useColonneTabella("cruscotto_commerciali", [
    { chiave: "rank", etichetta: "#", fissa: true, ancorata: "inizio" },
    { chiave: "commerciale", etichetta: tr("Commerciale"), fissa: true, ancorata: "inizio" },
    { chiave: "fissati", etichetta: tr("App. Fissati") },
    { chiave: "svolti", etichetta: tr("App. Svolti") },
    { chiave: "show", etichetta: tr("Show Rate") },
    { chiave: "vinti", etichetta: tr("Vinti") },
    { chiave: "fatturato", etichetta: tr("Fatturato") },
    { chiave: "chiusura", etichetta: tr("Chiusura %") },
    { chiave: "vsMedia", etichetta: tr("vs Media") },
    { chiave: "primoContatto", etichetta: tr("1° contatto") },
    { chiave: "leadVendita", etichetta: tr("Lead → vendita") },
    { chiave: "obiettivo", etichetta: tr("Obiettivo mese") },
  ]);
  const chiavi = colonne.colonne.map((c) => c.chiave);
  const celle = (c: Record<string, ReactNode>) => chiavi.map((k) => <Fragment key={k}>{c[k]}</Fragment>);

  if (isLoading) {
    return (
      <Card>
        <CardHeader><CardTitle className="text-base">{tr("Performance Commerciali")}</CardTitle></CardHeader>
        <CardContent><Skeleton className="h-40 w-full" /></CardContent>
      </Card>
    );
  }

  const rows = sales || [];
  const targetMap = new Map<string, SalesTarget>();
  (targets || []).forEach(t => targetMap.set(t.user_id, t));
  const hasTargets = (targets || []).length > 0;

  const avgRevenue = fatturatoMedioTeam(rows);
  // I tassi del team sono quelli del database, calcolati sui totali (vinte ÷
  // vinte + perse; svolti ÷ svolti + no-show). Prima qui c'era la media dei
  // tassi delle righe: chi aveva un appuntamento pesava quanto chi ne aveva
  // ottanta, e chi non ne aveva nessuno tirava giù la media con uno 0 finto.
  const teamCloseRate = team?.vinteSuChiuse ?? null;
  const teamShowRate = team ? team.showRateEsitati : showRateTeamDalleRighe(rows);

  if (compact) {
    return (
      <div className="overflow-x-auto">
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">{tr("Nessun dato")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[10px] sm:text-xs max-md:text-[11px]">{tr("Commerciale")}</TableHead>
                <TableHead className="text-[10px] sm:text-xs text-right max-md:text-[11px]">{tr("App.")}</TableHead>
                <TableHead className="text-[10px] sm:text-xs text-right max-md:text-[11px]">{tr("Vinti")}</TableHead>
                <TableHead className="text-[10px] sm:text-xs text-right max-md:text-[11px]">{tr("Fatturato")}</TableHead>
                <TableHead className="text-[10px] sm:text-xs text-right max-md:text-[11px]" title={tr("Opportunità vinte ÷ (vinte + perse)")}>{tr("Vinte/chiuse")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const closeRate = vinteSuChiuseRiga(r);
                return (
                  <TableRow key={r.user_id ?? "non-assegnati"}>
                    <TableCell className="text-[10px] sm:text-xs font-medium py-1.5 max-w-[100px] truncate max-md:text-[11px]">{r.name}</TableCell>
                    <TableCell className="text-[10px] sm:text-xs text-right py-1.5 max-md:text-[11px]">{fmt(r.appointments_done)}</TableCell>
                    <TableCell className="text-[10px] sm:text-xs text-right font-semibold py-1.5 max-md:text-[11px]">{fmt(r.contracts_won)}</TableCell>
                    <TableCell className="text-[10px] sm:text-xs text-right font-semibold py-1.5 max-md:text-[11px]">{fmtCur(r.revenue)}</TableCell>
                    <TableCell className="text-[10px] sm:text-xs text-right py-1.5 max-md:text-[11px]">{tassoTestoDashboard(closeRate)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500" />
            <CardTitle className="text-base">{tr("Performance Commerciali")}</CardTitle>
          </div>
          {rows.length > 0 && (
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground max-md:text-[11px]">
              <span>{tr("Team: fatturato medio {avgRevenue} | Vinte su chiuse {valore} | Show rate (esitati) {valore2}", { avgRevenue: avgRevenue === null ? "—" : fmtCur(avgRevenue), valore: tassoTestoDashboard(teamCloseRate), valore2: tassoTestoDashboard(teamShowRate) })}</span>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">{tr("Nessun dato")}</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="flex justify-end pb-2"><SceltaColonne colonne={colonne} compatto /></div>
            <Table>
              <TableHeader>
                <TableRow>
                  {celle({
                    rank: <TableHead className="text-xs">#</TableHead>,
                    commerciale: <TableHead className="text-xs">{tr("Commerciale")}</TableHead>,
                    fissati: <TableHead className="text-xs text-right">{tr("App. Fissati")}</TableHead>,
                    svolti: <TableHead className="text-xs text-right">{tr("App. Svolti")}</TableHead>,
                    show: <TableHead className="text-xs text-right" title={tr("Svolti ÷ (svolti + no-show): gli appuntamenti da esitare non contano")}>{tr("Show rate (esitati)")}</TableHead>,
                    vinti: <TableHead className="text-xs text-right">{tr("Vinti")}</TableHead>,
                    fatturato: <TableHead className="text-xs text-right">{tr("Fatturato")}</TableHead>,
                    chiusura: <TableHead className="text-xs text-right" title={tr("Opportunità vinte ÷ (vinte + perse)")}>{tr("Vinte su chiuse")}</TableHead>,
                    vsMedia: <TableHead className="text-xs text-right">{tr("vs Media")}</TableHead>,
                    primoContatto: percorso && <TableHead className="text-xs text-right whitespace-nowrap">{tr("1° contatto")}</TableHead>,
                    leadVendita: percorso && <TableHead className="text-xs text-right whitespace-nowrap">{tr("Lead → vendita")}</TableHead>,
                    obiettivo: hasTargets && mostraObiettivo && <TableHead className="text-xs text-center">{tr("Obiettivo mese")}</TableHead>,
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => {
                  const closeRate = vinteSuChiuseRiga(r);
                  const showRate = showRateRiga(r);
                  // senza una media (nessun fatturato nel team) non c'è scostamento: «—», non «0%»
                  const vsAvg = scostamentoDallaMedia(r.revenue, avgRevenue);
                  const isAboveAvg = vsAvg !== null && vsAvg > 10;
                  const isBelowAvg = vsAvg !== null && vsAvg < -10;
                  const target = r.user_id ? targetMap.get(r.user_id) : undefined;
                  const p = percorso && r.user_id ? percorso.get(r.user_id) : undefined;
                  const ore = p?.ore ?? null;

                  return (
                    <TableRow key={r.user_id ?? "non-assegnati"} className={cn(
                      i === 0 && rows.length > 1 && "bg-amber-50/50 dark:bg-amber-950/20",
                      isBelowAvg && "bg-red-50/30 dark:bg-red-950/10"
                    )}>
                      {celle({
                        rank: (
                      <TableCell className="text-xs font-medium text-muted-foreground">
                        {i === 0 && rows.length > 1 ? <Trophy className="h-3.5 w-3.5 text-amber-500" /> : i + 1}
                      </TableCell>
                        ),
                        commerciale: (
                      <TableCell className="whitespace-nowrap text-sm font-medium">{r.name}</TableCell>
                        ),
                        fissati: (
                      <TableCell className="text-sm text-right">{fmt(r.appointments_set)}</TableCell>
                        ),
                        svolti: (
                      <TableCell className="text-sm text-right">{fmt(r.appointments_done)}</TableCell>
                        ),
                        show: (
                      <TableCell className={cn("text-sm text-right", showRate !== null && teamShowRate !== null && showRate < teamShowRate * 0.8 && "text-red-600 dark:text-red-400")}>
                        {tassoTestoDashboard(showRate, 1)}
                      </TableCell>
                        ),
                        vinti: (
                      <TableCell className="text-sm text-right font-semibold">{fmt(r.contracts_won)}</TableCell>
                        ),
                        fatturato: (
                      <TableCell className="text-sm text-right font-semibold">{fmtCur(r.revenue)}</TableCell>
                        ),
                        chiusura: (
                      <TableCell className="text-sm text-right">{tassoTestoDashboard(closeRate)}</TableCell>
                        ),
                        vsMedia: (
                      <TableCell className="text-sm text-right">
                        <span className={cn("inline-flex items-center gap-0.5 text-xs font-semibold",
                          isAboveAvg && "text-emerald-600 dark:text-emerald-400",
                          isBelowAvg && "text-red-600 dark:text-red-400",
                          !isAboveAvg && !isBelowAvg && "text-muted-foreground"
                        )}>
                          {isAboveAvg && <TrendingUp className="h-3 w-3" />}
                          {isBelowAvg && <TrendingDown className="h-3 w-3" />}
                          {vsAvg === null ? "—" : `${vsAvg > 0 ? "+" : ""}${vsAvg}%`}
                        </span>
                      </TableCell>
                        ),
                        primoContatto: percorso && (
                            <TableCell className="whitespace-nowrap text-sm text-right tabular-nums">
                              {ore === null ? "—" : ore < 1 ? tr("{valore} min", { valore: Math.max(1, Math.round(ore * 60)) }) : ore < 48 ? `${Math.round(ore)} h` : tr("{n} gg", { n: (ore / 24).toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })}
                            </TableCell>
                        ),
                        leadVendita: percorso && (
                            <TableCell className="whitespace-nowrap text-sm text-right tabular-nums">
                              {tassoTestoDashboard(percentuale(p?.vinti, p?.arrivati))}
                              {p && p.arrivati > 0 && <span className="ml-1 text-xs text-muted-foreground">{tr("di {n}", { n: fmt(p.arrivati) })}</span>}
                            </TableCell>
                        ),
                        obiettivo: hasTargets && mostraObiettivo && (
                        <TableCell>
                          <TargetProgress value={r.revenue} target={target?.target_revenue || 0} />
                        </TableCell>
                        ),
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
