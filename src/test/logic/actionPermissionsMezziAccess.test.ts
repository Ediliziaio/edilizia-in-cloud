import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {mezziAuthorization,MEZZI_ACTIONS} from '@/lib/authorization/mezziAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
const policy=(rules:Partial<Record<keyof typeof MEZZI_ACTIONS,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[MEZZI_ACTIONS[k as keyof typeof MEZZI_ACTIONS],{decision:d,scope:'company' as const}]))});
const decideFrom=(p:{actionPolicy:ReturnType<typeof policy>})=>(id:string,legacy:boolean):AuthorizationResult=>{
 const d=(p.actionPolicy.actions as Record<string,{decision:string}>)[id]?.decision;
 return {allowed:d==='deny'?false:d==='allow'?true:legacy,reason:'explicit-allow'};
};

it.each([previous,current])('senza regole esplicite ogni utente reale vede e scrive esattamente come oggi',cohort=>{
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=mezziAuthorization(p,inherit);
  expect(r.read).toBe(p.canViewMezzi);
  for(const w of [r.crea,r.modifica,r.assegna,r.manutenzione,r.archivia])expect(w).toBe(p.canEditMezzi);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni azione si nega da sola, e «consenti» non supera il permesso nativo',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_mezzi:true,can_edit_mezzi:true});
 const p={...base,actionPolicy:policy({modifica:'deny',archivia:'deny'})};
 expect(mezziAuthorization(p,decideFrom(p))).toMatchObject({read:true,crea:true,modifica:false,assegna:true,manutenzione:true,archivia:false,hasOverride:true});
 const lettore={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_mezzi:true,can_edit_mezzi:false}),actionPolicy:policy({crea:'allow'})};
 expect(mezziAuthorization(lettore,decideFrom(lettore)).crea).toBe(false);
});
it('consultazione negata: niente lettura né scritture; in attesa del contesto, niente azioni con regola',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_mezzi:true,can_edit_mezzi:true});
 const p={...base,actionPolicy:policy({read:'deny',crea:'allow'})};
 const r=mezziAuthorization(p,decideFrom(p));
 expect([r.read,r.crea,r.modifica,r.assegna,r.manutenzione,r.archivia]).toEqual([false,false,false,false,false,false]);
 const q={...base,actionPolicy:policy({assegna:'deny'})};
 const attesa=mezziAuthorization(q,decideFrom(q),true);
 expect([attesa.crea,attesa.assegna]).toEqual([true,false]);
});
