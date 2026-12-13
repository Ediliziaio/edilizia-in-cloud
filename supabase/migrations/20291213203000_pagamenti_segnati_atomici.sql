-- Una sottotransazione per fattura. Nessuna delega o scrittura diretta:
-- le tre RPC esistenti verificano ciascuna i diritti del chiamante.
create or replace function public.registra_pagamenti_segnati(
  p_company uuid, p_documenti jsonb, p_metodo text,
  p_conto_banca uuid default null, p_conto_liquidita uuid default null
) returns jsonb language plpgsql security invoker
set search_path to '' set lock_timeout to '3s'
as $$
declare
  doc record;
  risposta jsonb;
  risultati jsonb := '[]';
  id_rate uuid[];
  id_costi uuid[];
  ok boolean;
begin
  if auth.uid() is null or p_company is null or public.user_can_access_company(p_company) is not true
     or public.puo_gestire_scadenze(p_company) is not true then raise insufficient_privilege; end if;
  if jsonb_typeof(p_documenti) is distinct from 'array'
     or jsonb_array_length(p_documenti) not between 1 and 20
     or (select count(distinct x->>'id') from jsonb_array_elements(p_documenti) x) <> jsonb_array_length(p_documenti)
  then raise exception 'Selezione non valida'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_company::text,2810));
  for doc in
    with richieste as (
      select * from jsonb_to_recordset(p_documenti)
        as d(id uuid, richiesta uuid, giorno date, righe jsonb)
    ), attuali as (
      select s.fattura_id,
        jsonb_agg(jsonb_build_object('costo',s.costo_id,'rata',s.rata_id,'residuo',s.residuo)) righe,
        array_agg(s.rata_id) filter(where s.rata_id is not null) rate,
        array_agg(s.costo_id) filter(where s.rata_id is null) costi
      from public.pagamenti_segnati_da_sistemare(p_company) s
      join richieste d on d.id=s.fattura_id
      group by s.fattura_id
    )
    select d.*, a.rate, a.costi, a.righe as conferma
    from richieste d left join attuali a on a.fattura_id=d.id order by d.id
  loop
    ok := false;
    begin
      id_rate := doc.rate;
      id_costi := doc.costi;
      if doc.richiesta is null or doc.giorno is null or doc.giorno > (now() at time zone 'Europe/Rome')::date
         or (id_rate is null and id_costi is null)
         or jsonb_typeof(doc.righe) is distinct from 'array'
         or jsonb_array_length(doc.righe) <> jsonb_array_length(doc.conferma)
         or not (doc.conferma @> doc.righe and doc.righe @> doc.conferma)
      then raise exception 'Dati cambiati'; end if;
      if coalesce(public.riapri_pagamenti_segnati(p_company,id_costi,id_rate),0) < 1 then
        raise exception 'Riapertura non confermata';
      end if;
      risposta := public.registra_saldo_fattura_ricevuta_con_conto(
        doc.id,doc.richiesta,doc.giorno,p_metodo,p_conto_banca,p_conto_liquidita);
      if risposta->>'annullamento' is distinct from doc.richiesta::text
         or coalesce((risposta->>'gia_registrato')::boolean,false)
      then raise exception 'Saldo non confermato'; end if;
      ok := true;
    exception
      when insufficient_privilege or serialization_failure or deadlock_detected then raise;
      when others then ok := false;
    end;
    risultati := risultati || jsonb_build_array(jsonb_build_object('id',doc.id,'ok',ok));
  end loop;
  return risultati;
end $$;

revoke all on function public.registra_pagamenti_segnati(uuid,jsonb,text,uuid,uuid) from public,anon;
grant execute on function public.registra_pagamenti_segnati(uuid,jsonb,text,uuid,uuid) to authenticated;
