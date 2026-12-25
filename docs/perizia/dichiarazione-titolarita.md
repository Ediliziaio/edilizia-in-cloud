# Bozze delle dichiarazioni di titolarità

**Bozze, non testi definitivi.** Le ho scritte perché il contenuto tecnico sia
già giusto e completo: nomi, numeri, date e identità sono misurati sul
repository e verificabili. La forma giuridica — intestazione, riferimenti di
legge, autentica della firma, data certa — la decide il commercialista o il
legale. Dove serve un dato che non è nel codice ho lasciato `⟨…⟩`.

Dove nascono i numeri: `docs/provenienza-del-codice.md` (identità e storia),
`THIRD_PARTY_NOTICES.md` e `docs/sbom.json` (componenti di terzi),
`docs/perizia/sforzo-di-sviluppo.md` (dimensione e sforzo).

---

## A. Dichiarazione di paternità e titolarità

> Il sottoscritto **Andriciuc Florin Ovidiu**, nato a ⟨luogo⟩ il ⟨data⟩, codice fiscale
> **NDRFRN97D10Z129M**, residente in ⟨indirizzo⟩, consapevole delle responsabilità
> penali per le dichiarazioni mendaci,
>
> **dichiara**
>
> 1. di essere l'**unico autore** del programma per elaboratore denominato
>    **«Edilizia in Cloud»**, applicazione gestionale in cloud per imprese
>    edili, nella versione **2026.1.0** identificata dal commit Git
>    `0d3b7051bf7d68957c08d69e3070cca32c6168f1` del repository
>    `edilizia-in-cloud`, contrassegnata dall'etichetta `deposito-2026.1.0`, il
>    cui contenuto è attestato dall'archivio e dal manifesto di hash SHA-256
>    allegati e identificato dalle seguenti impronte informatiche:
>    archivio `edilizia-in-cloud-2026.1.0-0d3b7051b.tar.gz`, 27.976 file,
>    SHA-256 `db991ff60700601583eaabb289848746eca1f73f39d791e373eb9abadc3cf5cd`;
>    manifesto `MANIFEST-SHA256.txt`, SHA-256
>    `2d99e47c134970c05cc39238d3c765b9f2b5b0068ee42c186b522d05a7b98768`;
> 2. che lo sviluppo si è svolto dal **6 febbraio 2026** al **9 dicembre 2026**,
>    con **16.947 revisioni** registrate nel sistema di controllo di versione
>    Git, distribuite su **281 giornate di lavoro**; la cronologia riporta
>    un'unica revisione anteriore a tale periodo, recante la data del
>    1° gennaio 2025, che corrisponde al **modello iniziale della piattaforma di
>    sviluppo** utilizzata per creare il repository e non a un'opera del
>    sottoscritto né di terzi;
> 3. che il programma è stato concepito, diretto, verificato e integrato dal
>    sottoscritto in ogni sua parte, **senza alcun apporto creativo di terzi**;
> 4. che la cronologia Git del repository riporta **diciannove identità di
>    autore**, delle quali **quindici appartengono al sottoscritto** e quattro
>    corrispondono a strumenti di generazione del codice (punto B). Le quindici
>    identità sono elencate nell'allegato ⟨n⟩ e derivano dall'uso di indirizzi
>    di posta elettronica propri (`flo.andriciuc@gmail.com`,
>    `f.andriciuc@overthemol.com`, `info@edilizia.io`) e di indirizzi generati
>    automaticamente dal
>    programma Git a partire dal nome delle macchine utilizzate, quando il
>    parametro `user.email` non era stato impostato. In particolare il nome
>    «Florin Ai» che compare in alcune revisioni **non identifica un soggetto
>    diverso dal sottoscritto né un sistema automatico**, ma una configurazione
>    locale del programma Git sulle postazioni del sottoscritto. Alla radice del
>    repository è presente il file `.mailmap`, con il quale il sottoscritto
>    dichiara nel repository stesso la corrispondenza fra le quattordici
>    identità e la propria: per effetto di tale file i comandi di consultazione
>    della cronologia attribuiscono al sottoscritto **10.252 revisioni sotto
>    un'unica identità**, senza che la cronologia sia stata modificata; alla
>    versione depositata il comando `git shortlog -sne deposito-2026.1.0`
>    restituisce **cinque soli autori**: il sottoscritto con 10.252 revisioni e
>    i tre strumenti con 6.346, 252 e 98;
> 5. che nel repository, negli indirizzi di posta elettronica, nel profilo della
>    piattaforma GitHub e nelle firme degli articoli pubblicati sul sito del
>    programma il sottoscritto compare come **«Florin Andriciuc»**, ossia col
>    proprio cognome e primo nome senza il secondo nome, e che **tale forma
>    identifica il sottoscritto medesimo**;
> 6. che il programma **non è stato creato nell'esecuzione di mansioni derivanti
>    da un rapporto di lavoro subordinato, né in esecuzione di un contratto
>    d'opera o di appalto** conferito da terzi, e che pertanto non si applica
>    l'articolo 12-bis della legge 22 aprile 1941 n. 633; in particolare
>    l'indirizzo di posta elettronica `f.andriciuc@overthemol.com`, che compare
>    in 3.566 revisioni della cronologia Git, era unicamente l'indirizzo con cui
>    risultavano configurati il programma Git e l'account della piattaforma
>    GitHub utilizzati dal sottoscritto, e **non indica che l'opera sia stata
>    realizzata nell'ambito dell'attività di ⟨denominazione esatta⟩ né per conto
>    di essa**, trattandosi di **società cessata**, il cui indirizzo di posta era
>    rimasto in uso al sottoscritto per mera continuità; ⟨allegare la visura
>    storica con la data di cessazione; se la cessazione è successiva al
>    6 febbraio 2026, aggiungere la dichiarazione liberatoria o, in mancanza di
>    un soggetto che possa rilasciarla, la visura di cancellazione⟩. Il distacco
>    tecnico di tale indirizzo è descritto in `docs/distacco-overthemol.md`;
> 7. che non esistono e non sono mai esistiti rapporti di lavoro, di appalto, di
>    collaborazione o di consulenza aventi per oggetto la scrittura di parti del
>    programma, e che pertanto **non vi sono diritti di terzi da acquisire**;
> 8. di essere titolare esclusivo di tutti i diritti di utilizzazione economica
>    sul programma, ai sensi degli articoli 12-bis e 64-bis e seguenti della legge
>    22 aprile 1941 n. 633.

**Allegato da accludere**: l'elenco delle quattordici identità con il numero di
revisioni di ciascuna, riportato in `docs/provenienza-del-codice.md`. Si
rigenera con `git shortlog -sne origin/main`, e **il perito lo rifarà**: per
questo l'elenco va allegato per intero e non riassunto.

---

## B. Dichiarazione sull'uso di strumenti di generazione del codice

> Il sottoscritto dichiara che nello sviluppo sono stati utilizzati, come
> strumenti di lavoro diretti dal sottoscritto, i seguenti assistenti di
> generazione del codice:
>
> | Strumento | Periodo | Revisioni |
> |---|---|---:|
> | Lovable (già gpt-engineer-app) | 06/02/2026 – 15/03/2026 | 6.346 |
> | OpenAI Codex | da aprile 2026 | 98 |
> | Anthropic Claude | da settembre 2026 | 252 |
>
> e che:
>
> 1. ogni risultato prodotto da tali strumenti è stato **definito con istruzioni
>    del sottoscritto, verificato, corretto e integrato** dal sottoscritto, che
>    ne ha deciso architettura, funzioni e comportamento;
> 2. i fornitori di tali strumenti **non acquisiscono alcun diritto** sul
>    risultato: le rispettive condizioni d'uso **assegnano espressamente
>    all'utente la titolarità dell'output** e cedono ogni eventuale diritto del
>    fornitore (Lovable, sezione *Ownership → Your Rights*; OpenAI Services
>    Agreement, § 4.1 *Customer Content*; Anthropic Commercial Terms, § B
>    *Customer Content*), e la paternità dell'opera resta in capo alla persona
>    fisica che l'ha concepita e diretta. Le clausole, nelle versioni in vigore
>    alle date d'uso, sono allegate in copia: vedi
>    `docs/perizia/titolarita-output-strumenti-ai.md`;
> 2-bis. che gli strumenti Anthropic Claude e OpenAI Codex sono stati utilizzati
>    con **abbonamenti commerciali per imprese**, e che pertanto si applicano le
>    condizioni commerciali dei rispettivi fornitori — le quali assegnano al
>    cliente la titolarità dell'output e, nel caso di Anthropic, escludono
>    l'addestramento dei modelli sui contenuti del cliente — e non le condizioni
>    per i consumatori;
> 3. lo strumento Lovable **non è più utilizzato dal 15 marzo 2026** e alla data
>    del 7 dicembre 2026 ogni collegamento tecnico è stato rimosso: nessuna
>    dipendenza, nessun servizio, applicazione GitHub disinstallata e
>    autorizzazione revocata. L'indipendenza è dimostrata dalla procedura di
>    `INSTALLATION.md`, eseguita e misurata: da una copia pulita del repository
>    si ottiene l'applicazione compilata senza alcun servizio di terzi.

Questa dichiarazione **va fatta, non evitata**: la cronologia Git è pubblica
nella perizia e il nome del bot è il contributore più numeroso. Dichiararlo con
le date e i numeri è la posizione forte; tacerlo è l'unica mossa che crea un
problema.

---

## C. Dichiarazione di assenza di vincoli

> Il sottoscritto dichiara che il programma «Edilizia in Cloud», alla data della
> presente:
>
> 1. è **libero da pegni, ipoteche, sequestri** e da ogni altro vincolo o diritto
>    di garanzia;
> 2. non è oggetto di **licenze esclusive** concesse a terzi, né di patti di
>    prelazione o di opzione;
> 3. non è oggetto di **contenziosi, pretese o contestazioni**, giudiziali o
>    extragiudiziali, in atto o minacciate;
> 4. non è stato **ceduto, conferito o impegnato** in tutto o in parte ad altri
>    soggetti;
> 5. i rapporti in essere con i clienti sono **licenze d'uso non esclusive** in
>    modalità software come servizio, revocabili alle condizioni dei rispettivi
>    contratti, e non trasferiscono alcun diritto sul programma;
> 6. non esistono finanziamenti pubblici, contributi o crediti d'imposta
>    ⟨se ci sono, vanno elencati qui: cambiano il quadro⟩ che gravino sul
>    programma o ne vincolino la destinazione;
> 7. che l'unica posizione di terzi sui dati trasmessi durante lo sviluppo è la
>    licenza **non esclusiva** che le condizioni d'uso della piattaforma Lovable
>    riservano al proprio fornitore sui contenuti caricati dall'utente, relativa
>    ai dati trasmessi fino al **15 marzo 2026**, data dell'ultima revisione
>    prodotta per mezzo di tale piattaforma. Tale licenza **non è esclusiva, non
>    costituisce vincolo reale e non limita la facoltà di cessione o di
>    conferimento del programma** (vedi
>    `docs/perizia/titolarita-output-strumenti-ai.md`).

---

## D. Dichiarazione sui componenti di terzi e open source

> Il sottoscritto dichiara che il programma incorpora componenti software di
> terzi, elencati nell'inventario allegato (`THIRD_PARTY_NOTICES.md` e distinta
> `docs/sbom.json` in formato CycloneDX 1.5, rigenerabile con un comando), e in
> particolare che:
>
> 1. l'inventario comprende **1.239 copie di componenti npm** (1.131 pacchetti
>    distinti) e **46 componenti non npm** (moduli remoti del backend, librerie
>    native Android e iOS, font, codice di terzi incluso nel repository);
> 2. **nessun componente è soggetto a licenza con obbligo di distribuzione del
>    codice sorgente dell'opera che lo incorpora** (GPL, AGPL): i quattro
>    componenti che citano la GPL la offrono in alternativa a una licenza
>    permissiva, ed è stata scelta quella. **La cedibilità del programma non è
>    pertanto limitata da alcuna licenza di terzi**;
> 3. l'unico componente con obbligo di tipo LGPL (`heic-to`, conversione delle
>    foto HEIC degli iPhone) è utilizzato **come modulo separato e non
>    modificato**, caricato a tempo di esecuzione da
>    `public/vendor/heic-to-1.6.7/`, nella forma che la licenza prevede;
> 4. due componenti sono **proprietari concessi in licenza gratuita** anche per
>    uso commerciale (`gsap` e `@gsap/react`, licenza «Standard No Charge» di
>    Webflow): non sono beni del sottoscritto e restano utilizzabili alle
>    condizioni pubblicate dal titolare;
> 5. un solo componente, `buffers@0.1.1`, **non dichiara una licenza**; esso
>    arriva come dipendenza indiretta di terzo livello e **non è incorporato
>    nell'applicazione distribuita**, come verificato sul pacchetto compilato.

---

## E. Marchi, domini e altri beni collegati

Da completare con quello che sai solo tu — il codice dice solo questo:

| Bene | Stato noto dal repository | Da verificare |
|---|---|---|
| Dominio `ediliziaincloud.com` | in uso in produzione, con una decina di sottodomini (`app.`, `www.`, `admin.`, `lavori.`, `clienti.`, `referral.`, `produttore.`, `commercialista.`, `api.`) | intestazione del registrante: tua o della società? |
| Dominio `ediliziaincloud.it` | citato nella configurazione | intestazione, e se è attivo |
| Marchio «Edilizia in Cloud» | — | **registrato? depositato? solo usato di fatto?** È la domanda a cui serve risposta: un marchio registrato è un bene a sé, che si conferisce separatamente o insieme |
| Marchio/dominio `edilizia.io` | email `info@edilizia.io` in uso | intestazione |
| App store | progetti iOS e Android versionati | account sviluppatore Apple e Google: intestati a chi? |
| Account dei servizi (Supabase, Cloudflare, Stripe, OpenRouter…) | ventidue servizi, elencati in `docs/integrazioni-esterne.md` | intestazione e, al conferimento, **chi li paga e con quale carta** |

Il conferimento del solo software **lascia fuori** domini, marchi e account: se
devono passare alla società vanno nominati nell'atto, uno per uno. È un punto
che si dimentica e si scopre dopo, quando la fattura del dominio arriva ancora
alla persona fisica.
