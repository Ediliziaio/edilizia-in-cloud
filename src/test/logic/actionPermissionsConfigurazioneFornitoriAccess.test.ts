import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {configurazioneFornitoriAuthorization,CONFIGURAZIONE_FORNITORI_ACTIONS} from '@/lib/authorization/configurazioneFornitoriAccess';
type K=keyof typeof CONFIGURAZIONE_FORNITORI_ACTIONS;
const policy=(rules:Partial<Record<K,'allow'|'deny'>>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[CONFIGURAZIONE_FORNITORI_ACTIONS[k as K],{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const r=configurazioneFornitoriAuthorization(mapDbRowToPermissions(row.permissions));
  expect(r.read&&r.modifica).toBe(true);
  expect(r.hasOverride).toBe(false);
 }
});
it('modificare negata toglie solo la modifica; consultare negata toglie tutto; l’amministratore resta',()=>{
 expect(configurazioneFornitoriAuthorization({...base(),actionPolicy:policy({modifica:'deny'})})).toMatchObject({read:true,modifica:false,hasOverride:true});
 expect(configurazioneFornitoriAuthorization({...base(),actionPolicy:policy({read:'deny'})})).toMatchObject({read:false,modifica:false});
 expect(configurazioneFornitoriAuthorization({...base(),isAdmin:true,actionPolicy:policy({read:'deny'})}).modifica).toBe(true);
 expect(configurazioneFornitoriAuthorization({...base(),actionPolicy:policy({modifica:'allow'})},true).read).toBe(true);
 expect(configurazioneFornitoriAuthorization({...base(),actionPolicy:policy({modifica:'allow'})},true).modifica).toBe(false);
});
