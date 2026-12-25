// MP-FINAL — Dettaglio broadcast con progress + recipients.

import { TestataScheda } from "@/components/orders/TestataScheda";
import { useParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, Loader2, RefreshCw, Send, XCircle } from "lucide-react";
import {
  useCancelBroadcast,
  useWABroadcast,
  useWABroadcastRecipients,
} from "@/hooks/whatsapp/useWABroadcasts";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { invioFermo, nomeModello, statoDestinatario, statoInvio } from "@/lib/whatsapp/modelli";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export default function BroadcastDetailPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const { data: bc, isLoading, isError, error, refetch, isFetching } = useWABroadcast(id);
  const { data: recipients, isError: recipientsError } = useWABroadcastRecipients(id);
  const cancel = useCancelBroadcast();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-6">
        <Card className="p-8 text-center border-destructive/20 bg-destructive/5">
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-destructive" />
          <h1 className="font-semibold">{t("Invio non caricato")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {(error as Error)?.message || t("Non riesco a caricare questo invio.")}
          </p>
          <Button className="mt-4" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            {t("Riprova")}
          </Button>
        </Card>
      </div>
    );
  }

  if (!bc) {
    return <div className="p-6 text-sm text-muted-foreground">{t("Invio non trovato.")}</div>;
  }

  const total = bc.total_contacts ?? 0;
  const sent = bc.sent_count ?? 0;
  const failed = bc.failed_count ?? 0;
  const avanzamento = total > 0 ? Math.round(((sent + failed) / total) * 100) : 0;
  const stato = statoInvio(bc.status);
  const fermo = invioFermo(bc);
  const quando = (iso: string | null) => iso ? new Date(iso).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" }) : "—";

  return (
    <div className="eic-workspace space-y-3">
      <TestataScheda titolo={bc.nome ?? t("Invio di massa")} icona={Send} sotto={<>{nomeModello(bc.template_name)} · {quando(bc.scheduled_at)}</>} />
      {/* Il «sotto» della testata si vede solo sul telefono. */}
      <p className="text-sm text-muted-foreground max-md:hidden">{nomeModello(bc.template_name)} · {quando(bc.scheduled_at)}</p>
      <div className="flex flex-wrap items-center gap-3">
        {fermo && <p role="status" className="min-w-0 flex-1 text-sm text-orange-700 dark:text-orange-300">{t("L'orario previsto è passato e l'invio non è ancora partito. Nessuno ha ricevuto il messaggio: se non parte, annullalo e avvisa l'assistenza.")}</p>}
        <div className="flex items-center gap-3">
          <Badge className={stato.tono}>{t(stato.nome)}</Badge>
          {(bc.status === "scheduled" || bc.status === "sending") && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <XCircle className="mr-2 h-4 w-4" />
                  {t("Annulla")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("Annullare l'invio?")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t("Impedirà l'invio ai destinatari rimanenti. Quelli già inviati restano.")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("No, mantieni")}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => cancel.mutate(bc.id)}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    {t("Sì, annulla")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      <FasciaNumeri label={t("Andamento dell'invio")}>
        <Dato nome={t("Destinatari")} valore={total} />
        <Dato nome={t("Inviati")} valore={sent} nota={total > 0 ? `${avanzamento}%` : undefined} />
        <Dato nome={t("Non riusciti")} valore={failed} tono={failed > 0 ? "urgente" : undefined} />
        <Dato nome={t("Risposte")} valore={bc.replied_count ?? 0} />
      </FasciaNumeri>

      <Card>
        <CardHeader>
          <CardTitle>{t("Destinatari")}</CardTitle>
        </CardHeader>
        <CardContent>
          {(recipients?.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">
              {recipientsError ? t("Destinatari non caricati. Riprova aggiornando la pagina.") : t("Nessun destinatario.")}
            </p>
          ) : (
            <div className="overflow-x-auto max-h-96">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Telefono")}</TableHead>
                    <TableHead>{t("Stato")}</TableHead>
                    <TableHead>{t("Inviato")}</TableHead>
                    <TableHead>{t("Consegnato")}</TableHead>
                    <TableHead>{t("Letto")}</TableHead>
                    <TableHead>{t("Errore")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(recipients ?? []).slice(0, 200).map((r) => (
                    <TableRow key={r.id} className="whitespace-nowrap">
                      <TableCell className="font-mono text-xs">{r.phone}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">{t(statoDestinatario(bc.status === "cancelled" && r.status === "pending" ? "cancelled" : r.status))}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {quando(r.sent_at)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {quando(r.delivered_at)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {quando(r.read_at)}
                      </TableCell>
                      <TableCell className="max-w-64 truncate text-xs text-destructive" title={r.error_message ?? undefined}>
                        {r.error_message}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {(recipients?.length ?? 0) > 200 && (
                <p className="text-xs text-muted-foreground text-center py-2">{t("Qui vedi i primi 200.")}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
