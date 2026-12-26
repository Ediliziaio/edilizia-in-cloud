import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResource, AuthorizationResult } from "../../../shared/authorization/types";

export const WORK_REPORT_ACTIONS = {
  journal: "can_view_giornale_lavori.1", create: "can_view_giornale_lavori.2", edit: "can_view_giornale_lavori.3",
  send: "can_view_giornale_lavori.4", others: "can_view_giornale_lavori.5", approve: "can_view_giornale_lavori.6", reject: "can_view_giornale_lavori.7",
  annul: "can_view_giornale_lavori.8", correct: "can_view_giornale_lavori.9",
} as const;
type Decision = (id: string, legacy: boolean, resource?: Partial<Omit<AuthorizationResource, "companyId">>) => AuthorizationResult;
export function canEnterWorkDiary(p: Pick<Permissions,"isAdmin"|"canViewGiornaleLavori"|"actionPolicyInvalid"|"actionPolicy">) {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewGiornaleLavori;
  const rule=p.actionPolicy?.actions[WORK_REPORT_ACTIONS.journal];
  return rule?.decision==="deny" ? false : rule?.decision==="allow" || p.canViewGiornaleLavori;
}
/** Existing native report assignment and workflow are separate prerequisites.
 * Own drafts never acquire a dependency on consulting the office journal. */
export function workReportAuthorization(
  p: Pick<Permissions,"isAdmin"|"isLoading"|"solaLettura"|"canViewGiornaleLavori"|"canEditOrders"|"actionPolicy"|"actionPolicyInvalid">,
  actor: string | null | undefined, role: string | null | undefined, decide: Decision, pending=false,
) {
  const allowed=(action:string,legacy:boolean,write=false,owner?:string|null)=> !p.isLoading && !p.actionPolicyInvalid
    && !(pending && p.actionPolicy?.actions[action]?.decision==="allow")
    && (!write||!p.solaLettura||!p.actionPolicy?.actions[action]||p.actionPolicy.actions[action]?.decision==="inherit")
    && decide(action,legacy,{ownerUserId:owner,domainAllowed:p.actionPolicy?.actions[action]?.decision==="allow" ? !!actor : true,legacyScopeAllowed:true}).allowed;
  const officeRole=["company_admin","company_staff","super_admin"].includes(role??"");
  const office=p.canEditOrders && officeRole;
  const readOthers=p.isAdmin || p.actionPolicy?.actions[WORK_REPORT_ACTIONS.others]?.decision!=="deny";
  const own=(action:string)=>allowed(action,true,true,actor);
  const decision=(action:string,author?:string|null)=>officeRole && readOthers && allowed(action,office,true,author)
    && (p.isAdmin || !author || author!==actor);
  return {
    // This mounted component is also embedded in the existing Commesse page;
    // native row RLS, rather than the standalone menu flag, controls its legacy read.
    journal: allowed(WORK_REPORT_ACTIONS.journal,true),
    others: allowed(WORK_REPORT_ACTIONS.others,true),
    create:own(WORK_REPORT_ACTIONS.create),edit:own(WORK_REPORT_ACTIONS.edit),send:own(WORK_REPORT_ACTIONS.send),
    approve:(author?:string|null)=>decision(WORK_REPORT_ACTIONS.approve,author),
    reject:(author?:string|null)=>decision(WORK_REPORT_ACTIONS.reject,author),
    annul:(author?:string|null)=>officeRole && (author===actor || readOthers) && allowed(WORK_REPORT_ACTIONS.annul,office,true,author),
    correct:(author?:string|null)=>officeRole && (author===actor || readOthers) && allowed(WORK_REPORT_ACTIONS.correct,office,true,author),
    explicit:(action:keyof typeof WORK_REPORT_ACTIONS)=>!p.isAdmin && p.actionPolicy?.actions[WORK_REPORT_ACTIONS[action]]?.decision==="allow",
    reasonRequired:!p.isAdmin && p.actionPolicy?.actions[WORK_REPORT_ACTIONS.reject]?.decision==="allow",
  };
}
