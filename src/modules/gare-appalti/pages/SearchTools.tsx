import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bookmark,BookmarkCheck,EyeOff,Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '../WorkspaceContext';
import { ActionForm,EditorDialog,Field,TextField,value } from '../components';
/** Le tendine della barra: la misura è quella delle altre pagine. */
export const TENDINA='h-8 min-w-0 max-w-44 shrink rounded-md border bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
export function SavedSearches({attivi=0}:{attivi?:number}){
 const{data,api}=useWorkspace();const[params,setParams]=useSearchParams();const[open,setOpen]=useState(false);
 return <>
  {!!data.savedSearches.length&&<select aria-label="Carica ricerca salvata" value="" className={TENDINA} onChange={e=>{const search=data.savedSearches.find(s=>s.id===e.target.value);if(!search)return;
   const next=new URLSearchParams(search.filters);next.delete('sezione');for(const key of ['vista_ricerca','vista_opportunita']){const current=params.get(key);if(current)next.set(key,current);else next.delete(key);}setParams(next);}}>
   <option value="">Ricerche salvate</option>{data.savedSearches.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
  </select>}
  {attivi>0&&<Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={()=>setOpen(true)}><Save aria-hidden="true"/>Salva ricerca</Button>}
  {open&&<EditorDialog title="Salva ricerca" description="Salva i filtri visibili per ritrovare le opportunità di tuo interesse." onClose={()=>setOpen(false)}><ActionForm afterSave={()=>setOpen(false)} onSave={f=>api.insert('savedSearches',{name:value(f,'name'),filters:Object.fromEntries([...params].filter(([key])=>key!=='sezione'))})}><Field name="name" label="Nome della ricerca" required/></ActionForm></EditorDialog>}
 </>;
}
export function PreferenceActions({tenderId}:{tenderId:string}){const{api,data,refresh}=useWorkspace();const[open,setOpen]=useState(false);const[busy,setBusy]=useState(false);const pref=data.preferences.find(p=>p.tender_id===tenderId);async function save(state:'saved'|'not_relevant'|'neutral',reason=''){setBusy(true);try{const{error}=await api.client.from('gare_tender_preferences').upsert({company_id:api.companyId,tender_id:tenderId,state,reason},{onConflict:'user_id,tender_id'});if(error)throw error;await refresh();}catch(e){toast.error(e instanceof Error?e.message:typeof e==='object'&&e&&'message'in e?String(e.message):String(e));}finally{setBusy(false);}}
 const isSaved=pref?.state==='saved';
 const excluded=pref?.state==='not_relevant';
 return <><div className="ga-opportunity-preferences">
  <Button type="button" variant="ghost" size="icon" title={isSaved?'Rimuovi dai salvati':'Salva gara'}
   aria-label="Salva gara" aria-pressed={isSaved} disabled={busy} onClick={()=>save(isSaved?'neutral':'saved')}>
   {isSaved?<BookmarkCheck aria-hidden="true"/>:<Bookmark aria-hidden="true"/>}
  </Button>
  <Button type="button" variant="ghost" size="icon" title={excluded?'Ripristina gara':'Non pertinente'}
   aria-label={excluded?'Ripristina gara':'Non pertinente'} disabled={busy} onClick={()=>excluded?save('neutral'):setOpen(true)}>
   <EyeOff aria-hidden="true"/>
  </Button>
 </div>{open&&<EditorDialog title="Opportunità non pertinente" description="La motivazione rimane nella tua selezione personale. La gara e lo storico sono conservati." onClose={()=>setOpen(false)}><ActionForm afterSave={()=>setOpen(false)} onSave={f=>save('not_relevant',value(f,'reason'))}><TextField name="reason" label="Motivo" required/></ActionForm></EditorDialog>}</>;
}
