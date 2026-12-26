import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {firmaElettronicaAuthorization,FIRMA_ACTIONS} from '@/lib/authorization/firmaElettronicaAccess';
type K=keyof typeof FIRMA_ACTIONS;
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[FIRMA_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});

it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=firmaElettronicaAuthorization(mapDbRowToPermissions(row.permissions));
  expect([r.read,r.prepara,r.invia,r.esito,r.annulla].every(Boolean)).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('conta solo il «nega»; la consultazione negata toglie tutto; l’amministratore non si tocca',()=>{
 expect(firmaElettronicaAuthorization({...base(),actionPolicy:policy({invia:'deny',esito:'allow'})})).toMatchObject({read:true,prepara:true,invia:false,esito:true,annulla:true,hasOverride:true});
 const r=firmaElettronicaAuthorization({...base(),actionPolicy:policy({read:'deny'})});
 expect([r.read,r.prepara,r.invia,r.esito,r.annulla]).toEqual([false,false,false,false,false]);
 expect(firmaElettronicaAuthorization({...base(),isAdmin:true,actionPolicy:policy({read:'deny'})}).invia).toBe(true);
});
it('in attesa del contesto, niente azioni con regola; regole illeggibili: niente',()=>{
 const r=firmaElettronicaAuthorization({...base(),actionPolicy:policy({annulla:'deny'})},true);
 expect([r.prepara,r.annulla]).toEqual([true,false]);
 expect(firmaElettronicaAuthorization({...base(),actionPolicyInvalid:true}).read).toBe(false);
});
