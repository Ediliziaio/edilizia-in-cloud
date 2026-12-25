import {Popover,PopoverTrigger,PopoverContent} from '@/components/ui/popover';
import {ChevronDown} from 'lucide-react';
import {useState} from 'react';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {usePrezzarioFonti} from '@/lib/prezzario/queries';
import {QUOTE_LISTINO_SOURCES} from '../../../../supabase/functions/_shared/quoteListinoSource';
const companyDefault=QUOTE_LISTINO_SOURCES.ristrutturazione.id;
export function QuotePriceSourceBar({sourceId,companySourceId=companyDefault,disabled,onSelect,compact=false}:{sourceId:string|null;companySourceId?:string;disabled?:boolean;compact?:boolean;onSelect:(id:string,region?:string)=>void|boolean}) {
 const fonti=usePrezzarioFonti(true);
 const company=Object.values(QUOTE_LISTINO_SOURCES).some(s=>s.id===sourceId);
 const chosen=fonti.data?.find(s=>s.id===sourceId);
 const [regionEdit,setRegionEdit]=useState<string|null>(null);
 const region=regionEdit??chosen?.regione??'';
 const regions=[...new Set((fonti.data??[]).map(s=>s.regione))];
 const control=(name:string,value:string,placeholder:string,items:{id:string;name:string}[],change:(v:string)=>void)=>
  <label className="flex min-w-0 flex-col gap-0.5 text-[10px] text-slate-500"><span>{name}</span><Select value={value} onValueChange={change} disabled={disabled}><SelectTrigger aria-label={`Silvio · ${name}`} className="h-8 min-w-0 rounded-lg bg-white px-2 text-xs [&>svg]:size-3.5"><SelectValue placeholder={placeholder}/></SelectTrigger><SelectContent className="rounded-xl">{items.map(i=><SelectItem key={i.id} value={i.id} className="rounded-md text-xs">{i.name}</SelectItem>)}</SelectContent></Select></label>;
 const controls=<section aria-label="Listino di Silvio" className="flex shrink-0 flex-wrap items-end gap-2 border-b border-slate-200 bg-slate-50/70 px-3 py-2">
  <div className="w-40">{control('Fonte prezzi',company?'company':'regional','Scegli fonte',[{id:'company',name:'Il mio listino'},{id:'regional',name:'Prezzario regionale'}],mode=>{if(mode==='company')onSelect(companySourceId);else if(company)onSelect('');setRegionEdit(null);})}</div>
  {!company&&<><div className="w-36">{control('Regione',region,'Scegli regione',regions.map(r=>({id:r,name:r})),next=>{if(next===chosen?.regione){setRegionEdit(next);return;}
   // Una sola edizione: scegliere la regione basta, l'anno non è una vera scelta.
   const edizioni=(fonti.data??[]).filter(s=>s.regione===next);
   if(onSelect(edizioni.length===1?edizioni[0].id:'',next)!==false)setRegionEdit(next);})}</div><div className="w-44">{control('Edizione',chosen?.regione===region?chosen.id:'','Scegli anno',(fonti.data??[]).filter(s=>s.regione===region).map(s=>({id:s.id,name:`${s.anno}${s.versione?` · ${s.versione}`:''}`})),id=>onSelect(id,region))}</div></>}
  {fonti.isError&&!company&&<button type="button" className="text-xs text-amber-800" onClick={()=>void fonti.refetch()}>Riprova elenco</button>}
 </section>;
 return compact ? <Popover><PopoverTrigger asChild><button type="button" disabled={disabled} aria-label="Cambia fonte prezzi di Silvio" className="inline-flex h-8 max-w-[330px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-700"><span className="truncate">{company?'Il mio listino':chosen?`${chosen.regione} · ${chosen.anno}`:'Scegli listino'}</span><ChevronDown className="size-3.5 shrink-0"/></button></PopoverTrigger><PopoverContent align="end" className="w-[min(560px,calc(100vw-32px))] rounded-xl p-1 shadow-xl">{controls}</PopoverContent></Popover> : controls;
}
