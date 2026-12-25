import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Skeleton } from '@/components/ui/skeleton';
import { GareApi } from './api';
import type { Member, Workspace } from './types';

function WorkspaceSkeleton() {
 return (
  <div className="space-y-6 p-6" role="status" aria-busy="true" aria-label="Caricamento del fascicolo aziendale">
   <span className="sr-only">Caricamento del fascicolo aziendale…</span>
   <div className="flex items-center justify-between gap-4">
    <div className="space-y-2">
     <Skeleton className="h-7 w-48" />
     <Skeleton className="h-4 w-28" />
    </div>
    <Skeleton className="h-10 w-36 rounded-lg" />
   </div>
   <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
    {Array.from({ length: 4 }).map((_, i) => (
     <div key={i} className="space-y-2 rounded-lg border p-4">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-6 w-24" />
     </div>
    ))}
   </div>
   <div className="flex flex-wrap items-center gap-3">
    <Skeleton className="h-9 w-40 rounded-lg" />
    <Skeleton className="h-9 w-full min-w-[12rem] flex-1 rounded-lg" />
    <Skeleton className="h-9 w-28 rounded-lg" />
   </div>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    {Array.from({ length: 4 }).map((_, i) => (
     <Skeleton key={i} className="h-40 rounded-lg" />
    ))}
   </div>
  </div>
 );
}

interface WorkspaceValue { member:Member; api:GareApi; data:Workspace; canEdit:boolean; canApprove:boolean; /** Consegna, ricevute ed esito: accesi solo quando il database li accetta. */ consegna:boolean; refresh:()=>Promise<void> }
const Context=createContext<WorkspaceValue|null>(null);
export function WorkspaceProvider({member,client,children,summary}:{summary?:boolean;member:Member;client:SupabaseClient;children:ReactNode}) {
 const cache=useQueryClient();
 const api=useMemo(()=>new GareApi(client,member.company_id),[client,member.company_id]);
 const root=['gare',member.company_id,'workspace',member.user_id];
 const query=useQuery({
  queryKey:[...root,summary===undefined?'all':'base'],
  queryFn:()=>summary===undefined?api.workspace():api.workspacePart(false),
  staleTime:10_000
 });
 const detail=useQuery({queryKey:[...root,'detail'],queryFn:()=>api.workspacePart(true),enabled:summary===false,staleTime:10_000});
 const consegna=useQuery({queryKey:['gare-consegna-attiva',member.company_id],queryFn:()=>api.consegnaAttiva(),staleTime:Infinity}).data===true;
 const data=useMemo(()=>{
  if(!query.data || (summary===false&&!detail.data))return;
  return {exports:[],drafts:[],economicScenarios:[],audit:[],technicalLibrary:[],...query.data,...(summary===false?detail.data:{})} as Workspace;
 },[query.data,detail.data,summary]);
 const refresh=async()=>{await cache.invalidateQueries({queryKey:['gare',member.company_id]});};
 if(query.isPending||(!query.isError&&summary===false&&detail.isPending)) return <WorkspaceSkeleton/>;
 const failed=query.isError?query:summary===false&&detail.isError?detail:null;
 const failure=failed&&<div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-4" role="alert"><h2 className="font-semibold">{data?'Aggiornamento non riuscito. Sono visibili gli ultimi dati caricati.':'Dati non disponibili'}</h2><p className="my-2 text-sm">{failed.error.message}</p><button className="underline" disabled={failed.isFetching} onClick={()=>failed.refetch()}>{failed.isFetching?'Aggiornamento…':'Riprova'}</button></div>;
 if(!data)return failure;
 return <Context.Provider value={{member,api,data,canEdit:['admin','editor'].includes(member.role),canApprove:consegna&&['admin','reviewer'].includes(member.role),consegna,refresh}}>{failure}{children}</Context.Provider>;
}
export function useWorkspace(){const ctx=useContext(Context);if(!ctx)throw new Error('Workspace gare mancante');return ctx;}
