import {abbinamentiUbl} from "@/lib/fatturazione/letturaUbl";
import {GuidaEccezione} from "./GuidaEccezione";
import {AnteprimaLotto} from "./AnteprimaLotto";
import {ConsegnaEstere} from "./ConsegnaEstere";
import {PdfServizioEstero,type RegistraPdf} from "./PdfServizioEstero";
import {esportaRiesame,gruppi,gruppoRiesame,type Gruppo} from "@/lib/fatturazione/riesameEstere";
import {scarica} from "@/lib/fatturazione/dettagliEstere";
import {lottoLocale} from "@/lib/fatturazione/lottoEstere";
import {DettagliEstere} from "./DettagliEstere";
import {useEffect,useState,useRef} from "react";
import type {Riga} from "@/lib/fatturazione/verificaEstere";

import {coppieEstere,verificaConRecupero,type VerificaCoppia} from "@/lib/fatturazione/coppieEstere";

export function ControlloEstere({passo,azienda,chiave,registraPdf,verifica,apri,impegna,aggiorna,cercaNumeri }:{passo?:(n:number)=>void;azienda?:string;chiave?:string;registraPdf?:RegistraPdf;aggiorna?:()=>void;cercaNumeri?:(numeri:string[])=>Promise<Record<string,number>>;verifica?:VerificaCoppia;apri?:(ids:string[])=>void;impegna?:(v:boolean)=>void}={}){
  const [scelti,seleziona]=useState<Set<number>>(new Set());
  const [ordine,ordina]=useState("file");
  const [confronto,confronta]=useState<number[]>([]);
  const [guida,setGuida]=useState<number>();
  const [preview,setPreview]=useState<Blob>();
  const [riscontri,setRiscontri]=useState<Record<string,number>>({});
  const [registroOk,setRegistroOk]=useState(false);
  const [registrate,setRegistrate]=useState<Record<string,string>>({});
  const [categoria,setCategoria]=useState<Gruppo|"Eccezioni"|"">("");
  const [aperti,setAperti]=useState(false);
  const [piva,setPiva]=useState("");
  const [confermato,setConfermato]=useState(false);
  const [esiti,setEsiti]=useState<Record<string,{id?:string;stato:string}>>({});
  const [rows,setRows]=useState<Riga[]>([]);
  const [stato,setStato]=useState("");
  const [query,setQuery]=useState("");
  const [progress,setProgress]=useState("");
  const [error,setError]=useState("");
  async function memoria(azione:"salva"|"riprendi"|"elimina"){
    if(!chiave||progress)return;
    setProgress("Archivio del browser…");
    try{
      const dati=await lottoLocale(chiave,azione,rows);
      if(azione==="riprendi"){
        if(!dati.length){setError("Nessun lotto disponibile per questo operatore");return}
        await carica([],dati);
      }else setError(azione==="salva"?"Lotto salvato per 24 ore. Riprendi per ricontrollare il registro.":"Copia locale rimossa");
    }catch{setError("Archivio locale non disponibile. Controlla lo spazio del browser.")}
    finally{setProgress("")}
  }
  async function carica(files:File[],ripresa?:Riga[]){
    if(!files.length&&!ripresa)return;
    seleziona(new Set());passo?.(0);confronta([]);setGuida(undefined);setPreview(undefined);setRegistroOk(false);setRegistrate({});setPiva("");setCategoria("");setAperti(false);
    setRiscontri({});setEsiti({});setConfermato(false);setProgress("Apertura archivio…");setError("");setRows([]);setQuery("");setStato("");
    try{
      const {analizza}=await import("@/lib/fatturazione/archivioEstere");
      const dati=ripresa??await analizza(files,setProgress);
      const coppieLette=coppieEstere(dati);
      const candidato=coppieLette[0]?.pdf.cedente;
      if(candidato?.paese==="PL"&&coppieLette.every(c=>c.pdf.cedente?.partitaIva===candidato.partitaIva))setPiva(candidato.partitaIva);
      if(cercaNumeri){
        setProgress("Controllo numeri nel registro locale…");
        const numeri=[...new Set(dati.flatMap(r=>r.numero.toUpperCase().split(" | ")).filter(Boolean))];
        try{if(numeri.length)setRiscontri(await cercaNumeri(numeri));setRegistroOk(true)}
        catch{setError("Registro non disponibile. Ricarica il lotto per riprovare.")}
      }
      setRows(dati);if(dati.length)passo?.(1);
      if(!dati.length)setError("Archivio vuoto");
    }catch{setError("Controlla lo ZIP o riduci il lotto a 1.000 file e 250 MB estratti, massimo 32 MB per documento.")}
    finally{setProgress("")}
  }
  const coppie=coppieEstere(rows);
  const proposte=abbinamentiUbl(rows);
  const sede=coppie[0]?.pdf.cedente;
  const coerente=sede?.paese==="PL"&&sede.partitaIva===piva.replace(/^PL/,"")&&coppie.every(c=>JSON.stringify(c.pdf.cedente)===JSON.stringify(sede));
  const nuove=coppie.filter(c=>esiti[c.xml.hash]?.stato==="Nuova");
  const ids=[...new Set(Object.values(esiti).flatMap(e=>e.id?[e.id]:[]))];
  async function importa(scrivi:boolean){
    if(!coerente||!verifica||progress||(scrivi&&!confermato))return;
    impegna?.(true);
    try{
      const lotto=scrivi?nuove:coppie;
      for(const [i,c] of lotto.entries()){
        setProgress((scrivi?"Importazione":"Controllo")+" "+(i+1)+" / "+lotto.length);
        const risultato=await verificaConRecupero(verifica,c,piva,scrivi);
        setEsiti(old=>({...old,[c.xml.hash]:risultato}));
      }
    }finally{if(scrivi)aggiorna?.();setProgress("");setConfermato(false);impegna?.(false)}
  }
  const importabili=new Set(coppie.flatMap(c=>[c.pdf,c.xml]));
  const gruppo=(r:Riga)=>gruppoRiesame(r,importabili,riscontri);
  const inSospeso=rows.filter(r=>!importabili.has(r)&&!r.revisione).length;
  const eccezioni=rows.filter(r=>!importabili.has(r)&&gruppo(r)!==gruppi[1]);
  const visible=rows.filter((r,i)=>(categoria==="Eccezioni"?eccezioni.includes(r):!categoria||gruppo(r)===categoria)&&(!aperti||(!importabili.has(r)&&!r.revisione))&&(!stato||stato===r.stato)&&
    (query==="#"+(i+1)||[r.nome,r.numero,r.gruppo,r.cedente?.fornitore,r.cedente?.partitaIva,r.cedente?.paese].join(" ").toLowerCase().includes(query.toLowerCase())));
  if(ordine==="fornitore")visible.sort((a,b)=>(a.cedente?.fornitore||a.gruppo).localeCompare(b.cedente?.fornitore||b.gruppo,"it"));
  if(ordine==="scadenza")visible.sort((a,b)=>(a.scadenza||"9999").localeCompare(b.scadenza||"9999"));
  const numeri=new Map(rows.map((x,i)=>[x,i]));
  const candidati=visible.filter(x=>!importabili.has(x)&&!x.revisione&&!registrate[x.hash]);
  const selezione=candidati.filter(x=>scelti.has(numeri.get(x)!));
  const tutti=!!candidati.length&&selezione.length===candidati.length;
  function decisione(revisione:string){
    if(!selezione.length||progress||!window.confirm(revisione+" per "+selezione.length+" file visibili? Puoi modificare la decisione su ciascuna riga."))return;
    const insieme=new Set(selezione);
    setRows(old=>old.map(x=>insieme.has(x)?{...x,revisione}:x));
    seleziona(new Set());
  }
  const focus=guida===undefined?undefined:rows[guida];
  const posizione=focus?visible.indexOf(focus):-1;
  function esamina(r?:Riga){
    confronta([]);passo?.(r?2:1);setGuida(r?rows.indexOf(r):undefined);
    setPreview(r?.file);
    requestAnimationFrame(()=>{
      const lista=document.querySelector(".estere-lotto");
      if(lista&&r)lista.scrollTop=0;
    });
  }
  return <section className="estere-elenco estere-lotto p-4">
    <div hidden={!!focus} className="estere-lotto-testa">
    <div className="estere-toolbar">
     <label className="estere-upload">{rows.length?"Sostituisci lotto":"Carica documenti"}
       <input className="sr-only" type="file" multiple accept=".zip,.pdf,.xml,.jpg,.jpeg,.png,.json" disabled={!!progress}
         onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value="";if(files.length&&(!rows.length||window.confirm("Sostituire il lotto? Le revisioni non salvate andranno perse.")))void carica(files)}}/>
     </label>
     <small>ZIP, PDF, XML o foto · indice .ocr.json facoltativo</small>
     {chiave&&<div className="flex flex-wrap gap-3 text-primary">
       <button type="button" disabled={!!progress||!rows.length} onClick={()=>void memoria("salva")}>Salva lotto nel browser · 24 h</button>
       <button type="button" disabled={!!progress} onClick={()=>{if(!rows.length||window.confirm("Riprendere la copia salvata e sostituire le revisioni correnti?"))void memoria("riprendi")}}>Riprendi lotto</button>
       <button type="button" disabled={!!progress} onClick={()=>void memoria("elimina")}>Rimuovi copia locale</button>
     </div>}
    </div>
    <div className="estere-ricerca" hidden={!rows.length}>
      <input className="border rounded px-2" aria-label="Cerca nel lotto" placeholder="Fornitore, ID fiscale, file o numero" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Ordina documenti" value={ordine} onChange={e=>ordina(e.target.value)}>
       <option value="file">Ordine di carico</option><option value="fornitore">Fornitore</option><option value="scadenza">Scadenza</option>
      </select>
      <select className="border rounded max-w-full" aria-label="Esito confronto" value={stato} onChange={e=>setStato(e.target.value)}>
        <option value="">Tutti gli esiti</option>
        {[...new Set(rows.map(r=>r.stato))].map(s=><option key={s} value={s}>{s} · {rows.filter(r=>r.stato===s).length}</option>)}
      </select>
    </div>
    {!!rows.length&&<div className="mb-4 space-y-3">
      <h3 className="font-semibold">Centro verifiche</h3>
      <div className="grid gap-2" style={{gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))"}}>
        {gruppi.slice(2).map(g=><button type="button" key={g} aria-pressed={categoria===g} className="rounded-lg border bg-background p-3 text-left aria-pressed:border-primary" onClick={()=>{setCategoria(categoria===g?"":g);setQuery("");setStato("");setAperti(categoria!==g)}}>
          <span className="block text-xs text-muted-foreground">{g}</span>
          <b className="text-xl">{rows.filter(r=>gruppo(r)===g&&!r.revisione).length}</b> da esaminare
        </button>)}
      </div>
      <p className="font-medium">{rows.length} file · {coppie.length} coppie · {inSospeso} file da esaminare</p>
      {azienda&&<ConsegnaEstere company={azienda} rows={rows} importabili={importabili} aggiorna={setRows} blocca={v=>{impegna?.(v);setProgress(v?"Controllo revisione…":"")}}/>}
      <nav aria-label="Gruppi del lotto" className="flex flex-wrap gap-2">
       {(["",...gruppi.slice(0,2)] as const).map(g=><button type="button" className="rounded-md border bg-background px-3 py-2 text-sm aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:border-orange-500/40 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300" key={g} aria-pressed={categoria===g&&!aperti} onClick={()=>{setCategoria(g);setAperti(false);setQuery("");setStato("")}}>{g||"Tutti i file"} · {g?rows.filter(r=>gruppo(r)===g).length:rows.length}</button>)}
      </nav>
      <div className="flex flex-wrap items-center gap-4 text-sm">
       <button type="button" className="font-medium text-primary" aria-pressed={categoria==="Eccezioni"} onClick={()=>{setCategoria("Eccezioni");setAperti(false);setStato("");setQuery("")}}>Eccezioni · {eccezioni.length}</button>
       <button type="button" className="font-medium text-primary" aria-pressed={aperti} onClick={()=>{setAperti(!aperti);setCategoria("");setStato("");setQuery("")}}>{aperti?"Mostra tutto":"Da esaminare"} · {rows.filter(r=>!importabili.has(r)&&!r.revisione).length}</button>
       <button type="button" disabled={!visible.length} className="underline" onClick={()=>scarica(new Blob([esportaRiesame(visible,gruppo)],{type:"text/csv;charset=utf-8"}),"riesame-estere.csv")}>Esporta selezione CSV ({visible.length})</button>
       <small>«Salva lotto» conserva una copia locale per 24 ore. La revisione non crea fatture.</small>
      </div>
    </div>}
    {verifica&&coppie.length>0&&(!categoria||categoria===gruppi[0])&&!aperti&&<fieldset disabled={!!progress} className="space-y-2">
      <legend>Drutex · {coppie.length} coppie in euro</legend>
      <p>Verifica il fornitore e il destinatario su tutti gli originali. Gli allegati delle nuove fatture saranno condivisi con gli operatori abilitati della demo locale. Conserva gli originali. Il filtro non limita il lotto.</p>
      {coerente?<p className="font-medium">{sede.fornitore} · {sede.indirizzo}, {sede.cap} {sede.comune} · PL</p>:
       <p role="alert">Intestazione incompleta o discordante. Controlla la partita IVA e separa i PDF con sedi diverse prima di importare.</p>}
      <label>Partita IVA polacca del fornitore <input className="border rounded p-2" value={piva} onChange={e=>{setPiva(e.target.value.trim().toUpperCase());setEsiti({});setConfermato(false)}}/></label>
      <button type="button" className="underline ml-2" disabled={!coerente||!/^(PL)?[0-9]{10}$/.test(piva)} onClick={()=>void importa(false)}>Verifica nel registro locale</button>
      {Object.keys(esiti).length>0&&<p>{Object.entries(Object.values(esiti).reduce<Record<string,number>>((a,e)=>({...a,[e.stato]:(a[e.stato]??0)+1}),{})).map(([k,v])=>k+" · "+v).join(" / ")}</p>}
      {nuove.length>0&&<div><label><input type="checkbox" checked={confermato} onChange={e=>setConfermato(e.target.checked)}/> Ho verificato tutte le nuove fatture e le controparti</label>
      <button type="button" className="ml-2 rounded bg-primary text-primary-foreground p-2 disabled:opacity-50" disabled={!confermato} onClick={()=>void importa(true)}>Importa {nuove.length} ricevute</button></div>}
      {!!ids.length&&<button type="button" className="underline" onClick={()=>apri?.(ids)}>Apri {ids.length} ricevute per le bozze</button>}
    </fieldset>}
    </div>
    <p role="status" className="my-3 text-sm font-medium">{progress||error||focus&&"Controlla il documento e conferma i dati"||(rows.length?visible.length+" di "+rows.length+" file · "+coppie.length+" coppie riconosciute":"Nessun file selezionato")}</p>
    {!focus&&!!candidati.length&&<div className="flex flex-wrap gap-3 items-center border rounded-lg bg-background p-3 text-sm">
      <label><input type="checkbox" disabled={!!progress} checked={tutti} onChange={()=>seleziona(tutti?new Set():new Set(candidati.map(r=>numeri.get(r)!)))}/> Seleziona da esaminare ({candidati.length})</label>
      {!!selezione.length&&<><b>{selezione.length} selezionati</b>
      {["Richiedi chiarimenti","Conserva come allegato","Escludi dalla lavorazione"].map(x=><button type="button" className="text-primary" disabled={!!progress} key={x} onClick={()=>decisione(x)}>{x}</button>)}
      <small>Solo revisione locale · nessuna comunicazione</small></>}
    </div>}
    {!focus&&<div aria-hidden="true" className="estere-colonne gap-3 px-3 py-2 text-xs font-semibold text-muted-foreground">
      <span>Originale</span><span>Dati estratti</span><span>Verifica e azioni</span>
    </div>}
    {!focus&&!!confronto.length&&<section aria-label="Confronto originali" className="rounded-xl border bg-background p-4">
     <button type="button" className="float-right text-primary" onClick={()=>confronta([])}>Chiudi confronto</button>
     <h3 className="font-semibold">Confronto originali</h3>
     <div className="grid gap-3 md:grid-cols-2">{confronto.map(i=>{const x=rows[i];if(!x)return null;
       return <div key={i} className="min-w-0 break-words"><b>#{i+1} · {x.cedente?.fornitore||x.nome}</b>
       <p>{x.numero} · {x.data} · {x.importo} {x.valuta}</p>
       <small>{rows[confronto[0]].hash===x.hash&&i!==confronto[0]?"Copia identica":x.stato}</small>
       {x.file&&x.tipo==="pdf"&&<AnteprimaLotto key={x.hash} file={x.file}/>}</div>
     })}</div></section>}
    {focus&&<div className="flex items-center justify-between border rounded-lg bg-background p-3">
      <button type="button" disabled={!!progress} onClick={()=>esamina()}>← Torna al lotto</button>
      <button type="button" disabled={!!progress||posizione<=0} onClick={()=>{if(window.confirm("Tornare al file precedente? Le modifiche non confermate andranno perse."))esamina(visible[posizione-1])}}>← Precedente</button>
      <span>{posizione>=0?("Documento "+(posizione+1)+" di "+visible.length):"Documento"} · #{rows.indexOf(focus)+1}</span>
      <button type="button" disabled={!!progress||visible.indexOf(focus)<0||visible.indexOf(focus)===visible.length-1} onClick={()=>{if(window.confirm("Passare al prossimo file? Le modifiche non confermate andranno perse."))esamina(visible[visible.indexOf(focus)+1])}}>Successivo →</button>
    </div>}
    {(focus?[focus]:visible).map(r=><article key={r.hash+":"+rows.indexOf(r)} className={"grid gap-3 border-b py-3 md:grid-cols-3 text-sm "+(focus===r?"estere-focus":"estere-riga")}>
      <div className="break-all">{!focus&&candidati.includes(r)&&<input type="checkbox" disabled={!!progress} aria-label={"Seleziona file "+(numeri.get(r)!+1)} checked={scelti.has(numeri.get(r)!)} onChange={e=>{const prossimi=new Set(scelti);if(e.target.checked)prossimi.add(numeri.get(r)!);else prossimi.delete(numeri.get(r)!);seleziona(prossimi)}}/>} #{numeri.get(r)!+1} · {r.nome}
        {focus&&<h3 className="font-semibold mt-2">1 · Originale</h3>}
        {focus&&r.file&&["jpg","jpeg","png"].includes(r.tipo)&&<FotoOriginale file={r.file}/>}
        {focus&&r.tipo==="xml"&&r.file&&<TestoOriginale file={r.file}/>}
        {focus&&!r.file&&<p>Originale non disponibile. Ricarica il file per verificarlo.</p>}
        {r.file&&r.tipo==="pdf"&&<>
          <button type="button" className="block mt-2 text-primary underline" aria-expanded={preview===r.file}
           onClick={()=>setPreview(preview===r.file?undefined:r.file)}>{preview===r.file?"Chiudi anteprima":"Anteprima PDF"}</button>
          {preview===r.file&&<AnteprimaLotto file={r.file}/>}
        </>}
      </div>
      <div>{focus&&<><h3 className="font-semibold">2 · Controlla i dati riconosciuti</h3>
      <dl className="dati-letti">{[["Numero",r.numero],["Data",r.data],["Importo",r.importo.replace(".",",")],["Valuta",r.valuta]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||"Da verificare"}</dd></div>)}</dl></>}{proposte.has(r)&&<p className="font-semibold text-primary">XML abbinato · {proposte.get(r)?.numero} · {proposte.get(r)?.cedente?.fornitore}</p>}{r.cedente&&<p className="font-semibold">{r.cedente.fornitore} · {r.cedente.paese}</p>}
      {r.scadenza&&<p>Scadenza proposta · {r.scadenza}</p>}{!focus&&<>{r.gruppo} {r.numero}<br/>{r.data} {r.importo.replace(".",",")} {r.valuta}</>}{r.ocr&&<details><summary>Testo OCR locale da controllare</summary><pre className="whitespace-pre-wrap break-words">{r.ocr}</pre></details>}<DettagliEstere r={r} salva={simulazione=>setRows(old=>old.map(x=>x===r?{...x,simulazione}:x))}/></div>
      <div>{focus?<h3 className="font-semibold">3 · Verifica prima della bozza</h3>:eccezioni.includes(r)&&<button type="button" disabled={!!progress} className="block text-primary underline" onClick={()=>esamina(r)}>Rivedi originale e dati</button>}<strong>{r.stato}</strong>
      {!focus&&r.collegati.length>0&&<button type="button" className="ml-2 text-primary underline" onClick={()=>{confronta([rows.indexOf(r),r.collegati[0]-1]);requestAnimationFrame(()=>document.querySelector('[aria-label="Confronto originali"]')?.scrollIntoView({block:"center"}))}}>Confronta con #{r.collegati[0]}</button>} {esiti[r.hash]?.stato}
      {r.numero.toUpperCase().split(" | ").filter(n=>riscontri[n]).map(n=><p key={n}>Numero {n} presente nel registro · {riscontri[n]} da verificare</p>)}{r.collegati.map(n=><button type="button" className="ml-2 underline text-primary" key={n}
        onClick={()=>{esamina();setCategoria("");setAperti(false);setStato("");setQuery("#"+n)}}>Vedi #{n}</button>)}
      {registrate[r.hash]?<button type="button" className="block text-primary" onClick={()=>apri?.([registrate[r.hash]])}>Apri ricevuta per la bozza</button>:!focus&&!importabili.has(r)&&<label className="mt-2 block text-sm">Revisione
       <select disabled={!!progress} className="mt-1 block w-full" value={r.revisione??""} onChange={e=>{
         const revisione=e.target.value;
         setRows(old=>old.map(x=>x===r?{...x,revisione}:x));if(revisione==="Verificata per inserimento manuale")setAperti(false);
       }}>
        <option value="">Da esaminare</option>
        {gruppo(r)===gruppi[1]&&<option>Verificata per inserimento manuale</option>}
        <option>Richiedi chiarimenti</option><option>Conserva come allegato</option><option>Escludi dalla lavorazione</option>
       </select>
      </label>}
      {azienda&&eccezioni.includes(r)&&!registrate[r.hash]&&!r.revisione&&(
       r.tipo!=="pdf"||!r.file||r.stato==="PDF multiplo"||r.stato==="Possibile proforma"||gruppo(r)===gruppi[3]||r.stato==="Copia identica"||r.stato==="Pagamento fallito"||r.stato.startsWith("Rettifica")||r.stato==="Coppia da verificare"||!!proposte.get(r)?.revisione||r.stato==="File illeggibile"||r.stato==="Foto o scansione · verifica originale"||r.stato.startsWith("OCR")||!!riscontri[(proposte.get(r)?.numero||r.numero).toUpperCase()]||!registroOk?
        <small className="block mt-2">Verifica o separa il documento prima di importarlo. Puoi conservarlo come allegato o chiedere chiarimenti.</small>:
       r.valuta&&r.valuta!=="EUR"?<small className="block mt-2">Conferma valuta e trattamento con il commercialista. Il saldo simulato non è l’imponibile.</small>:
       <><button type="button" className="mt-2 text-primary underline" disabled={!!progress} onClick={()=>esamina(focus===r?undefined:r)}>{guida===rows.indexOf(r)?"Chiudi procedura":"Verifica e prepara bozza"}</button>
       {guida===rows.indexOf(r)&&<GuidaEccezione xml={proposte.get(r)} company={azienda} r={r} blocca={v=>{impegna?.(v);setProgress(v?"Conferma in corso…":"")}} fine={id=>{
         const xml=proposte.get(r);
         setRegistrate(old=>({...old,[r.hash]:id,...(xml?{[xml.hash]:id}:{})}));setRows(old=>old.map(x=>x===r||x===xml?{...x,revisione:"Ricevuta registrata"}:x));esamina();aggiorna?.();
       }}/>}</>)}
      {!registrate[r.hash]&&registroOk&&registraPdf&&r.file&&gruppo(r)===gruppi[1]&&r.revisione==="Verificata per inserimento manuale"&&
       <PdfServizioEstero r={r} registra={registraPdf} impegna={v=>{impegna?.(v);setProgress(v?"Registrazione PDF…":"")}} fine={id=>{
         setRegistrate(old=>({...old,[r.hash]:id}));setRows(old=>old.map(x=>x===r?{...x,revisione:"Ricevuta registrata"}:x));aggiorna?.();
       }}/>}
      </div>
    </article>)}
  </section>
}

function TestoOriginale({file}:{file:Blob}){
 const [testo,setTesto]=useState("Apertura XML…");
 useEffect(()=>{
   let attivo=true;
   file.text().then(t=>{if(attivo)setTesto(t)},()=>{if(attivo)setTesto("XML non leggibile")});
   return ()=>{attivo=false};
 },[file]);
 return <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-all">{testo}</pre>;
}

function FotoOriginale({file}:{file:Blob}){
 const image=useRef<HTMLImageElement>(null);
 const [errore,setErrore]=useState(false);
 useEffect(()=>{
   const src=URL.createObjectURL(file);
   if(image.current)image.current.src=src;
   return ()=>URL.revokeObjectURL(src);
 },[file]);
 return errore?<p role="alert">Foto non leggibile. Controlla il file originale.</p>:<img ref={image} alt="Originale fotografato" className="max-h-[55vh] w-full object-contain" onError={()=>setErrore(true)}/>;
}
