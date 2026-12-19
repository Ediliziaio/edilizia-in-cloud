-- PostgreSQL time distingue 24:00 (fine giornata) da 00:00 (inizio).
-- Adatta soltanto la fine nel salvataggio singolo e in quello atomico.
do $mig$
declare
  f regprocedure;
  corpo text;
  prima constant text := $s$case when v_x->>'fine' ~ v_ora then$s$;
  dopo constant text := $s$case when v_x->>'fine' ~ v_ora or (v_x->>'fine' = '24:00' and v_x->>'inizio' ~ v_ora) then$s$;
begin
  foreach f in array array[
    private.programmazione_sorgente_nativa('public.programmazione_salva(uuid,date,jsonb,integer,boolean)'),
    'private.programmazione_salva_nativa(uuid,date,jsonb,integer,boolean)'::regprocedure
  ] loop
    corpo := pg_get_functiondef(f);
    if strpos(corpo,dopo)>0 then continue; end if;
    if strpos(corpo,prima)=0 then raise exception 'Salvataggio non riconosciuto %', f; end if;
    execute replace(corpo,prima,dopo);
  end loop;
end $mig$;
create or replace function public.programmazione_supporta_mezzanotte() returns boolean
language sql stable security invoker set search_path='' as $$select true$$;
revoke all on function public.programmazione_supporta_mezzanotte() from public,anon;
grant execute on function public.programmazione_supporta_mezzanotte() to authenticated;
