-- Mantiene l'ordine e il perimetro delle colonne già esposte. Non usare t.*:
-- la tabella nel frattempo ha acquisito altri campi riservati.
do $$
declare campi text;
begin
  if exists (select 1 from pg_attribute where attrelid='public.tasks_personali_e_aree'::regclass
             and attname='planned_start' and not attisdropped) then return; end if;
  select string_agg(case when attname='area_mia' then
      '(t.ufficio_id is not null and public.utente_in_ufficio(auth.uid(),t.ufficio_id)) as area_mia'
    else format('t.%I',attname) end, ', ' order by attnum)
    into campi from pg_attribute where attrelid='public.tasks_personali_e_aree'::regclass
      and attnum>0 and not attisdropped;
  execute format('create or replace view public.tasks_personali_e_aree with(security_invoker=true) as
    select %s, t.planned_start from public.tasks t where t.assigned_to=auth.uid()
    or (t.ufficio_id is not null and public.utente_in_ufficio(auth.uid(),t.ufficio_id))',campi);
end $$;
notify pgrst, 'reload schema';
