import { UniformSelect } from "@/components/ui/uniform-select";
import {problemaRipartizione} from "@/lib/fatturazione/ripartizioneFattura";
import {useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {ripartoIva,operazioni,pilotaEstere,ue} from "@/lib/fatturazione/estere";
import {inBase64} from "@/lib/fatturazione/lottoEstere";
import {dataDocumento} from "@/lib/fatturazione/riesameEstere";
import {problemiRicevutaPdf,righeRicevutaPdf} from "@/lib/fatturazione/ricevutaPdf";
import type {Riga} from "@/lib/fatturazione/verificaEstere";

const nomi={numero:"Numero originale",data:"Data fattura",totale:"Imponibile originale in EUR",fornitore:"Fornitore",partitaIva:"ID fiscale",paese:"Paese",indirizzo:"Via",cap:"CAP",comune:"Comune"};
export function GuidaEccezione({r,xml,company,blocca,fine}:{r:Riga;xml?:Riga;company:string;blocca:(v:boolean)=>void;fine:(id:string)=>void}){
 const originale=xml??r;
 const [verificato,verifica]=useState(false);
 const [form,setForm]=useState({numero:originale.numero,data:dataDocumento(originale.data),totale:originale.valuta==="EUR"?originale.importo:"",fornitore:"",partitaIva:"",paese:"",indirizzo:"",cap:"",comune:"",...originale.cedente});
 const [scadenza,setScadenza]=useState(r.scadenza??xml?.scadenza??"");
 const [contabilizza,setContabilizza]=useState(false);
 const [creaFornitore,setCreaFornitore]=useState(false);
 const [parti,setParti]=useState([{id:"",valore:""},{id:"",valore:""}]);
 const [ordine,setOrdine]=useState("");
 const [cantieri,setCantieri]=useState<{id:string;description:string;order_code:string|null}[]>([]);
 const [carico,setCarico]=useState(false);
 async function caricaCantieri(){
   setCarico(true);
   try{
     const res=await supabase.from("orders").select("id,description,order_code").eq("company_id",company).is("deleted_at",null).order("description");
     if(res.error)throw res.error;
     setCantieri(res.data??[]);setErrore("");
   }catch{setErrore("Cantieri non disponibili. Riprova prima di scegliere una commessa.")}
   finally{setCarico(false)}
 }
 const [op,setOp]=useState("");
 const [basi,setBasi]=useState<Record<string,string>>({});
 const [iva,setIva]=useState("");
 const [ricezione,setRicezione]=useState("");
 const [data,setData]=useState("");
 const [eff,setEff]=useState("");
 const [riepilogo,setRiepilogo]=useState(false);
 const [busy,setBusy]=useState(false);
 const [errore,setErrore]=useState("");
 const dati=righeRicevutaPdf(form);
 const extra=!ue.has(dati.cedente_paese);
 const totale=dati.imponibile_totale;
 const imposta=iva==="multi"?ripartoIva(totale,{basi}):Math.floor((Math.round(totale*100)*Number(iva)+50)/100)/100;
 const euro=(v:number)=>v.toLocaleString("it-IT",{style:"currency",currency:"EUR"});
 const oggi=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"});
 const dividi=contabilizza&&ordine==="riparto";
 const quote=parti.map(x=>({order_id:x.id,importo:/^\d{1,9}([,.]\d{1,2})?$/.test(x.valore)?Number(x.valore.replace(",",".")):0}));
 const erroreQuote=dividi?problemaRipartizione(quote,totale):null;
 const valido=(!xml||verificato)&&!erroreQuote&&imposta!==null&&Number.isFinite(imposta)&&data<=oggi&&ricezione<=oggi&&!["IT","XX","ZZ","SM","VA","XI"].includes(dati.cedente_paese)&&!carico&&(!contabilizza||scadenza>=form.data)&&(!scadenza||scadenza>=form.data)&&!problemiRicevutaPdf(form).length&&dati.cedente_piva&&dati.cedente_paese!=="IT"&&
    op&&iva&&ricezione>=form.data&&(!extra||(op!=="spediti"&&eff&&eff<=ricezione))&&data>=(extra?eff:ricezione);
 async function conferma(){
   if(!valido||!riepilogo||busy||!r.file||!pilotaEstere(company))return;
   setBusy(true);blocca(true);setErrore("");
   try{
     const res=await supabase.rpc("estere_conferma_pdf" as never,{
      p_company:company,p_pdf:await inBase64(r.file),p_hash:r.hash,p_dati:dati,
      p_scelta:{ubl:xml?{hash:xml.hash,base64:await inBase64(xml.file),verificato}:undefined,contabilizza,creaFornitore:contabilizza&&creaFornitore,scadenza:scadenza||null,quote:dividi?quote:undefined,cantiere:contabilizza&&!dividi&&ordine?ordine:null,operazione:op,aliquota:iva,basi:iva==="multi"?basi:undefined,ricezione,data,effettuazione:extra?eff:null,originale:true,ordinaria:true}
     } as never);
     const id=(res.data as unknown as {ricevuta?:string}|null)?.ricevuta;
     if(res.error||!id)throw Error();
     fine(id);
   }catch{setErrore("Conferma non verificata. Controlla il registro, la presenza di duplicati e le date prima di riprovare.")}
   finally{setBusy(false);blocca(false)}
 }
 return <fieldset disabled={busy} className="mt-2 space-y-3">
  <legend>{riepilogo?"2 · Conferma la bozza":"1 · Controlla l’originale"}</legend>
  {!riepilogo?<><p>Usa solo una fattura definitiva in euro senza IVA estera. Riporta l’imponibile prima di pagamenti e compensazioni.</p>
   <div className="grid gap-2" style={{gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,165px),1fr))"}}>
   {xml?.scadenza&&r.scadenza&&xml.scadenza!==r.scadenza&&<p role="alert">Scadenze diverse · PDF {r.scadenza} · XML {xml.scadenza}. Verifica la data prima di procedere.</p>}
   {xml&&<label className="col-span-full"><input type="checkbox" checked={verificato} onChange={e=>verifica(e.target.checked)}/> Ho confrontato il PDF con {xml.nome} e verificato il destinatario. Conserva entrambi gli originali.</label>}
   {(Object.keys(nomi) as (keyof typeof nomi)[]).map(k=><label key={k} className="block">{nomi[k]}
    <input className="block w-full" type={k==="data"?"date":"text"} readOnly={!!xml&&["numero","data","totale","paese","partitaIva"].includes(k)} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/>
   </label>)}
   <label className="block">Operazione<UniformSelect className="block w-full" value={op} onChange={e=>setOp(e.target.value)}>
    <option value="">Scegli</option>{(["servizi","spediti","italia"] as const).map(k=><option key={k} value={k} disabled={extra&&k==="spediti"}>{operazioni[k]}</option>)}
   </UniformSelect></label>
   <label className="block">Aliquota<UniformSelect value={iva} onChange={e=>setIva(e.target.value)}><option value="">Scegli</option>{[4,5,10,22].map(v=><option key={v} value={v}>{v}%</option>)}<option value="multi">Più aliquote</option></UniformSelect></label>
   {iva==="multi"&&[4,5,10,22].map(a=><label key={a}>Imponibile al {a}%<input inputMode="decimal" value={basi[a]??""} onChange={e=>setBasi({...basi,[a]:e.target.value})}/></label>)}
   {imposta===null&&<p role="alert">Ripartisci l’intero imponibile tra almeno due aliquote.</p>}
   <label className="block">Ricevuta il<input type="date" value={ricezione} onChange={e=>setRicezione(e.target.value)}/></label>
   {extra&&<label className="block">Effettuazione<input type="date" value={eff} onChange={e=>setEff(e.target.value)}/></label>}
   <label className="block">Data integrazione<input type="date" value={data} onChange={e=>setData(e.target.value)}/></label>
   <label>Scadenza pagamento<input className="block w-full" type="date" min={form.data} value={scadenza} onChange={e=>setScadenza(e.target.value)}/></label>
   </div>
   {r.scadenza&&<small>Scadenza proposta dal PDF · verifica prima di confermare</small>}
   <label className="block"><input type="checkbox" checked={contabilizza} onChange={e=>{setContabilizza(e.target.checked);if(e.target.checked)void caricaCantieri()}}/> Registra anche il costo nello scadenzario</label>
   {contabilizza&&<><label>Cantiere<UniformSelect className="block w-full" value={ordine} onChange={e=>setOrdine(e.target.value)}>
   <option value="">Costo generale</option><option value="riparto">Ripartisci tra cantieri</option>{cantieri.map(c=><option key={c.id} value={c.id}>{c.order_code} · {c.description}</option>)}</UniformSelect></label>
   {dividi&&<div className="space-y-2">
    {parti.map((q,i)=><div key={i} className="flex items-center gap-2">
      <UniformSelect aria-label={"Commessa "+(i+1)} value={q.id} onChange={e=>setParti(parti.map((x,j)=>i===j?{...x,id:e.target.value}:x))}>
       <option value="">Scegli commessa</option>{cantieri.map(c=><option key={c.id} value={c.id}>{c.description}</option>)}
      </UniformSelect>
      <input aria-label={"Quota "+(i+1)} inputMode="decimal" placeholder="Importo €" value={q.valore} onChange={e=>setParti(parti.map((x,j)=>i===j?{...x,valore:e.target.value}:x))}/>
      {parti.length>2&&<button type="button" onClick={()=>setParti(parti.filter((_,j)=>i!==j))}>Rimuovi</button>}
    </div>)}
    <button type="button" className="text-primary" onClick={()=>setParti([...parti,{id:"",valore:""}])}>+ Aggiungi commessa</button>
    {erroreQuote&&<p role="alert">{erroreQuote}</p>}
   </div>}
   <label className="block"><input type="checkbox" checked={creaFornitore} onChange={e=>setCreaFornitore(e.target.checked)}/> Crea il fornitore se assente</label>
   <small>Il fornitore viene cercato per ID fiscale. Nessun pagamento automatico.</small>
   {!scadenza&&<p>Inserisci la scadenza per registrare il costo.</p>}</>}
   {scadenza&&scadenza<form.data&&<p role="alert">La scadenza precede la fattura.</p>}
   {(data>oggi||ricezione>oggi)&&<p role="alert">Controlla le date future.</p>}
   {problemiRicevutaPdf(form).length>0&&<small className="block">Completa {problemiRicevutaPdf(form).join(", ")}.</small>}
   <button type="button" className="text-primary disabled:opacity-50" disabled={!valido} onClick={()=>{setRiepilogo(true);setErrore("")}}>Controlla riepilogo</button></>:
   <><p>{form.fornitore} · {dati.cedente_paese} {form.partitaIva} · {form.indirizzo}, {form.cap} {form.comune}</p>
   {xml&&<p>Allegati · {r.nome} e {xml.nome}</p>}
   <p>{form.numero} · {form.data} · {dati.imponibile_totale.toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</p>
   <p>{op==="servizi"?"TD17":op==="spediti"?"TD18":"TD19"} · IVA {iva==="multi"?Object.entries(basi).filter(([,v])=>v).map(([a,v])=>a+"% su "+v+" €").join(", "):iva+"%"} · Ricezione {ricezione} · Bozza {data}{extra&&" · Effettuazione "+eff}</p>
   <dl className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3">
    <dt>Originale</dt><dd>{euro(totale)}</dd>
    <dt>IVA integrazione</dt><dd>{euro(imposta??0)}</dd>
    <dt>Totale bozza</dt><dd>{euro(totale+(imposta??0))}</dd>
    <dt>Nuovo debito da integrazione</dt><dd>{euro(0)}</dd>
   </dl>
   {dividi&&quote.map(q=><p key={q.order_id}>{cantieri.find(c=>c.id===q.order_id)?.description} · {euro(q.importo)}</p>)}
   <p>{dividi?"Registra costo ripartito":contabilizza?"Registra costo · "+(cantieri.find(c=>c.id===ordine)?.description??"Costo generale"):"Solo bozza"}{scadenza&&" · Scadenza "+scadenza}</p>
   {contabilizza&&creaFornitore&&<p>Crea anagrafica se assente</p>}
   <p>Confermo originale unico, operazione B2B ordinaria, ripartizione IVA e detraibilità integrale. Nessun invio allo SdI.</p>
   <button type="button" className="underline" onClick={()=>setRiepilogo(false)}>Modifica</button>
   <button type="button" className="block rounded bg-primary p-2 text-primary-foreground" onClick={()=>void conferma()}>{contabilizza?"Crea bozza e contabilizza":"Conferma originale e crea bozza"}</button></>}
   {errore&&<p role="alert">{errore}</p>}
 </fieldset>
}
