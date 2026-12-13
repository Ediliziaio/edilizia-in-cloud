# Ferie e permessi direttamente dalle Presenze

Dal pulsante «Ferie e permessi», oppure dalla sezione omonima di «Registra presenza», l’ufficio sceglie persona, giornata, causale, ore di assenza, ore effettivamente lavorate e motivo. La registrazione approva la richiesta HR e aggiorna giornata e saldo nella stessa transazione.

Il modulo mostra ore previste, ore ancora da coprire e saldo prima/dopo. Le ore ordinarie più l’assenza non possono superare l’orario previsto; lo straordinario già registrato rimane distinto. Il calendario usa il contratto configurato e le festività, con il calendario del profilo come alternativa. Non sono introdotti diritti CCNL o valori standard presunti.

Una richiesta approvata sulla singola giornata può essere sostituita o annullata: prima si restituisce il consumo precedente, poi si applica quello nuovo. Lo storico resta disponibile. Le richieste in attesa, su più giorni o con altre causali si gestiscono da Richieste HR. Il modulo attuale registra giornate fino a oggi; la pianificazione futura resta in Richieste HR. Sono disponibili ferie e permessi retribuiti; i permessi non retribuiti non sono aggiunti a questo modulo.

Il registro in minuti è la fonte dei saldi quando configurato. I precedenti saldi ferie in giorni restano in giorni: 2 ore su 8 consumano 0,25 giorni, senza arrotondamento a un decimo. I consumi approvati sono congelati per la restituzione. Mesi chiusi, permessi di scrittura, appartenenza all’azienda, versioni concorrenti, sovrapposizioni e saldo insufficiente vengono controllati anche dal database.

Le viste giorno e mese mostrano ore HR, assenze e ore da coprire; il dettaglio riporta gli stessi dati. Le assenze sono lette dalle richieste approvate, usando i minuti congelati quando disponibili. Il valore esposto da useGiornate per ore_mancanti è aggiornato con le assenze: la colonna generata storica nel database continua a rappresentare la sola differenza prevista/lavorata. I riepiloghi riguardano le giornate registrate e visibili, non creano automaticamente giornate per tutte le persone.

## Verifica

- 115 test distinti superati tra database PostgreSQL (PGlite), logica, UI, calendario, query paginate e traduzioni.
- 6 lavorate + 2 di permesso = 0 ore da coprire; sostituzione con ferie e annullamento restituiscono esattamente i saldi.
- Saldo insufficiente durante una sostituzione: rollback dell’intera operazione e mantenimento della richiesta precedente.
- Retry del salvataggio senza doppio addebito; rifiuto di versioni obsolete, utenti senza modifica, festività e mesi chiusi.
- Prova UI autenticata in Demo Azienda 2, Laura Bianchi, 10 dicembre 2026: salvate 6 ore lavorate + 2 ore di permesso; saldo effettivo 19 → 17 ore, verificato riaprendo il modulo. Nessun dato di aziende reali modificato dalla simulazione.
- TypeScript sui componenti e hook interessati superato. Il controllo globale del repository ha esaurito la memoria anche con il limite configurato di 12 GB; non è riportato come superato.

## Disponibilità

Migrazione `20290901462000_hr_assenze_da_presenze.sql` applicata al database collegato il 10 dicembre 2026. Interfaccia disponibile nel localhost 8097. Nessun nuovo deploy del frontend di produzione effettuato in questa estensione.
