import { useState } from 'react';
import { Search,FolderInput,SlidersHorizontal,ArrowRight,FileText,Clock3,RotateCcw } from 'lucide-react';
import { Link,useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspace } from '../WorkspaceContext';
import { Field, SelectField } from '../components';
import { sectionHref } from '../navigation';
import { CommercialProfile } from '../journey/CommercialProfile';
import { SearchWatch } from '../dossier/SearchWatch';
import { SourcesPage } from './SourcesPage';
import { OpportunitiesPage } from './TenderPortfolioPage';
import { inOpportunityScope } from './opportunity-pipeline';
import { watchedTenders } from '../dossier/search-watch';
import { NaturalSearch } from '../ai/NaturalSearch';
import { activeTenderDocuments } from '../tender-ux';
import { money,dateLabel } from '../domain';
import { stageLabels } from '../types';

const views=[
 {id:'fonti',label:'Ricerca e fonti',icon:Search},
 {id:'acquisite',label:'Bandi acquisiti',icon:FolderInput},
 {id:'preferenze',label:'Preferenze e monitoraggio',icon:SlidersHorizontal},
] as const;

export function TenderSearchPage(){
 const {data}=useWorkspace();
 const [params,setParams]=useSearchParams();
 const [limit,setLimit]=useState(6);
 const [advanced,setAdvanced]=useState(false);
 const view=views.find(item=>item.id===params.get('vista_ricerca'))?.id||'fonti';
 const participations=new Map(data.participations.map(p=>[p.tender_id,p]));
 const count=data.tenders.filter(t=>inOpportunityScope('disponibili',t,participations.get(t.id))).length;
 const href=(id:string)=>{const next=new URLSearchParams(params);next.set('vista_ricerca',id);return sectionHref('ricerca',next);};
 const filterKeys=['q','territorio','tipo','importo_min','importo_max','entro','fonte','salvate','escluse'];
 const filtered=filterKeys.some(key=>params.has(key));
 const results=watchedTenders(data,params);
 const originals=activeTenderDocuments(data.documents.filter(d=>d.category==='fonte'));
 const search=(query:string)=>{const next=new URLSearchParams(params);if(query.trim())next.set('q',query.trim());else next.delete('q');next.set('vista_ricerca','fonti');setLimit(6);setParams(next,{replace:true});};
 const reset=()=>{const next=new URLSearchParams(params);filterKeys.forEach(key=>next.delete(key));setLimit(6);setParams(next,{replace:true});};

 return <div className="ga-search-page">
  <nav className="ga-search-tabs" aria-label="Strumenti di ricerca gare">{views.map(item=><Link key={item.id} to={href(item.id)} aria-current={view===item.id?'page':undefined}><item.icon size={14}/>{item.label}{item.id==='acquisite'&&<span>{count}</span>}</Link>)}</nav>
  {view==='fonti'?<>
   <section className="ga-discovery-hero" aria-labelledby="ga-discovery-heading">
    <div className="ga-discovery-hero-heading"><div><span className="ga-hub-eyebrow">IL TUO UFFICIO GARE</span><h2 id="ga-discovery-heading">Trova la prossima gara.</h2><p>Cerca tra i bandi acquisiti o consulta una fonte ufficiale.</p></div><div className="ga-discovery-flow" aria-label="Percorso della gara"><span><b>1</b>Cerca</span><ArrowRight size={13}/><span><b>2</b>Valuta</span><ArrowRight size={13}/><span><b>3</b>Prepara con AI</span></div></div>
    <form className="ga-discovery-search" onSubmit={event=>{event.preventDefault();search(String(new FormData(event.currentTarget).get('ricerca')||''));}}><Search size={19}/><Input key={params.get('q')||''} name="ricerca" aria-label="Cerca in tutte le gare acquisite" defaultValue={params.get('q')||''} placeholder="Lavori, ente o CIG · es. manutenzione scuole"/><Button type="submit">Cerca<ArrowRight size={15}/></Button></form>
    <div className="ga-discovery-hero-tools"><div><span>Prova:</span>{['Manutenzione','Riqualificazione','Impianti'].map(term=><button type="button" key={term} onClick={()=>search(term)}>{term}</button>)}</div><div className="flex items-center gap-2"><Button type="button" variant="outline" size="sm" onClick={()=>setAdvanced(v=>!v)}>Filtri avanzati</Button><NaturalSearch/></div></div>
    {advanced&&<form className="mt-3 space-y-3 rounded-lg border bg-white p-4 text-foreground" onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);const next=new URLSearchParams(params);const apply=(key:string)=>{const v=String(data.get(key)||'').trim();if(v)next.set(key,v);else next.delete(key);};apply('territorio');apply('importo_min');apply('importo_max');apply('entro');apply('tipo');next.set('vista_ricerca','fonti');setLimit(6);setParams(next,{replace:true});}}>
     <Field name="territorio" label="Territorio" defaultValue={params.get('territorio')||''}/>
     <div className="grid gap-3 sm:grid-cols-2">
      <Field name="importo_min" label="Base minima (€)" type="number" min="0" defaultValue={params.get('importo_min')||''}/>
      <Field name="importo_max" label="Base massima (€)" type="number" min="0" defaultValue={params.get('importo_max')||''}/>
     </div>
     <Field name="entro" label="Presentazione entro" type="date" defaultValue={params.get('entro')||''}/>
     <SelectField name="tipo" label="Tipo di opportunità" defaultValue={params.get('tipo')||''} options={[{value:'',label:'Tutte'},{value:'gara_aperta',label:'Gara aperta'},{value:'manifestazione',label:'Manifestazione d’interesse'},{value:'albo',label:'Albo fornitori'},{value:'invito',label:'Invito privato'},{value:'esito',label:'Esito / aggiudicazione'}]}/>
     <div className="flex gap-2 pt-1">
      <Button type="submit" size="sm">Applica filtri</Button>
      <Button type="button" size="sm" variant="ghost" onClick={reset}>Azzera</Button>
     </div>
    </form>}
   </section>
   <section className="ga-discovery-results" aria-labelledby="ga-discovery-results-title">
    <header><div><h2 id="ga-discovery-results-title">{filtered?'Risultati nel tuo archivio':'Riprendi da qui'}</h2><p>{filtered?`${results.length} ${results.length===1?'gara già acquisita':'gare già acquisite'} · per altri bandi consulta le fonti qui sotto`:'Bandi e fascicoli della tua impresa'}</p></div>{filtered&&<Button type="button" size="sm" variant="ghost" onClick={reset}><RotateCcw size={13}/>Azzera filtri</Button>}</header>
    {results.length?<><div className="ga-discovery-result-grid">{results.slice(0,limit).map(tender=>{
     const p=participations.get(tender.id),archived=inOpportunityScope('concluse',tender,p);
     const destination=p?`/azienda/gare/partecipazioni/${p.id}`:`/azienda/gare/procedure/${tender.id}`;
     const sourceCount=originals.filter(d=>d.tender_id===tender.id).length;
     return <article key={tender.id} className="ga-discovery-result-card"><div className="ga-discovery-result-state"><span data-state={archived?'archivio':p?'attiva':'nuova'}>{archived?'In archivio':p?'Nelle mie gare':'Da valutare'}</span><small>{tender.official_id||'CIG da acquisire'}</small></div><h3><Link to={destination}>{tender.title}</Link></h3><p>{tender.authority}</p><div className="ga-discovery-result-data"><strong>{money(tender.base_amount)}</strong><span><Clock3 size={12}/>{dateLabel(tender.deadline_date)}</span></div><footer><span><FileText size={13}/>{sourceCount} originali</span><Link to={destination}>{archived?'Apri fascicolo':p?'Continua la preparazione':'Valuta gara'}<ArrowRight size={13}/></Link></footer>{p&&<small className="ga-discovery-recorded-stage">{stageLabels[p.stage]}</small>}</article>;
    })}</div>{results.length>limit&&<Button className="mt-3" size="sm" variant="outline" onClick={()=>setLimit(value=>value+6)}>Mostra altre gare ({results.length-limit})</Button>}</>:<div className="ga-discovery-no-results"><Search size={23}/><div><strong>{filtered?'Nessuna gara acquisita corrisponde alla ricerca':'Inizia dalla tua prima gara'}</strong><p>{filtered?'Prova altri termini oppure consulta una delle fonti qui sotto.':'Consulta una fonte ufficiale e usa Importa bando per portare qui atti e allegati.'}</p></div></div>}
   </section>
   <SourcesPage compact/>
  </>:view==='acquisite'?<><p className="ga-page-hint">Bandi da valutare. Avviando la valutazione, la gara passa in <Link to={sectionHref('partecipazioni')}>Le mie gare</Link>.</p><OpportunitiesPage scope="disponibili"/></>:<div className="ga-search-preferences"><CommercialProfile/><SearchWatch/></div>}
 </div>;
}
