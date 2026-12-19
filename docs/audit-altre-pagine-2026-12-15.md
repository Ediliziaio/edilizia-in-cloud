# Prestazioni delle altre sezioni del gestionale

Il 15 dicembre 2026 dalle 00:00 alle 14:15 italiane. Fonte Supabase edge_logs, response.origin_time in millisecondi, esclusi OPTIONS e richieste senza durata. Prime 60 operazioni REST o funzioni con almeno 10 chiamate ordinate per numero di richieste da 2 secondi in su. Tutte le aziende insieme. La durata include le risposte di errore. Più operazioni possono servire la stessa pagina o attività in background. I valori non misurano il caricamento completo nel browser.

## Priorità e interventi locali

1. Controllo di gestione. Tra conto economico e grafico mensile, 78 errori HTTP 500 con codice 57014 su 81 richieste. Indici e rating hanno 15 errori ciascuno su 15 chiamate. Il pannello richiedeva dati dei grafici chiusi. Mensile e Confronto attivavano anche i cinque hook del consuntivo. Ora le viste richiedono i dati economici pertinenti. Il confronto annuale evita il calcolo dei mesi interi quando non serve. Le letture aggiornate ricevono il segnale di annullamento, compreso il pareggio nella lista commesse. Il criterio generale di ripetizione delle query riconosce 57014 anche sugli errori semplici di PostgREST.
2. Il contesto degli annullamenti PostgreSQL che contengono cg_get_ nella query riporta 87 volte user_can_read_accountant_company come prima funzione. La funzione indicata al momento dell'annullamento non identifica necessariamente il punto più costoso. Mancano tempi per funzione in pg_stat_user_functions. Riprodurre il conto economico su dati isolati con ruoli rappresentativi e analizzare il piano prima di modificare SQL o indici. Nessuna modifica alle regole di accesso.
3. Opportunità e chat hanno molte attese, pur senza errori 5xx nei due riepiloghi. Riutilizzano già annullamento o aggiornamento adattivo. Ricerca documenti, scadenzario e pagamenti segnalati richiedono ancora analisi SQL. Gli appuntamenti e gli ordini di acquisto hanno un p95 inferiore a 250 ms nelle rispettive letture di base.
4. Estesa di 16 operazioni la lista ammessa nel monitor locale del Super Admin. La migrazione del monitor è ancora locale. Controllare le versioni già applicate prima di un rilascio.

## Verifiche e ripristino

Build locale superata. 134 test del primo gruppo e 25 del secondo, con sovrapposizioni. Controllo mirato su 12 file TypeScript senza errori, cinque avvisi lint. Aggiornata l'attesa del test del badge per includere il vocabolario aziendale e verificare la sospensione delle letture. Nessuna prova di apertura in produzione dopo le modifiche. Ripristino locale tramite revert del commit. Se pubblicata, ripristinare anche la definizione precedente di admin_prestazioni con le stesse autorizzazioni. Non occorre riscrivere dati aziendali.

## Rilevazioni prima delle modifiche

| Operazione | Richieste | Mediana ms | p95 ms | ≥ 2 s | 5xx |
|---|---:|---:|---:|---:|---:|
| fatture_ricevute_saldi | 424 | 7754 | 8071 | 386 | 176 |
| opportunita_riepilogo | 2240 | 417 | 3011 | 285 | 0 |
| bank_candidati_movimento | 295 | 2853 | 8070 | 273 | 73 |
| conversazioni_non_lette | 1808 | 75 | 2603 | 179 | 0 |
| bank_movimenti_elenco | 235 | 4207 | 8070 | 148 | 64 |
| dettaglio_pagamento_costo | 531 | 1014 | 2909 | 127 | 0 |
| cg_get_ce_safe | 60 | 8057 | 8126 | 60 | 57 |
| search_invoice_documents | 92 | 2180 | 6047 | 50 | 1 |
| documenti_conti_elenco | 1666 | 651 | 1601 | 40 | 0 |
| whatsapp_messages | 858 | 29 | 564 | 35 | 1 |
| cg_get_bep_safe | 32 | 4691 | 8114 | 22 | 12 |
| cg_get_ce_mensile | 21 | 8051 | 8163 | 21 | 21 |
| pagamenti_segnati_da_sistemare | 29 | 5456 | 8062 | 21 | 4 |
| cg_get_marginalita_commesse_safe | 20 | 8060 | 8582 | 20 | 16 |
| order_items | 420 | 61 | 1573 | 20 | 1 |
| tesoreria_aperti_vecchi | 254 | 1067 | 2085 | 20 | 0 |
| scadenzario_fonti | 39 | 342 | 8065 | 19 | 7 |
| cg_get_sp_safe | 17 | 8055 | 8068 | 17 | 15 |
| pagamenti_segnati_dettagli | 17 | 6149 | 8105 | 17 | 5 |
| pagamenti_segnati_movimenti_candidati | 17 | 6399 | 8065 | 17 | 4 |
| cg_get_indici_avanzati_safe | 15 | 8058 | 8243 | 15 | 15 |
| cg_get_rating_safe | 15 | 8067 | 8493 | 15 | 15 |
| scadenze_saldi_operativi | 24 | 2686 | 8124 | 13 | 3 |
| tesoreria_classifica_movimenti | 46 | 1032 | 7434 | 12 | 2 |
| commesse_costi_da_pagare | 83 | 104 | 2811 | 9 | 0 |
| scadenzario_rate_fornitori | 26 | 1550 | 4782 | 9 | 0 |
| opportunita_kanban | 1669 | 291 | 1738 | 7 | 0 |
| tasks_personali_e_aree | 1701 | 87 | 836 | 7 | 0 |
| opportunita_etichette | 13 | 2795 | 2885 | 7 | 0 |
| scadenzario_totali | 10 | 2604 | 8061 | 5 | 2 |
| admin_backup_da_comprimere | 171 | 1396 | 1668 | 5 | 0 |
| order_employees_visibili | 224 | 112 | 363 | 5 | 0 |
| orders_visibili | 4048 | 79 | 637 | 4 | 0 |
| tasks | 1085 | 68 | 1610 | 3 | 0 |
| order_work_phase_voci_visibili | 55 | 68 | 2160 | 3 | 0 |
| elenco_commesse_dettagli | 86 | 575 | 1615 | 2 | 0 |
| documenti_fiscali_elenco_operativo | 77 | 497 | 1949 | 2 | 0 |
| order_installments_visibili | 74 | 161 | 1352 | 2 | 0 |
| rate_fornitori | 250 | 56 | 153 | 1 | 0 |
| automation_enrollments | 43230 | 9 | 22 | 1 | 0 |
| appointments | 5070 | 12 | 83 | 1 | 0 |
| economia_commesse | 160 | 351 | 1157 | 1 | 0 |
| internal_chat_members | 201 | 48 | 83 | 1 | 0 |
| staff_permissions | 3618 | 127 | 163 | 1 | 0 |
| order_external_teams | 241 | 116 | 240 | 1 | 0 |
| conversazione_dettagli_invio | 44 | 64 | 106 | 1 | 0 |
| distinta_proposta | 13 | 251 | 2015 | 1 | 0 |
| openwa_campagna_destinatari | 969 | 11 | 26 | 0 | 0 |
| sms_messages | 26 | 53 | 73 | 0 | 0 |
| cespiti | 49 | 49 | 73 | 0 | 0 |
| purchase_orders | 120 | 66 | 241 | 0 | 0 |
| work_phase_templates | 20 | 61 | 126 | 0 | 0 |
| messaging_messages | 61 | 323 | 499 | 0 | 0 |
| battito_ping | 429 | 11 | 29 | 0 | 0 |
| mezzi_piano_persone | 11 | 113 | 157 | 0 | 0 |
| company_branding | 348 | 54 | 99 | 0 | 0 |
| article_templates | 11 | 50 | 58 | 0 | 0 |
| v_articoli_gia_a_costo | 19 | 607 | 1953 | 0 | 0 |
| commercial_opportunity_values | 21 | 65 | 94 | 0 | 0 |
| integration_field_mappings | 37 | 303 | 495 | 0 | 0 |
