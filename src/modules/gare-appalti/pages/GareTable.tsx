import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ElencoTelefono, RigaElenco, StatoRiga, note, type TonoStato } from '@/components/shared/ElencoTelefono';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { useWorkspace } from '../WorkspaceContext';
import { EditorDialog } from '../components';
import { dateLabel, money } from '../domain';
import { calendarDate } from '../operations';
import { MatchExplanation } from '../journey/CommercialProfile';
import { activeTenderDocuments } from '../tender-ux';
import { esitoLabels, stageLabels, type Participation, type Tender } from '../types';
import { archiveLabels, archiveStatus, inOpportunityScope, opportunityKinds } from './opportunity-pipeline';
import { PreferenceActions } from './SearchTools';
import { adatta, cosaManca, scadenza } from './tender-list';

export type VistaGare = 'ricerca' | 'lavorazione' | 'archivio';
const TESTO: Record<TonoStato, string> = { verde: 'text-emerald-700 dark:text-emerald-300', arancio: 'text-orange-700 dark:text-orange-300', rosso: 'text-red-700 dark:text-red-300', blu: '', grigio: 'text-muted-foreground' };

export const garaHref = (tender: Tender, participation?: Participation) => participation ? `/azienda/gare/partecipazioni/${participation.id}` : `/azienda/gare/procedure/${tender.id}`;
export function statoGara(tender: Tender, participation?: Participation) {
 if (participation?.stage === 'non_partecipare') return 'Scartata';
 if (participation?.esito_tipo) return esitoLabels[participation.esito_tipo];
 if (participation && !['esito', 'ritirata'].includes(participation.stage)) return stageLabels[participation.stage];
 return inOpportunityScope('concluse', tender, participation) ? archiveLabels[archiveStatus(tender, participation)] : 'Da valutare';
}

/** L'elenco delle gare, uguale in ricerca, pratiche e archivio: una riga per gara, tabella da computer e due righe da telefono. */
export function GareTable({ tenders, participations, vista, etichetta, scelte, onScelta }: {
 tenders: Tender[]; participations: Map<string, Participation>; vista: VistaGare; etichetta: string;
 /** Le gare messe a confronto, solo in ricerca. */
 scelte?: string[]; onScelta?: (id: string, scelta: boolean) => void;
}) {
 const { data, member, canEdit, canApprove } = useWorkspace();
 const telefono = useIsMobile();
 const [dettagli, setDettagli] = useState<Tender | null>(null);
 const profile = member?.company?.profile || {};
 const rights = { canEdit, canApprove };
 const lavoro = vista === 'lavorazione';
 const apri = dettagli && <TenderInfo tender={dettagli} participation={participations.get(dettagli.id)} onClose={() => setDettagli(null)}/>;

 if (telefono) return <><ElencoTelefono etichetta={etichetta}>{tenders.map(tender => {
  const p = participations.get(tender.id), quando = scadenza(tender), fit = adatta(tender, profile);
  const manca = lavoro && p ? cosaManca(data, p, tender, rights).prossima : undefined;
  return <RigaElenco key={tender.id} href={garaHref(tender, p)} titolo={tender.title} valore={tender.base_amount > 0 ? money(tender.base_amount) : 'Da verificare'}
   nota={note(tender.authority, tender.territory)}
   stato={quando.scaduta || !quando.testo ? <StatoRiga>{statoGara(tender, p)}</StatoRiga> : <StatoRiga tono={quando.vicina ? 'arancio' : 'grigio'}>{quando.testo}</StatoRiga>}
   altraNota={lavoro ? note(statoGara(tender, p), manca?.title) : vista === 'ricerca' ? note(statoGara(tender, p), fit.score !== null && `adatta: ${fit.testo.toLowerCase()}, ${fit.quanto}`) : note(p?.decision_reason || p?.outcome)}
   azioni={<Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Dettagli gara ${tender.title}`} onClick={() => setDettagli(tender)}><Ellipsis aria-hidden="true"/></Button>}/>;
 })}</ElencoTelefono>{apri}</>;

 return <div className="overflow-hidden rounded-xl border bg-card">
  <Table aria-label={etichetta} className="whitespace-nowrap text-[13px] [&_td]:px-3 [&_td]:py-1.5 [&_th]:h-9 [&_th]:px-3">
   <TableHeader><TableRow>
    {onScelta && <TableHead className="w-8"><span className="sr-only">Confronta</span></TableHead>}
    <TableHead>Gara</TableHead><TableHead>Stazione appaltante</TableHead>
    {lavoro ? <><TableHead>Scadenza</TableHead><TableHead>A che punto è</TableHead><TableHead>Cosa manca</TableHead><TableHead>Chi</TableHead><TableHead className="text-right">Importo a base</TableHead></>
     : <><TableHead className="max-lg:hidden">Luogo</TableHead><TableHead className="text-right">Importo a base</TableHead><TableHead>Scadenza</TableHead>{vista === 'ricerca' && <TableHead>Adatta a me</TableHead>}<TableHead className={vista === 'ricerca' ? 'max-lg:hidden' : ''}>Stato</TableHead>{vista === 'archivio' && <TableHead>Motivo o esito</TableHead>}</>}
    <TableHead className={vista === 'ricerca' ? 'w-24' : 'w-9'}><span className="sr-only">Azioni</span></TableHead>
   </TableRow></TableHeader>
   <TableBody>{tenders.map(tender => {
    const p = participations.get(tender.id), quando = scadenza(tender);
    const importo = <TableCell key="importo" className="text-right font-medium tabular-nums">{tender.base_amount > 0 ? money(tender.base_amount) : <span className="font-normal text-muted-foreground">Da verificare</span>}</TableCell>;
    const termine = <TableCell key="termine" className={cn(quando.scaduta && 'text-muted-foreground')}>{tender.deadline_date && dateLabel(tender.deadline_date)}{quando.testo && <span className={cn(tender.deadline_date && 'ml-1.5', 'text-xs', quando.vicina ? 'font-semibold text-orange-700 dark:text-orange-300' : 'text-muted-foreground')}>{quando.testo}</span>}</TableCell>;
    return <TableRow key={tender.id} data-state={scelte?.includes(tender.id) ? 'selected' : undefined}>
     {onScelta && <TableCell><input type="checkbox" className="size-4 align-middle accent-primary" aria-label={`Confronta ${tender.title}`} title="Metti a confronto (massimo 3)" checked={!!scelte?.includes(tender.id)} disabled={(scelte?.length || 0) >= 3 && !scelte?.includes(tender.id)} onChange={event => onScelta(tender.id, event.target.checked)}/></TableCell>}
     <TableCell className={lavoro ? 'max-w-64 max-lg:max-w-48' : 'max-w-80 max-lg:max-w-48'}><Link to={garaHref(tender, p)} title={tender.title} className="block truncate font-semibold text-foreground hover:underline">{tender.title}</Link></TableCell>
     <TableCell className={cn('truncate text-muted-foreground', lavoro ? 'max-w-40 max-lg:max-w-28' : 'max-w-52 max-lg:max-w-28')} title={tender.authority}>{tender.authority}</TableCell>
     {lavoro ? <>{termine}<Lavoro tender={tender} participation={p}/>{importo}</>
      : <><TableCell className="max-w-40 truncate text-muted-foreground max-lg:hidden" title={tender.territory}>{tender.territory}</TableCell>{importo}{termine}{vista === 'ricerca' && <TableCell><Adatta tender={tender}/></TableCell>}<TableCell className={vista === 'ricerca' ? 'max-lg:hidden' : ''}>{statoGara(tender, p)}</TableCell>{vista === 'archivio' && <TableCell className="max-w-72 truncate text-muted-foreground" title={p?.outcome || p?.decision_reason}>{p?.outcome || p?.decision_reason || '—'}</TableCell>}</>}
     <TableCell><div className="flex items-center justify-end gap-0.5 [&_[data-ui=button]]:size-7">{vista === 'ricerca' && <PreferenceActions tenderId={tender.id}/>}<Button type="button" variant="ghost" size="icon" title="Dettagli gara" aria-label={`Dettagli gara ${tender.title}`} onClick={() => setDettagli(tender)}><Ellipsis aria-hidden="true"/></Button></div></TableCell>
    </TableRow>;
   })}</TableBody>
  </Table>{apri}
 </div>;
}

function Lavoro({ tender, participation: p }: { tender: Tender; participation?: Participation }) {
 const { data, canEdit, canApprove } = useWorkspace();
 if (!p) return <TableCell colSpan={3}/>;
 const { prossima, aperte } = cosaManca(data, p, tender, { canEdit, canApprove });
 return <><TableCell>{stageLabels[p.stage]}</TableCell>
  <TableCell className="max-w-52"><span className="flex min-w-0 items-baseline gap-1.5"><span className="truncate" title={prossima?.title}>{prossima?.title || 'Niente di aperto'}</span>{aperte > 1 && <span className="shrink-0 text-xs text-muted-foreground">+{aperte - 1}</span>}</span></TableCell>
  <TableCell className="text-muted-foreground">{prossima?.owner || p.responsible || 'Da assegnare'}{prossima?.due && <span className={cn(prossima.due < calendarDate(new Date()) && 'font-semibold text-red-700 dark:text-red-300')}> · entro {dateLabel(prossima.due)}</span>}</TableCell></>;
}

/** «Adatta a me»: due parole, il perché al clic. */
export function Adatta({ tender }: { tender: Tender }) {
 const { member } = useWorkspace();
 const fit = adatta(tender, member?.company?.profile || {});
 if (fit.score === null) return <Link className="text-xs text-muted-foreground underline underline-offset-2" to="/azienda/gare/cerca?vista_ricerca=preferenze">Dimmi cosa cerchi</Link>;
 return <Popover><PopoverTrigger className={cn('rounded text-left font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', TESTO[fit.tono])}>{fit.testo} <span className="text-xs font-normal text-muted-foreground">{fit.quanto}</span></PopoverTrigger>
  <PopoverContent align="start" collisionPadding={12} className="w-80 max-w-[calc(100vw-1.5rem)] space-y-1.5 p-3 text-xs"><PercheAdatta tender={tender}/></PopoverContent></Popover>;
}
export function PercheAdatta({ tender }: { tender: Tender }) {
 const { member } = useWorkspace();
 const fit = adatta(tender, member?.company?.profile || {});
 return <>{fit.reasons.map(testo => <p key={testo}><span className="font-semibold text-emerald-700 dark:text-emerald-300">Sì</span> · {testo}</p>)}{fit.gaps.map(testo => <p key={testo}><span className="font-semibold text-orange-700 dark:text-orange-300">Da vedere</span> · {testo}</p>)}<p className="text-muted-foreground">Confronto con le tue preferenze. I requisiti per partecipare si controllano a parte.</p></>;
}

/** Tutto il resto della gara e le azioni che nella riga non stanno. */
function TenderInfo({ tender, participation: p, onClose }: { tender: Tender; participation?: Participation; onClose: () => void }) {
 const { data } = useWorkspace();
 const originali = activeTenderDocuments((data.documents || []).filter(d => d.tender_id === tender.id && d.category === 'fonte'));
 const ultimo = originali.reduce((last, doc) => last < doc.created_at ? doc.created_at : last, '');
 const righe: [string, string][] = [
  ['Stato', statoGara(tender, p)], ['Stazione appaltante', tender.authority], ['Luogo', tender.territory],
  ['Tipo', opportunityKinds[tender.kind] || tender.kind], ['CIG o identificativo', tender.official_id || 'Da indicare'],
  ['Trovata su', tender.source || 'Da indicare'], ['Importata il', dateLabel(tender.created_at)],
  ['Documenti del bando', `${originali.length} file${ultimo ? ` · ultimo ${dateLabel(ultimo)}` : ''}`],
  ['Disciplinare', originali.some(d => d.document_kind === 'disciplinare') ? 'Presente' : 'Da procurare'],
  ['Responsabile', p?.responsible || 'Da assegnare'], ['Fuso orario', tender.timezone],
 ];
 return <EditorDialog title="Dettagli gara" description={tender.title} onClose={onClose}>
  <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">{righe.map(([nome, valore]) => <div key={nome} className="min-w-0"><dt className="text-xs text-muted-foreground">{nome}</dt><dd className="break-words">{valore}</dd></div>)}</dl>
  <MatchExplanation tender={tender}/>
  <div className="flex flex-wrap items-center gap-3 border-t pt-3 text-sm">
   <Link className="font-semibold underline underline-offset-2" to={garaHref(tender, p)}>Apri gestione gara ↗</Link>
   {tender.official_url && /^https?:\/\//.test(tender.official_url) && <a className="underline underline-offset-2" href={tender.official_url} target="_blank" rel="noopener noreferrer">Fonte ufficiale ↗</a>}
   <span className="ml-auto"><PreferenceActions tenderId={tender.id}/></span>
  </div>
 </EditorDialog>;
}
