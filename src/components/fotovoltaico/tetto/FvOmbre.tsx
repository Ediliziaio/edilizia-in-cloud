import {useMemo,useState} from "react";
import type {DisegnoCommercialeFv} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import {pannelliDalDisegnoReale,sagomeOstacoliEdificio,type EdificioReale,type P3} from "./tettoReale";
import {soleItalia,calcolaOmbre} from "./ombreDinamiche";
const punti=(v:P3[])=>v.map(p=>p.x+","+-p.y).join(" ");
export function FvOmbre({piano,edificio}:{piano:DisegnoCommercialeFv;edificio:EdificioReale}){
 const [data,setData]=useState("2026-12-21"),[ora,setOra]=useState(600),[quote,setQuote]=useState<Record<string,number>>({});
 const pos=piano.mappa!.origine;
 const moduli=useMemo(()=>pannelliDalDisegnoReale(edificio,piano),[edificio,piano]);
 const ostacoli=useMemo(()=>sagomeOstacoliEdificio(edificio,piano).map(o=>({...o,altezza:quote[o.id]??(piano.ostacoli.find(t=>t.id===o.id)?.tipo==="impianto"?2:0)})),[edificio,piano,quote]);
 const sole=soleItalia(data,ora,pos.lat,pos.lng);
 const valori=useMemo(()=>calcolaOmbre(edificio,moduli,ostacoli,sole),[edificio,moduli,ostacoli,sole.x,sole.y,sole.z]);
 const falde=edificio.facce.filter(f=>f.tipo==="RoofSurface"),vs=falde.flatMap(f=>f.anelli[0]),xs=vs.map(p=>p.x),ys=vs.map(p=>-p.y);
 const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y;
 const oraTesto=String(Math.floor(ora/60)).padStart(2,"0")+":"+String(ora%60).padStart(2,"0");
 return <section className="rounded-xl border bg-white p-4 text-slate-800">
 <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Ombre sui pannelli</h3><span className="text-sm">{valori?valori.filter(n=>n>0).length+" su "+moduli.length+" in ombra":"Sole sotto l’orizzonte"}</span></div>
 <div className="my-3 grid gap-4 md:grid-cols-[1fr_260px]">
 <div className="rounded-xl bg-slate-100 p-3">
 <svg className="h-80 w-full" viewBox={[x-.4,y-.4,w+.8,h+.8].join(" ")} aria-label="Ombra per modulo, nord in alto">
 {falde.map(f=><polygon key={f.id} points={punti(f.anelli[0])} fill="#dbe4eb" stroke="#94a3b8" strokeWidth=".04"/>)}
 {moduli.map((m,i)=>{const n=valori?.[i];return <g key={i}><polygon points={punti(m.vertici)} stroke="white" strokeWidth=".035" fill={n==null?"#64748b":n===0?"#047857":n<50?"#b45309":"#9f1239"}/><text x={m.centro.x} y={-m.centro.y} fontSize=".24" textAnchor="middle" dominantBaseline="middle" fill="white">{n==null?"—":n+"%"}</text><title>Modulo {i+1} · {n==null?"Notte":n+"% in ombra"}</title></g>})}
 {ostacoli.map((o,i)=><g key={o.id}><polygon points={punti(o.vertici)} fill="#334155"/><text x={o.vertici.reduce((a,p)=>a+p.x/4,0)} y={-o.vertici.reduce((a,p)=>a+p.y/4,0)} textAnchor="middle" fontSize=".28" fill="white">{i+1}</text></g>)}
 </svg><div className="flex flex-wrap justify-center gap-4 text-xs font-medium"><span className="text-emerald-800">Pieno sole</span><span className="text-orange-800">Ombra &lt; 50%</span><span className="text-rose-800">Ombra ≥ 50%</span><span>↑ Nord</span></div></div>
 <div className="space-y-4 text-sm">
 <label className="block">Data<input type="date" className="mt-1 block w-full rounded-lg border p-2" value={data} onChange={e=>{if(e.target.value&&Number.isFinite(e.target.valueAsNumber))setData(e.target.value)}}/></label>
 <label className="block">Ora italiana · <b>{oraTesto}</b><input className="mt-2 w-full accent-emerald-700" type="range" min="0" max="1430" step="10" value={ora} onChange={e=>setOra(+e.target.value)}/></label>
 <p>Altezza del sole · {Math.round(Math.asin(sole.z)*180/Math.PI)}°</p>
 {ostacoli.map((o,i)=><label className="block" key={o.id}>Ostacolo {i+1} · {o.altezza.toFixed(1)} m<input className="w-full accent-emerald-700" type="range" min="0" max="10" step=".1" value={o.altezza} onChange={e=>setQuote({...quote,[o.id]:+e.target.value})}/></label>)}
 <p className="text-xs text-slate-600">Altezze ipotizzate sopra la falda. Solo per questa simulazione.</p></div></div>
 <p className="text-xs text-slate-600">Percentuale di superficie senza sole diretto all’ora scelta. Considera solo la geometria disegnata. Edifici vicini e alberi non rilevati sono esclusi. La stima annua del preventivo resta invariata.</p>
 </section>
}
