/** Coda delle azioni di Silvio: si aggiorna ogni 15 secondi, le fallite si rilanciano, quelle in attesa si annullano. */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Clock } from "lucide-react";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { STATI_AZIONE } from "./shared";
import type { QueueAction } from "./shared";

/** Il testo scritto da un assistente (Sofia, Marco, Giorgio): da qui non parte, si legge e si copia. */
function BozzaAssistente({ azione }: { azione: QueueAction }) {
  const p = azione.payload ?? {};
  const testo = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const oggetto = testo(p.subject);
  const noti = [testo(p.body), testo(p.reply), testo(p.draft)].filter(Boolean);
  const corpo = noti.length > 0
    ? noti.join("\n\n")
    : Object.entries(p)
        .filter(([chiave]) => !["workflow_key", "from_persona", "target_company_id"].includes(chiave))
        .map(([chiave, v]) => `${chiave}: ${testo(v) ?? JSON.stringify(v, null, 2)}`)
        .join("\n\n");
  return (
    <div className="space-y-2 p-3 text-sm">
      <p className="text-xs text-muted-foreground">È una bozza: non parte da sola. Copiala per inviarla, poi cancellala dalla coda.</p>
      {oggetto && <p className="font-medium">{oggetto}</p>}
      <p className="whitespace-pre-wrap break-words">{corpo}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          navigator.clipboard.writeText([oggetto, corpo].filter(Boolean).join("\n\n"))
            .then(() => toast.success("Testo copiato"), () => toast.error("Copia non riuscita: seleziona il testo a mano"));
        }}
      >
        Copia il testo
      </Button>
    </div>
  );
}

export function QueueTab() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["silvio-action-queue", statusFilter],
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      let q = supabase
        .from("silvio_action_queue")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (statusFilter !== "all") q = q.eq("status", statusFilter);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as QueueAction[];
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc(
        "silvio_admin_update_queue_action" as never,
        {
          p_action_id: id,
          p_operation: "cancel",
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Azione cancellata");
      queryClient.invalidateQueries({ queryKey: ["silvio-action-queue"] });
    },
    onError: (e) =>
      toast.error("Errore cancellazione", { description: String(e) }),
  });

  const retryMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc(
        "silvio_admin_update_queue_action" as never,
        {
          p_action_id: id,
          p_operation: "retry",
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Rimessa in coda");
      queryClient.invalidateQueries({ queryKey: ["silvio-action-queue"] });
    },
    onError: (e) => toast.error("Errore nuovo tentativo", { description: String(e) }),
  });

  const comandi = (a: QueueAction) => (
    <>
      {a.status === "failed" && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={async () => {
            if (await confirm({ title: "Rimettere in coda questa azione fallita?", confirmLabel: "Riprova" })) retryMutation.mutate(a.id);
          }}
          disabled={retryMutation.isPending}
        >
          Riprova
        </Button>
      )}
      {(a.status === "queued" || a.status === "awaiting_approval") && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs text-red-700"
          onClick={async () => {
            if (await confirm({ title: "Cancellare questa azione dalla coda Silvio?", confirmLabel: "Cancella", variant: "destructive" })) cancelMutation.mutate(a.id);
          }}
          disabled={cancelMutation.isPending}
        >
          Cancella
        </Button>
      )}
    </>
  );

  return (
    <>
      <ComandiPagina azioni={<BottoneAggiorna inCorso={isFetching} onClick={() => void refetch()} />} />
      <BarraElenco label="Filtra la coda">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger aria-label="Stato" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati</SelectItem>
            {Object.entries(STATI_AZIONE).map(([id, { nome }]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
          ) : !data || data.length === 0 ? (
            <StatoVuoto icona={Clock} titolo="Coda vuota" testo="Nessuna azione in programma." />
          ) : (
            <ElencoTabella
              nome="Coda delle azioni"
              righe={data}
              chiave={(a) => a.id}
              colonne={[
                { titolo: "Azione", cella: (a) => a.action_type },
                { titolo: "Stato", cella: (a) => <Stato tono={STATI_AZIONE[a.status]?.tono}>{STATI_AZIONE[a.status]?.nome ?? a.status}</Stato>, telefono: "destra" },
                { titolo: "Origine", cella: (a) => a.initiated_by },
                { titolo: "Tentativi", numero: true, cella: (a) => `${a.attempts}/${a.max_attempts}` },
                { titolo: "Prevista", cella: (a) => format(new Date(a.scheduled_for), "dd/MM HH:mm:ss", { locale: it }) },
                { titolo: "Ultimo errore", cella: (a) => a.last_error ? <TestoLungo testo={a.last_error} /> : "—" },
              ]}
              comandi={comandi}
              dettaglio={(a) => a.status === "awaiting_approval" ? <BozzaAssistente azione={a} /> : null}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
