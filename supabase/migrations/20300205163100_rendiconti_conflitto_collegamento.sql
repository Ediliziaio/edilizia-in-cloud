-- Allinea anche le installazioni che hanno ricevuto la prima revisione.
-- Un documento modificato dall'utente richiede il ricaricamento della pagina.
set local lock_timeout = '3s';
do $$
declare
  f record;
  d text;
  motivo text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where ((n.nspname='public' and p.proname='appalto_sal_collega_fattura')
        or (n.nspname='private' and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'))
      and p.prosrc like '%into v_sal from public.appalto_sal where id = p_sal_id%'
      and p.prosrc like '%Collega una fattura valida.%'
  loop
    d := pg_get_functiondef(f.oid);
    foreach motivo in array array['Documento modificato. Ricarica e riprova.',
      'Rendiconto modificato o già collegato a una fattura diversa. Ricarica e verifica.']
    loop
      d := replace(d, quote_literal(motivo) || ' using errcode = ' || quote_literal('40001'),
                      quote_literal(motivo) || ' using errcode = ' || quote_literal('PT409'));
      if strpos(d,quote_literal(motivo) || ' using errcode = ' || quote_literal('PT409'))=0 then
        raise exception 'Corpo inatteso per %',f.oid::regprocedure;
      end if;
    end loop;
    if d <> pg_get_functiondef(f.oid) then execute d; end if;
  end loop;
end $$;
