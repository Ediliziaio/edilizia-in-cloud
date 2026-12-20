-- Conserva firma, proprietario, ACL e instradamento della funzione esistente.
do $ripristino$
declare
  api regprocedure := 'public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb)'::regprocedure;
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
      ('private.commercial_raw_rpc_' || suffisso || '(uuid,jsonb,numeric,jsonb)')::regprocedure,
      ('private.commercial_rls_rpc_' || suffisso || '(uuid,jsonb,numeric,jsonb)')::regprocedure
    ];
  elsif instradamento like '%commercial_%' or instradamento not like '%public.fatture_ricevute%' then
    raise exception 'Implementazione non riconosciuta per %', api;
  else
    firme := array[api];
  end if;
  foreach firma in array firme loop
    select prosrc into strict vecchio from pg_proc where oid = firma;
    if position('CE_quote_centesimi' in vecchio) > 0 then continue; end if;
    if position('v_tot + v_mag > v_base + 0.01' in vecchio)=0
      or position('v_mag <= 0.01 and v_tot >= v_base - 0.01' in vecchio)=0
      or position('if (v_n > 0 or v_mag > 0) and v_base = 0' in vecchio)=0 then
      raise exception 'Versione inattesa di %', firma;
    end if;
    nuovo := replace(vecchio,'v_tot + v_mag > v_base + 0.01','v_tot + v_mag > v_base');
    nuovo := replace(nuovo,'v_mag <= 0.01 and v_tot >= v_base - 0.01','v_mag = 0 and v_tot = v_base');
    nuovo := replace(nuovo,'if (v_n > 0 or v_mag > 0) and v_base = 0',$guard$
  -- CE_quote_centesimi
  if p_magazzino < 0 or v_mag <> round(v_mag,2) or v_mag >= 'Infinity'::numeric or exists (
    select 1 from jsonb_array_elements(p_quote) q
    where nullif(q->>'importo','')::numeric <> round(nullif(q->>'importo','')::numeric,2)
       or nullif(q->>'importo','')::numeric >= 'Infinity'::numeric
  ) then raise exception 'Quote non valide al centesimo.' using errcode = '22023'; end if;
  if (v_n > 0 or v_mag > 0) and v_base = 0$guard$);
    if vecchio is distinct from nuovo then
      execute replace(pg_get_functiondef(firma), vecchio, nuovo);
      if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
        raise exception 'Corpo non aggiornato per %', firma;
      end if;
    end if;
  end loop;
end
$ripristino$;
