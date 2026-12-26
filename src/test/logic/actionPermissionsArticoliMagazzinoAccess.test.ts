import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {articoliMagazzinoAuthorization,ARTICOLI_MAGAZZINO_ACTIONS} from '@/lib/authorization/articoliMagazzinoAccess';
type K=keyof typeof ARTICOLI_MAGAZZINO_ACTIONS;
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[ARTICOLI_MAGAZZINO_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=articoliMagazzinoAuthorization(mapDbRowToPermissions(row.permissions));
  expect([r.read,r.crea,r.elimina].every(Boolean)).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie la sua azione; la consultazione negata toglie tutto; l’amministratore resta',()=>{
 expect(articoliMagazzinoAuthorization({...base(),actionPolicy:policy({elimina:'deny',crea:'allow'})})).toMatchObject({read:true,crea:true,elimina:false,hasOverride:true});
 const r=articoliMagazzinoAuthorization({...base(),actionPolicy:policy({read:'deny'})});
 expect([r.read,r.crea,r.elimina]).toEqual([false,false,false]);
 expect(articoliMagazzinoAuthorization({...base(),isAdmin:true,actionPolicy:policy({read:'deny'})}).crea).toBe(true);
 expect(articoliMagazzinoAuthorization({...base(),actionPolicy:policy({elimina:'deny'})},true).crea).toBe(true);
 expect(articoliMagazzinoAuthorization({...base(),actionPolicy:policy({elimina:'deny'})},true).elimina).toBe(false);
});
