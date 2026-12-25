import {ConsuntivoSviluppo} from "../piano/ConsuntivoSviluppo";
import {useState} from "react";
import {useChiusuraGenerale} from "@/hooks/useCommesseGenerali";
import {operazioneChiusa, type RiepilogoGenerale} from "@/lib/orders/commesseGenerali";
import {useUnitaGenerale} from "@/hooks/useGeneraleUnita";
import {inAffitto} from "@/lib/orders/generali/affitti";
import {euro} from "../piano/formato";

export function EsitoVendite({r,modifica}:{r:RiepilogoGenerale;modifica:boolean}){
  const chiusura=useChiusuraGenerale(r.generale.id);
  const [conferma,setConferma]=useState(false);
  const {data:elenco}=useUnitaGenerale(r.generale.id);
  const affittate=new Set((elenco?.unita??[]).filter(inAffitto).map(u=>u.orderId));
  const attive=r.figlie.filter(f=>!f.divisa);
  if(!attive.length) return null;
  const chiusa=operazioneChiusa(r);
  const rogiti=attive.filter(f=>f.statoVendita==="rogitata");
  const visibile=r.permessi.importi && rogiti.every(f=>f.residuoUnita!=null);
  const aperti=rogiti.filter(f=>f.residuoUnita!=null && Math.abs(f.residuoUnita)>=0.005);
  const completo=rogiti.length===attive.length && visibile && !aperti.length;
  // Quante sono libere, prenotate o rogitate lo dice già la riga degli stati: qui solo rogiti e chiusura.
  if(!chiusa && !rogiti.length) return null;
  return <section className="generale-panel mb-3 px-4 py-2.5 text-[13px]">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <strong className="text-[color:var(--blu,inherit)]">{chiusa?"Operazione chiusa":"Avanzamento vendite"}</strong>
      <span>Rogitate <b>{rogiti.length}</b> su {attive.length}</span>
      {affittate.size>0 && <span>In affitto <b>{affittate.size}</b></span>}
      {visibile && <span>Da incassare sui rogiti <b>{euro(rogiti.reduce((s,f)=>s+Math.max(0,f.residuoUnita??0),0))}</b></span>}
      {modifica && r.permessi.margini && r.permessi.costi && completo && !chiusa && !conferma &&
        <button type="button" className="rounded bg-gradient-to-br from-orange-500 to-eic-amber px-3 py-2 text-white" onClick={()=>setConferma(true)}>Verifica chiusura</button>}
    </div>
    {visibile && aperti.length>0 && <p className="mt-2">Saldi da verificare · {aperti.map(f=>f.nome).join(", ")}</p>}
    {modifica && r.permessi.margini && r.permessi.costi && completo && !chiusa && conferma && <div className="mt-3 border-t pt-3">
      <ConsuntivoSviluppo r={r} verifica />
      <p>Tutte le unità risultano rogitate e saldate. Controlla anche costi e fatture. Chiudendo, la stima finale usa solo gli importi registrati. Puoi riaprire dal piano economico.</p>
      <button type="button" className="mr-3 underline" disabled={chiusura.isPending} onClick={()=>setConferma(false)}>Annulla</button>
      <button type="button" className="rounded bg-gradient-to-br from-orange-500 to-eic-amber px-3 py-2 text-white" disabled={chiusura.isPending} onClick={()=>chiusura.mutate(true,{onSuccess:()=>setConferma(false)})}>Conferma chiusura</button>
      {chiusura.isError && <p role="alert">Chiusura non riuscita. Ricarica e verifica lo stato.</p>}
    </div>}
  </section>
}
