begin;
alter table public.mezzi_piani_cantiere add column sottofase_id uuid references public.order_work_subphases(id) on delete restrict;
create index mezzi_piano_sottofase on public.mezzi_piani_cantiere(sottofase_id) where sottofase_id is not null;

-- La prenotazione continua a passare dai controlli della funzione operativa.
create function private.valida_destinazione_mezzo() returns trigger
language plpgsql set search_path='' as $$
declare scope jsonb := nullif(current_setting('app.destinazione_mezzo',true),'')::jsonb;
begin
  if scope->>'id'=new.id::text then
    new.sottofase_id := (scope->>'sottofase_id')::uuid;
  end if;
  if new.sottofase_id is not null and not exists (
    select 1 from public.order_work_subphases s join public.order_work_phases f on f.id=s.phase_id
    where s.id=new.sottofase_id and new.fase_ids=array[f.id] and f.order_id=new.order_id and f.company_id=new.company_id
    for share of s,f
  ) then raise exception 'Sottofase non compatibile con la prenotazione'; end if;
  return new;
end $$;
create trigger valida_destinazione_mezzo before insert or update of sottofase_id,fase_ids,order_id,company_id on public.mezzi_piani_cantiere
for each row execute function private.valida_destinazione_mezzo();

create function public.salva_mezzo_sottofase(p_dati jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare risultato uuid;
begin
  if p_dati->>'id' is null or not (p_dati ? 'sottofase_id') then raise exception 'Destinazione incompleta'; end if;
  perform set_config('app.destinazione_mezzo',jsonb_build_object('id',(p_dati->>'id')::uuid,'sottofase_id',p_dati->>'sottofase_id')::text,true);
  risultato:=public.salva_piano_mezzo_operativo(p_dati);
  perform set_config('app.destinazione_mezzo','',true);
  if not exists(select 1 from public.mezzi_piani_cantiere where id=risultato and sottofase_id is not distinct from (p_dati->>'sottofase_id')::uuid) then raise exception 'Destinazione non salvata'; end if;
  return risultato;
end $$;
revoke all on function public.salva_mezzo_sottofase(jsonb) from public,anon;
grant execute on function public.salva_mezzo_sottofase(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
