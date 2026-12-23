-- Quattro tabelle che l'app ascoltava in diretta senza riceverne niente, perché non erano nella
-- pubblicazione `supabase_realtime` (23/12/2026): azioni proposte dall'AI, guardiano della spesa
-- pubblicitaria, funzioni attivate e abbonamento.
--
-- Pesano poco: una sessantina di scritture al giorno in tutto. Hanno già la RLS, quindi inserimenti e
-- modifiche arrivano solo a chi può leggere la riga. Le cancellazioni il server non le filtra, ma
-- con la replica identity predefinita (che resta tale) spedisce la sola chiave.
--
-- I sopralluoghi NON sono qui: prima deve essere online la correzione del loro autosalvataggio.
-- Per tornare indietro: ALTER PUBLICATION supabase_realtime DROP TABLE public.<tabella>;

do $$
begin
  perform set_config('lock_timeout', '3s', true);

  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ai_action_proposals') then
    alter publication supabase_realtime add table public.ai_action_proposals;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ad_spend_guard') then
    alter publication supabase_realtime add table public.ad_spend_guard;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'company_feature_overrides') then
    alter publication supabase_realtime add table public.company_feature_overrides;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'company_subscriptions') then
    alter publication supabase_realtime add table public.company_subscriptions;
  end if;
end $$;
