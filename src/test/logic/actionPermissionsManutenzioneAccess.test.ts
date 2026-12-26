import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {manutenzioneAuthorization,MANUTENZIONE_ACTIONS} from '@/lib/authorization/manutenzioneAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
const policy=(rules:Partial<Record<keyof typeof MANUTENZIONE_ACTIONS,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[MANUTENZIONE_ACTIONS[k as keyof typeof MANUTENZIONE_ACTIONS],{decision:d,scope:'company' as const}]))});
const decideFrom=(p:{actionPolicy:ReturnType<typeof policy>})=>(id:string,legacy:boolean):AuthorizationResult=>{
 const d=(p.actionPolicy.actions as Record<string,{decision:string}>)[id]?.decision;
 return {allowed:d==='deny'?false:d==='allow'?true:legacy,reason:'explicit-allow'};
};

it.each([previous,current])('senza regole esplicite ogni utente reale vede e scrive esattamente come oggi',cohort=>{
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=manutenzioneAuthorization(p,inherit);
  expect(r.read).toBe(p.canViewManutenzione);
  for(const w of [r.crea,r.modifica,r.programma,r.archivia])expect(w).toBe(p.canViewManutenzione&&(p.isAdmin||!p.solaLettura));
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni azione si nega da sola, e «consenti» non supera il permesso nativo',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_manutenzione:true});
 const p={...base,actionPolicy:policy({modifica:'deny',archivia:'deny'})};
 expect(manutenzioneAuthorization(p,decideFrom(p))).toMatchObject({read:true,crea:true,modifica:false,programma:true,archivia:false,hasOverride:true});
 const senza={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_manutenzione:false}),actionPolicy:policy({crea:'allow'})};
 expect(manutenzioneAuthorization(senza,decideFrom(senza)).crea).toBe(false);
});
it('consultazione negata: niente lettura né scritture; in attesa del contesto, niente azioni con regola',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_manutenzione:true});
 const p={...base,actionPolicy:policy({read:'deny',crea:'allow'})};
 const r=manutenzioneAuthorization(p,decideFrom(p));
 expect([r.read,r.crea,r.modifica,r.programma,r.archivia]).toEqual([false,false,false,false,false]);
 const q={...base,actionPolicy:policy({programma:'deny'})};
 const attesa=manutenzioneAuthorization(q,decideFrom(q),true);
 expect([attesa.crea,attesa.programma]).toEqual([true,false]);
});
