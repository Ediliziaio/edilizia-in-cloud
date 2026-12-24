import {useState} from "react";
import {Button} from "@/components/ui/button";
import {leggiProgramma, type useBozzaGiornata} from "@/hooks/useProgrammazioneGiornata";
import {settimanaDi, verificaSettimana, type PianoTurni} from "@/lib/programmazione/settimanaSquadra";
import {etichettaProblema} from "@/lib/programmazione/salvataggi";

type Props={
  dati: ReturnType<typeof useBozzaGiornata>;
  data:string;
  piano:Omit<PianoTurni,"date">;
  nomi:string[];
  lavorativo:(giorno:string)=>boolean;
  completata:()=>void;
};
export function SettimanaSquadra({dati,data,piano,nomi,lavorativo,completata}:Props) {
  const [date,seleziona]=useState<string[]>([]);
  const [bozza,mostra]=useState<Awaited<ReturnType<typeof verificaSettimana>>>();
  const [turni,imposta]=useState<Record<string,string[]>>({});
  const membri=(g:string)=>turni[g]??piano.persone;
  const [errore,segnala]=useState("");
  const [busy,attendi]=useState(false);
  const settimana=settimanaDi(data);
  const validi=settimana.filter(lavorativo);
  async function esegui(){
    if(!dati.companyId||busy||!date.length||date.some(g=>!validi.includes(g)))return;
    attendi(true);
    segnala("");
    try {
      if(!bozza){
        const id=dati.companyId;
        mostra(await verificaSettimana({...piano,date,turni},async g=>{
          const r=await leggiProgramma(id,g);
          if(r.error)throw r.error;
          return r.data;
        },dati.verificaAltriGiorni));
      }else if(!bozza.problemi.some(p=>p.bloccante)){
        await dati.salvaAltriGiorni(bozza.giornate,{versioni:bozza.versioni});
        completata();
      }
    }catch(e){
      mostra(undefined);
      segnala(e instanceof Error?e.message:"Salvataggio non confermato. Aggiorna Programmazione e verifica le giornate.");
    }finally{attendi(false)}
  }
  return <details className="rounded border p-3">
    <summary className="cursor-pointer font-medium">Programma la settimana</summary>
    <p className="my-2">{nomi.join(", ")} · {piano.inizio} – {piano.fine}</p>
    <fieldset disabled={busy} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {settimana.map(g=><label key={g} className="rounded border p-2 has-[:checked]:bg-blue-50 has-[:disabled]:opacity-50">
          <input type="checkbox" className="mr-1" disabled={!validi.includes(g)} checked={date.includes(g)}
            onChange={e=>{mostra(undefined);segnala("");seleziona(e.target.checked?[...date,g].sort():date.filter(x=>x!==g))}}/>
          {new Date(g+"T12:00:00Z").toLocaleDateString("it-IT",{weekday:"short",day:"numeric",month:"short"})}
        </label>)}
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={()=>{mostra(undefined);seleziona(validi);segnala("")}}>Tutti i lavorativi</Button>
      {date.length>0 && piano.persone.length>1 && <div className="overflow-auto">
        <table className="w-full text-center text-sm">
          <caption className="text-left">Seleziona chi lavora ogni giorno</caption>
          <thead><tr><th scope="col" className="text-left">Squadra</th>{date.map(g=><th key={g} scope="col">{g.slice(8)}/{g.slice(5,7)}</th>)}</tr></thead>
          <tbody>{piano.persone.map((id,i)=><tr key={id} className="border-t">
            <th scope="row" className="text-left font-normal">{nomi[i]}</th>
            {date.map(g=><td key={g}><label className="inline-block cursor-pointer p-2">
              <input aria-label={nomi[i]+" "+g} type="checkbox" checked={membri(g).includes(id)}
                onChange={e=>{imposta({...turni,[g]:e.target.checked?[...membri(g),id]:membri(g).filter(x=>x!==id)});mostra(undefined);segnala("")}}/>
            </label></td>)}
          </tr>)}</tbody>
        </table>
        {date.some(g=>!membri(g).length) && <p role="alert">Seleziona almeno una persona per ogni giornata oppure rimuovi il giorno.</p>}
      </div>}
      {bozza && <div role="status">
        <p>{date.length} {date.length===1?"giorno":"giorni"} · {date.reduce((tot,g)=>tot+membri(g).length,0)} presenze. I turni esistenti restano invariati.</p>
        {bozza.problemi.map((p,i)=><p key={i} className={p.bloccante?"text-destructive":"text-amber-800"}>{etichettaProblema(p,id=>nomi[piano.persone.indexOf(id)])}</p>)}
      </div>}
      {errore && <p role="alert">{errore}</p>}
      <Button type="button" size="sm" disabled={!date.length||date.some(g=>!validi.includes(g)||!membri(g).length)||bozza?.problemi.some(p=>p.bloccante)}
        onClick={()=>void esegui()}>{busy?"Attendi…":bozza?"Conferma turni in bozza":"Verifica disponibilità"}</Button>
    </fieldset>
  </details>;
}
