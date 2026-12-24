import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useSearchParams } from "react-router-dom";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { AvvisoArancio } from "@/components/admin/settings/AvvisoArancio";
import { colonnaTesto } from "@/components/admin/settings/colonnaTesto";
import { LetturaFallita } from "@/components/admin/settings/LetturaFallita";
import { StatoTesto } from "@/components/admin/settings/StatoTesto";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { AccantoPagina, ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Shield, CheckCircle, XCircle, FileText } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

const ACTION_LABELS: Record<string, string> = {
  data_export_completed: "Export dati completato",
  deletion_requested: "Cancellazione richiesta",
  deletion_completed: "Account cancellato",
  deletion_rejected: "Cancellazione rifiutata",
  consent_granted: "Consenso concesso",
  consent_revoked: "Consenso revocato",
};

const STATI: Record<string, string> = { pending: "In attesa", processing: "In elaborazione", completed: "Completata", rejected: "Rifiutata" };

interface RichiestaGdpr {
  id: string;
  request_type: string;
  status: string;
  created_at: string;
  reason: string | null;
  profiles?: { first_name: string | null; last_name: string | null } | null;
}

interface VoceRegistro {
  id: string;
  action: string;
  created_at: string;
  details?: { consent_type?: string; request_id?: string } | null;
}

type Vista = "requests" | "audit";

export default function AdminGDPR() {
  const queryClient = useQueryClient();
  // La vista aperta sta nell'indirizzo, come la scheda dell'hub Operazioni.
  const [parametri, setParametri] = useSearchParams();
  const vista: Vista = parametri.get("vista") === "audit" ? "audit" : "requests";
  const cambiaVista = (v: Vista) => setParametri((prima) => {
    const dopo = new URLSearchParams(prima);
    if (v === "requests") dopo.delete("vista");
    else dopo.set("vista", v);
    return dopo;
  }, { replace: true });

  const { data: requests = [], isLoading, isError: isRequestsError, isFetching, refetch: refetchRequests } = useQuery({
    queryKey: queryKeys.admin.gdprRequests,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("gdpr-compliance", {
        body: { action: "admin_get_requests" },
      });
      if (error) throw error;
      return (data ?? []) as RichiestaGdpr[];
    },
    staleTime: 2 * 60 * 1000,
  });

  const registro = useQuery({
    queryKey: queryKeys.admin.gdprAuditLog,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("gdpr-compliance", {
        body: { action: "get_audit_log" },
      });
      if (error) throw error;
      return (data ?? []) as VoceRegistro[];
    },
    staleTime: 5 * 60 * 1000,
  });

  const auditLog = registro.data ?? [];

  const processDeletion = useMutation({
    mutationFn: async ({ request_id, approve }: { request_id: string; approve: boolean }) => {
      const { error } = await supabase.functions.invoke("gdpr-compliance", {
        body: { action: "process_deletion", request_id, approve },
      });
      if (error) throw error;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.gdprRequests });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.gdprAuditLog });
      toast.success(vars.approve ? "Richiesta approvata — account cancellato" : "Richiesta rifiutata");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const pendingDeletions = requests.filter(r => r.request_type === "deletion" && r.status === "pending");

  const comandi = (req: RichiestaGdpr) => req.request_type === "deletion" && req.status === "pending" && (
    <>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs"><CheckCircle className="h-3 w-3" /> Approva</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approvare la cancellazione?</AlertDialogTitle>
            <AlertDialogDescription>
              L'account dell'utente verrà eliminato definitivamente. Questa azione è irreversibile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => processDeletion.mutate({ request_id: req.id, approve: true })} className="bg-destructive text-destructive-foreground">
              Elimina account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => processDeletion.mutate({ request_id: req.id, approve: false })}>
        <XCircle className="h-3 w-3" /> Rifiuta
      </Button>
    </>
  );
  const quando = (data: string) => format(new Date(data), "dd MMM yyyy HH:mm", { locale: it });
  const aggiorna = () => { void refetchRequests(); void registro.refetch(); };

  return (
    <>
      <AccantoPagina>
        <VisteElenco label="GDPR" valore={vista} onCambia={cambiaVista} viste={[{ id: "requests", nome: "Richieste" }, { id: "audit", nome: "Registro" }]} />
      </AccantoPagina>
      <ComandiPagina azioni={<BottoneAggiorna onClick={aggiorna} inCorso={isFetching || registro.isFetching} />} />

      {pendingDeletions.length > 0 && (
        <AvvisoArancio>
          <strong>{pendingDeletions.length}</strong> richiest{pendingDeletions.length === 1 ? "a" : "e"} di cancellazione in attesa di approvazione.
        </AvvisoArancio>
      )}

      {vista === "requests" ? (
        <>
          {!isLoading && !isRequestsError && <p className="text-xs text-muted-foreground">{requests.length} richiest{requests.length === 1 ? "a" : "e"} totali</p>}
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              {isLoading ? <Attesa /> : isRequestsError ? (
                <LetturaFallita testo="Errore nel caricamento delle richieste." onRiprova={() => void refetchRequests()} />
              ) : requests.length === 0 ? (
                <StatoVuoto icona={Shield} titolo="Nessuna richiesta" />
              ) : (
                <ElencoTabella<(typeof requests)[number]> nome="Richieste GDPR" righe={requests} chiave={(r) => r.id} comandi={comandi} colonne={[
                  { titolo: "Utente", cella: (r) => `${r.profiles?.first_name ?? ""} ${r.profiles?.last_name ?? ""}`.trim() || "—" },
                  { titolo: "Tipo", cella: (r) => r.request_type === "export" ? "Export" : "Cancellazione" },
                  { titolo: "Stato", cella: (r) => <StatoTesto tono={r.status === "pending" ? "attenzione" : undefined}>{STATI[r.status] ?? r.status}</StatoTesto>, telefono: "destra" },
                  { titolo: "Data", cella: (r) => quando(r.created_at), classe: "tabular-nums text-muted-foreground" },
                  colonnaTesto("Motivo", (r) => r.reason, "text-muted-foreground md:max-lg:max-w-24"),
                ]} />
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">Log immutabile di tutte le azioni relative alla privacy</p>
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              {registro.isLoading ? <Attesa /> : registro.isError ? (
                <LetturaFallita testo="Errore nel caricamento del registro." onRiprova={() => void registro.refetch()} />
              ) : auditLog.length === 0 ? (
                <StatoVuoto icona={FileText} titolo="Nessuna voce nel registro" />
              ) : (
                <ElencoTabella nome="Registro GDPR" righe={auditLog} chiave={(l) => l.id} colonne={[
                  { titolo: "Azione", cella: (l) => ACTION_LABELS[l.action] || l.action },
                  { titolo: "Dettagli", cella: (l) => l.details?.consent_type || l.details?.request_id?.substring(0, 8) || "—", classe: "text-muted-foreground" },
                  { titolo: "Data", cella: (l) => quando(l.created_at), classe: "tabular-nums text-muted-foreground" },
                ]} />
              )}
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}

const Attesa = () => <div className="space-y-2 p-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;
