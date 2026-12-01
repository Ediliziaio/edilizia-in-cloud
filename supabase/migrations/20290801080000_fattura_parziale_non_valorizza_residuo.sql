-- Una fattura parziale non dimostra il prezzo della parte non fatturata.
-- Conserva le quote fatturate in ddt_valorizzazioni; il prezzo globale della
-- riga cambia solo a copertura completa. Nessun dato storico viene riscritto.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $patch$
declare
  firma text;
  definizione text;
  vecchia text := $s$if totale_q>=r.quantita or r.prezzo_unitario is null
   or (medio_prima is not null and round(r.prezzo_unitario,4)=round(medio_prima,4)) then$s$;
  nuova text := 'if totale_q>=r.quantita then';
  aggiornate integer := 0;
begin
  -- La versione attuale usa il corpo privato sia dal wrapper manuale sia
  -- dall'abbinamento automatico. Il corpo pubblico storico è il fallback.
  foreach firma in array array['private.ddt_valorizza_applica(uuid,uuid,jsonb,boolean)',
                                'public.ddt_valorizza_da_fattura(uuid,uuid,jsonb)'] loop
    if to_regprocedure(firma) is null then continue; end if;
    select pg_get_functiondef(to_regprocedure(firma)) into definizione;
    if strpos(definizione, vecchia) > 0 then
      execute replace(definizione, vecchia, nuova);
      aggiornate := aggiornate + 1;
    elsif strpos(definizione, 'if totale_q>=r.quantita then') > 0 then
      aggiornate := aggiornate + 1;
    elsif firma like 'private.%' then
      raise exception 'Il servizio di valorizzazione è cambiato: revisione necessaria';
    end if;
  end loop;
  if aggiornate = 0 then
    raise exception 'Il servizio di valorizzazione non è stato trovato';
  end if;
end
$patch$;
