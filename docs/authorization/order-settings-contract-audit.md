# Configurazione ordini — censimento per la consegna 1B

Stato: QR certificati sul candidato dopo il replay integrato; le altre configurazioni sono ancora censite senza contratto completo. Applicato soltanto il ponte pubblico0750 separato, nessun apply della risorsa1008 o del modello. La readiness delle Sedi non si estende alle configurazioni ordini.

| Attività attualmente censita | Ingressi effettivi | Dipendenza da proteggere |
| --- | --- | --- |
| Configurare stati | OrderStatusConfig; save_order_statuses; order_statuses; companies.avvisa_cliente_cambio_fase | Stato Assistenza e stati in uso; notifiche automatiche distinte dall’invio manuale; anagrafica azienda usata nel bootstrap non va chiusa per intero. |
| Gestire modelli fasi | useModelliFasi; salva_modello_fasi, elimina_modello_fasi, inizializza_modelli_fasi, salva_commessa_come_modello; tabelle template e company_fasi_settings | Creare/modificare/eliminare/importare devono essere censiti separatamente; copiare da una commessa richiede la sua vera visibilità. Applicare un modello alla commessa è un’operazione diversa dalla gestione del modello. |
| Gestire modelli pagamenti | useModelliPagamento; salva_modello_pagamento, elimina_modello_pagamento, inizializza_modelli_pagamento, pagamenti_impostazioni_salva | Definizioni dei piani distinte da rate, incassi e documenti fiscali. Nessuna concessione automatica a dati finanziari. |
| Configurare cartelle | useCartelleDocumenti; scritture dirette su order_document_folders; conteggi order_attachments | Definizioni e archiviazione distinte dall’accesso agli allegati. I documenti effettivi conservano le proprie regole. |
| Configurare rapportini | useRegoleCampo/useChiSpunta/useModuliCantiere; campo_regole_azienda_salva, fasi_impostazioni_salva, moduli_cantiere_salva | Modificare le regole aziendali non equivale a leggerle per compilare un rapportino. I lettori per_ordine e gli schemi usati sul campo devono continuare a funzionare. |
| Configurare squadre/calendari | Collegamenti SQUADRE_OPERAI/CALENDARI_SQUADRE verso la gestione manodopera | Non è un archivio separato: classificare le superfici reali e i permessi di gestione delle squadre, senza inventare una seconda concessione incoerente. |
| Gestire QR | SettingsQrCodici; scritture dirette company_qr_codes; lettori/scansioni magazzino | Creazione, modifica e archiviazione distinte dalla ricerca di una scansione e dalle operazioni di magazzino. Il token pubblico non è un’assegnazione o un’autorità di modifica. |

Le 12 routine sono state lette tramite soli metadati/sorgenti in una transazione read-only con timeout di 3 s. Cinque ingressi restano nativi SECURITY DEFINER e sette passano dal factory commerciale. Le impronte e le firme sono in order-settings-routine-audit.json; gli OID non costituiscono identificatori portabili. Nessuna routine, ACL, resolver o dato è stato modificato.

Conseguenza per l’implementazione: non applicare una trasformazione generale a tutti gli ingressi. I controlli sulle vecchie autorizzazioni non hanno la stessa forma. Un nuovo comando deve conservare verifiche dell’attore, azienda, sola lettura, stato dei documenti e sorgente reale; i percorsi invoker e owner devono essere verificati separatamente. Le letture operative non vanno legate automaticamente al permesso di configurare.

Prossimo lavoro: completare il censimento di operazioni e colonne effettive, fissare il confronto prima/dopo su questi ingressi e collegare server/UI. La risorsa resta non certificata finché le relative prove non sono eseguite.

QR: i cinque nuovi ID `trasversale.11.1..5` distinguono consultazione, creazione, modifica, archiviazione/ripristino e copia/download. `can_view_settings_orders.7` resta la gestione predefinita. Il ponte pubblico0750 è separato nella PR312; le restrizioni1008 restano nel candidato non pubblicato. Il registro certifica tutte e6 le azioni QR; non estende la certificazione alle altre configurazioni.
