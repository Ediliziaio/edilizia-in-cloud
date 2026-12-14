import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { confrontoPrimaNota, leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
import type { RigaF24 } from "@/lib/paghe/riepilogoF24";

const euro=(c?:number|null)=>c==null || !Number.isFinite(c)?"Da verificare":formatCurrency(c/100);

export function PrimaNotaConsulente({ companyId,anno,mese,righe,netti }: {
 companyId:string; anno:number; mese:number; righe:RigaF24[]; netti:number;
}) {
 const [lettura,setLettura]=useState(false);
 const [errore,setErrore]=useState("");
 const [nota,setNota]=useState<ReturnType<typeof leggiPrimaNota>>();
 async function apri(file:File){
   setNota(undefined);
   setErrore("");
   setLettura(true);
   try {
     if(file.size>10*1024*1024) throw new Error("Seleziona un PDF entro 10 MB.");
     const {data,error}=await supabase.from("companies").select("fiscal_code").eq("id",companyId).single();
     if(error || !data?.fiscal_code) throw new Error("Codice fiscale aziendale non disponibile.");
     const {righePerPagina}=await import("@/lib/paghe/pdfBustePaga");
     const pagine=await righePerPagina(new Uint8Array(await file.arrayBuffer())).catch(()=>{throw new Error("PDF non leggibile. Verifica il file.");});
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
   <p className="text-muted-foreground">PDF STPRIM generale · Analisi locale temporanea. Nessuna scrittura o modifica ai pagamenti.</p>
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
     <button type="button" className="underline" onClick={()=>setNota(undefined)}>Rimuovi confronto</button>
   </>}
 </div>;
}
