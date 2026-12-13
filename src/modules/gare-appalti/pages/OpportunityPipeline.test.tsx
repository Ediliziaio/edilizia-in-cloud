import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Participation, Tender } from '../types';
import { OpportunityPipeline } from './OpportunityPipeline';
import { inOpportunityScope, opportunityPhase, opportunityPhaseFilter, type OpportunityPhase } from './opportunity-pipeline';

afterEach(cleanup);
const tender = (id: string, kind = 'gara_aperta') => ({ id, title: `Gara ${id}`, kind, base_amount: 1000, deadline_date: '2020-01-01' }) as Tender;
const participation = (tender_id: string, stage: Participation['stage']) => ({ id: `p-${tender_id}`, tender_id, stage }) as Participation;

it('usa lo stato registrato e distingue nuove gare, pronte, presentate ed esiti senza chiudere quelle scadute', () => {
 expect(opportunityPhase(tender('nuova'))).toBe('nuove');
 expect(opportunityPhase(tender('esito', 'esito'))).toBe('concluse');
 for (const stage of ['in_valutazione', 'in_preparazione', 'in_revisione', 'pronta', 'presentata'] as const) {
  expect(opportunityPhase(tender(stage), participation(stage, stage))).toBe(stage);
 }
 for (const stage of ['esito', 'ritirata', 'non_partecipare'] as const) {
  expect(opportunityPhase(tender(stage), participation(stage, stage))).toBe('concluse');
 }
 expect(opportunityPhaseFilter('non-valida')).toBe('');
});

const tenders = [tender('nuova'), tender('lavoro'), tender('esito', 'esito')];
const participations = new Map([['lavoro', participation('lavoro', 'in_preparazione')]]);
function Harness() {
 const [phase, setPhase] = useState<OpportunityPhase | ''>('');
 return <OpportunityPipeline tenders={tenders} participations={participations} selectedPhase={phase} onPhase={setPhase}
  renderCard={t => <li key={t.id}><a href={participations.has(t.id) ? `/partecipazioni/p-${t.id}` : `/procedure/${t.id}`}>{t.title}</a></li>} />;
}

it('mostra conteggi e collegamenti di gestione senza duplicare le fasi', () => {
 render(<Harness />);
 expect(screen.getByRole('button', { name: 'Preparazione: 1 gara' })).toHaveAttribute('aria-pressed', 'false');
 expect(screen.getByRole('region', { name: 'Concluse · 1 gara' })).toBeInTheDocument();
 expect(screen.getByRole('link', { name: 'Gara lavoro' })).toHaveAttribute('href', '/partecipazioni/p-lavoro');
 expect(screen.getAllByRole('heading')).toHaveLength(7);
});
it('filtra una fase e permette di tornare a tutte le gare', () => {
 render(<Harness />);
 fireEvent.click(screen.getByRole('button', { name: 'Preparazione: 1 gara' }));
 expect(screen.getAllByRole('link')).toHaveLength(1);
 fireEvent.click(screen.getByRole('button', { name: 'Mostra tutte le fasi' }));
 expect(screen.getAllByRole('link')).toHaveLength(3);
 fireEvent.click(screen.getByRole('checkbox', { name: 'Mostra fasi vuote' }));
 expect(screen.getAllByRole('heading')).toHaveLength(3);
});
it('comprime una fase senza perdere gare, conteggi o destinazioni',()=>{
 render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Comprimi Preparazione'}));
 expect(screen.queryByRole('link',{name:'Gara lavoro'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Espandi Preparazione'}));
 expect(screen.getByRole('link',{name:'Gara lavoro'})).toHaveAttribute('href','/partecipazioni/p-lavoro');
});
it('separa disponibili, lavorazione ed archivio senza perdere gli scaduti mai avviati',()=>{
 const available={...tender('nuova'),deadline_date:'2099-12-20'};
 expect(inOpportunityScope('disponibili',available)).toBe(true);
 expect(inOpportunityScope('disponibili',tender('scaduta'))).toBe(false);
 expect(inOpportunityScope('concluse',tender('scaduta'))).toBe(true);
 expect(inOpportunityScope('disponibili',available,participation('nuova','in_preparazione'))).toBe(false);
 expect(inOpportunityScope('lavorazione',available,participation('nuova','in_preparazione'))).toBe(true);
 expect(inOpportunityScope('lavorazione',available,participation('nuova','ritirata'))).toBe(false);
 expect(inOpportunityScope('concluse',available,participation('nuova','ritirata'))).toBe(true);
 expect(inOpportunityScope('concluse',tender('esito','esito'))).toBe(true);
});
it('ogni gara compare in una sola area, anche con termini ignoti o scaduti',()=>{
 const cases=[
  {t:{...tender('aperta'),deadline_date:'2099-12-10'}},
  {t:{...tender('senza-termine'),deadline_date:null}},
  {t:tender('scaduta')},
  {t:tender('scaduta-attiva'),p:participation('scaduta-attiva','in_preparazione')},
  {t:tender('presentata'),p:participation('presentata','presentata')},
  {t:tender('ritirata'),p:participation('ritirata','ritirata')},
  {t:tender('non-partecipata'),p:participation('non-partecipata','non_partecipare')},
  {t:tender('esito','esito')},
 ];
 for(const {t,p} of cases){
  const scopes=['disponibili','lavorazione','concluse'] as const;
  expect(scopes.filter(scope=>inOpportunityScope(scope,t as Tender,p))).toHaveLength(1);
 }
 expect(inOpportunityScope('lavorazione',cases[3].t,cases[3].p)).toBe(true);
});
