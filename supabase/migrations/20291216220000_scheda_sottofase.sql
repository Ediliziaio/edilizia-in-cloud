begin;
create or replace function public.salva_scheda_sottofase(p_id uuid,p_fase uuid,p_prima jsonb,p_dati jsonb)
returns void language plpgsql security invoker set jit=off set search_path='' as $$
declare
 f public.order_work_phases;
 s public.order_work_subphases;
 v public.order_work_phase_voci;
 e jsonb:=p_dati->'economia';
 totale numeric;
begin
 perform id from public.order_work_phases where id=p_fase for update;
 select * into strict f from public.order_work_phases_visibili where id=p_fase;
 select * into strict s from public.order_work_subphases where id=p_id and phase_id=p_fase for update;
 if not (to_jsonb(s) @> p_prima) or p_prima is null then
   raise exception 'Sottofase modificata da un altro operatore' using errcode='PT409';
 end if;
 if e is not null then
   perform id from public.order_work_phase_voci where id=(e->>'id')::uuid and subphase_id=p_id for update;
   select * into strict v from public.order_work_phase_voci_visibili where id=(e->>'id')::uuid and subphase_id=p_id and phase_id=p_fase and order_id=f.order_id and company_id=f.company_id;
   if e->'prima' is null or not (to_jsonb(v) @> (e->'prima')) then raise exception 'Prezzi modificati' using errcode='PT409'; end if;
   if e ? 'importo' then
     select sum(importo) into totale from public.order_work_phase_voci_visibili where phase_id=p_fase;
   end if;
   if (e->>'quantita')::numeric < coalesce(s.quantita_fatta,0) or (s.quantita_fatta>0 and v.unita is distinct from e->>'unita') then raise exception 'Verifica quantità e unità'; end if;
   update public.order_work_phase_voci set quantita=(e->>'quantita')::numeric, unita=e->>'unita',
    costo_manodopera=coalesce((e->>'costoManodopera')::numeric,v.costo_manodopera),
    costo_materiali=coalesce((e->>'costoMateriali')::numeric,v.costo_materiali),
    importo=case when e ? 'importo' then (e->>'importo')::numeric else v.importo end where id=v.id;
   if not found then raise insufficient_privilege; end if;
   if e ? 'importo' and (f.importo_venduto is null or abs(f.importo_venduto-coalesce(totale,0))<0.01) then
     update public.order_work_phases set importo_venduto=nullif(round(coalesce(totale,0)-coalesce(v.importo,0)+coalesce((e->>'importo')::numeric,0),2),0) where id=f.id;
     if not found then raise insufficient_privilege; end if;
   end if;
 end if;
 if p_dati - 'economia' <> '{}'::jsonb then
   s:=jsonb_populate_record(s,p_dati);
   if s.percentuale not between 0 and 100 or s.data_fine<s.data_inizio or s.giorni not between 1 and 3650 or s.risorse not between 1 and 999 then raise exception 'Dati sottofase non validi'; end if;
   update public.order_work_subphases set data_inizio=s.data_inizio,data_fine=s.data_fine,giorni=s.giorni,risorse=s.risorse,in_parallelo=s.in_parallelo,
     percentuale=s.percentuale,quantita_fatta=s.quantita_fatta,fatta=s.percentuale=100 where id=p_id;
   if not found then raise insufficient_privilege; end if;
 end if;
end $$;
revoke all on function public.salva_scheda_sottofase(uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.salva_scheda_sottofase(uuid,uuid,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
