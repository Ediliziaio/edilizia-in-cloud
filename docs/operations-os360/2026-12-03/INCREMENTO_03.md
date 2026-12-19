# Incremento 03 — Meta, conferme multiple, Attività e backend locale

4 dicembre 2026. Allineamento locale fast-forward dal main10d128286 al main28899e715,
conservando tutte le modifiche locali; cinque commit nuovi integrati senza conflitti.
Backup binario del diff e stato precedente in work/operations-os360/pre-alignment-20261204.*.
Nessun commit, push, deploy, DDL/DML remoto, invio o attivazione online.

## Comportamento verificabile

B10 usa le sessioni e le operazioni WhatsApp esistenti: proposte distinte, anteprime
congelate, selezione singola, CAS prima degli effetti, revisioni e invalidazione su
cambi di identità/permessi/configurazione. Una nuova intenzione non sostituisce una
proposta attiva; solo una correzione esplicita può cambiarla. I retry non autorizzano
una seconda esecuzione. Resta da certificare l'estrazione semantica completa dei
messaggi misti e dei percorsi deterministici di tutti gli otto domini del piano.

B06/B07 aggiungono policy opt-in nel builder e worker esistenti: OFF iniziale,
simulazione senza iscrizioni e automatico con allowlist ristretta. Solo Meta per i
nuovi flussi OS; Locale legacy resta distinto. Configurazione corrente e versione
sono rilette prima degli effetti; quota non verificabile rinvia il passo. Le modalità
manuale/proposta/approvazione restano disabilitate finché manca una ricevuta server.
Mancano ancora gerarchia completa tenant/ufficio/commessa e catalogo di tutti i moduli.

B16 elimina il download integrale dalla Regia UnifiedTasks: RPC invoker con conteggi
sulle righe autorizzate, massimo50 ID, lettura dei soli task della pagina. Ricerca,
ordinamento, stati custom e metadati sono globali nel database. Cache non riutilizzata
come autorizzazione dopo errori o durante verifica del dettaglio. CSV e altre viste
indicano esplicitamente la pagina corrente; calendario/statistiche completi per
periodo rimangono un'evoluzione, non sono dichiarati aggregati globali. Il candidato
SQL resta fuori dalle migrazioni canoniche: necessario replay con policy complete
prima di un eventuale rilascio, che non è autorizzato in questo incarico.

## Demo Azienda 2 locale

Frontend ufficiale, senza mock dei componenti o sostituzione del ruolo nell'app:
http://127.0.0.1:8086/azienda/attivita?tab=regia.
Identità sintetica e PostgreSQL17 nativo, database os360_demo_local su6547. Nessun
dato cliente copiato. 125 attività iniziali; scritture task e impostazioni bozza Meta
persistenti sotto RLS di fixture, con CAS sui timestamp senza perdere microsecondi.
Il log locale delle attività non è un invio remoto. Pubblicazione della bozza Meta
negata anche dai grant SQL. API non implementate falliscono esplicitamente.

Bozza reale nel builder: /azienda/marketing/automazioni/d2000000-0000-4000-b000-000000007001,
scheda Impostazioni. Browser: salvata Simulazione + Crea attività; ricaricamento
confermato entrambi i valori. Regia: verificate pagina1–50 e51–100 di125.

Non è lo stack Supabase completo: Auth di fixture, Realtime/Storage non collegati,
nessun provider Meta reale o AI a pagamento nel collaudo. I moduli non collegati
possono mostrare fonti non disponibili. Isolamento via URL API locale, middleware
allowlist, proxy vuoti, CSP default-src self e nessun inoltro cloud. Usare8086, non
il vecchio8080 collegato ad altri servizi. Istruzioni in dev/operations-os360-local/README.md.

## Revisione e verifiche

Rapporti di implementazione separati in work/operations-os360/20261204-{governance,
meta-batch,pagination}.md; revisione indipendente 20261204-independent-review.md.
Il coordinatore registra esiti finali, versioni e limiti in 20261204-validation.json.
La fixture nativa dimostra gli specifici invarianti testati, non tutte le policy
aziendali/impersonificazione della produzione. Non si dichiara completato tutto OS360.

## Esiti finali del coordinatore

- 1.415 test applicativi /50 file PASS; TypeScript6 entrypoint UI e dipendenze reali PASS.
- Deno3 ingressi completi (processor Meta, worker automazioni, parser rapportino) PASS,
  con --no-lock --node-modules-dir=none; dipendenze frozen e lock invariati.
- ESLint39 file applicativi/shared senza errori.
- PostgreSQL nativo:16 verifiche paginazione su50.000 righe +19 verifiche candidato fiscale PASS;
  nessun replay integrale delle policy di produzione dichiarato.
- Backend isolato:17 prove PASS, ripetute anche dopo le prove browser.
- Build completa npm run build PASS in177,76s:248 rotte prerenderizzate,249 HTML verificati,
  zero errori e2 avvisi SEO preesistenti. Primo tentativo arrestato correttamente dalla
  riserva disco1536MiB; secondo riuscito senza indebolire i guard. Cache rigenerabili liberate,
  anteprime ferme durante il picco;31.924 voci delle sole dipendenze gateway inattive
  temporaneamente archiviate e ripristinate con contenuti/permessi/link identici.
- Browser finale su8086: creata una nuova attività sintetica (totale126), ricercata,
  cambiata in Revisione e ritrovata dopo reload; audit nativo persistito (due eventi).
  Bozza Meta ancora draft/Simulazione dopo riavvio. Regia e impostazioni lasciate aperte.
- Fonti produzione invariate durante la build. Cache Vite8086 dedicata, separata dai
  terminali concorrenti; launcher finale e API ricontrollati. Nessun push/deploy o effetto online.

Le prove e i limiti sono riproducibili dai rapporti e da 20261204-validation.json;
il piano integrale, le approvazioni server e il collaudo Meta di tutti i domini restano aperti.
