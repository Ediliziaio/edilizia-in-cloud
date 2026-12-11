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

interface WorkspaceValue { member:Member; api:GareApi; data:Workspace; canEdit:boolean; canApprove:boolean; refresh:()=>Promise<void> }
const Context=createContext<WorkspaceValue|null>(null);
export function WorkspaceProvider({member,client,children}:{member:Member;client:SupabaseClient;children:ReactNode}) {
 const cache=useQueryClient();
 const api=useMemo(()=>new GareApi(client,member.company_id),[client,member.company_id]);
 const query=useQuery({queryKey:['gare',member.company_id,'workspace',member.user_id],queryFn:()=>api.workspace(),staleTime:10_000});
 const refresh=async()=>{await cache.invalidateQueries({queryKey:['gare',member.company_id]});};
 if(query.isPending) return <WorkspaceSkeleton/>;
 const failure=query.isError&&<div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-4" role="alert"><h2 className="font-semibold">{query.data?'Aggiornamento non riuscito. Sono visibili gli ultimi dati caricati.':'Dati non disponibili'}</h2><p className="my-2 text-sm">{query.error.message}</p><button className="underline" disabled={query.isFetching} onClick={()=>query.refetch()}>{query.isFetching?'Aggiornamento…':'Riprova'}</button></div>;
 if(!query.data)return failure;
 return <Context.Provider value={{member,api,data:query.data,canEdit:['admin','editor'].includes(member.role),canApprove:false,refresh}}>{failure}{children}</Context.Provider>;
}
export function useWorkspace(){const ctx=useContext(Context);if(!ctx)throw new Error('Workspace gare mancante');return ctx;}
