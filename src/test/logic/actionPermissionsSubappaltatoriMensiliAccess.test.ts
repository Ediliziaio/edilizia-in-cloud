import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {subappaltatoriMensiliAuthorization,SUB_MENSILI_ACTIONS} from '@/lib/authorization/subappaltatoriMensiliAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
type K=keyof typeof SUB_MENSILI_ACTIONS;
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[SUB_MENSILI_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const decideFrom=(p:{actionPolicy:ReturnType<typeof policy>})=>(id:string,legacy:boolean):AuthorizationResult=>{
 const d=(p.actionPolicy.actions as Record<string,{decision:string}>)[id]?.decision;
 return {allowed:d==='deny'?false:d==='allow'?true:legacy,reason:'explicit-allow'};
};
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true,can_view_subappaltatori_amministrazione:true});

it.each([previous,current])('senza regole esplicite ogni utente reale vede e scrive esattamente come oggi',cohort=>{
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=subappaltatoriMensiliAuthorization(p,inherit);
  expect(r.read).toBe(p.canViewSubappaltatoriAmministrazione);
  expect(r.stato).toBe(p.canViewSubappaltatoriAmministrazione);
  for(const w of [r.carica,r.verifica,r.sostituisci])expect(w).toBe(p.canViewSubappaltatoriAmministrazione&&(p.isAdmin||!p.solaLettura));
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni azione si nega da sola, e «consenti» non supera il permesso nativo',()=>{
 const p={...base(),actionPolicy:policy({verifica:'deny',stato:'deny'})};
 expect(subappaltatoriMensiliAuthorization(p,decideFrom(p))).toMatchObject({read:true,carica:true,verifica:false,sostituisci:true,stato:false,hasOverride:true});
 const senza={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_subappaltatori_amministrazione:false}),actionPolicy:policy({carica:'allow'})};
 expect(subappaltatoriMensiliAuthorization(senza,decideFrom(senza)).carica).toBe(false);
});
it('consultazione negata: niente; sola lettura: si consulta soltanto',()=>{
 const p={...base(),actionPolicy:policy({read:'deny',carica:'allow'})};
 const r=subappaltatoriMensiliAuthorization(p,decideFrom(p));
 expect([r.read,r.carica,r.verifica,r.sostituisci,r.stato]).toEqual([false,false,false,false,false]);
 const sola=mapDbRowToPermissions({permessi_dettagliati:true,can_view_subappaltatori_amministrazione:true,sola_lettura:true});
 const s=subappaltatoriMensiliAuthorization(sola,inherit);
 expect([s.read,s.carica,s.verifica,s.stato]).toEqual([true,false,false,true]);
});
