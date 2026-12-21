import storicoBce from "@/lib/fatturazione/bce.json";
import {useState,useRef} from "react";
import {cambioStorico,archivio,estraiTutte,estraiParte,residuo,scarica} from "@/lib/fatturazione/dettagliEstere";
import type {Riga} from "@/lib/fatturazione/verificaEstere";

export function AllegatiLocali({chiave,scaricaRemoto,soloPdf}:{soloPdf?:boolean;chiave:string;scaricaRemoto:(tipo:"pdf"|"xml")=>Promise<Blob|undefined>}){
 const [errore,setErrore]=useState(false);
 async function apri(tipo:"pdf"|"xml"){
   try{
     const coppia=await scaricaRemoto(tipo)??(await archivio(chiave))?.[tipo];
     if(!coppia)throw Error();
     scarica(coppia,"originale."+tipo);setErrore(false);
   }catch{setErrore(true)}
 }
 return <span><button type="button" onClick={()=>void apri("pdf")}>Scarica PDF</button>{!soloPdf&&<> · <button type="button" onClick={()=>void apri("xml")}>Scarica XML</button></>}
 {errore&&<small> Allegato non disponibile</small>}</span>
}

export function DettagliEstere({r,salva}:{r:Riga;salva?:(v:Riga["simulazione"])=>void}){
 const sim=r.simulazione;
 const versione=useRef(0);
 const [valuta,setValuta]=useState(sim?.valuta??(r.valuta||"EUR"));
 const [totale,setTotale]=useState(sim?.totale??(r.importo.replace(".",",")));
 const [netto,setNetto]=useState(sim?.netto??false);
 const [anticipi,setAnticipi]=useState(sim?.anticipi??(r.pagato??""));
 const [crediti,setCrediti]=useState(sim?.crediti??(""));
 const [addebiti,setAddebiti]=useState(sim?.addebiti??(""));
 const [tasso,setTasso]=useState(sim?.tasso??(""));
 const [estrazione,setEstrazione]=useState(false);
 const [errore,setErrore]=useState(false);
 const [storico,setStorico]=useState(sim?.storico??(""));
 const [data,setData]=useState(sim?.data??(r.data));
 const quotazione=(storicoBce as Record<string,Record<string,string>>)[data]?.[valuta];
 const automatico=quotazione?(1/Number(quotazione)).toFixed(8):"";
 const cambio=storico?tasso:automatico;
 const fmt=(n:number)=>n.toLocaleString("it-IT",{minimumFractionDigits:2});
 function calcola(){
   if(!totale||valuta!=="EUR"&&(!cambio||!data))return "Completa i dati";
   try{
     const lista=(s:string)=>s.trim()?s.split("+"):[];
     const usaBce=valuta!=="EUR"&&!storico&&!!quotazione;
     const v=residuo(totale,[...lista(anticipi),...lista(crediti)],valuta==="EUR"?"1":usaBce?quotazione:cambio,lista(addebiti),usaBce);
     const scarto=r.saldoIndicato?Math.round(v.euro*100)-Math.round(Number(r.saldoIndicato.replace(",","."))*100):undefined;
     const verifica=scarto===undefined?"":scarto===0?" · Saldo conforme al documento":" · Differenza "+fmt(scarto/100)+" EUR rispetto al documento";
     return "Saldo "+fmt(v.saldo)+" "+valuta+" · "+fmt(v.euro)+" EUR"+verifica;
   }catch(e){return (e as Error).message}
 }
 const esito=calcola();
 const bozza={netto,valuta,totale,anticipi,crediti,addebiti,data,tasso,storico,esito};
 const salvato=JSON.stringify(sim)===JSON.stringify(bozza);
 return <>
 {r.serie&&<p>Serie {r.serie} · Numero {r.numero} · Verifica il riferimento completo prima di confermare.</p>}
 {r.confrontoProforma&&<p className="font-medium">{r.confrontoProforma}</p>}
 {r.riscontro&&<p>{r.riscontro}</p>}
 {r.file&&<button type="button" className="block underline" onClick={()=>scarica(r.file!,r.nome)}>Scarica originale</button>}
 {!!r.parti?.length&&r.file&&<button type="button" className="block font-medium text-primary" disabled={estrazione} onClick={async()=>{
   setEstrazione(true);setErrore(false);
   try{scarica(await estraiTutte(r.file!,r.parti!),"fatture-separate.zip")}catch{setErrore(true)}finally{setEstrazione(false)}
 }}>Estrai tutte le {r.parti.length} fatture in ZIP</button>}
 {r.parti?.map(({numero,indici})=><button type="button" className="block underline" key={numero} onClick={async()=>{
   try{scarica(await estraiParte(r.file!,indici),numero.replaceAll("/","-")+".pdf")}catch{setErrore(true)}
 }}>Estrai {numero} · pagine {indici[0]+1}–{indici[indici.length-1]+1}</button>)}
 {errore&&<span role="alert">Separazione non riuscita</span>}
 {r.tipo==="pdf"&&<details><summary>Calcola cambio e saldo</summary>
 <p>Simulazione locale. Inserisci il totale prima degli acconti. Non sottrarli di nuovo se già scalati.</p>
 {r.possibileAcconto&&<p className="font-medium">Acconto da verificare. Non usarlo come saldo finale e non dedurlo due volte.</p>}
 {r.saldoIndicato&&!r.possibileAcconto&&<p className="font-medium">Saldo riportato nel documento · {r.saldoIndicato} EUR. Verifica gli anticipi già dedotti prima di inserire il lordo.</p>}
 {r.saldoIndicato&&!r.possibileAcconto&&!netto&&valuta==="EUR"&&<button type="button" className="underline" disabled={!!totale||!!anticipi||!!crediti||!!addebiti} onClick={()=>{setNetto(true);setTotale(r.saldoIndicato!)}}>Usa il saldo indicato come base già al netto degli anticipi</button>}
 <div className="grid gap-2 [&_input]:border [&_input]:w-full">
 <label>Valuta<select disabled={netto} value={valuta} onChange={e=>{versione.current++;setValuta(e.target.value);setTasso("");setData(r.data);setStorico("")}}>{["EUR","CHF","RON","PLN","USD","GBP"].map(v=><option key={v}>{v}</option>)}</select></label>
 {netto&&<button type="button" className="underline" onClick={()=>{setNetto(false);setTotale("")}}>Torna al totale lordo</button>}
 <label>{netto?"Saldo di partenza":"Totale lordo"}<input readOnly={netto} value={totale} onChange={e=>setTotale(e.target.value)}/></label>
 <label>Acconti nella stessa valuta<input disabled={netto} placeholder="100 + 50,25" value={anticipi} onChange={e=>setAnticipi(e.target.value)}/></label>
 <label>Rettifiche in aumento (+)<input value={addebiti} onChange={e=>setAddebiti(e.target.value)}/></label>
 <label>Note di credito da sottrarre<input value={crediti} onChange={e=>setCrediti(e.target.value)}/></label>
 <small>Solo importi non ancora conteggiati, nella valuta del documento. Separa più valori con +.</small>
 {valuta!=="EUR"&&<><label>Data del cambio<input type="date" value={data} onChange={e=>{versione.current++;setData(e.target.value);setTasso("");setStorico("")}}/></label>
 <label>Storico CSV · unità estere per euro<input type="file" accept=".csv" disabled={!data} onChange={async e=>{
   const f=e.target.files?.[0];if(!f)return;
   const id=++versione.current;e.target.value="";setTasso("");setStorico("Lettura CSV…");
   try{
     if(f.size>8000000)throw Error("CSV troppo grande");
     const t=cambioStorico(await f.text(),data,valuta);
     if(id!==versione.current)return;setTasso(t);setStorico("Controlla il cambio letto da "+f.name);
   }catch(err){if(id===versione.current)setStorico((err as Error).message)}
 }}/></label>
 <small>{storico||(automatico?"BCE · "+data+" · verifica la data del cambio":"Nessun cambio per la data scelta. Seleziona la data corretta o inserisci il cambio.")}</small>
 {storico&&<button type="button" onClick={()=>{versione.current++;setStorico("")}}>Ripristina cambio BCE</button>}
 <label>Euro per 1 {valuta}<input value={cambio} onChange={e=>{versione.current++;setTasso(e.target.value);setStorico("Cambio manuale")}}/></label></>}
 <output>{esito}</output>
 {salva&&<button type="button" className="text-primary disabled:text-muted-foreground" disabled={salvato||!esito.startsWith("Saldo ")} onClick={()=>salva(bozza)}>{salvato?"Simulazione nel lotto":"Aggiungi simulazione al lotto"}</button>}
 {salva&&<small>Usa Salva lotto per conservarla nel browser. Il CSV include solo i calcoli aggiunti.</small>}</div></details>}
 </>
}
