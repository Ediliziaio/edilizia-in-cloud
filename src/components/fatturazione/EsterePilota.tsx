import { UniformSelect } from "@/components/ui/uniform-select";
import {RipartoBancaDemo} from "./RipartoBancaDemo";
import {FascicoloDemo} from "./FascicoloDemo";
import {descrizioneSdi,useEstereRealtime} from "./useEstereRealtime";
import {useFattureNelloScadenzario} from "@/hooks/useImpostazioniAcquisti";
import {chiavePreferenza,suggerimento,promemoria} from "@/lib/fatturazione/preferenzeEstere";
import {AllegatiLocali} from "./DettagliEstere";
import {inBase64} from "@/lib/fatturazione/lottoEstere";
import {ControlloEstere} from "./ControlloEstere";
import "./EsterePilota.css";
import { useAuthUser } from "@/contexts/AuthContext";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

import { pilotaEstere, ue, ripartoIva, operazioni, proposta, type Originale, type Scelta } from "@/lib/fatturazione/estere";

type Esito = {id?:string; errore?:string; riutilizzata?:boolean};
const dataIt=(data:string)=>data.split("-").reverse().join("/");
function DataCampo({nome,valore,cambia}:{nome:string;valore?:string;cambia:(v:string)=>void}){
 return <label>{nome}<span className="estere-data">
  <span aria-hidden="true">{valore?dataIt(valore):"gg/mm/aaaa"}</span>
  <input lang="it" type="date" aria-label={nome} value={valore??""} onChange={e=>cambia(e.target.value)}/>
 </span></label>
}
const nomi={servizi:"Servizi generici in Italia",spediti:"Beni spediti da UE",italia:"Beni già in Italia",dogana:"Bolletta doganale",dubbio:"Chiedi al commercialista"};
const stati={Presenti:"Già registrata",Pronte:"Pronta",Errori:"Errore","Da verificare":"Da verificare"};
export function EsterePilota({company,ids:iniziali,chiudi,importa,pdf}:{
 company:string; ids:string[]; chiudi:()=>void; importa:()=>void; pdf:(files:File[])=>void;
}) {
 const [importate,setImportate]=useState<string[]>();
 const ids=importate??iniziali;
 const [passo,setPasso]=useState(0);
 const [lotto,setLotto]=useState(false);
 const [controllo,setControllo]=useState(false);
 const qc=useQueryClient();
 const online=useEstereRealtime(company);
 const visibiliSenzaCosto=useFattureNelloScadenzario(company);
 const {user}=useAuthUser();
 const archivio="estere.v1."+company+"."+user?.id;
 const [scelte,setScelte]=useState<Record<string,Scelta>>(()=>{
   try {
     const copia=JSON.parse(localStorage.getItem(archivio)??"null");
     if(copia && !(copia.scade>Date.now())) localStorage.removeItem(archivio);
     const salvate:Record<string,Scelta>=copia?.scade>Date.now()?copia.scelte:JSON.parse(sessionStorage.getItem(archivio)??"{}");
     return Object.fromEntries(Object.entries(salvate).map(([id,s])=>[id,{...s,ordinaria:false}]));
   }catch{return {}}
 });
 const [,aggiornaPreferenze]=useState(0);
 const [memoria,setMemoria]=useState(true);
 const [esiti,setEsiti]=useState<Record<string,Esito>>({});
 const [busy,setBusy]=useState(false);
 const [pagina,setPagina]=useState(0);
 const [esitoFiltro,setEsitoFiltro]=useState("");
 const [filtro,setFiltro]=useState("");
 const [cerca,setCerca]=useState("");
 const elenco=useQuery({queryKey:["estere",company,user?.id,ids,pagina],refetchOnWindowFocus:!busy,refetchInterval:busy||controllo?false:30000,queryFn:async()=>{
   let q=supabase.from("fatture_ricevute").select("id,updated_at,note_interne,company_cost_id,cedente_ragione_sociale,cedente_paese,cedente_piva,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,riepilogo_iva,tipo_documento,detraibilita_percentuale").eq("company_id",company);
   q=ids.length?q.in("id",ids):q.neq("cedente_paese","IT");
   const r=await q.order("created_at",{ascending:false}).order("id").range(pagina*30,pagina*30+30);
   if(r.error) throw r.error;
   const righe=r.data as unknown as Originale[];
   if(!righe.length)return [];
   const d=await supabase.from("documenti_fiscali").select("id,stato,sdi_stato,fattura_ricevuta_id,numero,cliente_snapshot,tipo,imponibile_totale,iva_totale,totale_documento,totale_da_pagare").eq("company_id",company).is("deleted_at",null).in("fattura_ricevuta_id",righe.map(f=>f.id)).order("created_at",{ascending:false});
   if(d.error)throw d.error;
   const indizi=await supabase.rpc("estere_indizi_xml" as never,{p_company:company,p_ids:righe.map(f=>f.id)} as never);
   const beni=new Set((indizi.data??[]) as unknown as string[]);
   return righe.map(f=>({f,wdt:indizi.error?null:beni.has(f.id),doc:d.data.find(x=>x.fattura_ricevuta_id===f.id)}));
 }});
 const righe=(elenco.data??[]).slice(0,30).map(({f,doc,wdt})=>{
   const k=f.id+"@"+f.updated_at;
   const s=scelte[k]??{};
   const p=proposta(f,s);
   const e=esiti[k];
   const stato=doc||e?.id?"Presenti":e?.errore?"Errori":p.td?"Pronte":"Da verificare";
   return {f,k,s,p,e,doc,stato,wdt};
 });
 const oggi=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"});
 const avvisi=promemoria(righe.filter(x=>x.stato!=="Presenti").map(x=>x.p.termine),oggi);
 const visibili=righe.filter(x=>(!esitoFiltro||x.doc?.sdi_stato===esitoFiltro||esitoFiltro==="bozze"&&x.doc?.stato==="bozza"&&!x.doc.sdi_stato)&&(!filtro||x.stato===filtro)&&[x.f.numero_fattura,x.f.cedente_ragione_sociale,x.f.cedente_piva].join(" ").toLowerCase().includes(cerca.trim().toLowerCase()));
 const pronte=visibili.filter(x=>x.stato==="Pronte"||(filtro==="Errori"&&x.stato==="Errori"&&x.p.td));
 const gruppi=new Map<string,string[]>();
 for(const {f,s,p} of pronte){
   const gruppo=[f.cedente_paese,f.cedente_piva,f.cedente_ragione_sociale,p.td,s.aliquota==="multi"?Object.entries(s.basi??{}).filter(([,v])=>v).map(([a])=>a+"%").join(" + "):s.aliquota+"%"].join(" · ");
   gruppi.set(gruppo,[...(gruppi.get(gruppo)??[]),f.numero_fattura]);
 }

 async function salva(){
   if(busy||elenco.isFetching||elenco.isError)return;
   setBusy(true);
   try {
    for(const {f,k,s} of pronte){
     try {
      const r=await supabase.rpc("estere_prepara" as never,{p_company:company,p_id:f.id,p_versione:f.updated_at,p_scelta:s} as never);
      if(r.error)throw r.error;
      const e=r.data as unknown as Esito;
      if(!e?.id)throw Error();
      setEsiti(old=>({...old,[k]:e}));
     }catch{
      setEsiti(old=>({...old,[k]:{errore:"Controlla permessi, dati aggiornati e possibili doppioni. Riapri prima di riprovare."}}));
     }
    }
    await qc.invalidateQueries({queryKey:["estere",company]});
    void qc.invalidateQueries({queryKey:["originale-estero",company]});
   }finally{setBusy(false)}
 }
 return <section aria-label="Fatture estere" className="estere-pannello">
   <header className="estere-testa">
    <div><h2>Fatture estere</h2><small>{online?"In tempo reale":"Aggiornamento periodico"}</small>
     <p>{controllo?"Controllo locale del lotto":ids.length?"Ricevute selezionate":"Ricevute estere · 30 per pagina"} · Ambiente locale · Nessun invio allo SdI.</p>
    </div>
    <div className="estere-azioni">
     <Button size="sm" disabled={busy} variant="ghost" onClick={chiudi}>Esci dalle estere</Button>
     <Button size="sm" disabled={busy} variant="outline" onClick={()=>{setLotto(true);setControllo(!controllo)}}>{controllo?"Registro estere":"Controlla duplicati e coppie"}</Button>
     {!controllo&&<><Button size="sm" disabled={busy} variant="outline" onClick={importa}>Importa XML</Button>
     <label className="cursor-pointer rounded-md border px-3 py-2 text-sm">PDF manuale
      <input type="file" multiple disabled={busy} accept="application/pdf" className="sr-only" onChange={e=>{const files=Array.from(e.target.files??[]);if(files.length)pdf(files)}}/>
     </label></>}
    </div>
   </header>
   <ol className="estere-passi" aria-label="Percorso fatture estere">
    {["Carica file","Verifica originali","Prepara bozze","Apri fascicolo"].map((step,i)=><li key={step} aria-current={i===(controllo?passo:visibili.length&&visibili.every(x=>x.stato==="Presenti")?3:pronte.length?2:1)?"step":undefined}>{i+1} · {step}</li>)}
   </ol>
   {lotto&&<div style={{display:controllo?"contents":"none"}}><ControlloEstere passo={setPasso} azienda={company} registraPdf={async(r,dati)=>{
     if(!pilotaEstere(company)||!r.file)throw Error();
     const res=await supabase.rpc("estere_pdf_servizio" as never,{p_company:company,p_pdf:await inBase64(r.file),p_hash:r.hash,p_dati:dati} as never);
     const id=res.data as unknown;
     if(res.error?.message?.includes("Originale già presente"))throw Error("duplicato");
     if(res.error||typeof id!=="string"||!id)throw Error();
     return id;
   }} aggiorna={()=>{
     for(const queryKey of [["estere",company],["fatture-ricevute",company],["fatture-ricevute-anni",company],["scadenzario","list",company],["scadenzario","summary",company]])
       void qc.invalidateQueries({queryKey});
   }} key={archivio} chiave={user?.id?archivio:undefined} impegna={setBusy} cercaNumeri={async numeri=>{
     if(!pilotaEstere(company))throw Error();
     const risultati:Record<string,number>={};
     for(let i=0;i<numeri.length;i+=100){
       const r=await supabase.rpc("estere_riscontri" as never,{p_company:company,p_numeri:numeri.slice(i,i+100)} as never);
       if(r.error||!Array.isArray(r.data))throw Error();
       for(const item of r.data as unknown as {numero:string;occorrenze:number}[])risultati[item.numero]=item.occorrenze;
     }
     return risultati;
   }} apri={valori=>{
     setEsitoFiltro("");setPagina(0);setImportate(valori);setControllo(false);setCerca("");setFiltro("");
     void qc.invalidateQueries({queryKey:["estere",company]});
   }} verifica={async({pdf,xml},partita,conferma)=>{
     if(!pilotaEstere(company))throw Error();
     const r=await supabase.rpc("estere_con_allegati" as never,{
       p_company:company,p_pdf:{...pdf,base64:conferma?await inBase64(pdf.file):undefined,file:undefined,nome:undefined},p_xml:{...xml,base64:conferma?await inBase64(xml.file):undefined,file:undefined,nome:undefined},p_piva:partita,p_conferma:conferma
     } as never);
     const esito=r.data as unknown as {id?:string;stato:string}|null;
     if(r.error||!esito?.stato)throw Error();
     return esito;
   }}/></div>}
   {!controllo&&<>
   {avvisi.totale>0&&<div role="status" className="px-5 py-2 text-sm bg-muted">
     Termini indicativi per le ricevute confermate · {avvisi.passati} superati
     {avvisi.prossimo&&" · Prossimo "+dataIt(avvisi.prossimo)}
   </div>}
   {!memoria&&<p role="alert">Non posso conservare le modifiche dopo il ricaricamento.</p>}
   {(pagina>0||(elenco.data?.length??0)>30)&&<div className="flex flex-wrap items-center justify-between gap-2 px-5 py-1 text-sm">
    <Button size="sm" variant="outline" disabled={busy||!pagina} onClick={()=>setPagina(pagina-1)}>Pagina precedente</Button>
    <span>Pagina {pagina+1} · Filtri e conferma valgono per questa pagina</span>
    <Button size="sm" variant="outline" disabled={busy||elenco.isFetching||(elenco.data?.length??0)<=30} onClick={()=>setPagina(pagina+1)}>Pagina successiva</Button>
   </div>}
   <div className="estere-filtri">
    <input type="search" disabled={busy} className="rounded border px-2" placeholder="Fornitore, partita IVA o numero" aria-label="Cerca ricevute" value={cerca} onChange={e=>setCerca(e.target.value)}/>
    <UniformSelect className="border rounded p-2 text-sm" aria-label="Esiti SdI della pagina" value={esitoFiltro} disabled={busy} onChange={e=>setEsitoFiltro(e.target.value)}>
     <option value="">Tutti gli esiti</option>
     <option value="bozze">Bozze senza esito</option>
     {Array.from(new Set(righe.map(r=>r.doc?.sdi_stato))).map(esito=>esito?<option key={esito} value={esito}>{descrizioneSdi(esito)}</option>:null)}
    </UniformSelect>
    <UniformSelect className="estere-filtro-mobile" disabled={busy} aria-label="Stato ricevute" value={filtro} onChange={e=>setFiltro(e.target.value)}>
     {["","Da verificare","Pronte","Presenti","Errori"].map(t=><option key={t} value={t}>{t||"Tutte"} · {righe.filter(x=>!t||x.stato===t).length}</option>)}
    </UniformSelect>
    <nav aria-label="Filtra ricevute">
    {["","Da verificare","Pronte","Presenti","Errori"].map(t=><Button key={t} disabled={busy} aria-pressed={t===filtro} size="sm" variant={t===filtro?"scelta":"outline"} onClick={()=>setFiltro(t)}>{t||"Tutte"} · {righe.filter(x=>!t||x.stato===t).length}</Button>)}
    </nav>
   </div>
   <div key={pagina} className="estere-elenco">
    {company==="d3000000-0000-4000-a000-000000000001"&&["localhost","127.0.0.1"].includes(location.hostname)&&<RipartoBancaDemo key={company} azienda={company}/>}
    {elenco.isLoading?"Verifica originali…":elenco.isError?"Controllo non disponibile. Riapri per riprovare.":!visibili.length?"Nessuna ricevuta corrispondente.":null}
    {visibili.map(({f,k,s,p,e,doc,stato,wdt})=>{
     const modifica=(patch:Partial<Scelta>)=>{
      const aggiornate={...scelte,[k]:{...s,ordinaria:false,...patch}};
      setScelte(aggiornate);
      try {
        localStorage.setItem(archivio,JSON.stringify({scade:Date.now()+86400000,scelte:aggiornate}));
        sessionStorage.removeItem(archivio);
      } catch {setMemoria(false)}
      setEsiti(old=>({...old,[k]:{}}));
     };
     const prefKey=chiavePreferenza(archivio,f,s);
     const pref=suggerimento(prefKey);
     function ricorda(elimina:boolean){
       if(!prefKey)return;
       try{
         if(elimina)localStorage.removeItem(prefKey);
         else if(p.td&&s.ordinaria)localStorage.setItem(prefKey,JSON.stringify({aliquota:s.aliquota,creata:Date.now(),scade:Date.now()+30*86400000}));
         aggiornaPreferenze(n=>n+1);
       }catch{setMemoria(false)}
     }
     const extra=!ue.has(f.cedente_paese?.trim().toUpperCase()??"");
     const fornitore=doc?.cliente_snapshot as Record<string,unknown>|null;
     const mancanti=doc?.stato==="bozza"?[
       !doc.numero&&"numero documento",
       !String(fornitore?.indirizzo_via??"").trim()&&"via del fornitore",
       !String(fornitore?.indirizzo_comune??"").trim()&&"comune del fornitore",
     ].filter(Boolean):[];
     return <fieldset key={doc ? f.id : k} disabled={busy}>
      <div className="estere-id">
       <div><strong>{f.cedente_ragione_sociale}</strong><small>{f.cedente_paese} · N. {f.numero_fattura} · {dataIt(f.data_fattura)}</small></div>
       <b>{f.totale_documento?.toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</b>
       {doc?.sdi_stato&&<strong data-stato={doc.sdi_stato==="NS"?"Errori":doc.sdi_stato==="RC"?"Pronte":"Attesa"}>{descrizioneSdi(doc.sdi_stato)}</strong>}
       <span data-stato={stato}>{stati[stato as keyof typeof stati]}</span>
       <AllegatiLocali soloPdf={/^Pilota · SHA256 PDF [a-f0-9]{64}$/.test(f.note_interne??"")} chiave={archivio+"."+f.id} scaricaRemoto={async tipo=>{
         if(!pilotaEstere(company))throw Error();
         const r=await supabase.rpc("estere_scarica" as never,{p_company:company,p_id:f.id,p_tipo:tipo} as never);
         const dati=r.data as unknown as string|null;
         if(r.error)throw Error();
         if(!dati)return;
         return new Blob([Uint8Array.from(atob(dati),c=>c.charCodeAt(0))],{type:tipo==="pdf"?"application/pdf":"application/xml"});
       }}/>
       <Link target="_blank" rel="noopener" to={"/azienda/documenti/fatture-ricevute?fattura="+f.id}>Originale ↗</Link>
       {f.company_cost_id||visibiliSenzaCosto.data?<Link to={"/azienda/scadenzario?periodo=anno&anno=all&cerca="+encodeURIComponent(f.numero_fattura)}>Scadenzario</Link>:
        <small>{visibiliSenzaCosto.isError?"Visibilità nello Scadenzario da verificare":visibiliSenzaCosto.isLoading?"Verifica scadenzario…":"Per vederla nello Scadenzario, apri l’originale e registralo nei costi."}</small>}
       {mancanti.length>0&&<small>Prima della verifica XML completa questi dati nella bozza — {mancanti.join(", ")}.</small>}
       {(doc||e?.id)&&<Link to={"/azienda/documenti/"+(doc?.id??e?.id)}>Apri documento · {doc?.stato??"bozza"}</Link>}
      </div>
      {wdt===null&&<small>Controllo del codice IVA XML non disponibile. Verifica gli originali.</small>}
      {wdt&&<div className="my-2 rounded-lg border p-3 text-sm">
       <strong>XML · WDT0 · Possibile acquisto di beni UE</strong>
       <p>Controlla sul PDF e sui documenti di trasporto se i beni sono arrivati in Italia da un altro Stato UE senza posa.</p>
       {doc&&doc.tipo!=="integrazione_beni_ue"&&<p role="alert">La tipologia della bozza è diversa da quella suggerita. Verifica prima di procedere.</p>}
       {!doc&&!e?.id&&s.operazione!=="spediti"&&<button type="button" className="font-medium text-primary" onClick={()=>modifica({operazione:"spediti",ordinaria:false})}>Conferma beni spediti e proponi TD18</button>}
      </div>}
      {doc&&<div className="my-2 rounded-lg bg-muted p-3 text-sm">
       <strong>{({integrazione_servizi_estero:"TD17",integrazione_beni_ue:"TD18",integrazione_beni_extra_ue:"TD19"} as Record<string,string>)[doc.tipo]??doc.tipo} · {doc.stato}</strong>
       <dl className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["Imponibile",doc.imponibile_totale],["IVA italiana",doc.iva_totale],["Totale fiscale",doc.totale_documento],["Da pagare sulla bozza",doc.totale_da_pagare]] as const).map(([nome,valore])=><div key={nome}><dt>{nome}</dt><dd className="font-semibold tabular-nums">{valore==null?"—":Number(valore).toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</dd></div>)}
       </dl>
       {doc.totale_da_pagare===0&&<p className="mt-2">Per il pagamento consulta il saldo della fattura originale.</p>}
      </div>}
      {doc&&f.company_cost_id&&<FascicoloDemo key={f.id} azienda={company} id={f.id} doc={doc.id}/>}
      {!doc&&!e?.id&&<>
       <div className={"estere-campi"+(extra?" extra":"")}>
        <label>Tipo di acquisto<UniformSelect value={s.operazione??""} onChange={e=>modifica({operazione:e.target.value as Scelta["operazione"]})}><option value="">Scegli l’acquisto</option>{Object.entries(nomi).map(([v,n])=><option key={v} value={v}>{n}</option>)}</UniformSelect></label>
        <DataCampo nome="Ricezione" valore={s.ricezione} cambia={v=>modifica({ricezione:v})}/>
        {extra&&<DataCampo nome="Effettuazione" valore={s.effettuazione} cambia={v=>modifica({effettuazione:v})}/>}
        <DataCampo nome="Data bozza" valore={s.data} cambia={v=>modifica({data:v})}/>
        <label>IVA italiana<UniformSelect value={s.aliquota??""} onChange={e=>modifica({aliquota:e.target.value})}><option value="">Scegli</option>{[4,5,10,22].map(v=><option key={v} value={v}>{v}%</option>)}<option value="multi">Più aliquote</option></UniformSelect></label>
        {s.aliquota==="multi"&&<div className="col-span-full grid grid-cols-2 gap-3 md:grid-cols-4">
          {[4,5,10,22].map(a=><label key={a}>Base al {a}% (€)<input inputMode="decimal" value={s.basi?.[a]??""} onChange={e=>modifica({basi:{...s.basi,[a]:e.target.value}})}/></label>)}
          <output className="col-span-full">Imponibile da ripartire {f.imponibile_totale} € · IVA {ripartoIva(Number(f.imponibile_totale),s)?.toFixed(2)??"—"} €</output>
        </div>}
       </div>
       {s.operazione&&<p className="mb-2 text-sm">{operazioni[s.operazione]}</p>}
       <div className="estere-stato">
        <label><input type="checkbox" checked={!!s.ordinaria} onChange={e=>modifica({ordinaria:e.target.checked})}/> Ho verificato destinatario, fornitore non stabilito, operazione B2B ordinaria in Italia, euro, aliquote indicate e detraibilità integrale.</label>
        <p>{p.td&&<strong>{p.td} · </strong>}{p.termine?"Comunicazione indicativa entro il "+dataIt(p.termine):p.motivo}</p>
       </div>
       {s.aliquota!=="multi"&&prefKey&&(pref||p.td)&&<div className="flex flex-wrap gap-3 text-sm">
        {pref&&<>
         <span>Ultima aliquota per questa operazione · {pref.aliquota}% · fino al {new Date(pref.scade).toLocaleDateString("it-IT")}</span>
         <button type="button" className="underline" onClick={()=>modifica({aliquota:pref.aliquota,ordinaria:false})}>Usa e riverifica</button>
         <button type="button" className="underline" onClick={()=>ricorda(true)}>Dimentica</button>
        </>}
        {p.td&&pref?.aliquota!==s.aliquota&&<button type="button" className="underline" onClick={()=>ricorda(false)}>Ricorda aliquota per questo fornitore e acquisto · 30 giorni</button>}
       </div>}
       {e?.errore&&<p role="alert">{e.errore}</p>}
      </>}
     </fieldset>
    })}
   </div>
   <footer className="estere-piede">
    {gruppi.size>0?<details><summary>Riepilogo · {pronte.length} {pronte.length===1?"originale":"originali"}</summary>
     {[...gruppi].map(([nome,numeri])=><p key={nome}>{nome} · {numeri.join(", ")}</p>)}
    </details>:<small>Campi salvati qui per 24 ore. Riconferma alla riapertura.</small>}
    {visibili.length>0&&visibili.every(x=>x.stato==="Presenti")?<span role="status">Documenti già disponibili · nessun nuovo invio</span>:<Button disabled={busy||elenco.isFetching||!pronte.length||elenco.isError} onClick={salva}>{busy?"Salvataggio…":(filtro==="Errori"?"Riprova ":"Prepara ")+pronte.length+(pronte.length===1?" bozza":" bozze")}</Button>}
   </footer>
  </>}
 </section>
}
