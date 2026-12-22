# Consenso bancario da app installata

## Rilascio

1. Integrare le modifiche con main e verificare lo schema in staging. Applicare la migrazione 20291214123000_distyra_rinnovo.sql prima di aggiornare bank-distyra. Verificare che distyra_renewals e distyra_renew siano riservate al service role.
2. Distribuire la funzione e il frontend. Per Capacitor aggiornare anche i bundle iOS e Android. Il sito pubblicato da solo non aggiorna i file incorporati nelle app native.
3. Lasciare DISTYRA_DIRECT_RENEWAL non impostata fino all'approvazione della schermata v1 nel portale Connect. I collegamenti ordinari e il rinnovo tramite lista usano il percorso ospitato.
4. Dopo l'approvazione verificare con banca di test il dominio HTTPS restituito dal provider. Impostare DISTYRA_DIRECT_RENEWAL=v1 lato server per il rinnovo diretto. Verificare scadenza e validità dell'approvazione nel portale. Per disattivare il percorso diretto rimuovere la variabile. Non registrare URL di autorizzazione, credenziali o IBAN.

## Prove su dispositivo

- Android e iOS con build Capacitor, PWA installata e scheda web. Verificare uscita dall'app, completamento nella banca di test, rientro con URL e riapertura manuale senza URL. In PWA verificare la destinazione effettiva del link esterno sul sistema in uso.
- Simulare annullamento, doppio tocco, ritorno senza consenso, perdita della sessione e ritorno su un'altra azienda. In assenza della sessione usare Verifica collegamento nella società di origine.
- Confermare che solo un consenso attivo genera la lettura dei conti. Nel rinnovo controllare identità stabile, conservazione dello storico e selezione dei conti. Se manca una chiave affidabile chiedere assistenza.
- Un tentativo pending non equivale a un consenso attivo. Se il provider conferma di non aver ricevuto il codice, il tentativo non è recuperabile. Prima di chiedere un nuovo accesso su Banco BPM business attendere indicazioni sul percorso corretto dal provider.
- Alcune banche non mandano alcun riferimento (`id` ed `entry_reference` nulli, previsto dalla specifica Distyra). Il movimento si riconosce allora da un'impronta di giorno, importo, valuta, causale e controparte, più un numero progressivo per i gemelli dello stesso giorno (`improntaMovimento`). `transaction_id` non si usa mai come chiave: cambia da una lettura all'altra. Quelli non ancora contabilizzati aspettano. Limite: se la banca riscrive la causale di un movimento già importato, o gli assegna un riferimento in seguito, il movimento può entrare due volte.
