import { pipelineStages } from '../portfolio';
import { deadlineState } from '../operations';
import type { Participation, Tender } from '../types';

export const opportunityPhases = [
 { id: 'nuove', label: 'Da valutare', color: '#b47633' },
 ...pipelineStages,
 { id: 'concluse', label: 'Concluse', color: '#78818e' },
] as const;
export type OpportunityPhase = typeof opportunityPhases[number]['id'];
export type OpportunityScope = 'disponibili' | 'lavorazione' | 'concluse';
export const opportunityKinds:Record<string,string>={gara_aperta:'Gara aperta',manifestazione:'Manifestazione d’interesse',albo:'Albo fornitori',invito:'Invito privato',esito:'Esito / aggiudicazione'};
export function inOpportunityScope(scope:OpportunityScope,tender:Tender,participation?:Participation,now=new Date()){
 const phase=opportunityPhase(tender,participation);
 if(scope==='disponibili')return !participation&&phase!=='concluse'&&!deadlineState(tender,now).expired;
 if(scope==='lavorazione')return !!participation&&phase!=='concluse';
 return phase==='concluse'||(!participation&&deadlineState(tender,now).expired);
}

export function archiveStatus(tender:Tender,participation?:Participation){
 if(participation?.stage==='ritirata')return 'ritirata';
 if(participation?.stage==='non_partecipare')return 'non_partecipare';
 if(participation?.stage==='esito'||tender.kind==='esito')return 'esito';
 return 'scaduta';
}
export const archiveLabels:Record<ReturnType<typeof archiveStatus>,string>={esito:'Esito registrato',ritirata:'Ritirata',non_partecipare:'Non partecipata',scaduta:'Scaduta · valutazione non avviata'};

export function opportunityPhase(tender: Tender, participation?: Participation): OpportunityPhase {
 if (participation) {
  switch (participation.stage) {
   case 'esito': case 'ritirata': case 'non_partecipare': return 'concluse';
   default: return participation.stage;
  }
 }
 return tender.kind === 'esito' ? 'concluse' : 'nuove';
}

export function opportunityPhaseFilter(value: string | null): OpportunityPhase | '' {
 return opportunityPhases.some(phase => phase.id === value) ? value as OpportunityPhase : '';
}
