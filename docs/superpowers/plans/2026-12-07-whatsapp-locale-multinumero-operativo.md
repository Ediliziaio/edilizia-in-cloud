# WhatsApp Locale: più numeri e bot operativo — piano per la prova

Data: 07/12/2026 · Azienda di prova: Demo Azienda 2 (`d2000000-0000-4000-a000-000000000002`)

## Obiettivo

Capire se il WhatsApp Locale (numero collegato col QR, senza Meta) può fare
tutto quello che oggi fa il WhatsApp ufficiale: marketing, **bot operativo**
(foto della bolla → magazzino, domande a Silvio, scontrini, rapportini,
preventivi in PDF) e assistenza. Se la prova va bene, un'azienda collega fino
a 3 numeri dal QR, senza la verifica Meta, e il sistema funziona lo stesso.

## Com'è oggi (verificato il 07/12)

| Pezzo | WhatsApp Meta | WhatsApp Locale |
|---|---|---|
| Numeri per azienda | più numeri, ognuno con uno scopo (`ai_whatsapp_numbers.purpose`) | **uno solo** (`company_openwa_access.max_sessions = 1`); il database ne regge già di più |
| Scopo del numero | marketing / annunci / bot operativo | nessuno |
| Bot operativo | sì (`whatsapp-ai-processor`) | **no**: i messaggi finiscono in `company_openwa_messages` e il bot non li vede |
| Automazioni | Automazioni del bot + flussi CRM | solo i flussi CRM (trigger su `company_openwa_messages`) |
| Pagina | Numeri · Regia · Automazioni · Modelli · Invii di massa · Notifiche | Conversazioni · Invii e automazioni · Numero e collegamento |
| Demo 2 | +39 351 361 1676 bot operativo attivo | il 348 di Florin, **scollegato dal 02/12** (revocato) |

Il bot operativo dipende da Meta in quattro punti, e solo in questi:
1. **ingresso**: legge una riga di `whatsapp_messages` (con `wa_number_id` su `ai_whatsapp_numbers`);
2. **foto e PDF**: li scarica da Meta (`metaMedia.ts`) se non sono già nel nostro archivio;
3. **risposte**: le manda con `whatsapp-send` (Graph API), compresi documenti e pulsanti Sì/No;
4. **«sta scrivendo…»**: indicatore Meta (facoltativo).

## L'idea: un solo bot, due canali

Il bot non si riscrive. Si mette un **ponte** davanti e dietro:

```
telefono operaio ──QR──▶ gateway OpenWA ──▶ company-openwa-webhook
                                               │ numero con scopo «operativo»?
                                               ▼
                       copia in whatsapp_messages (canale = locale, foto già in archivio)
                                               ▼
                                  whatsapp-ai-processor (identico)
                                               ▼
                                  whatsapp-send ── numero Locale? ──▶ coda company-openwa ──▶ gateway
                                                └─ numero Meta?   ──▶ Graph API (come oggi)
```

Lo smistamento sta in `whatsapp-send`, quindi funziona anche per tutto quello
che già passa di lì: report del mattino, promemoria, PDF del preventivo.

**Bonus del Locale**: niente finestra delle 24 ore e niente modelli da far
approvare a Meta. Il report delle 7:00 arriva sempre, anche a chi non ha
scritto il giorno prima (oggi su Meta serve il modello `report_operativo_mattino`,
ancora in attesa).

## Fasi

### Fase 0 — Preparazione (mezz'ora, serve Florin)
- Un secondo telefono o SIM da collegare come «numero dell'azienda». Il 348
  resta il telefono da cui si scrive: il bot lo riconosce come amministratore
  di Demo 2.
- Alzare `max_sessions` di Demo 2 a 3 (un `update` su `company_openwa_access`).

### Fase 1 — Numeri con uno scopo
- Migrazione: colonna `purpose` su `company_openwa_sessions`
  (`marketing` · `operativo` · `assistenza`, predefinito `marketing`) e
  `agent_id` facoltativo (la scheda agente di `ai_agents_v2`, come su Meta).
  Massimo un numero «operativo» attivo per azienda.
- Per ogni numero «operativo» si crea una riga gemella in `ai_whatsapp_numbers`
  (`provider = 'openwa'`, collegata alla sessione): così il bot trova scopo,
  agente e limite di spesa dove li cerca già oggi.
- Il collegamento col QR chiede «A cosa serve questo numero?» prima del QR.

### Fase 2 — Ponte verso il bot operativo
- **Ingresso** (`_shared/companyOpenWaWebhook.ts`): se il numero è «operativo»,
  dopo il salvataggio crea la riga in `whatsapp_messages` (stesso telefono,
  testo, tipo), copia la foto nel bucket `whatsapp-media` e mette
  `media_storage_path`, poi chiama `whatsapp-ai-processor`. Le chat con
  identificativo LID usano la mappa LID già esistente per avere il telefono
  (serve per riconoscere ruolo e persona). Un messaggio con LID non risolto
  non va al bot: riceve «Scrivimi dal numero registrato in azienda».
- **Uscita** (`whatsapp-send`): se il numero è `openwa` mette il messaggio
  nella coda Locale dell'azienda. Testo con la formattazione WhatsApp che c'è
  già; documenti come allegato; i pulsanti diventano testo
  («Rispondi *SÌ* per confermare o *NO* per annullare»). Il bot capisce già un
  Sì scritto o detto a voce.
- Indicatore «sta scrivendo»: spento sul Locale.
- Limiti anti-ban: le risposte del bot a chi ha appena scritto non devono
  consumare il tetto giornaliero delle campagne. Si tengono separati i
  contatori «risposte» e «invii a freddo».

### Fase 3 — Prova guidata (Florin dal 348, io guardo il gestionale)
| # | Cosa mandi | Cosa deve succedere |
|---|---|---|
| 1 | «Ciao» | ti riconosce come amministratore di Demo 2 |
| 2 | «Come vanno i lavori questo mese?» | risposta con i dati veri |
| 3 | foto di una bolla | legge le righe e chiede conferma |
| 4 | «Sì» | carico in magazzino (`conferma_carico_ddt`), righe incerte «da abbinare» |
| 5 | PDF di una fattura fornitore | la registra dopo la conferma |
| 6 | vocale «fammi un preventivo per…» | bozza del preventivo + PDF in chat |
| 7 | come operaio (Marco Operaio, dal secondo telefono) foto dello scontrino | spesa in prima nota |
| 8 | report delle 7:00 | arriva il giorno dopo, senza modello Meta |

Per ogni punto annoto: tempo di risposta, cosa è finito nel gestionale, cosa
non ha funzionato. È il test vero richiesto dalla regola «prima di attivare
un'automazione».

### Fase 4 — Pagina WhatsApp Locale come quella Meta
Schede: **Numeri · Conversazioni · Regia · Automazioni · Invii programmati · Impostazioni**.
- **Numeri**: un riquadro per numero, raggruppati come su Meta
  (Commerciale/Marketing, Operativo/Cantieri, Assistenza): stato, telefono,
  scopo, ultimo segnale, «Collega nuovo numero» fino al massimo previsto.
  Sistema anche il bollino «Da collegare» mostrato quando la sessione è
  revocata.
- **Conversazioni**: la casella attuale con un filtro per numero.
- **Regia** e **Automazioni**: le stesse del WhatsApp Meta
  (`OperationalControlPage`, `AutomazioniBotPage`) sul numero operativo
  Locale, più i flussi CRM che ci sono già.
- **Invii programmati**: la coda attuale.

### Fase 5 — Numero assistenza (dopo la prova)
Lo stesso ponte verso l'agente dei ticket di assistenza. Va pianificato a
parte quando la Fase 3 è andata bene.

## Rischi da tenere d'occhio
- **Ban**: un numero non ufficiale può essere bloccato da WhatsApp. Il traffico
  operativo (rispondere a chi scrive) rischia molto meno degli invii a freddo,
  ma il rischio c'è. Il webhook avvisa già i super admin se un numero cade.
- **LID**: alcuni telefoni arrivano senza numero visibile. Senza telefono il
  bot non sa chi è la persona: va verificato durante la prova.
- **Allegati sopra gli 8 MB**: il webhook Locale oggi li rifiuta (su Meta il
  limite è 25 MB). PDF grandi da controllare nella prova.
- **Pubblicazione**: le Fasi 1–2 toccano funzioni in produzione. Si provano
  solo su Demo 2 (il ponte si accende solo per numeri «operativo», che oggi
  non esistono) e si pubblicano solo con l'ok di Florin.

## Fuori da questo piano
Campagne a freddo multi-azienda, numero unico che smista, numero assistenza
completo.
