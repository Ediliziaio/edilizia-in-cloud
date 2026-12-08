# Incremento 17 — Ricerca cantieri paginata

Solo locale, nessun push o deploy. Esteso il selettore esistente Aggiungi alla giornata, mantenendo il passaggio Prepara prima di qualsiasi inserimento nel programma.

## Comportamento

Filtri compatti Stato (aperti/tutti) e Periodo di creazione (qualsiasi data/ultimi 30 giorni). Recenti indica le 30 date civili italiane comprendenti oggi, indipendentemente dal giorno programmato. Aperti conserva la semantica esistente: stato nullo o diverso da completato; eliminati esclusi sempre.

Pagine server di 12 risultati, con tredicesima riga sentinella; ordinamento created_at decrescente e id decrescente. Nessuna scansione per il conteggio totale. Cambio testo, filtri e giorno riportano alla prima pagina; il ritorno da Prepara conserva filtri, pagina e posizione. Durante caricamento/errori i risultati precedenti non sono selezionabili.

Ricerca per cliente nella stessa query PostgREST tramite alias della relazione profiles, soltanto con permesso di lettura clienti. Eliminata la precedente ricerca preliminare limitata a 30 clienti e la costruzione di elenchi UUID. Header azienda, RLS, AbortSignal e cache separata per autorità conservati. Nessun writer, grant, migrazione o automazione modificato.

## Verifiche

Revisione indipendente: 124 test in quattro file passati. Regressione aggiuntiva risorse e Settimana: 66 test in tre file passati. Typecheck degli entrypoint UI e dipendenze transitivamente coinvolte senza errori (non typecheck globale). Lint senza errori; un warning any preesistente nel hook fuori dalla modifica. Due difetti trovati dalla revisione e corretti: ripristino involontario della vecchia pagina cambiando e ripristinando i filtri; navigazione attiva durante pending.

SDK Supabase reale, sessioni GoTrue e PostgREST/RLS locali: 7 verifiche passate. Paginazione completa senza duplicati per 16 aperti, 18 totali, 14 aperti recenti e 16 totali recenti; ricerca esclusivamente per cliente; esclusione della relazione senza capacità; isolamento rispetto all'attore di altra azienda. Fixture di 18 cantieri e un'anagrafica sintetica senza account, bloccata e con portale disabilitato, solo nel database isolato Demo Azienda 2. Nessun dato reale modificato.

Approccio verificato contro [range Supabase](https://supabase.com/docs/reference/javascript/range) e [filtri OR su relazioni PostgREST](https://docs.postgrest.org/en/stable/references/api/resource_embedding.html#or-filtering-across-embedded-resources).

## Limiti

La paginazione offset può spostare i confini delle pagine se altri utenti inseriscono o eliminano righe durante la consultazione; l'ordinamento deterministico non costituisce uno snapshot. Il progetto OS360 completo resta parziale. Nessuna pubblicazione della giornata o chiamata a provider esterni.

Esiti finali build/browser e source freeze: work/operations-os360/increment17-validation.json. Rapporti reader, UI e revisione indipendente nella stessa directory.

## Esito finale

Build completa PASS: 248/248 rotte prerenderizzate, 249 HTML verificati, zero errori e due warning SEO preesistenti. 14.535 file sorgente invariati dopo la build. Totale 192 test automatici distinti passati, oltre ai 7 controlli nativi ripetuti dopo riavvio. Backend nativo pronto, chiamate esterne disabilitate. Verificati nel browser pagina 1 da 12 risultati, pagina 2 da 4 aperti o 2 aperti recenti, inclusione completati con Tutti, reset pagina al cambio filtro e ritorno da Prepara conservando pagina e filtri. Nessun inserimento finale eseguito: quattro interventi originari ancora presenti e programma salvato. Selettore lasciato aperto nella scheda locale Demo Azienda 2.
