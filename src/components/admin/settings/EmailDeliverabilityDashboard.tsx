// ============================================================================
// EmailDeliverabilityDashboard — Email Dual-Provider FASE 11
// ============================================================================
// Dashboard SuperAdmin per monitorare salute deliverability:
//   - KPI aggregati: totale inviate, delivered, bounce rate, spam rate
//   - Breakdown per stream (transactional/marketing)
//   - Breakdown per provider (resend/elastic_email/sendgrid/brevo)
//   - Top 10 aziende per volume
//
// Fonte dati: public.email_delivery_log (tabella unificata, riga per recipient)
// ============================================================================

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { AvvisoArancio } from "@/components/admin/settings/AvvisoArancio";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Loader2, MailCheck, RefreshCw } from "lucide-react";
import { formatError } from "@/lib/errors";
import {
  aggregateDeliveryRows,
  bounceRatePct,
  deliveryRatePct,
  rangeToCutoff,
  rate,
  spamRatePct,
  type AggregateBucket,
  type DeliveryRow,
  type Range,
} from "@/lib/email/deliverabilityAggregation";

export function EmailDeliverabilityDashboard() {
  const [range, setRange] = useState<Range>("30d");

  const query = useQuery({
    queryKey: ["admin-email-deliverability", range],
    queryFn: async () => {
      const cutoff = rangeToCutoff(range);
      const { data, error } = await supabase
        .from("email_delivery_log")
        .select("stream, provider, status, company_id, sent_at")
        .gte("sent_at", cutoff)
        .order("sent_at", { ascending: false })
        .limit(50000); // safety cap; if overflow we'll still show partial
      if (error) throw error;
      return (data ?? []) as DeliveryRow[];
    },
    staleTime: 60_000,
  });

  const buckets = useMemo(
    () => aggregateDeliveryRows(query.data ?? []),
    [query.data],
  );

  // Risolve gli UUID delle top companies in nomi leggibili. Query dipendente:
  // parte solo quando l'aggregazione ha prodotto id (max 10, lookup leggero).
  const topCompanyIds = useMemo(
    () => buckets.topCompanies.map((c) => c.id).filter((id) => id && id !== "unknown"),
    [buckets.topCompanies],
  );
  const companyNamesQuery = useQuery({
    queryKey: ["admin-email-deliverability-company-names", topCompanyIds],
    enabled: topCompanyIds.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name")
        .in("id", topCompanyIds);
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const row of data ?? []) map[row.id] = row.name;
      return map;
    },
  });
  const companyNames = companyNamesQuery.data ?? {};

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (query.error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="flex items-center justify-between gap-3 flex-wrap">
          <span>Errore caricamento deliverability: {formatError(query.error)}</span>
          <Button size="sm" variant="outline" onClick={() => query.refetch()} className="h-7 gap-1 text-xs">
            <RefreshCw className="h-3 w-3" /> Riprova
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const g = buckets.global;
  const bounceRate   = bounceRatePct(g);
  const spamRate     = spamRatePct(g);
  const deliveryRate = deliveryRatePct(g);

  const troncato = !!query.data && query.data.length >= 50000;
  const tabelle = [
    {
      titolo: "Per stream",
      spiega: "Transactional (servizio e accessi) vs Marketing (campagne). Stream diversi hanno soglie bounce/spam diverse.",
      colonna: "Stream",
      righe: Object.entries(buckets.byStream).map(([k, b]) => ({ label: k, ...b })),
    },
    {
      titolo: "Per provider",
      spiega: "Distribuzione volume per provider attivo. Utile per evidenziare sbilanciamenti (da Resend escono solo le email di accesso, tutto il resto da Elastic Email).",
      colonna: "Provider",
      righe: Object.entries(buckets.byProvider).map(([k, b]) => ({ label: k, ...b })),
    },
    {
      titolo: "Top 10 aziende per volume",
      spiega: "Per spot-check dei top sender e controllo preventivo deliverability per cliente.",
      colonna: "Azienda",
      righe: buckets.topCompanies.map((c) => ({ label: companyNames[c.id] ?? c.id, ...c })),
    },
  ];

  return (
    <div className="space-y-3">
      <NumeriPagina titolo="Consegna" icona={MailCheck} destra={<>
        {query.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Aggiornamento in corso…" />}
        <Select value={range} onValueChange={(v) => setRange(v as Range)}>
          <SelectTrigger aria-label="Periodo" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7d">Ultimi 7 giorni</SelectItem>
            <SelectItem value="30d">Ultimi 30 giorni</SelectItem>
            <SelectItem value="90d">Ultimi 90 giorni</SelectItem>
          </SelectContent>
        </Select>
      </>} numeri={[
        { nome: "Totale invii", valore: g.total.toLocaleString("it-IT") },
        {
          nome: "Delivery rate", valore: `${deliveryRate.toFixed(1)}%`,
          tono: deliveryRate < 90 ? "critico" : deliveryRate < 95 ? "attenzione" : undefined,
          dettaglio: deliveryRate < 95 ? "Sotto soglia 95%" : "Salute OK",
        },
        {
          nome: "Bounce rate", valore: `${bounceRate.toFixed(2)}%`,
          tono: bounceRate >= 5 ? "critico" : bounceRate >= 2 ? "attenzione" : undefined,
          dettaglio: bounceRate >= 5 ? "Alto: investiga!" : bounceRate < 2 ? "Ottimo" : "Monitora",
        },
        {
          nome: "Spam complaint rate", valore: `${spamRate.toFixed(3)}%`,
          tono: spamRate >= 0.3 ? "critico" : spamRate >= 0.1 ? "attenzione" : undefined,
          dettaglio: spamRate >= 0.3 ? "Oltre limite provider (0.3%)" : "Entro soglia",
        },
      ]} />

      {troncato && (
        <AvvisoArancio>
          Risultati troncati a 50.000 righe. Per analisi complete del periodo usa un'interrogazione SQL diretta o esporta da Supabase.
        </AvvisoArancio>
      )}

      {tabelle.map(({ titolo, spiega, colonna, righe }) => (
        <Card key={titolo} className="overflow-hidden">
          <CardHeader className="p-3"><CardTitle className="text-sm font-semibold" title={spiega}>{titolo}</CardTitle></CardHeader>
          <CardContent className="p-0"><BreakdownTable labelHeader={colonna} rows={righe} /></CardContent>
        </Card>
      ))}
    </div>
  );
}

function BreakdownTable({ labelHeader, rows }: { labelHeader: string; rows: Array<{ label: string } & AggregateBucket> }) {
  if (rows.length === 0) {
    return <p className="px-3 pb-3 text-sm text-muted-foreground">Nessun dato per il periodo selezionato.</p>;
  }

  return (
    <Table>
      <TableHeader>
        <TableRow className="whitespace-nowrap">
          <TableHead>{labelHeader}</TableHead>
          <TableHead className="text-right">Totale</TableHead>
          <TableHead className="text-right">Delivered</TableHead>
          <TableHead className="text-right">Bounce</TableHead>
          <TableHead className="text-right">Spam</TableHead>
          <TableHead className="text-right">Dropped</TableHead>
          <TableHead className="text-right">Delivery %</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...rows].sort((a, b) => b.total - a.total).map((r) => {
          const okCount = r.sent + r.delivered;
          const bounceHigh = r.bounced > 0 && r.total > 0 && r.bounced / r.total >= 0.05;
          return (
            <TableRow key={r.label} className="whitespace-nowrap">
              <TableCell className="max-w-64 truncate font-medium" title={r.label}>{r.label}</TableCell>
              <TableCell className="text-right tabular-nums">{r.total.toLocaleString("it-IT")}</TableCell>
              <TableCell className="text-right tabular-nums">{okCount.toLocaleString("it-IT")}</TableCell>
              <TableCell className={cn("text-right tabular-nums", bounceHigh && "font-medium text-destructive")}>{r.bounced.toLocaleString("it-IT")}</TableCell>
              <TableCell className="text-right tabular-nums">{r.spam.toLocaleString("it-IT")}</TableCell>
              <TableCell className="text-right tabular-nums">{r.dropped.toLocaleString("it-IT")}</TableCell>
              <TableCell className="text-right tabular-nums">{rate(okCount, r.total)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
