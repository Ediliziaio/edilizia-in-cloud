import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { residuo, type Fornitura } from "@/lib/planimetrie/filiera";

export type FonteRichiestaPianta = {
  aziendaScorte?:string;
  pianta: string;
  versione: number;
  variante: string;
  commessa: string;
  verificata: boolean;
};

type Props = { rimani?:boolean; fonte: FonteRichiestaPianta; righe: Fornitura[]; locali: string[] };

function quantita(testo:string) {
  if (!/^\d{1,11}([.,]\d{1,3})?$/.test(testo.trim())) return 0;
  return Number(testo.trim().replace(",","."));
}

export function RichiestaMaterialiPianta(props:Props) {
  const t=useT();
  const [creata,ricorda]=useState("");
  const [aperta,apri]=useState(false);
  return <>
    <Button size="sm" disabled={!props.fonte.verificata || !props.righe.length || !props.locali.length}
      onClick={()=>apri(true)}>{t("Prepara richiesta d’offerta")}</Button>
    {!props.fonte.verificata && <p className="text-xs text-muted-foreground">{t("Completa le verifiche della pianta prima di preparare la richiesta.")}</p>}
    {creata && <Link className="block underline" target="_blank" rel="noopener noreferrer" to={"/azienda/richieste-offerta/"+creata}>Apri ultima richiesta in una nuova scheda</Link>}
    {aperta && <Revisione {...props} ricorda={ricorda} chiudi={()=>apri(false)}/>}
  </>;
}

function Revisione({fonte,righe,locali,chiudi,rimani,ricorda}:Props & {ricorda:(id:string)=>void;chiudi:()=>void}) {
  const t=useT();
  const navigate=useNavigate();
  const query=useQueryClient();
  const [inCorso,attendi]=useState(false);
  const blocco=useRef(false);
  const [errore,segnala]=useState("");
  const origine=JSON.stringify([fonte,locali,righe]);
  const [iniziale]=useState(origine);
  const cambiato=origine!==iniziale;
  const [voci,imposta]=useState(()=>righe.map(r=>({
    id:r.id, descrizione:r.materiale, unita:r.unita, valore:String(r.quantita).replace(".",","),
    inclusa:true,riscontro:"",disponibile:"",ordinato:"",sku:"",confezione:r.confezioni?.nome,calcolata:r.quantita,
  })));
  const incluse=voci.filter(v=>v.inclusa).map(v=>({...v,netta:residuo(v.valore,v.disponibile,v.ordinato)}));
  const scelte=incluse.filter(v=>v.netta!==0);
  const doppia=incluse.some(v=>v.riscontro && incluse.some(o=>o.id!==v.id && o.sku.trim()===v.sku.trim()));
  const valide=!doppia && incluse.every(v=>v.netta!==null && quantita(v.valore)>0) && scelte.length>0 && scelte.length<=200 && scelte.every(v=>
    quantita(v.valore)>0 && v.descrizione.trim() && v.descrizione.trim().length<=500 && v.sku.length<=80);
  const cambia=(id:string, campi:Partial<typeof voci[number]>)=>{
    imposta(lista=>lista.map(v=>v.id===id?{...v,...campi}:v));
    segnala("");
  };
  async function confronta(v:typeof voci[number]){
    if(!fonte.aziendaScorte||blocco.current)return;
    blocco.current=true;
    attendi(true);
    segnala("");
    try{
      const {leggiFornitura}=await import("@/lib/planimetrie/coperturaFornitura");
      const dati=await leggiFornitura(fonte.aziendaScorte,fonte.commessa,v.sku.trim(),v.unita,quantita(v.valore));
      cambia(v.id,{disponibile:dati.disponibile,ordinato:dati.ordinato,riscontro:dati.nome});
    }catch(e){segnala(e instanceof Error?e.message:"Lettura non riuscita.");}
    finally{blocco.current=false;attendi(false);}
  }
  async function crea(){
    if(blocco.current || !valide || cambiato || !fonte.verificata)return;
    blocco.current=true;
    attendi(true);
    segnala("");
    try {
      const args={
        p_pianta:fonte.pianta,p_commessa:fonte.commessa,p_versione:fonte.versione,p_variante:fonte.variante,
        p_locali:locali,
        p_righe:scelte.map(v=>({descrizione:v.descrizione.trim(),quantita:v.netta,unita:v.unita,sku:v.sku.trim()})),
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
      if(rimani)ricorda(data);
      else navigate("/azienda/richieste-offerta/"+data);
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
      <p className="text-xs">Indica le scorte riservate alla singola riga e gli arrivi ancora da ricevere. Evita di conteggiarli due volte. Le righe coperte sono escluse. Questa operazione non movimenta il magazzino.</p>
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
            <Input disabled={!v.inclusa} placeholder={t("Facoltativo")} maxLength={80} value={v.sku} onChange={e=>cambia(v.id,{sku:e.target.value,...(v.riscontro?{riscontro:"",disponibile:"",ordinato:""}:{})})}/>
          </label>
          <label className="min-w-0 space-y-1">{t("Quantità")} ({v.unita})
            <Input disabled={!v.inclusa} inputMode="decimal" value={v.valore} aria-invalid={v.inclusa&&!quantita(v.valore)}
              onChange={e=>cambia(v.id,{valore:e.target.value,...(v.riscontro?{riscontro:"",disponibile:"",ordinato:""}:{})})}/>
          </label>
          {fonte.aziendaScorte && v.inclusa && !!v.sku.trim() && <div className="col-span-full">
            <Button type="button" size="sm" variant="outline" disabled={!quantita(v.valore)||voci.some(o=>o.id!==v.id&&o.inclusa&&o.sku.trim()===v.sku.trim())}
              onClick={()=>void confronta(v)}>Usa copertura della commessa</Button>
            {v.riscontro && <p role="status">{v.riscontro} · quantità riservate o ricevute e ordini emessi. Verifica la consegna in cantiere.</p>}
          </div>}
          <div className="col-span-full grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(["disponibile","ordinato"] as const).map(campo=><label key={campo}>{campo==="disponibile"?"Disponibile assegnato":"Già ordinato in arrivo"}
              <Input disabled={!v.inclusa} inputMode="decimal" placeholder="0" value={v[campo]} onChange={e=>cambia(v.id,{[campo]:e.target.value,riscontro:""})}/>
            </label>)}
            {v.inclusa && <output className="self-center font-semibold">Da richiedere · {residuo(v.valore,v.disponibile,v.ordinato)?.toLocaleString(intlCampo())??"Verifica i dati"} {v.unita}</output>}
          </div>
        </div>)}
      </fieldset>
      {cambiato && <p role="alert">{t("La pianta è cambiata. Riapri la richiesta per aggiornare i materiali.")}</p>}
      {doppia && <p role="alert">Codice ripetuto. Ripartisci manualmente le quantità coperte fra le righe.</p>}
      {!valide && !doppia && <p role="alert">{t("Scegli da 1 a 200 materiali con descrizione e quantità positiva, fino a tre decimali.")}</p>}
      {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      <DialogFooter>
        <Button variant="outline" disabled={inCorso} onClick={chiudi}>{t("Annulla")}</Button>
        <Button disabled={inCorso||!valide||cambiato} onClick={crea}>{inCorso?t("Verifico la richiesta…"):t("Crea o apri richiesta")+" · "+scelte.length}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
