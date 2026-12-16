import {useQuery,useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {toast} from "sonner";
export function PlannedMail({company,user,accounts}:{company:string;user:string;accounts:string[]}){
 const qc=useQueryClient();
 const list=useQuery({queryKey:["mail-planned",company,user,accounts],enabled:!!company&&!!user&&!!accounts.length,retry:false,refetchInterval:60000,
  queryFn:async()=>{
    const {data,error}=await supabase.from("email_outbox").select("id,subject,scheduled_for").eq("company_id",company).eq("user_id",user).in("oauth_connection_id",accounts).eq("status","queued").eq("scheduled_by_mailbox",true).order("scheduled_for");
    if(error)throw error;
    return data;
  }});
 if(!list.data?.length)return null;
 async function cancel(id:string){
   const {error}=await supabase.from("email_outbox").update({status:"cancelled"}).eq("company_id",company).eq("user_id",user).eq("id",id).eq("status","queued").eq("scheduled_by_mailbox",true).select("id").single();
   if(error)toast.error("Annullamento non confermato. Verifica lo stato.");
   else toast.success("Invio annullato");
   void qc.invalidateQueries({queryKey:["mail-planned"]});
 }
 return <details className="max-h-44 overflow-auto border-b p-2 text-xs"><summary className="cursor-pointer">Invii programmati · {list.data.length}</summary>
 {list.data.map(row=><div key={row.id} className="flex items-center justify-between gap-2 py-1"><span className="truncate">{row.subject}<br/>{new Date(row.scheduled_for!).toLocaleString("it-IT")}</span><button className="text-blue-700" onClick={()=>void cancel(row.id)}>Annulla</button></div>)}</details>;
}
