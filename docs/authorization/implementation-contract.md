# Implementazione autorizzazioni per azione — contratto di lavoro

Stato: in sviluppo, NON pubblicato. Worktree `codex/permessi-completi-20261203`; base di audit de6a0225f, ultimo upstream main integrato b3c38d950. Checkpoint di integrazione 10cac3cd9; ultima CI completa 47527972355, replay mirati 47531869976 / 47532614049 / 47532995759. Nessuna distribuzione o nuova migrazione applicata alla produzione.

## Invarianti

- Nessun backfill/UPDATE delle righe esistenti: `action_permissions IS NULL` eredita il comportamento effettivo precedente.
- Ereditarietà conserva diritti derivati, assegnazioni, contesti d'azienda e lettura/modifica già distinte.
- Una regola locale non può superare tenant, blocco account, privacy della fonte, integrità/stato documento o capacità massime delegabili.
- La sola lettura aziendale non blocca automaticamente comunicazioni personali, assistente interno o fruizione corsi.
- Salvataggi atomici, revisione attesa, audit e nessun UPDATE per una bozza senza differenze.
- Nessuna attività è salvabile finché il suo contratto server/ambiti non è registrato come completo. La migrazione di base lascia `binding_ready=false`.
- Niente query dei permessi per ogni riga: snapshot dei soli override del chiamante, inizializzato una volta per query. Nessun reload globale della sessione a ogni salvataggio/focus.

## Componenti in sviluppo

1. Catalogo condiviso di azioni/ricette legacy, codec rigoroso e decisione pura (implementati, test isolati).
2. Metadati nullable in staff_permissions, persistenza RPC atomica e audit (implementati, fixture SQL; non applicati online).
3. Contratti server per superficie: tabelle, viste/proiezioni, RPC pubbliche, storage ed edge che eseguono azioni esterne.
4. Workspace ufficiale, confronto, gerarchia e deleghe limitate ai rami, azioni rapide e dipendenze.
5. Runtime client per azioni, collegamenti UI e regressioni dei flussi.
6. Comparazione multi-azienda, SQL nativo/PostgREST, replay migrazioni, browser, tipo/build/CI e rollout coordinato.

## Enforcement: decisioni tecniche da rispettare

- I collegamenti per risorsa applicano gli override alle superfici effettive conservando i primitivi legacy (`has_permission`, `has_permission_for_company`, `aziende_con_permesso` e relativi derivati). Le alternative delle vecchie policy mantengono i propri legami con oggetti/assegnazioni; non vanno appiattite in un generico OR di moduli. Una riscrittura generale dei primitivi o del resolver commerciale resta fuori da questo rilascio.
- La separazione create/update/delete richiede guardie per operazione e collegamenti UI specifici. Un vecchio `can_edit_*` usato per più azioni non è sufficiente.
- I permessi positivi su una risorsa autonoma (es. sedi) non devono concedere automaticamente l'intera vecchia area di configurazione. Il nuovo percorso va limitato alla risorsa e agli ambiti supportati.
- Le policy nuove non possono disattivare privacy/tenant/stato nelle condizioni esistenti. Le nuove concessioni non diventano una scorciatoia per le caselle private o per i dati di un'altra azienda.
- I trigger di scrittura devono classificare anche cambiamenti semantici: pagamento su fattura != modifica del documento; somme derivate da una fase != modifica manuale della commessa. Occorrono campi e percorsi espliciti, non autorizzazione dal solo nome della tabella.
- Le RPC SECURITY DEFINER richiedono un contratto di azione proprio. Non avvolgere indiscriminatamente tutte le routine, non cambiare ruolo della loro esecuzione e non usare `current_user=postgres` per autorizzare il chiamante umano.
- Per le guardie di configurazione, il trigger invoker distingue invece una scrittura API diretta dalla RPC protetta. Le sue verifiche non sostituiscono quelle sull'attore.
- Gli invii automatici devono verificare l'attore autorevole del lavoro/outbox al momento della presa in carico; la ricezione/sincronizzazione interna non deve dipendere dal permesso UI del momento.
- Le proiezioni economiche conservano i vincoli sui campi e sui dati derivabili. Non promettere indipendenza fra letture matematicamente equivalenti; eventuali alias devono essere espliciti nell'editor.
- Il contesto minimo del cliente e dei documenti necessario a un'operazione non apre l'intero CRM/archivio. I read interni di una RPC di pagamento non vanno confusi con la consultazione generica delle fatture.
- L'Area Campo ha contratti distinti dall'ufficio e dal CRM. Le fasi assegnate, il coordinamento dell'intera commessa e gli incarichi generali non sono la stessa autorizzazione.

## Baseline/evidenze

- Checkpoint 4d28c3050: tutti i sedici gruppi ordinari della CI 47527972355 superati, TypeScript e build inclusi. Replay di 6.801 migrazioni superato; il solo gate di completamento 19/411 blocca intenzionalmente il rilascio. Nessun deploy.
- Integrazione successiva: inizializzazione atomica di fasi/date/PA e calendario da preventivo (1600/1610), dipendenza di consultazione per nuovi comandi di testata/cestino (1620), validazione della policy candidata e deleghe effettive (1630). PostgreSQL17 e browser locale hanno verificato i percorsi; i test canonici ampliati rimangono da eseguire sul nuovo candidato finale.
- PN1700/1710/1720: comandi finiti di movimento diviso, storno e lettori sorgenti. Il primo replay ha individuato differenze di soli commenti tra le definizioni storiche e i corpi catturati: ammessi esclusivamente i due hash esatti per ciascuna funzione, con prova dei corpi estratti dalla storia. Il secondo replay ha applicato tutte e tre le migrazioni e si è fermato sulla successiva email1810.
- Email1800/1810 e diciotto edge integrate. Il replay diagnostico 47532995759 ha individuato due corpi modificati dinamicamente (DDT/scadenze) e quattro dispatcher di sequenze di famiglia diversa: correzione in corso nella lane email, senza indebolire le guardie o modificare la factory generale.
- Il contesto condiviso conserva solo letture già verificate durante errori temporanei di trasporto; sospende le modifiche, non concede accessi iniziali e applica revoche/rifiuti autorevoli. Tredici prove del contesto, inclusa conservazione della stessa bozza e sospensione/ripresa del salvataggio, superate. Ultima suite root combinata: 70 casi superati, senza sommarla alle suite sovrapposte degli agenti.
- Il typecheck comune successivo ha individuato otto errori nuovi: tre attributi JSX duplicati, un parametro Record e quattro tipi di fixture. Correzioni apportate nelle rispettive lane; il controllo completo va ripetuto sul candidato congelato, senza modificare la soglia zero.

- Nuova lettura anonima del 5 dicembre: 250 righe permessi, 194 utenti, 39 aziende, 120 configurazioni, quattro configurazioni SampleTenant e una comprendente SampleAccount. I 115 valori attesi per configurazione provengono dal mapper originale de6a0225f. Gli otto test sulle coorti del 4 e 5 dicembre passano: mappa invariata, nuovi metadati nulli equivalenti, distinzione vista/modifica senza regressioni, bozza senza scritture, costi derivati di SampleAccount conservati. Sono confronti su configurazioni e prove sintetiche, non accessi o modifiche agli account reali.
- Il checkpoint ac07ec64b ha superato la ricostruzione integrale di 6.800 migrazioni e 74 fondazioni Storage, con Auth, RLS e catene native di ordini, prima nota ed email. TypeScript completo e build sono passati. La CI completa ha segnalato anche due adattatori di test email non aggiornati: corretti in 4d28c3050 mantenendo le verifiche di idempotenza e recapito. La copertura delle funzionalità rimane un requisito distinto dal replay riuscito.
- 4d28c3050 aggiunge controllo IMAP nativo e relativa prova canonica; 62 test focalizzati passano. Dieci prove Deno eseguono i veri handler email con SDK reale e trasporto HTTP sintetico: revoca prima della presa in carico e prima dei provider Gmail/Outlook/IMAP, sincronizzazione manuale negata/non verificabile e proprietà cambiata, senza invii o scritture remote.
- Coordinamento del 5 dicembre: tre agenti autorizzati dall'utente, con proprietà separate di ordini, finanza ed email. Root conserva l'esclusiva su indice Git, integrazione, registro dei contratti, CI e rilascio. Nessuna readiness dichiarata solo perché esistono codice o checkbox.

- Audit precedente: 120 configurazioni / 250 righe permessi, caso SampleAccount SampleTenant, 115 capacità e 3993 confronti editor. Devono essere riletti prima del rilascio, non usati come unica certificazione del nuovo motore.
- Schema live (sola metadata): 1544 tabelle, 154 viste; 849 tabelle/viste consumate dal codice UI. File di inventario in `/Users/andriciuc/outputs/implementazione-permessi-20261203`.
- Migrazioni live arrivavano a 20290809001000 all'avvio. Riservate 20290911010000, 20290911020000, 20290911030000; ricontrollare prima di apply.
- Altre chat hanno confermato assenza di scritture concorrenti ai permessi; account create/delete e commercial_rpc_restricted restano separati.
- Build Bun iniziale PASS. I typecheck diretti Node con heap 12 GB hanno terminato per memoria. Corretto un test che importava 10 dizionari senza il caricatore `?dizionario` previsto dal progetto; tutti i 10 casi di traduzione passano. Typecheck ufficiale con ratchet/14GB da completare e ricontrollare sui cambi finali.
- Nessuna migrazione o distribuzione eseguita finora.
