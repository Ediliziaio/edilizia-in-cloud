# Collaudo del lavoro del 29/11/2026 — ore a mano, listino committente, ritenute, rendiconto

Collaudo fatto come utente vero (ufficio di Demo Azienda 2), non leggendo il codice: ogni voce
qui sotto è stata provata sullo schermo e poi riletta nel database.

## 1. Copertura: cosa è stato provato

| Area | Prova fatta | Esito |
| --- | --- | --- |
| Rapportino con persona a nome libero | Scritto dall'ufficio su SIM-CH-01, 8 h a «Collaudo QA — interinale», 15 m² e area pulita | Salvato; in `presenze` il nome e le ore, nessun dipendente inventato |
| Correzione del rapportino | Nome cambiato, ore 8→6, seconda persona a mano aggiunta, motivo scritto | Difetto trovato e corretto (§2.1); poi salvato: 6 h + 4 h |
| Avviso dei costi mancanti | Persone senza scheda dipendente | Dette per nome, con le ore: «senza scheda dipendente, 6 h» |
| Approvazione | Spunta obbligatoria sugli avvisi, poi conferma | Approvato; le ore passano in commessa |
| Rendiconto dai rapportini | «Crea dai rapportini» → anteprima → crea | Creato il n. 6 da 290,00 €, unità «ora», 29,00 €/h dal listino del committente |
| Conferma del rendiconto | Conferma e riapertura | Righe `confermata`; riquadri 3.612,00 rendicontato / 3.322,00 confermato / 1 da confermare |
| Annullo del rendiconto | «Annulla rendiconto» | Difetto trovato e corretto (§2.2); poi annullato davvero |
| Listino del committente a sezioni | Contratto SIM CH: Personale, Trasporti, Lavorazioni, Noli, Materiali, A corpo; ricerca voce | Sezioni divise, «Aggiungi in <sezione>» per ognuna |
| Ritenuta del contratto | Ritenuta 5 % + «Si restituisce dopo (mesi)» 24 | Campo presente e salvato; la nota spiega da quando si contano |
| SAL e certificati | SIM-CP-01: 4 SAL, certificati del 2 e del 3 | Ritenuta 0,5 % calcolata; «Ritenuta nel registro: torna allo svincolo» su entrambi |
| Registro ritenute | Scheda Economia della commessa | «Trattenute dal cliente 1.338,75 €» |
| Scheda Rendiconto della commessa | Riquadri e righe per giorno | Rendicontato, da mandare, costo, margine: tutti pieni e coerenti |
| Tempi | Misure in database, con l'utente vero impersonato | Conti del committente 33 ms, elenco rendiconti 20 ms, righe 14 ms |
| Typecheck e lint | `npm run typecheck:ci`, `scripts/eslint-ratchet.mjs` | 0 errori di tipo; 0 regressioni di lint |

Non provato: il PDF del rendiconto e del verbale SAL in anteprima locale (§2.5), l'app di campo sul
telefono, i rendiconti di periodo oltre quelli già esistenti.

## 2. Problemi trovati e cosa è stato fatto

### 2.1 Correggere un rapportino era impossibile — corretto

Il salvataggio rispondeva `relation "public.subcontractors" does not exist`. La funzione
`rapportino_correggi` controllava la ditta della riga di presenza su una tabella mai esistita:
la nostra si chiama `subappaltatori`. In plpgsql la condizione di un `if` è una sola query, che
viene analizzata per intero: bastava che il rapportino avesse delle presenze — cioè sempre —
perché la correzione fallisse, anche senza alcuna ditta nella riga.

Era rotto da prima di oggi e nessun test lo vedeva, perché il database finto del test di sicurezza
creava una tabella `subcontractors` che assecondava l'errore.

Fatto: migrazione `20290704300000_rapportino_correggi_tabella_subappaltatori`, il test finto usa il
nome vero e una prova nuova corregge un rapportino con due persone scritte a mano (38 test verdi).

### 2.2 «Annulla rendiconto» non annullava — corretto

Il pulsante chiedeva conferma con `window.confirm`, il dialogo di sistema del browser: dentro il
pannello dell'app (e nelle webview) non compare, la risposta è «no» e il pulsante sembrava morto.
Ora la conferma è quella dell'app (`useConfirm`), con il titolo, la spiegazione e i due pulsanti
in chiaro. Riprovato: il rendiconto n. 6 è passato ad «Annullato».

Restano altri 8 `window.confirm` nelle schermate delle commesse: stesso rischio, fuori dal
perimetro di oggi.

### 2.3 Due testi sbagliati — corretti

- «Creo **1 rendiconti**, uno per giorno»: ora «Creo 1 rendiconto; aggiorno 1 bozza», con il
  singolare anche nel messaggio di fine («1 rendiconto creato in bozza»).
- Nel certificato del SAL la percentuale usciva all'inglese: «Ritenuta 0.5%». Ora «0,5 %», come
  tutti gli altri numeri dell'app.

### 2.4 Il costo delle ore a mano: due schermate, due risposte — aperto

Il rapportino dice «costo da completare, non determinabile» per una persona senza scheda
dipendente; il rendiconto, per la stessa persona, scrive 30,00 €/h, che è il costo della voce di
listino. Nessuno dei due è sbagliato — il rendiconto usa il costo standard della voce, il
rapportino solo il costo vero del dipendente — ma il titolare legge due numeri diversi per lo
stesso lavoro.

Non toccato: cambiare qui la regola sposta il margine di tutte le commesse, ed è una decisione da
prendere, non da indovinare. Le due strade: il rapportino mostra il costo di listino come stima
dichiarata, oppure il rendiconto lascia il costo vuoto quando la persona non ha scheda.

### 2.5 L'anteprima PDF in locale non si carica — non è dell'app

Sul contratto del committente l'anteprima dice «Anteprima non disponibile». Il server di sviluppo
registra `pdfjs-dist_build_pdf.worker.min.mjs … optimized info should be defined`: è il
pre-bundling di Vite che non regge quel worker importato con `?url`. Riguarda solo l'ambiente
locale; in produzione il bundle è costruito e il percorso è un altro. Sta alla sessione che lavora
sul contratto.

### 2.6 I testi nuovi dei rendiconti non sono tradotti — aperto, ereditato

Le frasi delle schermate dei rendiconti (una cinquantina, in gran parte già prima di oggi) non
stanno nei dizionari ro/sq/ar/de/fr/en/es: chi usa l'app in un'altra lingua le vede in italiano.
Sono schermate d'ufficio, non di campo, e il debito è di tutto il progetto (il test della lingua è
rosso da tempo e non gira nel CI). Da affrontare in un giro suo.

## 3. Dati delle simulazioni sistemati

Due errori stavano nei dati di prova del 29/11, non nel programma:

- Su SIM-CP-01 i costi delle voci erano stati scritti come totali, mentre il campo è il costo
  **unitario** (il conto economico moltiplica per la quantità). Il preventivo diceva 20,9 milioni
  su 269 mila di ricavi. Rifatti per unità: ora 126.450,58 €, il 46,9 % dei ricavi.
- SIM-CP-01 era marcata «a misura» pur lavorando a computo con i SAL: messa «a corpo», così la
  testata mostra il SAL e non il rendiconto.

I dati creati per il collaudo (un rapportino e un rendiconto «Collaudo QA») sono stati cancellati:
SIM-CH-01 è tornata a 5 rapportini, 5 rendiconti, 22 righe.

## 4. Verdetto

**Collaudo superato con riserve.** Quello che è stato costruito oggi funziona davvero, dalla
scrittura del nome a mano fino al rendiconto confermato e alla ritenuta nel registro. Le due
riserve sono scritte sopra e nessuna delle due è nel lavoro di oggi: la regola del costo per le
ore a mano (§2.4), che va decisa, e le traduzioni (§2.6). I due difetti veri trovati — la
correzione del rapportino e l'annullo del rendiconto — erano guasti preesistenti, sono corretti e
riprovati sullo schermo.
