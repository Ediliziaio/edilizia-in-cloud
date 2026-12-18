-- PROPOSTA, non applicata (17/12/2026). Non sta in supabase/migrations/ apposta:
-- da lì andrebbe in produzione al primo push.
--
-- Le funzioni che arruolano nell'outreach guardano la blocklist solo sulle righe
-- della piattaforma:
--     es.company_id = c_piattaforma
-- e ignorano le righe GLOBALI (company_id vuoto): rimbalzi e segnalazioni spam
-- registrati per tutte le aziende. Al 17/12 erano 14 rimbalzi e 2 segnalazioni;
-- un prospect con una segnalazione spam globale risultava ancora contattabile.
--
-- `outreach_acquire_brand_lock` guarda già TUTTE le righe (anche quelle delle
-- aziende clienti); `outreach-dispatch` dal 17/12 guarda piattaforma + globali.
-- Questa proposta porta le due funzioni di arruolamento alla stessa regola del
-- dispatcher: piattaforma + globali, non le disiscrizioni delle aziende clienti
-- (un «no» a un'impresa cliente non è un «no» all'outreach).
--
-- Come applicarla (CLAUDE.md): apply_migration con questo corpo, riallineare la
-- versione nel registro, salvare il file in supabase/migrations/ con la stessa
-- versione. Idempotente: se il testo vecchio non c'è più, non fa niente.
--
-- Prova prima, in transazione annullata:
--   begin; <questo blocco>;
--   select prosrc like '%es.company_id = c_piattaforma%' from pg_proc where proname in ('outreach_arruola_liste','outreach_arruola_riprese');  -- false, false
--   rollback;

do $$
declare
  f record;
  def text;
  nuovo text;
begin
  for f in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('outreach_arruola_liste', 'outreach_arruola_riprese')
  loop
    def := pg_get_functiondef(f.oid);
    nuovo := replace(def, 'es.company_id = c_piattaforma', '(es.company_id = c_piattaforma or es.company_id is null)');
    if nuovo <> def then
      execute nuovo;
      raise notice '% aggiornata', f.proname;
    else
      raise notice '% già a posto', f.proname;
    end if;
  end loop;
end $$;
