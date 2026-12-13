> [Verifica integrata più recente](VERIFICA-INTEGRATA.md). Documento storico. Le versioni delle migrazioni sono state rinumerate nel ramo integrato.

> [Aggiornamento e risultati del 13 dicembre](VERIFICA-13.md). Il testo seguente documenta la situazione precedente alla nuova prova integrata.

# Piano di completamento ERP · 13 dicembre 2026

**Primo traguardo** — Inserire una fattura di materiale nuovo, confermare una consegna reale senza DDT, consumare in cantiere e ricevere il DDT in ritardo. Al secondo invio di ogni operazione devono rimanere un articolo, un carico, un consumo e un costo correttamente attribuito.

## Punto di partenza

Il ramo locale `codex/erp-audit-1212` parte da `0a0848f1f`. Conservare le modifiche locali e confrontarle con il ramo di rilascio prima dell'integrazione. Il [rapporto](README.md) distingue 14 correzioni locali da 74 sezioni ancora aperte. Le [prove locali](verifiche-2.txt) includono 4.132 test superati e 2 saltati. Le 48 prove PostgreSQL sul clone storico e le simulazioni PGlite hanno perimetri diversi.

Nella [matrice](matrice.csv) 10 scenari hanno evidenza sul clone, 13 sono parziali, 2 bloccati e 75 ancora da provare. Nessuno è certificato a tutti i livelli. La [checklist](checklist.csv) resta il registro degli stati. Non sommare F1–F14 alle sezioni.

## Ordine di lavoro e criteri di uscita

Le dipendenze indicano cosa serve per concludere ciascuna fase. Durante la preparazione del clone si possono già mappare i flussi, scrivere i casi di regressione e realizzare prototipi isolati. Ogni difetto P0 interrompe il rilascio. Correggere i P1 prima delle ottimizzazioni.

| Fase | Priorità | Dipende da | Sezioni | Test | Risultato da dimostrare |
|---|---|---|---|---|---|
| A · Ambiente e audit | P0 | — | 1-5,47,68-71,74 | 91-92 | Schema isolato riproducibile, mappa di letture, scritture, trigger e permessi, regressioni iniziali e ripristino provato |
| B · Integrità e accessi | P0 | A | 48,50,52,63 | 80-89,99 | Una sola operazione per fonte e versione, transazioni atomiche, concorrenza e isolamento verificati con utenti reali di prova |
| C · Prodotti e unità | P1 | A,B | 6-9 | 11-12,32,94-95 | Catalogo utilizzabile senza scorte, alias e conversioni verificabili, fusione reversibile, beni su misura separati |
| D · Ricezioni e documenti | P0 | B,C | 15-21,49 | 1-18,24,86,93 | Ricezione da fattura o DDT, anche senza ordine, con riconciliazione per riga, quantità e destinazione |
| E · Depositi e inventario | P1 | B,C | 10-14,53-55 | 19-35 | Trasferimenti a saldo aziendale invariato, prenotazioni separate, resi tracciati, attrezzature restituibili |
| F · Commesse e rapportini | P1 | D,E | 22-33 | 36-45,47-62 | Dichiarazione libera da campo e ufficio, anche prima dei documenti, extra distinti, correzioni nette e annullamenti |
| G · Rendiconto e costi | P0 | D,E,F | 34-42 | 15-18,46,63-67,87,93 | Stesso evento per consumo e rendiconto, prezzo definitivo sostitutivo, quadratura delle allocazioni e dei periodi |
| H · Fabbisogno e acquisti | P1 | E,F,G | 43-46 | 68-79 | Proposte spiegabili per data, fase, articolo e fornitore, nessun invio automatico o doppio ordine |
| I · Controlli e uso quotidiano | P2 | F,G,H | 56-62 | 48,90,98-99 | Dashboard verificabili fino alla fonte, anomalie risolvibili, percorsi mobili e configurazioni con e senza deposito |
| J · Collaudo e storico | P0 | A-I | 51,64-67 | 1-100 | Tutta la matrice eseguita, replay completo, regressioni, prestazioni e simulazione della bonifica documentati |
| K · Rilascio e accettazione | P0 | J | 72-73 | 96-100 | Build di rilascio, migrazioni e rollback provati, distribuzione autorizzata, monitoraggio e rapporto conclusivo |

Le priorità si applicano ai singoli rischi anche se emergono in una fase successiva. Avviare in B le prove di doppio carico e doppio costo di D e G. Ripetere i test di ciascuna fase prima di chiuderla.

## Prima sequenza eseguibile

1. **A** — Congelare una copia delle modifiche, registrare commit, versioni e dipendenze. Confrontare lo schema di prova con le migrazioni e i metadati remoti in sola lettura. Ricostruire da migrazioni o da un export autorizzato del solo schema un ambiente con `ddt_consegne`, ruoli, RLS, RPC e trigger effettivi. Disattivare invii, integrazioni e cron esterni. Usare dati sintetici per due aziende e profili operaio, ufficio, magazziniere e amministratore.
2. **A/B** — Eseguire prima la baseline di [magazzino integrato](../../scripts/magazzino-integrato/README.md). Riprodurre il rientro indebito modificando una nota. Applicare solo nel clone le migrazioni locali `20291213145000` e `20291213145100`. Verificare anche la compatibilità con i controlli di accesso delle RPC e con i trigger di costo e di scarico automatico. Provare il ripristino da backup e ripetere da zero.
3. **B** — Tracciare una riga da interfaccia a database per ogni origine. Riutilizzare i registri esistenti. Distinguere documento, movimento e costo, collegandoli alla riga sorgente e alla versione. Provare doppio clic, richieste concorrenti, timeout dopo commit, webhook ripetuto e fallimento intermedio. Una correzione deve produrre una rettifica tracciata. Nessun accesso a costi o dati di un'altra azienda.
4. **C/D** — Nel dettaglio fattura proporre **Ricevi merce**. Visualizzare quantità già ricevuta, residuo, unità, destinazione e possibili DDT. Permettere di collegare la consegna esistente oppure confermarne una nuova anche parziale, senza obbligo di creare una bolla fittizia. Conservare la sola attribuzione economica per fatture anticipate e servizi. Una fattura acquisita non prova la consegna.
5. **C/D** — Separare scheda di listino e disponibilità. Proporre prodotto, codice fornitore, unità e prezzo netto con fonte e data. Aggiornare solo con evidenza sufficiente e regole aziendali. Di default chiedere conferma. Non sovrascrivere il prezzo di vendita. Bloccare gli abbinamenti ambigui e distinguere infissi configurati, noleggi e servizi. Verificare XML prima di OCR, senza chiamate AI per dati già strutturati.
6. **D–G** — Eseguire [prova_sequenza_materiali.py](../../scripts/magazzino-integrato/prova_sequenza_materiali.py) sul clone verificato, confrontarne le asserzioni con lo scenario 96 ed estenderlo per le verifiche mancanti. Ripetere dal browser con ruoli separati. Conservare saldi prima e dopo, conteggi dei movimenti, costi e collegamenti. Fermare ogni promozione se una sola quadratura diverge.

## Prove di accettazione prioritarie

| Percorso | Verifica obbligatoria |
|---|---|
| Ordine 100, DDT in cantiere, fattura, rapportino 30, rendiconto e conferma responsabile | Ripetere DDT, fattura e automazione. Ordinato, ricevuto e fatturato 100 ciascuno, consumato 30, residuo 70. Un solo articolo, carico, consumo e rendiconto |
| Fattura prima del DDT | Prima della consegna zero carichi. Confermare 40 e poi 60. Il DDT tardivo deve collegarsi alle consegne esistenti. Anche con fatture 70 e 30 i residui finali sono zero |
| Impresa senza magazzino | Registrare 15 tubi fuori computo o un materiale ignoto da smartphone e ufficio. Provenienza ignota in attesa, nessuna giacenza inventata. Acquisto diretto consumato subito a residuo zero. Materiale cliente senza costo di acquisto |
| Centrale 100, trasferiti 30, consumati 20 | Centrale 70, cantiere 10, totale 80. Correggere a 15 restituisce 5 in cantiere. Annullare restituisce i 15 restanti. Modifica nota e nuova approvazione a saldo invariato |
| Costo provvisorio 20 × 10 €, fattura 20 × 11 € | Rendiconto 220 €. Ripetere con sconti, spese, resi, note di credito, IVA, periodi chiusi e più commesse. Acquisto da 1.000 € ripartito in 400 € e 300 € consumati più 300 € residui |
| Fabbisogno 100 | Con 40 disponibili, 30 realmente trasferibili e 20 in arrivo utile proporre 10. Simulare annullamento, ritardo e prenotazione concorrente. Non impegnare due volte la stessa eccedenza |
| Chiusura e inventario | Separare avanzamento, sfridi, danni e residui. Evidenziare costi sospesi, consentire resi e trasferimenti, registrare le differenze inventariali con causale. Il trapano restituito resta un bene riutilizzabile |

## Prove, storico e rilascio

- Per ogni ID della matrice conservare condizioni, atteso, osservato, errore, correzione, esito ed evidenza con versione e ambiente. Distinguere unità, integrazione ed E2E. Motivare ogni eventuale esclusione. Riesaminare i due test saltati. Verificare browser desktop e mobile, coda offline e ripresa.
- Misurare prima e dopo sugli stessi dati sintetici con migliaia di articoli, decine di migliaia di documenti, centinaia di cantieri e centinaia di migliaia di movimenti. Registrare tempi mediani e p95, query, memoria ed errori sotto concorrenza. Concordare i limiti in base alla baseline.
- Ripetere [diagnosi.sql](diagnosi.sql) in sola lettura. Ricostruire le 16 righe ancora da verificare mediante origine, deposito e documenti. Simulare ogni correzione nel clone e quantificarne l'effetto. Nessuna bonifica economica o irreversibile senza approvazione, backup e ripristino provato.
- Eseguire lint, type checking, build completa, migrazioni su schema pulito e aggiornamento da versione precedente. Verificare compatibilità del client precedente. Rilasciare secondo il workflow autorizzato. In caso di duplicazioni, accessi indebiti o scostamenti sospendere l'attivazione, conservare il registro e applicare il ripristino collaudato senza perdere operazioni successive.
- Dopo il rilascio controllare saldi, anomalie, errori, cron e retry. Aggiornare checklist, matrice e report dopo ogni fase. Percentuale = sezioni completate e verificate / sezioni applicabili × 100. Il 100% richiede anche zero P0/P1 aperti, tutti gli scenari applicabili superati e verifica post-rilascio documentata.
