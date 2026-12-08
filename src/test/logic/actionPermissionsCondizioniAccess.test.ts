import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {condizioniAuthorization,CONDIZIONI_ACTIONS} from '@/lib/authorization/condizioniAccess';
type K=keyof typeof CONDIZIONI_ACTIONS;
const keys=Object.keys(CONDIZIONI_ACTIONS)as K[];
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[CONDIZIONI_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=condizioniAuthorization(mapDbRowToPermissions(row.permissions));
  expect(keys.every(k=>r[k])).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie la sua azione; la consultazione negata toglie l’archivio; l’amministratore resta',()=>{
 const ultima=keys[keys.length-1];
 const r=condizioniAuthorization({...base(),actionPolicy:policy({[ultima]:'deny'})});
 expect(keys.map(k=>r[k])).toEqual(keys.map(k=>k!==ultima));
 expect(r.hasOverride).toBe(true);
 const n=condizioniAuthorization({...base(),actionPolicy:policy({read:'deny'})});
 // Riscrivere sul documento non passa dall'archivio dei modelli.
 expect(keys.filter(k=>n[k])).toEqual(['riscrivi']);
 expect(condizioniAuthorization({...base(),isAdmin:true,actionPolicy:policy({read:'deny'})})[ultima]).toBe(true);
 expect(condizioniAuthorization({...base(),actionPolicy:policy({[ultima]:'allow'})},true)[ultima]).toBe(false);
 expect(condizioniAuthorization({...base(),actionPolicy:policy({[ultima]:'allow'})},true)[keys[1]]).toBe(true);
});
