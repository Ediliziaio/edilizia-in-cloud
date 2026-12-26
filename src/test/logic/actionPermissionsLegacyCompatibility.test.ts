import {describe,expect,it} from 'vitest';
import { derivedAfterSnapshot } from '../../../scripts/authorization/derived-after-snapshot.mjs';
import {mapDbRowToPermissions,readActionMetadata} from '@/hooks/usePermissions';
import snapshots from '../fixtures/authorization-legacy-snapshots.json';
import {parseStoredActionPolicy} from '../../../shared/authorization/policy';

describe('preservation of existing effective permissions across company snapshots',()=>{
 it('matches every effective capability in the 250-row read-only baseline',()=>{
  expect(snapshots.cases).toHaveLength(120);expect(snapshots.cases.reduce((count,row)=>count+row.accounts,0)).toBe(250);
  for(const sample of snapshots.cases){
   expect(mapDbRowToPermissions(sample.permissions),`configuration ${sample.sample}`).toEqual({ ...derivedAfterSnapshot(sample.permissions), ...sample.expected });
   expect(mapDbRowToPermissions({...sample.permissions,action_permissions:null,action_permissions_revision:0})).toEqual({ ...derivedAfterSnapshot(sample.permissions), ...sample.expected });
  }
 });
 it('does not replace derived permissions with raw column values',()=>{
  const permissions=mapDbRowToPermissions({can_view_order_amounts:true,can_view_costs:false,can_manage_purchasing:true,can_view_billing:true,can_view_controllo_gestione:false,can_edit_settings_pricing:true,can_edit_settings_scontistica:false,permessi_dettagliati:false});
  expect(permissions.canViewOrderPaymentStatus).toBe(true);expect(permissions.canViewCosts).toBe(true);expect(permissions.canViewControlloGestione).toBe(true);expect(permissions.canEditSettingsScontistica).toBe(true);
 });
 it('keeps new metadata out of the legacy capability map when no rules are set',()=>{
  expect(readActionMetadata({action_permissions:null,action_permissions_revision:12})).toEqual({});
  expect(readActionMetadata({})).toEqual({});
 });
 it('does not block unrelated work on an old client after an additive catalog release',()=>{
  const stored={version:1,actions:{'future_activity.1':{decision:'deny',scope:'company'},'can_view_orders.3':{decision:'deny',scope:'legacy'}}};
  expect(parseStoredActionPolicy(stored).actions).toEqual({'can_view_orders.3':{decision:'deny',scope:'legacy'}});
  expect(readActionMetadata({action_permissions:stored,action_permissions_revision:1}).actionPolicyInvalid).toBeUndefined();
 });
});
