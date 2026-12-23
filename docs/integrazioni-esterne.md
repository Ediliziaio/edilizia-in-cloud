# Inventario delle integrazioni esterne

Censimento del 07/12/2026, ricavato da `.env.example`, dai segreti di
piattaforma e dalle edge function. Per ciascun servizio: a cosa serve, se
l'applicazione sta in piedi senza, e cosa smette di funzionare.

La colonna **Indispensabile** è la risposta alla domanda che conta per la
perizia: «se questo fornitore chiude domani, il software resta utilizzabile?».

## Infrastruttura — senza queste non si avvia

| Servizio | A cosa serve | Indispensabile | Sostituibile con |
|---|---|---|---|
| **Supabase** (`rsbrguhkodgnqfomrevo`) | database PostgreSQL, autenticazione, storage dei file, 523 edge function, job pianificati | **Sì** | PostgreSQL gestito altrove o in proprio: lo schema è tutto versionato in `supabase/migrations/`, le funzioni sono Deno standard. Migrazione impegnativa ma non bloccata da nulla di proprietario |
| **Cloudflare Pages** | pubblicazione del frontend | **Sì, ma indolore** | qualunque hosting statico: la build produce `dist/`, nient'altro |

## Pagamenti e fisco

| Servizio | A cosa serve | Indispensabile | Se manca |
|---|---|---|---|
| **Stripe** | abbonamenti SaaS, ricariche dei crediti | per la vendita, sì | il gestionale funziona; non si incassano abbonamenti |
| **Provider SDI / fatturazione elettronica** | invio e ricezione delle fatture verso lo Sdi | per il modulo fatture, sì | le fatture si creano e si stampano, non si trasmettono. Il formato XML FatturaPA è generato da codice nostro |
| **GoCardless / PSD2** | lettura dei movimenti bancari | no | la banca si importa a mano o da file |

## Posta — cinque provider, nessuno obbligatorio

Resend (solo le email di accesso), Elastic Email (tutto il resto: campagne,
avvisi, documenti, firme; vedi `_shared/canaleEmail.ts`), SendGrid (storico e
whitelabel), Brevo e Mailgun (alternative), più un SMTP generico come ultima
spiaggia. **Nessuno è indispensabile**: l'architettura è a più provider con
ripiego, e un SMTP qualsiasi copre il minimo. È la parte più sostituibile del
sistema.

## Intelligenza artificiale

| Servizio | A cosa serve | Indispensabile | Se manca |
|---|---|---|---|
| **OpenRouter** | instradamento verso i modelli (Silvio, lettura documenti, render, automazioni) | per le funzioni AI, sì | tutto il resto del gestionale funziona. I modelli sono raggiungibili anche diretti: il router è una comodità, non un vincolo |
| **ElevenLabs** | voce degli agenti, centralino | no | restano i canali scritti |

Il credito AI è sorvegliato: se il conto va a zero, un allarme con il motivo
nell'oggetto arriva al titolare entro cinque minuti (`ops-canarino`, modo
`credito-ai`), e un allarme si chiude solo con una prova, non col silenzio.

## Canali e marketing

| Servizio | A cosa serve | Indispensabile | Se manca |
|---|---|---|---|
| **WhatsApp Cloud API (Meta)** | messaggi col cliente, bot | no | restano email e telefono |
| **Meta Lead Ads** | acquisizione dei contatti dagli annunci | no | i contatti si inseriscono o si importano |
| **Google Calendar / Outlook** | appuntamenti sincronizzati | no | il calendario interno funziona da sé |
| **Telnyx** | telefonia WebRTC | no | — |
| **PostHog, Sentry** | statistiche d'uso ed errori | no | si spengono lasciando vuota la variabile |

## Mappe

Lo sfondo cartografico predefinito è **OpenFreeMap**: vettoriale, senza chiave,
uso commerciale consentito. **HERE** serve solo per la strada vera (percorsi,
tempi, «chi è più vicino»), con un tetto di 950 chiamate al giorno e la chiamata
solo a mappa aperta; senza, resta la distanza in linea d'aria. Routing e
geocoding si possono puntare a un OSRM e a un geocoder propri: il codice rifiuta
di proposito gli endpoint pubblici di OSRM e Nominatim.

## Che cosa dice questo inventario

Di ventidue servizi esterni, **due sono indispensabili** — il database e
l'hosting — e per entrambi esiste una via d'uscita documentata, perché lo schema
e il codice sono interamente nel repository. Tutto il resto è un modulo: se un
fornitore chiude, si perde una funzione, non il gestionale.
