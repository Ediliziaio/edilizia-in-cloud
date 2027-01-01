import { useState } from "react";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import { cn } from "@/lib/utils";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertTriangle,
  RefreshCw,
  Webhook,
  CheckCircle2,
  XCircle,
  Clock,
  RotateCcw,
  Ban,
  Play,
  type LucideIcon,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useWebhookLogs, useWebhookStats, useRetryWebhook } from "@/hooks/useWebhookAlerts";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";

const STATUS_CONFIG: Record<string, { label: string; icon: LucideIcon; guasto?: boolean }> = {
  received:  { label: "Ricevuto",   icon: Clock },
  processed: { label: "Processato", icon: CheckCircle2 },
  failed:    { label: "Fallito",    icon: XCircle, guasto: true },
  retried:   { label: "Ritentato",  icon: RotateCcw },
  exhausted: { label: "Esaurito",   icon: Ban, guasto: true },
};

function useAutoRetryBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetchWithTimeout(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/retry-failed-webhooks`,
        {
          method: "POST",
          timeoutMs: 30_000,
          context: "webhook.retry-batch",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session?.access_token ?? ""}`,
          },
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      return res.json() as Promise<{ processed: number; retried_ok: number; failed_again: number; exhausted: number }>;
    },
    onSuccess: (r) => {
      toast.success(`Auto-retry completato: ${r.retried_ok} ok, ${r.failed_again} ancora falliti, ${r.exhausted} esauriti`);
      void qc.invalidateQueries({ queryKey: ["admin", "webhook-logs"] });
      void qc.invalidateQueries({ queryKey: ["admin", "webhook-stats"] });
    },
    onError: (err: Error) => toast.error(`Auto-retry fallito: ${err.message}`),
  });
}

export function WebhookAlertsPanel() {
  const [providerFilter, setProviderFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const { data: logs = [], isLoading, refetch } = useWebhookLogs({
    provider: providerFilter,
    status: statusFilter,
  });
  const { data: stats } = useWebhookStats();
  const retryMutation = useRetryWebhook();
  const autoRetryMutation = useAutoRetryBatch();
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const handleRetry = (id: string) => {
    setRetryingId(id);
    retryMutation.mutate(id, { onSettled: () => setRetryingId(null) });
  };

  const hasFailed = (stats?.failed_today ?? 0) > 0;
  const successo = stats?.success_rate ?? 100;

  return (
    <PaginaAzienda titolo="Registro webhook" icona={Webhook}
      azioni={<>
        <Button
          variant="outline" size="sm" className={BOTTONE_SECONDARIO}
          onClick={() => autoRetryMutation.mutate()}
          disabled={autoRetryMutation.isPending || (stats?.pending_retry ?? 0) === 0}
          title="Ritenta automaticamente tutti i webhook falliti in coda"
        >
          {autoRetryMutation.isPending ? <RefreshCw className="animate-spin" /> : <Play />}
          Lancia Auto-Retry
        </Button>
        <BottoneAggiorna onClick={() => void refetch()} disabled={isLoading} inCorso={isLoading} />
      </>}>
      {/* Alert se ci sono webhook falliti */}
      {hasFailed && (
        <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <strong>{stats!.failed_today} webhook falliti</strong> nelle ultime 24 ore.
            Controlla i log e ritenta manualmente se necessario.
          </AlertDescription>
        </Alert>
      )}

      <NumeriPagina titolo="Webhook in entrata" icona={Webhook} numeri={[
        { nome: "Oggi", valore: stats?.total_today ?? 0, spiega: "Webhook ricevuti da GoCardless, Stripe e Telnyx" },
        { nome: "Falliti oggi", valore: stats?.failed_today ?? 0, tono: hasFailed ? "critico" : undefined },
        { nome: "In attesa retry", valore: stats?.pending_retry ?? 0 },
        { nome: "Tasso successo", valore: `${successo}%`, tono: successo < 80 ? "critico" : undefined },
      ]} />

      <BarraElenco label="Filtra il registro webhook" destra={<span className="text-xs tabular-nums text-muted-foreground">{logs.length} eventi</span>}>
        <Select value={providerFilter} onValueChange={setProviderFilter}>
          <SelectTrigger aria-label="Provider" className={`${TENDINA_STATO_BARRA} max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:shrink`}><SelectValue placeholder="Provider" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti i provider</SelectItem>
            <SelectItem value="gocardless">GoCardless</SelectItem>
            <SelectItem value="stripe">Stripe</SelectItem>
            <SelectItem value="telnyx">Telnyx</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger aria-label="Stato" className={`${TENDINA_STATO_BARRA} max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:shrink`}><SelectValue placeholder="Stato" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati</SelectItem>
            <SelectItem value="failed">Solo falliti</SelectItem>
            <SelectItem value="exhausted">Esauriti</SelectItem>
            <SelectItem value="received">In attesa</SelectItem>
            <SelectItem value="processed">Processati</SelectItem>
            <SelectItem value="retried">Ritentati</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : logs.length === 0 ? (
            <StatoVuoto icona={Webhook} titolo="Nessun webhook trovato" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quando</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Evento</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead className="text-right">Tentativi falliti</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead><span className="sr-only">Azioni</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => {
                  const { label, icon: Icona, guasto } = STATUS_CONFIG[log.status] ?? STATUS_CONFIG.received;
                  const ritentando = retryingId === log.id;
                  return (
                    <TableRow key={log.id} className="whitespace-nowrap">
                      <TableCell className="text-muted-foreground" title={new Date(log.received_at).toLocaleString("it-IT")}>
                        {formatDistanceToNow(new Date(log.received_at), { addSuffix: true, locale: it })}
                      </TableCell>
                      <TableCell>{log.provider}</TableCell>
                      <TableCell className="font-mono text-xs">{log.event_type}</TableCell>
                      <TableCell>
                        <span className={cn("inline-flex items-center gap-1.5", guasto && "font-medium text-destructive")}>
                          <Icona className="h-3.5 w-3.5 shrink-0" />{label}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{log.fail_count || "—"}</TableCell>
                      <TableCell className="max-w-80 truncate" title={log.last_fail_reason ?? undefined}>{log.last_fail_reason ?? "—"}</TableCell>
                      <TableCell className="py-1 text-right">
                        {log.status === "failed" && (
                          <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => handleRetry(log.id)} disabled={ritentando}>
                            {ritentando ? <RefreshCw className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                            Riprova
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </PaginaAzienda>
  );
}
