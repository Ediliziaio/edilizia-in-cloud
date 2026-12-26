/**
 * BonificaPanel — MP-EMAIL-AI-12 · Metti in ordine la casella (arretrato)
 *
 * Panoramica del backlog (non lette) per categoria + azione di MASSA "Archivia
 * tutte" per gruppo, con ANNULLA. Sicuro: archivia (reversibile), mai cancella.
 */
import { useState } from "react";
import {useEmailCleanupAccess} from "@/hooks/useEmailCleanupAccess";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, Undo2, Loader2, Inbox, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useBonificaOverview, useBonificaArchivia, useBonificaAnnulla } from "@/lib/email-ai/hooks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const LABEL: Record<string, string> = {
  cliente: "Clienti", fornitore: "Fornitori", preventivo: "Preventivi", fattura: "Fatture",
  opportunita: "Opportunità", supporto: "Supporto", pratica: "Pratiche", newsletter: "Newsletter",
  social: "Social", notifica: "Notifiche", spam: "Spam", operaio: "HR / Operai", altro: "Altro",
};

export function BonificaPanel() {
  const t = useT();
  const access=useEmailCleanupAccess();
  const { data: gruppi, isLoading,isError,refetch,isFetching } = useBonificaOverview();
  const archivia = useBonificaArchivia();
  const annulla = useBonificaAnnulla();
  const qc = useQueryClient();
  const ownerKey=JSON.stringify([access.actor,access.company]);
  const [savedAzione, setLastAzione] = useState<{ id: string; categoria: string; count: number;ownerKey:string } | null>(null);
  const lastAzione=savedAzione?.ownerKey===ownerKey?savedAzione:null;

  const totale = (gruppi ?? []).reduce((s, g) => s + g.n, 0);
  if(!access.allowed)return <p role="status">{t("Non hai il permesso di consultare questa sezione.")}</p>;

  if (isLoading) {
    return <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {t("Analizzo l'arretrato…")}</div>;
  }
  const errore=isError?<div role="alert" className="space-y-2 rounded-lg border p-3 text-sm"><p>{t("Non riesco a leggere i dati. Riprova tra poco.")}</p><Button variant="outline" disabled={isFetching} onClick={()=>void refetch()}>{t("Riprova")}</Button></div>:null;
  if(isError&&(!gruppi?.length)&&!lastAzione)return errore;

  if (totale === 0 && !lastAzione) {
    return (
      <div className="flex flex-col items-center gap-2 p-8 text-center">
        <CheckCircle2 className="h-8 w-8 text-emerald-500" />
        <p className="text-sm font-medium text-slate-700">{t("Casella in ordine")}</p>
        <p className="text-xs text-muted-foreground">{t("Nessuna email arretrata da smaltire.")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {errore}
      <div className="flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3">
        <Inbox className="h-5 w-5 text-blue-600" />
        <div>
          <p className="text-sm font-semibold text-blue-900">{t("{totale} email arretrate", { totale: String(totale ?? "") })}</p>
          <p className="text-xs text-blue-800/80">{t("Archivia a blocchi le categorie che non richiedono azione. Reversibile.")}</p>
        </div>
      </div>

      {lastAzione && (
        <div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
          <span className="text-amber-800">{t("Archiviate {n} email ({categoria}).", { n: lastAzione.count, categoria: LABEL[lastAzione.categoria] ? t(LABEL[lastAzione.categoria]) : lastAzione.categoria })}</span>
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs"
                  disabled={!access.canAct||annulla.isPending}
                  onClick={() => annulla.mutate({ azione_id: lastAzione.id }, { onSuccess: () => setLastAzione(null) })}>
            <Undo2 className="h-3.5 w-3.5" /> {t("Annulla")}
          </Button>
        </div>
      )}

      <div className="space-y-1.5">
        {(gruppi ?? []).map((g) => {
          const busy = archivia.isPending && archivia.variables?.categoria === g.categoria;
          const archiviabile = ["newsletter", "social", "notifica", "spam"].includes(g.categoria);
          return (
            <div key={g.categoria} className="flex items-center justify-between rounded-lg border bg-white px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-slate-800">{LABEL[g.categoria] ? t(LABEL[g.categoria]) : g.categoria}</span>
                <Badge variant="secondary" className="text-[10px]">{g.n}</Badge>
                {archiviabile && <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700">{t("consigliato")}</Badge>}
              </div>
              <Button size="sm" variant={archiviabile ? "default" : "outline"}
                      className={archiviabile ? "h-7 gap-1 bg-blue-600 text-xs hover:bg-blue-700" : "h-7 gap-1 text-xs"}
                      disabled={!access.canAct||busy}
                      onClick={() => archivia.mutate({ categoria: g.categoria }, {
                        onSuccess: (data) => { if (data.azione_id) setLastAzione({ id: data.azione_id, categoria: g.categoria, count: data.count,ownerKey }); void qc.invalidateQueries({ queryKey: ["email-bonifica-overview"] }); },
                      })}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                {access.positive?t("Archivia"):t("Archivia tutte")}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
