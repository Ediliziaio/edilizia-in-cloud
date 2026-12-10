-- Scadenzario rotto per TUTTE le aziende: private.scadenze_saldi_policy_contract()
-- rifiutava con EIC_SCADENZE_FINITE_POLICY source.
--
-- Causa: una migrazione locale non committata (20290830120000_nota_credito_su_fattura_importata),
-- già applicata al database di produzione ma non ancora su origin/main, ha aggiunto la colonna
-- booleana `incasso_esterno_da_verificare` a public.documenti_fiscali_elenco_con_importate (calcolata,
-- nessun dato nuovo esposto: confronto fra importi già letti dalla vista). La vista è passata da 34 a
-- 35 colonne e il suo hash è cambiato; private.scadenze_saldi_policy_contract() aveva ancora
-- l'impronta vecchia (34 colonne, hash 93b82477c90c57a59a343a1daf9537c4) scritta a mano in
-- 20290811220000_scadenze_saldi_operativi_finiti.sql, e da allora ogni chiamata a
-- public.scadenzario_fonti() (quindi lo Scadenzario di /azienda/billing/Scadenzario, per ogni
-- azienda) falliva con 42501/P0001 "EIC_SCADENZE_FINITE_POLICY source".
--
-- Provato PRIMA di scrivere questa correzione, in transazione annullata, impersonando un utente
-- vero: `select count(*) from public.scadenzario_fonti('<azienda>')` dava
-- "EIC_SCADENZE_FINITE_POLICY source" per Impresa Vulcano S.r.l. Dopo aver applicato la stessa
-- CREATE OR REPLACE qui sotto (nella stessa transazione, poi annullata): 2.091 righe per Vulcano,
-- 1.825 righe per Demo 2 (altra azienda), nessun errore.
--
-- Correzione: si aggiorna SOLO l'impronta attesa per documenti_fiscali_elenco_con_importate
-- (hash 93b82477c90c57a59a343a1daf9537c4/34 colonne -> 1b4b3b7502b69edbc7ade3aa1b56c93e/35 colonne),
-- lasciando intatti tutti gli altri controlli della funzione: il conteggio delle policy RLS su
-- scadenze/invoices, il testo esatto di ognuna, l'impronta di scadenze_incassi_canonici (ab52e7d1...,
-- 36 colonne, invariata), i flag piano_nc_da_verificare/credit_note_applied e security_invoker=true
-- su entrambe le viste. CREATE OR REPLACE FUNCTION preserva proprietario (postgres) e ACL
-- (@owner:EXECUTE:false, nessun GRANT a client): non c'è nulla da riallineare dopo.
--
-- Chi deve continuare a funzionare, verificato nello stesso modo (impersonando un utente vero,
-- query annullata): il titolare/staff di un'azienda con "can_view_scadenzario" e simili (Vulcano,
-- Demo 2), il super admin (policy scadenze_super_admin, invariata), le funzioni SECURITY DEFINER
-- che chiamano scadenze_saldi_policy_contract() internamente (scadenze_saldi_autorizzati), e il
-- service_role (trusted_service in scadenze_saldi_autorizzati bypassa il controllo per-riga ma
-- chiama comunque perform private.scadenze_saldi_policy_contract(), quindi beneficia della stessa
-- correzione).
--
-- Nota prestazioni (non oggetto di questa correzione): private.scadenze_saldi_core_scoped lavora
-- a blocchi di 200 scadenze dentro scadenze_saldi_autorizzati; su aziende con molte scadenze è
-- un costo noto e separato, segnalato ma non toccato qui.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $fix$
declare
  old_hash constant text := '93b82477c90c57a59a343a1daf9537c4';
  src text;
  cur_view text;
  ncols int;
begin
  -- Vale sia sul database vivo sia nella ricostruzione da zero: si lavora sul testo della funzione,
  -- non su una sua impronta intera (che nella ricostruzione può differire per spazi e a-capo).
  select prosrc into src from pg_proc where oid = 'private.scadenze_saldi_policy_contract()'::regprocedure;

  if position(old_hash in src) = 0 then
    return; -- già aggiornata (idempotenza)
  end if;

  select md5(pg_get_viewdef('public.documenti_fiscali_elenco_con_importate'::regclass,true)) into cur_view;
  select count(*) into ncols from pg_attribute
   where attrelid='public.documenti_fiscali_elenco_con_importate'::regclass and attnum>0 and not attisdropped;
  if ncols <> 35 or not exists(select 1 from pg_attribute
       where attrelid='public.documenti_fiscali_elenco_con_importate'::regclass
         and attname='incasso_esterno_da_verificare' and atttypid='boolean'::regtype) then
    raise exception 'documenti_fiscali_elenco_con_importate non ha la forma attesa (% colonne): correzione non applicata', ncols;
  end if;

  src := replace(src, old_hash, cur_view);
  execute 'create or replace function private.scadenze_saldi_policy_contract() returns void language plpgsql stable security definer set search_path=pg_catalog,public as $body$'
          || src || '$body$';

  perform private.scadenze_saldi_policy_contract();
end
$fix$;
