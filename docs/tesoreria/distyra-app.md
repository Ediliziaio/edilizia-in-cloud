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
- Alcune banche non mandano alcun riferimento (`id` ed `entry_reference` nulli, previsto dalla specifica Distyra). Il movimento si riconosce allora da un'impronta di giorno, importo, valuta, causale e controparte, più un numero progressivo per i gemelli dello stesso giorno (`improntaMovimento`). `transaction_id` non si usa mai come chiave: cambia da una lettura all'altra. Quelli non ancora contabilizzati aspettano. Se la banca cambia riferimento o causale, il movimento si aggiorna sul posto quando quello salvato non torna più, e quello nuovo ha stesso conto, importo, valuta e verso entro 3 giorni (`_shared/distyraRiemessi.ts`). Se quello salvato era già contabilizzato serve anche la stessa controparte o la stessa causale: in caso di dubbio entra come nuovo, perché due movimenti veri non vanno mai uniti.

## Consumo degli arricchimenti

Distyra offre 10.000 transazioni arricchite al mese e conta ogni riga restituita arricchita, anche se lo era già.

- Lo scarico manda sempre `enrich=false`, anche sulle pagine con `continuation`. Se il parametro manca decide l'impostazione del portale: a dicembre 2026 i giri automatici hanno così riletto 5.049 righe per 159 movimenti nuovi.
- Dopo lo scarico `_shared/distyraArricchimento.ts` manda a `POST /v1/enrich/batch` solo i movimenti contabilizzati degli ultimi 90 giorni che non hanno mai avuto un esito. Una voce senza esito si riprova una volta, dopo un giorno.
- `distyra_arricchimenti` tiene un lotto per riga: il suo `id` è l'`Idempotency-Key`, `conteggiati` il consumo. Distyra non espone il consumo via API: il conto del mese è `distyra_consumo_mese()`, e si corregge con una riga `rettifica`.
- Al 70% arriva un'email al titolare. A quota finita l'arricchimento si ferma da solo, perché quella chiamata passerebbe al saldo prepagato anche con «Use my balance» spento. I movimenti continuano ad arrivare.
- `distyra_completa_al` è il giorno dell'ultima lettura completa, non dell'ultimo movimento. Avanza solo se la lettura è finita e non troncata; quella dopo riparte da 7 giorni prima.
- `bank_sync_logs` registra `movimenti_scaricati`, `movimenti_nuovi` e `movimenti_arricchiti`.
- Rilascio: prima la migrazione `20300126090000_distyra_arricchimento_una_volta`, con la rettifica aggiornata al numero letto nel portale, poi la funzione.
