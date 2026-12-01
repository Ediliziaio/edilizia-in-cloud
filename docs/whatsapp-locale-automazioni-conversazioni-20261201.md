# Automazioni WhatsApp e Conversazioni — verifica locale del 1 dicembre 2026

Integrazione completata nel codice e avviata nel backend locale per Demo Azienda 2 e Solaria Edilizia. Meta e WhatsApp Locale possono restare attivi insieme: ogni azione conserva il proprio provider e numero, senza riscrivere i flussi esistenti.

## Trigger, azioni e risposte

| Canale | Nuovo trigger ricevuto | Evento canonico | Azione di invio |
|---|---|---|---|
| Meta | `whatsapp_meta_ricevuto` | `company_whatsapp_meta_message_received` | `invia_whatsapp` |
| Locale aziendale | `whatsapp_locale_azienda_ricevuto` | `company_whatsapp_locale_message_received` | `invia_whatsapp_locale_azienda` |

Il trigger precedente `whatsapp_ricevuto` e il suo evento `whatsapp_message_received` mantengono il comportamento esistente, che includeva Meta e il pool Locale della piattaforma. Non sono stati reinterpretati come il nuovo canale aziendale.

Il builder espone attese distinte per risposte Meta e Locale. Le attese Locale verificano azienda, contatto, sessione e momento dell’invio; una risposta immediata non viene persa. La data dell’evento deriva dal messaggio originale, quindi un’associazione tardiva al contatto non ringiovanisce una risposta storica. STOP blocca gli invii e chiude le attese senza avviare autorisposte.

Le risposte sono leggibili in **Chat → Conversazioni**, tramite il filtro WhatsApp Locale, e nella pagina dedicata WhatsApp Locale. Numero aziendale e stato dell’invio sono riconoscibili. La chat interna Team conserva il proprio ruolo.

## Percorso di prova sul Mac

- Automazioni: http://127.0.0.1:5192/azienda/automazioni
- Conversazioni Locale: http://127.0.0.1:5192/azienda/chat?tab=conversazioni&provider=openwa
- Collegamento numero: http://127.0.0.1:5192/azienda/whatsapp-locale?tab=numeri

La modalità locale consente di creare bozze, attivare/disattivare sequenze lineari Locale, avviarle manualmente su un contatto o su messaggio Locale ricevuto, inviare testo/foto/PDF e attendere la risposta. Il passo successivo procede soltanto dopo l’esito di invio confermato. Se ci sono modifiche non salvate, l’avvio viene disabilitato. La disattivazione conserva il grafo salvato.

I flussi cloud esistenti sono mostrati separatamente in sola lettura. I loro trigger non vengono trasferiti sul Mac; nodi Meta, condizioni o diramazioni non supportati dal runner locale vengono rifiutati, senza simulazioni o conversioni. Il builder ordinario e il motore di produzione conservano i propri tipi di nodi; le nuove azioni/eventi sono preparati nel codice per un rilascio successivo autorizzato.

## Test automatici

- Suite backend: **221 test passati**, compresi SQL reale PostgreSQL/PGlite, migrazioni, permessi, isolamento, worker ed eventi provider.
- Regressioni mirate interfaccia/automazioni: **662 test passati**.
- Suite ufficiale `test:automations`: **843 test passati**, più **29 test degli script Solaria**. Questa suite si sovrappone alle precedenti e non va sommata per ottenere un totale unico.
- TypeScript mirato su frontend, backend locale e test: zero errori.
- Runtime Deno `process-automation`: controllo tipi completato con esito positivo.
- Lint complessivo su **12.727 sorgenti**, con lo stesso confronto per file/regola della CI, eseguito in gruppi per limitare la memoria: **zero regressioni**. Restano 732 errori pregressi e 3.666 avvisi; la baseline non è stata aumentata.

Il flusso automatico è stato provato su entrambi gli ID aziendali reali tramite fixture SQL isolate: evento → esecuzione → coda → handler di produzione → persistenza dell’invio → webhook HMAC → risposta → completamento dell’attesa → lettura delle API usate da Conversazioni. Il trasporto WhatsApp in queste prove è un doppio di test dichiarato: non è una prova di consegna su telefoni reali.

## Build

Build completa riuscita in **180,09 secondi**: **13.450 moduli**, prerender completo e verifica di **249 HTML**, zero errori e due avvisi SEO preesistenti. Picco aggregato circa 6,70 GiB; spazio libero minimo circa 2,44 GiB.

Un primo tentativo si era fermato sulla soglia di spazio libero. Sono state rimosse cache e dipendenze rigenerabili, poi la build è stata completata con le protezioni di memoria e disco attive. I marcatori e gli endpoint del pannello di prova locale risultano assenti dai bundle di produzione.

## Revisione indipendente

Tre sotto-agenti hanno contribuito a implementazione e revisione. Il revisore indipendente ha verificato SQL dei provider, isolamento, timestamp, autorizzazioni, risposte immediate e gestione delle cancellazioni. I problemi individuati sono stati corretti, incluse race che potevano ricreare copie del testo dopo la cancellazione del messaggio originale. Le copie nei registri degli eventi e delle esecuzioni vengono redatte; restano chiavi opache per impedire duplicazioni tardive. Nessun problema bloccante residuo individuato nella revisione finale.

## Prova reale ancora necessaria

Le due aziende sono abilitate nel database locale; il backend API8799, il gateway Baileys2785 e l’app5192 sono avviati. Nessun messaggio reale è stato inviato durante questo lavoro. Per completare il collaudo con telefoni reali occorrono gli abbinamenti dei numeri e destinatari di test esplicitamente autorizzati. La richiesta è stata presentata all’utente e resta in attesa di risposta.

Il destinatario deve essere un contatto CRM autorizzato e i controlli su consenso, opposizioni e fascia oraria restano attivi. Per un test immediato configurare una fascia che comprenda l’orario della prova.

Nessun push o deploy eseguito. Le otto migrazioni della funzionalità sono applicate nel solo database locale. Il nuovo backend riutilizza il JWT reale per letture autorizzate e non dispone di una chiave service-role; le scritture hosted sono rifiutate dal trasporto locale. Le conversazioni e gli allegati della prova rimangono sul Mac. Questa prova non certifica VPN/VPS, collisioni con registri di numeri hosted o funzionamento con il Mac spento.
