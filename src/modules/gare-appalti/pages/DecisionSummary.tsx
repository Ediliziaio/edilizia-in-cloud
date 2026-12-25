import { useState, type ReactNode } from 'react';
import { Check, CircleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { preparation, relevance } from '../assessment';
import { Status } from '../components';
import { money } from '../domain';
import { calculateEconomics, cents } from '../economics';
import { requirementOpen } from '../tender-ux';
import { DetailsHelp } from '../ui/DetailsHelp';
import { useWorkspace } from '../WorkspaceContext';
import type { Participation, Tender } from '../types';

type Voce = { testo: string; tab?: string; tono?: 'ok' | 'fare' | 'no' };

/**
 * «Mi conviene?»: tutto ciò che serve per decidere, senza aprire altro. Le regole sono quelle di sempre
 * (`preparation`, `relevance`, `calculateEconomics`): qui cambia solo come si dicono.
 */
export function DecisionSummary({ tender, participation: p, onTab, onDecide, onStart, blockers }: {
 tender: Tender; participation?: Participation; onTab: (s: string) => void;
 onDecide?: (decisione: 'partecipa' | 'non_partecipare') => void;
 /** Gara non ancora avviata: prima si scelgono lotti e responsabile. */
 onStart?: () => void;
 blockers?: string[];
}) {
 const { data, member, canEdit } = useWorkspace();
 const scenarios = data.economicScenarios.filter(s => s.participation_id === p?.id);
 const [chosen, setChosen] = useState(scenarios.length === 1 ? scenarios[0].id : '');
 const fit = relevance(tender, member.company.profile);
 const stato = p ? preparation(data, tender, p, new Date()) : null;
 let result: ReturnType<typeof calculateEconomics> | undefined;
 try {
  const selected = scenarios.find(s => s.id === chosen);
  if (selected) result = calculateEconomics(selected.input);
 } catch { result = undefined; }
 const loss = !!result?.margin?.startsWith('-');
 const problemi = stato ? [
  stato.due.expired ? 'Il termine per presentare l’offerta è passato' : stato.due.unknown ? 'Data o ora di consegna da confermare sul bando' : '',
  stato.incompatible ? 'Un requisito obbligatorio non è compatibile con la tua impresa' : '',
  loss ? 'Con questa simulazione lavori in perdita' : '',
 ].filter(Boolean) : [];
 const controlli = p ? [
  stato!.incomplete ? 'Mancano ancora requisiti, documenti o attività da chiudere' : '',
  !blockers ? 'Controlli automatici non ancora disponibili' : blockers.length ? `${blockers.length} ${blockers.length === 1 ? 'punto da sistemare' : 'punti da sistemare'} prima della consegna` : '',
  !result?.cost_coverage_complete ? 'Il guadagno non si sa: manca una simulazione con tutti i costi'
   : result.base !== Number(tender.base_amount).toFixed(2) ? 'La simulazione parte da un importo diverso da quello del bando'
   : cents(result.offered) === 0n || result.margin === '0.00' ? 'Il margine è zero: ricontrolla i costi' : '',
 ].filter(Boolean) : [];
 const preferenze = fit.configured ? fit.gaps : ['Non hai ancora detto che gare cerchi: impostalo in «Cosa cerco»'];

 const requisiti = data.requirements.filter(r => r.participation_id === p?.id);
 const aperti = new Set(stato?.open.map(r => r.id));
 const ho: Voce[] = requisiti.filter(r => r.status === 'compatibile' && !aperti.has(r.id) && !requirementOpen(r)).map(r => ({ testo: r.description, tono: 'ok' }));
 const manca: Voce[] = [
  ...(stato?.open || []).map(r => ({ testo: r.description, tab: 'requisiti', tono: r.status === 'incompatibilita' ? 'no' as const : 'fare' as const })),
  ...(stato?.missing || []).map(r => ({ testo: r.title, tab: 'documenti:checklist', tono: 'fare' as const })),
  ...(stato?.pending || []).map(r => ({ testo: r.title, tab: 'attivita', tono: 'fare' as const })),
 ];
 const verdetto = !p ? { testo: 'Da valutare', tono: 'blue' as const } : problemi.length ? { testo: 'Così com’è non conviene', tono: 'danger' as const }
  : controlli.length || preferenze.length ? { testo: 'Si può fare, dopo questi controlli', tono: 'warning' as const } : { testo: 'Nessun ostacolo nei dati che hai', tono: 'success' as const };

 return <section aria-labelledby="ga-conviene" className="rounded-xl border bg-card p-3 text-sm sm:p-4">
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
   <h2 id="ga-conviene" className="text-base font-bold">Mi conviene?</h2><Status tone={verdetto.tono}>{verdetto.testo}</Status>
   {canEdit && <div className="ml-auto flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">{p ? <>
    <Button size="sm" variant="outline" onClick={() => onDecide?.('non_partecipare')}><X aria-hidden="true"/>Scarto</Button><Button size="sm" onClick={() => onDecide?.('partecipa')}><Check aria-hidden="true"/>Partecipo</Button></>
    : onStart && <Button size="sm" onClick={onStart}>Valuta questa gara</Button>}</div>}
  </div>
  <p className="mt-2 line-clamp-3 max-w-4xl leading-6 text-muted-foreground" title={tender.description}>{tender.description || 'Il bando è stato importato senza descrizione: leggi gli originali in «Documenti».'}</p>
  <div className={cn('mt-3 grid gap-x-6 gap-y-3 border-t pt-3', p ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
   {p && <Colonna titolo={`Requisiti che hai · ${ho.length}`} voci={ho} vuoto="Nessuno ancora verificato." onTab={onTab}/>}
   {p ? <Colonna titolo={`Cosa ti manca · ${manca.length}`} voci={manca} vuoto={requisiti.length ? 'Niente: tutto chiuso.' : 'Requisiti ancora da leggere nel bando.'} onTab={onTab}/>
    : <Colonna titolo="Perché può interessarti" voci={fit.reasons.map(testo => ({ testo, tono: 'ok' }))} vuoto="Nessuna corrispondenza con quello che cerchi." onTab={onTab}/>}
   <Colonna titolo="Rischi e punti da chiarire" voci={[...problemi.map(testo => ({ testo, tono: 'no' as const })), ...[...controlli, ...preferenze].map(testo => ({ testo, tono: 'fare' as const }))]} vuoto="Nessuno nei dati registrati." onTab={onTab}/>
  </div>
  {p && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 text-xs">
   {scenarios.length > 1 && <label className="flex items-center gap-2">Simulazione<select value={chosen} className="h-8 max-w-56 rounded-md border bg-background px-2" onChange={e => setChosen(e.target.value)}><option value="">Scegli</option>{scenarios.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>}
   {result ? <span>Offerta <strong>{money(result.offered)}</strong> · {result.margin ? <>guadagno stimato <strong className={loss ? 'text-red-700 dark:text-red-300' : ''}>{money(result.margin)}</strong>{result.margin_percent !== null && ` (${result.margin_percent.toLocaleString('it-IT')}%)`}</> : 'guadagno non calcolabile: mancano dei costi'}</span> : <span className="text-muted-foreground">Guadagno non ancora stimato.</span>}
   <button type="button" className="font-semibold underline underline-offset-2" onClick={() => onTab('offerta:economica')}>Prova un ribasso</button>
   <DetailsHelp title="Come leggere questo riquadro">Riassume i dati salvati qui: non decide se sei ammesso alla gara. Controlla sempre bando, rettifiche, squadre disponibili e liquidità. La decisione resta all’impresa.</DetailsHelp>
  </div>}
 </section>;
}

function Colonna({ titolo, voci, vuoto, onTab }: { titolo: ReactNode; voci: Voce[]; vuoto: string; onTab: (tab: string) => void }) {
 const [tutte, setTutte] = useState(false);
 return <div className="min-w-0"><h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">{titolo}</h3>
  {voci.length ? <ul className="space-y-1.5">{(tutte ? voci : voci.slice(0, 4)).map((voce, i) => <li key={i} className="flex gap-2 leading-5">
   {voce.tono === 'ok' ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300"/> : voce.tono === 'no' ? <X aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-700 dark:text-red-300"/> : <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-orange-600 dark:text-orange-300"/>}
   {voce.tab ? <button type="button" className="min-w-0 text-left underline-offset-2 hover:underline" onClick={() => onTab(voce.tab!)}>{voce.testo}</button> : <span className="min-w-0">{voce.testo}</span>}
  </li>)}</ul> : <p className="text-muted-foreground">{vuoto}</p>}
  {voci.length > 4 && <button type="button" className="mt-1.5 text-xs font-semibold underline underline-offset-2" onClick={() => setTutte(!tutte)}>{tutte ? 'Mostra meno' : `Altri ${voci.length - 4}`}</button>}
 </div>;
}
