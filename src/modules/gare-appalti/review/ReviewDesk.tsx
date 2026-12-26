import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspace } from '../WorkspaceContext';
import { Notice, Status } from '../components';
import { activeTenderDocuments } from '../tender-ux';
import { canonicalField } from '../dossier/field-key';
import { CompanyFactsPanel } from '../journey/JourneyData';
import { ReviewDialog } from './ReviewDialog';
import { reviewCheckLabel, reviewGroups, reviewRows, reviewTitle, type ReviewFilter } from './review-list';
import { FoldPanel } from '../ui/FoldPanel';
import { subjectKinds, type CompanySubject } from '../office/types';
import type { ReviewEntry } from './types';
import { categoryLabels, type GareDocument, type Participation } from '../types';

export function ReviewDesk({ participation: p, onPrepare }: { participation: Participation; onPrepare?: () => void }) {
  const { api, data } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<GareDocument | null>(null);
  const [filter, setFilter] = useState<ReviewFilter>('tutti');
  const [search, setSearch] = useState('');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
  const dossiers = useQuery({ queryKey: ['gare', api.companyId, 'office-subjects'], queryFn: () => api.local<{ subjects: CompanySubject[] }>('office', 'dossier', {}) });
  const subjects = (dossiers.data?.subjects || []).filter(s => s.status !== 'archiviato');
  const checks = useQuery({ queryKey: ['gare', api.companyId, 'review-desk', p.id], queryFn: () => api.local<ReviewEntry[]>('review', 'list', { participation_id: p.id }), retry: false });
  const contracts = useQuery({ queryKey: ['gare', api.companyId, 'review-models', p.id], queryFn: async () => {
    const { data, error } = await api.client.from('gare_document_contracts').select('id,fields,source_document_id').eq('company_id', api.companyId).eq('participation_id', p.id);
    if (error) throw error;
    return data as { id: string; fields: { key: string; label: string }[]; source_document_id: string }[];
  } });
  const currentContracts = useMemo(() => {
    const sources = new Set(activeTenderDocuments(data.documents.filter(d => d.tender_id === p.tender_id && d.category === 'fonte')).map(d => d.id));
    return (contracts.data || []).filter(c => sources.has(c.source_document_id));
  }, [contracts.data, data.documents, p.tender_id]);
  const working = data.documents.filter(d => d.participation_id === p.id && /\.json$/i.test(d.name) && d.generation_snapshot?.answers && !data.documents.some(n => n.previous_id === d.id));
  const docs = activeTenderDocuments(data.documents.filter(d => d.participation_id === p.id && !['fonte', 'ricevuta'].includes(d.category))).filter(d => !working.includes(d));
  const sources = activeTenderDocuments(data.documents.filter(d => d.tender_id === p.tender_id && d.category === 'fonte' && /\.xml$/i.test(d.name)));
  const entries = new Map((checks.data || []).map(c => [c.document_id, c]));
  const needs = useMemo(() => Array.from(new Map(currentContracts.flatMap(c => c.fields.map(f => {
    const key = canonicalField(f); return [key, { key, label: f.label }] as const;
  })).filter(([key]) => !!key)).values()), [currentContracts]);
  const facts = (data.companyFacts || []).filter(f => f.status === 'confermato' && f.verified_on <= today && (!f.expires_on || f.expires_on >= today));
  const missing = needs.filter(n => !facts.some(f => f.key === n.key));
  const handed = docs.filter(d => entries.get(d.id)?.handoff_current).length;
  const rows = reviewRows(docs, checks.data || [], search, filter);
  const groups = reviewGroups(rows);
  const requested = params.get('revisiona');
  useEffect(() => {
    if (!requested || checks.isPending) return;
    const timer = setTimeout(() => setSelected(docs.find(d => d.id === requested) || null), 0);
    return () => clearTimeout(timer);
  }, [requested, checks.isPending]);
  const close = () => { setSelected(null); if (params.has('revisiona')) { const next = new URLSearchParams(params); next.delete('revisiona'); setParams(next, { replace: true }); } };
  const go = (view: string) => { const next = new URLSearchParams(params); next.set('tab', 'documenti'); next.set('documenti_vista', view); setParams(next); };

  const vaiA = 'text-xs font-semibold underline underline-offset-2';
  return <div className="space-y-3">
    <section data-ui="card" className="overflow-hidden rounded-xl border bg-card" aria-label="Documenti da controllare">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <h2 className="text-sm font-bold">Bozze da controllare</h2>
        <p className="text-xs text-muted-foreground" aria-live="polite">{checks.isPending ? '…' : handed} di {docs.length} già al revisore{(search || filter !== 'tutti') && ` · ${rows.length} con questi filtri`}</p>
        <Button className="ml-auto" size="sm" variant="ghost" onClick={() => onPrepare ? onPrepare() : go('ufficio')}>Prepara altri documenti<ArrowRight className="h-4 w-4"/></Button>
        {docs.length > 3 && <div className="flex w-full flex-wrap items-center gap-2">
          <Input className="h-9 min-w-0 flex-1 basis-52" aria-label="Cerca tra le bozze" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cerca documento o impresa"/>
          <select className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Filtra le bozze" value={filter} onChange={e => setFilter(e.target.value as ReviewFilter)}><option value="tutti">Tutte</option><option value="aperti">Da completare</option><option value="inviati">Al revisore</option><option value="approvati">Approvate</option></select>
          {(search || filter !== 'tutti') && <button type="button" className={vaiA} onClick={() => { setSearch(''); setFilter('tutti'); }}>Azzera filtri</button>}
        </div>}
      </header>
      {checks.error && <div className="border-t p-3"><Notice>{checks.error.message} <button type="button" className="underline" onClick={() => void checks.refetch()}>Riprova</button></Notice></div>}
      {groups.map(({ operator, documents }) => <section key={operator.key} aria-label={operator.name}>
        {(groups.length > 1 || operator.key !== 'participation') && <h3 className="border-t bg-muted/40 px-3 py-1.5 text-xs font-semibold">{operator.name}<span className="font-normal text-muted-foreground"> · {[subjectKinds[operator.kind as keyof typeof subjectKinds], operator.taxId].filter(Boolean).join(' · ') || 'Documenti di tutti'}</span></h3>}
        {documents.map(d => {
          const c = entries.get(d.id), check = reviewCheckLabel(c), title = reviewTitle(d);
          const portalOpen = !!d.generation_snapshot?.dgue_case_id && d.unresolved_fields === 1;
          const aperti = portalOpen ? 'profilo del portale da verificare' : d.unresolved_fields ? `${d.unresolved_fields} ${d.unresolved_fields === 1 ? 'dato aperto' : 'dati aperti'}` : '';
          return <article key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-1.5 text-[13px] [&>.ga-status]:self-center" aria-label={`${title} · ${operator.name}`}>
            <div className="w-full min-w-0 sm:w-auto sm:flex-1"><h4 className="truncate font-semibold" title={d.name}>{title}</h4>
              <p className="truncate text-xs text-muted-foreground">{categoryLabels[d.category]} · versione {d.version}{aperti && <span className="font-semibold text-orange-700 dark:text-orange-300"> · {aperti}</span>}</p>
              {c?.latest && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Controllata il {new Date(c.latest.created_at).toLocaleDateString('it-IT')}</summary><p className="whitespace-pre-wrap">{c.latest.note || 'Nessuna nota per il revisore.'}</p></details>}</div>
            <Status tone={d.status === 'approvato' ? 'success' : check.tone}>{d.status === 'approvato' ? 'Approvata' : check.label}</Status>
            <Button className="ml-auto sm:ml-0" size="sm" variant="outline" aria-label={`Apri ${title} · ${operator.name}`} onClick={() => setSelected(d)}>Apri</Button>
          </article>;
        })}
      </section>)}
      {!rows.length && <div className="border-t px-3 py-4 text-sm"><p>{docs.length ? 'Nessuna bozza con questi filtri.' : 'Ancora nessuna bozza: nasce quando compili un modulo o il DGUE.'}</p>{!docs.length && <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => go('modelli')}>Compila un modulo</Button><Button size="sm" variant="outline" onClick={() => go('dgue')}>Compila il DGUE</Button></div>}</div>}
      {!!working.length && <p className="flex flex-wrap items-center gap-x-3 border-t px-3 py-2 text-[13px]"><span className="flex-1">{working.length === 1 ? 'Un DGUE è rimasto a metà.' : `${working.length} DGUE sono rimasti a metà.`}</span><button type="button" className={vaiA} onClick={() => go('dgue')}>Riprendi</button></p>}
    </section>

    <FoldPanel title="Dati dell’impresa e file XML del bando" hint={missing.length ? `${missing.length} ${missing.length === 1 ? 'dato da verificare' : 'dati da verificare'}` : 'Dati a posto'}>
      <div className="space-y-3"><p className="flex flex-wrap gap-x-4 gap-y-1 text-xs"><Link className={vaiA} to="/azienda/gare?sezione=fascicolo">Fascicolo dell’impresa{subjects.length ? ` · ${subjects.filter(s => s.current).length} su ${subjects.length} verificati` : ''}</Link><button type="button" className={vaiA} onClick={() => go('modelli')}>Moduli del bando · {currentContracts.length}</button></p>
      {[dossiers, contracts].map((q, i) => q.error && <Notice key={i}>{q.error.message} <button type="button" className="underline" onClick={() => void q.refetch()}>Riprova</button></Notice>)}
      {!!missing.length && <p className="text-xs">Da verificare: {missing.map(n => n.label).join(', ')}.</p>}
      {sources.map(d => <div key={d.id} className="flex flex-wrap items-center gap-2 border-t pt-2 text-[13px]"><span className="min-w-0 flex-1 truncate">{d.name}</span><Button size="sm" variant="outline" onClick={() => setSelected(d)}>Controlla il file</Button></div>)}
      <CompanyFactsPanel/></div>
    </FoldPanel>
    {selected && <ReviewDialog key={selected.id} document={selected} entry={entries.get(selected.id)} onClose={close}/>}
  </div>;
}
