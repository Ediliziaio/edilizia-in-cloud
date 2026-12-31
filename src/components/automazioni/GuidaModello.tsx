import { useState } from "react";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { FlowTemplate, FlowTemplateNode } from "@/lib/flow-templates";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { UniformSelect } from "@/components/ui/uniform-select";

function campo(m: FlowTemplate, n: FlowTemplateNode) {
  const c = n.configJson;
  if (c.action_type === "invia_notifica_inapp" && !c.user_id && !c.notification_recipient) return "user_id";
  if (m.id.startsWith("impresa-") && c.action_type === "crea_task" && !c.assegnato_a) return "assegnato_a";
}
export const richiedePersona = (m: FlowTemplate) => m.nodes.some(n => campo(m,n));
export function assegnaPersona(m: FlowTemplate, id: string): FlowTemplate {
  return {...m, nodes:m.nodes.map(n => {
    const key = campo(m,n);
    return key ? {...n,configJson:{...n.configJson,[key]:id}} : n;
  })};
}

export function GuidaModello({ modello, azienda, chiudi, crea }: {
  modello: FlowTemplate; azienda: string; chiudi: () => void; crea: (m:FlowTemplate)=>void;
}) {
  const t = useT();
  const staff = useCompanyStaffUsers(azienda);
  const [id,setId] = useState("");
  const ok = !staff.isError && !staff.isFetching && staff.data?.some(p=>p.id === id);
  const task = modello.id.startsWith("impresa-");
  return <Dialog open onOpenChange={v=>{if(!v)chiudi();}}>
    <DialogContent>
      <DialogHeader><DialogTitle>{t(modello.nome)}</DialogTitle>
        <DialogDescription>{t("Scegli una persona dell’azienda. Potrai rivedere ogni passo prima di accendere il flusso.")}</DialogDescription>
      </DialogHeader>
      <ol className="list-decimal space-y-2 pl-5 text-sm">{modello.nodes.map(n=>{
        const ramo = modello.connections.find(c=>c.toId===n.id)?.label;
        return <li key={n.id}>{ramo && <strong>{t(ramo)} · </strong>}{t(n.label)}</li>;
      })}</ol>
      <label className="space-y-2 text-sm font-medium">{task ? t("A chi assegnare le attività") : t("Chi riceve le notifiche interne")}
        <UniformSelect className="w-full rounded-md border p-2" value={id} onChange={e=>setId(e.target.value)}>
          <option value="">{staff.isPending ? t("Caricamento…") : t("Scegli una persona")}</option>
          {staff.data?.map(p=><option key={p.id} value={p.id}>{[p.first_name,p.last_name].filter(Boolean).join(" ") || p.email || p.id}</option>)}
        </UniformSelect>
      </label>
      {(staff.isError || staff.data?.length === 0) && <p role="alert">{t("Elenco non disponibile. Puoi completare la bozza nell’editor.")}</p>}
      <DialogFooter><Button variant="outline" onClick={()=>crea(modello)}>{t("Completa nell’editor")}</Button>
        <Button disabled={!ok} onClick={()=>{if(ok)crea(assegnaPersona(modello,id));}}>{t("Crea bozza")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
