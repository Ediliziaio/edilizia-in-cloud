# Revisione indipendente della preparazione con AI locale

28 novembre 2026 · Copia della gara di Castelcovati

**Il collaudo raggiunge `waiting_review` dopo l’interruzione e la ripresa.** Ho confrontato le risposte originali di Ollama, gli stati del coordinatore e i sette file del fascicolo. Il preparatore conserva l’analisi già completata e i tre moduli. Il modello ha prodotto anche una citazione inesatta, riconosciuta e bloccata dalla verifica sulla fonte.

## Traccia delle due esecuzioni

| Verifica | Esito osservato |
| --- | --- |
| Arresto del processo durante l’analisi | Nella prima preparazione il worker è stato terminato con SIGKILL. La ripresa è avvenuta 30,8 secondi dopo con lo stesso identificativo del coordinatore. |
| Aggiornamento della versione | Dopo le correzioni, l’avvio ordinario ha creato una nuova preparazione sulla stessa partecipazione. Il primo risultato è rimasto nello storico. |
| Inferenza finale | Una richiesta a Ollama su loopback, modello `qwen3.5:4b`, 3.341 token di ingresso e 1.376 di uscita, termine `stop`. Il worker ha elaborato la risposta originale. L’osservatore ne ha registrato una copia. |
| Annullamento via API | L’analisi e il riconoscimento dei moduli erano salvati. La preparazione dei campi doveva ancora iniziare. L’API ha registrato lo stato `cancelled`. |
| Ripresa e riuso | Lo stesso coordinatore è arrivato a `waiting_review`. L’intera riga dell’analisi è identica prima e dopo la ripresa, inclusi risultato e consumo. I tre contratti dei moduli hanno mantenuto gli stessi identificativi e fonti. |
| Materiale per l’ufficio gare | Sette fasi salvate. Tre moduli con 13 proposte di campo e 128 punti da verificare. L’inventario DGUE riporta un lotto, 29 criteri e 186 domande. |

La partecipazione di prova è `a5755b54-7bf7-4f4e-946f-d24a985c98e0`. I coordinatori dei due cicli sono `29f199d0-1e40-4ef1-9b40-850c2df65003` e `3dccf941-e18c-4653-84f2-eb56f8cfd354`. Il figlio finale è `d894a7a5-b4de-49ac-8aa3-abd0f63f17c5`. La percentuale 100 indica il completamento dei sette passaggi automatici. Le proposte richiedono revisione.

## Riscontro sugli originali

Ho verificato le sette impronte SHA-256 confrontando i file fisici con l’inventario della copia. Una seconda lettura locale dei sei file diversi dall’XML ha restituito 230 segmenti. Ho confrontato ogni citazione finale con il testo, la pagina o la sezione del documento identificato.

| Elemento finale | Riscontro |
| --- | --- |
| Contributo ANAC di 33 euro | La frase coincide con il disciplinare a pagina 14. Il modello lo ha proposto tra i requisiti. |
| Domanda con sottoscrizione digitale | La seconda proposta di requisito concatena testo che non compare come estratto continuo nella pagina. La citazione resta da verificare e il comando di importazione è disabilitato. |
| Presentazione tramite piattaforma | La frase coincide con il disciplinare a pagina 14. Data e ora sono vuote. |
| Consegna della relazione | Il passaggio coincide con il paragrafo 143 del modulo domanda e riguarda l’ipotesi di aggiudicazione. Nel risultato appare come termine interno, privo di data e ora applicabili. |
| Documenti richiesti | L’ultima risposta propone tre documenti. La verifica li ha spostati fra le note per la mancanza di riscontro puntuale su firma od obbligo. I tre moduli originali sono disponibili nel fascicolo. |

L’analisi operativa usa una selezione dei passaggi. Il confronto indipendente conferma tre estratti su quattro nelle posizioni indicate. Le date mancanti, l’inquadramento del termine successivo e l’obbligo di firma restano punti di lavoro per il revisore.

## Correzioni verificate

**Motore AI.** Ho riprodotto il rifiuto iniziale di un JSON valido racchiuso in un unico blocco Markdown. La correzione dedicata a Ollama accetta quel formato e continua a rifiutare testo di contorno, blocchi multipli, JSON incompleto e dati incompatibili con lo schema. Ho riaperto la verifica quando “operatori economici” faceva classificare il contributo ANAC come documento della busta economica e quando l’intestazione del modulo art. 102 veniva usata per attestare la firma. Sulla stessa risposta registrata le nuove regole conservano il documento con firma espressa e spostano fra le note le due proposte senza riscontro. Il risultato della successiva inferenza reale è riportato nella tabella precedente.

Le regressioni comprendono una domanda DGUE seguita dalle caselle sì/no, un impegno da dichiarare oggi riferito a un evento futuro, nonché una facoltà e un dovere presenti nello stesso periodo. I segnali linguistici rimangono selettivi. La revisione della pertinenza di ogni proposta spetta all’ufficio gare.

**Lettore Word.** Il DOCX integrativo contiene 23 immagini. La revisione 2 restituiva 471 caratteri in 11 segmenti e lo presentava come interamente letto. Con LibreOffice e Apple Vision ho ottenuto indipendentemente quattro segmenti su due pagine, 4.784 caratteri complessivi e 3.216 caratteri OCR. L’estrazione mantiene la fonte originale e distingue il testo selezionabile dalla trascrizione visiva. Le pagine si riferiscono al PDF temporaneo renderizzato. L’avviso di verifica visiva rimane attivo. Fra gli errori osservati c’è il punto 4 trascritto come 11.

Ho riprodotto anche il guasto di Poppler successivo a una conversione Word riuscita. La correzione conserva i paragrafi XML disponibili, salva direttamente la copertura parziale e richiede il controllo visivo anche in assenza di testo. La ripresa sostituisce i paragrafi provvisori con le pagine recuperate. I comandi di conversione e OCR hanno tempi massimi e ricevono un ambiente limitato ai percorsi e alle impostazioni locali di lingua.

**Riuso di cache e checkpoint.** Con il coordinatore precedente, la ripresa di un caso costruito in memoria raggiungeva la revisione riutilizzando un’analisi basata sul lettore 2. Con il coordinatore corretto, lo stesso caso conserva il genitore e sostituisce il figlio obsoleto. La versione 3 del lettore e la versione 16 dell’analisi partecipano al controllo di riuso. Anche il checkpoint dei segmenti include la versione dell’analisi. Le prove distinguono un vecchio checkpoint da uno corrente già utilizzabile.

Ho verificato separatamente una preparazione storica conclusa senza impronta. L’avvio usa una seconda ricevuta per il nuovo tentativo. Ho simulato la perdita della risposta al primo aggiornamento, poi un cambio della cache e il completamento. Ripetendo la richiesta originale si ottiene lo stesso successore, con una sola chiave di aggiornamento. Il primo tentativo e la ripetizione interna usano lo stesso token della lease. Un rifiuto di autorizzazione, all’avvio o durante l’aggiornamento, termina con 403. Un risultato corrente viene restituito con una sola richiesta. Questi quattro casi usano un servizio in memoria. La copia del collaudo con Ollama aveva già un’impronta.

## Verifiche indipendenti e perimetro

Ho eseguito 38 test mirati su inferenza, estrazione, impronte e coordinamento, più cinque test sui segmenti e sui checkpoint. Tutti superati, nessun test saltato. La prova autonoma di aggiornamento della cache è passata dal fallimento iniziale al riuso corretto. I test usano dati in memoria e il lettore macOS reale. Le tracce dell’inferenza reale provengono dal worker di collaudo. Il revisore non ha avviato una seconda inferenza né modificato il database.

Il confronto byte per byte degli inventari protetti prima e dopo le prove dà lo stesso SHA-256, `91af55d1d5210cc5c54ea50dffdedd3a109cf4000fcec053c5ce168abbe32aab`. Comprende i 21 documenti e i 15 requisiti registrati sull’originale, il DGUE a revisione 5 e le schede aziendali controllate. L’impronta del file di Commesse coincide con quella iniziale. Il controllo finale riporta zero elaborazioni AI e zero preparazioni attive sulla copia. Il collaudo si è concluso prima di firma e presentazione.
