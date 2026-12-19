import {useState} from 'react';
import {useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {usePermissions} from '@/hooks/usePermissions';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
export function PresenzeDaOrario({company,profile}:{company:string;profile:string}) {
 const qc=useQueryClient(),permissions=usePermissions();
 const query=useQuery({queryKey:['hr-orario-auto',company,profile],queryFn:async()=>{
  const {data,error}=await supabase.from('hr_profili').select('presenze_da_orario_dal').eq('company_id',company).eq('id',profile).single();
  if(error)throw error;return data.presenze_da_orario_dal;
 }});
 const [dal,setDal]=useState(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date()));
 const save=useMutation({mutationFn:async(date:string|null)=>{const {error}=await supabase.rpc('hr_imposta_presenze_orario' as never,{p_company:company,p_profilo:profile,p_dal:date} as never);if(error)throw error;},onSuccess:async()=>{await Promise.all(['hr-orario-auto','hr-giornate','hr-assenza-presenze'].map(k=>qc.invalidateQueries({queryKey:[k]})));}});
 const edit=permissions.canEditPersone&&!permissions.solaLettura&&!permissions.isLoading;
 return <section className="space-y-2 rounded-lg border p-3">
  <h4 className="font-medium">Presenze da orario individuale</h4>
  <p className="text-sm text-muted-foreground">All’apertura di Presenze compila i giorni lavorativi fino a oggi usando l’orario salvato e il contratto applicabile. Ferie, permessi e variazioni modificano la giornata. Non crea timbrature. Salva prima eventuali modifiche all’orario.</p>
  {query.isPending?<p>Caricamento…</p>:query.isError?<p role="alert">{query.error.message}</p>:<>
   <p>{query.data?`Attivo dal ${query.data}`:'Disattivato: presenze da timbrature, rapportini o inserimento manuale.'}</p>
   {edit&&<div className="flex flex-wrap items-end gap-2"><div><Label htmlFor={`auto-${profile}`}>Decorrenza</Label><Input id={`auto-${profile}`} type="date" value={dal} onChange={e=>setDal(e.target.value)}/></div>
    <Button type="button" disabled={save.isPending||!dal} onClick={()=>save.mutate(dal)}>{query.data?'Aggiorna decorrenza':'Attiva presenze da orario'}</Button>
    {query.data&&<Button type="button" variant="outline" disabled={save.isPending} onClick={()=>save.mutate(null)}>Disattiva</Button>}</div>}
  </>}
  {save.isError&&<p role="alert">{save.error.message}</p>}
  {save.isSuccess&&<p role="status">Modalità presenze salvata. Le giornate già registrate restano nello storico.</p>}
 </section>;
}
