import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {subappaltatoriAuthorization,SUBAPPALTATORI_ACTIONS} from '@/lib/authorization/subappaltatoriAccess';
type K=keyof typeof SUBAPPALTATORI_ACTIONS;
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[SUBAPPALTATORI_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true,can_view_subappaltatori:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=subappaltatoriAuthorization(mapDbRowToPermissions(row.permissions));
  expect([r.scheda,r.contratto,r.sal,r.verbali].every(Boolean)).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie la sua parte; la scheda negata toglie tutto; l’amministratore resta',()=>{
 expect(subappaltatoriAuthorization({...base(),actionPolicy:policy({sal:'deny',contratto:'allow'})})).toMatchObject({scheda:true,contratto:true,sal:false,verbali:true,hasOverride:true});
 const r=subappaltatoriAuthorization({...base(),actionPolicy:policy({scheda:'deny'})});
 expect([r.scheda,r.contratto,r.sal,r.verbali]).toEqual([false,false,false,false]);
 expect(subappaltatoriAuthorization({...base(),isAdmin:true,actionPolicy:policy({scheda:'deny'})}).sal).toBe(true);
});
it('in attesa del contesto non si mostra ciò che ha una regola',()=>{
 const r=subappaltatoriAuthorization({...base(),actionPolicy:policy({verbali:'deny'})},true);
 expect([r.contratto,r.verbali]).toEqual([true,false]);
});
