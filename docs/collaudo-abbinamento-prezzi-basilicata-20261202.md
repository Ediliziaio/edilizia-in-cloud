# Abbinamento prezzi e collaudo Basilicata — 2 dicembre2026

Solo locale, nessun push, deploy o preview. Catalogo pubblico letto in sola lettura tramite client utente/RLS; archivio2D mai modificato.

## Disponibilità

Verificata fonte pubblicata «Prezzario Basilicata2026»,18666 articoli, UUIDd2b340f0-5fac-5c1b-a53e-9e1cd60cd899. Fonte2025 archiviata esclusa dalla scelta azienda.

## Funzionamento

Nel passo Computo: Fonte prezzi (regionale o Il mio listino), Regione, Edizione, Abbina prezzi. Risultati in revisione dedicata: navigazione lavorazioni a sinistra, alternative leggibili a destra, prezzo attuale/proposto, codice, descrizione integrale e fonte. La pagina mantiene una sola tabella. Fonte prezzi e comandi di lavoro condividono la stessa barra, altezza36px; Cerca nei listini spostato nella barra e nascosto soltanto nella precedente posizione. Ricerca per codice prima della descrizione. Termini di ricerca ripuliti dalle unità nelle parentesi; «gorrugato» normalizzato solo nella ricerca. Fallback più breve se la ricerca completa non trova candidati.

L’utente sceglie ogni proposta e conferma l’applicazione. Nessuna percentuale inventata, equivalenza tecnica da verificare. Unità incompatibili e prezzi non disponibili non selezionabili. Quantità, misure, descrizioni, costi e dati documentali conservati; prezzo/tariffa/provenienza aggiornati solo sulle voci scelte. Guardia su snapshot contro risultati obsoleti, annullamento su cambio fonte/azienda, timeout letture, errori distinti da assenza risultati. Listino aziendale limitato al company_id corrente e ai soli campi pubblici di vendita. Massimo100 voci per ricerca; nessuna adozione o scrittura nei cataloghi. Nessuna AI generativa utilizzata per inventare tariffe.

## File reali2D e prove

Excel Cartel1.xlsx e PDF calcolo lavorazioni al14-09-2026_2.pdf:63 voci ciascuno,5 quantità esplicitamente zero, totale40239,48€. Corretti in locale lettura senza intestazioni e perdita cachedzero delle formuleExcelJS. Nessuna formula eseguita, nessuna misura intermedia promossa arbitrariamente a quantità. Unità mancanti/composte mantenute con avviso.

Browser Demo Azienda2, bozza locale36bfd364-51e2-4d3b-8d5a-4c9d7989b066:Excel importato63voci/8capitoli; PDF aperto separatamente in review63voci, totale uguale al documento40239,48€, annullato per evitare duplicazione nel medesimo computo. Regione Basilicata, edizione2026 selezionate e ricerca eseguita.

Prova numerica ripetuta su entrambi i file con tariffa pubblicata BasilicataD3.07.001.01: originali63voci e40239,48€. Scelta dimostrativa del punto luce20cad a53,69€/cad: importo1073,80€ e nuovo netto40613,28€, delta373,80€ corretto. Nessuna quantità o misura alterata. È una simulazione aritmetica, non certificazione delle specifiche elettriche mancanti dal documento. Unitàml/cm bloccate per entrambi i file. Audit in work/import-2d-20261202/audit-abbinamento.json.

## Controlli

100 test regressione importazione passati.14 test mirati abbinamento/importatore passati.1 simulazione live con dati originali e candidati Basilicata passata. Controllo tipi mirato e lint dei nuovi moduli eseguiti. Build completa non ripetuta.

Il matching propone candidati e lascia alla revisione le descrizioni generiche: specifiche elettriche, diametri, dimensioni e inclusioni della posa richiedono riscontro. Non è stato attivato il salvataggio automatico delle nuove voci nel listino aziendale né un nuovo percorso AI per le ambiguità: questa consegna riguarda selezione fonte, abbinamento e revisione.

Revisione grafica: verificata nel browser Demo su bozza63voci. Barra allineata in una riga desktop; comandi su riga coordinata su schermi ridotti. Le proposte non generano più63 menu ripetuti nella pagina. Test UI: stato vuoto compatto, apertura revisione, conferma selettiva e quantità conservata. Nessun push o preview.

Verifica browser finale nuova revisione: voci Basilicata proposte61/63, navigata la lavorazione Punti luce; prezzo precedente35€/cad, tariffa realeD3.07.001.01 proposta53,69€/cad. Scelta e applicazione esplicite su20cad: importo voce1073,80€ e capitolo7249,00€, coerenti con delta373,80€. Eseguito Annulla: capitolo originale6875,20€ ripristinato. La prova non certifica le specifiche elettriche mancanti dal file. FonteBasilicata2026 ancora selezionata, dati originali conservati per la revisione dell’utente.

Rifinitura menu: sostituiti select nativi con Select del gestionale, freccia14px centrata e chiara, trigger arrotondati, popup arrotondati con ombra e selezione evidenziata. Test UI adattati ai veri menu accessibili. Verificati nel browser menu Fonte prezzi, passaggio al listino aziendale e ritorno a Basilicata2026/DGR4942026. Aggiunto controllo che blocca proposte fornitura+posa quando la lavorazione richiede posa: verificato anche sui cavidotti reali Basilicata.14 test mirati passati,1 simulazione sui due file passata, tipi e lint puliti. Schermata lasciata aperta nella Demo con prezzi originali e proposte da rivedere.

## Testata compatta del computo

Ritorno ai preventivi integrato accanto al titolo; rimossa la riga dedicata al ritorno e il riquadro separato degli importi. Fasi e importi condividono una barra desktop; eliminati i duplicati «Passo n», percentuale e tempo stimato. Numero della fase attiva, spunte delle fasi completate e stato parziale restano visibili. Su tablet e telefono importi sotto le fasi, con selettore mobile invariato. Modifica attivata solo nel computo nativo, senza cambiare gli altri configuratori.

Verifiche: 25 test esistenti dell’editor passati; TypeScript mirato ed ESLint senza errori. Browser Demo Azienda 2 verificato a larghezza naturale, 1024 e 390 px, poi ripristinato. Provato passaggio Computo → Economia → Computo, importi parziali mantenuti. Bozza da 63 voci e 8 capitoli conservata, Basilicata 2026/DGR 494 riselezionata dopo reload. Nessuna modifica ai prezzi o ai calcoli; nessun push o preview.

## Altri preventivi e ripresa del collaudo

La barra comune delle fasi è compatta per impostazione predefinita: copre anche Serramenti e gli otto configuratori basati su GuscioEdile. Fotovoltaico riusa ora la stessa barra, mantenendo le sue regole sulle fasi bloccate e il totale. Uniformate anche testata e fasi del preventivo classico e testata del dettaglio. Le bozze native nuove e salvate condividono già il componente compatto.

Corretto il reset della scelta di fonte/regione/edizione quando si passa dal Computo a Economia e si torna indietro: preferenze mantenute nel componente padre, risultati sempre ricalcolati dopo il rimontaggio. Nessun prezzo applicato automaticamente.

Corretto il percorso «Il mio listino»: oltre a rst_listino_voci legge ora tariffe_aziendali (Manodopera e servizi), con solo campi di vendita, filtro azienda su entrambe le letture, limite 40 per fonte, esclusione delle tariffe archiviate e regola comune per unità legacy. Nessun costo promosso a prezzo di vendita; fonti distinte nella proposta. Le due letture sono parallele e interrompibili.

Riestratto il PDF originale e riletto l’Excel originale: 63 voci per file, cinque quantità zero e totale 40.239,48 €. Ripetuta simulazione del punto luce Basilicata: totale netto 40.613,28 € solo dopo selezione esplicita della tariffa a 53,69 €/cad, quantità conservate; file e prezzi originali invariati.

Test: 94 casi delle schermate coperti (72 negli altri otto file passati, 22 Fotovoltaico passati dopo aggiornamento delle asserzioni alla nuova barra accessibile); 24 test mirati prezzi/importazione; 9 test lettura file e 1 simulazione selettiva sui due file. Gli errori iniziali di Fotovoltaico verificavano la riga ripetuta rimossa: aggiornati per controllare fase attiva, etichette accessibili e navigazione reale.

Verifica browser finale: classico, Bagni e Fotovoltaico mostrano la barra compatta. In Fotovoltaico lasciata intatta la bozza preesistente segnalata dalla finestra di ripristino, senza azioni di scarto o salvataggio. Confermato nel computo il passaggio Economia → Computo con Basilicata/2026/DGR 494 conservati. Ricerca Basilicata completata con 61/63 voci con candidati e zero errori di lettura; verificato il blocco su ml/cm. «Il mio listino» restituisce 14/63 voci con candidati e zero errori di lettura; verificata una tariffa reale Manodopera e servizi da 700 €/a_corpo per rifacimento impianto elettrico bagno, correttamente bloccata come prezzo di un singolo punto luce/cad. Nessuna proposta applicata nel browser in questa sessione. Ripristinata Basilicata e lasciata aperta la Demo con originali conservati. TypeScript mirato ed ESLint dei file modificati puliti; nessun push o preview.
