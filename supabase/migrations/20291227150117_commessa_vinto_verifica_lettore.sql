-- 20291227150000 cambia il requisito di firma, senza aggiungere letture di importi.
-- Verifichiamo il corpo precedente invertendo esclusivamente quella sostituzione.
-- L'identificativo del clone varia tra database e ricostruzioni locali.
set local lock_timeout = '3s';

do $verifica$
declare
  prima constant text := $prima$  if not (contratto->>'firmato')::boolean then
    raise exception 'Il preventivo non è firmato: la commessa nasce dal contratto. Fallo firmare (firma digitale o accettazione dal link) oppure registra la firma su carta.'$prima$;
  dopo constant text := $dopo$  -- commessa_da_vinto_senza_firma: basta il preventivo vinto, il contratto caricato è facoltativo.
  if not (contratto->>'firmato')::boolean and not (chiave <> 'fv' and q->>'stato' = 'accettato') then
    raise exception 'Il preventivo non è ancora vinto: segnalo come vinto (anche senza firma, dall''elenco dei preventivi) oppure mandalo in firma.'$dopo$;
  suffisso text;
  lettore text;
  corpo text;
  registrato text;
begin
  select substring(prosrc from 'private[.]commercial_rls_rpc_([0-9]+)')
    into strict suffisso
    from pg_proc
   where oid = 'public.converti_modulo_commessa_atomic(text,uuid,boolean,boolean,text,uuid[])'::regprocedure;
  lettore := 'private.commercial_rls_rpc_' || suffisso;
  select prosrc into strict corpo from pg_proc
   where oid = (lettore || '(text,uuid,boolean,boolean,text,uuid[])')::regprocedure
     and not prosecdef;
  if position(dopo in corpo) = 0 or position(dopo in substr(corpo, position(dopo in corpo) + 1)) > 0 then
    raise exception 'Modifica della firma non riconosciuta nel lettore di commessa';
  end if;

  select body_md5 into strict registrato
    from private.commessa_importi_lettori_verificati
   where funzione = lettore for update;
  if registrato is distinct from md5(corpo) then
    if registrato is distinct from md5(replace(corpo, dopo, prima)) then
      raise exception 'Il lettore ha altre modifiche da verificare';
    end if;
    update private.commessa_importi_lettori_verificati
       set body_md5 = md5(corpo), verificato_il = current_date,
           motivo = '20291227150000: preventivo vinto anche senza firma, letture degli importi invariate.'
     where funzione = lettore;
  end if;
  if exists (select 1 from private.commessa_importi_lettori_scoperti) then
    raise exception 'Restano lettori di importi non verificati';
  end if;
end
$verifica$;
