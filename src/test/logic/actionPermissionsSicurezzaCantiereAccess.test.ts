import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {sicurezzaCantiereAuthorization,SICUREZZA_CANTIERE_ACTIONS} from '@/lib/authorization/sicurezzaCantiereAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
type K=keyof typeof SICUREZZA_CANTIERE_ACTIONS;
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[SICUREZZA_CANTIERE_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const decideFrom=(p:{actionPolicy:ReturnType<typeof policy>})=>(id:string,legacy:boolean):AuthorizationResult=>{
 const d=(p.actionPolicy.actions as Record<string,{decision:string}>)[id]?.decision;
 return {allowed:d==='deny'?false:d==='allow'?true:legacy,reason:'explicit-allow'};
};

it.each([previous,current])('senza regole esplicite ogni utente reale vede e scrive esattamente come oggi',cohort=>{
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=sicurezzaCantiereAuthorization(p,inherit);
  const nativo=p.canViewSicurezzaCantiere||p.isAdmin;
  expect(r.read).toBe(nativo);
  for(const w of [r.carica,r.scadenze,r.psc])expect(w).toBe(nativo&&(p.isAdmin||!p.solaLettura));
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni azione si nega da sola, e «consenti» non supera il permesso nativo',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_sicurezza_cantiere:true});
 const p={...base,actionPolicy:policy({scadenze:'deny'})};
 expect(sicurezzaCantiereAuthorization(p,decideFrom(p))).toMatchObject({read:true,carica:true,scadenze:false,psc:true,hasOverride:true});
 const senza={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_sicurezza_cantiere:false}),actionPolicy:policy({psc:'allow'})};
 expect(sicurezzaCantiereAuthorization(senza,decideFrom(senza)).psc).toBe(false);
});
it('consultazione negata: niente lettura né scritture; in attesa del contesto, niente azioni con regola',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_sicurezza_cantiere:true});
 const p={...base,actionPolicy:policy({read:'deny',psc:'allow'})};
 const r=sicurezzaCantiereAuthorization(p,decideFrom(p));
 expect([r.read,r.carica,r.scadenze,r.psc]).toEqual([false,false,false,false]);
 const q={...base,actionPolicy:policy({carica:'deny'})};
 const attesa=sicurezzaCantiereAuthorization(q,decideFrom(q),true);
 expect([attesa.carica,attesa.psc]).toEqual([false,true]);
});
it('sola lettura: si consulta, non si scrive',()=>{
 const p=mapDbRowToPermissions({permessi_dettagliati:true,can_view_sicurezza_cantiere:true,sola_lettura:true});
 const r=sicurezzaCantiereAuthorization(p,inherit);
 expect([r.read,r.carica,r.scadenze,r.psc]).toEqual([true,false,false,false]);
});
