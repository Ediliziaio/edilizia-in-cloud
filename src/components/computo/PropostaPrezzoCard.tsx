import {useState} from 'react';
import type {QuoteChatReference} from '../../../supabase/functions/_shared/quoteConversation';
import {caratteristichePrezzo,titoloPropostaPrezzo} from '@/lib/computo/riscontroPrezzo';
import {formatEuro} from '@/lib/computo/computoStrutturato';

export default function PropostaPrezzoCard({reference:r,issues,chosen,stale,onSelect}:{reference:QuoteChatReference;issues:string[];chosen:boolean;stale:boolean;onSelect:()=>void}){
 const [open,setOpen]=useState(false),facts=caratteristichePrezzo(r.description);
 return <article className={`overflow-hidden rounded-xl border ${chosen?'border-blue-700 bg-blue-50':'border-slate-200 bg-white'}`}>
  <div className="p-3.5"><div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="text-[11px] font-medium text-slate-500">{r.code} · {r.sourceName}</p><h4 className="mt-1 text-sm font-semibold leading-snug text-slate-900">{titoloPropostaPrezzo(r.description)}</h4></div><strong className="shrink-0 text-base tabular-nums">{r.price==null?'—':formatEuro(r.price)} <span className="text-xs font-normal text-slate-500">€/{r.unit||'—'}</span></strong></div>
   {!!facts.length&&<ul aria-label="Caratteristiche della tariffa" className="mt-2 flex flex-wrap gap-1.5">{facts.map(f=><li key={f} className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700">{f}</li>)}</ul>}
   <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><button type="button" aria-expanded={open} className="rounded text-xs font-medium text-blue-900 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400" onClick={()=>setOpen(!open)}>{open?'Nascondi dettagli':'Descrizione e differenze'}</button>{issues.length?<span className="rounded-md bg-allerta-50 px-2 py-1 text-[11px] font-medium text-allerta-800">Da chiarire</span>:<button type="button" aria-label={`Scegli ${r.code} · ${r.sourceName}`} aria-pressed={chosen} disabled={stale} onClick={onSelect} className={`rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-40 ${chosen?'bg-blue-950 text-white':'border border-blue-200 text-blue-950 hover:bg-blue-50'}`}>{chosen?'Scelto':'Scegli prezzo'}</button>}</div>
  </div>
  {open&&<div className="space-y-3 border-t border-slate-100 bg-slate-50/60 p-3.5">{!!issues.length&&<div><p className="text-xs font-semibold text-allerta-900">Differenze da risolvere</p><ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-allerta-800">{issues.map(s=><li key={s}>{s}</li>)}</ul></div>}<div><p className="mb-1 text-[11px] font-medium text-slate-500">Testo originale della tariffa</p><p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-600">{r.description}</p></div></div>}
 </article>;
}
