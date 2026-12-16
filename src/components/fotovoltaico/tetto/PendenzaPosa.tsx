import type {DisegnoCommercialeFv} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import {profiloFalda} from "../../../../supabase/functions/_shared/fvProfiloFalda";

export function PendenzaPosa({piano,modificabile,salva}:{piano:DisegnoCommercialeFv;modificabile:boolean;salva:(v:DisegnoCommercialeFv)=>void}){
  if(piano.mappa || piano.rilievo || piano.industriale) return null;
  const {doppia}=profiloFalda(piano);
  const angolo=piano.schema3d?.pendenza ?? 20;
  const invertita=piano.schema3d?.invertita ?? false;
  const aggiorna=(pendenza:number,verso=invertita)=>{
    if(!modificabile || !Number.isFinite(pendenza) || pendenza<0 || pendenza>75) return;
    salva({...piano,schema3d:{...piano.schema3d,altezza:piano.schema3d?.altezza??8,pendenza,invertita:verso}});
  };
  const t=angolo*Math.PI/180;
  const r=Math.min((doppia?48:96)/Math.cos(t),37/Math.max(.001,Math.sin(t)));
  const x=r*Math.cos(t)*(doppia?1:.5), h=r*Math.sin(t);
  const basso=invertita?44-h:44, alto=invertita?44:44-h;
  const profilo=doppia ? [[56-x,basso],[56,alto],[56+x,basso]] : [[56-x,basso],[56+x,alto]];
  return <section className="fv-angle" aria-label="Inclinazione della falda">
    <div>
      <svg width="112" height="54" viewBox="0 0 112 54" role="img" aria-label={"Profilo laterale a "+angolo+" gradi"}>
        <polygon points={[[56-x,51],...profilo,[56+x,51]].join(" ")} fill="#e1ebe9"/>
        <polyline points={profilo.join(" ")} stroke="#637584" strokeWidth="2" fill="none"/>
        <polyline points={profilo.join(" ")} transform="translate(0,-4)" stroke="#0f766e" strokeWidth="3" fill="none"/>
      </svg>
      <div className="min-w-40 flex-1"><strong>Inclinazione del tetto</strong>
        <p style={{color:"#475569",marginTop:3}}>I pannelli seguono la falda. La rotazione in pianta resta invariata.</p>
      </div>
      <label><input aria-label="Pendenza schema 3D" type="number" min={0} max={75} className="w-16 rounded border p-1.5" value={angolo} disabled={!modificabile}
        onChange={e=>aggiorna(e.target.valueAsNumber)}/> °</label>
    </div>
    <div>
      <button type="button" disabled={!modificabile} aria-pressed={angolo===0} onClick={()=>aggiorna(0)}>Piano</button>
      <input aria-label="Inclinazione in gradi" type="range" min={0} max={75} step={1} value={angolo} disabled={!modificabile} onChange={e=>aggiorna(e.target.valueAsNumber)}/>
      {[false,true].map(v=><button type="button" key={String(v)} aria-pressed={angolo>0&&invertita===v}
        disabled={!modificabile} onClick={()=>aggiorna(angolo||20,v)}>
        {doppia ? (v?"Verso l’interno":"Verso l’esterno") : (v?"Scende verso il basso":"Scende verso l’alto")}
      </button>)}
    </div>
  </section>;
}
