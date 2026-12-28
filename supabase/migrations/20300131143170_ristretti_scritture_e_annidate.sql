-- Aziende con un calendario di prenotazione o una pipeline riservata: chi non è
-- amministratore passa dal ramo ristretto (private.commercial_rls_rpc_*), che lavora
-- coi permessi del browser. Lì ogni scrittura su una tabella chiusa al browser è
-- rifiutata (42501), qualunque permesso abbia la persona.
--
-- 28/12/2026: un operaio non riusciva a mandare la foto di una bolla
-- (ddt_documento_accoda → «new row violates row-level security policy for table
-- ddt_document_jobs»), e l'app gli diceva di chiedere il permesso al titolare.
--
-- 20290823151000 aveva già mandato al corpo ufficiale le funzioni che non toccano le
-- vendite, ma le riconosceva cercando parole («whatsapp», «calendar»…) fino a sei
-- passaggi di distanza: bastava che un controllo dei permessi nominasse i calendari, o
-- che un vincolo elencasse la provenienza «whatsapp», per lasciarle rotte.
--
-- Qui:
--  1. l'elenco scritto sotto va al corpo ufficiale: tutte le scritture che, seguendo ogni
--     chiamata, non arrivano ai dati delle vendite; le letture che, chiamate da un
--     impiegato vero, davano 42501 o un risultato monco; e le poche che trasformano un
--     preventivo, un modulo o un appuntamento preciso in lavoro. I permessi stanno nel
--     corpo e restano. In più, prima di entrare, ogni id ricevuto che sia una commessa,
--     una trattativa, un preventivo… deve essere visibile a chi chiama
--     (private.commercial_rpc_entita_visibili);
--  2. chi va già al corpo ufficiale ci va anche quando lo chiama un'altra funzione
--     definer (prima: «Authenticated resource-aware reader required»), come fanno già le
--     funzioni dell'IVA;
--  3. le altre funzioni senza vendite, quando le chiama una funzione definer (che ha già
--     fatto i suoi controlli), usano il corpo ufficiale; chiamate dal browser restano ristrette.
--
-- Resta fuori anche cg_get_aging: lo scadenzario che legge (scadenzario_fonti) toglie righe, senza
-- errore, quando non è chiamato direttamente dal browser.
-- Ricerche di contatti, conversazioni, campagne, chiamate e pannelli di vendita restano ristretti.
-- Idempotente: rilanciata non cambia niente.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='90s';

CREATE OR REPLACE FUNCTION private.commercial_rpc_entita_visibili(p_company uuid,p_ids uuid[],p_azione text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
declare v_id uuid; v_tab text; v_riga jsonb;
begin
 for v_id in select distinct x from unnest(p_ids) x where x is not null and x is distinct from p_company loop
  foreach v_tab in array array['orders','quotes','marketing_opportunities','marketing_contacts','appointments','surveys','invoices','tasks'] loop
   v_riga:=private.commercial_record_by_id(v_tab,v_id);
   continue when v_riga is null;
   if private.commercial_ancestor_allowed(auth.uid(),private.commercial_uuid(v_riga->>'company_id'),v_riga,p_azione) is not true then
    raise exception 'Questo elemento è riservato: non puoi usarlo' using errcode='42501';
   end if;
   exit;
  end loop;
 end loop;
end $f$;
REVOKE ALL ON FUNCTION private.commercial_rpc_entita_visibili(uuid,uuid[],text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.commercial_rpc_entita_visibili(uuid,uuid[],text) TO authenticated,service_role;
COMMENT ON FUNCTION private.commercial_rpc_entita_visibili(uuid,uuid[],text) IS
 'Prima del corpo ufficiale: gli id commerciali ricevuti devono essere visibili a chi chiama. Non esposta dall''API.';

DO $m$
declare
 da_aprire constant text[]:=regexp_split_to_array(btrim($elenco$
    acconto_incassa accordi_fornitori_proposte acquisti_assegna_fornitore acquisti_collegamento_cambia_stato
    acquisti_richiedi_offerta affida_voci affidamento_modifica affidamento_togli aggiorna_ritenuta_bonifico
    aggiungi_fasi_commessa annulla_saldo_fattura_ricevuta appalto_conti_committente appalto_margine_mensile
    appalto_rendiconto_recupera appalto_sal_collega_fattura appalto_sal_crea appalto_sal_firma_annulla
    appalto_sal_scollega_fattura arrivo_elenco arrivo_registra arrivo_riordina arrivo_segna_reclamo
    assegna_alle_fasi bank_associa_pagamenti bank_candidati_movimento bank_conferma_lotto
    bank_conferma_ripartizione bank_context_save bank_proposte_lotto bank_proposte_movimento
    bank_scollega_pagamento bank_suggerisci_riconciliazioni bolla_registra_arrivo bolletta_applica_costo
    bolletta_decidi calculate_order_salesperson_commission campo_mezzi_azienda campo_mezzi_giornata
    campo_regole_per_ordine cassa_in_cloud_abbina_e_contabilizza_pos cassa_in_cloud_abbina_pos
    cassa_movimenti_da_classificare cassa_rendiconto_banca cassa_voci_movimenti cdg_controllo_doppi
    cdg_da_verificare cedolino_genera cg_get_bep cg_get_bep_safe cg_get_budget_consuntivo_forecast
    cg_get_budget_consuntivo_forecast_safe cg_get_cash_flow_prospettico cg_get_cash_flow_prospettico_safe
    cg_get_ce_mensile cg_get_ce_mensile_dettaglio cg_get_ce_safe cg_get_conto_economico_riclassificato
    cg_get_dettaglio_voce_mese cg_get_dettaglio_voce_mese_safe cg_get_health_check cg_get_health_check_safe
    cg_get_imposte_dettaglio cg_get_imposte_dettaglio_safe cg_get_indici_avanzati cg_get_indici_avanzati_safe
    cg_get_marginalita_commesse cg_get_marginalita_commesse_safe cg_get_pfn cg_get_pfn_safe cg_get_rating
    cg_get_rating_safe cg_get_riconciliazione cg_get_riconciliazione_safe cg_get_sp_safe
    cg_get_stato_patrimoniale_riclassificato cg_lavori_in_corso cg_ricavi_provenienza cg_simula_piano_industriale
    cg_simula_piano_safe cg_simulazione_what_if cg_voci_non_classificate change_order_status
    chiudi_movimento_senza_fattura collega_fattura_a_ordini collega_fattura_rate collega_spesa_piano_mezzo
    commessa_aggiungi_voci commessa_annulla_silvio commessa_assegna_persona commessa_avvia commessa_bozza_allega
    commessa_capocantiere commessa_codici_committente_salva commessa_collega_fattura_ricevuta
    commessa_completa_con_silvio commessa_costi_da_completare commessa_crea_con_silvio commessa_generale_aggiorna
    commessa_generale_chiusura commessa_generale_collega commessa_generale_crea commessa_generale_criterio
    commessa_generale_da_documenti_annulla commessa_generale_dati_salva commessa_generale_scollega
    commessa_importa_fasi commessa_imposta_ore_in_economia commessa_lavorazioni_dal_computo commessa_listino_cerca
    commessa_pianifica_fasi commessa_prepara_forniture commessa_quadro_pagamenti commessa_ricorda_codice
    commessa_riserva_materiale commessa_salva commessa_sigla_protocollo commessa_voce_manodopera_imposta
    compensa_costo_con_anticipo computo_approva_variante computo_crea_variante computo_ripartizione_elenco
    computo_ripartizione_salva computo_sblocca_contrattuale conferma_carico_ddt contabilizza_fattura_ricevuta
    contratto_importato_collega controllo_documento_applica_prezzi controllo_documento_approva
    controllo_documento_decidi converti_modulo_commessa_atomic crea_commessa_preventivo_atomic
    create_ddt_from_uscita create_order_atomic cruscotto_commesse_generali cruscotto_indicatori
    ddt_accetta_abbinamento_ai ddt_conferma_consegna ddt_confronto_ai_contesto ddt_documento_accoda
    ddt_documento_allega ddt_documento_registra ddt_documento_ritenta ddt_prezzi_dal_collegamento
    ddt_ricezioni_documentali_riepilogo ddt_valorizza_da_fattura delete_order_cascading dettaglio_pagamento_costo
    distinta_abbina distinta_chiudi distinta_confronto distinta_correggi distinta_documento_registra
    distinta_proposta dividi_scarico_magazzino documento_commessa_revisione duplica_lavoro_atomic
    economia_commesse fase_storica_protetta fasi_impostazioni_salva fattura_collega_commesse
    fattura_collega_ricezione_autonoma fattura_crea_bolle fattura_ddt_riepilogo
    fattura_rettifica_ricezione_autonoma fattura_ricevuta_imposta_scadenza fattura_ricezioni_autonome_candidati
    generale_applicativo_crea generale_elenco_importa generale_fasi_dal_piano generale_fattura_crea
    generale_figlia_prezza generale_ipotesi_diventa_operazione generale_lettura_crea generale_piano_approva
    generale_piano_fotografa_ora generale_piano_nuova_versione generale_sal_annulla generale_sal_crea
    generale_sal_emetti generale_sal_registra_ritenuta generale_subappalti_soglia generale_subappalto_collega
    generale_unita_dividi generale_unita_incasso_contabilizza generale_unita_incasso_registra
    generale_unita_movimento_aggiungi generale_unita_movimento_elimina generale_unita_salva generale_unita_serie
    generale_unita_stato generale_variante_scadenza get_cash_flow_forecast giornale_firma
    hr_confronto_ore_commessa hr_registro_annulla_ore hr_registro_attribuisci_ore hr_registro_leggi_ore
    hr_registro_rettifica_ore hr_registro_salva_ore inizializza_modelli_pagamento insert_goods_receipt_atomic
    listino_committente_salva_prezzo listino_ditta_ricalcola_previsto magazzino_allinea_riga
    magazzino_righe_da_abbinare manodopera_oggi manodopera_salva_squadra manodopera_sciogli_squadra
    manodopera_sposta_operaio manodopera_squadra_su_commessa manodopera_togli_squadra_da_commessa
    mappa_mezzi_giorno mappa_salva_posizione mark_scadenza_paid_con_richiesta materiale_rientro_magazzino
    materiali_da_regolarizzare materiali_data_fabbisogno_imposta materiali_fase_cambia_stato materiali_proponi
    materiali_proposti_conferma materiali_proposti_elenco materiali_proposti_operazione materiali_proposti_scarta
    materiali_regolarizza materiali_scarica_magazzino materiali_tecnico_aggiorna materiali_variazioni_decidi
    mezzi_arrivi_da_rapportini mezzi_collega_arrivo_rapportino mezzi_giri_elenco mezzi_giro_annulla
    mezzi_giro_registra mezzi_giro_salva mezzi_quadro_percorrenze mezzi_storico_percorsi mezzi_viaggi_elenco
    mezzi_viaggi_salva mezzo_costo_orario_leggi mezzo_costo_orario_salva misure_conferma modulo_contratto
    modulo_firmato_su_carta nota_credito_collega oda_fatture_ricezioni_riepilogo oda_ordina_comunque
    oda_registra_arrivo operational_documents_delete operazioni_eccezione_prendi operazioni_eccezioni_elenco
    operazioni_fattura_controllo order_rate_sostituisci pagamenti_banca_candidati_costo
    pagamenti_impostazioni_salva pagamenti_sal_candidati pagamento_costo_banca_candidati
    pagamento_costo_sal_da_collegare piano_cantiere_avanzamenti pos_documenti_mezzo_quadro
    pos_documenti_tecnici_quadro pos_documento_tecnico_apri pos_mezzi_quadro pos_riesame_proprio
    prelievo_campo_genera_ddt preventivo_diventa_lavoro_extra preventivo_firmato_su_carta
    prima_nota_annulla_gruppo programmazione_leggi programmazione_pubblica programmazione_salva
    rapportino_listino_cerca rapportino_mezzo_rendiconta rapportino_voce_correggi rapportino_voce_prezzo
    rapportino_voce_recupera rate_fornitori_ridata_senza_data rdo_misure_cambiate receive_from_oda_via_scans
    refresh_order_salespeople_commissions register_warehouse_uscita registra_bonifico_parlante
    registra_pagamento_sal_sub registra_rientro_piano_mezzo registra_saldo_fattura_ricevuta registro_commessa
    rendiconto_iva_imposta rendiconto_provenienza riapri_movimento_senza_fattura ricezione_autonoma_candidati_ddt
    ricezione_autonoma_collega_ddt ricezione_autonoma_escludi_ddt ricezione_autonoma_revoca_esclusione
    riconcilia_bonifico_fattura riconcilia_bonifico_parlante riconcilia_movimento_su_documenti riga_imposta_sfrido
    riga_misure_salva riordina_fasi_commessa sal_sub_verbale_accettazione salva_commessa_come_modello
    salva_distanza_cantiere salva_modello_pagamento salva_piano_mezzo_operativo scollega_bonifico_fattura
    scollega_rata_fattura scollega_riga_ripartita sds_aziendali_quadro sds_collega_revisione
    sicurezza_addetti_commessa sicurezza_addetti_storico sicurezza_avanza_pos_esterno sicurezza_dpi_commessa
    sicurezza_itp_contesto sicurezza_prodotti_quadro sicurezza_prodotto_salva sicurezza_qualifica_registra
    sicurezza_qualifiche_quadro sicurezza_registra_addetti sicurezza_registra_itp sicurezza_richiesta_pos
    sicurezza_salva_avvio_pos sicurezza_salva_dpi sicurezza_salva_ruolo_pos sicurezza_sds_apri
    silvio_autonomia_salva silvio_quanto_lavora silvio_volo_conferma silvio_volo_della_commessa silvio_volo_scarta
    sopralluoghi_da_agganciare sopralluogo_aggancia_commessa sopralluogo_applica_misure
    sopralluogo_da_appuntamento sopralluogo_tecnico_da_commerciale sottofasi_dalle_voci sr_converti_in_ordine
    storna_incasso_atomico sub_dpi_apri_verbale sub_dpi_quadro sub_dpi_salva subappalto_carta_conferma
    subappalto_carta_prepara subappalto_collega_fattura subappalto_firma_annulla subappalto_misura_annulla
    subappalto_misura_registra subappalto_misura_verifica subappalto_quadro_registra subappalto_sal_da_misure
    subappalto_variante_registra subappalto_variante_voci tesoreria_chiudi_spese_bancarie
    tesoreria_classifica_movimenti tesoreria_conferma_alternativa tesoreria_conferma_automatica
    tesoreria_conferma_esito tesoreria_f24_proposte tesoreria_f24_registra tesoreria_riallineo_segna
    tesoreria_riapri_spese_bancarie tesoreria_ricorda_iban_cliente tesoreria_ricorda_iban_da_quota
    togli_assegnazione ufficio_annulla_ore ufficio_cantieri_oggi ufficio_crea_rapportini ufficio_da_approvare
    ufficio_leggi_ore ufficio_registra_ore uscite_senza_documento uscite_senza_documento_chiuse
    utenza_collega_destinazione variante_crea_lavori_da_ufficio warehouse_goods_receipt_v3
    warehouse_import_stock_v3 warehouse_inventory_apply_v3 warehouse_receive_oda_autonoma warehouse_receive_oda_v3
    warehouse_register_carico_v2 warehouse_register_uscita_v2 warehouse_reorder_v3 warehouse_reserve_v2
    warehouse_return_candidates_v2 warehouse_return_material_v2 warehouse_transfer_v3
 $elenco$),'\s+');
 -- Relazioni delle vendite: chi le nomina nel proprio corpo resta ristretto.
 vendite constant text:='(from|join|into|update)\s+(only\s+)?(public\.)?(marketing_[a-z_]+|appointments|quotes|quote_items|contact_[a-z_]+|email_[a-z_]+|sms_[a-z_]+|whatsapp_[a-z_]+|company_openwa_[a-z_]+|call_logs|callcenter_[a-z_]+|outreach_[a-z_]+|crm_[a-z_]+|automation[a-z_]*)\M';
 -- Il controllo che ogni ingresso fa prima di smistare; \1 sono gli argomenti di commercial_rpc_restricted.
 controllo constant text:='(IF private\.commercial_rpc_restricted\()(.*)(\) THEN\s+IF coalesce\(current_setting\(''role'',true\),''''\)<>''authenticated'') OR current_user<>''authenticated''( OR auth\.uid\(\) IS NULL THEN\s+RAISE EXCEPTION ''Authenticated resource-aware reader required'' USING ERRCODE=''42501'';\s*END IF;)';
 segno constant text:=' /* anche con current_user<>''authenticated'': chiamata da un''altra funzione */ ';
 f record; def text; nuova text; numero text; corpo text; ramo text; interno text; azione text;
 aperte int:=0; annidate int:=0; interne int:=0;
begin
 for f in
  select p.oid,p.proname,p.provolatile,oidvectortypes(p.proargtypes) firma
    from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and not p.prosecdef
     and p.prosrc like '%private.commercial_rpc_restricted(%' and p.prosrc ~ 'private\.commercial_(rls|raw)_rpc_[0-9]+\('
   order by p.proname
 loop
  def:=pg_get_functiondef(f.oid);
  continue when def !~ controllo; -- già sistemata, o scritta a mano in altra forma
  numero:=(regexp_match(def,'private\.commercial_(?:rls|raw)_rpc_([0-9]+)\('))[1];
  continue when to_regprocedure(format('private.commercial_raw_rpc_%s(%s)',numero,f.firma)) is null;
  if position('private.commercial_raw_rpc_'||numero||'(' in def)>0 then
   -- 2. Già al corpo ufficiale: vale anche dentro un'altra funzione.
   nuova:=regexp_replace(def,controllo,'\1\2\3\4'||segno);
   annidate:=annidate+1;
  else
   select lower(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'/\*.*?\*/','','g')) into corpo
     from pg_proc where oid=to_regprocedure(format('private.commercial_raw_rpc_%s(%s)',numero,f.firma));
   -- Le vendite restano ristrette, salvo le poche dell'elenco che lavorano su un elemento preciso.
   continue when not f.proname=any(da_aprire)
    and (corpo ~ vendite or f.proname ~ '^(conversazion|mkt_|marketing_|whatsapp_|openwa_|crm_|sms_|admin_|outreach_|is_marketing|silvio_lista_conv)');
   azione:=case when f.provolatile='v' and f.proname !~ '^(cg_|get_)|_(quadro|riepilogo|candidati|contesto|leggi|elenco|confronto|proposte|anteprima)$' then 'edit' else 'view' end;
   if f.proname=any(da_aprire) then
    -- 1. Al corpo ufficiale, dopo il controllo sugli id ricevuti.
    nuova:=regexp_replace(def,controllo,'\1\2\3\4'||segno||'PERFORM private.commercial_rpc_entita_visibili(\2,'''||azione||''');');
    nuova:=replace(nuova,'private.commercial_rls_rpc_'||numero||'(','private.commercial_raw_rpc_'||numero||'(');
    execute format('grant execute on function private.commercial_raw_rpc_%s(%s) to authenticated',numero,f.firma);
    aperte:=aperte+1;
   else
    -- 3. Ristretta dal browser, corpo ufficiale quando la chiama una funzione definer.
    ramo:=(regexp_match(def,'((?:RETURN QUERY SELECT \* FROM|SELECT \* INTO [^;]* FROM) private\.commercial_rls_rpc_[^;]*;(?:\s*RETURN;)?|RETURN private\.commercial_rls_rpc_[^;]*;|PERFORM private\.commercial_rls_rpc_[^;]*;(?:\s*RETURN;)?)'))[1];
    if ramo is null then raise exception 'Ingresso % di forma inattesa',f.proname using errcode='55000'; end if;
    -- Nome fra virgolette: authorization_rpc_implementazioni e fattura_rpc_implementazioni
    -- contano i corpi nominati e ne ammettono uno solo, quello usato dal browser.
    interno:=replace(ramo,'private.commercial_rls_rpc_'||numero||'(','private."commercial_raw_rpc_'||numero||'"(');
    if interno !~ '^RETURN private' and interno !~ 'RETURN;$' then interno:=interno||'RETURN;'; end if;
    nuova:=regexp_replace(def,controllo,'\1\2\3\4'||'IF current_user<>''authenticated'' THEN PERFORM private.commercial_rpc_entita_visibili(\2,'''||azione||''');'||replace(interno,'\','\\')||'END IF;');
    interne:=interne+1;
   end if;
  end if;
  if nuova=def then raise exception 'Ingresso % non modificato',f.proname using errcode='55000'; end if;
  execute nuova;
 end loop;
 raise notice 'aperte %, già aperte e ora annidabili %, annidabili dal codice %',aperte,annidate,interne;
end $m$;

