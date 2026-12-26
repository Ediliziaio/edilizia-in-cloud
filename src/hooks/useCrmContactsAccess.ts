import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useActionPermissions } from '@/contexts/ActionPermissionsContext';
import { useEffectiveCompanyId } from '@/hooks/useEffectiveCompanyId';
export interface ContactAccessSource { assigned_to?: string | null; call_center_id?: string | null; follower_id?: string | null }
/** Hints only. Every finite endpoint rechecks the persisted contact and scope;
 * child modules, exports and values retain their own independent authority. */
export function useCrmContactsAccess(row?: ContactAccessSource) {
 const {user}=useAuth();const p=usePermissions();const company=useEffectiveCompanyId();const {decide,loading:pending}=useActionPermissions();
 const loading=p.isLoading||pending===true;
 const source={ownerUserId:row?.assigned_to??user?.id,assignedUserIds:[row?.assigned_to,row?.call_center_id,row?.follower_id].filter((x):x is string=>!!x),domainAllowed:true,legacyScopeAllowed:true};
 const d=(n:number,native:boolean)=>decide('can_view_marketing_contacts.'+n,native,source);
 const verified=!loading&&!p.actionPolicyInvalid&&!!user?.id;
 const decision=(n:number)=>d(n,n===1?p.canViewMarketingContacts:p.canEditMarketingContacts);
 const positive=(n:number)=>!p.isAdmin&&p.actionPolicy?.actions['can_view_marketing_contacts.'+n]?.decision==='allow';
 const readSource=(n:number)=>positive(n)&&(decision(n).allowed||decision(n).reason==='read-only');
 const sourceIntent=readSource(1)?'read':readSource(3)?'modify':readSource(4)?'assign':readSource(7)?'delete':undefined;
 const key=JSON.stringify([user?.id,company,p.isAdmin,p.solaLettura,p.actionPolicyInvalid,p.actionPermissionsRevision,[1,2,3,4,5,7].map(n=>p.actionPolicy?.actions['can_view_marketing_contacts.'+n])]);
 return {company,key,loading,positive,sourceIntent,read:verified&&decision(1).allowed,create:verified&&decision(2).allowed,modify:verified&&decision(3).allowed,assign:verified&&decision(4).allowed,import:verified&&decision(5).allowed,delete:verified&&decision(7).allowed,
  nativeRead:verified&&p.canViewMarketingContacts&&d(1,true).allowed,
  sourceRead:verified&&(decision(1).allowed||!!sourceIntent),
  // New contact fields do not authorize a custom-field child or an email/WA action.
  nativeModify:verified&&p.canEditMarketingContacts&&d(3,true).allowed,
 };
}
