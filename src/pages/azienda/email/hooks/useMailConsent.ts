import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";

export function useMailConsent(id?:string|null) {
  return useQuery({
    queryKey:["mail-consent",id], enabled:!!id, retry:false, refetchInterval:60000,
    queryFn:async()=>{
      const {data,error}=await supabase.from("mail_silvio_settings").select("enabled,background").eq("company_id",id!).maybeSingle();
      if(error) throw error;
      return {enabled:data?.enabled===true,background:data?.background===true};
    }
  });
}
