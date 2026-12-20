-- Solo intervalli chiusi. Prima selezioniamo le scadenze visibili, poi
-- calcoliamo i saldi col medesimo motore (che espande l'intero piano fattura).
-- Le righe di verifica senza data restano nel percorso completo.
do $migration$
declare
  originale text;
  corpo text;
  lettura text := $old$select coalesce(array_agg(s), array[]::public.scadenze_saldi_operativi[]) into v_saldi
    from public.scadenze_saldi_operativi s where s.company_id = p_company_id;$old$;
  periodo text := $new$with visible as materialized (
 select raw as r,row_number() over(order by raw.id) rn from public.scadenze raw
 left join public.scadenze_date_concordate dc on dc.company_id=raw.company_id and dc.scadenza_id=raw.id
 where raw.company_id=p_company_id and coalesce(dc.data_concordata,nullif(raw.due_date,date '9999-12-31')) between p_dal and p_al
), chunks as materialized (
 select array_agg((r).id order by (r).id) ids from visible group by (rn-1)/5000
), economic as materialized (
 select d.* from chunks c cross join lateral private.scadenze_saldi_autorizzati(p_company_id,c.ids) d
)
select coalesce(array_agg(jsonb_populate_record(null::public.scadenze_saldi_operativi,to_jsonb(v.r)||to_jsonb(e))),array[]::public.scadenze_saldi_operativi[])
into v_saldi from visible v join economic e on e.id=(v.r).id;$new$;
begin
  perform set_config('search_path','',true);
  select prosrc into strict originale from pg_proc
  where oid='public.scadenzario_fonti(uuid)'::regprocedure and not prosecdef
    and prolang=(select oid from pg_language where lanname='plpgsql');
  if strpos(originale,lettura)=0 or strpos(originale,'public.assert_company_access')=0
    or strpos(originale,'public.puo_vedere_scadenze')=0 then
    raise exception 'Fonte scadenzario cambiata, verificare la proiezione';
  end if;
  corpo := replace(originale,lettura,periodo);
  -- Le rate fuori periodo non devono avviare le letture di commesse e rate contrattuali.
  corpo := replace(corpo,'public.cruscotto_rate_da_incassare(permission.company_id) r',
    'public.cruscotto_rate_da_incassare(permission.company_id) r where nullif(r.expected_date,date ''9999-12-31'') between p_dal and p_al');
  corpo := replace(corpo,'public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null',
    'public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null and o.id in (select order_id from rate_commesse)');
  execute format('create or replace function private.scadenzario_intervallo(p_company_id uuid,p_dal date,p_al date)
    returns setof public.scadenze language plpgsql stable security invoker set search_path=public,pg_temp as %L',corpo);
  -- In caso di successiva modifica della fonte o della vista usa il percorso canonico.
  execute format($ddl$
    create or replace function public.scadenzario_periodo(p_company_id uuid,p_dal date,p_al date)
    returns setof public.scadenze language plpgsql stable security invoker set search_path='' as $body$
    begin
      if p_dal is null or p_al is null or p_al<p_dal then return; end if;
      if (select md5(prosrc) from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)=%L
        and md5(pg_get_viewdef('public.scadenze_saldi_operativi'::regclass,true))=%L then
        return query select * from private.scadenzario_intervallo(p_company_id,p_dal,p_al) s
          where s.company_id=p_company_id and s.due_date between p_dal and p_al;
      else
        return query select * from public.scadenzario_fonti(p_company_id) s
          where s.company_id=p_company_id and s.due_date between p_dal and p_al;
      end if;
    end $body$;
  $ddl$,md5(originale),md5(pg_get_viewdef('public.scadenze_saldi_operativi'::regclass,true)));
end
$migration$;
revoke all on function private.scadenzario_intervallo(uuid,date,date),public.scadenzario_periodo(uuid,date,date) from public,anon;
grant execute on function private.scadenzario_intervallo(uuid,date,date),public.scadenzario_periodo(uuid,date,date) to authenticated,service_role;
