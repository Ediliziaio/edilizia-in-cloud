import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {ufficioAcquistiAuthorization,UFFICIO_ACQUISTI_ACTIONS} from '@/lib/authorization/ufficioAcquistiAccess';
type K=keyof typeof UFFICIO_ACQUISTI_ACTIONS;
const keys=Object.keys(UFFICIO_ACQUISTI_ACTIONS)as K[];
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[UFFICIO_ACQUISTI_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=ufficioAcquistiAuthorization(mapDbRowToPermissions(row.permissions));
  expect(keys.every(k=>r[k])).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie la sua azione; la consultazione negata toglie tutto; l’amministratore resta',()=>{
 const r=ufficioAcquistiAuthorization({...base(),actionPolicy:policy({conferma:'deny',crea:'allow'})});
 expect(r).toMatchObject({read:true,crea:true,modifica:true,conferma:false,ricezione:true,hasOverride:true});
 expect([r.statoOrdine('inviato'),r.statoOrdine('confermato'),r.statoOrdine('ricevuto'),r.statoOrdine('annullato')]).toEqual([false,false,true,true]);
 const n=ufficioAcquistiAuthorization({...base(),actionPolicy:policy({read:'deny'})});
 expect(keys.map(k=>n[k]).some(Boolean)).toBe(false);
 expect(ufficioAcquistiAuthorization({...base(),isAdmin:true,actionPolicy:policy({read:'deny'})}).crea).toBe(true);
 expect(ufficioAcquistiAuthorization({...base(),actionPolicy:policy({ricezione:'deny'})},true).crea).toBe(true);
 expect(ufficioAcquistiAuthorization({...base(),actionPolicy:policy({ricezione:'deny'})},true).statoOrdine('ricevuto')).toBe(false);
});
