import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChartNoAxesCombined, Columns3, List, Search, SlidersHorizontal, X } from 'lucide-react';
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from '@/components/orders/BarraElenco';
import { DaSistemare } from '@/components/shared/DaSistemare';
import { Dato, FasciaNumeri } from '@/components/shared/FasciaNumeri';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { NaturalSearch } from '../ai/NaturalSearch';
import { EditorDialog, Empty } from '../components';
import { dateLabel, money } from '../domain';
import { watchedTenders } from '../dossier/search-watch';
import { calendarDate, todayPriorities } from '../operations';
import { afterDays } from '../portfolio';
import { activeTenderDocuments, requirementOpen } from '../tender-ux';
import type { Tender } from '../types';
import { PortfolioMetrics } from '../ui/GareVisuals';
import { useWorkspace } from '../WorkspaceContext';
import { Comparison } from './Comparison';
import { GareTable } from './GareTable';
import { archiveLabels, archiveStatus, inOpportunityScope, opportunityKinds, opportunityPhase, opportunityPhaseFilter, opportunityPhases, type OpportunityScope } from './opportunity-pipeline';
import { OpportunityPipeline } from './OpportunityPipeline';
import { SavedSearches, TENDINA } from './SearchTools';
import { adatta, scadenza } from './tender-list';
import { TenderPipelineCard } from './TenderPipelineCard';
import { usePortfolioQuery } from './usePortfolioQuery';

const filterNames: Record<string, string> = { q: 'Ricerca', territorio: 'Luogo', tipo: 'Tipo', importo_min: 'Da €', importo_max: 'Fino a €', entro: 'Scade entro', fonte: 'Trovata su', salvate: 'Solo salvate', escluse: 'Anche non pertinenti', adatte: 'Solo adatte a me', fase_opportunita: 'Fase', responsabile: 'Responsabile', esito_archivio: 'Stato' };
const siNo = ['salvate', 'escluse', 'adatte'];
const workingPhases = opportunityPhases.filter(p => !['nuove', 'concluse'].includes(p.id));
const mostre = [{ id: 'nuove', label: 'Da valutare' }, { id: 'avviate', label: 'Già nelle mie gare' }, { id: 'concluse', label: 'Concluse o scadute' }, { id: 'tutte', label: 'Tutte' }];
const scopes: Record<string, OpportunityScope> = { nuove: 'disponibili', avviate: 'lavorazione', concluse: 'concluse' };

/** L'elenco delle gare. `disponibili` è la ricerca, `lavorazione` le pratiche aperte, `concluse` l'archivio: stessa barra, stesse righe. */
export function OpportunitiesPage({ scope = 'lavorazione' }: { scope?: OpportunityScope }) {
 const { data, member } = useWorkspace();
 const { params, set, clear: clearQuery } = usePortfolioQuery();
 const [summary, setSummary] = useState(false);
 const [chosen, setChosen] = useState<string[]>([]);
 const working = scope === 'lavorazione', archived = scope === 'concluse', searching = scope === 'disponibili';
 const profile = member?.company?.profile || {};
 const owner = searching ? null : params.get('responsabile');
 const view = working ? (params.get('vista_opportunita') === 'pipeline' ? 'pipeline' : 'elenco') : 'elenco';
 const candidate = opportunityPhaseFilter(params.get('fase_opportunita'));
 const phase = working && workingPhases.some(p => p.id === candidate) ? candidate : '';
 // Chi scrive un nome cerca in tutto l'archivio: una gara già avviata non deve sembrare sparita.
 const mostra = mostre.find(m => m.id === params.get('mostra'))?.id || (params.get('q') ? 'tutte' : 'nuove');
 const participations = new Map(data.participations.map(p => [p.tender_id, p]));
 const inScope = (t: Tender) => inOpportunityScope(searching ? scopes[mostra] : scope, t, participations.get(t.id));
 const now = new Date();
 const base = watchedTenders(data, params).filter(t => (searching && mostra === 'tutte' || inScope(t)) && (!owner || participations.get(t.id)?.responsible === owner)
  && (!archived || !params.get('esito_archivio') || archiveStatus(t, participations.get(t.id)) === params.get('esito_archivio'))
  && (!searching || params.get('adatte') !== '1' || adatta(t, profile).score === 100))
  .sort((a, b) => Number(scadenza(a, now).scaduta) - Number(scadenza(b, now).scaduta));
 const tenders = base.filter(t => !phase || opportunityPhase(t, participations.get(t.id)) === phase);
 const activeFilters = [...params].filter(([key, value]) => filterNames[key] && value && (key !== 'fase_opportunita' || !!phase) && (key !== 'esito_archivio' || archived) && (key !== 'responsabile' || !searching) && (key !== 'adatte' || searching));
 const altri = activeFilters.filter(([key]) => !['q', 'fase_opportunita', 'esito_archivio'].includes(key)).length;
 const invalidRange = !!params.get('importo_max') && Number(params.get('importo_min')) > Number(params.get('importo_max'));

 const today = calendarDate(now), week = afterDays(today, 7);
 const known = tenders.filter(t => Number(t.base_amount) > 0);
 const total = known.reduce((sum, t) => sum + Math.round(Number(t.base_amount) * 100), 0) / 100;
 const soon = tenders.filter(t => { const s = scadenza(t, now); return s.days !== null && s.vicina && opportunityPhase(t, participations.get(t.id)) !== 'presentata'; }).length;
 const saved = new Set(data.preferences.filter(p => p.state === 'saved').map(p => p.tender_id));
 const priorities = working ? todayPriorities(data, now) : [];
 const toggle = (key: string, value: string) => set(key, params.get(key) === value ? '' : value);
 const territories = [...new Set(data.tenders.map(t => t.territory).filter(Boolean))].sort();
 const territory = params.get('territorio') || '';
 const luogo = (className?: string) => <UniformSelect aria-label="Luogo" className={cn(TENDINA, className)} value={territory} onChange={e => set('territorio', e.target.value)}><option value="">Tutti i luoghi</option>{territory && !territories.includes(territory) && <option>{territory}</option>}{territories.map(value => <option key={value}>{value}</option>)}</UniformSelect>;
 const field = 'flex flex-col gap-1 text-xs text-muted-foreground [&_input]:h-8 [&_input]:text-xs [&_[data-uniform-select-trigger]]:max-w-none';

 return <>
  <FasciaNumeri label="Riepilogo delle gare filtrate" destra={working && <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setSummary(true)}><ChartNoAxesCombined aria-hidden="true"/>Riepilogo</Button>}>
   <Dato nome={searching ? mostre.find(m => m.id === mostra)!.label : working ? 'Gare aperte' : 'In archivio'} valore={tenders.length}/>
   {searching ? <>
    <Dato nome="Scadono entro 7 giorni" valore={soon} tono={soon ? 'fare' : undefined} attivo={params.get('entro') === week} onClick={() => toggle('entro', week)}/>
    <Dato nome="Adatte a me" valore={tenders.filter(t => adatta(t, profile).score === 100).length} attivo={params.get('adatte') === '1'} onClick={() => toggle('adatte', '1')}/>
    <Dato nome="Salvate" valore={tenders.filter(t => saved.has(t.id)).length} attivo={params.get('salvate') === '1'} onClick={() => toggle('salvate', '1')}/>
   </> : archived ? <>
    <Dato nome="Con un esito" valore={tenders.filter(t => archiveStatus(t, participations.get(t.id)) === 'esito').length}/>
    <Dato nome="Scartate" valore={tenders.filter(t => archiveStatus(t, participations.get(t.id)) === 'non_partecipare').length}/>
    <Dato nome="Scadute senza valutarle" valore={tenders.filter(t => archiveStatus(t, participations.get(t.id)) === 'scaduta').length}/>
   </> : <>
    <Dato nome="Valore a base di gara" valore={known.length ? money(total) : '—'} spiega={known.length < tenders.length ? `Importo noto per ${known.length} gare su ${tenders.length}` : undefined}/>
    <Dato nome="Scadono entro 7 giorni" valore={soon} tono={soon ? 'fare' : undefined}/>
    <DaSistemare n={priorities.length} etichetta="Da fare" intro="Prima le più urgenti.">{priorities.map(item => <li key={item.id}><Link to={item.to} className="block px-3 py-1.5 text-xs hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"><span className="flex items-baseline justify-between gap-2"><strong className="font-semibold">{item.title}</strong><span className={cn('shrink-0', item.urgent ? 'font-semibold text-red-700 dark:text-red-300' : 'text-muted-foreground')}>{item.badge}</span></span><span className="block truncate text-muted-foreground">{item.context}</span></Link></li>)}</DaSistemare>
   </>}
  </FasciaNumeri>

  <BarraElenco label="Cerca e filtra le gare"
   destra={<><SavedSearches attivi={activeFilters.length}/>{working && <VisteElenco label="Vista gare" valore={view} onCambia={value => set('vista_opportunita', value === 'pipeline' ? value : '')} viste={[{ id: 'elenco', nome: 'Elenco', icona: List }, { id: 'pipeline', nome: 'Fasi', icona: Columns3 }]}/>}</>}
   sotto={<>{invalidRange && <p role="alert" className="mt-2 text-xs font-medium text-destructive">L’importo massimo è inferiore al minimo.</p>}
    {!!activeFilters.length && <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" aria-label="Filtri attivi">{activeFilters.map(([key, value]) => <button type="button" key={key} aria-label={`Rimuovi filtro ${filterNames[key]}`} className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 hover:bg-muted" onClick={() => set(key, '')}><span className="truncate">{filterNames[key]}{!siNo.includes(key) && <> · {key === 'entro' ? dateLabel(value) : key === 'tipo' ? opportunityKinds[value] || value : key === 'fase_opportunita' ? opportunityPhases.find(p => p.id === value)?.label || value : key === 'esito_archivio' ? archiveLabels[value as keyof typeof archiveLabels] || value : value}</>}</span><X size={11} aria-hidden="true"/></button>)}<button type="button" className="rounded px-1 underline underline-offset-2" onClick={() => clearQuery(Object.keys(filterNames))}>Azzera filtri</button></div>}</>}>
   <div className={`${RICERCA_ELENCO} max-sm:!flex-[1_1_100%]`}><Search aria-hidden="true" className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"/><Input aria-label="Cerca gare" className="h-8 pl-8 text-xs" placeholder="Lavori, ente o CIG" value={params.get('q') || ''} onChange={e => set('q', e.target.value)}/></div>
   {searching && <UniformSelect aria-label="Quali gare" className={TENDINA} value={mostra} onChange={e => set('mostra', e.target.value)}>{mostre.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</UniformSelect>}
   {working && <UniformSelect aria-label="Fase della gara" className={cn(TENDINA, 'max-sm:hidden')} value={phase} onChange={e => set('fase_opportunita', e.target.value)}><option value="">Tutte le fasi</option>{workingPhases.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</UniformSelect>}
   {archived && <UniformSelect aria-label="Stato archivio" className={TENDINA} value={params.get('esito_archivio') || ''} onChange={e => set('esito_archivio', e.target.value)}><option value="">Tutti gli stati</option>{Object.entries(archiveLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</UniformSelect>}
   {luogo('max-sm:hidden')}
   <Popover><PopoverTrigger asChild><Button type="button" variant="outline" size="sm" className="h-8 shrink-0 px-2.5 text-xs" aria-label="Altri filtri"><SlidersHorizontal aria-hidden="true"/><span className="max-sm:hidden">Altri filtri</span>{altri > 0 && <span className="rounded-full bg-orange-600 px-1.5 text-[10px] font-semibold leading-4 text-white">{altri}</span>}</Button></PopoverTrigger>
    <PopoverContent align="start" collisionPadding={12} className="w-80 max-w-[calc(100vw-1.5rem)] space-y-3 p-3">
     <label className={cn(field, 'sm:hidden')}>Luogo{luogo()}</label>
     <label className={field}>Tipo di gara<UniformSelect aria-label="Tipo di gara" className={TENDINA} value={params.get('tipo') || ''} onChange={e => set('tipo', e.target.value)}><option value="">Tutti i tipi</option>{Object.entries(opportunityKinds).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</UniformSelect></label>
     <div className="grid grid-cols-2 gap-2"><label className={field}>Importo da (€)<Input type="number" min="0" value={params.get('importo_min') || ''} onChange={e => set('importo_min', e.target.value)}/></label><label className={field}>Importo fino a (€)<Input type="number" min="0" value={params.get('importo_max') || ''} onChange={e => set('importo_max', e.target.value)}/></label></div>
     <label className={field}>Scade entro il<Input type="date" value={params.get('entro') || ''} onChange={e => set('entro', e.target.value)}/></label>
     <label className={field}>Trovata su<UniformSelect aria-label="Trovata su" className={TENDINA} value={params.get('fonte') || ''} onChange={e => set('fonte', e.target.value)}><option value="">Tutti i portali</option>{[...new Set(data.tenders.map(t => t.source).filter(Boolean))].map(value => <option key={value}>{value}</option>)}</UniformSelect></label>
     {!searching && <label className={field}>Responsabile<UniformSelect aria-label="Responsabile" className={TENDINA} value={owner || ''} onChange={e => set('responsabile', e.target.value)}><option value="">Tutti</option>{[...new Set(data.participations.map(p => p.responsible).filter(Boolean))].sort().map(value => <option key={value}>{value}</option>)}</UniformSelect></label>}
     {[['salvate', 'Solo le gare salvate'], ['escluse', 'Mostra anche le non pertinenti']].map(([key, label]) => <label key={key} className="flex items-center gap-2 text-xs"><input type="checkbox" className="size-4 accent-primary" checked={params.get(key) === '1'} onChange={e => set(key, e.target.checked ? '1' : '')}/>{label}</label>)}
    </PopoverContent></Popover>
   {searching && <NaturalSearch/>}
  </BarraElenco>

  {searching && !!chosen.length && <Comparison rows={data.tenders.filter(t => chosen.includes(t.id))} reset={() => setChosen([])}/>}
  {!tenders.length && (view === 'elenco' || !base.length) ? <Empty title={activeFilters.length ? 'Nessuna gara con questi filtri' : searching ? 'Nessuna gara da valutare' : working ? 'Nessuna gara aperta' : 'Archivio vuoto'}>
   {activeFilters.length ? 'Togli un filtro, oppure cerca nei portali ufficiali.' : searching ? 'Cerca un bando nei portali ufficiali e importalo con «Importa bando».' : working ? 'Scegli una gara da valutare: la trovi poi qui, con quello che manca e chi se ne occupa.' : 'Qui restano le gare scartate, concluse o scadute.'}
   <div className="mt-3 flex flex-wrap justify-center gap-2">{!!activeFilters.length && <Button size="sm" variant="outline" onClick={() => clearQuery(Object.keys(filterNames))}>Mostra tutte</Button>}{!archived && <Button asChild size="sm" variant="outline"><Link to={working ? '/azienda/gare/cerca' : '/azienda/gare/cerca?vista_ricerca=fonti'}>{working ? 'Cerca gare' : 'Apri i portali'}</Link></Button>}</div>
  </Empty> : view === 'pipeline' ? <Fasi tenders={base} phase={phase} onPhase={value => set('fase_opportunita', value)}/>
   : <GareTable tenders={tenders} participations={participations} vista={searching ? 'ricerca' : working ? 'lavorazione' : 'archivio'} etichetta={archived ? 'Gare archiviate' : working ? 'Le mie gare' : 'Gare trovate'}
    {...(searching ? { scelte: chosen, onScelta: (id: string, scelta: boolean) => setChosen(current => scelta ? [...current, id] : current.filter(x => x !== id)) } : {})}/>}
  {summary && <EditorDialog title="Riepilogo gare" description="Quante gare segui e cosa resta aperto." wide onClose={() => setSummary(false)}><PortfolioMetrics title="Stato delle pratiche" description=""/></EditorDialog>}
 </>;
}

function Fasi({ tenders, phase, onPhase }: { tenders: Tender[]; phase: ReturnType<typeof opportunityPhaseFilter>; onPhase: (value: string) => void }) {
 const { data } = useWorkspace();
 const participations = new Map(data.participations.map(p => [p.tender_id, p]));
 const originals = activeTenderDocuments(data.documents.filter(d => d.category === 'fonte'));
 return <OpportunityPipeline tenders={tenders} participations={participations} selectedPhase={phase} onPhase={onPhase} phases={workingPhases}
  renderCard={t => { const p = participations.get(t.id); return <TenderPipelineCard key={t.id} tender={t} participation={p} originalCount={originals.filter(d => d.tender_id === t.id).length} openChecks={data.requirements.filter(r => r.participation_id === p?.id && requirementOpen(r)).length}/>; }}/>;
}
