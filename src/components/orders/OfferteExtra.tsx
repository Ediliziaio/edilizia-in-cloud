import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useAuth} from "@/contexts/AuthContext";
import {useRegistroSubappaltoLocale} from "@/hooks/useRegistroSubappaltoLocale";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import {formatCurrency} from "@/lib/formatters";
import {tutteLePagine} from "@/lib/fatturazione/registroVendite";
import {vociPerDitta} from "@/lib/orders/extraOperativo";
import type {VariationDraft} from "@/lib/orders/variationDraft";
import {nonPartecipa, type RichiestaDaLavorazioni} from "@/lib/subappaltatori/richiesteDaLavorazioni";

export function OfferteExtra({id,order,company,form,applica,blocca}:{
  id:string;order:string;company:string;form:VariationDraft;applica:(valore:string)=>void;blocca:boolean;
}){
  const t=useT();
  const {user}=useAuth();
  const {registro,aggiorna,carica,errore,disponibile,salvaInCorso,riprova}=useRegistroSubappaltoLocale(company,order,user?.id);
  const [selezione,scegli]=useState<Record<string,string>>({});
  const [cerca,ricerca]=useState("");
  const [esito,mostra]=useState("");
  const ditte=useQuery({queryKey:["extra-ditte",company,user?.id],enabled:disponibile&&!errore,
    queryFn:()=>tutteLePagine<{id:string;ragione_sociale:string}>((da,a)=>supabase.from("subappaltatori")
      .select("id,ragione_sociale").eq("company_id",company).eq("is_active",true).order("ragione_sociale").order("id").range(da,a))});
  const righe=vociPerDitta(form);
  const coerente=(r:RichiestaDaLavorazioni)=>r.righe.length===righe.length&&r.righe.every((v,i)=>v.descrizione===righe[i].descrizione&&v.comprende===righe[i].comprende&&v.unita===righe[i].unita&&v.quantita===righe[i].quantita);
  const proposte=registro.richieste.filter(r=>r.varianteId===id);
  const visibili=ditte.data?.filter(d=>d.ragione_sociale.toLowerCase().includes(cerca.trim().toLowerCase()))??[];
  const presente=(id:string)=>proposte.some(r=>r.dittaId===id&&!r.contrattoId&&coerente(r));
  const inviti=Object.entries(selezione).filter(([id])=>!presente(id)).map(([dittaId,id])=>({id,dittaId}));
  async function prepara(){
    if(!inviti.length||!righe.length)return;
    const [prima,...altre]=inviti;
    const richiesta:RichiestaDaLavorazioni={...prima,ditta:"",varianteId:id,righe,periodo:{dal:null,al:null},creataIl:new Date().toISOString()};
    try{
      await aggiorna(altre.length?{tipo:"multiple",richiesta,altre}:{tipo:"crea",richiesta});
      scegli({});mostra(t("Bozze pronte in Subappalto. Nessun invio effettuato."));
    }catch{mostra(t("Salvataggio non confermato. Controlla il registro prima di riprovare."));}
  }
  if(errore||ditte.isError)return <Button variant="outline" onClick={()=>{void riprova();void ditte.refetch();}}>{t("Riprova a caricare le ditte")}</Button>;
  if(carica||ditte.isPending)return <p>{t("Carico ditte e richieste…")}</p>;
  return <fieldset disabled={blocca||salvaInCorso} className="space-y-2 pt-3 text-sm">
    <p>{t("Fornitura e posa. La ditta quota un totale a corpo per ogni riga. Verifica le descrizioni prima di preparare le bozze.")}</p>
    <ul className="max-h-36 overflow-auto rounded-md border p-2">{righe.map(v=><li key={v.id}>{v.descrizione}</li>)}</ul>
    <input type="search" className="w-full rounded-md border p-2" placeholder={t("Cerca ditta")} aria-label={t("Cerca ditta")} value={cerca} onChange={e=>ricerca(e.target.value)}/>
    <div className="max-h-36 overflow-auto">
      {!visibili.length&&t("Nessuna ditta trovata")}
      {visibili.map(d=><label key={d.id} className="flex items-center gap-2 p-1">
        <input type="checkbox" checked={!!selezione[d.id]} disabled={presente(d.id)}
          onChange={e=>{const prossima={...selezione};if(e.target.checked)prossima[d.id]=crypto.randomUUID();else delete prossima[d.id];scegli(prossima);}}/>
        {d.ragione_sociale}
      </label>)}
    </div>
    <Button size="sm" disabled={!righe.length||!inviti.length||inviti.length>50} onClick={()=>void prepara()}>{t("Prepara richieste")} · {inviti.length}</Button>
    <p role="status">{esito}</p>
    {proposte.map(r=>{
      const prezzi=r.offerta?.prezzi;
      const completa=prezzi&&r.righe.every(v=>prezzi[v.id]>0);

      const totale=completa?r.righe.reduce((n,v)=>n+Math.round(prezzi[v.id]*v.quantita*100),0)/100:null;
      return <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
        <span>{r.ditta} · {totale!==null?formatCurrency(totale):prezzi?t("Offerta parziale"):nonPartecipa(r)?t("Non partecipa"):r.inviataIl?t("In attesa"):t("Bozza")}</span>
        {!coerente(r)?t("Voci modificate"):totale!==null&&<Button size="sm" variant="outline" onClick={()=>applica(totale.toFixed(2).replace(".",","))}>{form.estimatedCost?.trim()?t("Sostituisci costo previsto"):t("Usa come costo previsto")}</Button>}
      </div>;
    })}
  </fieldset>;
}
