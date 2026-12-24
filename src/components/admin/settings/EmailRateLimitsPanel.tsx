// ============================================================================
// EmailRateLimitsPanel — Email Dual-Provider FASE 11
// ============================================================================
// Pannello SuperAdmin con i limiti di rate attualmente configurati sulle
// Edge Functions email + un conteggio delle chiamate nell'ultima ora per
// spot-check del carico.
//
// I limiti sono costanti hardcoded nelle Edge Functions (non in DB) quindi
// qui mostriamo solo un riassunto read-only. Per modificarli serve deploy.
//
// Conteggio chiamate: public.edge_function_rate_limits (1 riga per chiamata
// consentita, TTL di cleanup definito in altra migrazione).
// ============================================================================

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2 } from "lucide-react";

// ── Config: limiti noti da codice (single source of truth: Edge Functions) ──
interface RateLimitEntry {
  functionName: string;
  humanName: string;
  maxCalls: number;
  windowSeconds: number;
  scope: "per-user" | "per-company" | "per-domain";
  purpose: string;
  source: string; // file path per audit
}

const LIMITS: RateLimitEntry[] = [
  {
    functionName: "send-transactional-v2",
    humanName: "Invio email transazionali (v2)",
    maxCalls: 120,
    windowSeconds: 60,
    scope: "per-user",
    purpose: "Bulk-friendly (fattura run, invito massivo). 2 email/sec sostenute.",
    source: "supabase/functions/send-transactional-v2/index.ts",
  },
  {
    functionName: "manage-email-domain:add",
    humanName: "Aggiunta dominio personalizzato",
    maxCalls: 3,
    windowSeconds: 3600,
    scope: "per-company",
    purpose: "Limita abuso registrazione domini. 3 nuovi domini/ora per azienda.",
    source: "RPC check_email_domain_rate_limit",
  },
  {
    functionName: "manage-email-domain:verify",
    humanName: "Verifica DNS dominio personalizzato",
    maxCalls: 10,
    windowSeconds: 3600,
    scope: "per-domain",
    purpose: "Evita hammering dei provider DNS durante propagazione.",
    source: "RPC check_email_domain_rate_limit",
  },
];

function formatWindow(seconds: number): string {
  if (seconds < 60)    return `${seconds} s`;
  if (seconds < 3600)  return `${Math.round(seconds / 60)} min`;
  if (seconds === 3600) return "1 ora";
  return `${(seconds / 3600).toFixed(1)} ore`;
}

function formatRate(calls: number, seconds: number): string {
  const perSec = calls / seconds;
  if (perSec >= 1)     return `~${perSec.toFixed(1)}/sec`;
  if (perSec >= 1/60)  return `~${(perSec * 60).toFixed(1)}/min`;
  return `~${(perSec * 3600).toFixed(1)}/ora`;
}

export function EmailRateLimitsPanel() {
  // Conteggio chiamate nell'ultima ora dalla tabella edge_function_rate_limits
  const usageQuery = useQuery({
    queryKey: ["admin-email-rate-limit-usage"],
    queryFn: async () => {
      const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
      const { data, error } = await supabase
        .from("edge_function_rate_limits")
        .select("function_name")
        .gte("called_at", oneHourAgo)
        .in("function_name", ["send-transactional-v2"]) // l'unica registrata in questa tabella
        .limit(10000);

      if (error) throw error;

      const counts: Record<string, number> = {};
      for (const row of data ?? []) {
        counts[row.function_name] = (counts[row.function_name] ?? 0) + 1;
      }
      return counts;
    },
    staleTime: 30_000,
  });

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        I limiti di rate sono costanti di codice nelle Edge Functions per predicibilità e resilienza: per modificarli serve un
        deploy. Questa pagina è di sola lettura e serve a controllare il carico corrente (chiamate nell'ultima ora, tracciate in{" "}
        <code>edge_function_rate_limits</code>).
        {usageQuery.isFetching && <Loader2 className="ml-2 inline h-3 w-3 animate-spin" aria-label="Aggiornamento conteggi…" />}
      </p>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Funzione</TableHead>
                <TableHead className="text-right">Limite</TableHead>
                <TableHead className="text-right">Throughput</TableHead>
                <TableHead className="text-right">Ultima ora</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead>A cosa serve</TableHead>
                <TableHead>Sorgente</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {LIMITS.map((l) => {
                const usage = usageQuery.data?.[l.functionName] ?? 0;
                return (
                  <TableRow key={l.functionName} className="whitespace-nowrap">
                    <TableCell className="font-medium">{l.humanName}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.maxCalls.toLocaleString("it-IT")} / {formatWindow(l.windowSeconds)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{formatRate(l.maxCalls, l.windowSeconds)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {l.functionName !== "send-transactional-v2" ? <span className="text-muted-foreground">RPC-based</span>
                        : usageQuery.isLoading ? <Skeleton className="ml-auto h-4 w-10" />
                        : <span className={usage > l.maxCalls * 0.8 ? "font-semibold text-destructive" : undefined}>{usage.toLocaleString("it-IT")}</span>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{l.scope}</TableCell>
                    <TableCell className="max-w-72 truncate text-muted-foreground" title={l.purpose}>{l.purpose}</TableCell>
                    <TableCell className="max-w-64 truncate font-mono text-xs text-muted-foreground" title={l.source}>{l.source}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-3 pb-1"><CardTitle className="text-sm font-semibold">Note operative</CardTitle></CardHeader>
        <CardContent className="space-y-2 p-3 pt-0 text-xs text-muted-foreground">
          <p>
            <strong className="text-foreground">send-transactional-v2</strong> conta
            per-utente: una fattura run batch di 100 email consuma 100 chiamate
            dello stesso utente. Oltre 120/min attendere 60 secondi.
          </p>
          <p>
            <strong className="text-foreground">manage-email-domain</strong> usa una
            RPC dedicata ({""}
            <code>
              check_email_domain_rate_limit
            </code>
            ) che conta separatamente add vs verify e si resetta automaticamente
            allo scadere della finestra di 1 ora.
          </p>
          <p>
            Se una company viene rate-limitata persistentemente, verificare log
            Supabase Edge Functions per pattern di abuso o bug nel retry del client.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
