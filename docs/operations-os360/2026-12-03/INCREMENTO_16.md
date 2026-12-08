# Incremento 16 — orari e risorse prima dell’aggiunta

5 dicembre 2026. Solo locale, Demo Azienda 2 sintetica, nessun push/deploy.

## Comportamento

Nel catalogo Aggiungi alla giornata la scelta del cantiere prepara un draft;
solo il comando finale inserisce l'intervento. Lo stesso passaggio copre
attività libere, ritiri diretti e commesse appena create. Il componente puro
PreparaIntervento riusa persone, mezzi e interventi già letti per la giornata,
senza nuove query. Orari e risorse sono facoltativi per una bozza; intervalli
invalidi sono bloccati, assenti noti non selezionabili e selezioni diventate
non valide devono essere rimosse esplicitamente. Sovrapposizioni prudenziali
riusano il confronto temporale esistente, senza certificare disponibilità.

Conferma limitata a sei campi: inizio/fine, persone, mezzi, capo e momento.
Identità, commessa, indirizzo, coordinate, note e fabbisogno sono conservati dal
percorso originario. Nessuna aggiunta prima della conferma; blocco del doppio
submit, whitelist e rilettura del contesto corrente al commit. Callback di
precedenti aperture o ambiti sono invalidate. Un rifiuto esplicito mantiene il
modulo riprovabile. Focus sul titolo e scroll all'inizio del nuovo passo;
Indietro torna a un controllo visibile, senza aprire la tastiera mobile.

La creazione nativa di una nuova commessa resta un'operazione distinta: prima
viene creata, poi si prepara l'intervento. L'avviso chiarisce che chiudere la
programmazione non elimina la commessa. Tornando alla scelta non si ricrea.
Le azioni batch preesistenti restano flussi distinti, fuori da questo catalogo.

## Correzioni emerse nella revisione indipendente

1. Giornata iniziale non pronta: catalogo e conferma bloccati per evitare una
   chiusura senza inserimento quando il changer non dispone ancora della base.
2. Risposta di creazione tardiva: token di apertura, ambito e contesto committed
   impediscono di ripopolare un draft chiuso, anche dopo chiusura/riapertura.
3. Focus perso su Indietro: riprodotto nel browser e corretto nei due percorsi.

Ack booleano al callback è una difesa aggiuntiva, non un bug reale riprodotto.
Gli invia() dei due moduli originari e i reader/helper nativi restano invariati;
nessuna nuova migrazione o policy. Autori separati modulo/integrazione e
revisore indipendente.

## Verifiche eseguite

106 test indipendenti in 6 file PASS e 5 ResourcePanel del coordinatore PASS:
111 casi distinti / 7 file dopo i due test aggiuntivi di Indietro.
I casi degli autori sono sovrapposti, non sommati.
Typecheck mirato finale PASS; lint di 4 componenti: 0 errori/avvisi. Non è
stata rieseguita l'intera suite storica. Build completa exit 0: prerender
248/248, verifica 249 HTML, 0 errori e 2 avvisi SEO preesistenti.
Launcher nativo 2/2 PASS; dati verificati anche dopo il riavvio.

Browser reale: dopo ricarica del frontend aggiornato, nuovo passo prima
inserimento, scelta 14:30–15:30, due persone e un mezzo. I campi time non erano
impostati da fill del controllo CUA; usato setValue del campo nativo e verificati
anche dopo rerender. API nativa con GoTrue/RLS conferma assenza dell'intervento
prima della conferma e persistenza delle scelte dopo. Prova sulla giornata
sintetica separata 10 dicembre, bozza v1: due interventi (proposta fissa già
presente nel planner e nuovo intervento Posa materiali). Nessuna pubblicazione
o invio provider. Mezzo intenzionalmente dimostrativo: non viene dichiarato pronto.

La prima prova aveva cliccato una pagina ancora caricata con la vecchia versione,
che aggiungeva subito. Rimossa solo tale aggiunta dal 2 dicembre; la ricarica
immediata aveva interrotto l'autosave della rimozione. Il ripristino finale è
stato eseguito tramite RPC nativa con versione controllata, verificando che ci
fosse una sola aggiunta extra del test e conservando integralmente i quattro
interventi originari. Giornata principale: bozza v3, quattro interventi originali.
Evidenze: increment16-restored-main-day.json e native-before/after-confirm.json.

Il progetto OS360 completo resta parziale. Nessun dato cliente reale, nuovo
cantiere reale o automazione di produzione modificati per questa prova.

## Chiusura

Source freeze di 14.533 file invariato dopo la build. Prontezza della giornata,
revoche e callback tardive controllate prima dell'inserimento; nessuna modifica
ai grant, alle migrazioni o alle nuove automazioni Meta. Il modulo non pubblica
la giornata e non invia messaggi. Esiti e limiti in
work/operations-os360/increment16-validation.json; revisione indipendente in
work/operations-os360/20261205-increment16-independent-review.md.


La copia browser in attesa, lasciata dal test interrotto, continuava a segnalare
Non salvato pur con contenuto nativo ripristinato. Ripulita attraverso il flusso
esistente di conflitto/Ricarica la sua versione: il tentativo locale è stato
rifiutato dal controllo versione e non ha alterato il server. Controllo finale:
bozza principale v3/4 interventi e capo originario conservato, etichetta Salvata
per tutto l'ufficio e nuovo passaggio aperto senza conferma. Nessuna modifica
a sorgenti o policy per ripulire lo stato del browser.
