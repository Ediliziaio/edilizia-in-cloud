import { useEffect,useState } from 'react';
import { leggiFileBozza,salvaFileBozza } from '@/lib/conversazioni/bozzaEmail';
export function useConversationMailFiles(key:string){
 const [files,setFiles]=useState<File[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(false);
 useEffect(()=>{let active=true;void leggiFileBozza(key).then(files=>{if(active){setFiles(files);setLoading(false);}});return()=>{active=false;};},[key]);
 const update=(next:File[])=>{setFiles(next);setError(false);void salvaFileBozza(key,next).catch(()=>setError(true));};
 return {files,loading,error,update};
}
