# Lettera al perito: che cosa c'è, che cosa è provato, che cosa resta aperto

Documento di accompagnamento alla relazione giurata di stima ex art. 2465 c.c.
Scritto per essere letto per primo.

Bene da stimare: **«Edilizia in Cloud»**, programma per elaboratore, versione
**2026.1.0**, commit `0d3b7051bf7d68957c08d69e3070cca32c6168f1`, etichetta
`deposito-2026.1.0`.

Conferente: **Andriciuc Florin Ovidiu**, persona fisica titolare di impresa
individuale, C.F. NDRFRN97D10Z129M, P.IVA 02010390439.

---

## 1. La regola che ho seguito scrivendo questi documenti

Ogni cifra ha una fonte e un comando che la rifà. Dove un dato non c'è, c'è
scritto `⟨…⟩` e il nome di chi lo può fornire. **Non ho colmato nessun buco con
una stima presentata come misura**, e dove ho trovato un errore nei documenti
precedenti l'ho scritto invece di correggerlo in silenzio (sono tre, elencati al
§ 6).

Questo vale anche per la cosa più importante: **il valore del bene non è in
nessuno di questi documenti**, perché non spetta a noi. Qui ci sono le misure
su cui lavorare.

## 2. Che cosa è provato, e come

| Fatto | Come è provato |
|---|---|
| Il codice esiste, è completo e compila | archivio di 513 MB, 27.976 file versionati, due impronte SHA-256; build e prove critiche eseguite sullo stesso commit, esito in `prove-sul-commit-depositato.md` |
| Il contenuto dell'archivio non è stato toccato | manifesto con l'impronta di ogni singolo file; la verifica è stata **rifatta estraendo l'archivio e ricalcolando**, e ha riprodotto entrambe le impronte |
| L'autore è una sola persona | 16.947 revisioni datate su dieci mesi, 280 giornate attive, `.mailmap` che dichiara nel repository la corrispondenza fra le quattordici identità Git e l'autore |
| Gli strumenti AI sono dichiarati uno per uno, con data | ogni revisione prodotta con un assistente lo nomina nel proprio messaggio: oltre 10.500 righe `Co-Authored-By` con modello e versione. Documentazione scritta mentre il lavoro avveniva, non dopo |
| I contratti dei fornitori AI assegnano l'output al cliente | Commercial Terms di Anthropic § B, OpenAI Services Agreement § 4.1; abbonamenti commerciali accertati. Vedi `titolarita-output-strumenti-ai.md` |
| Nessuna dipendenza impedisce il conferimento | 1.285 componenti inventariati (`docs/sbom.json`, CycloneDX 1.5), 96 % con licenza permissiva classica, **nessuna GPL o AGPL piena**. Vedi `componenti-di-terzi-completo.md` |
| Le immagini del prodotto non hanno diritti di terzi | circa 1.800 file generati dal progetto stesso coi prompt conservati nel repository; le sole immagini esterne sono CC0/CC BY da Wikimedia e Poly Haven, attribuite riga per riga in due file di crediti serviti dall'applicazione |
| Il software è in esercizio reale | aziende clienti attive, dati, documenti fiscali emessi; i numeri commerciali li fornisce il titolare |

## 3. Le dieci domande del documento 06: dove sono adesso

| N. | Domanda | Stato |
|---|---|---|
| 1 | Chi incarica l'esperto e qual è la data di riferimento della stima | **aperta — è una scelta vostra.** Ipotesi di lavoro: data di riferimento = data di firma dell'atto |
| 2 | Trattamento fiscale del conferimento da parte di una persona fisica in regime forfettario | **aperta — serve il vostro parere.** Nessun beneficio è stato assunto |
| 3 | Forma della cessione dei diritti nell'atto, e se annotare qualcosa al registro SIAE | **aperta — serve il vostro parere** |
| 4 | Il marchio: conferirlo, darlo in licenza o lasciarlo fuori | **aperta — serve il vostro parere.** Ipotesi: resta fuori dal perimetro e si concede in licenza |
| 5 | Come si documenta l'apporto creativo umano sul codice prodotto con AI | **chiusa dalla nostra parte.** Processo descritto, strumenti elencati con data e modello, termini d'uso verificati e citati |
| 6 | Sviluppo avvenuto mentre il conferente aveva cariche o quote in altre società | **una cosa manca, ed è la sola obiezione strutturale.** L'indirizzo `f.andriciuc@overthemol.com` compare in 3.493 revisioni; l'art. 12-bis l. 633/1941 assegna al datore di lavoro i diritti sul software del dipendente. La dichiarazione del conferente afferma che quella società era **cessata** e che l'indirizzo era rimasto in uso per continuità: **serve la visura storica con la data di cessazione**, richiesta al conferente |
| 7 | Intestazioni societarie nel repository non allineate alla titolarità reale | **chiusa.** Tutte riallineate alla persona fisica prima del calcolo delle impronte; nessuna menzione di società inesistenti resta nell'albero del repository |
| 8 | Effetti sulla qualifica di startup innovativa | **aperta — serve il vostro parere** |
| 9 | Repository accessibile pubblicamente | **in corso.** Il repository va reso privato dal titolare; va valutato con voi l'effetto del periodo in cui è stato pubblico |
| 10 | Dipendenze con licenze particolari: quali richiedono un parere legale | **chiusa dalla nostra parte, con una riserva.** Le quattro verifiche chieste sono fatte: `posthog-js` è Apache-2.0; `heic-to` è LGPL e l'obbligo è assolto; `gsap` è gratuita anche per uso commerciale e il nostro uso non è fra quelli vietati; `react-leaflet` (Hippocratic-2.1) non pone limiti commerciali. **La riserva:** le pagine di licenza GSAP non dicono nulla sulla cedibilità, e la Hippocratic non è riconosciuta come licenza open source. Dettagli e testi citati in `componenti-di-terzi-completo.md` § 3 |

## 4. Il registro dei rischi, aggiornato

| Rischio | Stato oggi |
|---|---|
| Contestazione della titolarità sul codice prodotto con AI | **mitigato**: processo descritto, strumenti dichiarati con data, termini d'uso citati, dichiarazione di paternità |
| Intestazioni societarie incoerenti nel repository | **chiuso** prima del calcolo delle impronte |
| Repository pubblico | **in corso**: lo rende privato il titolare. Nota onesta: la cronologia dei commit conserva i file cancellati, e non si riscrive senza distruggere la prova di data; rendere privato il repository è ciò che chiude anche quell'accesso |
| Licenze particolari fra le dipendenze | **mitigato**: verificate una per una, nessuna impedisce il conferimento |
| Diritti di terzi sul periodo Overthemol (art. 12-bis) | **aperto**: manca la visura storica di cessazione |
| Stima basata su ricavi futuri senza storico | **da impostare con voi**: il metodo del costo è preparato in `costi-e-ore.md` |
| Ore di sviluppo non documentate | **parzialmente mitigato**: l'attività è misurata mese per mese (commit, giornate, finestre giornaliere); le **ore** restano una dichiarazione del conferente, col metodo di ricostruzione scritto prima del numero |
| Credenziali e servizi intestati a persone o società diverse | **aperto**: 21 servizi elencati in `componenti-di-terzi-completo.md` § 6, intestatario e cedibilità da compilare |
| Sovrastima del conferimento | **presidiato**: nessun valore è proposto in questi documenti |

## 5. Che cosa resta da fornire, e da chi

**Dal conferente** (lista operativa in `da-preparare-florin.md`):
luogo e data di nascita e residenza; le quattro firme; la visura storica di
Overthemol con la data di cessazione; i dati di deposito del marchio e gli
intestatari dei domini; le fatture di abbonamenti, hosting, domini e hardware;
le ore per mese e per attività col metodo di ricostruzione; il listino
definitivo e i numeri commerciali; intestatario, piano e cedibilità dei 21
servizi esterni; i dati della società conferitaria.

**Da voi:** le sei domande ancora aperte del § 3, e la decisione sul metodo di
valutazione.

**Dalla SIAE:** numero e data di registrazione, appena disponibili. Nel
frattempo la data certa la dà la PEC con le due impronte, il cui testo è già
pronto.

## 6. Tre errori trovati e corretti, dichiarati qui per trasparenza

1. Il `NOTICE.md` della copia di `heic-to` nel repository dichiarava «MIT
   license retained». **Era sbagliato**: la libreria è LGPL-3.0, perché
   incorpora libheif. Corretto; l'obbligo era comunque già assolto nel modo
   giusto, perché la libreria è caricata come file separato e sostituibile.
2. La descrizione identificativa per il Mod. 349 e il documento di deposito
   riportavano 27.673 file, 6.821 migrazioni e 535 funzioni di backend: numeri
   della prova dell'8 dicembre, non del pacchetto depositato. Corretti in
   27.976 file, 6.847 migrazioni, 533 funzioni, 610.700 righe di SQL.
3. Le pagine legali pubblicate come PDF non erano generate dalle pagine del
   sito e avevano perso del testo nel tempo. Rigenerate dalla stessa sorgente.
   Da questo è emerso che **otto punti delle informative contengono ancora un
   segnaposto `[DA COMPLETARE]`**: è un difetto di conformità privacy
   preesistente, da sanare, e lo segnaliamo perché adesso è visibile nei
   documenti scaricabili.

## 6-bis. Perché due documenti danno numeri diversi, e qual è quello buono

Dentro l'archivio depositato c'è `docs/provenienza-del-codice.md`, che dichiara
in testa di essere stato **misurato il 7 dicembre 2026** sul commit
`161d058c1`. Riporta quindi 14 identità dell'autore e 9.950 revisioni, mentre
questa lettera riporta 15 identità e 10.252 revisioni, misurate sul commit
depositato del 9 dicembre.

Non è una contraddizione: sono **due misure dello stesso repository a due date
diverse**, e ciascun documento dichiara la propria. In quei due giorni sono
entrate 302 revisioni e una macchina dell'autore ha generato un quindicesimo
indirizzo. Dove i numeri servono per un atto — il Mod. 349, le dichiarazioni, la
PEC — valgono quelli misurati sul **commit depositato**, che sono quelli di
questa lettera e di `costi-e-ore.md`.

Vale la regola generale: l'archivio depositato è una **fotografia** del 9
dicembre 2026 e non cambia più; il repository continua a cambiare. Un confronto
fra i due troverà differenze, ed è normale.

## 7. Indice dei documenti

| File | Che cosa contiene |
|---|---|
| `lettera-al-perito.md` | questo documento |
| `descrizione-funzionale-e-architettura.md` | che cos'è il software, moduli, architettura, dimensioni |
| `dichiarazione-titolarita.md` | le dichiarazioni da firmare (paternità, strumenti AI, assenza di vincoli, componenti di terzi, marchi) |
| `titolarita-output-strumenti-ai.md` | di chi è il codice prodotto con gli strumenti AI; inventario degli strumenti; chi è «Florin Ai» |
| `componenti-di-terzi-completo.md` | 1.285 componenti, licenze verificate, contenuti non-codice, servizi esterni |
| `sforzo-di-sviluppo.md` | durata, continuità, finestre giornaliere, dimensioni misurate |
| `costi-e-ore.md` | attività per mese, schede ore e costi da compilare, scenari |
| `prove-sul-commit-depositato.md` | esito di build e prove sul commit depositato, con data |
| `deposito-siae.md` | come funziona il deposito e i numeri definitivi |
| `mod-349-compilato.md` | il modulo SIAE campo per campo |
| `distinta-masterizzazione.md` | cosa masterizzare, in che ordine, con quali verifiche |
| `da-preparare-florin.md` | la lista operativa del conferente |

Fonti tecniche dentro l'archivio depositato: `LICENSE`,
`THIRD_PARTY_NOTICES.md`, `docs/sbom.json`, `docs/provenienza-del-codice.md`,
`INSTALLATION.md`, `DEPLOYMENT.md`, `SECURITY.md`,
`docs/integrazioni-esterne.md`.
