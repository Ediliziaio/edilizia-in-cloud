-- «Vedi come», l'interruttore. PROPOSTA, NON APPLICATA: dopo 20300202100000 e dopo la prova qui sotto.
--
-- Da qui ogni richiesta REST di tutti passa da public.prima_della_richiesta(). Se quella funzione mancasse o
-- fallisse, si fermerebbe tutta l'app: per questo sta in un file suo e si controlla prima di accenderla.
--
-- PER SPEGNERE SUBITO (l'app torna com'era, «Vedi come» si rifiuta di partire):
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';

set local lock_timeout = '3s';

do $$
declare v_gia text;
begin
  select split_part(x, '=', 2) into v_gia from pg_db_role_setting s cross join lateral unnest(s.setconfig) x
   where s.setrole = 'authenticator'::regrole and x like 'pgrst.db_pre_request=%';
  if coalesce(v_gia, '') not in ('', 'public.prima_della_richiesta') then
    raise exception 'C''è già un controllo prima della richiesta: %. Vanno uniti a mano.', v_gia;
  end if;
  if not (has_function_privilege('anon', 'public.prima_della_richiesta()', 'execute')
      and has_function_privilege('authenticated', 'public.prima_della_richiesta()', 'execute')
      and has_function_privilege('service_role', 'public.prima_della_richiesta()', 'execute')) then
    raise exception 'prima_della_richiesta non è eseguibile da tutti i ruoli di PostgREST';
  end if;
  perform set_config('request.headers', '{"accept":"application/json"}', true);
  perform public.prima_della_richiesta();
end $$;

alter role authenticator set pgrst.db_pre_request = 'public.prima_della_richiesta';
notify pgrst, 'reload schema';
notify pgrst, 'reload config';
