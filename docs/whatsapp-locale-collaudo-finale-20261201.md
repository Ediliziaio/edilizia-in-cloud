# WhatsApp Locale — completamento e collaudo finale del 1 dicembre 2026

## Perimetro e risultato

Questa verifica aggiorna il precedente rapporto di completamento. Sono state implementate le quattro lacune software lì indicate: PDF generati dalle schede e preventivatori specialistici, media nelle automazioni, storico consultabile a canale disabilitato e rimozione amministrativa documentata di un’opposizione. Nessun push, deploy, invio WhatsApp reale o attivazione remota.

## Spazio recuperato

Rimossi 23 alberi della cache di esecuzione npx, rigenerabili e non in uso: 4.986.122.240 byte recuperati. Lo spazio libero è passato da 918.827.008 a 5.904.949.248 byte (circa 0,86→5,50 GiB). Conservati documenti, sorgenti, configurazioni, dipendenze frozen utilizzate dal progetto, Playwright e runtime Supabase/Deno/Bun. Manifest delle sole cache rimosse e misurazione prima/dopo allegati. Per mantenere margine anche durante i controlli globali sono stati poi rimossi gli archivi di download npm e i pacchetti della cache npm di Deno, entrambi rigenerabili. Runtime installati, lockfile, configurazioni e dipendenze del progetto sono conservati; il controllo Deno frozen sui sei endpoint era già concluso positivamente.

## Funzioni completate

| Area | Comportamento implementato |
|---|---|
| Preventivi classici | Generazione PDF su richiesta dal renderer esistente e allegato nel composer; nessun invio automatico |
| Commessa | PDF della versione cliente, importi protetti dal permesso esistente; estrazione corretta del Blob dal risultato `{blob, filename}` |
| Preventivatori specialistici | Card condivisa per ristrutturazione, tetti, bagni, climatizzazione, elettrico, termoidraulico, pavimenti, piscine, serramenti e computo; stesso bridge e renderer già esistenti |
| Snapshot documento | Nome/recapito/titolo e dati B2B coerenti con il PDF preparato; vecchia copia rimossa se la rigenerazione fallisce |
| Cambio destinatario | Telefono congelato prima della generazione e confrontato lato server; errore 409 se il recapito cambia, senza usarlo come override |
| Storico | Consultabile con autorizzazione al record anche quando il canale è spento/sospeso; moduli chiusi non richiedono rigenerazione o scritture |
| Media nelle automazioni | JPEG, PNG, WebP e PDF fino a 8 MB; didascalia facoltativa fino a 1024 caratteri; upload privato tramite endpoint, scelta esplicita di tenant/sessione |
| Integrità allegati | Magic bytes, dimensione e SHA-256 verificati; FK composita e percorso tenant/sessione; nessun URL arbitrario |
| Coda e pulizia | Invio attraverso il normale handler con request_id del job; nessuna ripetizione di esiti incerti; metadati idempotenti conservati anche dopo eliminazione del file |
| Retention media | Scadenza asset 90 giorni o policy aziendale più breve, esclusione dei job attivi, lease e verifica corrente prima della rimozione |
| Opposizioni | Ricerca Super Admin, nuova richiesta documentata e confermata; versione monotona che respinge conferme superate da un nuovo STOP; audit atomico |
| Consensi e code | Rimozione opposizione non concede consenso marketing e non riapre invii annullati |
| Impostazione retention | Null esplicito inviato dalla UI disattiva la pulizia; campo omesso conserva la policy; limiti e policy registrati nell’audit |

La generazione PDF richiede un recapito valido sulla scheda. Se il recapito visualizzato differisce da quello salvato nel contatto collegato, il server blocca l’invio: aggiornare la scheda e preparare di nuovo il documento. I PDF specialistici rappresentano la copia del momento della preparazione, dichiarata nel composer; nessuna promessa di sincronizzazione automatica.

## Revisione indipendente

Sotto-agenti separati hanno implementato PDF e automazioni; un revisore non autore ha riesaminato PDF, storico, asset, cleanup e opposizioni. I rilievi sono stati corretti e riverificati: metadata B2B omessi, snapshot destinatario incoerente, storico moduli chiusi nascosto, lock SQL sul lato nullable di un join, policy retention modificata dopo claim, recapito PDF cambiato sul backend. Il controllo TypeScript del coordinatore ha inoltre trovato e fatto correggere l’adattatore Blob della commessa.

Nessun P1 residuo individuato nel perimetro esaminato. I test impiegano SQL reale PGlite e provider simulati; non certificano la rete, il gateway o le policy effettivamente installate sul database remoto.

## Build e verifiche finali

Esecuzione reale `npm run build` **conclusa con exit 0 in 155,03 secondi**, sul codice applicativo del commit `7a117021b`. Nessuna route esclusa e nessun passaggio saltato: security gate, generatori, bundle, public asset/PWA, browser, prerender, verifica SEO e generazione route.

- 13.445 moduli trasformati; bundle in 81,85 secondi.
- 248/248 rotte prerenderizzate; verifica di 249 HTML, 0 errori e nessun title/description duplicato.
- Due avvisi SEO preesistenti: shell privata `app.html` senza canonical/og:title coerente e titolo di un articolo blog lungo 77 caratteri. Non sono errori della pipeline né modifiche introdotte da WhatsApp.
- Picco RSS aggregato dell’intera pipeline: 7.936.507.904 byte (circa 7,39 GiB); spazio libero minimo: 5.223.043.072 byte (circa 4,86 GiB). Nessun arresto per limiti.
- Corretto e riverificato anche un errore macOS EPERM nel cleanup di un gruppo già terminato. Il fallback controlla i processi effettivamente rimasti e mantiene l’arresto dei figli in caso di superamento delle risorse; i relativi test e le due fixture indipendenti sono verdi. Il limite RSS del bundle include Tailwind e Bun, con margine fino a 8 GiB.

| Verifica | Esito finale |
|---|---|
| Backend SQL/API/autorizzazioni/coda/media/STOP/retention | 164 test superati, 7 file |
| UI, moduli PDF, regressioni WhatsApp/automazioni e controlli endpoint | 1.278 test superati, 51 file |
| Script build | 13 test superati |
| Strumenti CI: confronto soglie lint e gestione preview | 3 test superati |
| Totale suite locali | **1.458 test superati** |
| TypeScript mirato ai flussi modificati e dipendenze | exit 0 |
| TypeScript globale, comando ufficiale `npm run typecheck:ci` | **0 errori, soglia 0, exit 0** |
| Runtime Deno frozen | sei endpoint verificati, exit 0 |
| Lint globale | 12.700 sorgenti, zero regressioni rispetto alla baseline CI |

Il censimento degli endpoint riconosce ora la factory condivisa del webhook aziendale protetta da HMAC, con lo stesso criterio già usato per altre factory autenticate; il webhook non è stato dichiarato pubblico. Le prove negative della firma e i 306 test del censimento sono verdi. Il primo controllo TypeScript globale ha rilevato 39 errori: 37 nei mock/fixture e due annotazioni nullable/ritorno nei moduli condivisi. Sono state corrette le firme dei mock, i risultati nullable del trasporto di test e le annotazioni, senza modificare la baseline. La verifica mirata dell’intero insieme corretto è verde. La riesecuzione globale ufficiale con Node è conclusa con **0 errori di tipo (soglia 0), exit 0, in 327,74 secondi**, senza alzare la baseline. Un precedente tentativo globale con Bun è stato interrotto senza esito e non viene contato fra le verifiche superate.

Questi 306 sono già compresi nei 1.278 e non vengono sommati due volte. I controlli indipendenti non vengono sommati nuovamente al totale.

Il lint globale è stato ripetuto in tre partizioni disgiunte con le stesse versioni, configurazione, filtro dei file versionati e funzioni di conteggio/confronto della CI. Sono state corrette due violazioni nei test (prefer-const e import inutilizzato), senza modificare la baseline. Esito finale: 733 errori pregressi e 3.599 avvisi, **zero nuove regressioni**. Questo non equivale a dichiarare pulito tutto il codice storico.

I successivi aggiornamenti al commit compilato riguardano il censimento di test e questa documentazione, senza modifiche al JavaScript applicativo. Due annotazioni nei moduli condivisi sono state confrontate dal revisore prima/dopo la rimozione dei tipi: output JavaScript identico.

## Ciò che resta prima dell’attivazione

Il vincolo senza push/deploy è rispettato. Le migrazioni e i sei endpoint devono essere pubblicati in una fase successiva autorizzata; cron e reporter VPS devono essere configurati. Serve poi il collaudo reale su due tenant e telefoni distinti: QR simultanei, ricezione/media/vocali, ricevute, timeout, sospensione/revoca, riavvio e riconnessione, retention, capacità e VPN. Le prove locali non sostituiscono questi passaggi.

Solaria Edilizia (`3f52a5ed-0b4f-4f8f-8b92-a13f3361e474`) e Demo Azienda 2 S.r.l. (`d2000000-0000-4000-a000-000000000002`) non sono state abilitate. Nell’ultima verifica remota in sola lettura il nuovo schema non era ancora presente. Dopo pubblicazione e collaudo positivi, l’abilitazione resta selettiva sulle sole due aziende dal Super Admin.

La copertura PDF riguarda gli export dei percorsi indicati, non nuovi renderer per documenti fiscali, SAL, DDT o simulatori autonomi. Interfaccia multi-numero, carico fino a 500 sessioni e configurazione commerciale automatica restano estensioni future previste dal brief, non abilitate da questo intervento.

## Stato della consegna

Tutti i controlli locali sopra elencati sono conclusi. La build frontend conserva esattamente il codice applicativo verificato: dopo il commit compilato sono cambiati i test, la documentazione e due annotazioni TypeScript nei moduli backend. Il revisore ha verificato l’identità del JavaScript prodotto prima/dopo le due annotazioni, e la consegna ripete automaticamente questo confronto. Non è stato alterato il codice frontend dopo la build.

Le sei versioni di migrazione della funzionalità sono univoche; SQL e grant sono stati eseguiti nelle suite backend. Non è stato ricostruito l’intero storico del database di produzione né eseguita la CI remota, coerentemente con il perimetro locale e con il divieto di pubblicazione. Prima dell’attivazione resta il collaudo operativo remoto descritto sopra.
