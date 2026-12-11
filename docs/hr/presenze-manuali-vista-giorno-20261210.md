# Presenze manuali e vista Giorno — 10 dicembre 2026

La pagina Presenze offre il selettore Giorno/Mese. In modalità giornaliera carica soltanto la data scelta, conserva la selezione nell’URL, gestisce precedente/successivo anche al cambio mese e consente di tornare a oggi. Prospetto mensile e ore per cantiere mantengono le proprie viste.

Il pulsante Registra presenza è visibile agli utenti con modifica del personale, fuori dalla sola lettura. Il modulo permette di scegliere data e persona, registrare ore totali e straordinarie incluse, indicare facoltativamente entrata/uscita e aggiungere il motivo. Una giornata già esistente viene caricata con la sua versione, non duplicata. La riapertura richiede un aggiornamento dal server per non riproporre versioni obsolete.

Il modulo riusa hr_rettifica_giornata e i suoi controlli su autorizzazione, periodo d’impiego, concorrenza, causali approvate e mese chiuso. Non crea timbrature sintetiche. Ferie e permessi mantengono il flusso di Richieste HR. Dopo il salvataggio viene mostrata la giornata scelta con i riepiloghi aggiornati.

Verifica nel browser locale autenticato su Demo Azienda 2: registrate 8 ore il 10 dicembre per Laura Bianchi; fonte Registrazione manuale e motivazione esplicitamente marcata SIMULAZIONE DEMO. La registrazione è stata salvata nel database della sola azienda demo. Nessuna presenza di altre aziende modificata.

91 test superati: pagina, registrazione manuale, lettura paginata delle giornate, calendario e traduzioni. ESLint dei file interessati e git diff --check senza errori. Modifiche disponibili nel localhost; questa estensione non è stata ancora distribuita in produzione.
