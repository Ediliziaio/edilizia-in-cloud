import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {interventiAuthorization,INTERVENTI_ACTIONS} from '@/lib/authorization/interventiAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
const policy=(rules:Partial<Record<keyof typeof INTERVENTI_ACTIONS,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[INTERVENTI_ACTIONS[k as keyof typeof INTERVENTI_ACTIONS],{decision:d,scope:'company' as const}]))});
const decideFrom=(p:{actionPolicy:ReturnType<typeof policy>})=>(id:string,legacy:boolean):AuthorizationResult=>{
 const d=(p.actionPolicy.actions as Record<string,{decision:string}>)[id]?.decision;
 return {allowed:d==='deny'?false:d==='allow'?true:legacy,reason:'explicit-allow'};
};

it.each([previous,current])('senza regole esplicite ogni utente reale vede e scrive esattamente come oggi',cohort=>{
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=interventiAuthorization(p,inherit);
  expect(r.read).toBe(p.canViewInterventi);
  // Senza regole l'intervento non toglie niente: decidono le azioni del ticket.
  for(const w of [r.programma,r.assegna,r.esegui,r.chiudi])expect(w).toBe(!p.isLoading);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni azione si nega da sola; senza can_edit_tickets nessuna scrittura, anche con «consenti»',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_interventi:true,can_view_tickets:true,can_edit_tickets:true});
 const p={...base,actionPolicy:policy({esegui:'deny',chiudi:'deny'})};
 expect(interventiAuthorization(p,decideFrom(p))).toMatchObject({read:true,programma:true,assegna:true,esegui:false,chiudi:false,hasOverride:true});
 const lettore={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_interventi:true,can_view_tickets:true,can_edit_tickets:false}),actionPolicy:policy({programma:'allow'})};
 expect(interventiAuthorization(lettore,decideFrom(lettore)).programma).toBe(false);
});
it('senza can_view_interventi e senza regole l’intervento si chiude come oggi',()=>{
 const p=mapDbRowToPermissions({permessi_dettagliati:true,can_view_tickets:true,can_edit_tickets:true,can_view_interventi:false});
 expect(interventiAuthorization(p,inherit)).toMatchObject({read:false,programma:true,assegna:true,esegui:true,chiudi:true});
});
it('consultazione negata: niente lettura né scritture; in attesa del contesto, niente azioni con regola',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_interventi:true,can_view_tickets:true,can_edit_tickets:true});
 const p={...base,actionPolicy:policy({read:'deny',programma:'allow'})};
 const r=interventiAuthorization(p,decideFrom(p));
 expect([r.read,r.programma,r.assegna,r.esegui,r.chiudi]).toEqual([false,false,false,false,false]);
 const q={...base,actionPolicy:policy({assegna:'deny'})};
 const attesa=interventiAuthorization(q,decideFrom(q),true);
 expect([attesa.programma,attesa.assegna]).toEqual([true,false]);
});
