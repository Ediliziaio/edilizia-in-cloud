import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {esportaClientiAuthorization,ESPORTA_CLIENTI_ACTIONS} from '@/lib/authorization/esportaClientiAccess';
type K=keyof typeof ESPORTA_CLIENTI_ACTIONS;
const keys=Object.keys(ESPORTA_CLIENTI_ACTIONS)as K[];
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[ESPORTA_CLIENTI_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=esportaClientiAuthorization(mapDbRowToPermissions(row.permissions));
  expect(keys.every(k=>r[k])).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie solo il suo file; l’amministratore resta',()=>{
 for(const k of keys){
  const r=esportaClientiAuthorization({...base(),actionPolicy:policy({[k]:'deny'})});
  expect(keys.map(x=>r[x])).toEqual(keys.map(x=>x!==k));
  expect(r.hasOverride).toBe(true);
 }
 expect(esportaClientiAuthorization({...base(),isAdmin:true,actionPolicy:policy({clienti:'deny'})}).clienti).toBe(true);
 expect(esportaClientiAuthorization({...base(),actionPolicy:policy({clienti:'allow'})},true).clienti).toBe(false);
 expect(esportaClientiAuthorization({...base(),actionPolicy:policy({clienti:'allow'})},true).contatti).toBe(true);
});
