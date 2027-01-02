/**
 * «Cancella il tuo account» dentro l'area operai. La pagina «Sicurezza e privacy» l'operaio non la vede, e sul
 * telefono la cancellazione era nascosta: restava solo scrivere una email. Apple chiede di poterla avviare dall'app.
 * La richiesta è la stessa dell'ufficio (gdpr-compliance) e la esamina l'assistenza.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { messaggioErrore } from "@/lib/campo/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";

interface Richiesta { request_type: string; status: string }

async function chiama<T>(body: { action: "get_requests" | "request_deletion" }): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gdpr-compliance", { body });
  if (error) throw new Error(await edgeErrorMessage(error, ""));
  return data as T;
}

export function CancellaAccountCampo() {
  const t = useT();
  const qc = useQueryClient();
  const richieste = useQuery({ queryKey: queryKeys.gdpr.requests, queryFn: () => chiama<Richiesta[]>({ action: "get_requests" }) });
  const inCorso = (richieste.data ?? []).some(r => r.request_type === "deletion" && ["pending", "processing"].includes(r.status));
  const chiedi = useMutation({
    mutationFn: () => chiama<unknown>({ action: "request_deletion" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.gdpr.requests });
      toast.success(t("Richiesta inviata. La esamina l'assistenza di Edilizia in Cloud."));
    },
    onError: (e: Error) => toast.error(messaggioErrore(e, t("Non sono riuscito a inviare la richiesta. Riprova tra un attimo."))),
  });
  return (
    <Card className="mt-4 space-y-2 p-4 max-sm:mt-3 max-sm:p-3">
      <h2 className="text-base font-semibold">{t("Cancella il tuo account")}</h2>
      {inCorso ? (
        <p role="status" className="text-sm text-muted-foreground">{t("Hai già una richiesta di cancellazione in corso.")}</p>
      ) : (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" className="min-h-11 gap-2 text-destructive" disabled={chiedi.isPending}>
              <Trash2 className="h-4 w-4" aria-hidden="true" /> {t("Chiedi la cancellazione")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("Confermi la richiesta di cancellazione?")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("Se l'assistenza la approva, il tuo accesso viene cancellato e il tuo profilo anonimizzato (nome, cognome, telefono e foto vengono tolti).")} <strong>{t("Non si può annullare.")}</strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => chiedi.mutate()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                {t("Sì, chiedi la cancellazione")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Card>
  );
}
