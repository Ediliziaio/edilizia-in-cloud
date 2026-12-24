import { useState } from "react";
import { AlertTriangle, Pencil, ChevronDown, Clock3 } from "lucide-react";
import type { leggiAppunti, RigaAppunti } from "@/lib/programmazione/letturaAppunti";

type Fascia = NonNullable<RigaAppunti["fascia"]>;
type Props = {
  esito: ReturnType<typeof leggiAppunti>;
  inAttesa: boolean;
  seleziona: (riga:RigaAppunti)=>void;
  aggiorna?: (originale:Fascia, testo:string)=>void;
};

function Orario({fascia, salva, chiudi}: {
  fascia:Fascia;
  salva:(testo:string)=>void;
  chiudi:()=>void;
}) {
  const [inizio, da] = useState(fascia.inizio);
  const [fine, a] = useState(fascia.fine);
  const valido = inizio && fine && inizio < fine;
  return <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-2 ring-1 ring-orange-200"
    onKeyDown={e=>{
      if(e.key==="Escape"){e.stopPropagation();chiudi();}
    }}>
    <label>Inizio <input type="time" value={inizio} onChange={e=>da(e.target.value)} className="rounded border p-1.5 text-sm" /></label>
    <label>Fine <input type="time" value={fine} onChange={e=>a(e.target.value)} className="rounded border p-1.5 text-sm" /></label>
    <button type="button" disabled={!valido || (inizio===fascia.inizio && fine===fascia.fine)}
      className="rounded-md bg-orange-500 px-3 py-2 font-medium text-white hover:bg-orange-600 disabled:opacity-40"
      onClick={()=>salva(inizio+"–"+fine)}>Aggiorna appunti</button>
    <button type="button" className="p-2" onClick={chiudi}>Annulla</button>
    {!valido && <span role="alert" className="text-red-700">La fine deve essere successiva all’inizio.</span>}
  </div>;
}

export function LetturaAppunti({esito, inAttesa, seleziona, aggiorna}:Props) {
  const [tutte,mostra] = useState(false);
  const [aperto,apri] = useState(true);
  const [modifica,cambia] = useState<RigaAppunti | null>(null);
  const altre = esito.avvisi.filter(a=>!a.includes(" · Sovrapposizione con "));
  const righe = esito.righe.map((r,k)=>({r,k})).filter(({k})=>tutte || k<3 || esito.conflitti.some(c=>c.riga===k));
  return <section aria-label="Anteprima dagli appunti" aria-busy={inAttesa} className="overflow-hidden rounded-xl border border-slate-200 text-xs">
    <button type="button" aria-expanded={aperto} onClick={()=>apri(!aperto)}
      className="flex w-full flex-wrap items-center gap-2 bg-slate-50 px-3 py-2 text-slate-800">
      <strong>Anteprima dagli appunti</strong>
      {esito.righe.length>0 && <span className="text-slate-500">{esito.righe.length} {esito.righe.length===1?"riga":"righe"}</span>}
      <span className="ml-auto text-slate-600">{inAttesa ? "Aggiornamento…" : esito.conflitti.length
        ? <span className="font-semibold text-orange-800">{esito.conflitti.length} {esito.conflitti.length===1?"conflitto":"conflitti"}</span>
        : "Da confermare"}</span>
      <ChevronDown size={14} className={aperto?"rotate-180":""}/>
    </button>
    {aperto && <fieldset disabled={inAttesa} className="max-h-72 min-w-0 divide-y overflow-auto disabled:opacity-60">
      {righe.map(({r,k})=>{
        const problemi=esito.conflitti.filter(c=>c.riga===k);
        const fascia=r.fascia;
        return <div key={k} className="space-y-2 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={r.da<0} title="Vai al testo" onClick={()=>seleziona(r)}
              className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-left hover:underline">
              {r.orario && <span className="inline-flex items-center gap-1 font-medium tabular-nums text-slate-700"><Clock3 size={13}/>{r.orario}</span>}
              <span className="break-words font-semibold text-emerald-900">{r.titolo}</span>
              {r.persone.map((n,j)=><span key={"p"+j} className="rounded bg-sky-50 px-1.5 py-1 text-sky-950">{n}</span>)}
              {r.mezzi.map((n,j)=><span key={"m"+j} className="rounded bg-orange-50 px-1.5 py-1 text-orange-950">{n}</span>)}
            </button>
            {fascia && aggiorna && <button type="button" aria-label={"Modifica orario "+r.titolo}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 font-medium text-blue-800 hover:bg-blue-50"
              onClick={()=>cambia(modifica===r?null:r)}><Pencil size={12}/>Orario</button>}
          </div>
          {problemi.map((c,i)=><div key={i} role="status" className="flex items-start gap-2 rounded-lg bg-orange-50 px-2 py-2 text-orange-950">
            <AlertTriangle size={15} className="shrink-0 text-orange-700"/>
            <span><strong>{c.risorse}</strong> · Sovrapposizione con {c.altro} dalle <strong>{c.da}</strong> alle <strong>{c.a}</strong></span>
          </div>)}
          {fascia && aggiorna && modifica===r && !inAttesa && <Orario fascia={fascia} chiudi={()=>cambia(null)}
            salva={t=>{aggiorna(fascia,t);cambia(null);}}/>}
        </div>;
      })}
      {(tutte || righe.length<esito.righe.length) && <button type="button" className="p-2 font-medium underline" onClick={()=>mostra(!tutte)}>{tutte?"Mostra meno":"Mostra tutte le righe"}</button>}
      {altre.length>0 && <ul aria-live="polite" className="space-y-1 bg-orange-50 p-2 text-orange-950">
        {altre.map(a=><li key={a}>{a}</li>)}
      </ul>}
    </fieldset>}
  </section>;
}
