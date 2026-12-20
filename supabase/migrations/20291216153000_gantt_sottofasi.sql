create or replace function public.sposta_gantt(p_order_id uuid, p_date jsonb)
returns integer language plpgsql security invoker set search_path='' set lock_timeout='3s' as $$
declare
  azienda uuid;
  assegnato uuid;
  n integer;
  fase record;
  attese integer;
  scritte integer;
begin
  select company_id,assigned_to into azienda,assegnato from public.orders
    where id=p_order_id and deleted_at is null;
  if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_orders',azienda) is not true
    or public.check_staff_visibility(auth.uid(),assegnato) is not true
    then raise exception 'Modifica non autorizzata' using errcode='42501'; end if;
  if jsonb_typeof(p_date) is distinct from 'array' or jsonb_array_length(p_date) not between 1 and 5000
    then raise exception 'Piano non valido'; end if;
  update public.order_work_phases f set start_date=d.dal,end_date=d.al
    from jsonb_to_recordset(p_date) as d(id uuid,prima date,fine date,dal date,al date)
    where f.id=d.id and f.company_id=azienda and f.order_id=p_order_id
      and f.start_date is not distinct from d.prima and f.end_date is not distinct from d.fine and d.dal<=d.al and d.al-d.dal<=3650
      and f.status='da_iniziare' and coalesce(f.percentuale,0)=0
      and f.iniziata_il is null and f.completata_il is null;
  get diagnostics n = row_count;
  if n<>jsonb_array_length(p_date) then
    raise exception 'Piano cambiato o non modificabile. Aggiorna e riprova.';
  end if;
  for fase in select * from jsonb_to_recordset(p_date) as x(id uuid,dal date,al date,sotto jsonb) loop
    select count(*) into attese from public.order_work_subphases
      where phase_id=fase.id and (data_inizio is not null or data_fine is not null);
    if attese<>coalesce(jsonb_array_length(fase.sotto),0) then
      raise exception 'Sottofasi cambiate. Aggiorna il piano.';
    end if;
    update public.order_work_subphases s set data_inizio=d.dal,data_fine=d.al
      from jsonb_to_recordset(fase.sotto) as d(id uuid,prima date,fine date,dal date,al date,giorni integer)
      where s.phase_id=fase.id and s.id=d.id and not s.fatta and coalesce(s.percentuale,0)=0
        and s.iniziata_il is null and s.data_inizio=d.prima and s.data_fine=d.fine
        and s.giorni is not distinct from d.giorni and d.dal>=fase.dal and d.al<=fase.al and d.dal<=d.al;
    get diagnostics scritte = row_count;
    if scritte<>attese then raise exception 'Date delle sottofasi cambiate o non valide. Aggiorna il piano.'; end if;
  end loop;
  return n;
end $$;
revoke all on function public.sposta_gantt(uuid,jsonb) from public,anon;
grant execute on function public.sposta_gantt(uuid,jsonb) to authenticated;
