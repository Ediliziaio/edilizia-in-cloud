import { supabase } from "@/integrations/supabase/client";
import { isPlainRecord } from "../../../shared/authorization/snapshot";
import { hasRapportinoAssignment } from "@/lib/campo/rapportinoAssignment";

/** Fresh pre-upload check; the physical writer and Storage remain decisive.
 * No endpoint-absence fallback and no caller-supplied permission claim. */
export async function assertWorkReportSubmission(company:string,order:string,actor:string,report:string|null,requiresEdit=true) {
  const api=supabase as unknown as {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
  const {data,error}=await api.rpc("authorization_work_report_preflight",{_company:company,_order:order,_report:report});
  if(error)throw error;
  if(!isPlainRecord(data)||data.actor!==actor||data.company!==company||data.order!==order||data.report!==report
    ||typeof data.create!=="boolean"||typeof data.edit!=="boolean"||typeof data.send!=="boolean")throw Error("Autorizzazione del rapportino non verificata. La bozza resta sul dispositivo.");
  if(!data.send||!(report?(!requiresEdit||data.edit):data.create))throw Error("Non puoi inviare questo rapportino. La bozza resta sul dispositivo.");
}

/** Sending a persisted own draft does not grant editing its contents. No local
 * draft, photos, quantities, hours or signatures are submitted by this path. */
export async function sendUnchangedOwnReport(company:string,order:string,actor:string,report:string,version:string|null) {
  if(!await hasRapportinoAssignment(order,actor,company))throw Error("Non puoi inviare rapportini per un lavoro non assegnato.");
  await assertWorkReportSubmission(company,order,actor,report,false);
  const query=supabase.from("campo_rapportini").update({stato:"inviato",motivo_rifiuto:null,pdf_url:null})
    .eq("id",report).eq("company_id",company).eq("order_id",order).eq("user_id",actor)
    .in("stato",["bozza","rifiutato"]).is("annullato_at",null);
  const{data,error}=await(version===null?query.is("updated_at",null):query.eq("updated_at",version)).select("id").maybeSingle();
  if(error)throw error;
  if(data?.id!==report)throw Error("Rapportino cambiato: ricarica prima di inviarlo.");
}
