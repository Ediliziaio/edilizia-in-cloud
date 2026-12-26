import { CAMPI_DIMENSIONAMENTO, CAMPI_INVOLUCRO_DIMENSIONAMENTO, type CampoDimensionamento } from "../../../shared/planimetrie/dimensionamentoCasaCampi";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AIUTI_CALCOLI, campoFacoltativo, DOMANDE_CALCOLI, rispostaInParole } from "@/lib/planimetrie/calcoliInParole";
import { calcolaDimensionamentoCasa, FONTI_DIMENSIONAMENTO, verificaDatiDimensionamentoCasa,
  type ChiaveDimensionamento, type DatiDimensionamentoCasa } from "../../../shared/planimetrie/dimensionamentoCasa";

const etichette = { incompleto:"Dati da completare",calcolato:"Calcolo pronto",da_rivedere:"Valori o scelte da rivedere" };
/** Il bordo dei campi che mancano ancora: si vede cosa scrivere senza leggere un elenco di nomi. */
const DA_SCRIVERE="border-orange-400";
const numero=(n:number)=>n.toLocaleString("it-IT",{maximumFractionDigits:3});

/** Un numero dentro un campo si legge come lo si scrive: con la virgola. */
const scritto=(v:unknown)=>v===undefined||v===null?"":String(v).replace(".",",");
export function DimensionamentoCasaDialog({ dati, solaLettura=false, firmaAttuale, geometria, onChiudi, onSalva }: {
  dati?:DatiDimensionamentoCasa; solaLettura?:boolean; firmaAttuale?:string;
  geometria?:{superficieMq?:number;volumeM3?:number;pannelli?:number}; onChiudi:()=>void;
  onSalva:(d:DatiDimensionamentoCasa)=>Promise<void>;
}) {
  const [bozza,setBozza]=useState<DatiDimensionamentoCasa>(()=>structuredClone(dati??{
    schema:1,fonte:"",aggiornatoIl:new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"}),termico:{metodo:"specifico"},
  }));
  const [testi,setTesti]=useState<Record<string,string>>({});
  const [errore,setErrore]=useState("");const [salvando,setSalvando]=useState(false);const invio=useRef(false);const campoFonte=useRef<HTMLInputElement>(null);
  const sezioni=useMemo(()=>calcolaDimensionamentoCasa(bozza),[bozza]);
  const scaduto=!!dati?.firmaModello&&!!firmaAttuale&&dati.firmaModello!==firmaAttuale;
  const cambia=(sezione:ChiaveDimensionamento,campo:string,valore:unknown)=>setBozza(prima=>({
    ...prima,[sezione]:{...(prima[sezione]??{}),...(sezione==="termico"&&!prima.termico?{metodo:"specifico"}:{}),[campo]:valore},
  }));
  const campoNumero=(sezione:ChiaveDimensionamento,c:CampoDimensionamento)=>{
    const id=sezione+"/"+c.campo, valore=(bozza[sezione] as unknown as Record<string,unknown>|undefined)?.[c.campo];
    const aiuto=AIUTI_CALCOLI[id], idAiuto="calcolo-"+id.replace("/","-");
    return <div key={id}><label className="block text-xs">{c.nome}<Input inputMode="decimal" value={testi[id]??scritto(valore)}
      className={valore===undefined&&!campoFacoltativo(c)?DA_SCRIVERE:undefined} aria-describedby={aiuto?idAiuto:undefined}
      onChange={e=>{const testo=e.target.value;setTesti(p=>({...p,[id]:testo}));cambia(sezione,c.campo,testo.trim()===""?undefined:Number(testo.replace(",",".")));}}/></label>
      {aiuto&&<p id={idAiuto} className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{aiuto}</p>}</div>;
  };
  async function salva(){
    if(solaLettura||invio.current)return;
    const valore={...bozza,fonte:bozza.fonte.trim(),aggiornatoIl:new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"}),firmaModello:firmaAttuale??bozza.firmaModello};
    const problemi=verificaDatiDimensionamentoCasa(valore);
    if(problemi.length){setErrore(problemi[0]);if(!valore.fonte)campoFonte.current?.focus();return;}
    if(sezioni.some(s=>s.problemi.some(p=>p.startsWith("Valore non valido")))){setErrore("Correggi i valori non validi prima di salvare. I campi ancora vuoti possono restare da completare.");return;}
    invio.current=true;setSalvando(true);setErrore("");
    try{await onSalva(valore);onChiudi();}catch(e){setErrore(e instanceof Error?e.message:"Salvataggio non riuscito.");}
    finally{invio.current=false;setSalvando(false);}
  }
  return <Dialog open onOpenChange={aperto=>{if(!aperto&&!invio.current)onChiudi();}}><DialogContent className="max-w-4xl">
    <DialogHeader><DialogTitle>Calcoli impianti della casa</DialogTitle>
      <DialogDescription>Apri la domanda che ti serve e scrivi i dati che hai: la risposta compare subito. Sono calcoli di massima, da far confermare al tecnico dell’impianto.</DialogDescription></DialogHeader>
    <fieldset disabled={solaLettura||salvando} className="max-h-[65dvh] space-y-4 overflow-y-auto pr-1">
      {scaduto&&<p role="alert" className="rounded border border-orange-400 p-2 text-sm">Il modello è cambiato dall’ultimo salvataggio. Ricontrolla superfici, carichi e dati collegati prima di salvare nuovamente.</p>}
      {sezioni.map(s=>{const risposta=rispostaInParole(s);return <details key={s.id} open={s.id==="termico"?true:undefined} className="rounded border p-3">
        <summary className="cursor-pointer text-sm font-semibold">{s.nome} · {etichette[s.stato]}
          <span className="block pl-4 font-normal text-muted-foreground">{risposta??DOMANDE_CALCOLI[s.id].domanda}</span></summary>
        <div className="my-2 space-y-1">
          {!risposta&&<p className="text-xs text-muted-foreground">{DOMANDE_CALCOLI[s.id].dati}</p>}
          {s.problemi.map(p=><p className="text-xs font-medium text-orange-800" role="alert" key={p}>{p}</p>)}
        </div>
        {s.id==="termico"&&<label className="mb-2 block text-xs">Metodo del carico termico<select className="mt-1 block h-9 rounded border bg-background px-2" value={bozza.termico?.metodo??"specifico"} onChange={e=>cambia("termico","metodo",e.target.value)}><option value="specifico">Carico specifico dichiarato</option><option value="involucro">Superfici e trasmittanze dell’involucro</option></select></label>}
        {s.id==="elettrico"&&<label className="mb-2 block text-xs">Fasi della linea<select className={"mt-1 block h-9 rounded border bg-background px-2 "+(bozza.elettrico?.fasi===undefined?DA_SCRIVERE:"")} value={bozza.elettrico?.fasi??""} onChange={e=>cambia("elettrico","fasi",e.target.value?Number(e.target.value):undefined)}><option value="">Da indicare</option><option value="1">Monofase</option><option value="3">Trifase equilibrata</option></select></label>}
        <div className="grid gap-3 sm:grid-cols-2">{(s.id==="termico"&&bozza.termico?.metodo==="involucro"?CAMPI_INVOLUCRO_DIMENSIONAMENTO:CAMPI_DIMENSIONAMENTO[s.id]).map(c=>campoNumero(s.id,c))}</div>
        {s.id==="termico"&&bozza.termico?.metodo==="involucro"&&<div className="mt-3 space-y-2">
          {(bozza.termico.superfici??[]).map((sf,i)=><fieldset className="grid gap-2 rounded border p-2 sm:grid-cols-3" key={i}>
            <label className="text-xs">Nome superficie {i+1}<Input value={sf.nome} onChange={e=>cambia("termico","superfici",bozza.termico!.superfici!.map((x,j)=>j===i?{...x,nome:e.target.value}:x))}/></label>
            {(["superficieMq","trasmittanzaWmqK"] as const).map(k=><label key={k} className="text-xs">{k==="superficieMq"?"Superficie (m²)":"Trasmittanza (W/m²K)"}<Input inputMode="decimal" aria-label={(k==="superficieMq"?"Superficie disperdente ":"Trasmittanza ")+(i+1)} value={testi["superficie/"+i+"/"+k]??scritto(sf[k])} onChange={e=>{const testo=e.target.value;setTesti(t=>({...t,["superficie/"+i+"/"+k]:testo}));cambia("termico","superfici",bozza.termico!.superfici!.map((x,j)=>j===i?{...x,[k]:testo.trim()?Number(testo.replace(",",".")):undefined}:x));}}/></label>)}
            <Button size="sm" variant="ghost" onClick={()=>{cambia("termico","superfici",bozza.termico!.superfici!.filter((_,j)=>i!==j));setTesti(t=>Object.fromEntries(Object.entries(t).filter(([k])=>!k.startsWith("superficie/"))));}}>Rimuovi superficie {i+1}</Button>
          </fieldset>)}
          <Button size="sm" variant="outline" onClick={()=>cambia("termico","superfici",[...(bozza.termico?.superfici??[]),{nome:"Superficie "+((bozza.termico?.superfici?.length??0)+1)}])}>Aggiungi superficie disperdente</Button>
        </div>}
        {s.id==="termico"&&bozza.termico?.metodo!=="involucro"&&geometria?.superficieMq!==undefined&&<Button className="mt-2" size="sm" variant="outline" onClick={()=>{cambia("termico","superficieMq",geometria.superficieMq);setTesti(t=>({...t,"termico/superficieMq":scritto(geometria.superficieMq)}));}}>Usa superficie del disegno · {numero(geometria.superficieMq)} m²</Button>}
        {s.id==="raffrescamento"&&geometria?.superficieMq!==undefined&&<Button className="mt-2" size="sm" variant="outline" onClick={()=>{cambia("raffrescamento","superficieMq",geometria.superficieMq);setTesti(t=>({...t,"raffrescamento/superficieMq":scritto(geometria.superficieMq)}));}}>Usa superficie raffrescata del disegno · {numero(geometria.superficieMq)} m²</Button>}
        {s.id==="aria"&&geometria?.volumeM3!==undefined&&<Button className="mt-2" size="sm" variant="outline" onClick={()=>{cambia("aria","volumeM3",geometria.volumeM3);setTesti(t=>({...t,"aria/volumeM3":scritto(geometria.volumeM3)}));}}>Usa volume del disegno · {numero(geometria.volumeM3)} m³</Button>}
        {s.id==="fotovoltaico"&&geometria?.pannelli!==undefined&&<Button className="mt-2" size="sm" variant="outline" onClick={()=>{cambia("fotovoltaico","moduliDisponibili",geometria.pannelli);setTesti(t=>({...t,"fotovoltaico/moduliDisponibili":String(geometria.pannelli)}));}}>Usa moduli del tetto · {geometria.pannelli}</Button>}
        {!!s.risultati.length&&<dl className="mt-3 grid gap-1 rounded bg-muted p-2 text-sm">{s.risultati.map(r=><div className="flex justify-between gap-2" key={r.nome}><dt>{r.nome}</dt><dd className="font-medium">{numero(r.valore)} {r.unita}</dd></div>)}</dl>}
        {!!s.mancanti.length&&<p className="mt-2 text-xs text-muted-foreground">{s.mancanti.length>3?"Mancano ancora "+s.mancanti.length+" dati: sono i campi col bordo giallo.":(s.mancanti.length===1?"Manca ancora: ":"Mancano ancora: ")+s.mancanti.join(" · ")}</p>}
        <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Come si calcola</summary><p className="mt-1">{s.criterio}</p></details>
      </details>;})}
      <label className="block text-sm">Fonte dei dati e ipotesi<Input ref={campoFonte} maxLength={500} value={bozza.fonte} onChange={e=>setBozza(p=>({...p,fonte:e.target.value}))} placeholder="Es. rilievo del tecnico e schede del generatore/inverter"/></label>
      <details className="text-xs"><summary>Formule e fonti tecniche</summary><ul>{FONTI_DIMENSIONAMENTO.map(f=><li key={f.url}><a className="underline" href={f.url} target="_blank" rel="noreferrer">{f.nome}</a></li>)}</ul></details>
    </fieldset>
    {errore&&<p role="alert" className="text-sm text-destructive">{errore}</p>}
    <DialogFooter><Button variant="outline" disabled={salvando} onClick={onChiudi}>Chiudi</Button>{!solaLettura&&<Button disabled={salvando} onClick={()=>void salva()}>{salvando?"Salvataggio…":"Salva dati di calcolo"}</Button>}</DialogFooter>
  </DialogContent></Dialog>;
}
