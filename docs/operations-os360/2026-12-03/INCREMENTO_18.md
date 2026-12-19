# Incremento 18 — Meta e approvazioni selettive

Solo locale, nessun push, deploy, invio a provider o dato cliente reale. Estesi builder, policy e ricevute esistenti: nessun secondo sistema di automazioni. Il progetto OS360 nel suo insieme resta parziale.

## Scelta degli approvatori

Il configuratore può scegliere fino a 20 amministratori idonei del flusso. Directory server flow-scoped con sessione attiva e ACL correnti, dati minimi id/nome e prefiltro azienda/membership. Nessun grant nuovo sulle anagrafiche. Selezione vuota conserva il comportamento dichiarato di tutti gli amministratori autorizzati; togliere l'ultimo selezionato espone questa conseguenza. Utenti revocati rimangono indicati come non verificabili finché vengono rimossi esplicitamente. Una directory non verificabile non modifica la policy e blocca il salvataggio della modalità approvazione.

Whitelist UUID validata sia nel parser che nel candidato SQL: tipo, limite, formato, duplicati anche con maiuscole/minuscole, confronto canonico e separazione dall'autore. La directory non concede permessi: fonte e destinatario restano verificati sulla singola azione.

## Anteprime e decisioni

Pannello con refresh e scadenza aggiornata, anteprima canonica, distinzione tra confermata, eseguita ed esito da verificare. Conferma o rifiuto riguardano una sola proposta. Mascheramento dei dati durante verifica, errore, cambio autorità e revoca; query e decisioni con header azienda, AbortSignal e cache per identità/permessi. Impostazioni in view-as solo consultabili.

Riprodotto e corretto un difetto server: il possesso di ID/hash di una proposta permetteva la decisione dopo perdita del permesso sulla fonte, se restava il permesso sulle automazioni. Il predicato condiviso ora verifica la fonte sotto vere RLS authenticated anche per il decisore e il successivo consumo/verifica della ricevuta. Probe booleano privato senza nuovi grant dati, contesto request ripristinato anche in errore. Nessun nuovo ruolo permanente. L'accesso EXECUTE dei ruoli client al probe è revocato e verificato realmente.

## Backend e dimostrazione

Due candidati fuori dalle migrazioni canoniche, applicati soltanto al PostgreSQL nativo isolato:
- sql-candidates/operations-approval-approvers.sql
- sql-candidates/operations-approvals-decision-source.sql

Fixture Demo Azienda 2 con due azioni indipendenti di creazione attività nel flusso Meta di collaudo, whitelist nominativa e ricevute reali. Nessun mittente Meta configurato o simulato come connesso. La prova non certifica invii o consegne WhatsApp: il provider resta scollegato. WhatsApp Locale è escluso dalle nuove automazioni OS.

La prima preparazione sintetica, interrotta da una protezione nativa che impedisce di modificare grafi già avviati, è stata sospesa. Il seed finale prepara il grafo completo prima delle iscrizioni e non sovrascrive ricevute già decise.

## Verifiche e limiti

Suite applicativa ampia: 2.032 test /89 file PASS. Nuovi test mirati rieseguiti dopo il congelamento finale, tipi UI e controllo Deno del worker. Rapporti e risultati definitivi in work/operations-os360/increment18-validation.json. I conteggi dei set mirati si sovrappongono all'aggregato e non vanno sommati.

Sono disponibili task con assegnatario esplicito e testo Meta fisso al contatto sorgente, già supportati dal backend esistente. Approvazioni multilivello, rendering congelato di template/variabili, catalogo completo di eventi e automazioni operative, gerarchia commessa/ufficio, riconciliazione generale e prove provider restano da sviluppare o certificare. Questo incremento completa la selezione nominativa e rafforza le decisioni singole; non chiude B08/B26 integralmente.

Rollback locale: ripristino dei file del solo incremento e definizioni SQL private precedenti da backup; non rimuovere ricevute/audit o migrazioni storiche. Prima di un futuro rilascio, ancora non autorizzato, i candidati richiedono integrazione/replay e verifica di compatibilità con il database destinazione.

## Revisione UX richiesta durante la prova

Pagina riorganizzata in riepilogo verificato dell'avvio, azioni previste con titoli effettivi e conferme richieste. Stato bozza/pubblicato distinto dalla modalità; il riepilogo mostra la configurazione salvata e segnala eventuali modifiche non salvate. Query dei passaggi limitata a 201 righe sentinella, autorizzata per azienda/attore e mascherata durante rilettura o errore. Nessuna deduzione di un evento non configurato.

Conferme prima della configurazione, con Da decidere ed Esiti recenti. Per le attività interne è esplicito che non viene inviato un messaggio; il numero destinatario appare soltanto sulle proposte WhatsApp Meta. Pipeline, contatti e orari sono sezioni chiuse inizialmente. Negli esiti il titolo è disponibile solo se la definizione corrente è ancora uguale alla definizione approvata e la fonte è ancora autorizzata; non vengono restituiti testo messaggio, telefono o assegnatario storico. Candidato aggiuntivo: operations-approvals-outcome-labels.sql.

La prova reale del worker ha trovato una regressione nel nuovo probe: il ripristino di un GUC legacy role vuoto nascondeva il ruolo presente nei JWT JSON ai guard nativi, impedendo il finish dopo la creazione della task. Corretto ripristinando il ruolo effettivo del JWT quando manca l'override legacy. Nuova regressione nativa con JWT JSON-role, creazione task reale in rollback, claim/verify, finish positivo, secondo finish negato e DTO storico minimizzato. Rieseguita indipendentemente con esito PASS.

L'attività sintetica già creata durante la prima prova è stata verificata per azienda, contatto, titolo e assegnatario, poi riconciliata senza ripetere l'effetto. La ricevuta conserva l'indicazione reconciled_locally. Nuova dimostrazione indipendente nel flusso 019301, con due proposte reali e nessun provider collegato.

Verifica finale del codice dopo redesign: 130 test mirati /9 file PASS; tipi UI PASS; lint 0 errori e 15 warning (6 nei componenti, 9 nelle fixture test). La suite ampia precedente da 2.032 test non viene sommata a questi test sovrapposti. Nuova build completa finale ed effettiva prova browser registrate in increment18-validation.json.

## Esito consegna

Build finale completa PASS: 248/248 rotte, 249 HTML, zero errori e due warning SEO preesistenti. Dopo la build è stata estesa una regressione SQL non inclusa nel bundle e applicato il candidato operations-approvals-worker-finish.sql, verificato indipendentemente: la normalizzazione del ruolo avviene anche nella transazione RPC separata del finish, soltanto per il worker autenticato service_role. I sorgenti del prodotto inclusi nel bundle sono rimasti invariati; manifest di consegna e differenze QA in increment18-validation.json.

Prova browser finale sul flusso locale 019301: riepilogo avvio manuale e titoli effettivi visibili, prima proposta approvata e worker reale arrivato a Attività creata, seconda rifiutata. Riscontro nativo: una task per il contatto della proposta applicata, zero per la proposta rifiutata. Non occorre riconciliazione sul nuovo flusso. Pagina lasciata aperta in Impostazioni con sezioni secondarie chiuse. Nessun provider Meta, messaggio, push o deploy.
