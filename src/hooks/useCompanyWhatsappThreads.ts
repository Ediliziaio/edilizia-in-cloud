import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { companyWaInvoke, type CompanyWaMessage } from "./useCompanyWhatsappLocale";

export function useCompanyWhatsappThreads(
  companyId: string, userId: string | undefined, canViewContacts: boolean, enabled = true, permissionKey?: string,
) {
  type Cursor = { before: string; before_id: string };
  type Page<T> = { next_cursor: Cursor | null } & T;
  type Thread = Pick<
    CompanyWaMessage,
    | "id"
    | "session_id"
    | "chat_id"
    | "contact_id"
    | "body"
    | "direction"
    | "status"
    | "created_at"
  > & {workspace?:{assignee:string|null;paused:boolean;pinned:boolean;archived:string|null}};
  const q = useInfiniteQuery({
    queryKey: ["company-openwa-threads", companyId,userId,permissionKey],
    enabled,
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<Page<{ threads: Thread[] }>>("threads", companyId, {
        ...pageParam, workspace:true,
        limit: 50,
      }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const threadRows = enabled ? q.data?.pages.flatMap((page) => page.threads) ?? [] : [];
  const contacts = [...new Set(threadRows.flatMap(row=>row.contact_id ? [row.contact_id] : []))].sort();
  const names = useQuery({
    queryKey:["wa-contact-labels",companyId,userId,canViewContacts,contacts],
    enabled: canViewContacts && !!userId && contacts.length>0,
    retry:false,
    queryFn: async()=>{
      const {supabase}=await import("@/integrations/supabase/client");
      const labels: Record<string,string> = {};
      for(let j=0;j<contacts.length;j+=80){
        const {data,error}=await supabase.from("marketing_contacts").select("id,first_name,last_name").eq("company_id",companyId).in("id",contacts.slice(j,j+80));
        if(error) throw error;
        for(const row of data??[]) labels[row.id]=[row.first_name,row.last_name].filter(Boolean).join(" ");
      }
      return labels;
    },
  });
  const rows = new Map(threadRows.slice().reverse().map(t=>[t.session_id+"|"+t.chat_id,t]));
  return { q, threadRows, names, rows };
}
