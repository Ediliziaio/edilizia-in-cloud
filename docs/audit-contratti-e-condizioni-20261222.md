# Audit «Contratti e condizioni»: cosa esce, dove e in quale versione

22 dicembre 2026. Sola analisi: codice, database e documenti aziendali non sono stati modificati.

## 1. In una pagina, per il titolare

**Verdetto.** L'archivio funziona come posto in cui scrivere i testi, ma non è ancora affidabile come unica fonte di ciò che il cliente firma. Sui preventivi il modello giusto esce in bozza. Dopo l'invio, una nuova generazione lo abbandona e stampa il testo vecchio del preventivatore.

**La domanda: «Se imposto qui un contratto, come so dove esce, con quali dati e quale versione firmerà il cliente?»** Oggi la pagina non permette di saperlo. Dice se il tipo di documento è collegato, ma non quali preventivatori usano il modello, quali dati mancheranno e quale versione è partita. L'unico flusso che registra la versione è il contratto col committente generato dalla commessa.

### Posso fidarmi del modello che esce oggi?

| Documento | Risposta | Motivo |
|---|---|---|
| Preventivo, primo PDF in bozza | Sì, se chi lo genera può leggere l'archivio | Altrimenti esce un altro testo, senza avviso |
| Preventivo inviato, rigenerato o mandato in firma dopo | **No** | Il modello dell'archivio viene ignorato |
| Preventivo già firmato | Sì, per il file firmato | Il PDF è congelato con impronta |
| Computo | Sì, con verifica | Le condizioni sono copiate nel computo. Non provato fino alla firma |
| Contratto col committente, dalla commessa | Sì, con una riserva | Testo copiato e versione registrata, ma i campi `{{…}}` non vengono compilati |
| Accordo quadro col committente | In parte | Il testo è copiato, l'elenco delle clausole da approvare a parte segue il modello di oggi |
| Lavori extra e varianti | In parte | Testo copiato alla creazione; oltre 10.000 caratteri non entra e nessuno lo dice |
| Subappalto | Sì, dopo l'invio in firma | Le clausole restano fissate sul contratto |
| Fattura | Solo da «Crea fattura» nella commessa | L'editor delle fatture non legge l'archivio |
| Ordini, richieste d'offerta, manutenzione, lavoro | **No** | Il modello si salva ma non esce su nessun documento |

### I cinque problemi

1. **Il testo inviato e quello firmato possono essere diversi.** Riprodotto con le funzioni vere e dati finti.
2. **Il testo dipende da chi genera il PDF.** Nelle 5 aziende con archivio, 21 collaboratori su 25 che possono modificare i preventivi non possono leggerlo.
3. **Si può perdere lavoro.** Succede uscendo dal menu, scrivendo mentre il salvataggio è in corso, o se due persone aprono lo stesso modello.
4. **Il predefinito può sparire.** Se la rete cade tra i due passi, non ne resta nessuno.
5. **La pagina promette più di quanto fa.** Per gli ordini scrive «Negli ordini e nelle richieste d'offerta ai fornitori», ma non è collegata. Inoltre alcuni campi escono vuoti dentro una clausola.

Non ho trovato prove di documenti errati già consegnati né di dati esposti tra aziende: **nessun P0**. Nei preventivatori fotovoltaico, serramenti, ristrutturazione e bagno associati, il testo vecchio e quello dell'archivio oggi coincidono. La differenza comparirà alla prima modifica dell'archivio. Resta da controllare 1 preventivo partito dopo il 7 novembre in un'azienda reale con modello predefinito.

### Le tre decisioni da prendere

| Decisione | Raccomandazione |
|---|---|
| Quando si blocca il testo? | Al primo invio, link o firma. Un modello nuovo entra in un documento inviato solo se qualcuno lo sceglie dopo un confronto |
| Chi fa preventivi deve leggere le condizioni? | Sì, ma soltanto quelle del documento che sta preparando. Gestione dell'archivio e contratti di lavoro restano separati |
| Cosa fare con i tipi non collegati? | Dirlo subito nell'editor. Collegare prima gli ordini; manutenzione e lavoro solo quando esiste il documento da generare |

## 2. Matrice, mappa e funzioni da mantenere

### Matrice

| Flusso | Scelta manuale | Regola automatica | Quando si copia | Anteprima | Firma e ristampa | Stato |
|---|---|---|---|---|---|---|
| Preventivo generico | Associazione al modello d'offerta; testo del singolo preventivo | Copia, versione fissata, associato, predefinito, testo del modello | Mai registrato | PDF vero in bozza | Il server rigenera per la firma | Parziale |
| Preventivatori edili e serramenti | Associazione al preventivatore; testo riscritto sul singolo | La stessa | Mai registrato | PDF vero | Rigenerabile finché non è vincolato | Parziale |
| Fotovoltaico | Come sopra | La stessa, sul server | Mai registrato | PDF vero | «Emesso» conta già come partito | Parziale |
| Computo | Testo del computo | Predefinito all'avvio | Alla creazione | PDF del computo | Usa la copia; firma non provata | Parziale |
| Appalto dalla commessa | Modello, con permesso | Predefinito | Alla generazione, con versione | Testo e PDF | Dalla copia | Completo, tranne i campi automatici |
| Accordo col committente | Modello | Predefinito | Al salvataggio | PDF vero | Elenco clausole a parte dal modello corrente | Parziale |
| Lavoro extra e variante | Testo modificabile; esistono anche modelli varianti separati | Predefinito | Alla creazione, senza versione | Documento della variante | Dalla copia | Parziale |
| Subappalto | Articoli riscritti sul contratto | Predefinito | All'invio in firma | PDF vero | Clausole fissate; il reinvio prende il modello di oggi | Completo per la copia; versione non registrata |
| Fattura, PDF e XML | Spunte sulle clausole | Predefinito | Alla creazione, nella causale | Sì | Dalla fattura salvata | Parziale: un solo ingresso |
| Ordine e richiesta d'offerta | Testi propri dei Modelli PDF | Nessuna dall'archivio | Non applicabile | PDF dell'ordine | Non applicabile | Solo archivio |
| Manutenzione | Nessuna | Nessuna | Non applicabile | Solo foglio condizioni | Nessun documento trovato | Solo archivio |
| Lavoro | Caricamento di un documento | Nessuna | Non applicabile | Solo foglio condizioni | Nessun generatore trovato | Solo archivio |

I limiti sono comunicati soltanto dall'etichetta «Non ancora collegato» nell'elenco. L'editor e la ricerca delle impostazioni dicono il contrario.

### Come si sceglie il testo di un preventivo

```text
Testo riscritto su questo preventivo
  → versione registrata all'invio        ← la lettura esiste, la scrittura NO
  → solo se è in bozza: modello associato → predefinito
  → testo vecchio del preventivatore
  → testo di base del settore
```

La regola è in `supabase/functions/_shared/condizioniArchivio.ts:285`. Ogni stato diverso da bozza conta come «partito» (riga 255). `condizioni_origine` è vuoto su 1.141 preventivi, 107 serramenti, 91 fotovoltaici, 45 ristrutturazioni e 17 bagni. Nel codice lo scrive soltanto `genera-contratto-ai/index.ts:339`.

**Assenza, vuoto, attesa ed errore non sono distinti.** Se la lettura fallisce o i permessi restituiscono zero righe, il documento prosegue con il testo successivo.

**Clausole condivise.** Il modello contiene copie. Aggiornare la libreria non cambia i modelli esistenti: è una scelta prudente, ma la pagina deve dirlo e offrire l'aggiornamento con confronto.

### Cosa mantenere

- La regola unica condivisa tra browser e server.
- La fotografia di ogni versione, creata dal database.
- Il vincolo «un solo predefinito per tipo», che ha retto nella prova simultanea.
- Il PDF firmato congelato, con impronta SHA-256.
- Il ritorno in bozza quando si modifica un'offerta già inviata.
- Il subappalto, che fissa le clausole all'invio.
- L'associazione tra modello e preventivatore: è già la risposta migliore per sola fornitura e posa.
- L'importazione che non tocca gli originali e la separazione per azienda nelle regole del database.

## 3. Registro delle criticità

«Riprodotto» significa provato in isolamento. «Codice» significa accertato leggendo il percorso, senza eseguirlo per intero.

### Bug confermati

| ID | Prova e riproduzione | Conseguenza | Frequenza | Causa | Soluzione minima → strutturale | Accettazione |
|---|---|---|---|---|---|---|
| **B1** Versione non fissata all'invio | Riprodotto sulla regola e sul PDF. Bozza: V1 una volta. Stesso preventivo inviato: V1 zero volte, testo vecchio una volta. Catena email → stato → firma: `send-quote-signature/index.ts:176`, `:240`, `:294` (codice) | Il cliente può ricevere un testo e firmarne un altro | A ogni rigenerazione dopo l'invio; effetto visibile solo se i testi differiscono | `condizioni_origine` non viene scritto | Registrare modello e versione alla generazione del PDF da inviare → una funzione unica che congela testo, versione e PDF | Bozza, email e firma con impronta del testo identica, anche dopo V2 |
| **B2** Testo diverso secondo i permessi | Codice e permessi del database; nel PDF senza archivio esce il testo vecchio (riprodotto) | Titolare e commerciale producono contratti diversi | 21 su 25 collaboratori nelle 5 aziende | Il browser legge con i permessi della pagina archivio | Fermare l'invio se la lettura non è certa → lettura dal server delle sole condizioni applicabili | Stesso testo per tutti i ruoli abilitati a preventivare |
| **B3** Predefinito perso | Riprodotto: secondo passo fallito, zero predefiniti. `useCondizioniArchivio.ts:117` | I nuovi documenti cambiano testo | Rara, con rete instabile | Due scritture separate | Funzione unica nel database | Un errore lascia il predefinito precedente |
| **B4** Due editor, vince l'ultimo | Riprodotto: entrambi ricevono «salvato», resta il secondo. La prima versione sopravvive nel database | Correzioni nascoste | Aziende con più gestori | Nessun controllo della versione aperta | Rifiutare una versione superata → confronto tra le due | Il secondo salvataggio mostra il conflitto |
| **B5** Uscita dal menu senza avviso | Riprodotto nel browser: la freccia chiede conferma, il menu no; il testo è perso | Lavoro da rifare | Probabile | L'editor non usa la protezione già presente in `useSettingsDraftGuard` | Usare quella protezione e coprire il tasto Indietro | Freccia, menu e Indietro chiedono conferma |
| **B6** Testo scritto durante il salvataggio perso | Riprodotto: «Prima e poi altro» torna «Prima», senza avviso. `SettingsCondizioniModello.tsx:125` | Perdita silenziosa | Con rete lenta | Al successo si azzera tutta la bozza | Azzerare solo se la bozza non è cambiata | Il testo aggiunto resta e risulta da salvare |
| **B7** Campi vuoti o non compilati | Riprodotto. Nei preventivatori edili imponibile, IVA, scadenza e `contratto.*` escono vuoti; il piano diventa «come da condizioni di pagamento concordate». In appalto, subappalto, varianti e fatture `{{…}}` resta scritto | Frasi contrattuali incomplete | 7 modelli attivi per preventivi usano campi che i moduli edili non compilano; l'effetto dipende da dove sono associati | Ogni percorso compila campi diversi | Controllo prima dell'invio → un solo elenco di campi per ambito | Nessun campo vuoto o irrisolto passa in invio |
| **B8** Promesse false nell'editor | Browser: per gli ordini «Negli ordini… I documenti già partiti non cambiano». `SettingsCondizioniModello.tsx:157`, `indiceImpostazioni.ts:109` | Il titolare crede coperto un documento che non lo è | Sempre, su tre ambiti | Lo stato è controllato solo nell'elenco | Testo condizionato all'ambito | Nessuna promessa sui tipi non collegati |
| **B9** Permessi incoerenti | `usePermissions.ts:558` apre anche a chi gestisce i prezzi; il database no | Pagina vuota o salvataggio rifiutato | 6 persone in lettura, 4 in modifica | Due regole diverse | Allinearle, dopo la decisione sui ruoli | Browser e database danno lo stesso esito |
| **B10** Archiviazione senza conferma né recupero | Riprodotto: un clic sull'archivia toglie il predefinito; nessun ripristino in pagina | Le bozze cambiano testo | Un modello d'offerta risulta già associato a un modello archiviato | Impatto non calcolato | Conferma con elenco degli usi e ripristino | Non si archivia un modello in uso senza sostituto |
| **B11** Condizioni della variante saltate | Codice, `VariationLifecycleDialog.tsx:85` | La variante nasce senza condizioni | Solo oltre 10.000 caratteri | Uscita silenziosa | Avviso e blocco dell'invio | L'utente sa che il testo non è entrato |
| **B12** Errori poco leggibili | Browser: una lettura fallita diventa «non è ancora attivo su questo database»; un salvataggio fallito mostra «Failed to fetch» | L'utente non sa cosa fare | A ogni errore | Errore tecnico esposto o confuso con l'assenza | Messaggi distinti e «Riprova» | Vuoto, senza permesso ed errore sono diversi |
| **B13** Note cancellate | Riprodotto con Salva e «Usa»: nota azzerata. `useCondizioniArchivio.ts:114` | Si perde l'origine dell'importazione | A ogni salvataggio dalla pagina | Campo non inviato | Aggiornare solo i campi cambiati | La nota resta |

### Rischi

| ID | Rischio | Certezza e passo di verifica |
|---|---|---|
| R1 | Fattura e variante possono usare per 5 minuti il predefinito precedente | Alta, dal codice: la memoria di `condizioni-documento` non viene invalidata. Da provare con due schermate |
| R2 | Il subappalto può partire prima che il modello sia caricato | Media: manca il controllo prima dell'invio. Da provare con rete lenta |
| R3 | L'accordo ristampato può elencare clausole da approvare che non corrispondono al suo testo | Alta, dal codice: `CommittenteDetail.tsx:369` |
| R4 | Cambiando azienda con una bozza aperta, la bozza potrebbe essere salvata nella nuova | Bassa: possibile dal codice, non riprodotto. Le regole del database restano il limite |
| R5 | Chi vede le condizioni vede anche i modelli dei contratti di lavoro | Confermato come regola; se sia un errore dipende dalla decisione sui ruoli |
| R6 | Cambiare tipo a un modello non crea una nuova versione | Riprodotto; storico incompleto |

### Funzioni nuove, non difetti

Ordini, manutenzione e lavoro collegati; cronologia leggibile; confronto fra versioni; ricerca; importazione da Word o PDF; scelta semplice del modello sul singolo preventivo.

## 4. Esperienza d'uso: prima e dopo

| Compito | Oggi | Proposta |
|---|---|---|
| Titolare importa | Un comando importa tutto in blocco. Entrano solo testi già nel gestionale: niente Word o PDF, nessuna AI. Mostra al massimo sei nomi e nessun testo | Selezione voce per voce, testo visibile, predefinito indicato |
| Impiegata crea due varianti | Non può duplicare un modello intero: riscrive le clausole o le prende dalla libreria. Cambiare predefinito richiede 2 clic | «Duplica modello», nome obbligatorio diverso, conferma con impatto |
| Commerciale sceglie fornitura o posa | Se i preventivatori sono distinti, zero scelte. Altrimenti serve il permesso di riscrivere, e la scelta copia il testo senza registrare la versione | «Condizioni di questo preventivo» con modello, versione e motivo della proposta |
| Responsabile controlla chi ha cambiato cosa | Non può dalla pagina, anche se il database conserva le versioni | «Cronologia»: data, persona, confronto, ripristino come nuova versione |

Il modello evidenziato in blu è quello mostrato in anteprima; la stella indica il predefinito. La differenza non è spiegata. Non ci sono ricerca e filtri, quindi nomi simili si distinguono male.

Non c'è scorrimento laterale a 1440, 820 e 390 punti. Nell'editor l'anteprima comincia però a 869 punti sul tablet e a 1.038 sul telefono: serve un comando «Vedi PDF» in alto.

### Schema della pagina

```text
Contratti e condizioni                         [Cerca modello] [Importa]
Tutti | Escono sui documenti | Solo archivio | Archiviati

PREVENTIVI
★ Serramenti con posa       Predefinito · v3     Serramenti, 2 modelli d'offerta
  Serramenti sola fornitura v1                   1 modello d'offerta
                             [Modifica] [Duplica] [Cronologia] [Archivia]
ORDINI                                           Solo archivio
```

### Schema dell'editor

```text
← Serramenti con posa          v3 · Predefinito      [Vedi PDF] [Salva v4]
Esce in: preventivatore Serramenti e 2 modelli d'offerta
Salvando: cambia i preventivi in bozza. Quelli inviati restano com'erano. *
Clausole              Testo              Documento completo d'esempio
```

\* Questa frase si può pubblicare soltanto dopo la correzione di B1.

### Testi pronti

| Dove | Testo |
|---|---|
| Sotto il titolo, tipo non collegato | «Puoi salvare il modello. Per ora il gestionale non lo inserisce automaticamente negli ordini.» |
| Pulsante | «Salva come versione 4» |
| Salvataggio riuscito | «Versione 4 salvata. La useranno i preventivi in bozza.» |
| Salvataggio fallito | «Non salvato: la connessione si è interrotta. Il testo è ancora qui. Riprova.» |
| Due editor | «Qualcun altro ha salvato la versione 4 mentre lavoravi. Confronta prima di sostituirla.» |
| Archiviazione | «Questo modello è usato da 2 modelli d'offerta. Scegli con quale sostituirlo.» |
| Prima dell'invio | «Mancano 2 dati nelle condizioni: data di inizio e penale. Completali prima di inviare.» |
| Accesso mancante | «Non puoi leggere le condizioni. Il PDF non è stato generato: chiedi l'accesso a un amministratore.» |

**Dove intervenire:** `SettingsCondizioni.tsx`, `SettingsCondizioniModello.tsx`, `CondizioniDelPreventivoCard.tsx`, con testi nelle otto lingue previste.

## 5. Prova commerciale e variabili

Azienda finta con serramenti, fotovoltaico e ristrutturazioni.

| Caso | Osservato |
|---|---|
| Sola fornitura | Testo fornitura una volta; posa e fotovoltaico zero |
| Posa | Testo posa una volta; gli altri zero |
| Fotovoltaico, testo associato | Testo fotovoltaico una volta; gli altri zero. Provato sul documento edile, non sul PDF fotovoltaico reale |
| Posa e fornitura con lo stesso preventivatore, senza associazione | Esce il predefinito, cioè la fornitura |
| 12.000 € + 22% | 2.640 € di IVA, 14.640 € totali |
| Rate 30/40/30 | 4.392, 5.856 e 4.392 € nel piano |
| Piano cambiato in 20/40/40 | 2.928, 5.856 e 5.856 €: il piano si aggiorna |
| Clausola fissa «Rate 50/50» | Esce accanto al piano 30/40/30, senza avviso |

Il passaggio completo da preventivo accettato a contratto, commessa e variante non è stato eseguito: richiede un ambiente di prova con database e firma.

### Come scegliere il modello

| Strada | A favore | Limite | Scelta |
|---|---|---|---|
| Manuale | Copre le eccezioni | Dimenticanze | Tenere come eccezione, registrata |
| Associazione al preventivatore o al modello d'offerta | Esiste già, è spiegabile | Due casi nello stesso modello richiedono due modelli | **Raccomandata** |
| Regole automatiche | Pochi clic | Conflitti difficili da capire | Rimandare |

Priorità proposta: scelta sul documento, modello d'offerta, preventivatore, predefinito. A parità di livello non si decide da soli: si chiede.

### Variabili

| Variabile | Origine | Preventivatori edili | Se manca |
|---|---|---|---|
| Cliente | Anagrafica del preventivo | Compilato, provato con privato | Vuoto |
| Cantiere | Indirizzo del cantiere | Compilato | Usa quello disponibile |
| Totale, numero, data | Preventivo | Totale compilato: 14.640,00 € | Vuoto |
| Imponibile, IVA, scadenza | Preventivo | **Vuoti** | Nessun avviso |
| Piano pagamenti | Rate del preventivo | **Frase generica**, non le rate | Frase generica |
| `contratto.*` (catasto, penale, date) | Campi del preventivo generico | **Vuoti** | Il generico blocca il PDF e dice cosa manca |
| Campo inesistente | Nessuna | Vuoto | Nessun avviso |
| Campo scritto male, con uno spazio | Nessuna | Resta visibile nel PDF | Nessun avviso |

La gestione corretta esiste già nel preventivo generico: va estesa agli altri. Società e dati incompleti in anagrafica non sono stati provati con un PDF completo.

Prova di impaginazione: 220 paragrafi, 16 pagine, nessuno perso; elenchi e accenti corretti. **Le tabelle perdono la struttura**: le celle diventano testo in fila.

**Temi per un legale, non difetti software:** tempi e penali, esclusioni di trasporto e posa, clausole da approvare a parte, coerenza fra piano e acconti, privato o società. Questo audit non valuta la validità dei testi.

## 6. I dodici collaudi

Le aziende e i documenti sono finti. «Superato» riguarda il comportamento del prodotto, non la riuscita dello script.

| Collaudo | Prerequisiti e azioni | Atteso | Osservato ed evidenza | Esito |
|---|---|---|---|---|
| Archivio vuoto | Aprire la pagina senza modelli | Guida al primo modello | Messaggio chiaro; non dice quale testo uscirà intanto (browser) | Superato, con riserva |
| Due modelli stesso ambito | Associare fornitura e posa | Solo quello scelto | Ogni testo una volta, l'altro zero (PDF) | Superato |
| Cambio predefinito fallito | Interrompere la seconda scrittura | Resta il precedente | Zero predefiniti (Postgres in memoria, migrazione vera) | **Fallito** |
| Due editor | Salvare due testi dalla stessa versione | Conflitto | Vince il secondo, due conferme (idem) | **Fallito** |
| Clausola condivisa aggiornata | Confrontare libreria e modello | Regola esplicita | Copia indipendente, non dichiarata (codice) | Non eseguito |
| V1 inviata, V2 salvata | Rigenerare dopo l'invio | V1 | Testo vecchio del modulo; con versione registrata esce V1 (PDF) | **Fallito** |
| V1 firmata, modello archiviato | Riaprire il firmato | Stesso file | Test esistenti sul congelamento superati; per il subappalto resta V1. Percorso intero non eseguito | Bloccato: manca l'ambiente di firma |
| Uscita con modifiche | Freccia, poi menu | Conferma sempre | Freccia sì, menu no; testo perso (browser) | **Fallito** |
| Ambito privo di collegamento | Aprire un modello ordini | Limite visibile | Editor afferma che esce negli ordini (browser) | **Fallito** |
| Importazione ripetuta | Importare due volte, rinominare, correggere | Nessun doppione | Seconda volta zero; rinominato o corretto viene riproposto. Gli archiviati non sono confrontati | **Fallito** |
| Sola lettura e cambio azienda | Aprire senza permesso di gestione | Niente modifiche, niente dati altrui | Comandi di scrittura assenti (browser); regole per azienda corrette (lettura del database). Cambio azienda non eseguito | Bloccato in parte |
| Testo lungo o campo mancante | 220 paragrafi, tabella, campi vuoti | Nulla perso, avviso | Testo completo; tabelle appiattite; campi vuoti senza avviso (PDF) | **Fallito** |

Prove aggiuntive nel browser: tre Ctrl+S ravvicinati producono un solo salvataggio (**superato**); testo scritto durante il salvataggio perso (**fallito**); errore di rete, testo conservato ma messaggio tecnico (**superato in parte**). Il tasto Indietro non è stato provato.

I test già presenti sono tutti superati: 238 in 22 file. Non coprono i difetti sopra.

### Test da aggiungere

- **Unitari:** campi irrisolti per ogni ambito; clausole senza titolo del subappalto, che oggi vengono scartate; variante oltre 10.000 caratteri.
- **Integrazione:** cambio predefinito in un'unica operazione; conflitto di versione; permessi per ruolo; note conservate; ambito nella cronologia.
- **Percorso completo:** bozza, email, V2 salvata, firma, archiviazione, ristampa, con impronta del testo identica; lo stesso per serramenti e fotovoltaico.

### Ambiente

| Voce | Valore |
|---|---|
| Codice analizzato | `origin/main` @ `6de07a4d04e24714ccf71ec2684ffe44fd9438ab`, copia isolata |
| Cartella di lavoro | `fix/seo-recovery-crawler` @ `e2a43e4e77`, molto indietro rispetto a main e quindi non usata come base |
| Database di produzione | Sole letture di conteggi e regole di accesso |
| Prove | Vitest, PDF reali, Postgres in memoria con la migrazione dell'archivio, Chrome con dati simulati |
| Limiti | Librerie della cartella locale, con piccole differenze di versione. Nel browser l'accesso e il database erano finti. Email, firma e funzioni pubblicate non sono state chiamate |

## 7. Piano di intervento

P0 è vuoto perché nessun documento errato consegnato, perdita avvenuta o esposizione tra aziende è confermato. Se il controllo del preventivo citato nella prima pagina trovasse un testo sbagliato, B1 diventa P0.

### Correzioni urgenti

| Priorità | Intervento | Componenti e dipendenze | Misura | Compatibilità, migrazione e recupero | Chiuso quando |
|---|---|---|---|---|---|
| P1 | 1. Fissare la versione al primo invio (B1) | Generazione PDF, invio email e firma, serramenti, fotovoltaico, moduli edili. Decisione 1 | L | Le colonne esistono. I documenti già partiti non si riscrivono: restano marcati «versione non registrata». Si disattiva la scrittura, i file restano | Il percorso completo dà la stessa impronta |
| P1 | 2. Leggere le condizioni allo stesso modo per tutti (B2, B9) | Funzione sul server, permessi. Decisione 2; insieme alla 1 | M | Funzione nuova, da provare per ruolo. Si torna alla lettura attuale | Titolare e commerciale: stesso testo |
| P1 | 3. Proteggere il salvataggio (B3, B4, B5, B6, B13) | Hook dell'archivio, editor, funzione unica nel database | M | Migrazione che aggiunge soltanto. Il vecchio salvataggio resta disponibile durante il passaggio | I collaudi falliti di salvataggio e uscita passano |
| P1 | 4. Bloccare i campi mancanti all'invio (B7, B11) | Compilazione dei campi, tutti i generatori, variante | M | Prima solo avviso, poi blocco. Il blocco si può spegnere | Nessun campo vuoto o `{{…}}` nel PDF inviato |

### Miglioramenti d'uso

| Priorità | Intervento | Dipendenze | Misura | Compatibilità e recupero | Chiuso quando |
|---|---|---|---|---|---|
| P1 | 5. Togliere le promesse false e chiarire gli errori (B8, B12) | Nessuna | S | Solo testi, reversibile | L'editor dice «solo archivio» per tre tipi |
| P2 | 6. Mostrare dove è usato; conferma e ripristino (B10) | 3 | M | Nessuna modifica ai dati | L'archiviazione mostra gli usi |
| P2 | 7. Cronologia e confronto | 3 | M | Usa le versioni già salvate; aggiunge l'ambito | Il responsabile vede chi, quando e cosa |
| P2 | 8. Duplica, ricerca, anteprima raggiungibile sul telefono | Nessuna | M | Reversibile | Due varianti senza riscrivere |
| P2 | 9. Importazione con selezione e testo visibile | 3 | M | Gli originali non cambiano | Ripetizione senza doppioni |

### Nuove integrazioni

| Priorità | Intervento | Dipendenze | Misura | Compatibilità e recupero | Chiuso quando |
|---|---|---|---|---|---|
| P2 | 10. Ordini e richieste d'offerta | 1, 4 e decisione 3 | M | Il testo attuale resta il ripiego | Il testo di prova esce una sola volta |
| P2 | 11. Fatture dall'editor diretto | 4 | S | Clausole deselezionabili | Stesso esito dai due ingressi |
| P3 | 12. Manutenzione e lavoro | Documento e regole di riservatezza | L | Permesso separato per il personale | Generazione, copia, firma e ristampa provate |
| P3 | 13. Word e PDF | 9 | L | Sempre bozza da rivedere | Perdite mostrate prima di importare |

Non serve una riscrittura: regola, versioni e associazioni ci sono. Mancano la registrazione all'invio e la lettura uniforme.

## 8. Metriche

| Metrica | Numeratore / denominatore | Dati di oggi |
|---|---|---|
| Documenti con versione registrata | Inviati con versione / inviati con condizioni dell'archivio | Numeratore zero sui preventivi; denominatore non ricostruibile con certezza |
| Coerenza tra invio e firma | Coppie con testo identico / coppie con entrambi i file | Da registrare |
| Accesso uniforme | Chi prepara preventivi e può usare le condizioni / chi prepara preventivi | 4 su 25 nelle aziende con archivio |
| Ambiti operativi | Ambiti collegati / ambiti mostrati | 5 su 8, collegati anche solo in parte |
| Aziende con predefinito preventivi | Con predefinito / con archivio attivo sui preventivi | 2 su 5; le altre usano associazioni o nessuna |
| Conflitti intercettati | Rifiutati / tentativi da versione superata | Da registrare |
| Invii con dati mancanti fermati | Fermati / tentativi con campi irrisolti | Da registrare |

Non indico tempi risparmiati: non esiste una misura di partenza.

## 9. Le prime tre attività

1. **Fissare la versione al primo invio e leggerla uguale per tutti** (interventi 1 e 2). Chiude con lo stesso testo in bozza, email, firma e ristampa, provato da titolare e commerciale, dopo aver salvato V2.
2. **Proteggere il salvataggio** (intervento 3). Chiude quando un errore lascia il predefinito precedente, il secondo editor vede il conflitto e nessuna uscita perde testo.
3. **Dire la verità nella pagina e fermare i campi vuoti** (interventi 5 e 4). Chiude quando l'editor degli ordini dichiara «solo archivio» e un preventivo con la penale mancante non parte.

## Seguito: cosa è stato fatto (22/12/2026)

- **Campi del contratto** (`{{contratto.…}}`): si inseriscono dall'editor; in un testo incollato i punti «____», «……», «[importo]» vengono trovati e trasformati; i valori stanno sul documento (`contratto_valori`), quindi cambiano da appartamento ad appartamento. Un campo vuoto esce come riga da riempire e ferma l'invio in firma.
- **Versione fissata** quando il preventivo parte (trigger), e «Usa la versione di oggi» per cambiarla.
- **Salvataggio** in una transazione sola con la versione attesa; conflitto tra due persone visibile; bozza recuperabile; cronologia con ripristino.
- **Pagina**: ricerca, usi, duplica, archiviati con ripristino, conferme, PDF su telefono.
- **Editor**: due copie di `prosemirror-model` nel pacchetto facevano fallire Invio e incolla (`dedupe` in `vite.config.ts`).

Migrazione: `20291226190000_condizioni_campi_versione_salvataggio`. Va applicata **prima** del push del frontend: senza la colonna `contratto_valori` il salvataggio dei preventivatori fallisce.

### Secondo giro (22/12/2026)

- **Nessun campo è obbligatorio**: vuoto esce come riga da riempire. Si ferma solo una data o un numero scritto male.
- **Dati già noti**: indirizzo, comune, provincia e CAP del cantiere arrivano dal preventivo; mai la via del cantiere col comune del cliente.
- **Contratto da usare** nel singolo preventivo, senza il permesso di riscrivere le condizioni.
- **Dividi in articoli** nell'editor: testo e PDF non cambiano. Il riquadro del PDF si nasconde.
- **Collegati** `acquisto` (in coda a ordini e richieste al fornitore, col modello predefinito), `manutenzione` (scheda impianto) e `lavoro` (scheda della persona). Gli ultimi due si scaricano: non si salvano e non si mandano in firma.
- `condizioni_per_documento`: ogni ambito lo legge chi fa quel documento; i modelli di lavoro solo chi modifica il personale o vede l'archivio.

I testi non sono stati verificati da un legale.
