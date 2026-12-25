-- PROPOSTA, NON APPLICATA. Fa partire gli invii di massa WhatsApp.
--
-- PRIMA deve essere online la funzione process-scheduled-broadcasts (il deploy parte dal push su main):
-- applicata prima, il cron chiamerebbe ogni minuto un indirizzo che non esiste.
-- Quando si applica: apply_migration, riallineare la versione, spostare il file in supabase/migrations/.
-- Prima di applicarla guardare cosa c'è in coda (gli invii fermi da più di un giorno la funzione NON li spedisce,
-- li chiude come «Non riuscito»):
--   select id, company_id, scheduled_at, total_contacts from public.whatsapp_broadcasts where status in ('scheduled','sending');

-- 1. «Annulla»: finora mancava la regola di modifica, quindi il pulsante non cambiava nessuna riga.
--    Si può solo annullare un invio non concluso, della propria azienda; le colonne scrivibili sono due.
revoke update on public.whatsapp_broadcasts from authenticated, anon;
grant update (status, cancelled_at) on public.whatsapp_broadcasts to authenticated;

drop policy if exists "Company users can cancel broadcasts" on public.whatsapp_broadcasts;
create policy "Company users can cancel broadcasts" on public.whatsapp_broadcasts
  for update to authenticated
  using (
    status in ('scheduled', 'sending')
    and (
      company_id in (select p.company_id from public.profiles p where p.id = (select auth.uid()))
      or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'super_admin'::public.app_role)
    )
  )
  with check (
    status = 'cancelled'
    and (
      company_id in (select p.company_id from public.profiles p where p.id = (select auth.uid()))
      or exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'super_admin'::public.app_role)
    )
  );

-- 2. Il cron, ogni minuto. La funzione risponde a pg_net entro 5 secondi e finisce da sola.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'invii-massa-whatsapp';
    perform cron.schedule('invii-massa-whatsapp', '* * * * *', $job$
      select net.http_post(
        url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/process-scheduled-broadcasts',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
          (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
        body := '{}'::jsonb,
        timeout_milliseconds := 15000)
      where exists (select 1 from public.whatsapp_broadcasts
                     where (status in ('scheduled', 'sending') and scheduled_at <= now())
                        or (status = 'completed' and completed_at > now() - interval '3 days'))
    $job$);
  end if;
end $$;
