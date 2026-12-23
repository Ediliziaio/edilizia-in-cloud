import {useState} from "react";
import {type DisegnoCommercialeFv, type ModuloPosatoFv, posizioneModuloValida, normalizzaRotazioneModulo, piantaCapovolta} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import {angoloBordo, provaRotazione} from "./geometriaRotazione";

export function RotazionePosa({piano,modulo,salva,mostra}:{
  piano:DisegnoCommercialeFv; modulo:ModuloPosatoFv; salva:(v:DisegnoCommercialeFv)=>void;
  mostra:(v:DisegnoCommercialeFv|null)=>void;
}){
  const [gruppo,setGruppo]=useState(false);
  const [delta,setDelta]=useState(0);
  const [errore,setErrore]=useState("");
  const falda=piano.falde.find(f=>f.id===modulo.faldaId);
  const numero=piano.pannelli.filter(p=>p.faldaId===modulo.faldaId).length;
  const base=modulo.rotazione??0;
  function prova(gradi:number,tutti=gruppo){
    const d=Math.round((normalizzaRotazioneModulo(gradi+180)-180)*10)/10;
    setDelta(d);
    const r=provaRotazione(piano,modulo.id,d,tutti);
    mostra(d && r ? r.proposta : null);
    setErrore(!d ? "" : !r ? "Rotazione non disponibile per questo gruppo." : r.errori.length ? "Posa non valida. Controlla bordi, ostacoli e distanza tra pannelli." : "");
  }
  return <div className="fv-angle" role="group" aria-label="Rotazione in pianta">
    <div><strong>Rotazione in pianta</strong>
      <button type="button" aria-pressed={!gruppo} onClick={()=>{setGruppo(false);prova(0,false)}}>Singolo</button>
      {numero>1 && <button type="button" aria-pressed={gruppo} onClick={()=>{setGruppo(true);prova(0,true)}}>Falda · {numero}</button>}
      <output>{Number(normalizzaRotazioneModulo(base+delta).toFixed(1))}°</output>
      <span title={piantaCapovolta(piano)?"I gradi crescono in senso antiorario":"I gradi crescono in senso orario"} aria-hidden>{piantaCapovolta(piano)?"↺":"↻"}</span>
    </div>
    <div>
      <button type="button" onClick={()=>prova(delta-1)}>−1°</button>
      <label>di <input type="number" min="-180" max="179.9" step="0.1" aria-label="Regola angolo in pianta" value={delta} onChange={e=>prova(Number(e.target.value))}/> °</label>
      <button type="button" onClick={()=>prova(delta+1)}>+1°</button>
      {falda && <button type="button" title="Usa il lato più lungo della falda" onClick={()=>prova(angoloBordo(falda)-base)}>Allinea al bordo</button>}
      <button type="button" onClick={()=>prova(-base)}>0°</button>
      {delta!==0 && <button type="button" onClick={()=>prova(0)}>Annulla</button>}
      <button type="button" disabled={!delta||!!errore} className="fv-apply-angle" onClick={()=>{
        const r=provaRotazione(piano,modulo.id,delta,gruppo);
        if(r&&!r.errori.length){mostra(null);salva(r.proposta);setDelta(0)}
      }}>Applica angolo</button>
    </div>
    {gruppo && <div>
      <span>Sposta il gruppo di 5 cm</span>
      {([["←","sinistra",-1,0],["↑","alto",0,-1],["↓","basso",0,1],["→","destra",1,0]] as const).map(([freccia,nome,x,y])=>
        <button type="button" key={nome} aria-label={"Sposta gruppo verso "+nome} disabled={!!delta} onClick={()=>{
          const gruppo=piano.pannelli.filter(p=>p.faldaId===modulo.faldaId);
          if(gruppo.some(p=>p.supporto)){setErrore("Sposta i moduli con supporti dalla configurazione industriale.");return;}
          const proposta={...piano,pannelli:piano.pannelli.map(p=>p.faldaId!==modulo.faldaId?p:{...p,x:p.x+x*.05,y:p.y+(piantaCapovolta(piano)?-y:y)*.05})};
          if(proposta.pannelli.some(p=>p.faldaId===modulo.faldaId&&!posizioneModuloValida(proposta,p))){
            setErrore("Spostamento non disponibile. Controlla bordi e ostacoli.");return;
          }
          setErrore("");salva(proposta);
        }}>{freccia}</button>)}
    </div>}
    {errore && <p role="alert">{errore}</p>}
  </div>;
}
