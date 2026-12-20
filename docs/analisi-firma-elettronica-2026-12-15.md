# Firma elettronica · 15 dicembre 2026

## Decisione consigliata

Prima di ampliare il flusso di invio, rendere verificabile ogni risultato dell’archivio. Una persona deve poter trovare il documento anche dopo molti mesi, capire chi deve ancora firmare e distinguere una richiesta creata da un invito effettivamente inviato.

## Percorso attuale

- La pagina aziendale richiede canViewFirmaElettronica e la funzionalità firma_fea. Il percorso marketing rimanda a questa pagina. Le impostazioni del contratto sono separate.
- Si parte da preventivo, commessa o modulo pronto. La procedura nuovo-template carica un modello e configura i campi. DocumentiList permette anche di compilare un modello. La raccolta dei firmatari identificati è separata dall’archivio.
- RichiediFirmaDialog usa useRichiediFirma, che invoca fea-richiedi-firma e aggiorna la cache di richieste e sessioni dopo l’esito positivo. La funzione ricava l’azienda dal documento. Gli otto tipi sono modulo, preventivo, ordine, variante, SAL, subappalto, rendiconto e fotovoltaico.
- Il percorso pubblico FEA legge il documento, gestisce il codice e consente di firmare o rifiutare. In fea-completa-firma sono presenti controlli sullo stato OTP, sulla sessione e sul documento congelato. La copia PDF passa da fea-pdf-firmato con controllo di appartenenza. Questi sono riscontri sul codice, non una certificazione né una verifica completa dei servizi esterni.
- L’archivio unisce signature_requests e preventivi con signature_token. Il dettaglio FEA legge fea_audit_log. Il sollecito attuale apre il client email tramite mailto. Il gestionale non può dedurne l’avvenuta spedizione.

## Baseline e verifiche locali

Demo Azienda 2, sola lettura. Su 13 richieste visibili, 5 firmate, 7 annullate e 1 scaduta. Nessuna aperta. Non sommare le richieste in scadenza a quelle aperte perché sono un sottoinsieme.

| Area | Prima | Intervento locale e riscontro |
|---|---|---|
| Preventivi tramite link | Due filtri escludevano alla fonte le richieste inviate | Corretto il mapping e aggiunti test. Nessun esempio aperto nella demo |
| Tipo documento | Quattro tipi e una descrizione errata per le varianti | Otto tipi condivisi dai filtri. In Chrome tre subappalti su tre recuperati |
| Archivio | Un filtro senza risultati poteva sembrare un archivio vuoto | Provati filtro a sette giorni, zero risultati, azzeramento e ritorno a 13 |
| Errori | Letture secondarie fallite indistinguibili da zero risultati | Avviso di dati incompleti e riprova. Da simulare rete intermittente |
| Moduli | Scelta per scorrimento | Ricerca per nome limitata a bozze o generati con PDF. Verificato con dati sintetici |
| PDF | Comando nella tabella desktop | Disponibile anche nel dettaglio condiviso. Verificata presenza in Chrome, da provare download fisico su telefono |
| Contesto aziendale | Possibile persistenza di stato UI tra utenti e aziende | Nuovo montaggio del pannello al cambio di contesto, filtri aziendali espliciti e chiave cache archivio per utente. RLS invariata |
| Aggiornamenti | Interrogazioni dell’archivio ogni 15 secondi anche nelle altre schede | Timer sospeso nelle schede secondarie. Risparmio effettivo non misurato |

## Piano in ordine di priorità

1. **Archivio completo e conteggi affidabili.** Oggi ogni fonte restituisce al massimo 100 righe prima della ricerca locale. La deduplicazione per preventivo usa solo le righe FEA recuperate. Creare una lettura paginata che rispetti i permessi esistenti, deduplichi prima dei filtri e restituisca conteggi coerenti sullo stesso insieme. Separare le richieste dei cofirmatari dalle copie legacy. Provare 250 righe per fonte, date uguali, pagine successive e un preventivo presente su entrambe le fonti con stati differenti. Nessun risultato perso o contato due volte.
2. **Accessi e continuità del documento.** Verificare con due aziende sintetiche e ruoli distinti elenco, CSV, modelli, dettaglio, link e PDF. La rotta di modifica modelli richiede canEditSettingsCustomization, mentre il pulsante può essere visibile già nell’archivio. Allineare le azioni ai permessi effettivi. Verificare che un cambio di azienda chiuda la bozza precedente. Non includere token nei file esportati.
3. **Dettaglio e prossima azione.** Mostrare riferimento del documento originale per subappalti e SAL, firmatari completati su richiesti, data e ora dell’ultimo invito da registro, scadenza e azione successiva. Nella demo più contratti hanno la stessa etichetta. Evitare di usare la data di creazione come prova di invio. Prevedere conteggi separati per annullamenti e rifiuti.
4. **Preparazione.** Un solo percorso con scelta documento, anteprima della versione da firmare, controllo dei recapiti, riepilogo destinatari e conferma esplicita. Per i moduli vuoti guidare alla compilazione del modello. Provare PDF mancante, doppio clic, nuova versione e due firmatari in sequenza.
5. **Consegna, OTP e chiusura.** Ambiente isolato con email e SMS di prova. Eseguire firma, rifiuto, scadenza, reinvio e doppia conferma concorrente. Controllare che la versione firmata corrisponda al documento iniziale, che il vecchio link non sia riutilizzabile e che il PDF sia leggibile su telefono. Eventuali promemoria automatici devono fermarsi al cambio di stato e registrare un solo invio per destinatario e scadenza.

## Perimetro e ripristino

Solo codice locale. Nessuna migrazione, pubblicazione, richiesta reale, firma o modifica dei documenti. Le modifiche sono circoscritte a index.tsx della pagina, useDocumentoSessioni.ts, firmaElettronicaHub.ts e relativo test. Ripristinare solo le modifiche della firma in questi file per tornare alla versione precedente. Nessuna funzionalità rimossa. Non è stato svolto un audit normativo. Restano da verificare build completa e dipendenze, per le quali npm audit non ha trovato un lockfile npm nel progetto Bun.
