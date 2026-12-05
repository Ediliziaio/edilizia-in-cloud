import { useMemo, useSyncExternalStore } from 'react';
import { chiaviBozze, DRAFT_EVENT } from '@/lib/conversazioni/bozze';
const subscribe=(listener:()=>void)=>{window.addEventListener(DRAFT_EVENT,listener);window.addEventListener('storage',listener);return()=>{window.removeEventListener(DRAFT_EVENT,listener);window.removeEventListener('storage',listener);};};
export function useConversationDrafts(userId?:string,companyId?:string|null){
 const snapshot=useSyncExternalStore(subscribe,()=>chiaviBozze(userId,companyId),()=> '[]');
 return useMemo(()=>new Set<string>(JSON.parse(snapshot)),[snapshot]);
}
