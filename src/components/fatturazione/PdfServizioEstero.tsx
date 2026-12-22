import {useState} from "react";
import {dataDocumento} from "@/lib/fatturazione/riesameEstere";
import {problemiRicevutaPdf,righeRicevutaPdf} from "@/lib/fatturazione/ricevutaPdf";
import type {Riga} from "@/lib/fatturazione/verificaEstere";

export type RegistraPdf=(r:Riga,dati:ReturnType<typeof righeRicevutaPdf>)=>Promise<string>;
export function PdfServizioEstero({r,registra,impegna,fine}:{r:Riga;registra:RegistraPdf;impegna?:(v:boolean)=>void;fine:(id:string)=>void}){
 const [form,setForm]=useState({numero:r.numero,data:dataDocumento(r.data),totale:r.importo,fornitore:"",partitaIva:"",paese:"",indirizzo:"",cap:"",comune:"",...r.cedente});
 const [busy,setBusy]=useState(false);
 const [ok,setOk]=useState(false);
 const [errore,setErrore]=useState("");
 const nomi={numero:"Numero",data:"Data",totale:"Totale EUR",fornitore:"Ragione sociale",partitaIva:"ID fiscale estero",paese:"Paese (2 lettere)",indirizzo:"Indirizzo",cap:"CAP facoltativo",comune:"Comune"};
 const valido=!problemiRicevutaPdf(form).length&&form.partitaIva.trim()&&form.paese.toUpperCase()!=="IT"&&form.numero===r.numero;
 async function salva(){
   if(!valido||!ok||busy)return;
   setBusy(true);impegna?.(true);
   try{fine(await registra(r,righeRicevutaPdf(form)))}
   catch(e){setErrore(e instanceof Error&&e.message==="duplicato"?"Questo PDF o numero è già nel registro. Riapri le ricevute per controllare l’originale.":"Registrazione non confermata. Controlla se la fattura esiste già e verifica i dati e i permessi.")}
   finally{impegna?.(false);setBusy(false)}
 }
 return <details className="mt-2"><summary>Controlla e registra PDF</summary>
 <fieldset disabled={busy} className="mt-2 space-y-2">
  {r.cedente&&<p>Dati del fornitore letti dal PDF. Controllali prima di confermare.</p>}
  {(Object.keys(nomi) as (keyof typeof nomi)[]).map(k=><label key={k} className="block">{nomi[k]}
    <input className="block w-full" type={k==="data"?"date":"text"} readOnly={k==="numero"} value={form[k]} onChange={e=>{setOk(false);setForm({...form,[k]:e.target.value})}}/>
  </label>)}
  <label className="block"><input type="checkbox" checked={ok} onChange={e=>setOk(e.target.checked)}/> Ho verificato intestazione, fornitore e servizio in euro senza IVA sul PDF originale.</label>
  {errore&&<p role="alert">{errore}</p>}
  <button type="button" className="rounded bg-primary px-3 py-2 text-primary-foreground" disabled={!ok||!valido} onClick={()=>void salva()}>Registra solo la ricevuta</button>
 </fieldset></details>
}
