import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { ComandiScheda } from "@/components/admin/settings/SchedaAperta";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { RefreshCw, Mail, AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { formatError } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** Gli esiti in cui l'email non è arrivata o è stata segnalata. */
const GUASTI = new Set(["failed", "bounced", "dropped", "spam"]);

const STATUS_LABEL_IT: Record<string, string> = {
  sent: "Inviato",
  delivered: "Consegnato",
  failed: "Fallito",
  bounced: "Rimbalzato",
  opened: "Aperto",
  clicked: "Click",
  dropped: "Scartato",
  deferred: "Ritardato",
  spam: "Spam",
  unsubscribed: "Disiscritto",
};

interface DeliveryLogRow {
  id: string;
  recipient: string | null;
  subject: string | null;
  template_type: string | null;
  provider: string | null;
  status: string;
  sent_at: string;
  error_message: string | null;
  opened_at: string | null;
  clicked_at: string | null;
}

/**
 * Parse error_message: alcuni provider salvano JSON ({statusCode, message, ...}).
 * Se è un JSON con `message`, usa quello; altrimenti restituisce il raw text.
 */
function parseErrorMessage(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return trimmed;
  try {
    const obj = JSON.parse(trimmed);
    if (obj && typeof obj === "object") {
      if (typeof obj.message === "string") return obj.message;
      if (typeof obj.error === "string") return obj.error;
      if (typeof obj.detail === "string") return obj.detail;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function EmailDeliveryLog() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const { data: logs = [], isLoading, error, refetch, isFetching } = useQuery<DeliveryLogRow[]>({
    queryKey: ["email-delivery-log", statusFilter],
    queryFn: async () => {
      let query = supabase
        .from("email_delivery_log")
        .select("id, recipient, subject, template_type, provider, status, sent_at, error_message, opened_at, clicked_at")
        .order("sent_at", { ascending: false })
        .limit(200);

      // Nessun writer scrive status "opened"/"clicked": il webhook setta solo
      // opened_at/clicked_at, quindi questi filtri usano i timestamp.
      if (statusFilter === "opened") {
        query = query.not("opened_at", "is", null);
      } else if (statusFilter === "clicked") {
        query = query.not("clicked_at", "is", null);
      } else if (statusFilter !== "all") {
        query = query.eq("status", statusFilter);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as DeliveryLogRow[];
    },
    staleTime: 30_000,
    retry: 2,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) => {
      return (
        (l.recipient ?? "").toLowerCase().includes(q) ||
        (l.subject ?? "").toLowerCase().includes(q) ||
        (l.template_type ?? "").toLowerCase().includes(q)
      );
    });
  }, [logs, search]);

  // Status counters per badge guida (es. "Falliti: 3").
  // Aperti/click contati dai timestamp, non dallo status (mai scritto così).
  const statusCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const l of logs) {
      c[l.status] = (c[l.status] ?? 0) + 1;
      if (l.opened_at) c.opened = (c.opened ?? 0) + 1;
      if (l.clicked_at) c.clicked = (c.clicked ?? 0) + 1;
    }
    return c;
  }, [logs]);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="flex items-center justify-between gap-3 flex-wrap">
          <span>Errore caricamento log: {formatError(error)}</span>
          <Button variant="outline" size="sm" onClick={() => refetch()} className="h-7 gap-1 text-xs">
            <RefreshCw className="h-3 w-3" /> Riprova
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-3">
      <ComandiScheda azioni={<BottoneAggiorna onClick={() => void refetch()} disabled={isFetching} inCorso={isFetching} />} />
      <BarraElenco label="Cerca e filtra gli invii"
        destra={<span className="text-xs tabular-nums text-muted-foreground" title="Ultimi 200 invii della piattaforma: la ricerca agisce solo su queste righe">
          {filtered.length}{filtered.length !== logs.length && ` di ${logs.length}`} invii (ultimi 200)
        </span>}>
        <CampoRicerca etichetta="Cerca destinatario, oggetto, template…" valore={search} onCambia={setSearch} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger aria-label="Stato" className={TENDINA_STATO_BARRA}><SelectValue placeholder="Stato" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati</SelectItem>
            {(["sent", "delivered", "failed", "bounced", "opened", "clicked", "deferred", "dropped", "spam", "unsubscribed"] as const).map((s) => (
              <SelectItem key={s} value={s}>{STATUS_LABEL_IT[s]}{statusCounts[s] > 0 && ` (${statusCounts[s]})`}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-3">
              {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : filtered.length === 0 ? (
            <StatoVuoto icona={Mail}
              titolo={logs.length === 0
                ? "Nessun log di invio email trovato"
                : `Nessun risultato per ${search ? `"${search}"` : `stato "${STATUS_LABEL_IT[statusFilter] ?? statusFilter}"`}`}
              testo={logs.length === 0 ? "I log appariranno quando la piattaforma invierà email." : "Prova a modificare i filtri o pulire la ricerca."}
              azione={(search || statusFilter !== "all") && logs.length > 0 ? (
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => { setSearch(""); setStatusFilter("all"); }}>Pulisci filtri</Button>
              ) : undefined} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Destinatario</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead>Oggetto</TableHead>
                  <TableHead>Errore</TableHead>
                  <TableHead>Template</TableHead>
                  <TableHead>Provider</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((log) => {
                  const errMsg = parseErrorMessage(log.error_message);
                  return (
                    <TableRow key={log.id} className="whitespace-nowrap">
                      <TableCell className="tabular-nums text-muted-foreground">{format(new Date(log.sent_at), "dd MMM yy HH:mm", { locale: it })}</TableCell>
                      <TableCell className="max-w-56 truncate font-medium" title={log.recipient ?? ""}>{log.recipient || "—"}</TableCell>
                      <TableCell className={cn(GUASTI.has(log.status) && "font-medium text-destructive")}>{STATUS_LABEL_IT[log.status] ?? log.status}</TableCell>
                      <TableCell className="max-w-72 truncate" title={log.subject ?? ""}>{log.subject || "—"}</TableCell>
                      <TableCell className="max-w-56 truncate text-destructive" title={errMsg ?? undefined}>{errMsg || <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="max-w-40 truncate text-muted-foreground" title={log.template_type ?? undefined}>{log.template_type || "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{log.provider || "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
