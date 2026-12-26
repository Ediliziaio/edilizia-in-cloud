import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {fornitoriAuthorization,FORNITORI_ACTIONS} from '@/lib/authorization/fornitoriAccess';
type K=keyof typeof FORNITORI_ACTIONS;
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[FORNITORI_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=fornitoriAuthorization(mapDbRowToPermissions(row.permissions));
  expect([r.read,r.crea,r.modifica,r.archivia].every(Boolean)).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie la sua azione; la consultazione negata toglie tutto; l’amministratore resta',()=>{
 expect(fornitoriAuthorization({...base(),actionPolicy:policy({archivia:'deny',crea:'allow'})})).toMatchObject({read:true,crea:true,modifica:true,archivia:false,hasOverride:true});
 const r=fornitoriAuthorization({...base(),actionPolicy:policy({read:'deny'})});
 expect([r.read,r.crea,r.modifica,r.archivia]).toEqual([false,false,false,false]);
 expect(fornitoriAuthorization({...base(),isAdmin:true,actionPolicy:policy({read:'deny'})}).crea).toBe(true);
 expect(fornitoriAuthorization({...base(),actionPolicy:policy({modifica:'deny'})},true).crea).toBe(true);
 expect(fornitoriAuthorization({...base(),actionPolicy:policy({modifica:'deny'})},true).modifica).toBe(false);
});
