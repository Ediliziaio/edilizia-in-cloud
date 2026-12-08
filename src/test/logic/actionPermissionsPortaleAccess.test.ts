import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {portaleAuthorization,PORTALE_ACTIONS} from '@/lib/authorization/portaleAccess';
type K=keyof typeof PORTALE_ACTIONS;
const keys=Object.keys(PORTALE_ACTIONS)as K[];
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[PORTALE_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=portaleAuthorization(mapDbRowToPermissions(row.permissions));
  expect(keys.every(k=>r[k])).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie solo il suo file; l’amministratore resta',()=>{
 for(const k of keys){
  const r=portaleAuthorization({...base(),actionPolicy:policy({[k]:'deny'})});
  expect(keys.map(x=>r[x])).toEqual(keys.map(x=>x!==k));
  expect(r.hasOverride).toBe(true);
 }
 expect(portaleAuthorization({...base(),isAdmin:true,actionPolicy:policy({crea:'deny'})}).crea).toBe(true);
 expect(portaleAuthorization({...base(),actionPolicy:policy({crea:'allow'})},true).crea).toBe(false);
 expect(portaleAuthorization({...base(),actionPolicy:policy({crea:'allow'})},true).modifica).toBe(true);
});
