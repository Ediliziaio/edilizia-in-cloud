import {operativa} from "@/hooks/useModalitaProgrammazione";
import {creaTurno} from "@/lib/programmazione/turniMeteo";
import type {Intervento} from "@/lib/programmazione/giornata";
import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Dialog,DialogContent,DialogTitle,DialogDescription,DialogFooter} from "@/components/ui/dialog";
import {avvisi,nuovoId,spostaGiorno,type Giornata} from "@/lib/programmazione/giornata";
import {dataCivileValida} from "@/lib/programmazione/assegnazioni";
import {etichettaProblema,fermaIlSalvataggio,type AnteprimaGiornate,type NomeDi,type OpzioniSalvaGiornate} from "@/lib/programmazione/salvataggi";
import {togliImpedimenti,type FuoriDallaCopia} from "@/lib/programmazione/copie";
import {ElencoFuori} from "./ChiRestaFuori";

export function SpostaLavori(p:{
  g:Giornata; versione:number; verso:string; iniziali:string[];
  risorse:(i:Intervento)=>string;
  nuova?:Intervento;
  previsioni?:Map<string,string>;
  meteoData?:(i:Intervento,data:string)=>string;
  verifica:(giorni:Giornata[])=>Promise<AnteprimaGiornate>;
  salva:(giorni:Giornata[],o:OpzioniSalvaGiornate)=>Promise<unknown>;
  nomeDi?:NomeDi;
  chiudi:(dest?:string)=>void;
}){
 const nomeDi:NomeDi=id=>p.nomeDi?.(id);
 const [notte,turno]=useState(!!p.nuova);
 const [da,dalle]=useState(p.nuova?.inizio??"22:00");
 const [a,alle]=useState(p.nuova?.fine??"06:00");
 const [ids,seleziona]=useState(p.nuova?[p.nuova.id]:p.iniziali);
 const elenco=p.nuova?[p.nuova]:p.g.interventi;
 const [data,cambia]=useState(p.verso);
 const [errore,segnala]=useState("");
 const [attesa,attendi]=useState(false);
 const [bozza,mostra]=useState<{giorni:Giornata[];opzioni:OpzioniSalvaGiornate;avvisi:string[];fuori:FuoriDallaCopia[]}>();
 const validi=elenco.filter(i=>ids.includes(i.id));
 const valida=dataCivileValida(data)&&data!==p.g.giorno&&!!validi.length&&(!notte||(!!da&&!!a&&a<da&&a!=="00:00"&&validi.length===1));
 async function procedi(){
   if(attesa||!valida)return;
   attendi(true);segnala("");
   try{
     if(bozza){
       await p.salva(bozza.giorni,bozza.opzioni);
       p.chiudi(data);
       return;
     }
     if(notte && await operativa<boolean>("programmazione_supporta_mezzanotte",{})!==true)throw Error("Aggiorna il servizio prima di salvare turni notturni.");
     const base=await p.verifica([{giorno:data,interventi:[]}]);
     const arrivo=base.precedenti?.[data];
     if(!arrivo || !Array.isArray(arrivo.interventi)) throw Error("Giornata di arrivo non verificabile.");
     const giorni=notte?creaTurno(p.g,{...arrivo,parziale:base.versioni[data]===0||arrivo.parziale},validi[0],da,a,!!p.nuova):[
       {...p.g,interventi:p.g.interventi.filter(i=>!ids.includes(i.id))},
       {...arrivo,giorno:data,parziale:base.versioni[data]===0||arrivo.parziale,interventi:[...arrivo.interventi,...validi.map(i=>({...i,id:nuovoId()}))]}
     ];
     // Solo se riguarda ciò che si sposta, e se gli orari lo dicono davvero: un doppio che lì c'era già non dipende da qui.
     const cerano=new Set(arrivo.interventi.map(i=>i.id));
     if(avvisi(giorni[1],new Set()).some(a=>a.tipo==="doppio_mezzo"&&!a.presunto&&a.interventi.some(id=>!cerano.has(id))))throw Error("Un mezzo è già impegnato nella fascia scelta. Cambia giorno o mezzo.");
     const esito=await p.verifica(giorni);
     if(esito.versioni[data]!==base.versioni[data]||esito.versioni[p.g.giorno]!==p.versione)throw Error("Una giornata è cambiata. Ricarica prima di spostare.");
     // Chi quel giorno è assente resta a casa e il lavoro si sposta lo stesso: si dice qui sotto, prima di confermare.
     // Un turno a cavallo della mezzanotte è uno solo: se qualcuno manca in una delle due date, decide chi programma.
     const resto=notte?{giornate:giorni,fuori:[],restano:esito.problemi.filter(fermaIlSalvataggio)}:togliImpedimenti(giorni,{[p.g.giorno]:p.g,[data]:arrivo},esito.problemi,{soloAssenti:true});
     if(resto.restano.length)throw Error([...new Set(resto.restano.map(x=>etichettaProblema(x,nomeDi)))].join(" · "));
     mostra({giorni:resto.giornate,opzioni:{versioni:esito.versioni,richiesta:crypto.randomUUID()},avvisi:esito.problemi.filter(x=>!x.bloccante).map(x=>etichettaProblema(x,nomeDi)),fuori:resto.fuori});
   }catch(e){segnala((e as Error).message||"Controlla la connessione e riprova.");}
   finally{attendi(false);}
 }
 return <Dialog open onOpenChange={v=>{if(!v&&!attesa)p.chiudi()}}>
   <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
     <DialogTitle>{notte?"Turno notturno":p.previsioni?"Rinvio per meteo":"Sposta lavori"}</DialogTitle>
     <DialogDescription>{notte?"La stessa squadra e gli stessi mezzi saranno programmati su due date.":p.previsioni?"Verifica quali lavori sono all’aperto. Il meteo è indicativo e nessun lavoro viene spostato senza conferma.":"Squadre, orari, mezzi e istruzioni seguono il lavoro. Gli appunti privati restano nella data originale."}</DialogDescription>
     <fieldset disabled={attesa||!!bozza} className="min-w-0 space-y-2">
       {!p.nuova&&!p.previsioni&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notte} onChange={e=>{turno(e.target.checked);seleziona([]);cambia(e.target.checked?spostaGiorno(p.g.giorno,1):p.verso);segnala("")}}/>Turno a cavallo della mezzanotte</label>}
       {notte&&bozza?<div className="grid grid-cols-2 gap-2 rounded-lg bg-orange-50 p-3 text-sm text-orange-950">
          {bozza.giorni.map((g,k)=><div key={g.giorno}><span className="text-xs">{g.giorno.split("-").reverse().join("/")}</span>
            <strong className="block text-base tabular-nums">{k?"00:00 – "+a:da+" – 24:00"}</strong></div>)}
        </div>:notte?<div className="grid grid-cols-2 gap-3 rounded-lg bg-orange-50 p-3 text-sm">
          <label>{p.g.giorno.split("-").reverse().join("/")}<input type="time" aria-label="Inizio turno" className="my-1 block w-full rounded border p-1" value={da} onChange={e=>{dalle(e.target.value);segnala("")}}/>fino alle 24:00</label>
          <label>{data.split("-").reverse().join("/")}<input type="time" aria-label="Fine turno" className="my-1 block w-full rounded border p-1" value={a} onChange={e=>{alle(e.target.value);segnala("")}}/>dalle 00:00</label>
          {(!a||!da||a>=da||a==="00:00")&&<p className="col-span-2">Controlla la fine del turno del giorno successivo.</p>}
        </div>:<label className="flex items-center justify-between gap-2 text-sm">Nuova data
        <input aria-label="Nuova data" className="min-w-0 rounded-lg border p-2" type="date" value={data} onChange={e=>{cambia(e.target.value);segnala("")}}/>
       </label>}
       {p.previsioni&&validi.length>0&&<div className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
         <strong>Previsioni per la nuova data</strong>
         {validi.map(i=><p key={i.id}>{i.titolo} · {p.meteoData?.(i,data)||"Previsioni non disponibili"}</p>)}
       </div>}
       {bozza?validi.map(i=><div key={i.id} className="rounded-lg border p-3 text-sm">
         <strong>{i.titolo}</strong>
         <p className="mt-1 break-words text-slate-600">{p.risorse({...i,persone:i.persone.filter(id=>!bozza.fuori.some(f=>f.personaId===id))})||"Nessuna risorsa assegnata"}</p>
         {!notte&&i.inizio&&<p>{i.inizio} {i.fine?"– "+i.fine:""}</p>}
       </div>):elenco.map(i=><label key={i.id} className="flex items-center gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-orange-300 has-[:checked]:bg-orange-50">
         <input type={notte?"radio":"checkbox"} name="schede" className="accent-orange-600" checked={ids.includes(i.id)} onChange={e=>{seleziona(notte?[i.id]:e.target.checked?[...ids,i.id]:ids.filter(k=>k!==i.id));segnala("")}}/>
         <span className="min-w-0 break-words"><b>{i.titolo}</b>{p.previsioni?.has(i.id)&&<span className="ml-2 text-orange-800">{p.previsioni.get(i.id)}</span>}<br/>{notte?(p.nuova?"Nuova scheda":"Sostituisci fascia "+(i.inizio||"giornaliera")+(i.fine?" – "+i.fine:"")):(i.inizio||"Giornata")+(i.fine?" – "+i.fine:"")} · Persone {i.persone.length} · Mezzi {i.mezzi.length}</span>
       </label>)}
     </fieldset>
     {bozza&&!!bozza.fuori.length&&<div className="space-y-1 text-sm"><p className="font-medium">Chi non si sposta</p><ElencoFuori fuori={bozza.fuori} nomeDi={nomeDi}/></div>}
     {bozza&&<div className="rounded-lg bg-slate-50 p-3 text-sm">
       {bozza.giorni.map(g=><p key={g.giorno}>{g.giorno.split("-").reverse().join("/")} · Lavori in bozza <strong>{g.interventi.length}</strong></p>)}
       {bozza.avvisi.map((a,k)=><p key={k} className="text-orange-800">{a}</p>)}
       <p className="mt-2">Controlla e pubblica separatamente le giornate modificate.</p>
     </div>}
     {errore&&<p role="alert" className="text-sm text-red-700">{errore}</p>}
     <DialogFooter className="max-sm:flex-wrap">
       <Button variant="outline" disabled={attesa} onClick={()=>{if(bozza){mostra(undefined);segnala("")}else p.chiudi()}}>{bozza?"Indietro":"Annulla"}</Button>
       <Button className="whitespace-normal" disabled={!valida||attesa} onClick={()=>void procedi()}>{attesa?"Attendi…":bozza?(notte?"Salva il turno su due giorni":"Conferma spostamento"):"Verifica disponibilità"}</Button>
     </DialogFooter>
   </DialogContent>
 </Dialog>
}
