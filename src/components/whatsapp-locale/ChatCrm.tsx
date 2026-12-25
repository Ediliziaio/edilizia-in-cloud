import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {NewPreventivoMenu} from "@/components/marketing/preventivi/NewPreventivoMenu";
import {LinkedTasks} from "@/components/tasks/LinkedTasks";
import {ContactAppointmentsPanel} from "@/components/marketing/contacts/ContactAppointmentsPanel";
import {useCompanyStaffUsers} from "@/hooks/useCompanyStaffUsers";
import {Button} from "@/components/ui/button";
export type CrmRights={quotes:boolean;activities:boolean;appointments:boolean;readOnly:boolean};
export default function ChatCrm({companyId,contactId,name,access}:{companyId:string;contactId:string;name:string;access:CrmRights}){
 const [panel,show]=useState("");
 const users=useCompanyStaffUsers(panel==="calendar"?companyId:undefined,"sales");
 const calendars=useQuery({queryKey:["wa-calendars",companyId],enabled:panel==="calendar",queryFn:async()=>{
   const {data,error}=await supabase.from("marketing_calendars").select("id,name,base_lat,base_lng,base_formatted_address,duration_minutes,default_meeting_provider,default_meeting_enabled,link_videochiamata").eq("company_id",companyId).eq("is_active",true).order("name");
   if(error)throw error;
   return data;
 }});
 if(access.readOnly)return null;
 return <div className="space-y-2">
   <div className="flex flex-wrap gap-1">
    {access.quotes&&<NewPreventivoMenu contactId={contactId} size="sm" label="Preventivo" secondario/>}
    {access.activities&&<Button size="sm" variant="outline" aria-pressed={panel==="tasks"} onClick={()=>show(panel==="tasks"?"":"tasks")}>Attività</Button>}
    {access.appointments&&<Button size="sm" variant="outline" aria-pressed={panel==="calendar"} onClick={()=>show(panel==="calendar"?"":"calendar")}>Appuntamenti</Button>}
   </div>
   {panel==="tasks"&&access.activities&&<LinkedTasks contactId={contactId} category="contatti" companyId={companyId} embedded/>}
   {panel==="calendar"&&access.appointments&&(calendars.isError||users.isError?<p>Calendari non disponibili</p>:calendars.data&&users.data?
    <ContactAppointmentsPanel companyId={companyId} contactId={contactId} contactName={name} calendars={calendars.data} users={users.data.map(u=>({...u,first_name:u.first_name??"",last_name:u.last_name??""}))}/>:<p>Caricamento…</p>)}
 </div>
}
