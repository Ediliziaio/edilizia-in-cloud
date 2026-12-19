# Incremento 15 — aggiunta alla giornata più chiara

5 dicembre 2026. Solo locale; nessun push/deploy o modifica a dati business.

## Modifiche

Catalogo distinto in Cantieri e Altre attività, con data esplicita e chiusura
accessibile. Commesse recenti e ricerca esistenti, righe piatte, nomi/indirizzi
leggibili, indicatore Già in giornata e azione di aggiunta. Creazione cantiere
ancora nel modulo nativo, con comando separato a fine elenco.

Altre attività ha descrizione propria e cinque tipi leggibili. La ricerca di
una commessa non viene usata come titolo di un acquisto o sopralluogo. Ricerca
cantieri disabilitata nella sezione attività. Chiusura e cambio ambito azzerano
le bozze del menu. Riutilizzati modulo attività e ritiri esistenti; nessun nuovo
endpoint/schema/grant. Microtesti minuscoli e istruzioni ripetute rimossi;
ritiri pronti con nomi completi e controlli più facili da premere.

## Verifiche

40 test distinti in 3 file PASS (workspace, risorse, modulo libero), compresi
nuovi casi per separazione dei testi e reset senza inserimento. Rerun finale
dei 6 casi del modulo dopo il ritocco al comando Indietro: PASS, già nei 40.
Typecheck mirato PASS; lint di 2 componenti e testfile: 0 errori/avvisi.
Browser: entrambe le sezioni viste, prova di compilazione e passaggio ad Acquisto
con titolo corretto nel modulo reale; uscita senza salvare. Test automatici
coprono inserimento esistente/nuovo/libero, revoca e cambio giorno; nessuna
nuova scrittura business effettuata nel browser. Build completa exit 0: prerender 248/248, verifica 249 HTML, 0 errori e 2
avvisi SEO preesistenti. Source freeze di 14.531 file invariato.

## Miglioramenti successivi individuati

1. Passo rapido prima dell'aggiunta per orario, persone e mezzi, riusando il
   dettaglio esistente e mantenendo l'aggiunta semplice come percorso breve.
2. Filtro esplicito cantieri aperti/recenti e risultati più esplorabili oltre
   i primi 12 della ricerca attuale, con paginazione autorizzata del server.
3. Tenere il dettaglio laterale aperto durante il rinnovo delle fonti mostrando
   uno stato di verifica e mascherando i dati non confermati; oggi si chiude.

Sono proposte residue, non funzionalità dichiarate completate. Il piano OS360
resta parziale. Nessuna revisione indipendente con nuovi sotto-agenti in questo
incremento: modifica e verifica eseguite dal coordinatore.
