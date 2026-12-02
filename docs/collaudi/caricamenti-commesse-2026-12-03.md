# Caricamenti Commesse e CRM — verifica del 3 dicembre 2026

L’utente ha segnalato attese di10–15secondi dal2dicembre verso mezzogiorno, confermando poi l’autorizzazione a correggere, collaudare e pubblicare su main. Questo documento registra il candidato prima della pubblicazione; lo stato effettivo online e le misure successive sono nel verbale finale conservato con le prove e nella pipeline dello stesso commit.

## Diagnosi e cronologia

Il rallentamento delle Commesse è stato riprodotto online con un normale utente Demo Azienda S.r.l., Chromium desktop1440×1000, sessione nuova e due refresh per pagina. L’elenco compare dopo3,92/3,97s; il riepilogo termina l’attesa dopo12,31/12,35s con un errore del backend. La RPC `commesse_quadro_pagamenti` impiega8,08–8,16s e riceve HTTP500/SQLSTATE57014, statement timeout. Una lettura diretta di1ordine impiega127ms,10ordini4.363ms,100ordini falliscono dopo8.073ms.

Nella stessa sessione le Opportunità stabilizzano il contenuto in1,17–1,65s e i Contatti mostrano25righe dopo0,87–1,15s. Non si può attribuire a queste pagine lo stesso timeout attuale sulla sola base del sintomo riferito. I log storici confermano però errori anche sui Contatti a mezzogiorno: fra12:00e13:00italiane14risposte5xxsu98richieste, p95del tempo all’origine8.063ms. Fra14:00e15:00italiane le letture `orders_visibili` contano70risposte5xxsu727richieste, p95all’origine8.107ms. Sono aggregati di richieste, non durate delle schermate né un conteggio di utenti coinvolti.

La cronologia del repository documenta interventi precedenti: PR294 sui controlli commerciali per riga (commit15:50del2dicembre), PR298 sulla cancellazione della cache a ogni refresh (20:27), PR302 sulle213chiamate individuali dei costi (20:45). Le correzioni precedenti risultano nel codice pubblicato. Il problema attuale è un ulteriore percorso: il lotto dei costi chiama il quadro completo di ogni commessa; quando contiene un’unità immobiliare, `commessa_incassi_unita` richiama `rate_incassi` e `rate_da_incassare` per tutta l’azienda e filtra la commessa soltanto dopo. I log PostgreSQL del timeout mostrano questa catena e i controlli fiscali/commerciali ripetuti su fatture estranee alla commessa richiesta. Le proiezioni fiscali aggiornate rendono particolarmente costoso questo percorso aziendale ripetuto.

Le statistiche cumulative PostgreSQL iniziano il20novembre e non rappresentano da sole l’incidente del2dicembre. La query batch non mostra tempo JIT registrato. Nel primo campione non risultano attese di lock; il backend attivo più vecchio comprende processi non applicativi e non dimostra un blocco del database.

## Correzione

La migrazione `20290807101500_incassi_unita_rate_per_commessa.sql` crea quattro proiezioni private con le medesime formule e un parametro commessa applicato prima delle proiezioni fiscali e delle finestre. Per una fattura condivisa conserva tutti i movimenti del documento, calcola le quote sull’intero documento e restituisce infine soltanto la commessa richiesta. Non modifica importi, movimenti, rate, policy o configurazioni aziendali.

Un unico ingresso privato verifica identità, blocco utente, azienda della risorsa, membership, permesso Commesse, permesso Importi, visibilità di ufficio e visibilità commerciale. Solo questo ingresso è concesso ad authenticated. Le quattro proiezioni inferiori non sono eseguibili dai ruoli client. Il collegamento viene aggiornato su tutte le implementazioni effettive della RPC esistente, sia nel ramo amministrativo sia nel ramo RLS. Nessuna nuova RPC pubblica viene esposta.

Le sostituzioni SQL richiedono le firme e i frammenti attesi e falliscono atomicamente se lo schema è diverso. Le versioni precedenti già applicate non vengono modificate. Il ripristino richiede una migrazione successiva che ripristini le due chiamate del lettore unità; non richiede modifiche ai dati.

## Copertura e risultati prima del rilascio

| Pagina o flusso | Problema e prova | Intervento | Prima | Dopo | Esito | Riferimento |
| --- | --- | --- | --- | --- | --- | --- |
| Commesse, costi e incassi unità | Lettore aziendale ripetuto per ogni unità; timeout PostgreSQL con catena di chiamate | Perimetro commessa prima del calcolo | Online100ordini: timeout8,07s. Clone100ordini: supera35s | Clone100ordini:725,746ms, planning0,089ms | Miglioramento locale dimostrato; online da ripetere dopo il deploy | Migrazione; benchmark prima/dopo |
| Numeri finanziari | Rischio di cambiare formule o doppiare note di credito | Confronto EXCEPT ALL in entrambe le direzioni | Lettori aziendali originali |24proiezioni coincidono; netto80su fattura100con NC20 | PASS locale | `scripts/fixtures/commesse-rate-puntuali.sql` |
| Fattura condivisa | Il filtro anticipato sui movimenti potrebbe spostare l’incasso | Movimenti completi per documento; filtro per commessa dopo il calcolo | Incasso vero attribuito100alla prima quota,0alla seconda | Medesimi importi nelle nuove letture | PASS locale | Stessa fixture, RPC reale e ledger |
| Utenze e isolamento | Ottimizzazione con privilegi maggiori | Guardie esplicite e ACL private, nessun accesso alle proiezioni inferiori | Amministratore, staff con/senza Importi, azienda estranea, anonimo | Positivi riusciti; negativi respinti; commessa commerciale riservata negata | PASS locale, incluso ramo RLS della RPC | Stessa fixture |
| Dettaglio commessa | Controllo dell’apertura su due record | Misura senza modifica UI | Prima vista utile1,32–1,91s; stabilizzazione1,92–2,52s | Da ripetere online sul commit pubblicato | Nessun timeout riprodotto nei due casi | Profilo browser delle due schede |
| Opportunità | Segnalazione di lentezza anche nel CRM | Due refresh e analisi log | Contenuto stabile1,17–1,65s | Nessuna modifica mirata senza difetto attuale riprodotto | Apertura riuscita; non generalizzare ad altri ruoli | Profilo browser e log storici |
| Contatti | Timeout storici da mezzogiorno | Due refresh e analisi log |25righe in0,87–1,15s ora; timeout nei log storici | Da ricontrollare dopo il rilascio comune | Nessun errore nelle due prove attuali | Profilo browser e log storici |
| Regressioni frontend dipendenti | Costi, incassi unità, quadri, rate, banca, quote e aggiornamenti live |14file mirati | Controlli del codice corrente |128test passati | PASS locale | Rapporto Vitest |
| Ricostruzione completa | Compatibilità di tutte le migrazioni e sicurezza del codice finale | Nuova fixture inserita nel replay completo | Non eseguita sul nuovo candidato al momento di questo verbale | Richiesta alla CI prima del rilascio | Pendente nella fotografia | `scripts/test-migration-history.py` |

Il benchmark usa un clone PG17 locale con200commesse,200fatture e20unità, tutte inventate; stesso ruolo authenticated, stessi dati e medesima query prima/dopo. Il dato online8s e quello locale35s non sono confrontabili fra loro: documentano due riproduzioni distinte. I campioni browser sono pochi e vengono riportati singolarmente, senza p95di schermata. Nessun token o stato della sessione browser è salvato.

## Perimetro e limiti

Inventariate388voci di route dichiarate staticamente nel router aziendale; possono includere alias e schermate condizionate da piano e ruolo e non equivalgono a388pagine attive per l’utente demo. L’indagine approfondita riguarda quattro tipi di route: elenco Commesse, dettaglio Commesse, Opportunità e Contatti. Il normale utente usato non restituisce righe nell’altro contesto demo: ciò non dimostra che l’altra azienda sia vuota e non costituisce un suo collaudo funzionale. Le altre aziende sono coperte dai log aggregati e dai test multi-tenant sintetici; le letture online positive devono usare identità effettivamente autorizzate.

Resta una possibile ottimizzazione separata: al primo fingerprint finanziario il client invalida anche letture appena completate e può ripetere alcune richieste. È un comportamento con finalità di consistenza; non è stato disattivato per velocizzare artificialmente la pagina. L’apertura a freddo include inoltre ripristino sessione, piano, permessi, perimetro annuale e righe correlate. Le rispettive durate vanno misurate dopo la correzione del timeout prima di scegliere ulteriori interventi.

Priorità: un difetto P1 confermato nel percorso attuale, oggetto della migrazione; incidenti di accesso precedenti documentati e già corretti; una possibile ottimizzazione P2 degli aggiornamenti iniziali da tenere distinta dal timeout. Nessuna modifica ai dati reali, nessun invio fiscale o messaggio a clienti fa parte delle prove.
