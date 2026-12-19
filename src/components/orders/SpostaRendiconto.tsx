import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { RendicontoAzienda } from "@/lib/rendiconti/rendicontiAzienda";

export function SpostaRendiconto({companyId, documento:d, chiudi}:{
  companyId:string; documento:RendicontoAzienda; chiudi:()=>void;
}) {
  const qc = useQueryClient();
  const [dest, scegli] = useState("");
  const [motivo, scrivi] = useState("");
  const [cerca, cercaPer] = useState("");
  const blocco = d.sal_id ? "Rendiconto collegato a un SAL. Verifica prima la fatturazione."
    : d.stato === "annullato" ? "Per cambiare commessa devi prima riaprire il rendiconto, se consentito."
    : !d.committente_id ? "Collega prima il committente alla commessa."
    : d.rapportino_id || d.rapportini ? "Verifica i rapportini di origine prima di cambiare commessa." : "";
  const lista = useQuery({
    queryKey:["sposta-rendiconto",companyId,d.committente_id,d.order_id],
    enabled: !blocco,
    queryFn:async () => {
      const {data,error} = await supabase.from("orders_visibili").select("id,order_code,description")
        .eq("company_id",companyId).eq("customer_id",d.committente_id!).is("deleted_at",null)
        .neq("id",d.order_id).order("order_code");
      if (error) throw error;
      return data.map(r => ({id:r.id, nome:[r.order_code,r.description].filter(Boolean).join(" · ") || r.id}));
    }
  });
  const opzioni = lista.data?.filter(o => o.nome.toLowerCase().includes(cerca.trim().toLowerCase())) ?? [];
  const salva = useMutation({
    mutationFn:async () => {
      const rpc = supabase.rpc.bind(supabase) as unknown as (name:string, args:Record<string,string|boolean>)=>Promise<{data:number;error:Error|null}>;
      const {data,error} = await rpc("sposta_rendiconto_bozza",{p_riapri:d.stato==="confermato",p_id:d.id,p_origine:d.order_id,p_destinazione:dest,p_motivo:motivo.trim()});
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess:async n => {
      toast.success("Spostato nella nuova commessa come rendiconto n. "+n);
      await qc.invalidateQueries({predicate:q=>/rendicont|marginal|commesse-rapportini/.test(String(q.queryKey[0]))});
      chiudi();
    }
  });
  return <Dialog open onOpenChange={v=>{if (!v && !salva.isPending) chiudi();}}>
    <DialogContent>
      <DialogTitle>Sposta rendiconto n. {d.numero}</DialogTitle>
      <DialogDescription>{d.committente_nome} · {d.commessa_nome} · {d.totale.toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</DialogDescription>
      {blocco ? <p>{blocco}</p> : lista.isError ? <p role="alert">Elenco non disponibile.</p> : lista.isLoading ? <p>Caricamento…</p> :
      <fieldset disabled={salva.isPending} className="grid min-w-0 gap-3">
        <input aria-label="Cerca commessa" placeholder="Cerca per codice o descrizione" className="rounded border p-2" value={cerca} onChange={e=>{cercaPer(e.target.value); scegli("");}} />
        <select aria-label="Nuova commessa" className="w-full rounded border p-2" value={dest} onChange={e=>scegli(e.target.value)}>
          <option value="">{opzioni.length ? "Scegli la nuova commessa" : "Nessuna commessa disponibile"}</option>
          {opzioni.map(o=><option key={o.id} value={o.id!}>{o.nome}</option>)}
        </select>
        <textarea aria-label="Motivazione" className="rounded border p-2" placeholder="Motivazione obbligatoria" maxLength={500} value={motivo} onChange={e=>scrivi(e.target.value)}/>
        <p className="text-sm">Il numero verrà riassegnato. I PDF già inviati restano invariati.</p>
        {salva.error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">{salva.error.message}</p>}
        <Button disabled={!dest || motivo.trim().length<3 || salva.isPending} onClick={()=>salva.mutate()}>{d.stato==="confermato" ? "Riapri come bozza e sposta" : "Conferma spostamento"}</Button>
      </fieldset>}
    </DialogContent>
  </Dialog>;
}
