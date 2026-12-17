-- Una conferma, una transazione. Mantiene RLS, permessi e calcolo tariffa del singolo incarico.
create or replace function public.commessa_pianifica_incarichi(p_order_id uuid, p_piano jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  azienda uuid;
  r record;
  fasi uuid[];
  squadre uuid[];
begin
  if auth.uid() is null or jsonb_typeof(p_piano) is distinct from 'object' then
    raise exception 'Piano non valido';
  end if;
  select o.company_id into azienda from public.orders o where o.id=p_order_id and o.deleted_at is null
    and public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id);
  if azienda is null or public.user_can_access_company(azienda) is not true
     or public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda) is not true
     or public.utente_sola_lettura(azienda) is not false then
    raise exception 'Assegnazione non consentita' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('incarichi:'||p_order_id::text,0));
  for r in select * from jsonb_to_recordset(p_piano->'date')
      as x(fase uuid, voce uuid, dal date, al date, prima_dal date, prima_al date) order by fase, voce loop
    if r.dal is null or r.al is null or r.al < r.dal then raise exception 'Periodo non valido'; end if;
    if r.voce is null then
      update public.order_work_phases f set start_date=r.dal, end_date=r.al, updated_at=now()
      where f.id=r.fase and f.order_id=p_order_id and
        (row(f.start_date,f.end_date) is not distinct from row(r.prima_dal,r.prima_al)
         or (f.start_date=r.dal and f.end_date=r.al));
    else
      update public.order_work_subphases s set data_inizio=r.dal, data_fine=r.al, giorni=null
      where s.id=r.voce and s.phase_id=r.fase
        and exists(select 1 from public.order_work_phases f where f.id=s.phase_id and f.order_id=p_order_id)
        and (row(s.data_inizio,s.data_fine) is not distinct from row(r.prima_dal,r.prima_al)
         or (s.data_inizio=r.dal and s.data_fine=r.al));
    end if;
    if not found then raise exception 'Date cambiate o lavorazione non disponibile. Ricarica la commessa.' using errcode='PT409'; end if;
  end loop;
  for r in select * from jsonb_to_recordset(p_piano->'diretti') as x(persona uuid, fase uuid, ore numeric)
      order by persona, fase loop
    perform public.commessa_assegna_persona(p_order_id,r.persona,r.fase,r.ore,null::uuid);
  end loop;
  for r in select * from jsonb_to_recordset(p_piano->'voci') as x(voce uuid, persona uuid, squadra uuid)
      order by voce, persona, squadra loop
    if not exists(select 1 from public.order_work_subphases s join public.order_work_phases f on f.id=s.phase_id
                  where s.id=r.voce and f.order_id=p_order_id) then raise exception 'Sottofase non disponibile'; end if;
    insert into public.order_work_subphase_chi(order_id,subphase_id,employee_id,external_team_id)
      values(p_order_id,r.voce,r.persona,r.squadra) on conflict do nothing;
  end loop;
  fasi := array(select jsonb_array_elements_text(p_piano->'fasi')::uuid);
  squadre := array(select jsonb_array_elements_text(p_piano->'squadre')::uuid);
  if cardinality(squadre)>0 and cardinality(fasi)>0 then
    perform public.assegna_alle_fasi(p_order_id,fasi,squadre,'{}'::uuid[],'{}'::uuid[]);
  end if;
  for r in select * from jsonb_to_recordset(p_piano->'generali') as x(squadra uuid, dal date, al date) order by squadra loop
    if not exists (select 1 from public.squadre_commesse sc where sc.order_id=p_order_id and sc.squadra_id=r.squadra and sc.phase_id is null) then
      perform public.manodopera_squadra_su_commessa(p_order_id,r.squadra,r.dal,r.al,false,null::uuid);
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.commessa_pianifica_incarichi(uuid,jsonb) from public,anon;
grant execute on function public.commessa_pianifica_incarichi(uuid,jsonb) to authenticated;
