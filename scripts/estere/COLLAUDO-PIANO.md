# Piano dei conti e bonifici nel pilota locale

Sul clone temporaneo applicare conti-azienda.sql prima di chiusura-demo.sql. Aggiungere riparto-banca.sql. Il test chiusura-demo.mjs usa Chromium e WebKit con due amministratori e richiede TEST-150, bonifici-demo.sql e cambi-demo.sql. I conti FX sono esempi separati dai bonifici della fattura.

Il fascicolo salva gli identificativi di cinque conti dell’azienda. Una versione impedisce la sovrascrittura contemporanea. La registrazione ricontrolla natura, disponibilità e azienda. Le operazioni restano limitate alla demo. Verificare con prova-piano-azienda.sql e verifica-chiusura-demo.sql.

## Bonifico condiviso

La funzione estere_riparto_banca riceve il movimento e restituisce una proposta. Usare il risultato invariato come secondo parametro per la conferma. La funzione ricalcola le quote e rifiuta una proposta diversa. La causale strutturata è nel campo reference con numeri separati da punto e virgola. Si richiedono un solo fornitore e al massimo una rata aperta per documento. Un pagamento parziale è ammesso su documento singolo. Per più documenti la somma dei residui deve coincidere con il bonifico.

prova-banca-cumulativa.sql usa i due operatori con il ruolo authenticated e annulla i dati a fine test. Per la prova in interfaccia usare bonifico-cumulativo.mjs dopo aver predisposto i movimenti nel clone. Non sono previste elaborazioni bancarie esterne.

## Causali libere

Nel clone locale applicare causale.sql prima di riparto-banca.sql. Usare prova-causale.sql per i 18 casi di lettura. Per i due browser caricare fixture-causale.sql su una demo pulita e avviare causale.mjs. Nessuna chiamata bancaria esterna.

La ricerca esamina riferimento e descrizione e confronta i codici con quelli del fornitore della stessa azienda. Conserva gli zeri iniziali. Tollera separatori diversi e riferimenti ripetuti. Per i numeri puri in descrizione cerca un indicatore come FT o fattura. Verificare sempre le quote prima della conferma. La conferma confronta di nuovo riferimento, descrizione, conto, movimento, fatture e residui.

Il collaudo usa un acconto da 100 euro e un saldo da 900 euro diviso tra due documenti. Gli altri quattro bonifici rimangono aperti per storno, riferimento mancante, numero troppo lungo o collisione tra F800 e F-800. Gli stati HTTP 400 previsti su queste anteprime sono rifiuti applicativi.

I testi con numeri estranei possono richiedere verifica manuale anche quando contengono una fattura valida. Le causali ambigue non autorizzano la scelta automatica in base al solo importo. Rimangono necessari il nome del fornitore corrispondente e un addebito in euro. La vista comprende gli ultimi 100 bonifici aperti.

## Ripetere la chiusura di TEST-150

Solo sulla replica temporanea isolata di Demo Azienda 2 con i due operatori di prova. Dopo il ripristino completo e il caricamento del pilota, eseguire verifica-permessi.sql. Caricare fascicolo-demo.sql e provider-demo.sql prima della chiusura. Senza la RPC estere_provider_demo il ritorno simulato restituisce PGRST202.

1. Eseguire guida-ubl.mjs su un lotto vuoto e controllare che le due sessioni aprano la stessa bozza.
2. Inserire una sola volta bonifici-demo.sql e cambi-demo.sql.
3. Eseguire chiusura-demo.mjs e poi verifica-chiusura-demo.sql. Il secondo esegue le prove negative in transazione con rollback.
4. Verificare una ricevuta da 1.000 EUR, due allegati, una bozza senza debito aggiuntivo, un solo ritorno simulato e due abbinamenti da 400 e 600 EUR. I due esempi di cambio generano scritture separate.
