import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { RigaFabbisogno } from "../../../shared/planimetrie/fabbisogno";

export type FonteRichiestaPianta = {
  pianta: string;
  versione: number;
  variante: string;
  commessa: string;
  verificata: boolean;
};

type Props = { fonte: FonteRichiestaPianta; righe: RigaFabbisogno[]; locali: string[] };

function quantita(testo:string) {
  if (!/^\d{1,11}([.,]\d{1,3})?$/.test(testo.trim())) return 0;
  return Number(testo.trim().replace(",","."));
}

export function RichiestaMaterialiPianta(props:Props) {
  const t=useT();
  const [aperta,apri]=useState(false);
  return <>
    <Button size="sm" disabled={!props.fonte.verificata || !props.righe.length || !props.locali.length}
      onClick={()=>apri(true)}>{t("Prepara richiesta d’offerta")}</Button>
    {!props.fonte.verificata && <p className="text-xs text-muted-foreground">{t("Completa le verifiche della pianta prima di preparare la richiesta.")}</p>}
    {aperta && <Revisione {...props} chiudi={()=>apri(false)}/>}
  </>;
}

function Revisione({fonte,righe,locali,chiudi}:Props & {chiudi:()=>void}) {
  const t=useT();
  const navigate=useNavigate();
  const query=useQueryClient();
  const [inCorso,attendi]=useState(false);
  const blocco=useRef(false);
  const [errore,segnala]=useState("");
  const origine=JSON.stringify([fonte,locali,righe]);
  const iniziale=useRef(origine);
  const cambiato=origine!==iniziale.current;
  const [voci,imposta]=useState(()=>righe.map(r=>({
    id:r.id, descrizione:r.materiale, unita:r.unita, valore:String(r.quantita).replace(".",","),
    inclusa:true,sku:"",confezione:r.confezioni?.nome,calcolata:r.quantita,
  })));
  const scelte=voci.filter(v=>v.inclusa);
  const valide=scelte.length>0 && scelte.length<=200 && scelte.every(v=>
    quantita(v.valore)>0 && v.descrizione.trim() && v.descrizione.trim().length<=500 && v.sku.length<=80);
  const cambia=(id:string, campi:Partial<typeof voci[number]>)=>{
    imposta(lista=>lista.map(v=>v.id===id?{...v,...campi}:v));
    segnala("");
  };
  async function crea(){
    if(blocco.current || !valide || cambiato || !fonte.verificata)return;
    blocco.current=true;
    attendi(true);
    segnala("");
    try {
      const args={
        p_pianta:fonte.pianta,p_commessa:fonte.commessa,p_versione:fonte.versione,p_variante:fonte.variante,
        p_locali:locali,
        p_righe:scelte.map(v=>({descrizione:v.descrizione.trim(),quantita:quantita(v.valore),unita:v.unita,sku:v.sku.trim()})),
      };
      // I tipi generati saranno aggiornati con la migrazione della funzione.
      const {data,error}=await supabase.rpc("planimetria_crea_rdo" as never,args as never);
      if(error || typeof data!=="string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data)){
        segnala(error?.code==="42501" ? t("Verifica i permessi di acquisto, la commessa e la versione della pianta.") :
          error?.code==="PGRST202" ? t("La creazione dalla pianta non è ancora attiva sul server.") :
          t("Salvataggio non confermato. Riprova con le stesse righe per recuperare la richiesta."));
        return;
      }
      void query.invalidateQueries({queryKey:["supplier-rfqs"]});
      void query.invalidateQueries({queryKey:["supplier-rfq-detail",data]});
      chiudi();
      navigate("/azienda/richieste-offerta/"+data);
    } catch {
      segnala(t("Connessione interrotta. Riprova senza modificare la selezione."));
    } finally {blocco.current=false;attendi(false);}
  }
  return <Dialog open onOpenChange={v=>{if(!v&&!blocco.current)chiudi();}}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{t("Materiali per la commessa")} · v{fonte.versione}</DialogTitle>
        <DialogDescription>{t("Controlla prodotto e quantità. Le confezioni sono indicative. La richiesta resta in bozza senza inviare messaggi. A parità di selezione si riapre quella esistente.")}</DialogDescription>
      </DialogHeader>
      <fieldset disabled={inCorso||cambiato} className="min-w-0 divide-y">
        {voci.map((v,i)=><div key={v.id} className="grid min-w-0 grid-cols-2 gap-2 py-3 text-xs sm:grid-cols-[1fr_8rem_8rem]">
          <div className="col-span-2 min-w-0 space-y-1 sm:col-span-1">
            <label className="flex items-start gap-2 break-words">
              <input type="checkbox" checked={v.inclusa} onChange={e=>cambia(v.id,{inclusa:e.target.checked})}/>
              {i+1}. {v.calcolata.toLocaleString(intlCampo())} {v.unita} {v.confezione && " · "+v.confezione}
            </label>
            <textarea className="block w-full resize-y rounded-md border bg-background px-3 py-2 text-sm" rows={Math.min(5,Math.max(1,Math.ceil(v.descrizione.length/36)))} aria-label={t("Materiale")+" "+(i+1)} disabled={!v.inclusa} value={v.descrizione} maxLength={500}
              onChange={e=>cambia(v.id,{descrizione:e.target.value})}/>
          </div>
          <label className="min-w-0 space-y-1">{t("Codice articolo")}
            <Input disabled={!v.inclusa} placeholder={t("Facoltativo")} maxLength={80} value={v.sku} onChange={e=>cambia(v.id,{sku:e.target.value})}/>
          </label>
          <label className="min-w-0 space-y-1">{t("Quantità")} ({v.unita})
            <Input disabled={!v.inclusa} inputMode="decimal" value={v.valore} aria-invalid={v.inclusa&&!quantita(v.valore)}
              onChange={e=>cambia(v.id,{valore:e.target.value})}/>
          </label>
        </div>)}
      </fieldset>
      {cambiato && <p role="alert">{t("La pianta è cambiata. Riapri la richiesta per aggiornare i materiali.")}</p>}
      {!valide && <p role="alert">{t("Scegli da 1 a 200 materiali con descrizione e quantità positiva, fino a tre decimali.")}</p>}
      {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      <DialogFooter>
        <Button variant="outline" disabled={inCorso} onClick={chiudi}>{t("Annulla")}</Button>
        <Button disabled={inCorso||!valide||cambiato} onClick={crea}>{inCorso?t("Verifico la richiesta…"):t("Crea o apri richiesta")+" · "+scelte.length}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
