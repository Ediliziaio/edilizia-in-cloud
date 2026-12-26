import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {magazzinoAuthorization,MAGAZZINO_ACTIONS} from '@/lib/authorization/magazzinoAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
const policy=(rules:Partial<Record<keyof typeof MAGAZZINO_ACTIONS,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[MAGAZZINO_ACTIONS[k as keyof typeof MAGAZZINO_ACTIONS],{decision:d,scope:'company' as const}]))});
const decideFrom=(p:{actionPolicy:ReturnType<typeof policy>})=>(id:string,legacy:boolean):AuthorizationResult=>{
 const d=(p.actionPolicy.actions as Record<string,{decision:string}>)[id]?.decision;
 return {allowed:d==='deny'?false:d==='allow'?true:legacy,reason:'explicit-allow'};
};

it.each([previous,current])('senza regole esplicite ogni utente reale vede e scrive esattamente come oggi',cohort=>{
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=magazzinoAuthorization(p,inherit);
  expect(r.read).toBe(p.canViewWarehouse);
  for(const w of [r.carico,r.scarico,r.trasferimento,r.rettifica,r.catalogo])expect(w).toBe(p.canEditWarehouse);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni azione si nega da sola, e «consenti» non supera il permesso nativo',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_warehouse:true,can_edit_warehouse:true});
 const p={...base,actionPolicy:policy({scarico:'deny',catalogo:'deny'})};
 expect(magazzinoAuthorization(p,decideFrom(p))).toMatchObject({read:true,carico:true,scarico:false,trasferimento:true,rettifica:true,catalogo:false,hasOverride:true});
 const lettore={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_warehouse:true,can_edit_warehouse:false}),actionPolicy:policy({carico:'allow'})};
 expect(magazzinoAuthorization(lettore,decideFrom(lettore)).carico).toBe(false);
});
it('consultazione negata: niente lettura né scritture; in attesa del contesto, niente azioni con regola',()=>{
 const base=mapDbRowToPermissions({permessi_dettagliati:true,can_view_warehouse:true,can_edit_warehouse:true});
 const p={...base,actionPolicy:policy({read:'deny',carico:'allow'})};
 const r=magazzinoAuthorization(p,decideFrom(p));
 expect([r.read,r.carico,r.scarico,r.trasferimento,r.rettifica,r.catalogo]).toEqual([false,false,false,false,false,false]);
 const q={...base,actionPolicy:policy({trasferimento:'deny'})};
 const attesa=magazzinoAuthorization(q,decideFrom(q),true);
 expect([attesa.carico,attesa.trasferimento]).toEqual([true,false]);
});
