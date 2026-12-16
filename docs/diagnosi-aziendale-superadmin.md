# Diagnosi aziendale e rischi futuri

Piano di sviluppo locale · 15 dicembre 2026 · proposta da validare con aziende pilota

## Cosa deve poter decidere chi apre la scheda

In meno di un minuto il responsabile deve poter rispondere a quattro domande. Qual è il problema più urgente? Quali dati lo dimostrano? Quanto potrebbe costare aspettare? Chi verifica e quando? Se i dati non sono sufficienti, la prima azione è completarli. La diagnosi non costituisce un giudizio sul cliente.

## 1. Punto di partenza e confini

- Il punteggio corrente in company_health_scores misura adozione. compute-health-scores assegna al massimo 25 punti per ultimo accesso, 25 per ordini, 20 per presenza di clienti e personale, 15 per utenti e 15 per combinazione di accesso e ordini. I fattori sono in parte correlati. Il campo churn_risk è 100 meno il punteggio. Non usarlo come probabilità né come etichetta per addestrare un modello.
- Il calcolo periodico considera le aziende attive e in prova. Per sospese o scadute mostrare data e stato storico. Prima del pilota, interrompere la scrittura se una delle tre RPC di origine fallisce e verificare la copertura per azienda. Conservare l'ultima misura valida. Riconciliare stato, data e soglie dello storico con la versione del calcolo.
- Il canone del software è un ricavo della piattaforma. Non misura il fatturato dell'impresa. Il valore degli ordini non rappresenta né fatturato né incassi. Mostrare separatamente ordini, SAL, fatture e movimenti riconciliati. Evitare di sommare le quattro fasi dello stesso lavoro.
- I profili includono clienti. Per la consistenza del team usare le persone distinte della scheda Team. Per la capacità usare solo risorse operative, ore disponibili e calendario. Ultimo accesso e statistiche giornaliere sono fonti distinte.
- Le indicazioni seguenti sono specifiche proposte. Nessuna conclusione commerciale, fiscale o sul personale è stata accertata per la demo.

## 2. Interfaccia

**Riepilogo** — una fascia con periodo, ultimo aggiornamento e copertura delle fonti. Separare “Uso del gestionale” da “Risultati dell'impresa”. Al massimo quattro priorità aperte, poi “Vedi tutte”. Per 30, 90 e 365 giorni offrire confronto omogeneo con periodo precedente e anno precedente. Confrontare mesi incompleti solo a parità di giorni.

| Priorità | Area | Evidenza | Impatto | Attendibilità | Azione | Responsabile | Verifica |
|---|---|---|---|---|---|---|---|
| Alta | Margini | 3 commesse sotto obiettivo | 6.000 € stimati | Alta, 3/3 complete | Verifica extra | Resp. commesse | 7 giorni |
| Da verificare | Marketing | 12 contatti senza fonte su 30 | Non stimabile | Copertura 60% | Completa attribuzione | Resp. CRM | 3 giorni |

Esempi inventati. Una riga per problema, con stato testuale oltre al colore. Al clic aprire un pannello con formula, periodo, numeratore, denominatore, dati mancanti, andamento, documenti consentiti e possibili spiegazioni alternative. Separare importo osservato, stima e intervallo. Non sommare impatti sovrapposti. Consentire conferma, esclusione motivata, rinvio, assegnazione e apertura della fonte. Mostrare “Nessun segnale rilevato” solo nelle aree valutate.

**Elenco aziende** — filtri per area, gravità, affidabilità, responsabile, scadenza, dati mancanti e segnali nuovi o ricorrenti. Mostrare le sole aziende autorizzate. Nessuna graduatoria generale basata su dati incomparabili.

## 3. Catalogo delle misure

Per ogni riga verificare prima che i moduli siano adottati e lo storico disponibile. Di seguito fonti logiche da mappare alle tabelle e alle regole effettive prima dell'uso.

| Area e fonti | Misura e confronto | Controllo o azione suggerita |
|---|---|---|
| Vendite · opportunità, preventivi e revisioni | Vinti / (vinti + persi) per coorte chiusa, valore medio, tempo mediano alla firma, offerte senza seguito | Contare solo l'ultima revisione valida. Se le richieste sono stabili e cala la conversione, controllare motivi di perdita, prezzi e tempi di risposta |
| Marketing · campagne, spese, CRM | Spesa / contatti qualificati distinti, spesa / nuovi clienti attribuibili, quota di fonti sconosciute | Separare domanda bassa da qualità bassa. Considerare il ritardo fra campagna e firma. Se manca la spesa non stimare il costo di acquisizione |
| Margini · budget, varianti approvate, ore, materiali, subappalti | Margine previsto a fine lavoro = ricavo netto aggiornato meno costi consuntivi meno costi residui stimati. Percentuale solo su ricavi positivi | Escludere IVA omogeneamente, non ricontare impegni già fatturati. Confrontare con budget iniziale e aggiornato. Evidenziare le commesse che spiegano lo scostamento |
| Cassa · banche, scadenze, incassi e pagamenti | Crediti residui scaduti per anzianità, liquidità prevista a 30/60/90 giorni, minimo settimanale | Riconciliare parziali, note di credito, insoluti e saldi iniziali. Simulare ritardi di 15/30 giorni. Un ritardo non è automaticamente una perdita |
| Amministrazione e fiscalità · registri, dichiarazioni, F24 e scadenze se disponibili | Versamenti programmati rispetto alla cassa, rate imminenti, documenti mancanti, differenze fra importi attesi e registrati | Separare IVA, imposte, ritenute, contributi, anticipi e saldi per competenza. Solo il consulente valuta regime e carico fiscale. Non indicare “paga troppo” dal rapporto versamenti/fatturato |
| Personale · calendario, presenze e costi aggregati | Ore pianificate / ore disponibili per squadra, costo orario completo, straordinari, copertura ore di cantiere | Considerare part-time, festività e indisponibilità senza esporre motivi personali. Verificare squilibri fra squadre, nessun punteggio individuale |
| Operatività · commesse, cronoprogramma, SAL | Lavori in ritardo / lavori con scadenza, giorni di slittamento, avanzamento fisico rispetto a costo assorbito, extra da approvare | Distinguere sospensioni concordate, ritardi fornitori e ritardi interni. Proporre ripianificazione con conferma |
| Acquisti e magazzino · OdA, DDT, fatture | Scostamento da costo previsto per stessa unità, consegne tardive, righe da ricevere, acquisti senza commessa | Correggere conversioni di unità, resi e sconti. Non scambiare acquisti per consumo |
| Controllo di gestione · contabilità e imputazioni | Quota di costi senza commessa, documenti duplicati, copertura dei budget, saldi non riconciliati | Segnalare prima il dato incompleto e sospendere i calcoli dipendenti |
| Qualità e clienti · reclami, assistenza, rilavorazioni | Riaperture per lavori consegnati, costo rilavorazioni, tempi di soluzione | Distinguere assistenza offerta dall'impresa dai ticket che l'impresa apre al gestionale |
| Adozione software · accessi, eventi, flussi | Ultimo utilizzo, giorni rilevati, moduli disponibili e realmente utilizzati | Verificare integrazioni o formazione. Non dedurre una crisi da scarso uso del prodotto |

## 4. Dal dato alla priorità

1. Configurare per azienda attività, periodo contabile, valuta, obiettivi, stagionalità, moduli, fonti esterne, destinatari e autorizzazioni. Non attivare automaticamente modelli o invii.
2. Assegnare a ogni misura definizione, unità, fonte, granularità, formula versionata, criteri di esclusione, stato di aggiornamento e responsabile. Riconciliare su un campione di documenti con il cliente. Escludere cestino, annullamenti e duplicati secondo le regole del modulo.
3. Separare dato valido, zero, assente, errore, incompleto, scaduto e non applicabile. Mostrare la copertura come conteggio e percentuale. Bloccare la diagnosi se mancano costi essenziali, la base è nulla o il campione non è sufficiente. Non imputare valori mancanti a zero.
4. Avviare regole trasparenti con obiettivi aziendali. Esempi da tarare in prova — almeno 20 esiti per periodo per confrontare conversioni, calo di 10 punti per due periodi, margine 5 punti sotto obiettivo con costi essenziali completi. Nessuna soglia universale. Per eventi certi e imminenti come un saldo previsto negativo non attendere due periodi.
5. Ordinare per urgenza, impatto rapportato alle dimensioni aziendali, durata e solidità delle evidenze. Tenere separata la confidenza dalla gravità. Raggruppare effetti della stessa causa ipotizzata. Una fattura scaduta collegata a un SAL non deve generare tre avvisi equivalenti.
6. Registrare prima e ultima rilevazione, variazione, decisione umana, motivazione, attività collegata e metrica di verifica. Riaprire solo al peggioramento o alla ricomparsa. Una fonte interrotta non risolve il problema. Chiudere dopo conferma o rientro stabile per due verifiche valide.

## 5. Architettura e protezione dei dati

- Proporre tabelle versionate per configurazioni, stato fonti, misure periodiche, evidenze, rischi, previsioni, decisioni e storico. Chiave azienda obbligatoria in ogni riga e relazione. Vincolo univoco azienda + misura + ambito + periodo + versione per evitare duplicati. Mantenere separati data dell'evento, data di acquisizione e data del calcolo.
- Partire con aggregazioni giornaliere e ricalcolo incrementale per documenti modificati o tardivi. Job idempotenti con tentativi limitati, controllo errori e ultima esecuzione valida. La pagina legge riepiloghi già calcolati. Nessun calcolo massivo al caricamento.
- Applicare autorizzazioni lato server e RLS, verificare azienda e permessi a ogni richiesta, includere azienda e ambito nelle chiavi della cache. Il Superadmin vede aggregati aziendali soltanto entro i permessi concessi. Dettagli finanziari, fiscali e del personale richiedono abilitazioni specifiche. Registrare accessi e modifiche. Definire conservazione, rettifica ed eliminazione prima del pilota.
- Nessun testo di email, dati sanitari, nominativi o allegati necessari al modello iniziale. Nessun confronto tra clienti per impostazione iniziale. Eventuali benchmark futuri solo con autorizzazione, aggregati anonimi e gruppi sufficientemente ampi.

## 6. Predizione e Silvio

**Prima fase** — le regole calcolano e spiegano scostamenti già osservati. Simulazioni deterministiche mostrano che cosa accadrebbe se un cliente pagasse in ritardo o i costi residui aumentassero. Etichettare ogni scenario come ipotesi.

**Seconda fase** — definire esiti verificabili prima di addestrare. Esempi: saldo settimanale sotto la soglia concordata entro 30 giorni, margine finale sotto obiettivo alla chiusura, consegna oltre data promessa di almeno 7 giorni. Memorizzare previsione e versione prima dell'esito. Usare solo dati disponibili a quella data. Confrontare con una previsione semplice, per esempio ultimo periodo o stessa stagione. Nessuna probabilità se gli esiti sono insufficienti.

**Validazione** — simulazione cronologica su finestre successive, esclusione dei dati futuri, verifica su aziende distinte se si usano modelli condivisi autorizzati. Misurare precisione dei primi quattro avvisi, eventi mancati, anticipo utile, falsi allarmi per azienda, calibrazione e errore in euro. Iniziare in modalità osservazione senza notifiche. Pubblicare solo se supera il riferimento semplice e il responsabile approva i risultati per area. Ritirare il modello se peggiora o cambiano le fonti.

**Silvio facoltativo** — riceve solo misure consentite e identificativi delle evidenze, traduce il segnale in linguaggio semplice e propone domande. Istruzione operativa: separa fatto, ipotesi e verifica. Cita periodo e fonti. Non inventare cifre, non dedurre causalità, non formulare decisioni fiscali o sul personale. In caso di informazioni insufficienti specifica il dato richiesto. Convalida numeri e riferimenti prima della visualizzazione. Nessun invio, variazione di prezzi o assegnazione senza scelta esplicita. Tutte le funzioni di base restano disponibili a AI spenta.

## 7. Rilascio e collaudo

| Fase | Risultato atteso | Condizione per avanzare |
|---|---|---|
| 0 · Fonti | Dizionario, permessi, copertura e confronto con documenti campione | Differenze spiegate, nessun accesso fra aziende, errori distinti dagli zeri |
| 1 · Prima versione | Riepilogo, vendite, margini, cassa, qualità dati, azioni manuali | Ogni avviso riconducibile a dati reali, nessun duplicato, verifica con amministrazione e commerciale |
| 2 · Estensione | Marketing, capacità, cantieri, acquisti, scadenze fiscali e qualità | Revisione per reparto, regole configurabili, compatibilità con aziende senza moduli |
| 3 · Storico | Scenari e previsioni in osservazione | Esiti disponibili, prestazioni misurate e confronto con regole semplici |
| 4 · Pilota volontario | Silvio su richiesta, avvisi interni configurabili | Revisione dei casi errati, monitoraggio, disattivazione per azienda e ritorno alle regole |

**Simulazioni locali obbligatorie.** Azienda appena iscritta, sospesa, stagionale, oltre 5.000 ordini, pagine di dati incomplete, due aziende con documenti omonimi, accesso revocato, fattura parziale poi stornata, commessa con costo mancante, doppio DDT, 0 vendite su 0 offerte, 3 vendite su 4 offerte, team senza ore registrate, pagamenti fiscali concentrati in un mese, errore di sincronizzazione, storico corretto in ritardo e doppia esecuzione del job. Usare dati sintetici e bloccare invii. La lista è un piano di collaudo, non un verbale di esecuzione.
