# Superadmin · Utenti e accessi

Analisi locale del 15 dicembre 2026. Perimetro verificato nel codice e nei test mirati. Le regole SQL descritte sono quelle delle migrazioni locali. Il loro stato in produzione va verificato separatamente.

## Obiettivo e percorso

Da Utenti devo poter trovare una persona, capire dove lavora, distinguere accesso, utilizzo e blocchi, aprire il team aziendale e tornare allo stesso punto. Da Aziende devo poter arrivare alla stessa persona senza ripetere la ricerca.

## 1 · Correttezza e azioni amministrative

| Riscontro | Intervento | Prova di accettazione |
|---|---|---|
| Il filtro Bloccati comprende il blocco temporaneo. Attivi e badge guardano solo il blocco manuale. | Calcolare lato server lo stato effettivo, conservando entrambe le cause. Separare il filtro di utilizzo Mai entrati dallo stato. | Un account con accessi passati e blocco futuro non appare in Attivi. A scadenza torna disponibile solo se non c'è anche un blocco manuale. |
| Ultimo accesso usa il maggiore tra login e attività della sessione. Il team usa last_login_at. | Esporre Ultimo login e Ultima attività separatamente, con data e ora locali e definizioni comuni. | Una sessione aperta ieri e usata oggi conserva il login di ieri. Le date non valide non diventano Mai. |
| La tabella conta le sessioni attive nelle ultime 24 ore. La scheda legge le ultime 20 e usa il flag di attività. La chiusura agisce sull'intero account. | Distinguere sessioni recenti, storico e portata della revoca. Paginare lo storico. Offrire la chiusura totale anche se il conteggio recente è zero, quando ci sono accessi revocabili. | Verificare 0, 1, 21 sessioni, una inattiva da oltre 24 ore e una revocata. Confermare il numero effettivo dal server. |
| Blocca e Chiudi sessioni partono al clic. Il reset ha già una conferma. | Mostrare persona, azienda, impatto e motivo. Proteggere dai doppi clic. Aggiornare la scheda per ID dopo ogni azione ed eliminare il ripiego su dati obsoleti. | Annullare non genera richieste. Se il profilo esce dal filtro, la scheda si aggiorna o si chiude. |
| Il reset può dichiarare inviata una mail gestita in background. | Separare esito del reset, accodamento, errore e consegna confermata. Valutare un link monouso. | Con provider simulato in errore nessun messaggio di consegna riuscita. Il recupero non ripete automaticamente il reset. |
| La pagina è riservata al Superadmin. Le funzioni SQL di ricerca e riepilogo ammettono anche lo staff di piattaforma. | Verificare gli altri chiamanti e definire una matrice di accesso per ruolo e campo prima di cambiare i permessi. | Testare Superadmin, staff autorizzato, staff senza permesso e utente aziendale con dati sintetici. |

## 2 · Riepilogo e aziende

- Mostrare il totale degli account e distinguere con profilo e senza profilo. Il portale è un sottoinsieme, oggi limitato agli account con solo ruolo cliente. Etichettarlo come tale.
- Separare Senza profilo da Profilo senza azienda. La prima categoria oggi entra nel conteggio Senza azienda ma manca nella ricerca che parte dai profili. Prevedere un elenco di verifica in sola lettura, senza creazioni automatiche.
- Nel pannello Account per azienda usare una tabella con Azienda, Principali, Condivisi, Solo portale e Mostra utenti. Aprire per impostazione iniziale esattamente il gruppo contato. Mostrare le condivisioni attive e non scadute separatamente. Mantenere il filtro Azienda accessibile per la ricerca estesa.
- Rendere espliciti i filtri rimasti attivi. Per i risultati filtrati mostrare il rapporto con il totale. Mantenere stabile la scala delle barre durante la ricerca oppure eliminarle.
- Verificare una persona principale in A, condivisa in B e scaduta in C. Contarla una volta nel totale. La somma dei principali, dei profili senza azienda e degli account senza profilo deve coincidere con il totale.

## 3 · Interfaccia e navigazione

- Testata compatta con Utenti, conteggio filtrato e Account per azienda. Una sola barra di ricerca e filtri su desktop. Su schermi stretti lasciare visibili ricerca e Filtri con conteggio.
- Tabella desktop con persona fissa, azienda, ruolo, stato, ultima attività, sessioni e contatti. Una riga per persona. Spostare i dati meno frequenti tra le colonne opzionali. Consentire riordino, ripristino e preferenze per amministratore con chiavi stabili indipendenti dai testi.
- Uniformare ad Aziende colori, altezze, intestazioni, menu Colonne, paginazione e stati di caricamento. Evitare righe con email duplicata se manca il nome. Usare testo oltre al colore. Su mobile introdurre righe sintetiche con dettagli nel pannello.
- Scheda con identità e contatti, aziende e ruoli, sessioni e registro. Isolare le azioni amministrative dalle informazioni. Collegare Azienda principale alla scheda Team e il Team alla scheda persona, rispettando i permessi. Distinguere persone censite e account abilitati.
- Ripristinare filtri, ordinamento, pagina e posizione al ritorno. Tenere email, telefono e ricerche sensibili fuori dall'URL. Verificare anche menu mobile, breadcrumb e selettore Accedi come utente senza attivare sessioni reali.

## 4 · Ricerca, affidabilità e controlli

- Normalizzare telefono, ordine nome/cognome e caratteri speciali. Distinguere ricerca per persona e per azienda. Ordinare lato server con ID finale stabile e pagine da 25, 50 o 100.
- Oggi il totale deriva dalla prima riga. Recuperare automaticamente la pagina valida se l'ultima si svuota. Annullare richieste obsolete e offrire Riprova separati per elenco, gruppi e riepilogo.
- Misurare tempi di ricerca e caricamento su dataset sintetici da 50, 1.000 e 10.000 profili prima di intervenire sugli indici.
- Collaudo a 375, 768, 1280 e 1440 px, zoom 200%, tastiera, focus al ritorno, tema scuro, nomi lunghi, ruoli multipli e connessione lenta. Nessun invio o cambio accesso reale.
- Prima della consegna eseguire test SQL isolati, test UI, controllo tipi, lint e build. Nessuna pubblicazione inclusa nel piano.

## Riferimenti

UsersList.tsx, useAdminUsers.ts, useCompanyGroups.ts, CompanyDetail.tsx, CompanyTeamTab.tsx, adminRoutes.tsx, migrazioni 20281231160000 e 20280904100900, reset-customer-password/index.ts. Base di partenza di 48 test superati su utenti, viste aziende, account staff e impersonazione. I nuovi casi sopra richiedono test dedicati.
