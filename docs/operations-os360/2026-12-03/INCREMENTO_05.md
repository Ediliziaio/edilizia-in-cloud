# Incremento 05 — Regia più semplice e copertura materiali nativa

4 dicembre2026, baseline141274c3a più lavoro locale preservato. Nessun push,
deploy, migrazione, invio, servizio a pagamento o modifica di dati reali.
Gli allegati sono invariati (SHA256 confrontati con inventario); rimane il piano
unitario, con le dipendenze di B18/B21/B22 e senza un secondo motore operativo.

## Regia principale, /azienda

La homepage ora mette **Da fare adesso** accanto al programma, con priorità
verificate e collegamenti alle azioni native. Agenda a timeline con Oggi/Domani/
7/14giorni e filtro per lavori, consegne e appuntamenti. Il menu Crea raggruppa
le creazioni consentite; spariscono durante verifica dei permessi o readonly.
Riepilogo numerico sobrio, dettagli operativi e stato delle fonti progressivi.
Grafico settimanale opt-in e lazy, escluso dall'import statico della homepage.
Nessun nuovo cruscotto finanziario, mappa caricata o libreria introdotta.

Il controllo browser iniziale ha riprodotto il difetto: banner errore insieme a
zero impegni, sette giorni liberi e “Niente di fermo”. Ora ogni fonte distingue
loading/ready/error/denied/partial: errore, dato troncato e permesso negato non
producono un conteggio zero. Il carico non si presenta come completo se mancano
fonti. Il vuoto conclusivo compare solo dopo una lettura completa verificata.

Query per attore/tenant/permessi/view-as, header azienda e AbortSignal; cache
precedenti non risorgono dopo revoca/errori. Sottofonti agenda indipendenti, niente
letture di materiali quando il modulo è negato. Nuovo percorso archiviate fresco,
senza cache condivisa per sola azienda. Le liste dettagli richiedono riscontro
corrente del server; righe scomparse non riappaiono dal parent. Il reader legacy
rimane compatibile. Cap agenda300/300/200 esplicito come partial, non totale.

La revisione indipendente ha riprodotto un ulteriore P2: parent disponibile ma
lettura dettagli fallita mostrava ancora “Nessuna commessa aperta”. Corretto e
riesaminato con lo stesso test; ora il vuoto è qualificato come lettura parziale.

## Materiali, B18 parziale

Riutilizzati `planMaterial`, `loadMaterialCoverage`, tabella MaterialiOperazione,
riserve, movimenti e procedure native. Adapter read-only: quantità richiesta,
quota assegnata da stock, quota riservata, acquisto in bozza/emesso, ricezione
fornitore e residuo del piano originale. Non prenota stock libero su ogni domanda,
non sottrae due volte le riserve e non crea movimenti/acquisti.

La quota da scorta può essere riservata o già prelevata: una riduzione della
riserva non autorizza un nuovo acquisto. L'eventuale differenza richiede verifica
sui movimenti. Fonte negata/assente/errore, unità ignota o incoerente e quantità
non valide rimangono da verificare. Coperti overflow anche dopo arrotondamento e
visualizzazione di quantità a sei decimali. Bozza non equivale a ordine inviato;
ricezione fornitore non certifica consegna o consumo in cantiere.

Nessuna nuova query, grant, funzione SQL o tabella di dominio. Non è un badge di
prontezza del cantiere e non chiude il ciclo logistico completo di B18.

## Backend locale e prove nel browser

Il test reale ha trovato anche un problema del laboratorio: i rewriter ufficiali
delle viste protette sostituiscono il pathname con `/rest/v1/...`, eliminando il
prefisso locale `/__os360`. La richiesta riceveva HTML dal frontend. Il launcher
ora serve anche gli alias nativi root tramite lo **stesso** bridge Host/Origin/
loopback e le stesse RLS. Nessuna modifica o esclusione dei rewriter del prodotto.
Il runner Regia usa ora anche le proiezioni URL effettive del frontend.

Fixture etichettate e idempotenti, create con vera identità GoTrue e RLS/trigger
attivi, nessun bypass. Regia: un lavoro programmato, una consegna prevista,
un ordine in ritardo, un cantiere oltre scadenza, una richiesta di assistenza.
Browser: filtri Domani+Consegne mostrano l'unica consegna prevista, grafico aperto
solo su richiesta; layout900px e desktop verificati, override viewport ripristinato.

Preview Materiali, creata tramite procedure native di commessa generale e riserva:
`/azienda/ordini/b3558f57-cdbf-4079-b9e7-019f16d241c5?scheda=cantiere&vista-cantiere=materiali&ambito-cantiere=__tutta__`.
La tabella reale mostra **20previsti,12pzriservati,8pzdaordinare**; nessun
ordine trasmesso. Seed ripetuto senza azzerare le prove successive.

## Verifiche e limiti

- 22test mirati fonti/hook/reader PASS;18UI Regia dopo la correzione P2 PASS.
- 63test materiali/regressioni PASS;14assert SQL/RPC con sessioni reali:
 20/12/8, replay stessa operazione, seconda richiesta sullo stock negata con
 PT409 e motivo atteso, altro tenant negato e rollback delle fixture di test.
- 8casi Regia su Auth/RLS e reader/proiezioni URL reali: tre fonti per admin e
 readonly, aziende estranee negate. Il modulo acquisti del readonly è realmente
 negato: nessun riepilogo derivato viene inventato da quell'assenza di righe.
- Revisione indipendente:63test/6file e letture native con rollback; un P2
 corretto. Nessun P0/P1 riprodotto rimane aperto nel perimetro verificato.
- Aggregato coordinatore: **1.558test/63file PASS**, TypeScript entrypoint UI e
 dipendenze reali PASS; ESLint69file,0errori e148warning. I conteggi dei set mirati
 si sovrappongono all'aggregato: non vanno sommati.

Build e riavvio finale sono registrati in
`work/operations-os360/increment05-validation.json` e `increment05-build-full.log`.

Restano aperti: prontezza comune B21 e adapter risorse/sicurezza/extra B19/B20,
integrazione completa Commessa/Programmazione/Mappa, ciclo logistico di resi/DDT,
regole operative configurabili di tutti i domini e scenari integrati S01–S14.
Nessun benchmark p95 generale del prodotto è dichiarato da queste prove locali.
Meta resta l'unico canale per le nuove automazioni OS; Locale non è stato esteso.
Provider vocali fissi e Realtime assente mantengono i limiti dell'incremento04.

### Chiusura del coordinatore

**Build completa PASS in184,13s**,248/248rotte prerenderizzate e249HTML
verificati,0errori e2avvisi SEO. Guard8192MiB RSS e1536MiB disco conservati;
nessuna build abbreviata o route esclusa. Dopo il riavvio a freddo del laboratorio:
80/80permessi,8/8reader/proiezioni URL e4/4launcher/readiness nuovamente PASS.
Server separato dal terminale e health Auth/PostgREST/Storage positivi.

La misura del solo chunk JS CompanyDashboard passa da40.977 a49.410byte:
la nuova gestione fonti/interfaccia aggiunge8.433byte. Questo **non** misura il
carico iniziale totale: il modulo del grafico e Recharts sono ora differiti.
Nessuna percentuale di miglioramento o p95 globale viene dedotta da tale misura.

Il riepilogo materiali è stato verificato anche nel browser della commessa reale
della fixture, non soltanto nel componente isolato. Restano distinti i limiti
logistici e di prontezza descritti sopra. Nessun servizio o dato online modificato.
