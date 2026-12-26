import { supabase } from "@/integrations/supabase/client";
import { isPlainRecord } from "../../../shared/authorization/snapshot";

export type WorkReportOfficeAction="approve"|"reject"|"annul"|"annul_preview"|"correct"|"correct_item";
export async function workReportOfficeCommand(report:string,action:WorkReportOfficeAction,version:string|null,options:{payload?:Record<string,unknown>;reason?:string;preview?:string}={}) {
 const client=supabase as unknown as {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
 const {data,error}=await client.rpc("authorization_work_report_office",{_report:report,_action:action,_version:version,_payload:options.payload??{},_reason:options.reason??null,_preview:options.preview??null});
 if(error)throw error;
 if(!isPlainRecord(data)||(action!=="annul_preview" && data.id!==report))throw Error("Comando sul rapportino non confermato.");
 return data;
}
