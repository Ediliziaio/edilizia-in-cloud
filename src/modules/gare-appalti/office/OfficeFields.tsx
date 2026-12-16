import { UniformSelect } from "@/components/ui/uniform-select";
import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { missingValue } from '../dossier/placeholders.js';

interface Field { key:string; label:string; required:boolean }
const pageSize=8;

export function OfficeFields<T extends Field>({questions,values,focusedKey,renderQuestion}:{
 questions:T[]; values:Record<string,{value:string}>; focusedKey?:string; renderQuestion:(question:T)=>ReactNode;
}) {
 const [query,setQuery]=useState('');
 const [onlyMissing,setOnlyMissing]=useState(false);
 const [page,setPage]=useState(()=>Math.max(0,Math.floor(questions.findIndex(q=>q.key===focusedKey)/pageSize)));
 const missing=questions.filter(q=>q.required&&missingValue(values[q.key]?.value)).length;
 const filled=questions.filter(q=>!missingValue(values[q.key]?.value)).length;
 const filtered=questions.filter(q=>(!onlyMissing||q.required&&missingValue(values[q.key]?.value))&&q.label.toLocaleLowerCase('it').includes(query.toLocaleLowerCase('it').trim()));
 const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
 const current=Math.min(page,pages-1);
 return <section className="ga-office-fields" aria-label="Dati da compilare nei moduli">
  <header><div><h4>Completa i dati dei moduli</h4><p>{filled}/{questions.length} campi valorizzati · {missing} obbligatori da completare</p></div><span>{filtered.length?`${current*pageSize+1}–${Math.min((current+1)*pageSize,filtered.length)} di ${filtered.length}`:'Nessun campo'}</span></header>
  <div className="ga-office-field-filters"><label><Search size={15}/><input aria-label="Cerca un campo del modello" placeholder="Cerca un dato o una dichiarazione…" value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}}/></label><UniformSelect aria-label="Campi da mostrare" value={onlyMissing?'missing':'all'} onChange={event=>{setOnlyMissing(event.target.value==='missing');setPage(0);}}><option value="all">Tutti i campi</option><option value="missing">Solo obbligatori vuoti ({missing})</option></UniformSelect></div>
  <div className="grid gap-3 lg:grid-cols-2">{filtered.slice(current*pageSize,(current+1)*pageSize).map(renderQuestion)}</div>
  {!filtered.length&&<p className="ga-office-field-empty">{onlyMissing&&!query?'I campi obbligatori hanno un valore. Controlla comunque contenuti e dichiarazioni.':'Nessun campo corrisponde ai filtri.'}</p>}
  {pages>1&&<footer><Button type="button" variant="outline" size="sm" disabled={current===0} onClick={()=>setPage(current-1)}><ChevronLeft size={14}/>Precedenti</Button><span>Pagina {current+1} di {pages} · i valori restano salvati</span><Button type="button" variant="outline" size="sm" disabled={current===pages-1} onClick={()=>setPage(current+1)}>Prossimi dati<ChevronRight size={14}/></Button></footer>}
 </section>;
}
