# Completamento WhatsApp Locale — 1 dicembre 2026

> Rapporto storico: gli sviluppi successivi sono descritti in [collaudo finale](whatsapp-locale-collaudo-finale-20261201.md).

## Risultato e stato di rilascio

Implementazione locale ampliata con sotto-agenti e revisione indipendente. Nessun push, deploy, invio WhatsApp reale o attivazione remota. Il pacchetto non è ancora certificato per il rilascio: la pipeline completa deve terminare e mancano le prove sul gateway reale.

## Funzioni aggiunte

- Nodo aziendale nelle automazioni, coda persistente, sessione e provider espliciti, finestre di invio, consenso marketing, annullamento, controlli aggiornati al dispatch e tentativi limitati. Un esito incerto non viene reinviato automaticamente.
- Invio testo/foto/PDF allegato e storico contestuale da cliente, opportunità, appuntamento salvato, preventivo classico, commessa, fornitore, operaio e squadra. Destinatario risolto dal server e record letti con JWT/RLS dell'utente.
- Gli operatori con “solo i propri” accedono alle azioni native autorizzate; inbox e invii aziendali generici sono bloccati. Gli operatori in sola lettura non possono inviare.
- Ricevute consegnato/letto monotone, anche anticipate o tardive. Ricevuta positiva può chiudere un job incerto senza reinviarlo.
- STOP/UNSUBSCRIBE/DISISCRIVIMI/BASTA normalizzati, registro azienda/telefono anche senza contatto CRM, cancellazione dei job pendenti e blocco invii successivi. STOP firmato viene applicato anche durante sospensione del canale. Nessuna riattivazione automatica con START.
- Retention esplicitamente configurabile e disattivata di default, eliminazione media confermata prima dei dati, tombstone opachi per evitare reinvii, lease condiviso con gli invii e verifica della policy prima della cancellazione. Policy conservata dopo eliminazione azienda. Modifica policy bloccata durante una pulizia attiva.
- Monitor con nomi aziende, filtri coerenti per stato/periodo, contatori, alert e telemetria reale. Metriche assenti o scadute restano ignote; nessuna attestazione VPN inventata.

## Build

La precedente compilazione Node esauriva lo heap sul grafo completo. Il launcher usa Bun --smol, Tailwind in un processo separato, esclusioni dei soli dati/test/tipi dal rilevamento classi e copia public indipendente con CoW quando disponibile. Nessuna route prodotto esclusa. Guardia memoria include i processi figli, arresta il gruppo con escalation e rifiuta output sovrapposto a public.

Prova bundle completa: 13.444 moduli, 116,56 secondi, RSS misurato del processo principale 5,57 GB. Questa prova precede gli ultimi cambiamenti e non equivale alla pipeline finale. La successiva pipeline reale ha superato security gate e generatori, poi si è fermata per spazio disco insufficiente. Disponibili circa 0,85 GB, inferiori al minimo configurato 1,5 GB. Prerender e verifica finale restano da eseguire; nessun processo di build lasciato attivo e nessuna pulizia dei dati dell'utente.

## Verifiche e revisione

Main incorporato: `0783ec41c724fe6cc0c7ca0ab2a69e45261df51b`, senza conflitti.

| Controllo finale | Esito |
|---|---|
| Backend SQL/API/autorizzazioni/queue/STOP | 133 test superati, 5 file |
| Interfaccia e runtime automazioni | 41 test superati, 8 file |
| Regressioni WhatsApp e automazioni | 712 test superati, 29 file |
| Script build | 11 test superati |
| Regressione landing dal nuovo main | 3 test superati |
| TypeScript mirato | exit 0 |
| Deno frozen | sei endpoint verificati, exit 0 |
| Security gate picomatch | quattro copie verificate, exit 0 |
| ESLint sul nuovo perimetro dedicato | exit 0 |
| Compilazione script reporter Python | superata |

Totale suite locali riportate: **900 test superati**, senza sommare di nuovo i controlli indipendenti. I risultati finali e i log sono allegati alla consegna. Typecheck mirato include gli otto adattatori, integrazioni, inbox e flow builder con le dichiarazioni condivise del progetto.

Revisione indipendente ha individuato e verificato le correzioni di: race retention/reinvio, permessi per record, policy retention revocata durante pulizia, contatore coda non filtrato, memoria worker non conteggiata e copia public ricorsiva. Nessun P1 residuo individuato nel perimetro esaminato. Le prove sono locali con provider simulato e SQL reale PGlite; non certificano la disponibilità del gateway.

ESLint sui file esistenti toccati segnala cinque errori preesistenti react-hooks/set-state-in-effect in OpportunityDetailDialog e ConversazioniInbox, confermati anche sul precedente HEAD. Non sono introdotti dalle modifiche WhatsApp. Il controllo completo dell'intero prodotto non è dichiarato verde.

## Cosa resta

1. Spazio disco sufficiente e nuova esecuzione dell'intera npm run build sul commit finale, inclusi prerender e verifica route/PWA.
2. Pubblicazione futura di tutte le migrazioni e dei sei endpoint; configurazione dei secret dedicati, cron dispatcher/manutenzione e reporter VPS. Nessuno di questi passaggi è stato eseguito.
3. Collaudo reale su due tenant: QR simultanei, riavvio e riconnessione, isolamento invio/ricezione/media, ricevute, pause/limiti/STOP e retention. Conferma capacità effettiva multi-sessione, risorse e VPN del gateway.
4. Estensioni funzionali ulteriori: generazione automatica del PDF dalla scheda e copertura dei preventivatori specialistici, media nelle automazioni, consultazione storico nativo dalla scheda con canale disabilitato e procedura amministrativa esplicita di revoca di un opt-out. L'attuale coda automatica invia testo; gli allegati manuali devono essere selezionati dall'utente.

## Attivazione richiesta

Verifica remota in sola lettura: entrambe le aziende risultano attive, ma public.company_openwa_access non esiste nel database collegato. Attivazione non eseguita.

- Solaria Edilizia: 3f52a5ed-0b4f-4f8f-8b92-a13f3361e474.
- Demo Azienda 2 S.r.l.: d2000000-0000-4000-a000-000000000002.

Dopo esito positivo dei punti 1–3 e autorizzazione di una successiva fase di pubblicazione, usare il controllo Super Admin “Abilita WhatsApp Locale” esclusivamente sulle due aziende. Verificare nuovamente nome/UUID, un'unica sessione iniziale per azienda, quote prudenti, QR distinti e numeri non già assegnati. Mantenere separata la preferenza Meta finché il titolare sceglie esplicitamente il provider. Non abilitare tutte le aziende e non aggirare il controllo schema/runtime con un flag isolato.
