import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import {formatCurrency} from "@/lib/formatters";
import {parseAssignmentAmount} from "@/lib/orders/assignmentAmounts";
import type {RichiestaDaLavorazioni as Richiesta, RigaRichiesta} from "@/lib/subappaltatori/richiesteDaLavorazioni";

type Candidato={r:Richiesta; voce:RigaRichiesta; prezzo:number};
export type BozzaRipartita={id:string;dittaId:string;origine:RigaRichiesta[];prezzi:Record<string,number>;quote:RigaRichiesta[]};
export function ConfrontoPreventiviDitte({richieste,residui,apri,occupato,piano,archivio,vendita,crea}:{
  archivio?:string; vendita?:Map<string,number>; crea?:(p:BozzaRipartita[])=>Promise<void>;
  piano?:[Record<string,string>,(val:Record<string,string>)=>void];richieste:Richiesta[];residui:Map<string,number>;apri:(r:Richiesta)=>void;occupato:boolean;
}){
  const t=useT();
  const locale=useState<Record<string,string>>({});
  const [quote,setQuote]=piano??locale;
  const idQuota=(r:Richiesta,v:RigaRichiesta)=>JSON.stringify([r.id,v.id,r.offerta?.prezzi[v.id],v.quantita,v.unita,v.comprende,r.dittaId]);
  const assegnate=new Map<string,number>();
  const selezioni=new Map<string,RigaRichiesta[]>();
  let invalido=false;
  const [avviso,messaggio]=useState("");
  const [conferma,rivedi]=useState("");
  const [salvo,inCorso]=useState(false);
  const gruppi=new Map<string,Candidato[]>();
  for(const r of richieste){
    if(!r.offerta || r.contrattoId || r.offerta.contrattoId) continue;
    for(const voce of r.righe){
      const prezzo=r.offerta.prezzi[voce.id];
      if(!(prezzo>0) || !residui.has(voce.ambito))continue;
      const key=JSON.stringify([voce.ambito,voce.descrizione.trim(),voce.unita,voce.comprende,r.attivita??""]);
      if(!gruppi.has(key))gruppi.set(key,[]);
      gruppi.get(key)!.push({r,voce,prezzo});
    }
  }
  const confronti=[...gruppi.entries()].filter(([,v])=>new Set(v.map(c=>c.r.dittaId)).size>1 || v.some(c=>quote[idQuota(c.r,c.voce)]) || (archivio && v.some(c=>c.r.righe.length>1)));
  for(const [,lista] of confronti) for(const {r,voce} of lista){
    const valore=quote[idQuota(r,voce)];
    if(!valore?.trim() || r.attivita || !voce.ambito.startsWith("v:"))continue;
    const q=parseAssignmentAmount(valore,3);
    if(q==null || q<0 || q>voce.quantita){invalido=true;continue;}
    if(!q)continue;
    const totale=(assegnate.get(voce.ambito)??0)+Math.round(q*1000);
    assegnate.set(voce.ambito,totale);
    if(totale>Math.round((residui.get(voce.ambito)??0)*1000))invalido=true;
    const scelte=selezioni.get(r.id)??[];
    scelte.push({...voce,quantita:q});
    selezioni.set(r.id,scelte);
  }
  if(!confronti.length)return null;
  const colonne=[...new Map(confronti.flatMap(([,lista])=>[...lista].sort((a,b)=>a.prezzo-b.prezzo).map(({r})=>[r.dittaId,r.ditta] as const)))];
  const bozze:BozzaRipartita[]=[];
  let costo=0,ricavo=0,coperto=true;
  for(const [id,quote] of selezioni){
    const r=richieste.find(x=>x.id===id)!;
    const prezzi=r.offerta!.prezzi;
    bozze.push({id,dittaId:r.dittaId,origine:r.righe,prezzi,quote});
    for(const v of quote){
      costo+=Math.round(v.quantita*prezzi[v.id]*100);
      const unitario=vendita?.get(v.ambito);
      if(unitario==null)coperto=false;
      else ricavo+=Math.round(v.quantita*unitario*100);
    }
  }
  const duplicati=new Set(bozze.map(b=>b.dittaId)).size!==bozze.length;
  const firma=JSON.stringify(bozze);
  const aggiorna=(valori:Record<string,string>)=>{setQuote(valori);messaggio("");rivedi("");};
  function archivioLocale(scrivi:boolean){
    if(!archivio)return;
    try{
      if(scrivi){
        localStorage.setItem(archivio,JSON.stringify(quote));
        messaggio(t("Simulazione salvata su questo dispositivo."));
      }else{
        const dati=JSON.parse(localStorage.getItem(archivio)??"null");
        if(!dati)return messaggio(t("Nessuna simulazione salvata."));
        const recuperate:Record<string,string>={};
        for(const lista of gruppi.values())for(const {r,voce} of lista){
          const k=idQuota(r,voce);
          if(typeof dati[k]==="string")recuperate[k]=dati[k];
        }
        aggiorna(recuperate);
        messaggio(Object.keys(dati).length===Object.keys(recuperate).length?t("Simulazione ripristinata."):t("Alcune offerte sono cambiate. Verifica le quote ripristinate."));
      }
    }catch{messaggio(t("Archivio locale non disponibile."));}
  }
  function suggerisci(){
    const proposta:Record<string,string>={};
    const usate=new Set<string>();
    for(const [,lista] of confronti){
      const v=lista[0].voce;
      if(lista[0].r.attivita || !v.ambito.startsWith("v:") || usate.has(v.ambito))continue;
      if(confronti.some(([,alt])=>alt!==lista && alt[0].voce.ambito===v.ambito))continue;
      usate.add(v.ambito);
      let resto=residui.get(v.ambito)??0;
      for(const c of [...lista].sort((a,b)=>a.prezzo-b.prezzo)){
        const q=Math.min(resto,c.voce.quantita);
        if(q>0)proposta[idQuota(c.r,c.voce)]=String(q);
        resto=Math.round((resto-q)*1000)/1000;
      }
    }
    aggiorna(proposta);
    messaggio(t("Proposta per prezzo unitario. Verifica le quantità e completa a mano le alternative con forniture diverse."));
  }
  return <details className="min-w-0 rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer font-semibold">{t("Confronta offerte e ripartisci")} · {confronti.length}</summary>
    <fieldset disabled={salvo||occupato} className="min-w-0 space-y-3 pt-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={Object.values(quote).some(Boolean)} onClick={suggerisci}>{t("Proponi prezzo più basso")}</Button>
        {archivio && <>
          <Button size="sm" variant="outline" disabled={invalido||!bozze.length} onClick={()=>archivioLocale(true)}>{t("Salva simulazione")}</Button>
          <Button size="sm" variant="outline" disabled={Object.values(quote).some(Boolean)} onClick={()=>archivioLocale(false)}>{t("Riprendi simulazione")}</Button>
        </>}
        <Button size="sm" variant="ghost" onClick={()=>aggiorna({})}>{t("Azzera quote")}</Button>
      </div>
      {avviso && <p role="status">{avviso}</p>}
      <div className="max-h-[45vh] overflow-auto rounded-md border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 z-10 bg-muted"><tr><th className="p-3">{t("Lavorazione")}</th>
            {colonne.map(([id,nome])=><th key={id} className="min-w-48 p-3">{nome}</th>)}
          </tr></thead>
          <tbody>{confronti.map(([key,lista])=>{
            const v=lista[0].voce;
            const divisibile=v.ambito.startsWith("v:")&&!lista[0].r.attivita;
            const resto=((Math.round((residui.get(v.ambito)??0)*1000))-(assegnate.get(v.ambito)??0))/1000;
            const minimo=Math.min(...lista.map(c=>c.prezzo));
            return <tr key={key} className="border-t align-top">
              <th className="sticky left-0 min-w-48 max-w-72 bg-background p-3 font-medium">
                {v.descrizione}
                <p className="text-xs text-muted-foreground">{lista[0].r.attivita||t(v.comprende==="posa"?"Solo posa":"Fornitura e posa")}</p>
                {divisibile&&<p className={resto<0?"text-destructive":"mt-1"}>{t("Residuo")} {resto} {v.unita}</p>}
              </th>
              {colonne.map(([id])=><td key={id} className="border-l p-3">
                {!lista.some(c=>c.r.dittaId===id)?"—":lista.filter(c=>c.r.dittaId===id).sort((a,b)=>a.prezzo-b.prezzo).map(({r,voce,prezzo})=>{
                  const k=idQuota(r,voce),valore=quote[k]??"";
                  const q=valore.trim()?parseAssignmentAmount(valore,3):0;
                  const errore=q==null||q<0||q>voce.quantita||resto<0;
                  return <div key={k} className="space-y-1">
                    <strong className={prezzo===minimo?"text-emerald-700":""}>{formatCurrency(prezzo)}/{v.unita}</strong>
                    <span className="ml-2 text-xs">{voce.quantita} {v.unita}</span>
                    {divisibile&&<label className="flex items-center gap-1">{t("Quota")}
                      <Input className="h-8 w-24" aria-label={t("Quota per {ditta}",{ditta:r.ditta})+(r.righe.length>1?" · "+voce.descrizione:"")} inputMode="decimal" aria-invalid={errore} value={valore}
                        onChange={e=>aggiorna({...quote,[k]:e.target.value})}/>{v.unita}
                    </label>}
                    <Button size="sm" variant="ghost" disabled={divisibile&&(invalido||!q)}
                      onClick={()=>apri(divisibile?{...r,righe:selezioni.get(r.id)??[]}:r)}>
                      {divisibile?r.righe.length>1?t("Rivedi computo")+" ("+(selezioni.get(r.id)?.length??0)+")":t("Rivedi quota"):t("Apri intera offerta")}
                    </Button>
                  </div>;
                })}
              </td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {invalido?<p role="alert" className="text-destructive">{t("Controlla le quote evidenziate. Non superare il residuo o la quantità offerta.")}</p>:bozze.length>0&&
        <div className="flex flex-wrap gap-4 rounded-md bg-muted p-3">
          <strong>{t("Costo subappalti")} {formatCurrency(costo/100)}</strong>
          {coperto&&<><span>{t("Venduto")} {formatCurrency(ricavo/100)}</span><strong>{t("Differenza prima degli altri costi")} {formatCurrency((ricavo-costo)/100)}</strong></>}
          <span>{t("IVA esclusa")}</span>
        </div>}
      {duplicati&&<p role="alert">{t("Per creare le bozze insieme scegli una sola offerta per ditta.")}</p>}
      {crea&&!invalido&&!duplicati&&bozze.length>1&&(conferma!==firma?
        <Button onClick={()=>rivedi(firma)}>{t("Rivedi le bozze")} · {bozze.length}</Button>:
        <div className="space-y-2 rounded-md border p-3">
          {bozze.map(b=><div key={b.id}><strong>{richieste.find(r=>r.id===b.id)?.ditta}</strong>
            {b.quote.map(v=><p key={v.id}>{v.descrizione} · {v.quantita} {v.unita} × {formatCurrency(b.prezzi[v.id])} = {formatCurrency(v.quantita*b.prezzi[v.id])}</p>)}</div>)}
          <p>{t("Verifica i prezzi per le quantità modificate. Le bozze impegnano le quote. Controlla oneri e condizioni prima della firma. Nessun invio.")}</p>
          <Button variant="ghost" onClick={()=>rivedi("")}>{t("Indietro")}</Button>
          <Button onClick={async()=>{
            inCorso(true);
            try{await crea(bozze);aggiorna({});}
            catch(e){messaggio(e instanceof Error?e.message:t("Verifica il registro prima di riprovare."));}
            finally{inCorso(false);}
          }}>{t("Crea tutte le bozze")}</Button>
        </div>)}
    </fieldset>
  </details>;
}
