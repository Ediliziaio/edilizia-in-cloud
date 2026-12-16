import {useState} from "react";
import {renderCasaReale,svgFotoCasaReale,riepilogoPosaCasaReale,posaCasaReale} from "./casaTettoReale";
import foto from "./esempi/ortofoto-pdok.jpg";

export function StimaDelft({piano}:{piano:typeof posaCasaReale}){
 const [vista,setVista]=useState(1);
 const q=riepilogoPosaCasaReale(piano), max=Math.max(...q.mesi.map(m=>m.kwh));
 const auto=Math.round(q.produzione*.55);
 const numero=(v:number)=>v.toLocaleString("it-IT");
 return <section className="mx-auto mb-6 max-w-6xl">
  <style>{`.fv-delft-image svg{width:100%;height:auto}.fv-delft-chart{background:#0d9488}@media(min-width:900px){.fv-delft-grid{display:grid;grid-template-columns:1fr 1.08fr;gap:18px}}`}</style>
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div><p className="text-xs font-bold uppercase tracking-widest text-teal-700">Fotovoltaico · simulazione locale</p>
    <h1 className="mt-1 text-2xl font-bold">Oranje Plantage 55, Delft</h1>
    <p className="text-sm text-slate-600">Paesi Bassi · Falda sud-est, azimut 138° · Inclinazione 50,9°</p></div>
    <div className="flex gap-1 rounded-xl border bg-white p-1">{["Foto originale","Con pannelli","Modello 3D"].map((label,i)=><button key={label} aria-pressed={i===vista} className="rounded-lg px-3 py-2 text-sm font-medium aria-pressed:bg-slate-900 aria-pressed:text-white" onClick={()=>setVista(i)}>{label}</button>)}</div>
  </div>
  <div className="fv-delft-grid">
    <figure className="overflow-hidden rounded-2xl border bg-white">
      <div className="grid aspect-square place-items-center bg-slate-50 fv-delft-image" dangerouslySetInnerHTML={{__html:vista===2?renderCasaReale(piano):svgFotoCasaReale(foto,vista===1,piano)}}/>
      <figcaption className="p-3 text-xs text-slate-600">Ortofoto © Beeldmateriaal / PDOK · Geometria © 3DBAG, TU Delft e 3DGI · CC BY 4.0</figcaption>
    </figure>
    <div className="space-y-3">
      <div className="rounded-2xl bg-slate-900 p-5 text-white">
        <p className="text-sm text-teal-200">Produzione annua stimata</p>
        <strong className="text-4xl">{numero(q.produzione)} <span className="text-xl">kWh</span></strong>
        <p className="mt-2 text-sm">{q.moduli} moduli × 450 Wp · {numero(q.kwp)} kWp · {numero(974.23)} kWh/kWp all’anno</p>
      </div>
      <div className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">Produzione mensile <span className="text-xs font-normal text-slate-500">kWh stimati</span></h2>
        <div className="mt-4 flex items-end gap-1">{q.mesi.map((m,i)=><div key={i} className="flex-1 text-center text-[11px] tabular-nums">{Math.round(m.kwh)}<div className="fv-delft-chart mx-auto my-1 w-3/4 rounded-t bg-teal-600" style={{height:92*m.kwh/max}}/>{'Gen Feb Mar Apr Mag Giu Lug Ago Set Ott Nov Dic'.split(' ')[i]}</div>)}</div>
      </div>
      <div className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">Quanta energia useresti in casa?</h2>
        <p className="my-2 text-sm text-slate-600">Esempio con 3.500 kWh di consumi annui e il 55% della produzione utilizzata sul posto.</p>
        <div className="flex h-2 overflow-hidden rounded-full bg-slate-200"><div className="bg-teal-600" style={{width:auto/35+'%'}}/></div>
        <div className="mt-2 flex justify-between text-xs"><b className="text-teal-700">Dal tetto {numero(auto)} kWh</b><span>Dalla rete {numero(3500-auto)} kWh</span></div>
        <p className="mt-3 text-sm">Copertura dei consumi <b>{Math.round(auto/35)}%</b> · Energia ceduta <b>{numero(q.produzione-auto)} kWh</b></p>
      </div>
      <p className="px-2 text-xs leading-relaxed text-slate-600">PVGIS 5.3 · SARAH3, 2005–2023. Perdite del 14% già incluse. Le ombre vicine e gli ostacoli richiedono un sopralluogo. Consumi e prezzi sono esempi.</p>
    </div>
  </div>
  <div className="mt-4 flex gap-3"><a className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white" href="#posa">Modifica la posa</a><a href="#pagine-pdf" className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold">Vedi il preventivo</a></div>
 </section>
}
