import {supabase} from '@/integrations/supabase/client';
import {getCachedTokens} from '@/contexts/AuthContext';
export async function personaleLocaleApi(company:string,profile:string|null,azione='registro',body?:unknown,file?:File,fileId?:string){
 let token=getCachedTokens().accessToken;if(!token)token=(await supabase.auth.getSession()).data.session?.access_token??null;if(!token)throw new Error('Accedi al gestionale');
 const params=new URLSearchParams({azienda:company,azione});if(profile)params.set('profilo',profile);if(fileId)params.set('file',fileId);
 const response=await fetch('/api/locale/personale?'+params,{method:body!==undefined||file?'POST':'GET',headers:{Authorization:'Bearer '+token,...(file?{'X-File-Name':encodeURIComponent(file.name)}:{'Content-Type':'application/json'})},body:file??(body!==undefined?JSON.stringify(body):undefined),signal:AbortSignal.timeout(30000),cache:'no-store'});
 if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.errore??'Operazione non disponibile');}return azione==='file'?response.blob():response.json();
}
