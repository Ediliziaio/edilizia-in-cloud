# Incremento 01 — implementazione esclusivamente locale

Baseline 10d1282863a175e12f4b4d2ac625e8a4d60992b3, branch codex/operations-os360-audit-20261203. Autorizzazione: implementare il piano per incrementi, migliorando interfaccia e prestazioni, senza push/deploy o dati reali di prova. Bot e nuove automazioni solo Meta / Business API. Nessuna automazione Locale nuova.

## Modifiche applicative

- WhatsApp: operation.id già persistito identifica ogni azione; task/allegato non collidono più sul singolo messaggio; provenienza conservata, retry e compatibilità storica verificati sotto fixture. B05 parziale, B09 patch locale; sessione multi-conferma B10 ancora aperta. [Dettagli](incremento-01/implementation-whatsapp.md).
- Campo: DTO unico frontend/edge conserva fatti validati di sicurezza/incidente/qualità/lingua; UI evidenze separata dal testo pubblico; audio salvato prima del parse con azienda effettiva/utente/commessa/giorno, ripresa esplicita, protezione risposte tardive. Esito alert vero soltanto dopo RPC valida. Receipt server e dedup incidenti distinti restano aperti. [Dettagli](incremento-01/implementation-campo.md).
- Attività: picker dipendenze cerca sul server con limite 51, testo letterale e debounce; chiavi cache azienda+task+ricerca, errori distinti dal vuoto, dati precedenti oscurati dopo lettura negata, comandi esclusi in sola lettura. Non è verifica dei cicli DB.
- Regia Attività: massimo 50 righe DOM nella lista, selezione per pagina conservata nel cambio pagina, reset sul filtro, reorder disabilitato su insieme non interamente visibile; errori di scrittura reorder non ignorati. Viste pesanti lazy, dataset team non richiesto dalla sola giornata personale, deep link conservati. Rimossa richiesta di importi economici inutilizzati dagli embed. Il loader continua a leggere tutte le pagine: **B16 server e aggregati non completato**.
- Design: indicatori con gerarchia visiva, selezione esplicita, navigazione pagina accessibile, layout responsive e rispetto della preferenza di movimento ridotto. Filtri di revisione/completate nella settimana basati sugli stati semantici aziendali. Non misurato un miglioramento p95 né dichiarato ridisegno completo del prodotto.

## Sicurezza e dati

Matrice iniziale15 ingressi/30file e PostgreSQL17.11 su loopback6547 con soli dati sintetici. Il problema del cestino fiscale è riprodotto e un adapter dedicato passa19 prove native con factory/trigger reali; helper autorizzativi ancora sintetici. SQL candidato fuori supabase/migrations, **non pronto per produzione** finché confronto policy reali e replay completo rimangono aperti. Nessun grant generale, RPC pubblica resta INVOKER. [Dettagli](incremento-01/implementation-security.md).

B30 è diagnosi: contratto di lettura coda Locale coerente nel repository; mancano status/errore runtime per attribuirne la causa. Nessun fallback alle tabelle grezze. [Dettagli](incremento-01/diagnosi-coda-locale-b30.md).

## Prove durante le modifiche

- WhatsApp: 58 test/3file PASS; Deno2entrypoint PASS; index globale bloccato dalla dipendenza preesistente pdfjs-dist nel set congelato.
- Campo: 690test/11file PASS, Deno parser/DTO/helper PASS, ESLint14file PASS.
- Sicurezza:19 prove PostgreSQL native e47testVitest/5file PASS.
- Root UI/helper:11test/3file PASS (prima di due ulteriori casi CSV/50k); include dataset125task con50righe montate, navigazione/selezione/ricerca/deeplink; revoca errore prima rosso poi verde. Sono fixture jsdom/provider simulati, non prova dispositivo/backend Supabase completo.
- Root ESLint:0errori sui quattrofile interessati; warninglegacy registrati separatamente. Baseline UnifiedTasks aveva2errori, ora0. Nessuna soglia cambiata.

I conteggi dei gruppi possono sovrapporsi: non sommare senza confronto dei percorsi. [Revisione indipendente](incremento-01/review.md) conclusa: cinque rilievi corretti e riesaminati; nessun P0/P1 aperto rilevato nel perimetro incrementale. Non è certificazione globale del prodotto.

## Build e risorse

Due tentativi della build completa si sono fermati per riserva disco. Nessun abbassamento del guard. Ripulite soltanto cache rigenerabili inattive (download npx selezionati, Vite non in uso, installer aggiornamento Sparkle inattivo); sorgenti, profili browser, dati cliente, dipendenze congelate e altri lavori conservati. Manifest nei file work/operations-os360/cache-*.json. Tre tentativi fermati dalla riserva disco; quarto tentativo completato con exit0: bundle completo, prerender, verifica249pagine pubbliche (247OK,2warningSEO,0errori) e routegenerate. Guard invariato: RSSmassimo8192MiB, riserva1536MiB; peakRSSalberoprocessi6.859.309.056byte, minimodisco2.162.421.760byte, bundle113,4s. Il piccolo fixCSV successivo e B14 richiedono la build finale aggiornata, ancora da registrare.

## Stato del piano

Questo incremento non completa i31work package. Backlog aggiornato distinguendo patch verificate, prove native limitate e parti ancora aperte. Priorità successiva: replay/policy nativi completi e matrice revoche, receipt server voce e fine giornata, multi-conferma Meta, query/aggregati task server; poi integrazioni dominio e prontezza comune. Non introdotti motori paralleli, tracking live o nuove automazioni di produzione.


## Verifica estesa e visiva del coordinatore

Regressione unica: **40file / 1.320test PASS**, exit0, elenco riproducibile in work/operations-os360/regression-files.json, log regression.log. I test autonomi dei gruppi e quelli del revisore sono sottoinsiemi/sovrapposizioni, non vanno sommati. Ulteriori due casi UI: esportazioneCSV disattiva senza dataset e fixture50.000attività con50righeDOM,201letturesimulate;6casi unifiedTasksLocal PASS. Le201letture sono ora osservate nel fixture del loader, non benchmark della rete/DB.

TypeScript mirato sui4entrypoint UI e sulle dipendenze reali: `node --max-old-space-size=3072 node_modules/typescript/bin/tsc --noEmit -p work/operations-os360/typecheck-ui.json --pretty false`, exit0. Nessuno shim autorizzativo o modello DB sostitutivo. Non è typecheck globale di tutti i file del repository.

Anteprima locale dei componenti effettivi TaskStatCards/VoceEvidenze, lingua sostituita soltanto nel laboratorio e dati sintetici, senza Supabase: controllo browser a1280e390pixel, selezione review-stage verificata, testo di sicurezza separato e leggibile, viewport ripristinato. Non è collaudo dell’intera app autenticata né offline reale su telefono. Laboratorio temporaneo work/operations-os360/ui-preview, porta8084.
