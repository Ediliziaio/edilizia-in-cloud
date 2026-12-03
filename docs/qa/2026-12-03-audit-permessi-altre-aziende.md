# Verifica dei blocchi condivisi fra aziende — 3 dicembre 2026

## Ambito e baseline

Analizzati i log condivisi PostgREST/PostgreSQL fra le 09:58:33 e le 10:34 italiane, lo schema e le autorizzazioni effettive. Il catalogo contiene 58 aziende, 19 attive: questo inventario non equivale a un collaudo completo dell'interfaccia di tutte le aziende. Nessun aggiornamento diretto a utenti, ruoli, permessi, documenti o movimenti aziendali. Gli aggiornamenti del software e della relativa cronologia sono separati dai dati operativi.

La finestra comprendeva 22 dinieghi nel conteggio delle conversazioni, 22 nel trigger di importazione email e quattro letture di una colonna inesistente nello storico chiamate. I conteggi sono eventi, non aziende o utenti distinti. Le correzioni precedenti di fatture e pagamenti restano applicate e generali, senza eccezioni specifiche per Vulcano.

## Correzioni

### Conversazioni: contatore, elenco e dettaglio

I cloni INVOKER interrogavano una vista volutamente revocata ai client e, indirettamente, un predicato OAuth anch'esso riservato. La migrazione 20290808160000 incorpora le query native revisionate nei soli tre cloni INVOKER. Restano applicate le RLS e le autorizzazioni delle tabelle sorgenti; vista, predicato, ingressi pubblici e implementazioni privilegiate mantengono le ACL esistenti. Firme, volatilità e impostazioni dei piani sono conservate.

La risposta a una mail OAuth privata non ottiene una concessione implicita attraverso un messaggio in uscita invisibile al lettore. I test coprono questo vincolo, messaggi multicanale, ultima lettura, ruoli esclusi, aziende estranee e implementazioni con identificativi diversi.

Verifiche live solo di lettura con un profilo non amministratore di un'altra azienda configurata: contatore eseguito senza errore, elenco con 26 conversazioni visibili, dettaglio sulla propria anagrafica eseguito senza errore. Un dettaglio con anagrafica non visibile resta correttamente negato. Non è stato modificato lo stato letto/non letto e non sono stati inviati messaggi.

### Email e richieste di offerta

Il trigger DEFINER rientrava nella RPC pubblica INVOKER e veniva respinto dal controllo delle risorse durante l'importazione interna. La migrazione 20290808170000 instrada soltanto l'INSERT su email_inbox del writer interno verificato all'implementazione privata esistente. Le chiamate ordinarie conservano il percorso pubblico. Non viene introdotta un'esenzione generale per i trigger.

La stessa revisione corregge join legacy che, con riferimenti incoerenti, potevano associare fornitori o richieste di aziende diverse. Il caso è riprodotto con dati sintetici; tutti i collegamenti ora richiedono la stessa azienda. Le implementazioni sono individuate dal registro nativo del database, senza dipendere dagli OID di produzione. Non sono state rielaborate email reali.

La prima ricostruzione completa in CI ha individuato una divergenza storica: il corpo della funzione creato dalla migrazione 20280116000001 non contiene le sei righe della guardia aziendale presenti online. La migrazione preliminare 20290808165900 riconosce esclusivamente quel corpo originale e ripristina la guardia, verificando che il risultato sia identico alla versione protetta. Sul catalogo già corretto è un'operazione senza modifiche. La migrazione 20290808170000 già applicata e la sua cronologia restano intatte. I test coprono entrambi i corpi, identificativi differenti, riesecuzione e dinieghi tra aziende.

### Storico delle chiamate

La scheda cliente chiedeva call_logs.duration_seconds, mentre la colonna effettiva è duration_sec. La query usa ora l'alias duration_seconds:duration_sec, conservando il formato atteso dalla timeline e i valori zero/null. Nessuna modifica allo schema o alle autorizzazioni delle chiamate.

### Salvataggio delle fatture emesse

Una nuova segnalazione ha identificato otto PATCH respinte su una fattura emessa correggibile, durante la finestra 10:48–10:56 UTC. Il trigger DEFINER documenti_fiscali_proteggi_emessi chiamava il dispatcher INVOKER documento_fattura_mai_uscita con un argomento composito: il factory non ne ricavava l'azienda e rifiutava il contesto interno. Il catalogo native e la cronologia confermano la regressione introdotta dalla trasformazione del 2 dicembre.

La migrazione 20290808180000 cambia esclusivamente la chiamata sul record OLD reale del trigger, indirizzandola al predicato privato nativo già esistente. RLS dell'UPDATE, formula fiscale, ACL, firme, proprietari, impostazioni e binding del trigger restano invariati. Nessun aggiornamento di prova della fattura reale: la sua correggibilità è stata verificata soltanto in lettura; i salvataggi prima/dopo sono eseguiti su dati sintetici.

Il primo tentativo di applicazione è stato annullato prima di modificare sorgenti: il registro live conserva il tipo composito senza schema, non risolvibile dall'adattatore metadata con search_path vuoto. La migrazione riconosce ora soltanto le quattro qualificazioni equivalenti di questa firma e valida registro univoco, deleghe guard/RLS/raw coerenti, metadati e corpo nativo. Il registro e l'adattatore globale non cambiano. Nel replay con predicato già diretto DEFINER è una verifica senza modifiche.

Diciannove prove riproducono il diniego originale e il salvataggio corretto, mantenendo i blocchi su numero/data, SDI, incassi, email anche private e note di credito. Coperti inoltre bozza, personale non amministratore, azienda configurata, azienda estranea, assenza del diritto di scrittura, ACL private, sorgenti inattese e idempotenza. Revisione indipendente: stesse 19 prove nuovamente verdi, più 47 regressioni fiscali/UI distinte; due prove live preesistenti restano saltate e non sono conteggiate come successi.

## Verifiche e integrità

- Fixture con vista conversazioni nativa completa e sorgenti dei tre ingressi; regole commerciali native, identità e altre policy sintetiche. Non sostituisce un collaudo completo di ogni configurazione aziendale.
- Riproduzione dei dinieghi originali prima delle migrazioni e successi dopo; verifiche su aziende estranee, risorse private, chiamanti anonimi e writer interni.
- Trigger email provato anche in un secondo database con identificativi diversi; idempotenza delle migrazioni e rifiuto di sorgenti inattese verificati.
- Test dell'alias chiamate contro il contratto delle colonne effettive, compresi zero/null e dinieghi di accesso.
- Corpi e cronologia applicati online confrontati con i file del repository; nessun nuovo grant e nessuna conversione degli ingressi a SECURITY DEFINER.

Gli esiti numerici finali e la CI sono registrati negli artefatti di rilascio, per evitare di confondere i test focalizzati con il replay complessivo. I metadati delle migrazioni e le copie delle definizioni precedenti sono conservati per un eventuale ripristino compensativo; non cancellare la cronologia già applicata.

La suite PostgreSQL nativa precedente ha superato 751 prove, con una prova preesistente saltata. Dopo l'allineamento storico, le sei suite focalizzate superano 59 prove. Il controllo TypeScript mirato ai due nuovi file e alle loro dipendenze è passato; il controllo completo e la ricostruzione di tutte le migrazioni restano obbligatori nella CI del rilascio. Non sono stati abbassati controlli, soglie o baseline per superare la pubblicazione.

## Segnali distinti e limiti

- I timeout di caricamento sono coordinati con la sessione che gestisce commesse, marginalità e storage; questa modifica non riscrive le sue routine.
- Osservato un riavvio del database alle 10:20:37 UTC. Nei log esaminati non è stata stabilita la causa; questa sessione non ha richiesto riavvii o cambi di risorse/configurazione. Sospese ulteriori prove di carico in produzione. Il fatto non viene attribuito a una migrazione senza evidenze.
- Rilevati 15 errori Realtime sul filtro company_id. La colonna esiste nelle 28 tabelle frontend censite e authenticated ha il privilegio sulla colonna. Alcune sottoscrizioni puntano a tabelle deliberatamente fuori pubblicazione; l'origine precisa dei 15 eventi non è ancora attribuita. Nessun ampliamento della pubblicazione o dei grant per nascondere l'errore.
- Le segnalazioni di collisione fiscale e i vincoli contro invii duplicati non sono stati disattivati: un errore nei log non prova da solo un difetto del controllo.
- Il percorso del cestino documento_elimina_bozza rimane separato dal salvataggio e presenta una dipendenza INVOKER da una tabella privata da correggere con un contratto dedicato. Altri conflitti transitivi sono stati individuati nelle famiglie Campo, contratti e assert del controllo di gestione; non vengono dichiarati risolti da questa migrazione fiscale.
- Non viene dichiarata assenza totale di bug o collaudo completo di tutte le aziende. Restano da verificare separatamente tutte le possibili combinazioni di moduli, ruoli e provider esterni.
