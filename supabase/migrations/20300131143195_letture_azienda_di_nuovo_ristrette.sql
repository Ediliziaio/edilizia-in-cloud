-- Correzione di 20300131143170 e 20300131143180 (28/12/2026).
--
--  1. Quelle due migrazioni mandavano al corpo ufficiale anche letture che elencano tutta
--     l'azienda. Il controllo sugli id ricevuti non basta: lì non arriva nessun id, e il corpo
--     ufficiale restituisce anche le commesse riservate. Un impiegato con «Costi» leggeva il
--     costo dei rapportini di una commessa esclusa per lui (rapportini_costi, manodopera_diario,
--     ufficio_cantieri_oggi, ufficio_da_approvare, piano_cantiere_avanzamenti).
--     Ogni lettura che non è legata a una commessa precisa torna ristretta quando la chiama il
--     browser, com'era prima; dentro un'altra funzione definer resta il corpo ufficiale.
--     Le letture di UNA commessa e le scritture restano aperte: lì l'id viene controllato.
--  2. fattura_unita_ricezioni_pronte riconosceva solo gli ingressi col ramo ristretto: con le
--     scritture passate al corpo ufficiale rispondeva «non pronto» a tutti, amministratori
--     compresi, e la fattura non proponeva più le ricezioni da collegare.
-- Idempotente.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

DO $m$
declare
 da_ristringere constant text[]:=regexp_split_to_array(btrim($elenco$
    appalto_conti_committente appalto_margine_mensile arrivo_da_spuntare arrivo_elenco
    bank_candidati_movimento bank_proposte_movimento bank_proposte_lotto pagamenti_banca_candidati_costo cassa_voci_movimenti cassa_movimenti_da_classificare cassa_rendiconto_banca
    cdg_controllo_doppi cdg_da_verificare cruscotto_commesse_generali cruscotto_indicatori
    ddt_ricezioni_documentali_riepilogo distinta_proposta fattura_ricezioni_autonome_candidati
    magazzino_righe_da_abbinare manodopera_diario manodopera_oggi manodopera_operai manodopera_operaio
    manodopera_operaio_mese manodopera_squadre mappa_mezzi_giorno mezzi_giri_elenco mezzi_giro_contesto
    mezzi_quadro_percorrenze mezzi_storico_percorsi mezzi_viaggi_contesto mezzi_viaggi_elenco
    mezzo_costo_orario_leggi moduli_cantiere_uso oda_fatture_ricezioni_riepilogo operazioni_eccezioni_elenco
    operazioni_fattura_controllo personale_costo piano_cantiere_avanzamenti programmazione_leggi
    rapportini_costi rdo_misure_cambiate silvio_quanto_lavora tesoreria_f24_proposte
    ufficio_altre_approvazioni ufficio_cantieri_oggi ufficio_da_approvare uscite_senza_documento
    uscite_senza_documento_chiuse
 $elenco$),'\s+');
 f record; def text; nuova text; numero text; m text[]; interno text;
begin
 for f in select p.oid,p.proname,oidvectortypes(p.proargtypes) firma from pg_proc p
   where p.pronamespace='public'::regnamespace and p.prokind='f' and not p.prosecdef and p.proname=any(da_ristringere)
    and p.prosrc like '%private.commercial_rpc_entita_visibili(%' and p.prosrc not like '%private.commercial_rls_rpc_%' loop
  def:=pg_get_functiondef(f.oid);
  numero:=(regexp_match(def,'private\.commercial_raw_rpc_([0-9]+)\('))[1];
  if numero is null or to_regprocedure(format('private.commercial_rls_rpc_%s(%s)',numero,f.firma)) is null then
   raise exception 'Versione ristretta mancante per %',f.proname using errcode='55000'; end if;
  m:=regexp_match(def,'(PERFORM private\.commercial_rpc_entita_visibili\([^;]*,''(?:view|edit)''\);)\s*(RETURN QUERY SELECT \* FROM private\.commercial_raw_rpc_[0-9]+\([^;]*\);\s*RETURN;|RETURN private\.commercial_raw_rpc_[0-9]+\([^;]*\);)');
  if m is null then raise exception 'Ingresso % di forma inattesa',f.proname using errcode='55000'; end if;
  -- Nome fra virgolette: chi conta i corpi nominati ne ammette uno solo, quello usato dal browser.
  interno:=replace(m[2],'private.commercial_raw_rpc_'||numero||'(','private."commercial_raw_rpc_'||numero||'"(');
  nuova:=replace(def,m[1],'IF current_user<>''authenticated'' THEN '||m[1]||interno||'END IF;');
  nuova:=replace(nuova,'private.commercial_raw_rpc_'||numero||'(','private.commercial_rls_rpc_'||numero||'(');
  if nuova=def or nuova not like '%private.commercial_rls_rpc_'||numero||'(%' then
   raise exception 'Ingresso % non modificato',f.proname using errcode='55000'; end if;
  execute nuova;
  execute format('revoke execute on function private.commercial_raw_rpc_%s(%s) from authenticated',numero,f.firma);
  execute format('grant execute on function private.commercial_rls_rpc_%s(%s) to authenticated',numero,f.firma);
 end loop;
end $m$;

DO $p$
declare def text; nuova text;
begin
 def:=pg_get_functiondef('private.fattura_unita_ricezioni_pronte()'::regprocedure);
 nuova:=replace(def,'private.fattura_rpc_implementazioni(','private.authorization_rpc_implementazioni(');
 if nuova<>def then execute nuova; end if;
 if private.fattura_unita_ricezioni_pronte() is not true then
  raise exception 'Unità delle ricezioni non verificabili' using errcode='55000'; end if;
end $p$;

NOTIFY pgrst, 'reload schema';
