import { RaccoltaAllegati } from './RaccoltaAllegati';
import { RicercaEvidenziata } from './RicercaEvidenziata';
import { AllegatiMessaggio } from './AllegatiMessaggio';
import { useAllegatiConversazione } from '@/hooks/useAllegatiConversazione';
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search, MessageSquare, ArrowLeft, RefreshCw, Mail, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { chiaveInterlocutore, etichettaInterlocutore, etichetteEsito, testoRicerca, unisciMessaggi, type ConversazioniAdapter, type DocumentoConversazione, type Interlocutore , type MessaggioAziendale, type TipoInterlocutore } from '@/lib/conversazioni/aziendali';
import { useT, intlCampo } from '@/lib/campo/lingua/LinguaCampo';

type Props = { companyId?:string; headerActions?:ReactNode; adapter: ConversazioniAdapter; iniziale?: Interlocutore; documento?: DocumentoConversazione;
 renderComposer?:(p:Interlocutore)=>ReactNode;
 onScrivi: (p: Interlocutore, risposta?: MessaggioAziendale) => void; onApri?: (m: MessaggioAziendale)=>void; refreshKey?: number; bloccaInterlocutore?:boolean; };
export function ConversazioniWorkspace({adapter,iniziale,documento,onScrivi,onApri,refreshKey=0,bloccaInterlocutore=false,renderComposer,headerActions,companyId}: Props) {
 const t=useT();
 const [cerca,setCerca]=useState(''); const [query,setQuery]=useState('');
 const [tipo,setTipo]=useState<TipoInterlocutore|'tutti'>('tutti');
 const [persona,setPersona]=useState<Interlocutore|null>(iniziale??null);
 const [soloDocumento,setSoloDocumento]=useState(!!documento);const [cercaFilo,setCercaFilo]=useState('');
 const [raccoltaAperta,setRaccoltaAperta]=useState(false);const [searchBudget,setSearchBudget]=useState(0);const [target,setTarget]=useState<{id:string}|null>(null);
 const [canale,setCanale]=useState('tutti');const [direzione,setDirezione]=useState('tutte');const [retry,setRetry]=useState(0);
 const scroll=useRef<HTMLDivElement>(null);const previous=useRef({key:'',height:0});const queryScope=useId();
 useEffect(()=>{const timer=setTimeout(()=>setQuery(cerca.trim()),250);return()=>clearTimeout(timer);},[cerca]);
 const elencoQuery=useInfiniteQuery({queryKey:['inbox-aziendale',queryScope,query,tipo,refreshKey,retry],initialPageParam:0,enabled:!bloccaInterlocutore,
  queryFn:({pageParam})=>tipo==='tutti'?adapter.elenco(query,pageParam):adapter.elenco(query,pageParam,tipo),getNextPageParam:(last,pages)=>last.altre?pages.length:undefined,retry:false,staleTime:15000});
 const personaKey=persona?chiaveInterlocutore(persona):'';
 const filoQuery=useInfiniteQuery({queryKey:['filo-aziendale',queryScope,personaKey,soloDocumento,documento?.id,refreshKey,retry],initialPageParam:0,
  enabled:!!persona,queryFn:({pageParam})=>adapter.messaggi(persona!,soloDocumento?documento??null:null,pageParam),
  getNextPageParam:(last,pages)=>last.altre?pages.length:undefined,retry:false,staleTime:15000,refetchInterval:60000,refetchIntervalInBackground:false});
 const righe=useMemo(()=>[...new Map((elencoQuery.data?.pages.flatMap(p=>p.righe)??[]).map(p=>[chiaveInterlocutore(p),p])).values()],[elencoQuery.data]);
 const messaggi=useMemo(()=>unisciMessaggi(filoQuery.data?.pages.flatMap(p=>p.righe)??[]),[filoQuery.data]);
 const riferimenti=useMemo(()=>messaggi.map(m=>({fonte:m.fonte,id:m.id,testo:m.testo})),[messaggi]);
 const assets=useAllegatiConversazione(companyId,riferimenti);
 const loading=elencoQuery.isLoading||elencoQuery.isFetchingNextPage;const errore=elencoQuery.error?t('Non riesco a caricare le conversazioni. Riprova.'):'';
 const altri=elencoQuery.hasNextPage;const caricaFilo=filoQuery.isLoading||filoQuery.isFetchingNextPage;const altriMessaggi=filoQuery.hasNextPage;
 const erroreFilo=filoQuery.error?t('Non riesco a caricare i messaggi. Riprova.'):'';
 useEffect(()=>{const el=scroll.current;if(!el)return;const nextKey=personaKey+':'+soloDocumento;const old=previous.current;if(old.key!==nextKey||old.height===0)el.scrollTop=el.scrollHeight;else if((filoQuery.data?.pages.length??0)>1)el.scrollTop+=el.scrollHeight-old.height;else if(el.scrollHeight-el.scrollTop-el.clientHeight<150)el.scrollTop=el.scrollHeight;previous.current={key:nextKey,height:el.scrollHeight};},[messaggi,personaKey,soloDocumento,filoQuery.data?.pages.length]);
 const scegli=(p:Interlocutore)=>{setPersona(p);setCercaFilo('');setCanale('tutti');setDirezione('tutte');setRaccoltaAperta(false);setSearchBudget(0);setTarget(null);};
 const visibili=useMemo(()=>messaggi.filter(m=>(canale==='tutti'||m.canale===canale)&&(direzione==='tutte'||m.direzione===direzione)&&(!cercaFilo||testoRicerca([m.oggetto,m.testo,...m.allegati??[],...(assets.data?.messaggi.get(`${m.fonte}:${m.id}`)?.allegati.length?assets.data.messaggi.get(`${m.fonte}:${m.id}`)!.allegati:m.fileAllegati??[]).map(f=>f.nome)].join(' ')).includes(testoRicerca(cercaFilo)))),[messaggi,canale,direzione,cercaFilo,assets.data]);
 const gruppiAllegati=messaggi.map(m=>({id:`${m.fonte}:${m.id}`,data:m.data,mittente:m.mittente||(m.direzione==='out'?t('Azienda'):persona?.nome??''),files:assets.data?.messaggi.get(`${m.fonte}:${m.id}`)?.allegati.length?assets.data.messaggi.get(`${m.fonte}:${m.id}`)!.allegati:m.fileAllegati??m.allegati?.map((nome,i)=>({id:`${m.id}:${i}`,nome}))??[]}));
 const {fetchNextPage:caricaPagina,hasNextPage:altrePagine,isFetching:caricandoPagine,isError:errorePagine}=filoQuery;const pagineCaricate=filoQuery.data?.pages.length??0;
 useEffect(()=>{if(!cercaFilo.trim()||!altrePagine||caricandoPagine||errorePagine||pagineCaricate>=searchBudget)return;const timer=setTimeout(():void=>{void caricaPagina();},250);return()=>clearTimeout(timer);},[cercaFilo,altrePagine,caricandoPagine,errorePagine,pagineCaricate,caricaPagina,searchBudget]);
 useEffect(()=>{if(!target||!scroll.current)return;const element=[...scroll.current.querySelectorAll<HTMLElement>('[data-message-id]')].find(el=>el.dataset.messageId===target.id);if(element)scroll.current.scrollTop=Math.max(0,element.offsetTop-scroll.current.offsetTop-20);},[target]);
 const vaiAlMessaggio=(id:string)=>{setRaccoltaAperta(false);setCercaFilo('');setCanale('tutti');setDirezione('tutte');setTarget({id});};
 const elenco=righe.filter(p=>tipo==='tutti'||p.tipo===tipo);
 return <div className={cn("flex h-full min-h-0 overflow-hidden bg-white text-slate-900",!renderComposer&&"rounded-xl border")}>
  {!bloccaInterlocutore&&<aside className={cn('flex w-full shrink-0 flex-col border-r md:w-80',persona&&'max-md:hidden')}>
   <div className="space-y-2 border-b p-3">
    <h2 className="font-semibold">{t('Conversazioni')}</h2>
    <div className="relative"><Search className="absolute left-2.5 top-3 size-4 text-slate-400"/><Input value={cerca} onChange={e=>setCerca(e.target.value)} aria-label={t('Cerca cliente, fornitore o messaggio')} placeholder={t('Cliente, fornitore, email…')} className="pl-9"/></div>
    <Select value={tipo} onValueChange={v=>setTipo(v as typeof tipo)}><SelectTrigger aria-label={t('Tipo di interlocutore')}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="tutti">{t('Tutti gli interlocutori')}</SelectItem>{Object.entries(etichettaInterlocutore).map(([v,n])=><SelectItem key={v} value={v}>{t(n)}</SelectItem>)}</SelectContent></Select>
   </div>
   <div className="min-h-0 flex-1 overflow-y-auto" aria-busy={loading}>
    {errore&&<div role="alert" className="p-3 text-sm text-red-700">{errore}<Button variant="ghost" onClick={()=>setRetry(n=>n+1)}>{t('Riprova')}</Button></div>}
    {!errore&&!loading&&!elenco.length&&<p className="p-4 text-sm text-slate-500">{t('Nessun risultato. Prova con un altro nome o indirizzo.')}</p>}
    {elenco.map(p=><button key={chiaveInterlocutore(p)} type="button" aria-pressed={personaKey===chiaveInterlocutore(p)} onClick={()=>scegli(p)} className={cn('w-full border-b px-3 py-3 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500',personaKey===chiaveInterlocutore(p)&&'bg-blue-50')}>
     <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold">{p.nome}</span>{!!p.nonLetti&&<span className="rounded-full bg-blue-600 px-2 text-xs text-white">{p.nonLetti}</span>}</span>
     <span className="block truncate text-xs text-slate-500">{t(etichettaInterlocutore[p.tipo])} · {p.email||p.telefono||t('Recapito da completare')}</span>
     {p.anteprima&&<span className="mt-1 block truncate text-xs text-slate-500">{p.anteprima}</span>}
    </button>)}
    {loading&&<p role="status" className="p-3 text-sm text-slate-500">{t('Caricamento…')}</p>}
    {altri&&!errore&&<Button variant="ghost" className="w-full" disabled={elencoQuery.isFetching} onClick={()=>void elencoQuery.fetchNextPage()}>{t('Mostra altri')}</Button>}
   </div>
  </aside>}
  <section className={cn('flex min-w-0 flex-1 flex-col',!persona&&'max-md:hidden')}>
   {!persona?<div className="m-auto max-w-md p-6 text-center text-slate-500"><MessageSquare className="mx-auto mb-3 size-10 text-slate-300"/><p>{t('Cerca un cliente, un fornitore o un subappaltatore e apri la conversazione.')}</p></div>:<>
    <header className="flex items-center justify-between gap-3 border-b px-4 py-3"><div className="flex min-w-0 items-center gap-2">{!bloccaInterlocutore&&<Button variant="ghost" size="icon" className="md:hidden" aria-label={t('Torna alle conversazioni')} onClick={()=>setPersona(null)}><ArrowLeft className="size-4"/></Button>}<div className="min-w-0"><h3 className="truncate font-semibold">{persona.nome}</h3><p className="truncate text-xs text-slate-500">{t(etichettaInterlocutore[persona.tipo])} · {persona.email||t('Email non indicata')}</p></div></div><div className="flex shrink-0 items-center gap-1">{headerActions}<Button variant="ghost" size="icon" disabled={filoQuery.isFetching} aria-label={t('Aggiorna messaggi')} onClick={()=>setRetry(n=>n+1)}><RefreshCw className={cn('size-4',caricaFilo&&'animate-spin')}/></Button>{!renderComposer&&<Button size="sm" disabled={!persona.email&&!persona.whatsappLocale} onClick={()=>onScrivi(persona)}><Mail className="mr-1.5 size-4"/>{t('Scrivi')}</Button>}</div></header>
    {documento&&<div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-4 py-2 text-xs"><span className="font-medium">{documento.numero}</span><Button variant={soloDocumento?'secondary':'ghost'} size="sm" className="h-7 text-xs" onClick={()=>setSoloDocumento(true)}>{t('Questo documento')}</Button><Button variant={!soloDocumento?'secondary':'ghost'} size="sm" className="h-7 text-xs" onClick={()=>setSoloDocumento(false)}>{t('Tutta la conversazione')}</Button></div>}
    <div className="flex flex-wrap gap-2 border-b px-4 py-2"><Input value={cercaFilo} onChange={e=>setCercaFilo(e.target.value)} aria-label={t('Cerca nello storico della conversazione')} placeholder={t('Cerca messaggi, oggetti o allegati…')} className="h-9 min-w-32 flex-1"/><Select value={canale} onValueChange={setCanale}><SelectTrigger aria-label={t('Canale')} className="h-9 w-36"><SelectValue/></SelectTrigger><SelectContent>{['tutti','email','whatsapp','sms','nota','instagram','messenger'].map(v=><SelectItem key={v} value={v}>{v==='tutti'?t('Tutti i canali'):v==='email'?'Email':v==='whatsapp'?'WhatsApp':v==='sms'?'SMS':t(v)}</SelectItem>)}</SelectContent></Select><Select value={direzione} onValueChange={setDirezione}><SelectTrigger aria-label={t('Direzione')} className="h-9 w-32"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="tutte">{t('Tutti')}</SelectItem><SelectItem value="in">{t('Ricevuti')}</SelectItem><SelectItem value="out">{t('Inviati')}</SelectItem></SelectContent></Select>{companyId&&<Button size="sm" variant="outline" className="h-9 text-xs" onClick={()=>setRaccoltaAperta(true)}>{t('Allegati')}</Button>}</div>
    {cercaFilo.trim()&&<div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-1 text-[11px] text-slate-500"><span role="status">{visibili.length} {t('risultati')}{altriMessaggi?` · ${t('ricerca nei messaggi caricati')}`:` · ${t('storico accessibile completo')}`}</span>{altriMessaggi&&<Button variant="ghost" size="sm" className="h-6 text-[11px]" disabled={filoQuery.isFetching} onClick={()=>setSearchBudget((filoQuery.data?.pages.length??0)+20)}>{caricaFilo?t('Ricerca nello storico…'):t('Cerca nelle pagine precedenti')}</Button>}</div>}
    <div ref={scroll} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-4" aria-busy={caricaFilo}>
     {erroreFilo?<div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erroreFilo}<Button variant="ghost" onClick={()=>setRetry(n=>n+1)}>{t('Riprova')}</Button></div>:<>
     {altriMessaggi&&<Button variant="outline" disabled={filoQuery.isFetching} onClick={()=>void filoQuery.fetchNextPage()}>{t('Carica messaggi precedenti')}</Button>}
     {!caricaFilo&&!visibili.length&&<p className="py-10 text-center text-sm text-slate-500">{messaggi.length?t('Nessun messaggio corrisponde ai filtri.'):soloDocumento?t('Nessun messaggio collegato a questo documento. Puoi aprire tutta la conversazione.'):t('Nessun messaggio disponibile. Puoi iniziare una nuova conversazione.')}</p>}
     {visibili.map(m=><article key={`${m.fonte}:${m.id}`} data-message-id={`${m.fonte}:${m.id}`} className={cn(target?.id===`${m.fonte}:${m.id}`&&'ring-2 ring-blue-300','max-w-[94%] rounded-xl border bg-white p-3 shadow-sm sm:max-w-[85%]',m.direzione==='out'&&'ml-auto border-blue-100 bg-blue-50/60')}>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500"><span className="font-medium">{m.canale==='email'?'Email':m.canale} · {m.direzione==='in'?t('Ricevuto'):t('In uscita')}</span><time dateTime={m.data}>{new Date(m.data).toLocaleString(intlCampo(),{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</time>{m.stato&&<span>{t(etichetteEsito[m.stato]??m.stato)}</span>}{m.documento&&<span className="rounded bg-white px-1.5 uppercase">{m.documento.tipo}</span>}</div>
      {(m.mittente||m.destinatario)&&<p className="mb-1 break-all text-xs text-slate-500">{m.mittente&&`${t('Da')}: ${m.mittente} `}{m.destinatario&&`${t('A')}: ${m.destinatario}`}</p>}
      {!m.mittente&&assets.data?.messaggi.get(`${m.fonte}:${m.id}`)?.mittente&&<p className="mb-1 text-xs text-slate-500">{t('Da')}: {assets.data.messaggi.get(`${m.fonte}:${m.id}`)?.mittente}</p>}
      {m.oggetto&&<h4 className="mb-1 text-sm font-semibold"><RicercaEvidenziata testo={m.oggetto} query={cercaFilo}/></h4>}<p className="whitespace-pre-wrap break-words text-sm"><RicercaEvidenziata testo={m.testo||t('Contenuto non disponibile: apri il messaggio originale.')} query={cercaFilo}/></p>
      {!!m.allegati?.length&&!companyId&&<p className="mt-2 flex items-center gap-1 text-xs text-slate-600"><Paperclip className="size-3 shrink-0"/>{m.allegati.join(' · ')}</p>}
      {companyId&&<AllegatiMessaggio companyId={companyId} onRiprova={()=>void assets.refetch()} files={(assets.data?.messaggi.get(`${m.fonte}:${m.id}`)?.allegati.length?assets.data.messaggi.get(`${m.fonte}:${m.id}`)!.allegati:undefined)??m.fileAllegati??m.allegati?.map((nome,i)=>({id:`${m.id}:${i}`,nome}))??[]}/>}
      <div className="mt-2 flex gap-2">{m.canale==='email'&&m.direzione==='in'&&m.fonte==='email_inbox'&&<Button variant="ghost" size="sm" className="h-7 text-xs" onClick={()=>onScrivi(persona,m)}>{t('Rispondi')}</Button>}{onApri&&(m.documento||m.fonte==='email_inbox')&&<Button variant="ghost" size="sm" className="h-7 text-xs" onClick={()=>onApri(m)}>{t('Apri originale')}</Button>}</div>
     </article>)}
     {caricaFilo&&<p role="status" className="text-center text-sm text-slate-500">{t('Caricamento messaggi…')}</p>}</>}
    </div>
    {renderComposer?.(persona)}
    {!renderComposer&&<footer className="border-t px-4 py-2 text-xs text-slate-500">{t('Sono visibili solo i messaggi e i documenti a cui hai accesso.')}</footer>}
   </>}
  </section>
  {raccoltaAperta&&companyId&&persona&&<RaccoltaAllegati key={`assets:${personaKey}`} companyId={companyId} gruppi={gruppiAllegati} onClose={()=>setRaccoltaAperta(false)} onMessaggio={vaiAlMessaggio} loading={caricaFilo||assets.isLoading} error={filoQuery.isError||assets.isError||!!assets.data?.errori.length} hasMore={altriMessaggi} onMore={()=>void filoQuery.fetchNextPage()} onRetry={()=>{void assets.refetch();void filoQuery.refetch();}}/>}
 </div>;
}
