-- Letture d'ufficio di nuovo veloci (e funzionanti) nelle aziende con aree riservate (28/12/2026).
--
-- 20300131143195 le ha rimesse sulla copia ristretta, che gira coi permessi del browser: filtra le
-- commesse riservate, ma «Cantieri di oggi» impiega 5-14 secondi, il cruscotto supera i 12, e
-- programmazione, presenze, mezzi, avanzamenti danno 42501, perché leggono tabelle chiuse al browser.
--
-- Il ramo ristretto serve solo a chi ha DAVVERO qualche commessa vietata. Chi le vede tutte non ha
-- niente da farsi nascondere: usa il corpo ufficiale, come nelle altre aziende, coi permessi scritti
-- lì dentro. Chi ne ha anche una sola vietata resta sulla copia ristretta, com'era.
-- Resta fuori fattura_ricezioni_autonome_candidati: private.fattura_unita_ricezioni_pronte pretende
-- che il suo corpo ufficiale non sia eseguibile dal browser.
-- Idempotente.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.commercial_commesse_tutte_visibili(p_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
declare v_io uuid:=auth.uid(); v_aziende uuid[]; v_az uuid;
begin
 if v_io is null then return false; end if;
 -- L'azienda chiesta, quella corrente e ogni azienda con aree riservate di cui si fa parte: chi non
 -- passa l'azienda (p_company nullo) può leggere da una qualsiasi di queste.
 select array_agg(distinct x) into v_aziende from (
  select p_company x union select public.get_effective_company_id() union select public.get_my_company_id()
  union select c.company_id from (select company_id from public.commercial_resource_policies
    union select company_id from public.marketing_calendars where booking_settings is not null and booking_settings<>'null'::jsonb) c
   where private.commercial_member(v_io,c.company_id)) a where x is not null;
 if v_aziende is null then return false; end if;
 foreach v_az in array v_aziende loop
  if not coalesce(private.commercial_member(v_io,v_az),false) then return false; end if;
  continue when private.commercial_admin(v_io,v_az);
  -- Ogni commessa e ogni fattura deve essere visibile, importi compresi. Si ferma alla prima vietata.
  if exists(select 1 from public.orders o
     cross join lateral private.commercial_ancestor_coppia(v_io,v_az,to_jsonb(o),'view',0,'{}'::text[]) d
    where o.company_id=v_az and (d.allowed is not true or d.values_allowed is not true)) then return false; end if;
  if exists(select 1 from public.invoices i
     cross join lateral private.commercial_ancestor_coppia(v_io,v_az,to_jsonb(i),'view',0,'{}'::text[]) d
    where i.company_id=v_az and i.order_id is null and num_nonnulls((to_jsonb(i)->>'quote_id'),(to_jsonb(i)->>'opportunity_id'))>0
     and (d.allowed is not true or d.values_allowed is not true)) then return false; end if;
 end loop;
 return true;
end $f$;
REVOKE ALL ON FUNCTION private.commercial_commesse_tutte_visibili(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.commercial_commesse_tutte_visibili(uuid) TO authenticated,service_role;
COMMENT ON FUNCTION private.commercial_commesse_tutte_visibili(uuid) IS
 'Vero se chi chiama non ha nessuna commessa vietata dalle aree riservate: allora le letture di tutta l''azienda usano il corpo ufficiale. Nel dubbio risponde falso. Non esposta dall''API.';

DO $m$
declare
 letture constant text[]:=regexp_split_to_array(btrim($elenco$
    appalto_conti_committente appalto_margine_mensile arrivo_da_spuntare arrivo_elenco
    bank_candidati_movimento bank_proposte_movimento bank_proposte_lotto pagamenti_banca_candidati_costo
    cassa_voci_movimenti cassa_movimenti_da_classificare cassa_rendiconto_banca cdg_controllo_doppi
    cdg_da_verificare cruscotto_commesse_generali cruscotto_indicatori ddt_ricezioni_documentali_riepilogo
    distinta_proposta magazzino_righe_da_abbinare manodopera_diario manodopera_oggi manodopera_operai
    manodopera_operaio manodopera_operaio_mese manodopera_squadre mappa_mezzi_giorno mezzi_giri_elenco
    mezzi_giro_contesto mezzi_quadro_percorrenze mezzi_storico_percorsi mezzi_viaggi_contesto
    mezzi_viaggi_elenco mezzo_costo_orario_leggi moduli_cantiere_uso oda_fatture_ricezioni_riepilogo
    operazioni_eccezioni_elenco operazioni_fattura_controllo personale_costo piano_cantiere_avanzamenti
    programmazione_leggi rapportini_costi rdo_misure_cambiate silvio_quanto_lavora tesoreria_f24_proposte
    ufficio_altre_approvazioni ufficio_cantieri_oggi ufficio_da_approvare uscite_senza_documento
    uscite_senza_documento_chiuse
 $elenco$),'\s+');
 f record; def text; nuova text; numero text; azienda text;
begin
 for f in select p.oid,p.proname,oidvectortypes(p.proargtypes) firma from pg_proc p
   where p.pronamespace='public'::regnamespace and p.prokind='f' and not p.prosecdef and p.proname=any(letture)
    and p.prosrc not like '%private.commercial_commesse_tutte_visibili(%' loop
  def:=pg_get_functiondef(f.oid);
  numero:=(regexp_match(def,'private\.commercial_rls_rpc_([0-9]+)\('))[1];
  azienda:=(regexp_match(def,'IF current_user<>''authenticated'' THEN PERFORM private\.commercial_rpc_entita_visibili\((.*?),ARRAY\[\]::uuid\[\]'))[1];
  if numero is null or azienda is null or position('private."commercial_raw_rpc_'||numero||'"(' in def)=0 then
   raise exception 'Ingresso % di forma inattesa',f.proname using errcode='55000'; end if;
  nuova:=replace(def,'IF current_user<>''authenticated'' THEN PERFORM private.commercial_rpc_entita_visibili(',
   'IF current_user<>''authenticated'' OR private.commercial_commesse_tutte_visibili('||azienda||') THEN PERFORM private.commercial_rpc_entita_visibili(');
  if nuova=def then raise exception 'Ingresso % non modificato',f.proname using errcode='55000'; end if;
  execute format('grant execute on function private.commercial_raw_rpc_%s(%s) to authenticated',numero,f.firma);
  execute nuova;
 end loop;
end $m$;

NOTIFY pgrst, 'reload schema';
