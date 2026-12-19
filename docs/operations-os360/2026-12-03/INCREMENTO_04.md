# Incremento 04 — backend nativo, permessi, conferme e Campo

4 dicembre2026. Main locale fast-forward `28899e715`→`141274c3a` (16commit),
con modifiche di lavoro conservate e backup precedente. Nessun commit, push,
deploy, DDL/DML remoto, automazione di produzione o dato reale usato per prove.

## Il risultato e il limite del piano

Backend e permessi sono verificati nel perimetro del laboratorio: non si dichiara
completa la matrice di ogni endpoint del gestionale, né l'intero OS360. La matrice
MP00–12 in `VERIFICA_COPERTURA_2026-12-04.md` distingue quanto esiste, gli incrementi
provati e quanto manca. Materiali/risorse, prontezza comune e le nuove integrazioni
trasversali Regia/Commessa/Programmazione/Mappa restano prevalentemente aperte.

## Backend locale

Nuovo database sintetico da **6.726 migrazioni canoniche**, zero patch differite,
74fondazioni Storage e81controlli cron. PostgreSQL17.11, GoTrue2.197,
PostgREST14.4 e Storage1.84.19, immagini ufficiali già disponibili. Servizi nella
rete Docker `none`, cron spenti. Nessun export hosted o cliente copiato.

Ripristinate proprietà Auth per il ruolo piattaforma, checkpoint Storage ufficiali,
USAGE dello schema Storage; preservati grant di colonne e viste native Campo.
Candidato `os360-request-guard.sql`: sessione effettivamente attiva e header azienda
valido, senza ricadere sull'azienda home dopo una selezione non autorizzata.

**80/80 prove HTTP native**, nove identità GoTrue, due tenant: letture/scritture,
ambiti personali/team, colonne economiche negate, readonly/blocco, membership
revocata e sessione eliminata con JWT invariato, metadata contraffatti, anon e
service role legittimi. Readiness negativa2/2. Le80 prove non certificano tutti i
moduli, Realtime o ingressi non coperti. Rapporti e JSON in work/operations-os360.

## Conferme persistenti e automazioni

Riutilizzati `ai_action_proposals`, audit, builder e worker esistenti. Snapshot e
hash, scadenza, CAS, sessione/ACL correnti e receipt prima degli effetti. Sei
modalità, capability server schema2; modalità conferma abilitate solo con backend
compatibile. DTO canonico obbligatorio per mostrare ciò che sarà eseguito.

Perimetro iniziale eseguibile: **task con assegnatario esplicito** e **testo Meta
letterale al contatto sorgente**. Variabili/template e altre azioni non certificate
restano bloccati. Il bot e le nuove automazioni OS usano Meta/Business API;
WhatsApp Locale resta fuori da queste nuove integrazioni.

Tre criticità indipendenti riprodotte e corrette: preview di fonte archiviata o
revocata, alias che mostravano un testo diverso dall'effetto, downgrade della
policy dopo claim che aggirava lo snapshot. Un probe privato booleano sotto il
ruolo SQL authenticated controlla anche le RLS reali della fonte; nessun nuovo
grant sulle tabelle. Card generiche non espongono i payload privati OS.

Candidati `operations-approvals*.sql` applicati atomicamente alla sola fixture.
**366test/8file**,28verifiche native e10sul replay completo nel rapporto autore;
6canonical+2reproindipendenti+caso permesso Contatti negato rieseguiti dall'owner.
Nessun invio Meta reale: la rete provider è bloccata.

## Campo e voce

Fine giornata legge DTO server autorizzati per tenant/utente/giorno/commessa e
squadra. Risposte materiali condivise con revision/CAS, receipt/replay e conflitto
esplicito. La coda locale non equivale a richiesta inviata, acquisto o consegna.
Rilettura server riuscita obbligatoria prima di scartare un conflitto.

Audio+UUID persistono prima dell'upload/provider; “Riprendi” ritenta il salvataggio
anche con UUID già assegnato. Quota IndexedDB esaurita blocca il parse. Claim e
ricevuta impediscono la ripetizione del provider dopo esito incerto; risultato
crea solo una bozza propria non approvata. Safety alert separato e solo service.

17prove native Campo e102test mirati nel rapporto; correzione durabilità con test
indipendente e21mirati. E2E GoTrue→Storage→callback parser originale→receipt→bozza,
replay stessa bozza PASS. **Provider e pagamento locali sono fixture fisse**,
segnalate anche nella barra UI: l'audio non viene trascritto e non c'è spesa.

## Cosa è stato visto nel browser

Frontend ufficiale `http://127.0.0.1:8086/azienda/attivita?tab=regia`:
127task iniziali, pagina1–50 e51–100, conteggi server. Profilo Capocantiere:
Fine giornata iniziale revisione0, “Non serve altro”→ricevuta server revisione1.
Profilo Amministratore, flusso locale7101→Impostazioni: DTO canonico, conferma
persistente; worker originale ha completato la coda e creato una sola task con
titolo/assegnatario/priorità previsti. Un secondo polling non l'ha duplicata.

Barra di collaudo con link Regia/Approvazioni/AppCampo e nove profili sintetici.
Il ruolo è realmente autenticato e sottoposto a RLS; la selezione del laboratorio
non viene inclusa nella build di produzione. `start.mjs` avvia il server separato
dal terminale e verifica i servizi, così rimane raggiungibile dopo la chat.

Realtime non avviato; aggiornamenti con polling/reload/sync. Altri servizi non
collegati falliscono esplicitamente senza inoltri online. Viste aziendali complete
non sono garantite da una fixture minima. I vecchi riferimenti ad Auth finta/no
Storage negli incrementi precedenti descrivono il laboratorio storico6547.

## Revisione e verifiche finali

Revisione separata: quattro bug riprodotti e riesaminati (tre approvazioni e
persistenza voce),39test e4checkSQL indipendenti verdi. Nessun P0/P1 riprodotto
rimane aperto nel perimetro della revisione; non è una certificazione globale.

Il coordinatore registra i risultati finali in
`work/operations-os360/20261204-native-final-validation.json` e il log build
`20261204-native-final-build.log`. Questi risultati prevalgono sui verdi storici.

### Esiti conclusivi del coordinatore

- **1.457 test applicativi /55file PASS**; TypeScript sugli entrypoint UI coinvolti
  e dipendenze reali PASS; Deno sui quattro ingressi completi (Meta processor,
  process-automation, parse-rapportino-ai, whatsapp-send) PASS, senza cambiare lock.
- ESLint sui65file elencati nel manifest:0errori,160warning (anche path Edge
  esclusi dal lint generale, verificati separatamente con Deno). Non dichiarato
  lint privo di avvisi né test dell'intero repository.
- **Build completa npm run build PASS in167,95s**:248/248rotte prerenderizzate,
 249HTML verificati,0errori e2avvisi SEO. Il primo tentativo si è fermato sulla
  riserva disco; rimossa ulteriore cache inattiva, secondo PASS con i medesimi
  guard8192MiB RSS e1536MiB disco. Nessuna route esclusa o build abbreviata.
- Archivi temporanei di strumenti/fixture locali ripristinati e verificati per
  hash/modalità/link; dipendenze gateway31.924voci identiche. Circa3,1GiB liberi
  dopo il riavvio del laboratorio, nessun documento/progetto utente eliminato.
- Corretto e provato anche l'avvio a freddo: attesa database prima del setup dei
  servizi, launcher separato dal terminale, health Auth/REST/Storage. Dopo stop
  reale dei servizi/database: riavvio PASS e matrice HTTP80/80 nuovamente PASS.
- Browser finale: Regia128task, ricerca trova l'unica attività creata dalla conferma;
  builder→Impostazioni mostra **Eseguita** dopo reload. Due tab lasciate aperte.
  Barra locale permette di selezionare Capocantiere e aprire AppCampo.

Il launcher e i componenti del laboratorio di sviluppo non sono parte della
build pubblica. Il progetto completo dei13master rimane parziale, come indicato
nella matrice di copertura; nessuna modifica è stata pubblicata online.
