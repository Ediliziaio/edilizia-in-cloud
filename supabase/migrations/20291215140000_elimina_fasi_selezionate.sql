-- La DELETE resta soggetta alle policy del chiamante. Il controllo vede anche
-- i documenti e i costi che l'operatore non è autorizzato a leggere.
create function public.controlla_fase_in_blocco() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if old.status is distinct from 'da_iniziare' or coalesce(old.percentuale,0) <> 0
    or old.iniziata_il is not null or old.completata_il is not null
    or exists(select from public.company_costs where order_work_phase_id=old.id)
    or exists(select from public.order_phase_assignments where phase_id=old.id and (cost_consuntivo<>0 or hours<>0 or is_paid))
    or exists(select from public.order_employees where phase_id=old.id and (total_cost<>0 or hours_worked<>0 or is_paid))
    or exists(select from public.order_external_teams where phase_id=old.id and (total_cost<>0 or is_paid))
    or exists(select from public.order_items where phase_id=old.id and (is_paid or deposit_paid or balance_paid or quantity_received>0))
    or exists(select from public.warehouse_movements where phase_id=old.id)
    or exists(select from public.avanzamento_movimenti where fase_id=old.id)
    or exists(select from public.avanzamento_dal_rapportino where phase_id=old.id)
    or exists(select from public.sal_voci where fase_id=old.id)
    or exists(select from public.appalto_rendiconto_righe where fase_id=old.id)
    or exists(select from public.order_work_phase_voci v where v.phase_id=old.id and
      (exists(select from public.appalto_rendiconto_righe where voce_computo_id=v.id)
       or exists(select from public.subappalto_affidamenti where voce_id=v.id)))
    or exists(select from public.order_work_subphases s where s.phase_id=old.id and
      (s.fatta or s.iniziata_il is not null or s.percentuale<>0 or s.quantita_fatta<>0
       or exists(select from public.sal_voci_sottofasi where sottofase_id=s.id)
       or exists(select from public.sottofasi_dal_rapportino where subphase_id=s.id)
       or exists(select from public.avanzamento_movimenti where sottofase_id=s.id)))
    or exists(select from public.campo_rapportini r where r.order_id=old.order_id and
      (strpos(r.fasi_lavorate::text,old.id::text)>0 or strpos(r.materiali_usati::text,old.id::text)>0
       or exists(select from public.order_work_subphases s where s.phase_id=old.id and strpos(r.fasi_lavorate::text,s.id::text)>0)))
  then raise exception 'Fase «%» già avviata o collegata a documenti o costi. Nessuna fase eliminata.',old.name;
  end if;
  return old;
end $$;
revoke all on function public.controlla_fase_in_blocco() from public, anon, authenticated;
create trigger proteggi_fasi_in_blocco before delete on public.order_work_phases
for each row when (current_setting('eic.fasi_in_blocco',true)='on')
execute function public.controlla_fase_in_blocco();

create function public.elimina_fasi_selezionate(p_azienda uuid,p_commessa uuid,p_fasi uuid[])
returns integer language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare n integer; precedente text := current_setting('eic.fasi_in_blocco',true);
begin
  if coalesce(cardinality(p_fasi),0)=0 then raise exception 'Seleziona le fasi'; end if;
  perform set_config('eic.fasi_in_blocco','on',true);
  delete from public.order_work_phases
    where company_id=p_azienda and order_id=p_commessa and id=any(p_fasi);
  get diagnostics n = row_count;
  if n<>cardinality(p_fasi) then
    raise exception 'Selezione cambiata o permessi insufficienti. Nessuna fase eliminata.';
  end if;
  perform set_config('eic.fasi_in_blocco',coalesce(precedente,'off'),true);
  return n;
end $$;
revoke all on function public.elimina_fasi_selezionate(uuid,uuid,uuid[]) from public,anon;
grant execute on function public.elimina_fasi_selezionate(uuid,uuid,uuid[]) to authenticated;
