import {useState} from 'react';
import {useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {usePermissions} from '@/hooks/usePermissions';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {useRegolePersonale} from '@/hooks/useRegolePersonale';
import {useContrattiPersonale} from '@/hooks/useContrattiPersonale';
import {HrQueryError} from './HrQueryError';
import {formatDateShort} from '@/lib/formatters';
import {messaggioErrore} from '@/lib/messaggioErrore';
export function PresenzeDaOrario({company,profile}:{company:string;profile:string}) {
 const qc=useQueryClient(),permissions=usePermissions();
 const query=useQuery({queryKey:['hr-orario-auto',company,profile],queryFn:async()=>{
  const {data,error}=await supabase.from('hr_profili').select('presenze_da_orario_dal').eq('company_id',company).eq('id',profile).single();
  if(error)throw error;return data.presenze_da_orario_dal;
 }});
 const contratti=useContrattiPersonale(company,profile);
 const {regole}=useRegolePersonale(company);
 const oggiIso=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
 const [dal,setDal]=useState(oggiIso);
 const save=useMutation({mutationFn:async(date:string|null)=>{const {error}=await supabase.rpc('hr_imposta_presenze_orario' as never,{p_company:company,p_profilo:profile,p_dal:date} as never);if(error)throw error;},onSuccess:async()=>{await Promise.all(['hr-orario-auto','hr-giornate','hr-assenza-presenze','hr-profili-all','hr-organigramma'].map(k=>qc.invalidateQueries({queryKey:[k]})));}});
 const edit=permissions.canEditPersone&&!permissions.solaLettura&&!permissions.isLoading;
 return <section className="space-y-2 rounded-lg border p-3">
  <h3 className="text-sm font-semibold text-foreground">Presenze da orario individuale</h3>
  <p className="text-xs text-muted-foreground">All’apertura di Presenze compila i giorni lavorativi fino a oggi usando l’orario salvato e il contratto applicabile. Ferie, permessi e variazioni modificano la giornata. Non crea timbrature. Salva prima eventuali modifiche all’orario.</p>
  {regole.presenze_da_orario_dal&&!regole.presenze_esclusi.includes(profile)&&<p className="text-xs font-medium">Per tutta l’azienda è già acceso dal {formatDateShort(regole.presenze_da_orario_dal)}: qui serve solo per una data diversa.</p>}
  {contratti.data?.some(c=>c.valido_dal<=oggiIso)&&<p className="text-xs font-medium text-amber-800">Contano le ore del contratto collettivo qui sopra, non quelle di «Orario e pausa pranzo». Per cambiarle, cambia il contratto.</p>}
  {query.isPending?<p role="status" className="text-xs text-muted-foreground">Caricamento…</p>:query.isError?<HrQueryError label="Impostazione delle presenze non disponibile" onRetry={query.refetch}/>:<>
   <p className="text-sm">{query.data?`Attivo dal ${formatDateShort(query.data)}`:'Disattivato: presenze da timbrature, rapportini o inserimento manuale.'}</p>
   {edit&&<div className="flex flex-wrap items-end gap-2"><div><Label htmlFor={`auto-${profile}`}>Decorrenza</Label><Input id={`auto-${profile}`} type="date" value={dal} onChange={e=>setDal(e.target.value)}/></div>
    <Button type="button" disabled={save.isPending||!dal} onClick={()=>save.mutate(dal)}>{query.data?'Aggiorna decorrenza':'Attiva presenze da orario'}</Button>
    {query.data&&<Button type="button" variant="outline" disabled={save.isPending} onClick={()=>save.mutate(null)}>Disattiva</Button>}</div>}
  </>}
  {save.isError&&<p role="alert" className="text-sm text-destructive">{messaggioErrore(save.error,"Modalità presenze non salvata. Riprova.")}</p>}
  {save.isSuccess&&<p role="status" className="text-xs text-muted-foreground">Modalità presenze salvata. Le giornate già compilate tengono le ore di allora, anche se cambi orario o contratto.</p>}
 </section>;
}
