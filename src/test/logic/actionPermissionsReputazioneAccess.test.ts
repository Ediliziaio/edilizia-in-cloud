import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {reputazioneAuthorization,REPUTAZIONE_ACTIONS} from '@/lib/authorization/reputazioneAccess';
type K=keyof typeof REPUTAZIONE_ACTIONS;
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[REPUTAZIONE_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=reputazioneAuthorization(mapDbRowToPermissions(row.permissions));
  expect([r.read,r.prepara,r.pubblica,r.gestisci].every(Boolean)).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('ogni «nega» toglie la sua azione; la consultazione negata toglie tutto; l’amministratore resta',()=>{
 expect(reputazioneAuthorization({...base(),actionPolicy:policy({pubblica:'deny',gestisci:'allow'})})).toMatchObject({read:true,prepara:true,pubblica:false,gestisci:true,hasOverride:true});
 const r=reputazioneAuthorization({...base(),actionPolicy:policy({read:'deny'})});
 expect([r.read,r.prepara,r.pubblica,r.gestisci]).toEqual([false,false,false,false]);
 expect(reputazioneAuthorization({...base(),isAdmin:true,actionPolicy:policy({read:'deny'})}).gestisci).toBe(true);
 expect(reputazioneAuthorization({...base(),actionPolicy:policy({gestisci:'deny'})},true).pubblica).toBe(true);
 expect(reputazioneAuthorization({...base(),actionPolicy:policy({gestisci:'deny'})},true).gestisci).toBe(false);
});
