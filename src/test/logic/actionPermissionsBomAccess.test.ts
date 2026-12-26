import {it,expect} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {bomAuthorization,BOM_ACTIONS,canEnterBomDecompositions} from '@/lib/authorization/bomAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
it.each([previous,current])('preserves every no-override material and measurement capability in the independent current cohort',cohort=>{
 expect(cohort.cases.filter(row=>row.expected.canValidateBom&&!row.expected.canViewOrders)).toEqual([]);
 for(const row of cohort.cases){
  const mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(row.roles[0])?senzaScritture(mapped):mapped,r=bomAuthorization(p,'actor',inherit);
  expect(r.read).toBe(true);expect(r.correct('bozza')).toBe(p.canEditOrders);expect(r.correct('da_validare')).toBe(p.canValidateBom);expect(r.correct('validata')).toBe(false);
  expect(r.prepare).toBe(p.canEditOrders||p.canValidateBom);expect([r.validate,r.reject,r.approveDecomposition]).toEqual([p.canValidateBom,p.canValidateBom,p.canValidateBom]);
  expect(r.editMeasurements).toBe((p.canEditOrders||p.canValidateBom)&&!p.solaLettura);expect(r.confirmMeasurements).toBe(p.canValidateBom&&!p.solaLettura);expect(r.hasOverride).toBe(false);expect(canEnterBomDecompositions(p,'actor',inherit)).toBe(p.canViewOrders);
 }
});
it('separates correction, validation, rejection and decomposition approval instead of OR-ing the former broad flag',()=>{
 const p={...mapDbRowToPermissions({permessi_dettagliati:true,can_validate_bom:false,can_edit_orders:false}),actionPolicy:{version:1 as const,actions:{
  [BOM_ACTIONS.correct]:{decision:'allow' as const,scope:'company' as const},[BOM_ACTIONS.validate]:{decision:'deny' as const,scope:'company' as const},[BOM_ACTIONS.reject]:{decision:'allow' as const,scope:'company' as const},[BOM_ACTIONS.approveDecomposition]:{decision:'deny' as const,scope:'company' as const},
 }}};
 const decide=(id:string,legacy:boolean):AuthorizationResult=>({allowed:p.actionPolicy.actions[id as keyof typeof p.actionPolicy.actions]?.decision==='allow'||(!p.actionPolicy.actions[id as keyof typeof p.actionPolicy.actions]&&legacy),reason:'explicit-allow'});
 const result=bomAuthorization(p,'actor',decide);
 expect([result.correct('bozza'),result.correct('da_validare'),result.correct('validata'),result.validate,result.reject,result.approveDecomposition]).toEqual([true,true,false,false,true,false]);
 expect(bomAuthorization(p,'actor',decide,true).correct('bozza')).toBe(false);
 expect(bomAuthorization({...p,solaLettura:true},'actor',decide).correct('bozza')).toBe(false);
});

it('provides standalone proposal approval navigation without adding the Orders workspace or compound-source capabilities',()=>{
 const p={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_orders:false,can_validate_bom:false,can_edit_orders:false}),actionPolicy:{version:1 as const,actions:{[BOM_ACTIONS.approveDecomposition]:{decision:'allow' as const,scope:'company' as const}}}};
 const decide=(id:string,legacy:boolean):AuthorizationResult=>({allowed:id===BOM_ACTIONS.approveDecomposition||legacy,reason:'explicit-allow'});
 expect(canEnterBomDecompositions(p,'actor',()=>({allowed:false,reason:'unavailable-action'}))).toBe(true);
 expect(canEnterBomDecompositions(p,'actor',decide)).toBe(true);expect(canEnterBomDecompositions(p,'actor',decide,true)).toBe(false);
 expect(canEnterBomDecompositions({...p,solaLettura:true},'actor',decide)).toBe(false);expect(p.canViewOrders).toBe(false);
 expect(bomAuthorization(p,'actor',decide).confirmMeasurements).toBe(false);expect(bomAuthorization(p,'actor',decide).editMeasurements).toBe(false);
});
