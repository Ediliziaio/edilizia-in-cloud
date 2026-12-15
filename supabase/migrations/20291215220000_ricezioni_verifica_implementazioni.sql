-- I controlli delle unità devono seguire l'instradamento commerciale.
-- Nessuna lettura di dati aziendali. Il chiamante riceve solo un booleano.
create or replace function private.fattura_unita_ricezioni_pronte()
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  api regprocedure;
  ramo record;
  corpo text;
  lettura regprocedure := 'public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)'::regprocedure;
  trovato boolean;
begin
  foreach api in array array[
    lettura,
    'public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)'::regprocedure,
    'public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)'::regprocedure,
    'public.fattura_ricezione_note_candidati(uuid,uuid,integer)'::regprocedure
  ] loop
    trovato := false;
    for ramo in select * from private.fattura_rpc_implementazioni(api) loop
      select prosrc into strict corpo from pg_proc where oid=ramo.funzione;
      if api=lettura then
        if position('pi.description,pi.sku,s.unita_snapshot as unit_of_measure' in corpo)=0
           or position('public.fattura_unita(s.unita_snapshot)' in corpo)=0 then return false; end if;
      elsif position('UNITA_RICEZIONE_SNAPSHOT_V1' in corpo)=0
         or position('rec.unita_snapshot' in corpo)=0 then return false;
      end if;
      trovato := true;
    end loop;
    if not trovato then return false; end if;
  end loop;
  return true;
exception when undefined_function or undefined_table or no_data_found or sqlstate '55000' then
  return false;
end $$;
revoke all on function private.fattura_unita_ricezioni_pronte() from public,anon,authenticated,service_role;
grant execute on function private.fattura_unita_ricezioni_pronte() to authenticated;

do $patch$
declare
  ramo record;
  prima text;
  dopo text;
  vecchio constant text := $old$  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)')))>0,false)
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)')))>0,false)
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_ricezione_note_candidati(uuid,uuid,integer)')))>0,false)
  or not coalesce(position('s.unita_snapshot as unit_of_measure' in pg_get_functiondef(to_regprocedure('public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)')))>0,false)$old$;
  nuovo constant text := '  or not private.fattura_unita_ricezioni_pronte()';
begin
  for ramo in select * from private.fattura_rpc_implementazioni(
    'public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)'::regprocedure
  ) loop
    prima:=pg_get_functiondef(ramo.funzione);
    if position(nuovo in prima)>0 then continue; end if;
    dopo:=replace(prima,vecchio,nuovo);
    if dopo=prima then raise exception 'Controlli ricezioni inattesi in %',ramo.funzione; end if;
    execute dopo;
  end loop;
  if not private.fattura_unita_ricezioni_pronte() then
    raise exception 'Unità delle ricezioni non verificabili';
  end if;
end $patch$;
