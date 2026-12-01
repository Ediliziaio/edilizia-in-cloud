# Prova circoscritta dei modelli a pagamento — 1 dicembre 2026

> Questa è la preparazione **locale iniziale**, precedente alla successiva autorizzazione a pubblicare e provare online. È superata dagli esiti effettivi documentati in `computi-rilascio-online-20261201.md`: le prove online sono state eseguite con Haiku, usando le chiavi del server. Non occorre più configurare la chiave locale per riprodurre gli esiti già ottenuti.

## Stato verificato

La funzione `computo-ai-extract` pubblicata include `modelloOcr.ts`, con selezione esplicita di `anthropic/claude-haiku-5.5` e fallback disabilitato. Il catalogo pubblico OpenRouter è stato consultato: Haiku 5.5 e Gemini 3.8 Flash risultano disponibili.

In questa sessione non sono disponibili `OPENROUTER_API_KEY` nell'ambiente o un browser autenticato controllabile. I file locali di configurazione verificati contengono soltanto i parametri pubblici Supabase. Il collegamento amministrativo Supabase permette di leggere il codice distribuito, ma non restituisce i valori degli Edge Secrets. Non sono state estratte o mostrate credenziali.

**Nessuna chiamata a pagamento eseguita, nessun risultato AI misurato e nessuna nuova registrazione aziendale.** Non confondere i test del banco con una lettura riuscita del modello.

## Prova preparata

- Castrofilippo: PDF originale completo, tre pagine, undici voci trascritte nel riferimento indipendente già congelato.
- Piacenza: estratto dichiarato delle prime tre pagine su quattordici, sei voci di riferimento. Questo campione non dimostra la lettura dell'intero computo.
- Haiku 5.5; secondo modello opzionale Gemini 3.8 Flash, sugli stessi documenti.
- Massimo quattro chiamate, budget prudenziale complessivo 2 USD. Riserva prima di ogni chiamata: 1 USD; controllo tariffario sul catalogo, comprese fasce maggiorate. Queste riserve sono limiti prudenziali, non ricevute né una garanzia contrattuale sul prezzo del fornitore.
- Identificativo modello effettivo, ID generazione, token, costo restituito, durata e motivo di fine salvati nelle ricevute.
- Nessun retry automatico. Se la chiamata è partita e manca la ricevuta, oppure il costo non è noto, non partono altre chiamate. Una riesecuzione non ripaga una richiesta già iniziata.
- Controllo degli hash dei documenti e del riferimento indipendente prima di inviare dati.

Il banco carica dal sorgente corrente **il vero helper `callPdfVisionAI`, il vero prompt di estrazione e `checkComputoExtraction`**, sostituendo soltanto il trasporto con chiamate dirette OpenRouter. Non modifica l'applicazione per effettuare il test. Non esegue il router applicativo, il ledger, l'addebito aziendale, la persistenza, l'interfaccia o l'intero percorso OCR per pagina: **non è un collaudo E2E live**. Le ricevute restano locali e i costi della prova sono direttamente quelli del provider.

Il confronto automatico misura identificativi, unità, quantità, prezzo e importo. Descrizioni e perimetro del documento richiedono anche revisione umana. Errori aritmetici stampati negli originali restano conservati e segnalati; campi assenti restano null.

## Esecuzione quando la chiave è disponibile

Inserire la chiave in `.env.ocr.local`, ignorato da Git, senza inviarla in chat:

```dotenv
OPENROUTER_API_KEY=valore_della_chiave
```

Dal worktree `/Users/andriciuc/worktrees/computo-fabbisogno-20261201`:

```sh
node --env-file=.env.ocr.local scripts/qa-computi-pagamento.mjs --execute --models=anthropic/claude-haiku-5.5,google/gemini-3.8-flash
```

Senza `--execute` si prepara il piano e non si chiama il modello. Output: `/Users/andriciuc/outputs/computi-prova-ai-20261201`.

## Verifica svolta

`node --test scripts/qa-computi-pagamento.test.mjs`: **9 test superati**. Verificati blocco per esito/costo ignoto, riserva e limite, identità del contenuto PDF inviato dall'helper reale, limite token, conservazione dell'importo stampato, quantità/prezzi assenti, separazione tra righe corrette/sbagliate/mancanti/ambigue e arresto con sorgente incompatibile.

Preparazione reale del piano con entrambi i modelli completata, hash degli originali verificati. Non sono stati effettuati commit, push o deploy.
