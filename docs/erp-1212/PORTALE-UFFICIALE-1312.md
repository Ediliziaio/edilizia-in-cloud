# Demo Azienda 2 · Portale locale del 13 dicembre 2026

Accesso amministrativo da localhost sulla porta 5187. Controlli di riscontro in sola lettura sul progetto ufficiale circoscritti a Demo Azienda 2. Le due registrazioni seguenti sono persistenti e visibili nella demo. Nessun invio al fornitore e nessuna approvazione del rapportino.

## Magazzino

Una voce sotto soglia, controtelaio a murare da 60 mm in barre da 6 m. Disponibili 8, minimo 10, nessun arrivo precedente. Creata la bozza ODA-2026-0066 nel magazzino principale per 2 barre a 18 euro. Riaprendo il riordino la proposta è zero, il pulsante disabilitato. Verifica database sulla riga della bozza con 2 ordinate, 0 ricevute, 8 disponibili e nessun movimento successivo al salvataggio al momento del controllo. Il nuovo testo avverte di verificare le bozze prima di contare sulla consegna. L'avviso aggiornato per la quantità già in bozza resta da ricontrollare nel browser.

## Fabbisogno

Prima della modifica i filtri mostravano solo le prime 500 righe, tutte da verificare. Dopo la lettura delle pagine successive il portale mostra 1123 righe, inizialmente 49 in ritardo, 135 senza data e 939 da verificare. Dieci righe di manodopera sono poi passate alla verifica. Osservati 39, 135 e 949 rispettivamente. Il filtro ORD-2026-001 mostra ora la manodopera di posa senza selezione per ordine materiali. Le descrizioni sono indizi, la classificazione storica richiede conferma. Nessuna riscrittura dello storico.

In DEMO2-0021 verificati nel portale 123 senza data e 32 da verificare. Le 155 righe corrispondono alla scheda materiali e al database. La simulazione di 304,54 m di guarnizioni non trova corrispondenze esatte nel deposito. Il controllo nel database conferma zero schede con quel nome. Rimane da verificare il caso positivo con scorta compatibile su più commesse nel portale ufficiale. Le finestre 120x140 di due commesse non sono una prova di equivalenza tecnica. Il test locale le esclude dalla ripartizione.

## Rapportino di ufficio

In DEMO2-0021 il diario era vuoto. Il primo tentativo senza i campi aziendali obbligatori ha segnalato entrambi i dati mancanti. Inseriti valori sintetici nel modulo demo, 0 m² e risposta positiva al campo di pulizia e sicurezza. Nessun lavoro reale attestato. Registrato il rapportino contrassegnato SIMULAZIONE EIC 1312, 2 pz di sigillante SIM-1312 fuori elenco, origine da verificare. Nel portale un rapportino da approvare, zero rendiconti al committente. Nel database un rapportino inviato, quantità 2, unità pz, provenienza non valorizzata, nessuna nuova riga articolo con il nome di prova in commessa o magazzino, nessun nuovo costo o movimento al momento della lettura. Non verificati approvazione, rettifica, annullamento e successiva riconciliazione sul progetto condiviso.

## Verifiche e limiti

152 test superati in 15 file con Vitest sui gruppi fabbisogno, magazzinoOperazioniP3, magazzinoP0 e scortaCondivisa. ESLint e diagnostica TypeScript mirata sui 12 file modificati senza errori. Rilevata lentezza nella navigazione verso la scheda commessa, senza isolamento del tempo del browser da quello dell'applicazione. Le 15 migrazioni locali sono assenti dal registro ufficiale. Confermata l'assenza delle funzioni saldi_materiali_cantiere e listino_da_ricezione. Servono ancora prove integrate della revisione completa in ambiente isolato e verifica finale prima del rilascio.
