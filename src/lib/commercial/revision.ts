export type AcceptedCommercialRevision={companyId:string;userId:string;revision:number};
export type CommercialRevisionRow={company_id?:unknown;revision?:unknown;affected_user_id?:unknown;affected_revision?:unknown};

/** Bigint values outside JavaScript's exact integer range must never authorize reuse. */
export function commercialRevisionNumber(value:unknown):number|null{
 if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+$/.test(value)))return null;
 const revision=Number(value);return Number.isSafeInteger(revision)&&revision>=0?revision:null;
}
function sameIdentity(previous:AcceptedCommercialRevision|null,companyId:string|undefined,userId:string|undefined):previous is AcceptedCommercialRevision{
 return !!previous&&previous.companyId===companyId&&previous.userId===userId;
}
/** Only one server-tagged staff UPDATE affecting another user can retain actor state. */
export function isOtherStaffPermissionRevision(row:CommercialRevisionRow|null,previous:AcceptedCommercialRevision|null,companyId:string|undefined,userId:string|undefined):boolean{
 if(!row||!sameIdentity(previous,companyId,userId)||row.company_id!==companyId)return false;
 const revision=commercialRevisionNumber(row.revision);
 return revision!==null&&revision===previous.revision+1&&commercialRevisionNumber(row.affected_revision)===revision&&typeof row.affected_user_id==='string'&&row.affected_user_id.length>0&&row.affected_user_id!==userId;
}
/** A delayed duplicate of an already server-accepted revision needs no second purge. */
export function isAcceptedCommercialRevision(row:CommercialRevisionRow|null,previous:AcceptedCommercialRevision|null,companyId:string|undefined,userId:string|undefined):boolean{
 return !!row&&sameIdentity(previous,companyId,userId)&&row.company_id===companyId&&commercialRevisionNumber(row.revision)===previous.revision;
}
