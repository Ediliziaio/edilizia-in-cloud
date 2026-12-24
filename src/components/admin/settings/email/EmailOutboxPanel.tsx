import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Inbox, Play, RefreshCw } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { ComandiScheda } from "@/components/admin/settings/SchedaAperta";
import { StatoTesto } from "@/components/admin/settings/StatoTesto";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatError } from "@/lib/errors";

// Gli stati sono quelli del CHECK di `email_outbox`
// (20260510100000_email_client_foundations): draft, queued, sending, sent,
// failed, cancelled. Qui si mostravano invece processing, dead e suppressed,
// che vengono dalla email_outbox mai creata della migrazione «enterprise
// hardening»: tre filtri sempre a zero, e `sending` — l'invio in corso, il solo
// stato in cui una mail può restare appesa — invisibile.
type OutboxStatus = "all" | "draft" | "queued" | "sending" | "sent" | "failed" | "cancelled";

interface OutboxRow {
  id: string;
  company_id: string | null;
  to_emails: string[] | null;
  subject: string;
  status: string;
  attempts: number;
  max_attempts: number;
  provider_message_id: string | null;
  last_error: string | null;
  scheduled_for: string | null;
  created_at: string;
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Bozza",
  queued: "In coda",
  sending: "Invio in corso",
  sent: "Inviata",
  failed: "Fallita",
  cancelled: "Annullata",
};

const COUNT_STATUSES = ["draft", "queued", "sending", "sent", "failed", "cancelled"] as const;

export function EmailOutboxPanel() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<OutboxStatus>("all");

  // Conteggi per stato via head-count exact, indipendenti dal filtro
  // corrente (prima erano calcolati sulle sole 200 righe filtrate).
  const { data: counts = {} } = useQuery({
    queryKey: ["admin-email-outbox", "counts"],
    queryFn: async () => {
      const results = await Promise.all(
        COUNT_STATUSES.map((s) =>
          supabase
            .from("email_outbox" as never)
            .select("id", { count: "exact", head: true })
            .eq("status" as never, s as never)
        )
      );
      const next: Record<string, number> = {};
      COUNT_STATUSES.forEach((s, i) => {
        if (results[i].error) throw results[i].error;
        next[s] = results[i].count ?? 0;
      });
      return next;
    },
    staleTime: 20_000,
    refetchInterval: (query) => {
      const data = query.state.data as Record<string, number> | undefined;
      return data && (data.queued ?? 0) + (data.processing ?? 0) > 0 ? 15_000 : false;
    },
  });

  const hasActiveJobs = (counts.queued ?? 0) + (counts.sending ?? 0) > 0;

  const { data: rows = [], isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-email-outbox", status],
    queryFn: async () => {
      let query = supabase
        .from("email_outbox" as never)
        // Colonne reali della tabella: prima si chiedevano stream, recipient,
        // provider e scheduled_at — nessuna delle quattro esiste, e la query
        // falliva a ogni apertura del pannello.
        .select("id, company_id, to_emails, subject, status, attempts, max_attempts, provider_message_id, last_error, scheduled_for, created_at")
        .order("created_at" as never, { ascending: false })
        .limit(200);
      if (status !== "all") query = query.eq("status" as never, status as never);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as unknown as OutboxRow[];
    },
    staleTime: 20_000,
    refetchInterval: hasActiveJobs ? 15_000 : false,
  });

  const processQueue = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("process-email-outbox", {
        body: { limit: 50, workerId: "superadmin-manual-run" },
      });
      if (error) throw error;
      return data as { claimed?: number; sent?: number; failed?: number; dead?: number; suppressed?: number };
    },
    onSuccess: (data) => {
      toast.success(`Coda processata: ${data.sent ?? 0} inviate, ${data.failed ?? 0} fallite`);
      qc.invalidateQueries({ queryKey: ["admin-email-outbox"] });
    },
    onError: (err: Error) => {
      toast.error(`Errore processamento coda: ${err.message}`);
    },
  });

  return (
    <div className="space-y-3">
      <ComandiScheda
        azioni={<BottoneAggiorna onClick={() => void refetch()} disabled={isFetching} inCorso={isFetching} />}
        nuovo={
          <Button size="sm" className="h-8 text-xs" onClick={() => processQueue.mutate()} disabled={processQueue.isPending}>
            <Play />Processa 50
          </Button>
        } />
      <BarraElenco label="Filtra la coda email">
        <Select value={status} onValueChange={(value) => setStatus(value as OutboxStatus)}>
          <SelectTrigger aria-label="Stato" className={TENDINA_STATO_BARRA}><SelectValue placeholder="Stato" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati</SelectItem>
            {COUNT_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>{STATUS_LABELS[s]}{counts[s] ? ` (${counts[s]})` : ""}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {counts.failed > 0 && <StatoTesto icona={AlertTriangle} tono="errore">{counts.failed} fallite</StatoTesto>}
      </BarraElenco>

      {error && (
        <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex items-center justify-between gap-3 flex-wrap">
            <span>Errore caricamento coda email: {formatError(error)}</span>
            <Button variant="outline" size="sm" onClick={() => refetch()} className="h-7 gap-1 text-xs">
              <RefreshCw className="h-3 w-3" /> Riprova
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!error && (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {isLoading ? (
              <div className="space-y-2 p-3">
                {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
              </div>
            ) : rows.length === 0 ? (
              <StatoVuoto icona={Inbox} titolo="Nessun job email trovato per questo filtro." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="whitespace-nowrap">
                    <TableHead>Data</TableHead>
                    <TableHead>Destinatario</TableHead>
                    <TableHead>Stato</TableHead>
                    <TableHead>Oggetto</TableHead>
                    <TableHead>Errore</TableHead>
                    <TableHead className="text-right">Tentativi</TableHead>
                    <TableHead>ID messaggio</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => {
                    const destinatari = (row.to_emails ?? []).join(", ");
                    return (
                      <TableRow key={row.id} className="whitespace-nowrap">
                        <TableCell className="tabular-nums text-muted-foreground" title={`Creata: ${format(new Date(row.created_at), "dd MMM yy HH:mm", { locale: it })}`}>
                          {format(new Date(row.scheduled_for || row.created_at), "dd MMM yy HH:mm", { locale: it })}
                        </TableCell>
                        <TableCell className="max-w-56 truncate font-medium" title={destinatari || undefined}>{destinatari || "—"}</TableCell>
                        <TableCell className={cn(row.status === "failed" && "font-medium text-destructive")}>{STATUS_LABELS[row.status] ?? row.status}</TableCell>
                        <TableCell className="max-w-72 truncate" title={row.subject}>{row.subject}</TableCell>
                        <TableCell className="max-w-56 truncate text-destructive" title={row.last_error ?? undefined}>{row.last_error || <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell className="text-right tabular-nums">{row.attempts}/{row.max_attempts}</TableCell>
                        <TableCell className="max-w-48 truncate font-mono text-xs text-muted-foreground" title={row.provider_message_id ?? undefined}>{row.provider_message_id ?? "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
