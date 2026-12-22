import { useState } from "react";
import { useHrMonthClosure } from "@/hooks/useHrMonthClosure";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter } from "@/components/ui/dialog";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type ClosureProps = { month: string; ready: boolean; /** Motivo già scritto per la chiusura, modificabile. */ motivoProposto?: string };
type Controller = ReturnType<typeof useHrMonthClosure>;

export function HrMonthClosure({ controller, ...props }: ClosureProps & { controller?: Controller }) {
  return controller ? <ClosureContent {...props} controller={controller} /> : <ConnectedClosure {...props} />;
}

function ConnectedClosure(props: ClosureProps) {
  const controller = useHrMonthClosure(props.month);
  return <ClosureContent {...props} controller={controller} />;
}

function ClosureContent({month,ready,controller,motivoProposto=""}:ClosureProps & {controller:Controller}) {
  const t = useT();
  const {query,history,canEdit,change}=controller;
  const [open,setOpen]=useState(false),[reason,setReason]=useState("");
  const closed=query.data?.stato==="chiuso";
  if(query.isPending)return <p role="status" className="text-sm">{t("Verifica dello stato di chiusura…")}</p>;
  if(query.isError)return <HrQueryError label={t("Stato del mese non disponibile")} onRetry={query.refetch}/>;
  return <div className="space-y-3 border-t pt-3">
    <div className="flex flex-wrap items-center justify-between gap-3"><div>
      <Badge variant="outline">{closed?t("Mese HR chiuso"):t("Mese HR aperto")}{query.data?` · ${t("revisione {revisione}", { revisione: String(query.data.revisione ?? "") })}`:""}</Badge>
      <p className="mt-2 text-xs text-muted-foreground">{closed?t("Per rettificare giornate, timbrature, richieste e ore di cantiere del periodo occorre una riapertura autorizzata con motivo."):t("La chiusura richiede un mese concluso e registrazioni verificate.")}</p>
    </div>
    {canEdit && <Button size="sm" variant={closed?"outline":"default"} disabled={change.isPending || (!closed && !ready)} onClick={()=>{setReason(closed?"":motivoProposto);setOpen(true);}}>{closed?t("Riapri mese HR"):t("Chiudi mese HR")}</Button>}
    </div>
    {history.isError && <HrQueryError label={t("Storico chiusure non disponibile")} onRetry={history.refetch}/>}
    {!!history.data?.length && <details><summary className="cursor-pointer text-sm font-medium">{t("Storico chiusure e riaperture · ultime 50")}</summary>
      <ol className="mt-2 max-h-56 space-y-2 overflow-auto text-sm">{history.data.map(event=><li key={event.id} className="rounded-lg bg-slate-50 p-3"><p className="font-medium">{t("Revisione {revisione}", { revisione: String(event.revisione ?? "") })} · {event.stato==="chiuso"?t("Chiusura"):t("Riapertura")} · {new Date(event.registrato_il).toLocaleString(intlCampo())}</p><p className="mt-1 whitespace-pre-wrap">{event.motivo}</p><p className="mt-1 break-all text-xs text-muted-foreground">{t("Utente autorizzante: {attore}", { attore: String(event.attore ?? "") })}</p></li>)}</ol>
    </details>}
    <Dialog open={open} onOpenChange={(value)=>{if(!change.isPending)setOpen(value);}}><DialogContent>
      <DialogHeader><DialogTitle>{closed?t("Riapertura autorizzata"):t("Conferma chiusura HR")} · {month}</DialogTitle>
      <DialogDescription>{closed?t("La riapertura consente di rettificare il periodo. Lo storico conserva il motivo, l’utente autorizzante e i dati dell’ultima chiusura."):t("Il server ricontrolla le registrazioni HR e di cantiere. Le rettifiche successive richiederanno una riapertura autorizzata.")}</DialogDescription></DialogHeader>
      <Label htmlFor="hr-close-reason">{t("Motivo obbligatorio")}</Label><Textarea id="hr-close-reason" value={reason} onChange={event=>setReason(event.target.value)} placeholder={closed?t("Motivo e riferimento della rettifica autorizzata"):t("Verifiche effettuate e riferimento del controllo mensile")} maxLength={2000}/>
      <DialogFooter><Button variant="outline" disabled={change.isPending} onClick={()=>setOpen(false)}>{t("Annulla")}</Button>
        <Button disabled={change.isPending || reason.trim().length<5} onClick={()=>change.mutate({state:closed?"aperto":"chiuso",reason},{onSuccess:()=>setOpen(false)})}>{change.isPending?t("Salvataggio…"):closed?t("Conferma riapertura"):t("Conferma chiusura")}</Button>
      </DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
