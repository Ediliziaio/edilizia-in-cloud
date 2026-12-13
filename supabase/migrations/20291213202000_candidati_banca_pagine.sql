-- Il cursore modifica soltanto il punto di partenza. La RPC esistente continua
-- ad applicare l'instradamento RAW/RLS e tutte le autorizzazioni per ogni pagina.
-- Ripristina il valore precedente prima di restituire la pagina. In caso di errore
-- il rollback della chiamata annulla anche set_config, locale alla transazione.
create or replace function public.bank_candidati_pagina(
  p_company uuid, p_tx uuid, p_search text, p_existing boolean, p_dopo jsonb
) returns jsonb language plpgsql security invoker
set search_path to ''
as $$
declare
  precedente text := current_setting('eic.cursore_banca',true);
  risultato jsonb;
begin
  if jsonb_typeof(p_dopo) is distinct from 'array' or
     jsonb_array_length(p_dopo) <> (case when p_existing then 2 else 4 end)
     or p_dopo @> '[null]'::jsonb then
    raise exception 'Cursore non valido' using errcode='22023';
  end if;
  perform set_config('eic.cursore_banca',p_dopo::text,true);
  risultato := public.bank_candidati_movimento(p_company,p_tx,p_search,p_existing);
  perform set_config('eic.cursore_banca',coalesce(precedente,''),true);
  return risultato;
end $$;
revoke all on function public.bank_candidati_pagina(uuid,uuid,text,boolean,jsonb) from public,anon;
grant execute on function public.bank_candidati_pagina(uuid,uuid,text,boolean,jsonb) to authenticated, service_role;

do $pagine$
declare
  api regprocedure := 'public.bank_candidati_movimento(uuid,uuid,text,boolean)'::regprocedure;
  instradamento text;
  suffisso text;
  firma regprocedure;
  firme regprocedure[];
  vecchio text;
  nuovo text;
begin
  select prosrc into strict instradamento from pg_proc where oid = api;
  suffisso := substring(instradamento from 'private[.]commercial_rls_rpc_([0-9]+)');
  if suffisso is not null then
    if position('commercial_guard_rpc_' || suffisso in instradamento) = 0 then
      raise exception 'Instradamento RPC non riconosciuto per %', api;
    end if;
    firme := array[
      ('private.commercial_raw_rpc_' || suffisso || '(uuid,uuid,text,boolean)')::regprocedure,
      ('private.commercial_rls_rpc_' || suffisso || '(uuid,uuid,text,boolean)')::regprocedure
    ];
  elsif instradamento like '%commercial_%' or instradamento not like '%public.bank_transactions%' then
    raise exception 'Implementazione non riconosciuta per %', api;
  else
    firme := array[api];
  end if;
  foreach firma in array firme loop
    select prosrc into strict vecchio from pg_proc where oid = firma;
    if position('eic.cursore_banca' in vecchio)>0 then continue; end if;
    -- Rifiuta firme o logiche diverse invece di cancellare una revisione parallela.
    if md5(vecchio) <> '7d02180ade246edb06fecb58713cedf2' then
      raise exception 'Verificare il corpo dei candidati prima di aggiornare %',firma;
    end if;
    nuovo := replace(vecchio,'v_anticipi boolean;', $decl$v_anticipi boolean;
  dopo jsonb := nullif(current_setting('eic.cursore_banca',true),'')::jsonb;$decl$);
    nuovo := replace(nuovo,'''residuo'',p.amount) j', $j$'residuo',p.amount,
     'cursore',jsonb_build_array(coalesce(p.entry_date,'infinity'::date),p.id)) j$j$);
    nuovo := replace(nuovo,'ORDER BY p.entry_date DESC,p.id LIMIT 100',
      $p$AND (dopo is null or coalesce(p.entry_date,'infinity'::date)<(dopo->>0)::date
         or (coalesce(p.entry_date,'infinity'::date)=(dopo->>0)::date and p.id>(dopo->>1)::uuid))
   ORDER BY coalesce(p.entry_date,'infinity'::date) DESC,p.id LIMIT 100$p$);
    nuovo := replace(nuovo,'''residuo'',residuo,''affine''', $j$'residuo',residuo,
     'cursore',jsonb_build_array(coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000),
       abs(residuo-abs(t.amount))::text,id,tipo),'affine'$j$);
    nuovo := replace(nuovo,'ORDER BY coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000), abs(residuo-abs(t.amount)), id',
      $o$AND (dopo is null or (coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000),
        abs(residuo-abs(t.amount)),id,tipo) > ((dopo->>0)::integer,(dopo->>1)::numeric,(dopo->>2)::uuid,dopo->>3))
   ORDER BY coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000), abs(residuo-abs(t.amount)), id,tipo$o$);
    if regexp_count(nuovo,'''cursore''')<>2 or regexp_count(nuovo,'dopo is null')<>2 then
      raise exception 'Paginazione incompleta per %',firma;
    end if;
    execute replace(pg_get_functiondef(firma),vecchio,nuovo);
    if (select prosrc from pg_proc where oid=firma) is distinct from nuovo then
      raise exception 'Corpo non aggiornato per %',firma;
    end if;
  end loop;
end
$pagine$;
