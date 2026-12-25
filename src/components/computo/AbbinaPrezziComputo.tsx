import {leggiPrezziAzienda} from '@/lib/computo/listinoPrezziAzienda';
import {Select,SelectTrigger,SelectValue,SelectContent,SelectItem} from '@/components/ui/select';
import type {ReactNode} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {usePrezzarioFonti} from '@/lib/prezzario/queries';
import {supabase} from '@/integrations/supabase/client';
import {readLocalQuoteCatalogue} from '@/lib/preventivi/quoteLocalCatalogue';
import type {QuoteChatReference} from '../../../supabase/functions/_shared/quoteConversation';
import type {VoceEditor} from '@/lib/computo/editorNativo';
import {applicaAbbinamentiPrezzi,codiciEsattiPrezzi,guidaAbbinamento,problemiAbbinamento,propostaAbbinamento} from '@/lib/computo/abbinaPrezzi';
import {ChevronLeft,ChevronRight,Search,SlidersHorizontal,Sparkles} from 'lucide-react';
import PropostaPrezzoCard from './PropostaPrezzoCard';
function SceltaPrezzi({label,value,onChange,placeholder,items,width}:{label:string;value:string;onChange:(value:string)=>void;placeholder:string;items:{value:string;label:string}[];width:string}) {
 return <div className="space-y-1"><span className="block text-[11px] leading-4 text-slate-500">{label==='Fonte prezzi'?label:label.replace(' prezzi','')}</span><Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} className={`h-9 gap-2 rounded-lg border-slate-200 bg-white px-3 text-xs ${width} shadow-sm transition-colors hover:border-slate-300 focus:ring-2 focus:ring-blue-100 focus:ring-offset-0 [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 [&>svg]:text-slate-400 [&>svg]:opacity-100`}><SelectValue placeholder={placeholder}/></SelectTrigger><SelectContent className="rounded-xl border-slate-200 p-1 shadow-lg" sideOffset={5}>{items.map(item=><SelectItem key={item.value} value={item.value} className="rounded-lg py-2 pl-8 pr-3 text-xs focus:bg-blue-50 focus:text-blue-950">{item.label}</SelectItem>)}</SelectContent></Select></div>;
}
type Result={id:string;refs:QuoteChatReference[];error?:string};
export type SceltaAbbinamentoPrezzi={mode:string;region:string;source:string};
export default function AbbinaPrezziComputo({companyId,voci,onChange,actions,scelta,onScelta,onAskAI,onSearchCatalogue,onEditVoce}:{companyId:string;voci:VoceEditor[];onChange:(v:VoceEditor[])=>void;actions?:ReactNode;onAskAI?:(voce:VoceEditor,refs:QuoteChatReference[])=>void;onEditVoce?:(voce:VoceEditor)=>void;onSearchCatalogue?:(voce:VoceEditor)=>void;scelta?:SceltaAbbinamentoPrezzi;onScelta?:(value:SceltaAbbinamentoPrezzi)=>void}) {
 const fonti=usePrezzarioFonti(!!companyId);const [sceltaLocale,setSceltaLocale]=useState<SceltaAbbinamentoPrezzi>({mode:'regional',region:'',source:''});
 const {mode,region,source}=scelta??sceltaLocale;
 const scegli=(patch:Partial<SceltaAbbinamentoPrezzi>)=>{const next={mode,region,source,...patch};setSceltaLocale(next);onScelta?.(next);};
 const [reviewOpen,setReviewOpen]=useState(false),[active,setActive]=useState(0);
 const [reviewQuery,setReviewQuery]=useState('');
 const [filter,setFilter]=useState<'all'|'unresolved'|'selected'>('all');
 const [results,setResults]=useState<Result[]>([]),[selected,setSelected]=useState<Record<string,string>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(0);
 const request=useRef<AbortController|null>(null),generation=useRef(0),snapshotState=useState<VoceEditor[]>([]);const [snapshot,setSnapshot]=snapshotState;const current=useRef(voci);useLayoutEffect(()=>{current.current=voci;},[voci]);
 const sources=fonti.data??[];const regions=[...new Set(sources.map(f=>f.regione))];
 useEffect(()=>{request.current?.abort();generation.current++;let active=true;void Promise.resolve().then(()=>{if(active){setResults([]);setSelected({});setError('');setBusy(false);}});return()=>{active=false;request.current?.abort();};},[companyId,mode,region,source]);
 const run=async()=>{
  const ctrl=new AbortController();request.current?.abort();request.current=ctrl;const turn=++generation.current;
  const captured=structuredClone(voci);setSnapshot(captured);setBusy(true);setError('');setResults([]);setSelected({});setDone(0);
  const cache=new Map<string,QuoteChatReference[]>(),out:Result[]=[];
  try {
   for(const row of captured) {
    ctrl.signal.throwIfAborted();const key=row.descrizione+'|'+row.unita+'|'+row.tariffa;
    try {
     let refs=cache.get(key);
     if(!refs) {
      if(mode==='regional') {
       refs=[];
       if(row.tariffa.trim()) {
        const {data,error:codeError}=await supabase.from('prezzario_voce' as never).select('id,fonte_id,codice,descrizione,unita_misura,prezzo,fonte:prezzario_fonte!inner(stato)').eq('fonte_id',source).eq('fonte.stato','pubblicato').eq('codice',row.tariffa.trim()).limit(2).abortSignal(AbortSignal.any([ctrl.signal,AbortSignal.timeout(8000)]));
        if(codeError)throw new Error('Ricerca codice non riuscita');
        refs=(data as unknown as Array<{id:string;fonte_id:string;codice:string;descrizione:string;unita_misura:string;prezzo:number}>??[]).filter(r=>r.fonte_id===source).map(r=>({id:r.id,sourceId:source,sourceName:sources.find(f=>f.id===source)?.nome??'Prezzario regionale',edition:String(sources.find(f=>f.id===source)?.anno??''),code:r.codice,description:r.descrizione,unit:r.unita_misura??'',price:r.prezzo==null?null:Number(r.prezzo)}));
       }
       if(!refs.length) {
        const target=propostaAbbinamento(row);
        refs=(await readLocalQuoteCatalogue(source,[],[target],ctrl.signal)).references;

       }
      }
      else {
       refs=await leggiPrezziAzienda(companyId,row,ctrl.signal);
      }
      refs=refs.filter(r=>!problemiAbbinamento(row,r).includes('oggetto elettrico diverso dalla lavorazione richiesta'));
      cache.set(key,refs);
     }
     out.push({id:row.id,refs});
    } catch(e) {if(ctrl.signal.aborted)throw e;out.push({id:row.id,refs:[],error:'Ricerca non riuscita: riprova.'});}
    if(turn===generation.current)setDone(out.length);
   }
   if(turn===generation.current&&!ctrl.signal.aborted){setResults(out);setSelected(codiciEsattiPrezzi(captured,out));setReviewQuery('');setFilter('all');setActive(0);setReviewOpen(true);}
  }catch {if(turn===generation.current)setError('Ricerca interrotta. Nessun prezzo modificato.');}
  finally {if(turn===generation.current)setBusy(false);}
 };
 const stale=results.length>0&&JSON.stringify(snapshot)!==JSON.stringify(voci);
 const picked=new Map(results.flatMap(result=>{const r=result.refs.find(r=>r.id===selected[result.id]);return r?[[result.id,r] as const]:[];}));
 const reviewRows=results.flatMap((result,index)=>{const row=snapshot.find(v=>v.id===result.id);return row?[{result,row,index,valid:result.refs.some(r=>!problemiAbbinamento(row,r).length)}]:[];});
 const unresolved=reviewRows.filter(r=>!r.valid).length;
 const visible=reviewRows.filter(({row,result,valid})=>(filter==='all'||filter==='unresolved'&&!valid||filter==='selected'&&!!selected[result.id])&&`${row.descrizione} ${row.capitolo}`.toLocaleLowerCase('it').includes(reviewQuery.trim().toLocaleLowerCase('it')));
 const shown=visible.find(r=>r.index===active)??visible[0];
 const position=shown?visible.indexOf(shown):-1;
 return <section aria-label="Abbinamento prezzi" className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5 space-y-2 dark:border-border dark:bg-card">
  <div className="flex flex-wrap items-end gap-2 text-xs [&_label]:space-y-1 [&_label]:text-muted-foreground [&_select]:h-9 [&_select]:text-foreground [&_select]:text-xs [&_button]:h-9 [&_button]:whitespace-nowrap">
   {/* Con i comandi del computo accanto: una riga sola, che sul telefono scorre invece di impilarsi. */}
   <div className={actions?"flex items-end gap-2 max-sm:w-full max-sm:overflow-x-auto max-sm:pb-1 max-sm:[&>*]:shrink-0":"contents"}>
   <SceltaPrezzi label="Fonte prezzi" value={mode} onChange={mode=>scegli({mode})} placeholder="Scegli fonte" width={actions?"w-[9.75rem] px-2":"w-40"} items={[{value:'regional',label:'Prezzario regionale'},{value:'company',label:'Il mio listino'}]}/>
   {mode==='regional'&&<><SceltaPrezzi label="Regione prezzi" value={region} onChange={region=>scegli({region,source:''})} placeholder="Scegli regione" width={actions?"w-32":"w-36"} items={regions.map(r=>({value:r,label:r}))}/><SceltaPrezzi label="Edizione prezzi" value={source} onChange={source=>scegli({source})} placeholder="Scegli anno" width={actions?"w-[7.5rem] px-2":"w-32"} items={sources.filter(f=>f.regione===region).map(f=>({value:f.id,label:`${f.anno}${f.versione?` · ${f.versione}`:''}`}))}/></>}
   <button type="button" className="rounded-md border border-input bg-background px-3 py-2 font-medium text-foreground hover:bg-muted disabled:opacity-50" disabled={!companyId||busy||!voci.length||voci.length>100||mode==='regional'&&!source} onClick={()=>void run()}>{busy?`Ricerca ${done}/${voci.length}`:'Abbina prezzi'}</button>
   </div>
   {actions}
   {busy&&<button type="button" onClick={()=>request.current?.abort()}>Interrompi</button>}
  </div>
  {fonti.isError&&mode==='regional'&&<p role="alert">Prezzari non disponibili. <button type="button" onClick={()=>void fonti.refetch()}>Riprova</button></p>}
  {voci.length>100&&<p className="text-xs text-muted-foreground">Abbinamento disponibile fino a 100 voci per documento.</p>}
  {error&&<p role="alert">{error}</p>}
  {!!results.length&&<>
   <div className="flex flex-wrap items-center gap-3 text-xs"><span className="text-slate-500">{results.filter(r=>r.refs.length).length} voci con proposte · {results.filter(r=>r.error).length} ricerche da riprovare</span><button type="button" className="font-medium text-blue-900 underline underline-offset-2" onClick={()=>setReviewOpen(true)}>Rivedi abbinamenti</button>{stale&&<span role="alert" className="text-allerta-800">Computo modificato: ripeti la ricerca.</span>}</div>
   <Dialog open={reviewOpen} onOpenChange={setReviewOpen}><DialogContent className="flex h-[calc(100dvh-40px)] max-w-[min(1280px,calc(100vw-40px))] flex-col gap-0 overflow-hidden rounded-2xl p-0">
    <DialogHeader className="border-b px-5 py-3 pr-12"><DialogTitle>Rivedi i prezzi</DialogTitle><DialogDescription>{mode==='regional'?sources.find(f=>f.id===source)?.nome:'Il mio listino'} · {reviewRows.length-unresolved} con proposte da verificare · {unresolved} da chiarire</DialogDescription></DialogHeader>
    <div className="flex min-h-0 flex-1 max-sm:flex-col">
     <aside className="flex w-64 shrink-0 flex-col border-r bg-slate-50 max-sm:max-h-40 max-sm:w-full max-sm:border-b">
      <div className="space-y-2 border-b p-2"><input aria-label="Cerca lavorazione negli abbinamenti" placeholder="Cerca voce o capitolo…" className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs" value={reviewQuery} onChange={e=>setReviewQuery(e.target.value)}/><div role="group" aria-label="Filtra abbinamenti" className="flex gap-1">{([['all','Tutte',reviewRows.length],['unresolved','Da chiarire',unresolved],['selected','Scelte',picked.size]] as const).map(([key,label,count])=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)} className={`rounded-md px-2 py-1 text-[11px] ${filter===key?'bg-white font-semibold text-blue-950 shadow-sm':'text-slate-500 hover:bg-white'}`}>{label} {count}</button>)}</div></div>
      <nav aria-label="Lavorazioni da abbinare" className="min-h-0 flex-1 overflow-y-auto p-2">{visible.map(({result:r,row,index:i,valid})=>{
        return <button type="button" key={r.id} aria-current={shown?.index===i?'true':undefined} onClick={()=>setActive(i)} className={`mb-1 block w-full rounded-lg p-2.5 text-left text-xs ${shown?.index===i?'bg-blue-950 text-white':'hover:bg-slate-200'}`}><span className="mr-1 opacity-60">{i+1}.</span>{propostaAbbinamento(row).title}<span className={`block pt-1 ${shown?.index===i?'text-blue-100':'text-slate-500'}`}>{selected[r.id]?'Prezzo scelto':r.error?'Ricerca da riprovare':valid?'Da verificare':r.refs.length?'Specifiche da chiarire':'Nessuna corrispondenza'}</span></button>;
      })}</nav>
     </aside>
     <div className="min-w-0 flex-1 overflow-y-auto p-5">{(()=>{if(!shown)return <p role="status" className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Nessuna lavorazione con questi filtri.</p>;const {result,row,valid}=shown;const guide=guidaAbbinamento(row,result.refs);return <>
      <div className="flex items-start justify-between gap-3"><div><p className="mb-1 text-xs text-slate-500">{row.capitolo||'Lavorazione'} · Voce {shown.index+1} di {results.length}</p><h3 className="text-base font-semibold leading-snug">{propostaAbbinamento(row).title}</h3></div><div className="flex shrink-0 gap-1"><button type="button" aria-label="Lavorazione precedente" disabled={position<=0} onClick={()=>setActive(visible[position-1].index)} className="rounded-lg border p-1.5 disabled:opacity-30"><ChevronLeft className="size-4"/></button><button type="button" aria-label="Lavorazione successiva" disabled={position>=visible.length-1} onClick={()=>setActive(visible[position+1].index)} className="rounded-lg border p-1.5 disabled:opacity-30"><ChevronRight className="size-4"/></button></div></div><div className="mt-2 mb-4 flex flex-wrap gap-4 text-xs text-slate-500"><span>{row.quantita||'Quantità da definire'} {row.unita||'Unità da definire'}</span><span>Prezzo attuale <strong className="text-slate-900">{row.prezzo||'—'} €/{row.unita||'unità da definire'}</strong></span></div>
      {!valid&&<div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><SlidersHorizontal className="size-4 text-slate-500"/>{result.error?'Ricerca da riprovare':guide.titolo}</div><p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">{result.error??guide.testo}</p><p className="mt-2 text-xs text-slate-500">Prezzo originale e quantità restano invariati.</p></div>}
      {(onAskAI||onSearchCatalogue||onEditVoce)&&<div className="mb-4 flex flex-wrap gap-2">{onAskAI&&<button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-950" onClick={()=>{setReviewOpen(false);onAskAI(row,result.refs);}}><Sparkles className="size-3.5"/>Chiarisci con Silvio</button>}{onEditVoce&&<button type="button" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium" onClick={()=>{setReviewOpen(false);onEditVoce(row);}}>Completa dati della voce</button>}{onSearchCatalogue&&<button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs" onClick={()=>{setReviewOpen(false);onSearchCatalogue(row);}}><Search className="size-3.5"/>Cerca nel listino</button>}</div>}
      <div role="group" aria-label="Prezzi proposti" className="space-y-2">{result.refs.map(r=><PropostaPrezzoCard key={r.id} reference={r} issues={problemiAbbinamento(row,r)} chosen={selected[row.id]===r.id} stale={stale} onSelect={()=>setSelected(old=>({...old,[row.id]:selected[row.id]===r.id?'':r.id}))}/>)}</div>
     </>;})()}</div>
    </div>
    <footer className="flex items-center justify-between gap-3 border-t bg-white px-5 py-3"><button type="button" className="text-sm text-slate-600" onClick={()=>setReviewOpen(false)}>Torna al computo</button><span className="ml-auto hidden text-xs text-slate-500 sm:block">{picked.size?'Solo i prezzi scelti saranno aggiornati':'Scegli una proposta per aggiornare il prezzo'}</span><button type="button" className="rounded-lg bg-blue-950 px-4 py-2 text-sm text-white disabled:opacity-40" disabled={stale||!picked.size} onClick={()=>{try{onChange(applicaAbbinamentiPrezzi(current.current,snapshot,picked,mode==='company'));setResults([]);setSelected({});setReviewOpen(false);}catch(e){setError((e as Error).message);}}}>{picked.size?`Applica ${picked.size} ${picked.size===1?'prezzo scelto':'prezzi scelti'}`:'Applica prezzi'}</button></footer>
   </DialogContent></Dialog>
  </>}

 </section>;
}
