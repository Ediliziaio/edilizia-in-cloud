import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';
import {scontisticaAuthorization,SCONTISTICA_ACTIONS} from '@/lib/authorization/scontisticaAccess';
import {approvaScontiAuthorization,APPROVA_SCONTI_ACTIONS} from '@/lib/authorization/approvaScontiAccess';
const policy=(ids:Record<string,'allow'|'deny'>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(ids).map(([k,d])=>[k,{decision:d,scope:'company' as const}]))});
const base=()=>mapDbRowToPermissions({permessi_dettagliati:true});
it.each([previous,current])('senza regole esplicite nessuno perde niente',cohort=>{
 for(const row of cohort.cases){
  const p=mapDbRowToPermissions(row.permissions);
  const s=scontisticaAuthorization(p),a=approvaScontiAuthorization(p);
  expect([s.read,s.fasce,s.limiti,a.approva,a.imposta].every(Boolean)).toBe(true);
  expect(s.hasOverride||a.hasOverride).toBe(false);
 }
});
it('scontistica: ogni «nega» toglie la sua azione, la consultazione toglie tutto',()=>{
 expect(scontisticaAuthorization({...base(),actionPolicy:policy({[SCONTISTICA_ACTIONS.limiti]:'deny'})})).toMatchObject({read:true,fasce:true,limiti:false});
 expect(scontisticaAuthorization({...base(),actionPolicy:policy({[SCONTISTICA_ACTIONS.read]:'deny'})})).toMatchObject({read:false,fasce:false,limiti:false});
 expect(scontisticaAuthorization({...base(),isAdmin:true,actionPolicy:policy({[SCONTISTICA_ACTIONS.read]:'deny'})}).fasce).toBe(true);
});
it('approvazione sconti: le due azioni sono indipendenti',()=>{
 expect(approvaScontiAuthorization({...base(),actionPolicy:policy({[APPROVA_SCONTI_ACTIONS.approva]:'deny'})})).toMatchObject({approva:false,imposta:true});
 expect(approvaScontiAuthorization({...base(),actionPolicy:policy({[APPROVA_SCONTI_ACTIONS.imposta]:'deny'})})).toMatchObject({approva:true,imposta:false});
 expect(approvaScontiAuthorization({...base(),actionPolicy:policy({[APPROVA_SCONTI_ACTIONS.imposta]:'allow'})},true)).toMatchObject({approva:true,imposta:false});
});
