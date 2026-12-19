import {useQuery} from '@tanstack/react-query';
import {useWorkspace} from '../WorkspaceContext';

type ServiceStatus={
 available:boolean;
 model:string;
 backend?:'openrouter'|'ollama';
 profile?:'free'|'credits';
 error?:string;
};

// L'osservatore passivo condivide il risultato del controllo già eseguito dal modulo.
export function useServiceStatus(active:boolean|'monitor'=false){
 const {member,api}=useWorkspace();
 return useQuery({
  queryKey:['gare',member.company_id,'ai-status',member.user_id],
  queryFn:()=>api.ai<ServiceStatus>('status'),
  enabled:!!active,
  retry:false,
  staleTime:15_000,
  refetchInterval:active==='monitor'?(q=>q.state.status==='error'?300_000:60_000):false,
 });
}
