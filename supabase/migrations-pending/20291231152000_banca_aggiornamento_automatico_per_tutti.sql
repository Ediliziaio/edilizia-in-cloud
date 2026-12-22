-- L'aggiornamento bancario delle 7 e delle 18 (ora italiana) vale per ogni azienda con una banca collegata.
--
-- Era nato per una sola azienda: girava solo con una riga in bank_sync_settings con automatic_sync = true, e
-- quella riga non la scrive nessuna schermata. Al 22/12/2026 quattro aziende su cinque con la banca collegata
-- ricevevano i movimenti solo premendo «Aggiorna movimenti».
--
-- Regola nuova, senza scrivere dati:
--  * nessuna riga in bank_sync_settings  -> automatico, sui conti attivi. Non si crea la riga di proposito:
--    la sua presenza accende la scelta dei conti, che spegne quelli non scelti e svuoterebbe la Tesoreria;
--  * riga con automatic_sync = false     -> spento;
--  * riga con automatic_sync = true      -> come prima, solo i conti scelti.
-- Restano fuori le aziende eliminate e i due piani senza collegamento bancario (gli stessi di
-- blocksBankConnection in shared/freemium.ts), che la edge function rifiuta.
--
-- VA INSIEME a bank-distyra aggiornata: la versione vecchia rifiuta le aziende senza riga. Non applicarla a
-- ridosso delle 7 o delle 18.

CREATE OR REPLACE FUNCTION public.bank_sync_automatico(p_company uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 SELECT EXISTS(
   SELECT 1 FROM public.companies co
     LEFT JOIN public.bank_sync_settings s ON s.company_id = co.id
    WHERE co.id = p_company AND co.deleted_at IS NULL
      AND coalesce(s.automatic_sync, true)
      AND (co.subscription_plan_id IS NULL OR co.subscription_plan_id::text NOT IN (
        'b757a5a2-f1e7-4e16-86a6-915c0636ba99', '6fb6e4aa-f985-4e0d-9810-c3728c847b0a'))
 );
$$;
REVOKE ALL ON FUNCTION public.bank_sync_automatico(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_automatico(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bank_sync_enqueue(p_now timestamptz DEFAULT now())
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; n integer:=0; v_slot timestamptz; v_secret text;
BEGIN
 IF extract(hour FROM p_now AT TIME ZONE 'Europe/Rome') NOT IN(7,18) THEN RETURN 0; END IF;
 v_slot:=date_trunc('hour',p_now);
 SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name='cron_secret';
 IF v_secret IS NULL THEN RAISE EXCEPTION 'Segreto del servizio non configurato'; END IF;
 FOR r IN
  INSERT INTO public.bank_sync_runs(company_id,connection_id,slot)
  SELECT c.company_id,c.id,v_slot FROM public.bank_connections c
  WHERE c.provider_slug='distyra' AND c.status='linked' AND c.provider_connection_id IS NOT NULL
  AND public.bank_sync_automatico(c.company_id)
  AND EXISTS(SELECT 1 FROM public.bank_accounts a WHERE a.connection_id=c.id AND a.company_id=c.company_id AND a.is_active
   -- Chi ha la scelta dei conti aggiorna solo quelli scelti.
   AND (NOT EXISTS(SELECT 1 FROM public.bank_sync_settings s WHERE s.company_id=c.company_id)
    OR EXISTS(SELECT 1 FROM public.bank_account_choices ch WHERE ch.account_id=a.id AND ch.company_id=a.company_id)))
  ON CONFLICT(connection_id,slot) DO NOTHING RETURNING id,company_id,connection_id
 LOOP
  PERFORM net.http_post(url:='https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/bank-distyra',
   headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',v_secret),
   body:=jsonb_build_object('action','sync-scheduled','company_id',r.company_id,'connection_id',r.connection_id,'run_id',r.id),timeout_milliseconds:=15000);
  n:=n+1;
 END LOOP;
 RETURN n;
END $function$;
REVOKE ALL ON FUNCTION public.bank_sync_enqueue(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sync_enqueue(timestamptz) TO service_role;

-- Il controllo salute segue la stessa regola, altrimenti un giro fermo resterebbe invisibile per le aziende nuove.
create or replace function public.ops_banche_salute()
returns table(azienda text, problema text, dettaglio text)
language sql
stable
security definer
set search_path = public
as $$
  with collegamenti as (
    select bc.id, bc.company_id, c.name as azienda, bc.institution_name,
           bc.error_message, bc.last_sync_at, bc.created_at,
           public.bank_sync_automatico(bc.company_id) as automatico
      from bank_connections bc
      join companies c on c.id = bc.company_id
     where bc.status = 'linked' and c.deleted_at is null
  )
  select azienda, 'collegamento bancario in errore',
         institution_name || ' — ' || error_message
    from collegamenti where error_message is not null
  union all
  select l.azienda, 'conto collegato da più di 24 ore e ancora senza un movimento',
         l.institution_name || ' — ' || count(*) || ' conto/i attivi, zero movimenti'
    from collegamenti l
    join bank_accounts a on a.connection_id = l.id and a.is_active
   where l.error_message is null and l.created_at < now() - interval '24 hours'
     and not exists (select 1 from bank_transactions t where t.account_id = a.id)
   group by l.azienda, l.institution_name
  union all
  select azienda, 'aggiornamento automatico fermo da più di 26 ore',
         institution_name || ' — ultimo aggiornamento ' ||
         coalesce(to_char(last_sync_at, 'DD/MM/YYYY HH24:MI'), 'mai')
    from collegamenti
   where automatico and (last_sync_at is null or last_sync_at < now() - interval '26 hours');
$$;

revoke all on function public.ops_banche_salute() from public, anon, authenticated;
