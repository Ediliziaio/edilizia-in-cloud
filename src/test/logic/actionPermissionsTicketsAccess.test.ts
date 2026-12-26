import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {ticketsAuthorization,TICKETS_ACTIONS} from '@/lib/authorization/ticketsAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
const policy=(rules:Partial<Record<keyof typeof TICKETS_ACTIONS,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[TICKETS_ACTIONS[k as keyof typeof TICKETS_ACTIONS],{decision:d,scope:'company' as const}]))});
const decideFrom=(p:{actionPolicy:ReturnType<typeof policy>})=>(id:string,legacy:boolean):AuthorizationResult=>{
 const d=(p.actionPolicy.actions as Record<string,{decision:string}>)[id]?.decision;
 return {allowed:d==='deny'?false:d==='allow'?true:legacy,reason:'explicit-allow'};
};

it.each([previous,current])('senza regole esplicite ogni utente reale vede e scrive esattamente come oggi',cohort=>{
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=ticketsAuthorization(p,inherit);
  expect(r.read).toBe(p.canViewTickets);
  for(const w of [r.apri,r.modifica,r.assegna,r.chiudi])expect(w).toBe(p.canEditTickets);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni azione si nega da sola, e «consenti» non supera il permesso nativo',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_tickets:true,can_edit_tickets:true});
 const p={...base,actionPolicy:policy({modifica:'deny',chiudi:'deny'})};
 expect(ticketsAuthorization(p,decideFrom(p))).toMatchObject({read:true,apri:true,modifica:false,assegna:true,chiudi:false,hasOverride:true});
 const lettore={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_tickets:true,can_edit_tickets:false}),actionPolicy:policy({apri:'allow'})};
 expect(ticketsAuthorization(lettore,decideFrom(lettore)).apri).toBe(false);
});
it('consultazione negata: niente lettura né scritture; in attesa del contesto, niente azioni con regola',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_tickets:true,can_edit_tickets:true});
 const p={...base,actionPolicy:policy({read:'deny',apri:'allow'})};
 const r=ticketsAuthorization(p,decideFrom(p));
 expect([r.read,r.apri,r.modifica,r.assegna,r.chiudi]).toEqual([false,false,false,false,false]);
 const q={...base,actionPolicy:policy({assegna:'deny'})};
 const attesa=ticketsAuthorization(q,decideFrom(q),true);
 expect([attesa.apri,attesa.assegna]).toEqual([true,false]);
});
