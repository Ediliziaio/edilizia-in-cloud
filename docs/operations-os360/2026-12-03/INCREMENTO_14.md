# Incremento 14 — dettaglio rapido nella Settimana

5 dicembre 2026. Solo locale, Demo Azienda 2 sintetica, nessun push/deploy.

## Obiettivo e soluzione

Aprire note, lavorazioni, persone e mezzi da un intervento senza uscire dalla
griglia settimanale. Estensione dei due raggruppamenti esistenti, con Sheet
laterale non modale e sola lettura. Il comando esplicito Apri giornata conserva
il percorso di navigazione per modificare con i normali controlli.

Selezione composta soltanto da giorno/ID; il dettaglio deriva dal programma
corrente verificato, senza copia persistente dell'oggetto intervento. Il cambio
di ambito, errore, caricamento o rimozione invalidano la selezione. Il consumer
usa la chiave di autorità già presente nel planner per reset su attore,
impersonificazione, azienda e permessi. Nessuna modifica ai reader o alle RLS.

Note complete e multilinea, tutti i nomi delle persone/mezzi disponibili con
fallback espliciti. Lavorazioni attraverso gli hook nativi esistenti: solo
commessa/ticket e giorno selezionati, nessun preload dell'intera settimana.
Filtri riusati per manutenzioni e fasi attive o selezionate. Loading, errori e
accesso negato espliciti; nessuna fonte precedente mostrata durante rinnovo.

Copia, spostamenti, versioni, conferme e annullamento conservati. Nessun invio,
nessuna nuova migrazione o automazione. Autori distinti per pannello e raccordo,
revisione indipendente dedicata, completata con i controlli sotto.

## Esito definitivo

142 casi distinti / 10 file PASS: 110 indipendenti in 8 file e 32 workspace/risorse
in 2 file. I casi degli autori sono sovrapposti, non sommati. Typecheck mirato
finale PASS; lint di 4 componenti: 0 errori/avvisi. I 6 percorsi mutativi sono
identici nella verifica AST rispetto alla baseline. Launcher nativo 2/2 PASS.
Build completa exit 0: prerender 248/248, verifica 249 HTML, 0 errori e 2 avvisi
SEO preesistenti. Non rieseguita l'intera suite storica.

Con più di tre interventi la cella ora si espande inline con Mostra altri e
Mostra meno, in entrambi i raggruppamenti. Anche il quarto intervento apre
lo stesso pannello, senza navigazione o salvataggio. Focus iniziale sul titolo
per non saltare in fondo con note lunghe; Esc/Chiudi ripristinano l'apritore,
mentre interagire fuori conserva il focus del controllo scelto.

Browser reale: verificati Persona e Cantiere, quarto intervento, giorno del
dettaglio diverso dal giorno base della Settimana, note, lavorazioni selezionate
anche fuori data, persone/capocantiere/squadra e mezzo. Settimana e URL restano
invariati aprendo il pannello. Verificati focus sul titolo, Esc e clic esterno.
Demo lasciata visibile con dettaglio aperto, dopo il rinnovo delle fonti dovuto
alla riattivazione della finestra. Il rinnovo automatico chiude il dettaglio
per evitare una proiezione non verificata; si può riaprire dall'intervento.

Le eventuali squadre esterne prive di anagrafica nel contratto sono mostrate
come conteggio, con avviso di consultare i nomi nella giornata. Una lavorazione
selezionata assente dalle fonti viene segnalata senza inventarne il contenuto.
Nessuna pretesa di validazione a tutte le risoluzioni. Freeze di 14.531 file
invariato alla chiusura. Evidenze in work/operations-os360/increment14-validation.json
e report indipendente. Nessun push/deploy, invio o modifica a dati business.
