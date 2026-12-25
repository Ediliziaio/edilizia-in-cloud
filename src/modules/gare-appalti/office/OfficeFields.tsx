import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { missingValue } from '../dossier/placeholders.js';

interface Field { key:string; label:string; required:boolean }
/** I dati dei moduli, uno per volta (fino a quattro stanno già tutti in vista); «Tutti insieme» li mostra in elenco. Il dato aperto non cambia mentre si scrive. */
export function OfficeFields<T extends Field>({questions,values,focusedKey,renderQuestion}:{
 questions:T[]; values:Record<string,{value:string}>; focusedKey?:string; renderQuestion:(question:T)=>ReactNode;
}) {
 const [query,setQuery]=useState('');
 const [onlyMissing,setOnlyMissing]=useState(false);
 const [together,setTogether]=useState(()=>questions.length<=4);
 const [openKey,setOpenKey]=useState(focusedKey);
 const empty=(q:T)=>missingValue(values[q.key]?.value);
 const missing=questions.filter(q=>q.required&&empty(q)).length;
 const filled=questions.filter(q=>!empty(q)).length;
 const named=(q:T)=>q.label.toLocaleLowerCase('it').includes(query.toLocaleLowerCase('it').trim());
 const [listed,setListed]=useState<string[]|null>(null);
 const filtered=questions.filter(q=>named(q)&&(!onlyMissing||!listed||listed.includes(q.key)));
 const kept=questions.find(q=>q.key===openKey);
 const current=kept&&filtered.includes(kept)?kept:filtered[0];
 const at=current?filtered.indexOf(current):-1;
 return <section className="ga-office-fields" aria-label="Dati da compilare nei moduli">
  <header><div><h4>Completa i dati dei moduli</h4><p>{filled} di {questions.length} compilati{missing>0&&` · ${missing} obbligatori da completare`}</p></div><div className="flex gap-1.5" role="group" aria-label="Come compilare">{[false,true].map(all=><Button key={String(all)} type="button" size="sm" variant="outline" aria-pressed={together===all} onClick={()=>setTogether(all)}>{all?'Tutti insieme':'Uno per volta'}</Button>)}</div></header>
  <div className="ga-office-field-filters"><label><Search size={15}/><input aria-label="Cerca un campo del modello" placeholder="Cerca un dato o una dichiarazione…" value={query} onChange={event=>setQuery(event.target.value)}/></label><select aria-label="Campi da mostrare" value={onlyMissing?'missing':'all'} onChange={event=>{const only=event.target.value==='missing';setOnlyMissing(only);setListed(only?questions.filter(q=>q.required&&empty(q)).map(q=>q.key):null);}}><option value="all">Tutti i dati</option><option value="missing">Solo obbligatori vuoti ({missing})</option></select></div>
  {together?<div className="grid gap-3 lg:grid-cols-2">{filtered.map(renderQuestion)}</div>:current&&renderQuestion(current)}
  {!filtered.length&&<p className="ga-office-field-empty">{onlyMissing&&!query?'I dati obbligatori ci sono tutti. Controlla comunque contenuti e dichiarazioni.':'Nessun dato con queste parole.'}</p>}
  {!together&&filtered.length>1&&<footer><Button type="button" variant="outline" size="sm" disabled={at<=0} onClick={()=>setOpenKey(filtered[at-1].key)}><ChevronLeft size={14}/>Indietro</Button><span>Dato {at+1} di {filtered.length}</span><Button type="button" variant="outline" size="sm" disabled={at>=filtered.length-1} onClick={()=>setOpenKey(filtered[at+1].key)}>Avanti<ChevronRight size={14}/></Button></footer>}
 </section>;
}
