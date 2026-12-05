import {expect,it} from 'vitest';
import previous from '../fixtures/authorization-current-snapshots.json';
import current from '../fixtures/authorization-current-snapshots-20261205.json';
import {mapDbRowToPermissions,senzaScritture} from '@/hooks/usePermissions';
import {canEnterWorkDiary,workReportAuthorization,WORK_REPORT_ACTIONS} from '@/lib/authorization/workReportAccess';
import type {AuthorizationResult} from '../../../shared/authorization/types';
const inherit=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:'legacy'});
it.each([previous,current])('preserves the independent native own-report paths and office decisions for every no-override cohort',cohort=>{
 for(const row of cohort.cases){
  const role=row.roles[0],mapped=mapDbRowToPermissions(row.permissions),p=['employee','subcontractor'].includes(role)?senzaScritture(mapped):mapped;
  const result=workReportAuthorization(p,'actual-actor',role,inherit);
  expect([result.create,result.edit,result.send,result.journal,result.others],`shape ${row.sample}`).toEqual([true,true,true,true,true]);
  const office=p.canEditOrders&&['company_admin','company_staff','super_admin'].includes(role);
  expect([result.approve('other'),result.reject('other'),result.annul('other'),result.correct('other')]).toEqual([office,office,office,office]);
  expect(canEnterWorkDiary(p)).toBe(p.canViewGiornaleLavori);
 }
});
it('keeps sending separate from editing, preserves own office commands under deny5 and prevents self approval',()=>{
 const p={...mapDbRowToPermissions({permessi_dettagliati:true,can_edit_orders:false}),actionPolicy:{version:1 as const,actions:{
  [WORK_REPORT_ACTIONS.journal]:{decision:'deny' as const,scope:'company' as const},[WORK_REPORT_ACTIONS.edit]:{decision:'deny' as const,scope:'own' as const},
  [WORK_REPORT_ACTIONS.send]:{decision:'allow' as const,scope:'own' as const},[WORK_REPORT_ACTIONS.others]:{decision:'deny' as const,scope:'company' as const},
  [WORK_REPORT_ACTIONS.annul]:{decision:'allow' as const,scope:'company' as const},[WORK_REPORT_ACTIONS.correct]:{decision:'allow' as const,scope:'company' as const},
 }}};
 const decide=(id:string,legacy:boolean):AuthorizationResult=>({allowed:p.actionPolicy.actions[id as keyof typeof p.actionPolicy.actions]?.decision==='allow'||(!p.actionPolicy.actions[id as keyof typeof p.actionPolicy.actions]&&legacy),reason:'explicit-allow'});
 const result=workReportAuthorization(p,'actor','company_staff',decide);
 expect([result.journal,result.edit,result.send,result.approve('actor'),result.annul('actor'),result.correct('actor'),result.correct('other')]).toEqual([false,false,true,false,true,true,false]);
 expect(workReportAuthorization(p,'actor','company_staff',decide,true).send).toBe(false);
 expect(workReportAuthorization({...p,solaLettura:true},'actor','company_staff',decide).send).toBe(false);
});
