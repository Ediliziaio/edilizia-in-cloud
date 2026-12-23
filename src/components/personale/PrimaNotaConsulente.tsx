import { useQueryClient } from "@tanstack/react-query";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { confrontoPrimaNota, leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
import type { RigaF24 } from "@/lib/paghe/riepilogoF24";
import { AvvisoMeseEscluso } from "./AvvisoMeseEscluso";

const euro=(c?:number|null)=>c==null || !Number.isFinite(c)?"Da verificare":formatCurrency(c/100);

export function PrimaNotaConsulente({ versamentoId,companyId,anno,mese,righe,netti }: {
 versamentoId?:string; companyId:string; anno:number; mese:number; righe:RigaF24[]; netti:number;
}) {
 const [hash,setHash]=useState("");
 const [lettura,setLettura]=useState(false);
 const [errore,setErrore]=useState("");
 const [nota,setNota]=useState<ReturnType<typeof leggiPrimaNota>>();
 async function apri(file:File){
   setNota(undefined);
   setHash("");
   setErrore("");
   setLettura(true);
   try {
     if(file.size>10*1024*1024) throw new Error("Seleziona un PDF entro 10 MB.");
     const {data,error}=await supabase.from("companies").select("fiscal_code").eq("id",companyId).single();
     if(error || !data?.fiscal_code) throw new Error("Codice fiscale aziendale non disponibile.");
     const {righePerPagina}=await import("@/lib/paghe/pdfBustePaga");
     const bytes=new Uint8Array(await file.arrayBuffer());
     if(versamentoId) setHash(Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join(""));
     const pagine=await righePerPagina(bytes).catch(()=>{throw new Error("PDF non leggibile. Verifica il file.");});
     setNota(leggiPrimaNota(pagine,data.fiscal_code,anno,mese));
   } catch(e) {setErrore(e instanceof Error?e.message:"Errore durante la lettura del prospetto.");}
   finally { setLettura(false); }
 }
 let confronto:ReturnType<typeof confrontoPrimaNota>=[];
 let problema="";
 if(nota) {
   try { confronto=confrontoPrimaNota(nota,righe); }
   catch { problema="Controlla gli importi e i periodi delle righe F24."; }
 }
 return <div className="space-y-2 border-t pt-3 text-sm">
   <label className="block font-medium">Confronta la prima nota paghe del consulente
     <input className="mt-2 block w-full file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2" type="file" accept="application/pdf" disabled={lettura}
      onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void apri(f);}}/>
   </label>
   <p className="text-muted-foreground">PDF STPRIM generale · Il PDF resta sul dispositivo. L’anteprima invia al gestionale gli importi e l’impronta del file. La registrazione non esegue pagamenti.</p>
   {lettura && <p role="status">Lettura in corso…</p>}
   {(errore||problema) && <p role="alert">{errore||problema}</p>}
   {nota && <>
     <p>Netto del prospetto {euro(nota.netto)} · Cedolini {euro(netti)} · Differenza {euro(nota.netto-netti)}</p>
     {nota.netto!==netti && <p className="text-amber-800">Verifica collaboratori e documenti non collegati prima di registrare differenze.</p>}
     {confronto.length>0 && <>
       <p className="font-medium">{confronto.every(r=>r.ok)?"Importi F24 coerenti per codice":"Differenze F24 da verificare"}</p>
       <table className="w-full text-right tabular-nums"><thead><tr><th className="text-left">Codice</th><th>Prospetto</th><th>F24</th></tr></thead>
       <tbody>{confronto.map(r=><tr key={r.codice} className="border-t"><th className="text-left">{r.codice}{!r.ok && " · Verifica"}</th><td>{euro(r.previsto)}</td><td>{euro(r.effettivo)}</td></tr>)}</tbody></table>
     </>}
     <p>Altre voci del prospetto · Cassa Edile {euro(nota.cassa)} · Ratei {euro(nota.ratei)} · INAIL {euro(nota.inail)}</p>
     {nota.cassa!=null && <p>Di cui azienda {euro(nota.cassaAzienda)} · Dipendenti {euro(nota.cassaDipendenti)} · Accantonamento {euro(nota.accantonamento)}</p>}
     {versamentoId && confronto.length>0 && confronto.every(r=>r.ok) &&
       (nota.contabilita ? <Registra key={hash+versamentoId} azienda={companyId} documento={versamentoId} hash={hash} dati={nota} />
       : <p>Dettaglio contabile incompleto. Disponibile solo il confronto.</p>)}
     <button type="button" className="underline" onClick={()=>setNota(undefined)}>Rimuovi confronto</button>
   </>}
 </div>;
}

type Movimento={conto:string;voce:string;centesimi:number};
function Registra({azienda,documento,hash,dati}:{
 azienda:string;documento:string;hash:string;dati:ReturnType<typeof leggiPrimaNota>;
}){
 const client=useQueryClient();
 const [righe,setRighe]=useState<Movimento[]>([]);
 const [busy,setBusy]=useState(false);
 const [errore,setErrore]=useState("");
 const [escluso,setEscluso]=useState(false);
 const [id,setId]=useState("");
 const conferma=righe.length>0;
 async function invia(){
   if(busy||id)return;
   setBusy(true);
   setErrore("");
   setEscluso(false);
   try {
     const {data:raw,error}=await supabase.rpc("paghe_conferma_stprim" as never,{
       p_company:azienda,p_f24:documento,p_hash:hash,p_dati:dati,p_conferma:conferma
     } as never);
     if(error?.details==="mese_escluso"){ setEscluso(true); return; }
     if(error) throw new Error(error.code==="42501"?"Serve un amministratore con accesso alla contabilità.":error.message);
     const data:unknown=raw;
     if(!conferma && Array.isArray(data) && data.length) setRighe(data as Movimento[]);
     else if(conferma && data && typeof (data as {id?:string}).id==="string"){
       setId((data as {id:string}).id);
       refreshFinancialQueries(client);
     } else throw new Error("Risposta non confermata. Controlla il giornale.");
   } catch(e){setErrore(e instanceof Error?e.message:"Verifica la connessione e il giornale.");}
   finally{setBusy(false);}
 }
 if(id)return <p role="status">Registrazione confermata nel libro giornale · {id}</p>;
 return <div className="space-y-2 border-t pt-2">
   {conferma && <>
     <p>Controlla i conti prima della conferma. La scrittura sostituisce il riepilogo dei cedolini del mese e include i collaboratori. Le scadenze non vengono saldate.</p>
     <table className="w-full text-right tabular-nums"><thead><tr><th className="text-left">Conto e voce</th><th>Dare</th><th>Avere</th></tr></thead>
       <tbody>{righe.map(r=><tr key={r.conto+r.voce}><td className="text-left">{r.conto} · {r.voce}</td><td>{r.centesimi>0?euro(r.centesimi):"—"}</td><td>{r.centesimi<0?euro(-r.centesimi):"—"}</td></tr>)}</tbody>
     </table>
   </>}
   {escluso && <AvvisoMeseEscluso anno={dati.anno} mese={dati.mese}/>}
   {errore && <p role="alert">{errore}</p>}
   <button type="button" disabled={busy} className="rounded-md bg-primary px-3 py-2 text-primary-foreground" onClick={invia}>
     {busy?"Verifica in corso…":conferma?"Conferma e contabilizza":"Anteprima scrittura contabile"}
   </button>
 </div>;
}
