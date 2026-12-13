import { useQuery } from '@tanstack/react-query';
import { createClient } from '@supabase/supabase-js';
import { useAuth } from '@/contexts/AuthContext';
// Resolved only by the serve-only sandbox plugin, never by a production build.
// @ts-expect-error virtual module supplied by Vite
import config from 'virtual:gare-local-config';

export const gareLocalOnly=true;
export const gareClient=createClient(config.url,config.anonKey,{auth:{storageKey:'eic-gare-local-demo2'}});
const companyId='d2000000-0000-4000-a000-000000000002';
async function access(){
 let {data:{session}}=await gareClient.auth.getSession();
 if(!session){
  const response=await fetch('/__gare-local/session',{method:'POST',headers:{'X-Gare-Local-Session':'1'}});
  if(!response.ok)throw Error('Avvia il database di prova locale.');
  const saved=await response.json();
  const {data,error}=await gareClient.auth.setSession(saved);if(error)throw error;session=data.session;
 }
 if(!session)throw Error('Sessione locale non disponibile.');
 const {data:role,error}=await gareClient.rpc('gare_pilot_role',{cid:companyId});if(error)throw error;
 if(role!=='admin'&&role!=='editor')throw Error('Account di prova non abilitato.');
 return {role,userId:session.user.id} as const;
}
export function useGarePilot(){
 const {user,profile,effectiveCompany,isImpersonating}=useAuth();
 const eligible=!!user&&!isImpersonating&&effectiveCompany?.id===companyId&&profile?.company_id===companyId;
 const query=useQuery({queryKey:['gare-local-pilot',user?.id,eligible],enabled:eligible,queryFn:access,staleTime:15000,retry:false});
 return {company:eligible?effectiveCompany:null,userId:query.data?.userId,role:eligible&&!query.isError?query.data?.role:null,loading:eligible&&query.isPending};
}
