import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog,DialogContent,DialogTitle,DialogDescription,DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { ripartoFatturaUnita, type Metodo } from "@/lib/orders/generali/ripartoFatturaUnita";
import { euroPreciso } from "../unita/aspetto";

export interface DocumentoComune { id:string; costo:string; versione:string; imponibile:number; fornitore:string; numero:string|null }
export default function RipartoFatturaUnita({id,f,chiudi}:{id:string;f:DocumentoComune;chiudi:()=>void}) {
  const q=useUnitaGenerale(id);
  const client=useQueryClient();
  const [metodo,cambia]=useState<Metodo>("uguali");
  const [selezione,seleziona]=useState<string[]>([]);
  const [importi,scrivi]=useState<Record<string,string>>({});
  const unita=(q.data?.unita??[]).filter(u=>!u.divisaIl && u.scheda).map(u=>({
    id:u.orderId,nome:u.sigla || u.codice || u.nome,mq:u.mq,valore:u.listino,
  }));
  const scelte=unita.filter(x=>selezione.includes(x.id));
  const {quote,errore}=ripartoFatturaUnita(f.imponibile,scelte,metodo,importi);
  const salva=useMutation({
    mutationFn:async()=>{
      if (errore || q.isError || q.isFetching || scelte.length!==selezione.length) throw Error();
      const {data,error}=await supabase.rpc("sviluppo_ripartisci_fattura",{
        p_generale:id,p_fattura:f.id,p_costo:f.costo,p_versione:f.versione,p_quote:quote,
      });
      if (error || !data) throw Error();
    },
    onSuccess:()=>{
      refreshFinancialQueries(client);
      for(const k of ["generale-piano-pagato","generale-piano-date-uscite","fattura-collega-commesse"])
        void client.invalidateQueries({queryKey:[k]});
      toast.success("Fattura ripartita tra le unità");
      chiudi();
    },
  });
  return <Dialog open onOpenChange={open=>{if(!open && !salva.isPending) chiudi();}}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogTitle>Ripartisci tra le unità</DialogTitle>
      <DialogDescription>{f.fornitore} · {f.numero} · Imponibile {euroPreciso(f.imponibile)}. Il costo passa dalla generale alle unità selezionate. La fattura rimane unica.</DialogDescription>
      {q.isLoading ? <p role="status">Lettura unità…</p> : q.isError ? <button onClick={()=>void q.refetch()}>Riprova</button> :
      <fieldset disabled={salva.isPending} className="min-w-0 space-y-3">
        <label>Criterio di riparto
          <select className="ml-2 min-h-11 rounded border bg-background" value={metodo} onChange={e=>cambia(e.target.value as Metodo)}>
            <option value="uguali">Parti uguali</option><option value="mq">Metri quadrati</option>
            {q.data?.permessi.importi && <option value="valore">Prezzo di listino</option>}<option value="manuale">Importi manuali</option>
          </select>
        </label>
        <button type="button" className="block text-sm underline" onClick={()=>seleziona(scelte.length===unita.length?[]:unita.map(u=>u.id))}>
          {scelte.length===unita.length?"Deseleziona tutte":"Seleziona tutte"}</button>
        <ul className="max-h-72 divide-y overflow-auto">{unita.map(u=><li key={u.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm">
          <label className="flex min-h-11 flex-1 items-center gap-2"><input type="checkbox" checked={selezione.includes(u.id)}
            onChange={e=>seleziona(e.target.checked?[...selezione,u.id]:selezione.filter(id=>id!==u.id))}/>{u.nome}</label>
          {selezione.includes(u.id) && (metodo==="manuale" ? <input aria-label={"Quota "+u.nome} className="w-28 rounded border bg-background p-2" inputMode="decimal" value={importi[u.id]??""}
            onChange={e=>scrivi({...importi,[u.id]:e.target.value})}/> : euroPreciso(quote.find(x=>x.order_id===u.id)?.importo??null))}
        </li>)}</ul>
        <p role="status">{errore ?? scelte.length+" unità · Totale "+euroPreciso(f.imponibile)}</p>
      </fieldset>}
      {salva.isError && <p role="alert">Riparto non confermato. Ricarica e verifica permessi, collegamenti e versione della fattura.</p>}
      <DialogFooter><Button variant="outline" disabled={salva.isPending} onClick={chiudi}>Annulla</Button>
        <Button disabled={!!errore || q.isError || q.isFetching || salva.isPending || selezione.length!==scelte.length} onClick={()=>salva.mutate()}>Conferma riparto</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
