import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {personalizzazioneAuthorization,PERSONALIZZAZIONE_ACTIONS} from '@/lib/authorization/personalizzazioneAccess';
type K=keyof typeof PERSONALIZZAZIONE_ACTIONS;
const keys=Object.keys(PERSONALIZZAZIONE_ACTIONS)as K[];
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[PERSONALIZZAZIONE_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=personalizzazioneAuthorization(mapDbRowToPermissions(row.permissions));
  expect(keys.every(k=>r[k])).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie solo la sua azione; l’amministratore resta',()=>{
 for(const k of keys){
  const r=personalizzazioneAuthorization({...base(),actionPolicy:policy({[k]:'deny'})});
  expect(keys.map(x=>r[x])).toEqual(keys.map(x=>x!==k));
  expect(r.hasOverride).toBe(true);
 }
 expect(personalizzazioneAuthorization({...base(),isAdmin:true,actionPolicy:policy({tag:'deny'})}).tag).toBe(true);
 expect(personalizzazioneAuthorization({...base(),actionPolicy:policy({tag:'allow'})},true).tag).toBe(false);
 expect(personalizzazioneAuthorization({...base(),actionPolicy:policy({tag:'allow'})},true).campi).toBe(true);
});
