# Conto generale della fattura dal piano dei conti

Stato: candidato locale, non pubblicato. Gli esiti contabili e il rilascio devono essere attestati prima della consegna.

## Obiettivo e conservazione dello storico

Per le aziende con contabilità generale attiva il campo generale della fattura ricevuta propone un solo elenco: conti di natura costo, attivi e movimentabili, del piano della stessa azienda. Ricerca per codice e descrizione. La commessa rimane separata.

La nuova scelta esplicita usa `fatture_ricevute.conto_generale_id`, distinto dalle categorie già archiviate. Nessun backfill o riclassificazione automatica. Senza una scelta nuova rimane il comportamento contabile storico, compreso il fallback del reverse charge. Una selezione intenzionale deve aggiornare insieme conto, classificazione per i report e scrittura del documento; le scelte sulle singole righe restano distinte dal conto generale ereditato.

Per le aziende senza contabilità generale attiva rimane l'editor precedente. Errori di lettura o un piano attivo vuoto non riaprono quell'editor come ripiego. La lettura del conto corrente deve restare possibile anche quando il conto non è più selezionabile.

La verifica aggregata in sola lettura ha confermato che Vulcano e CREA hanno la contabilità generale attiva e 16 conti di costo disponibili ciascuna. Non è stato modificato alcun documento per preparare il collaudo.

## Confini del comando contabile

Il salvataggio deve controllare attore, azienda, autorizzazioni native, privacy commerciale, sola lettura, conto della stessa azienda e concorrenza. La scelta non può essere effettuata mediante un PATCH diretto del nuovo campo. Nessun ampliamento dei permessi generali di contabilità.

La rigenerazione privata è limitata alla fonte fattura ricevuta e al suo identificativo, senza selezionare pagamenti, movimenti bancari o archivi di fatture emesse anche quando hanno lo stesso UUID. Restano i controlli nativi di periodo, quadra e registrazione. Un errore deve annullare scelta, classificazione, storno e nuova scrittura insieme.

Costi condivisi, registrazioni attive multiple e periodi chiusi o stampati richiedono un controllo esplicito: non autorizzano modifiche indirette ad altri documenti o correzioni presunte dello storico.

## Interfaccia e aggiornamento

Il selettore conserva il valore autorevole dopo errore, conflitto o cambio fattura. La richiesta non viene presentata come salvata prima della risposta del server. Aggiornamento delle query finanziarie e segnale alle altre schede soltanto dopo successo. Il riepilogo usa lo stesso componente anche in sola lettura.

Prove locali già concluse: 14 test UI del selettore/editor precedente; 35 controlli di riepilogo e refresh finanziario; 13 controlli in browser reale su dati sintetici, inclusi ricerca, focus dentro il dialog, Escape, sola lettura e PT409. Nessuna richiesta a servizi esterni dal browser di collaudo. Il lint mirato non rileva nuovi errori; le segnalazioni pregresse restano nella baseline.

Il controllo TypeScript locale del checkpoint ha concluso con 0 errori, senza aumentare la baseline. Le prime 28 prove funzionali e 37 prove delle guardie in PGlite sono passate; la prova PostgreSQL nativa e il replay restano vincolanti. Queste prove non sostituiscono il PostgreSQL nativo, la ricostruzione completa di Auth/RLS/trigger, TypeScript, build e CI sul candidato finale. Non costituiscono un salvataggio di prova sulle aziende reali.

## Rilascio e recupero

Prima del rilascio: verificare fonte e attributi delle routine native, guardie delle nuove funzioni, migrazione idempotente e tutte le prove contabili; integrare main senza sovrascrivere altre sessioni. Nessun deploy dal candidato di verifica.

In caso di errore di installazione, la migrazione deve annullarsi atomicamente. Dopo nuove scelte valide, non eliminare la colonna o le scritture di storno per tornare alla UI precedente: preservare le scelte e il giornale, sospendere le azioni coinvolte e preparare un recupero compatibile. Le registrazioni corrette delle aziende non devono essere cancellate o riscritte con UPDATE generici.

Nel primo replay è stata verificata la differenza di ACL tecnica del dispatcher pubblico fra piattaforma e ambiente isolato. Il candidato ammette quel solo grant se ne dimostra ruolo privilegiato, grantor, assenza di membership client e provenienza dai default ACL; non amplia i permessi utenti. La lettura delle deleghe contabili read-only segue la capacità nativa e non abilita il salvataggio.
