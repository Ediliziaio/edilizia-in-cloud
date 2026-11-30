-- Il file LIPE può dire chi ha prodotto il software che l'ha scritto
-- (frontespizio, IdentificativoProdSoftware: codice fiscale del produttore).
-- Per i file generati da Edilizia in Cloud il produttore è uno, per ogni azienda e
-- ogni anno: la sede è platform_settings, chiave `lipe_identificativo_software`,
-- non le impostazioni IVA dell'azienda. Il valore non è un segreto (niente
-- _key/_secret/_token/_pass nel nome: resta nella tabella, non nel Vault) e il
-- browser lo deve leggere per scrivere il file: si aggiunge all'elenco della
-- lettura per `authenticated`. Senza valore l'elemento non si scrive.
--
-- La regola esistente ha un elenco chiuso di chiavi: si ricrea con la chiave in più,
-- tenendo le tre di prima (20280925220000_platform_settings_lettura_provider_email).
-- Transazione brevissima: CREATE POLICY qui blocca le tabelle di auth fino al COMMIT.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

DROP POLICY IF EXISTS platform_settings_lettura_authenticated ON public.platform_settings;
CREATE POLICY platform_settings_lettura_authenticated ON public.platform_settings
  FOR SELECT TO authenticated
  USING (key = ANY (ARRAY['meta_app_id', 'referral_commission_policy', 'email_transactional_provider',
                          'lipe_identificativo_software']));
