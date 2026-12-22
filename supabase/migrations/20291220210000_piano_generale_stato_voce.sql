set local lock_timeout = '3s';

alter table public.generale_piano_voci add column if not exists stato_voce text;

alter table public.generale_piano_voci drop constraint if exists generale_piano_voci_stato_voce;
alter table public.generale_piano_voci add constraint generale_piano_voci_stato_voce
  check (stato_voce is null or stato_voce in ('provvisoria', 'definitiva'));

comment on column public.generale_piano_voci.stato_voce is
  'provvisoria / definitiva / null (non indicato). La maggior spesa non si salva: la calcola il client dalla stima finale.';

grant select (stato_voce), insert (stato_voce), update (stato_voce) on public.generale_piano_voci to authenticated;

-- Il numero nel nome interno lo assegna il database: qui si calcola, così il file vale anche su
-- un database ricostruito da zero. In produzione il risultato è identico a quello già applicato.
do $migrazione$
declare
  v_oid oid := to_regprocedure('public.generale_piano_nuova_versione(uuid,jsonb)')::oid;
begin
  if v_oid is null or to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,jsonb)', v_oid)) is null then
    raise notice 'generale_piano_nuova_versione: corpo interno raw assente, passo saltato';
    return;
  end if;
  execute replace($corpo$create or replace function private.commercial_raw_rpc_1043423(p_generale_id uuid, p_voci jsonb default null::jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
 set lock_timeout to '3s'
as $function$
declare
  v_azienda uuid := public.get_order_company_id(p_generale_id);
  v_id uuid;
  v_approvata uuid;
  v_numero integer;
begin
  if auth.uid() is null or v_azienda is null
     or not public.puo_modificare_commessa(p_generale_id)
     or not public.has_permission_for_company(auth.uid(), 'can_view_margins', v_azienda) then
    raise exception 'Non hai il permesso di modificare il piano economico.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.commesse_generali g where g.order_id = p_generale_id) then
    raise exception 'Commessa generale non trovata.' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_voci) = 'array' and jsonb_array_length(p_voci) > 300 then
    raise exception 'Troppe voci in una volta: al massimo 300.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('generale_piano:' || p_generale_id::text, 0));

  select x.id into v_id from public.generale_piano_versioni x where x.generale_id = p_generale_id and x.stato = 'bozza';
  if v_id is not null then
    return v_id;
  end if;
  select x.id into v_approvata from public.generale_piano_versioni x where x.generale_id = p_generale_id and x.stato = 'approvata';
  select coalesce(max(x.numero), 0) + 1 into v_numero from public.generale_piano_versioni x where x.generale_id = p_generale_id;

  insert into public.generale_piano_versioni (company_id, generale_id, numero, stato, created_by)
  values (v_azienda, p_generale_id, v_numero, 'bozza', auth.uid())
  returning id into v_id;

  if v_approvata is not null then
    insert into public.generale_piano_voci (company_id, versione_id, generale_id, tipo, categoria, descrizione, importo,
                                            mese, durata_mesi, figlia_id, categorie_costo, a_finire, nota, ordine, origine_id,
                                            stato_voce)
    select a.company_id, v_id, a.generale_id, a.tipo, a.categoria, a.descrizione, a.importo, a.mese, a.durata_mesi,
           case when exists (select 1 from public.orders o where o.id = a.figlia_id
                                and o.commessa_generale_id = p_generale_id and o.deleted_at is null)
                then a.figlia_id end,
           a.categorie_costo, a.a_finire, a.nota, a.ordine, a.id, a.stato_voce
      from public.generale_piano_voci a
     where a.versione_id = v_approvata;
  elsif jsonb_typeof(p_voci) = 'array' then
    insert into public.generale_piano_voci (company_id, versione_id, generale_id, tipo, categoria, descrizione, importo,
                                            mese, durata_mesi, ordine, nota)
    select v_azienda, v_id, p_generale_id, x.tipo, x.categoria, coalesce(x.descrizione, ''), coalesce(x.importo, 0),
           x.mese, greatest(1, least(120, coalesce(x.durata_mesi, 1))), coalesce(x.ordine, n.ord::integer),
           case when x.importo is null then concat_ws(' ',nullif(x.nota,''),'[EIC:DA_STIMARE]') else x.nota end
      from jsonb_array_elements(p_voci) with ordinality n(el, ord)
      cross join lateral jsonb_to_record(n.el)
        as x(tipo text, categoria text, descrizione text, importo numeric, mese date, durata_mesi integer, ordine integer, nota text);
  end if;
  return v_id;
end;
$function$$corpo$, 'commercial_raw_rpc_1043423', format('commercial_raw_rpc_%s', v_oid));
end $migrazione$;
