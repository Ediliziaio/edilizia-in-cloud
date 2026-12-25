import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { TrendingUp, Download } from "lucide-react";
import { Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { exportToCSV } from "@/lib/csvExport";

/**
 * Opportunità nate dall'outreach — win rate, valore aperto, forecast pesato (value*probability),
 * valore vinto, velocità media (giorni a chiusura).
 */

interface Opp {
  status: string; value: number | null; probability: number | null; created_at: string; updated_at: string;
  won_at: string | null; assigned_to: string | null; next_action_date: string | null;
}

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n));

export function OutreachPipelineAnalytics({ companyId }: { companyId: string }) {
  const q = useQuery({
    queryKey: ["pipeline-analytics", "outreach", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("status,value,probability,created_at,updated_at,won_at,assigned_to,next_action_date")
        // Solo le opportunità nate dall'outreach: è la scheda dell'outreach.
        .eq("company_id", companyId).is("deleted_at", null).like("source", "outreach%").limit(5000);
      if (error) throw error;
      return (data ?? []) as Opp[];
    },
  });

  const opps = q.data ?? [];
  const open = opps.filter((o) => o.status === "open");
  const won = opps.filter((o) => o.status === "won");
  const lost = opps.filter((o) => o.status === "lost" || o.status === "abandoned");
  const closedTotal = won.length + lost.length;

  const winRate = closedTotal > 0 ? Math.round((won.length / closedTotal) * 1000) / 10 : null;
  const openValue = open.reduce((s, o) => s + (o.value ?? 0), 0);
  const forecast = open.reduce((s, o) => s + (o.value ?? 0) * ((o.probability ?? 0) / 100), 0);
  const wonValue = won.reduce((s, o) => s + (o.value ?? 0), 0);
  // Dalla data di vittoria: updated_at si sposta a ogni modifica successiva
  // (una nota, un tag) e allungava la «velocità» di settimane.
  const avgDays = won.length
    ? Math.round(won.reduce((s, o) => s + (new Date(o.won_at ?? o.updated_at).getTime() - new Date(o.created_at).getTime()) / 86400000, 0) / won.length)
    : null;
  // Valori mai scritti: «0 €» di pipeline non è un valore basso, è un campo vuoto.
  const senzaValore = opps.length > 0 && opps.every((o) => !o.value);
  const senzaResponsabile = open.filter((o) => !o.assigned_to).length;
  const senzaAzione = open.filter((o) => !o.next_action_date).length;

  const err = !!q.error;
  const loading = q.isLoading;
  const cards: { label: string; value: string; hint: string }[] = [
    { label: "Win rate", value: err ? "—" : winRate == null ? "—" : `${winRate}%`, hint: closedTotal > 0 ? `${won.length}/${closedTotal} chiuse vinte` : "ancora nessuna chiusa" },
    { label: "Opp. aperte", value: err ? "—" : String(open.length), hint: "in pipeline" },
    { label: "Valore pipeline", value: err || senzaValore ? "—" : eur(openValue), hint: senzaValore ? "nessun valore inserito" : "aperto, lordo" },
    { label: "Forecast pesato", value: err || senzaValore ? "—" : eur(forecast), hint: "valore × probabilità" },
    { label: "Valore vinto", value: err || senzaValore ? "—" : eur(wonValue), hint: `${won.length} ${won.length === 1 ? "vinta" : "vinte"}` },
    { label: "Velocità media", value: err ? "—" : avgDays == null ? "—" : `${avgDays}g`, hint: "giorni a chiusura" },
  ];

  // Esporta i KPI mostrati come CSV lato client (nessuna nuova query). exportToCSV
  // gestisce BOM, quoting RFC-4180 e anti formula-injection (src/lib/csvExport).
  const handleExport = () => {
    const rows = cards.map((c) => ({ kpi: c.label, valore: c.value === "—" ? "" : c.value, dettaglio: c.hint }));
    const columns = [
      { key: "kpi", label: "KPI" },
      { key: "valore", label: "Valore" },
      { key: "dettaglio", label: "Dettaglio" },
    ];
    exportToCSV(rows, columns, `pipeline-analytics-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const hasData = !err && opps.length > 0;

  return (
    <Riquadro titolo="Opportunità dall'outreach" icona={TrendingUp} destra={
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={handleExport} disabled={!hasData} title={hasData ? "Scarica i KPI come file CSV" : "Nessun dato da esportare"}>
        <Download aria-hidden="true" /> Esporta CSV
      </Button>
    }>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{c.label}</dt>
            <dd className={cn("text-base font-semibold leading-tight tabular-nums", loading && "text-muted-foreground/40")}>{loading ? "…" : c.value}</dd>
            <dd className="text-xs text-muted-foreground">{c.hint}</dd>
          </div>
        ))}
      </dl>
        {!err && !loading && (senzaValore || senzaResponsabile > 0 || senzaAzione > 0) && open.length > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Da sistemare sulle {open.length} aperte:
            {senzaResponsabile > 0 && <> <strong className="font-semibold text-foreground">{senzaResponsabile}</strong> senza responsabile</>}
            {senzaResponsabile > 0 && senzaAzione > 0 && " ·"}
            {senzaAzione > 0 && <> <strong className="font-semibold text-foreground">{senzaAzione}</strong> senza prossima azione</>}
            {senzaValore && <>{(senzaResponsabile > 0 || senzaAzione > 0) && " ·"} nessuna ha un valore in euro, quindi valore e forecast non si possono calcolare</>}.
          </p>
        )}
        {err && (
          <p className="mt-3 text-xs text-muted-foreground">Impossibile caricare i dati della pipeline al momento.</p>
        )}
        {!err && !loading && opps.length === 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Nessuna opportunità ancora in pipeline: i KPI (win rate, forecast, velocità) si popolano appena converti i primi lead in opportunità.
          </p>
        )}
    </Riquadro>
  );
}
