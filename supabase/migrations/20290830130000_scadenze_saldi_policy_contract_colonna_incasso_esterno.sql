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
--
-- Correzione del 09/12/2026 (non tocca la produzione, dove questa migrazione era già passata):
-- known_before/known_after e il qual di scadenze_super_admin erano presi dalla produzione, che
-- in quel momento aveva una versione "pre-InitPlan" (con lo SELECT di cache intorno a has_role)
-- diversa da quella che un ambiente ricostruito da zero ottiene da 20290811220000 (senza quel
-- wrap): il controllo "Complete offline database reconstruction" falliva per questo, da quando
-- questa migrazione è entrata in main. 20290811220000 si adatta già a entrambe le forme (vedi il
-- suo replace() su scadenze_super_admin); qui si usano gli stessi tre valori che un replay da
-- zero produce davvero, verificati rieseguendo l'intera storia delle migrazioni offline.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $fix$
declare
  current_hash text;
  known_before text := '06e20b028605d91fbe0923c1bb394acf'; -- impronta originale (34 colonne attese): quella che produce un replay da zero di 20290811220000, non quella letta allora dalla produzione già derivata (vedi commento in fondo al file)
  known_after text := 'c72ecdf2d96cf91affcb0216a0a7ca95';  -- impronta dopo questa correzione (35 colonne attese)
begin
  select md5(prosrc) into current_hash from pg_proc where oid = 'private.scadenze_saldi_policy_contract()'::regprocedure;

  if current_hash = known_after then
    -- già applicata (idempotenza): niente da fare
    return;
  end if;

  if current_hash is distinct from known_before then
    raise exception 'private.scadenze_saldi_policy_contract() non è nello stato atteso (hash %): correzione non applicata per sicurezza, va rivista a mano', current_hash;
  end if;

  create or replace function private.scadenze_saldi_policy_contract() returns void language plpgsql stable security definer set search_path=pg_catalog,public as $body$
declare e record;p record;t record;roles text[];v record;
begin
 if(select count(*)from pg_policy where polrelid in('public.scadenze'::regclass,'public.invoices'::regclass)and polcmd in('r','*'))<>8 then raise exception 'EIC_SCADENZE_FINITE_POLICY count';end if;
 for e in select *from(values
('invoices','blocco_utente_bloccato','*',false,'{authenticated}'::text[],'(NOT ( SELECT utente_bloccato() AS utente_bloccato))'),
('invoices','commercial_ancestor_select','r',false,'{authenticated}'::text[],'commercial_ancestor_access(company_id, to_jsonb(invoices.*))'),
('invoices','invoices_accountant_select','r',true,'{authenticated}'::text[],'user_can_read_accountant_company(company_id)'),
('invoices','invoices_lettura_authenticated','r',true,'{authenticated}'::text[],'((client_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM orders_visibili o
  WHERE ((o.id = invoices.order_id) AND (o.customer_id = ( SELECT auth.uid() AS uid))))) OR ((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND (( SELECT e_amministratore_di(get_my_company_id()) AS e_amministratore_di) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''accountant''::app_role) AS has_role) OR ( SELECT has_permission(( SELECT auth.uid() AS uid), ''can_view_billing''::text) AS has_permission))))'),
('scadenze','blocco_utente_bloccato','*',false,'{authenticated}'::text[],'(NOT ( SELECT utente_bloccato() AS utente_bloccato))'),
('scadenze','commercial_ancestor_select','r',false,'{authenticated}'::text[],'commercial_ancestor_access(company_id, to_jsonb(scadenze.*))'),
('scadenze','scadenze_lettura','r',true,'{authenticated}'::text[],'(user_can_read_accountant_company(company_id) OR ((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND (NOT ( SELECT utente_e_cliente_esterno() AS utente_e_cliente_esterno)) AND (company_id IN ( SELECT unnest(aziende_con_uno_dei_permessi(ARRAY[''can_view_billing''::text, ''can_view_scadenzario''::text, ''can_view_tesoreria''::text, ''can_view_prima_nota''::text, ''can_view_forecast''::text, ''can_view_cruscotto''::text, ''can_view_controllo_gestione''::text, ''can_manage_payments''::text, ''can_view_costs''::text, ''can_view_financial_reports''::text, ''can_view_tickets''::text, ''can_manage_suppliers''::text, ''can_edit_settings_suppliers''::text])) AS unnest))))'),
('scadenze','scadenze_super_admin','*',true,'{authenticated}'::text[],'has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role)'))v(relation,policy,command,perm_flag,role_names,qual)loop
 select *into t from pg_class where oid=to_regclass('public.'||e.relation);
 if t.relrowsecurity is not true or t.relforcerowsecurity is not false then raise exception 'EIC_SCADENZE_FINITE_POLICY rls';end if;
 select *into p from pg_policy where polrelid=t.oid and polname=e.policy;
 if not found then raise exception 'EIC_SCADENZE_FINITE_POLICY missing';end if;
 select array_agg(coalesce(r.rolname,'PUBLIC')order by coalesce(r.rolname,'PUBLIC')collate "C")into roles from unnest(p.polroles)x(id)left join pg_roles r on r.oid=x.id;
 if p.polcmd::text is distinct from e.command or p.polpermissive is distinct from e.perm_flag or roles is distinct from e.role_names or pg_get_expr(p.polqual,p.polrelid)is distinct from e.qual then raise exception 'EIC_SCADENZE_FINITE_POLICY definition';end if;
 end loop;
 for e in select *from(values('public.scadenze_incassi_canonici','ab52e7d1096d186e15fca1ca8514a7ed',36),('public.documenti_fiscali_elenco_con_importate','1b4b3b7502b69edbc7ade3aa1b56c93e',35))d(sig,hash,col_count)loop
 select c.reloptions,md5(pg_get_viewdef(c.oid,true))hash into v from pg_class c where c.oid=to_regclass(e.sig);
 if not found or v.hash is distinct from e.hash or v.reloptions is distinct from array['security_invoker=true']::text[]then raise exception 'EIC_SCADENZE_FINITE_POLICY source';end if;
 end loop;
 if(select count(*)from pg_attribute where attrelid='public.scadenze_incassi_canonici'::regclass and attnum>0 and not attisdropped)<>36
 or not exists(select 1 from pg_attribute where attrelid='public.scadenze_incassi_canonici'::regclass and attnum=35 and attname='piano_nc_da_verificare'and atttypid='boolean'::regtype)
 or not exists(select 1 from pg_attribute where attrelid='public.scadenze_incassi_canonici'::regclass and attnum=36 and attname='credit_note_applied'and atttypid='boolean'::regtype)then raise exception 'EIC_SCADENZE_FINITE_POLICY flags';end if;
end
$body$;

  -- Verifica immediata: la funzione deve passare da sola, altrimenti la transazione fallisce
  -- e la migrazione non lascia nulla a metà.
  perform private.scadenze_saldi_policy_contract();

  select md5(prosrc) into current_hash from pg_proc where oid = 'private.scadenze_saldi_policy_contract()'::regprocedure;
  if current_hash is distinct from known_after then
    raise exception 'private.scadenze_saldi_policy_contract() non ha l''impronta attesa dopo la correzione (hash %)', current_hash;
  end if;
end
$fix$;
