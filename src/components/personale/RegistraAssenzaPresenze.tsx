import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { UniformSelect } from '@/components/ui/uniform-select';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
import { coperturaGiornata, saldoAssenza, type ContestoAssenza } from '@/lib/personale/assenzePresenze';
import { toast } from 'sonner';
const rpc = supabase.rpc.bind(supabase) as unknown as (name:string,args:object)=>PromiseLike<{data:unknown;error:{message:string}|null}>;
type Props={company:string;persona:string;giorno:string;oggi:string;onSaved:()=>void;onPendingChange:(pending:boolean)=>void};
export function RegistraAssenzaPresenze(props:Props) {
  const t=useT();
  const query=useQuery({queryKey:['hr-assenza-presenze',props.company,props.persona,props.giorno],staleTime:0,retry:false,refetchOnWindowFocus:false,
    queryFn:async()=>{const {data,error}=await rpc('hr_contesto_assenza_presenze',{p_company:props.company,p_profilo:props.persona,p_data:props.giorno});if(error)throw new Error(error.message);return data as ContestoAssenza;}});
  if(query.isPending)return <p role="status">{t('Caricamento…')}</p>;
  if(query.isError)return <div role="alert">{query.error.message}<Button variant="outline" onClick={()=>void query.refetch()}>{t('Riprova')}</Button></div>;
  return <FormAssenza key={query.dataUpdatedAt} {...props} ctx={query.data} />;
}
function FormAssenza({ctx,...props}:Props&{ctx:ContestoAssenza}) {
  const t=useT(),qc=useQueryClient();
  const existing=ctx.richieste.length===1&&ctx.richieste[0].stato==='approvata'&&['ferie','permesso'].includes(ctx.richieste[0].tipo)&&ctx.richieste[0].data_inizio===props.giorno&&ctx.richieste[0].data_fine===props.giorno?ctx.richieste[0]:undefined;
  const blocked=ctx.richieste.length>0&&!existing;
  const [tipo,setTipo]=useState(existing?.tipo??'ferie');
  const [lavorate,setLavorate]=useState(String(ctx.giornata?.ore_lavorate??0));
  const extra=Number(ctx.giornata?.ore_straordinario??0);
  const [ore,setOre]=useState(String(existing?.ore_richieste??Math.max(0,(ctx.orePreviste??0)-Number(lavorate)+extra)));
  const [motivo,setMotivo]=useState('');
  const [daOrario,setDaOrario]=useState(ctx.giornata?.source==='orario');
  const [operazione]=useState(()=>crypto.randomUUID());
  const assenza=tipo==='annulla'?0:Number(ore);
  const copertura=coperturaGiornata(ctx.orePreviste,Number(lavorate),assenza,extra);
  const saldo=saldoAssenza(ctx,(tipo==='annulla'?existing?.tipo:tipo) as 'ferie'|'permesso',props.giorno,props.oggi,assenza,existing);
  const valid=!!ctx.orePreviste&&!ctx.chiuso&&!blocked&&lavorate!==''&&Number.isFinite(Number(lavorate))&&Number(lavorate)>=extra&&Number(lavorate)<=24
    &&Number.isFinite(assenza)&&(tipo==='annulla'||(ore!==''&&assenza>0))&&Math.abs(assenza*60-Math.round(assenza*60))<1e-8&&copertura.eccedenza===0&&motivo.trim().length>=5;
  const save=useMutation({onMutate:()=>props.onPendingChange(true),onSettled:()=>props.onPendingChange(false),
    mutationFn:async()=>{const {error}=await rpc('hr_salva_assenza_presenze',{p_company:props.company,p_profilo:props.persona,p_data:props.giorno,p_operazione:operazione,p_tipo:tipo,
      p_ore_assenza:assenza,p_ore_lavorate:Number(lavorate),p_motivo:motivo.trim(),p_versione_giornata:ctx.giornata?.updated_at??null,p_richiesta:existing?.id??null,p_versione_richiesta:existing?.updated_at??null});if(error)throw new Error(error.message);},
    onSuccess:async()=>{await Promise.all(['hr-giornate','hr-richieste','hr-registro-personale','hr-profili','hr-profili-all','hr-assenza-presenze','hr-month-closure','hr-labor-reconciliation'].map(key=>qc.invalidateQueries({queryKey:[key]})));toast.success(t('Giornata HR aggiornata'));props.onSaved();}});
  return <form className="space-y-3 rounded-lg border p-3" onSubmit={e=>{e.preventDefault();if(valid)save.mutate();}}>
    <p className="text-sm text-muted-foreground">{t('L’assenza viene approvata e aggiorna il saldo. Le ore lavorate restano separate.')}</p>
    {ctx.chiuso&&<p role="alert">{t('Mese HR chiuso: serve una riapertura autorizzata')}</p>}
    {blocked&&<p role="alert">{t('Esiste una richiesta in attesa o su più giorni: gestiscila da Richieste HR.')}</p>}
    {!ctx.orePreviste&&<p role="alert">{t('Nessuna ora prevista: verifica calendario e contratto')}</p>}
    <fieldset disabled={save.isPending||blocked||ctx.chiuso} className="grid gap-3 sm:grid-cols-2">
      <div><Label htmlFor="assenza-tipo">{t('Causale')}</Label><UniformSelect className="w-full" id="assenza-tipo" value={tipo} onChange={e=>{setTipo(e.target.value);if(daOrario)setLavorate(String(Math.max(0,(ctx.orePreviste??0)-(e.target.value==='annulla'?0:Number(ore)))));}}>
        <option value="ferie">{t('Ferie')}</option><option value="permesso">{t('Permessi retribuiti')}</option>{existing&&<option value="annulla">{t('Annulla assenza')}</option>}</UniformSelect></div>
      <div><Label htmlFor="assenza-ore">{t('Ore di assenza')}</Label><Input id="assenza-ore" type="number" min="0" max={ctx.orePreviste??24} step="0.01" value={tipo==='annulla'?'0':ore} disabled={tipo==='annulla'} onChange={e=>{setOre(e.target.value);if(daOrario)setLavorate(String(Math.max(0,(ctx.orePreviste??0)-Number(e.target.value))));}} /></div>
      <div><Label htmlFor="assenza-lavorate">{t('Ore lavorate totali')}</Label><Input id="assenza-lavorate" type="number" min={extra} max="24" step="0.01" value={lavorate} onChange={e=>{setDaOrario(false);setLavorate(e.target.value);}} /></div>
      <div className="sm:col-span-2"><Label htmlFor="assenza-motivo">{t('Motivo')}</Label><Textarea id="assenza-motivo" required minLength={5} maxLength={500} value={motivo} onChange={e=>setMotivo(e.target.value)} /></div>
    </fieldset>
    <dl aria-live="polite" className="grid grid-cols-2 gap-2 rounded-md bg-muted p-3 text-sm">
      {[[t('Ore previste'),ctx.orePreviste],[t('Ore ancora da coprire'),copertura.mancanti],[t('Saldo attuale'),saldo.attuale],[t('Saldo dopo il salvataggio'),saldo.dopo]].map(([label,value],i)=><div key={String(label)}><dt>{label}</dt><dd className="font-semibold">{value==null?'—':`${Number(value).toLocaleString('it-IT',{maximumFractionDigits:3})} ${i<2?'h':saldo.unita}`}</dd></div>)}
    </dl>
    {copertura.eccedenza>0&&<p role="alert">{t('Ore ordinarie e assenza superano le ore previste')}</p>}
    {extra>0&&<p className="text-sm">{t('Straordinario')}: {extra} h</p>}
    {existing&&existing.tipo!==tipo&&tipo!=='annulla'&&<p className="text-sm">{t('Il saldo della precedente assenza viene ripristinato.')}</p>}
    {save.isError&&<p role="alert" className="text-destructive">{save.error.message}</p>}
    <Button type="submit" disabled={!valid||save.isPending}>{t('Salva assenza e giornata')}</Button>
  </form>;
}
