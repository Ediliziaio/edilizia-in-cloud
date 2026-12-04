# Implementazione autorizzazioni per azione — contratto di lavoro

Stato: in sviluppo, NON pubblicato. Worktree `codex/permessi-completi-20261203`; base di audit de6a0225f, ultimo upstream main integrato 2d7b22cb5. Tutti i checkpoint e le CI successive restano sul solo candidato.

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

- I primitivi legacy (`has_permission`, `has_permission_for_company`, `aziende_con_permesso` e relativi derivati) devono usare un envelope di lettura coerente con gli override quando presenti. Le alternative delle vecchie policy mantengono i propri legami con oggetti/assegnazioni; non vanno appiattite in un generico OR di moduli.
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

- Audit precedente: 120 configurazioni / 250 righe permessi, caso Federica Vulcano, 115 capacità e 3993 confronti editor. Devono essere riletti prima del rilascio, non usati come unica certificazione del nuovo motore.
- Schema live (sola metadata): 1544 tabelle, 154 viste; 849 tabelle/viste consumate dal codice UI. File di inventario in `/Users/andriciuc/outputs/implementazione-permessi-20261203`.
- Migrazioni live arrivavano a 20290809001000 all'avvio. Riservate 20290809010000, 20290809020000, 20290809030000; ricontrollare prima di apply.
- Altre chat hanno confermato assenza di scritture concorrenti ai permessi; account create/delete e commercial_rpc_restricted restano separati.
- Build Bun iniziale PASS. I typecheck diretti Node con heap 12 GB hanno terminato per memoria. Corretto un test che importava 10 dizionari senza il caricatore `?dizionario` previsto dal progetto; tutti i 10 casi di traduzione passano. Typecheck ufficiale con ratchet/14GB da completare e ricontrollare sui cambi finali.
- Nessuna migrazione o distribuzione eseguita finora.
