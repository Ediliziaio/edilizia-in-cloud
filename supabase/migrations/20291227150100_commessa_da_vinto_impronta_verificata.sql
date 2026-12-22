-- Riallinea l'impronta del clone RLS di converti_modulo_commessa_atomic dopo 20291227150000
-- (commessa anche dal preventivo vinto senza firma).
--
-- Quella migrazione ha cambiato solo il controllo d'ingresso («firmato» → «firmato oppure vinto»)
-- e il messaggio d'errore: nessuna nuova lettura o scrittura di importi. Ma il corpo è cambiato,
-- quindi il suo md5 non coincideva più con private.commessa_importi_lettori_verificati, e il trigger
-- zz_commessa_importi_guardia (su commercial_resource_policies e booking_settings dei calendari)
-- rifiutava con 42501 ogni salvataggio dell'accesso commerciale, per tutti. Stesso difetto e stessa
-- correzione di 20290901280100. Trovato dal controllo «Complete offline database reconstruction»
-- (fixture commercial-financial-activation e altre due) e confermato sul database reale con
-- private.commessa_importi_lettori_scoperti = 1 riga (il clone di converti_modulo_commessa_atomic).
set local lock_timeout = '3s';

do $impronta$
declare
  r record;
  v_trovate integer := 0;
begin
  -- Il clone RLS (non SECURITY DEFINER) cambiato da 20291227150000: lo riconosce il segno lasciato nel corpo.
  for r in
    select n.nspname || '.' || p.proname as funzione, md5(p.prosrc) as v_md5
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname ~ '^commercial_rls_rpc_[0-9]+$'
       and not p.prosecdef
       and p.prosrc like '%commessa_da_vinto_senza_firma%'
       and p.prosrc like '%Il preventivo non è ancora vinto%'
  loop
    v_trovate := v_trovate + 1;
    update private.commessa_importi_lettori_verificati
       set body_md5 = r.v_md5,
           verificato_il = now()::date,
           motivo = 'Riallineato dopo 20291227150000: cambia solo il controllo d''ingresso (firmato oppure vinto) '
                    || 'e il messaggio; nessuna nuova lettura o scrittura di importi. Vedi 20291227150100.'
     where funzione = r.funzione;
    if not found then
      insert into private.commessa_importi_lettori_verificati(funzione, body_md5, verificato_il, motivo)
      values (r.funzione, r.v_md5, now()::date,
              'Verificato con 20291227150100 dopo 20291227150000 (commessa dal preventivo vinto senza firma).');
    end if;
  end loop;

  if v_trovate <> 1 then
    raise exception 'commessa_da_vinto_impronta_verificata: atteso 1 clone di converti_modulo_commessa_atomic, trovati %', v_trovate;
  end if;
end
$impronta$;

-- Dopo il riallineamento nessuna funzione deve restare scoperta: altrimenti l'accesso commerciale resta bloccato.
do $verifica$
declare v_scoperte text;
begin
  select string_agg(funzione, ', ') into v_scoperte from private.commessa_importi_lettori_scoperti;
  if v_scoperte is not null then
    raise exception 'commessa_da_vinto_impronta_verificata: restano funzioni scoperte: %', v_scoperte;
  end if;
end
$verifica$;
