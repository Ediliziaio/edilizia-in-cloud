import { UniformSelect } from "@/components/ui/uniform-select";
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {formatCurrency} from '@/lib/formatters';
import {categorieCosto,dettaglioRisorse,numeroCosto,soldi,type RisorsaCosto,type VoceAnalisi} from '@/lib/preventivi/analisiCosti';

/** Bozza esplicita: nessun costo è salvato durante l'inserimento dei dati. */
export default function CompletaRisorseCostiSilvio({voce,risorse,onSave,onClose,superata=false}:{voce:VoceAnalisi;risorse:RisorsaCosto[];onSave:(r:RisorsaCosto[])=>Promise<void>;onClose:()=>void;superata?:boolean}){
 const [draft,setDraft]=useState(()=>structuredClone(risorse)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const dettaglio=dettaglioRisorse(draft,voce.quantita);
 const missing=dettaglio.righe.filter(r=>r.importo===null).length;
 const changed=JSON.stringify(draft)!==JSON.stringify(risorse);
 const invalid=draft.some(r=>[r.prezzo,...(r.base==='percentuale'?[]:[r.quantita,r.fattore])].some(v=>v.trim()&&numeroCosto(v)===null));
 function patch(id:string,values:Partial<RisorsaCosto>){setDraft(old=>old.map(r=>r.id===id?{...r,...values,stima:undefined,fonte:'Costo inserito manualmente · composizione verificata dall’utente'}:r));}
 async function save(){if(busy||superata||invalid||!changed)return;setBusy(true);setError('');try{await onSave(draft);}catch(e){setError(e instanceof Error?e.message:'Costi non salvati.');}finally{setBusy(false);}}
 return <section aria-label="Completa risorse della lavorazione" className="space-y-3 rounded-xl border border-blue-100 bg-slate-50 p-3">
  <div><h4 className="text-sm font-semibold">{voce.descrizione.split('\n')[0]}</h4><p className="mt-1 text-xs text-slate-500">Inserisci i costi interni al netto IVA. Le quantità della lavorazione e i prezzi di vendita restano invariati.</p></div>
  <div className="max-h-[34dvh] space-y-2 overflow-auto overscroll-contain">{draft.map((r,i)=><fieldset key={r.id} disabled={busy||superata} className="rounded-lg border border-slate-200 bg-white p-3">
   <legend className="max-w-full px-1 text-xs font-medium">{r.nome} <span className="text-slate-500">· {categorieCosto[r.tipo]}</span></legend>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
    {r.base!=='percentuale'&&<><label className="space-y-1 text-xs text-slate-600">{r.tipo==='manodopera'?'Ore per persona':'Quantità'}<Input className="h-8 bg-white text-sm" inputMode="decimal" maxLength={32} aria-label={`Quantità risorsa ${i+1}`} value={r.quantita} onChange={e=>patch(r.id,{quantita:e.target.value})}/></label><label className="space-y-1 text-xs text-slate-600">Unità<Input className="h-8 bg-white text-sm" maxLength={32} aria-label={`Unità risorsa ${i+1}`} placeholder={r.tipo==='manodopera'?'h':'kg, cad, m…'} value={r.unita} onChange={e=>patch(r.id,{unita:e.target.value})}/></label></>}
    <label className="space-y-1 text-xs text-slate-600">{r.base==='percentuale'?'Percentuale':'Costo unitario €'}<Input className="h-8 bg-white text-sm" inputMode="decimal" maxLength={32} aria-label={`Costo risorsa ${i+1}`} value={r.prezzo} onChange={e=>patch(r.id,{prezzo:e.target.value})}/></label>
   </div>
   <details className="mt-2 text-xs text-slate-500"><summary className="cursor-pointer">Base di calcolo{r.base==='unitaria'?` · per ${voce.unita}`:r.base==='percentuale'?' · percentuale':' · intera lavorazione'}{r.fattore!=='1'?` · fattore ${r.fattore}`:''}</summary><div className="mt-2 flex flex-wrap items-end gap-3">
    <label className="grid gap-1">Applica quantità e costo<UniformSelect aria-label={`Base risorsa ${i+1}`} className="h-8 rounded-md border bg-white px-2" value={r.base} onChange={e=>patch(r.id,{base:e.target.value as RisorsaCosto['base']})}><option value="totale">All’intera lavorazione</option><option value="unitaria">A ogni {voce.unita||'unità di lavoro'}</option>{r.base==='percentuale'&&<option value="percentuale">% dei costi diretti</option>}</UniformSelect></label>
    {r.base!=='percentuale'&&<label className="grid w-24 gap-1">{r.tipo==='manodopera'?'Persone':'Fattore'}<Input className="h-8 bg-white" inputMode="decimal" maxLength={32} aria-label={`Fattore risorsa ${i+1}`} value={r.fattore} onChange={e=>patch(r.id,{fattore:e.target.value})}/></label>}
   </div></details>
  </fieldset>)}</div>
  <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><p>Costo risorse {dettaglio.incompleto?'parziale':'totale'}: <strong className="tabular-nums">{missing===draft.length?'—':formatCurrency(soldi(dettaglio.costo))}</strong>{missing>0&&<span className="ml-2 text-amber-800">{missing} da completare</span>}</p><span className="text-slate-500">Costi comuni calcolati nel riepilogo</span></div>
  {invalid&&<p role="alert" className="text-xs text-red-700">Usa numeri positivi o zero; lascia vuoti i dati che non conosci.</p>}
  {superata&&<p role="alert" className="text-xs text-amber-800">I dati sono cambiati. Chiudi e riapri le risorse aggiornate prima di salvare.</p>}
  {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
  <div className="flex justify-end gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={onClose}>Annulla</Button><Button size="sm" disabled={busy||superata||invalid||!changed} onClick={()=>void save()}>{busy?'Salvataggio…':'Salva costi'}</Button></div>
 </section>;
}
