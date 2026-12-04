# Sedi HR e GPS — contratto candidato

Stato: codice e collaudi locali in corso; nessuna readiness promossa e nessun apply/deploy. La risorsa resta da verificare nella ricostruzione storica completa. Non confondere le prove con schema/predicati sintetici con la catena HR reale.

La risorsa comprende sette decisioni indipendenti. Il primo censimento ne aveva quattro: creazione, anagrafica ed eliminazione mancavano e non possono essere attribuite al solo diritto GPS. I tre nuovi ID sono additivi; nessun vecchio ID o permesso di un utente viene rinominato o riscritto.

| ID | Operazione | Superficie server |
| --- | --- | --- |
| trasversale.2.1 | Consultare sedi | Policy restrittiva e concessione circoscritta su hr_sedi; contesto del solo chiamante |
| trasversale.2.2 | Configurare coordinate/raggio | Comando e confronto dei campi effettivamente modificati, anche nelle scritture dirette |
| trasversale.2.3 | Assegnare o rimuovere personale | Comando batch con confronto della sede precedente; guardia sul solo sede_id dei profili HR |
| trasversale.2.4 | Importare sedi aziendali consentite | Comando che verifica anche la lettura della fonte, non sovrascrive sedi HR esistenti e usa ricevute private esatte |
| trasversale.2.5 | Creare sede operativa | Decisione distinta da GPS, importazione e creazione di account |
| trasversale.2.6 | Modificare anagrafica/stato della sede | Whitelist di campi, distinta dalle coordinate |
| trasversale.2.7 | Eliminare sede non assegnata | Comando e guardia diretta; verifica dei profili collegati |

Gli ambiti previsti per questa risorsa sono ereditato e azienda. Le concessioni nuove riguardano accessi d’ufficio attivi e non promuovono un operaio o un commercialista al layout ufficio. Un incarico gerarchico non attribuisce da solo nessuna di queste azioni. La lettura nativa delle sedi necessaria ai normali lookup resta ereditata; il diritto a una sede non apre schede HR, paghe, utenti o credenziali.

Le assegnazioni modificano soltanto sede_id. Il payload contiene ID persona e sede precedente; una selezione obsoleta produce conflitto e l’intero batch viene annullato. I lock dei profili sono ordinati e le modifiche avvengono in una sola istruzione, mantenendo i callback nativi per riga. I frame privati sono per statement e non dipendono da flag impostabili dal browser. I permessi vengono riesaminati dopo un’eventuale attesa dei lock di autorità. Non si bloccano tutti i profili HR per autorizzare una modifica aziendale della sede.

L’importazione richiede la propria azione e la fonte leggibile. Una ricevuta privata lega attore, backend, transazione, ID e campi esatti dell’inserimento; non può autorizzare una creazione arbitraria. Le ricevute non sono accessibili al ruolo authenticated e vengono eliminate nella stessa transazione.

Il modulo ufficiale mantiene separati anagrafica e GPS, invia soltanto i campi modificati, conserva il contenuto dopo un rifiuto e non aggiorna globalmente Auth. Un accesso limitato alla sede monta la sola superficie Sedi; desktop e mobile conservano i vincoli del piano. Le liste usano cache per attore/azienda/revisione; la revoca della lettura nasconde anche un dettaglio già aperto.

Prove disponibili: test SQL sul file di migrazione reale con confine nativo sintetico, codec/RPC client, DOM del modulo, confronto delle configurazioni attuali, PostgreSQL17 con concorrenza e browser con PostgREST reale locale. Quest’ultimo verifica la pagina ufficiale e la persistenza effettiva; solo shell Auth e adattatore dei vecchi flag sono sintetici.

Ancora da chiudere: fixture action-permissions-hr-sites-chain.sql con tutti i trigger reali nella ricostruzione completa; registro di readiness dopo il raccordo degli ambiti/grant/deleghe già presente nel candidato; verifica del candidato integrato e baseline aggiornata prima del rilascio. Nessuna certificazione anticipata.

Lettori operativi da chiudere prima della readiness: useGPS e useCampoSedi consumano oggi hr_sedi direttamente, così come alcuni riepiloghi/mappe. Il diniego della consultazione delle configurazioni non deve impedire timbrature o lookup operativi già autorizzati. Occorre la proiezione tecnica minima e la classificazione dei lettori; non risolvere con un OR indiscriminato sui ruoli né aprendo l’intera anagrafica HR. La regola restrittiva proposta rimane candidata e inattiva rispetto a utenti reali finché questo raccordo non è verificato.
