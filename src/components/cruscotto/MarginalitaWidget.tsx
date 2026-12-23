import { TITOLO_CONTRATTO_MENO_COSTI } from "@/lib/orders/baseMargine";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { loadArchivedOrderIds } from "@/lib/orders/archivedOrderScope";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { Ciambella } from "@/components/charts/grafici/Ciambella";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { leggiIdFuoriDalVenduto } from "@/hooks/useCommesseGenerali";
import { formatCurrency } from "@/lib/formatters";
import {
  computeScostamenti,
  summarizeScostamenti,
  type OrdineMarginalitaRow,
} from "@/lib/commesse/scostamenti";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { TrendingUp, TrendingDown, ArrowUpRight, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { percentuale } from "@/lib/kpi/definizioniComuni";
import { tonoDellaFascia, tonoMargine } from "@/lib/cruscottoMargine";

/**
 * Quota di portafoglio analizzata dal widget. La pagina completa
 * (`/azienda/marginalita`) ne carica fino a 1000: qui basta un campione ampio
 * per KPI affidabili sul cruscotto, evitando di mostrare solo gli ordini recenti.
 */
const WIDGET_FETCH_LIMIT = 200;

// 18/12/2026: colori, bollini, icona e ciambella dalle fasce uniche del margine
// (`tonoMargine` → `fasciaMargine`: 0, 10, 25). Prima l'icona usava 15, il
// dettaglio del cruscotto 20 e il rosso arrivava fino al 10%: la stessa commessa
// al 7% era rossa qui e «Sotto il 10%» arancio nella ciambella accanto.

export function MarginalitaWidget() {
  const t = useT();
  const companyId = useEffectiveCompanyId();

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["marginalita-widget", companyId],
    queryFn: async () => {
      // Fuori anche le commesse generali: sono contenitori a importo zero, i loro
      // costi comuni le farebbero sembrare un cantiere in perdita.
      const [archivedIds, generali] = await Promise.all([loadArchivedOrderIds(companyId!), leggiIdFuoriDalVenduto(companyId!)]);
      // 14/11/2026: non più la vista v_ordine_marginalita (ricalcola tutte le commesse,
      // oltre 3 s): le ultime commesse da orders, poi l'economia solo di quelle.
      const fuori = new Set([...archivedIds, ...generali]);
      const { data, error } = await supabase
        .from("orders")
        .select("id")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(WIDGET_FETCH_LIMIT + fuori.size);
      if (error) throw error;
      const ids = (data ?? []).map((o) => o.id).filter((id) => !fuori.has(id)).slice(0, WIDGET_FETCH_LIMIT);
      return leggiEconomiaCommesse<OrdineMarginalitaRow>(ids);
    },
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
  });

  // KPI calcolati sull'INTERO campione (non solo sulle righe mostrate): così il
  // conteggio "in perdita" non nasconde commesse a rischio fuori dalle prime N.
  const summary = summarizeScostamenti(rows);
  // Mostra le commesse più a rischio per prime (in perdita → margine % crescente).
  const conCosti = computeScostamenti(rows).filter((row) => row.consuntivo > 0);
  const topRows = conCosti.slice(0, 5);
  // 14/11/2026: quante commesse per fascia di margine, in una ciambella accanto
  // alle cinque più a rischio. Stesse soglie dei bollini (10% e 25%).
  const fasce = [
    { fascia: "perdita" as const, nome: t("In perdita") },
    { fascia: "basso" as const, nome: t("Sotto il 10%") },
    { fascia: "medio" as const, nome: "10–25%" },
    { fascia: "buono" as const, nome: t("Dal 25% in su") },
  ].map((f) => ({
    nome: f.nome,
    valore: conCosti.filter((r) => tonoMargine(r.marginePerc).fascia === f.fascia).length,
    colore: tonoDellaFascia(f.fascia).colore,
  }));
  // Margine sui totali: somma dei margini diviso somma dei preventivi delle commesse con
  // costi (non la media delle percentuali). `null` se non c'è niente da dividere.
  const avgPerc = percentuale(summary.margineTotale, summary.preventivoValutabile);
  const tonoMedio = tonoMargine(avgPerc);
  const inSalute = tonoMedio.fascia === "medio" || tonoMedio.fascia === "buono";

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="p-3 pb-2">
          <Skeleton className="h-5 w-40" />
        </CardHeader>
        <CardContent className="p-3 pt-0 space-y-3">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
        </CardContent>
      </Card>
    );
  }

  // Niente widget-fantasma: senza commesse spieghiamo il perché invece di sparire.
  if (summary.nCommesse === 0) {
    return (
      <Card>
        <CardHeader className="p-3 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
            {t("Marginalità Cantieri")}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3 pt-0">
          <p className="text-sm text-muted-foreground">
            {t("Nessuna commessa con dati economici: la marginalità comparirà qui con la prima commessa.")}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (summary.nConCosti === 0) {
    return (
      <Card>
        <CardHeader className="p-3 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            {t("Marginalità Cantieri")}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-3 pt-0 space-y-2">
          <p className="text-sm font-medium text-amber-800">{t("Costi da completare")}</p>
          <p className="text-sm text-muted-foreground">
            {summary.nDaCompletare === 1
              ? t("{n} commessa ha un contratto, ma nessun costo registrato. Il margine non viene stimato.", { n: summary.nDaCompletare })
              : t("{n} commesse hanno un contratto, ma nessun costo registrato. Il margine non viene stimato.", { n: summary.nDaCompletare })}
          </p>
          <Button variant="outline" size="sm" asChild>
            <Link to="/azienda/marginalita">{t("Completa i dati")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="p-3 pb-2 flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            {inSalute ? (
              <TrendingUp className={cn("h-4 w-4", tonoMedio.testo)} />
            ) : (
              <TrendingDown className={cn("h-4 w-4", tonoMedio.testo)} />
            )}
            {t("Marginalità Cantieri")}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5">
            <span title={t(TITOLO_CONTRATTO_MENO_COSTI)} className={cn("text-sm font-semibold", tonoMedio.testo)}>{t("Contratto − costi: {avgPerc}%", { avgPerc: avgPerc === null ? "—" : avgPerc.toFixed(1) })}</span>
            {summary.nInPerdita > 0 && (
              <span className="flex items-center gap-1 text-xs text-red-600">
                <AlertTriangle className="h-3 w-3" />
                {t("{n} in perdita", { n: summary.nInPerdita })}
              </span>
            )}
            {(summary.nConSforamento > 0 || summary.nConErrori > 0) && (
              <span className="text-xs text-muted-foreground">
                {summary.nConSforamento > 0 && t("{nConSforamento} sforamenti", { nConSforamento: String(summary.nConSforamento ?? "") })}
                {summary.nConSforamento > 0 && summary.nConErrori > 0 && " · "}
                {summary.nConErrori > 0 && t("{nConErrori} con errori", { nConErrori: String(summary.nConErrori ?? "") })}
              </span>
            )}
            {summary.nDaCompletare > 0 && (
              <span className="text-xs font-medium text-amber-700">{t("{nDaCompletare} da completare", { nDaCompletare: String(summary.nDaCompletare ?? "") })}</span>
            )}
            {summary.nSenzaContratto > 0 && (
              <span className="text-xs font-medium text-amber-700">{t("{n} senza contratto", { n: String(summary.nSenzaContratto) })}</span>
            )}
          </div>
          {/* L'universo, scritto: non è il periodo del filtro in alto. */}
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t("Fino alle ultime {n} commesse create, archiviate escluse · {valutabili} con costi registrati · IVA esclusa", { n: WIDGET_FETCH_LIMIT, valutabili: summary.nConCosti })}
          </p>
        </div>
        <Button variant="ghost" size="sm" asChild className="shrink-0">
          <Link to="/azienda/marginalita">
            {t("Vedi tutti")} <ArrowUpRight className="h-3.5 w-3.5 ml-1" />
          </Link>
        </Button>
      </CardHeader>

      <CardContent className="p-3 pt-0 grid gap-4 lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
        <div className="rounded-xl border bg-muted/20 p-3 max-sm:hidden">
          <p className="mb-2 text-xs font-medium text-muted-foreground">{t("Commesse con costi, per margine")}</p>
          <Ciambella
            titolo={t("Commesse per margine")}
            etichettaCentro={t("Commesse")}
            dimensione={120}
            className="lg:grid-cols-1"
            fette={fasce}
            formato={(v) => String(v)}
            formatoCentro={(v) => String(v)}
          />
        </div>
        <div className="min-w-0 space-y-3">
        {topRows.map((row) => {
          const causa = row.cause[0];
          return (
          <Link key={row.id} to={`/azienda/ordini/${row.id}`} className="block group">
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium group-hover:text-primary transition-colors truncate block">
                  {row.orderCode ? `#${row.orderCode}` : row.description.slice(0, 30)}
                </span>
                {causa && (
                  <span
                    className={cn(
                      "text-[11px] truncate flex items-center gap-1",
                      causa.gravita === "alta" ? "text-red-600/90" : "text-amber-600/90",
                    )}
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    {causa.label}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground">{formatCurrency(row.margine)}</span>
                <Badge
                  className={cn(
                    "text-xs font-bold min-w-[48px] justify-center",
                    tonoMargine(row.marginePerc).bollino,
                  )}
                >
                  {row.marginePerc >= 0 ? "+" : ""}{row.marginePerc.toFixed(1)}%
                </Badge>
              </div>
            </div>
            <Progress
              value={Math.min(Math.max(row.marginePerc, 0), 100)}
              className="h-1.5"
              indicatorClassName={tonoMargine(row.marginePerc).barra}
            />
          </Link>
          );
        })}

        {/* Summary totals */}
        <div className="border-t pt-2 flex justify-between text-sm">
          <span className="text-muted-foreground">{t("Preventivo valutato")}</span>
          <span className="font-medium">{formatCurrency(summary.preventivoValutabile)}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">{t("Contratto − costi registrati")}</span>
          <span className={cn("font-semibold", tonoMedio.testo)}>
            {formatCurrency(summary.margineTotale)}
          </span>
        </div>
        </div>
      </CardContent>
    </Card>
  );
}
