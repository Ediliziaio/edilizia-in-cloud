# Staccare `overthemol.com`

`f.andriciuc@overthemol.com` è l'indirizzo di posta di una **società chiusa**,
che non ha più nulla a che fare con Edilizia in Cloud. Va staccato, e questo
documento dice dove è attaccato: censito il **07/12/2026** sul repository e sul
database di produzione.

**Non è un residuo cosmetico.** Quell'indirizzo non compare soltanto nella
cronologia: è l'account Google con cui sono collegate tre integrazioni vive. Se
il dominio scade o la casella viene chiusa **prima** di avere rifatto i
collegamenti, quelle integrazioni si rompono in silenzio — e i token OAuth
scaduti senza avviso sono una trappola già pagata una volta su questo progetto
(vedi la nota sul token Google scaduto in silenzio).

## 1. Dove è attaccato, e cosa succede se sparisce

### Nel database di produzione

| Dove | Righe | Se la casella sparisce |
|---|---:|---|
| `email_oauth_connections` (provider `gmail`, dal 26/05/2026) | 1 | **si rompe**: il client di posta smette di leggere e inviare per quell'azienda |
| `gbp_connections` (Google Business Profile, dal 27/05/2026) | 1 | **si rompe**: schede Google, recensioni e risposte |
| `google_calendar_connections` (dal 13/06/2026) | 1 | **si rompe**: gli appuntamenti non arrivano più sul calendario |
| `company_email_preferences.reply_to_email` | 1 | **si rompe a metà**: le risposte dei destinatari vanno a un indirizzo morto |
| `mittenti_noti` | 3 | innocuo: elenco di mittenti riconosciuti |
| `email_inbox` (`to_email` 3.282, `from_email` 76) | 3.358 | innocuo: posta già ricevuta, è storia |
| `email_delivery_log.recipient` | 33 | innocuo: registro di consegne passate |
| `signature_requests.signer_email` | 6 | innocuo se le firme sono chiuse; **da controllare** se qualcuna è ancora in attesa |
| `outreach_send_queue.to_email` | 4 | innocuo: coda di invii |
| `marketing_contacts`, `outreach_prospect_*` | 4 | innocuo: dati di contatto |
| `auth.users` (utente senza profilo, senza azienda, senza ruoli; creato 11/09/2026, ultimo accesso 21/11/2026) | 1 | **account orfano**: non serve a niente e va chiuso |

Le quattro righe che si rompono riguardano **due aziende di prova dell'autore**
(l'azienda dimostrativa `778a2c76-…` e un'azienda di collaudo
`3c6e1cf3-…`), non aziende clienti: nessun cliente pagante perde niente. Ma le
integrazioni vanno comunque rifatte, o l'azienda dimostrativa — quella su cui si
mostra il prodotto — resta con tre collegamenti rotti.

### Nel repository

| Dove | Stato |
|---|---|
| `supabase/functions/silvio-admin-chat/index.ts` — riga di contesto «Founder» | ✅ **cambiata** in `ediliziaincloud.com` il 07/12/2026 |
| `src/test/logic/dominiGratuiti.test.ts`, `outreachBounce.test.ts` — dominio di esempio | ✅ **sostituito** con un dominio fittizio; i test passano |
| `.mailmap` | il dominio **resta**, ed è giusto: è la riga che mappa 3.493 commit sull'identità personale. Togliendola quei commit tornerebbero a un autore a sé |
| `docs/` (provenienza, dichiarazioni, piani) | il dominio **resta**, ed è giusto: sono i documenti che spiegano al perito perché compare nella storia |

**Regola:** nel codice e nella configurazione il dominio va eliminato; nei
documenti di perizia e nel `.mailmap` va conservato, perché lì serve a spiegare
un fatto storico. Cancellarlo da lì sarebbe nascondere la cosa che si sta
dichiarando.

## 2. Cosa non si può fare in silenzio

Non c'è un comando che «sostituisca l'indirizzo». I tre collegamenti Google
sono **autorizzazioni OAuth** rilasciate da quell'account Google: non si
trasferiscono con un `update` sul database. L'unica strada è **rifare il
collegamento** dall'interfaccia, con l'account nuovo, e poi togliere il vecchio.
Un `update` sulla colonna lascerebbe il token dell'account vecchio con l'email
nuova scritta sopra: il collegamento continuerebbe a funzionare fino alla
scadenza del token, e poi morirebbe senza che il nome scritto nel database aiuti
a capire perché.

## 3. L'ordine delle cose da fare

Prima i collegamenti, poi la casella. Mai il contrario.

1. **Decidi l'indirizzo nuovo.** Non quello personale (`flo.andriciuc@gmail.com`
   è l'identità del titolare, un'altra cosa): serve un indirizzo operativo del
   prodotto, tipo `f.andrejchuk@ediliziaincloud.com`, che resti valido quando il
   software passa alla società.
2. **Rifà i tre collegamenti Google** dall'interfaccia dell'azienda
   dimostrativa, autenticandoti con l'account nuovo: posta (client email),
   Google Business Profile, Google Calendar. Dopo ognuno, controlla che legga
   davvero.
3. **Cambia il `reply_to`** nelle preferenze email dell'azienda di collaudo.
4. **Controlla le 6 richieste di firma**: se qualcuna è ancora in attesa su
   quell'indirizzo, chiudila o rimandala al nuovo.
5. **Chiudi l'account orfano** in `auth.users`: non ha profilo, non ha azienda,
   non ha ruoli. È un accesso che esiste e non serve.
6. **Cambia l'email dell'account GitHub `venditaedile`**, con cui sono stati
   fatti 3.493 commit: metti un indirizzo tuo valido e verificalo. I commit
   passati non cambiano — restano con l'indirizzo vecchio nei dati grezzi, e il
   `.mailmap` li attribuisce correttamente — ma l'account smette di dipendere da
   una casella che può morire. Senza questo, se il dominio scade perdi la
   possibilità di recuperare l'account.
7. **Solo alla fine** lascia scadere il dominio o chiudi la casella.

## 4. La parte che riguarda la perizia

La società era **chiusa** e non c'entra nulla col software: l'indirizzo era
rimasto per abitudine. Questo va detto in perizia, perché il perito vede 3.493
revisioni firmate con un dominio aziendale e l'articolo 12-bis della legge
633/1941 assegna al datore di lavoro i diritti sul software scritto dal
dipendente nelle sue mansioni.

Quindi, nel punto 6 della bozza A di
[`perizia/dichiarazione-titolarita.md`](perizia/dichiarazione-titolarita.md), va
scritto quello che è vero: l'indirizzo apparteneva a una società **cessata**, il
sottoscritto non ne era dipendente nell'ambito dello sviluppo di questo
programma, e il programma non è stato realizzato nell'esecuzione di mansioni per
quella società.

**Quello che serve prenderti dal commercialista** — e sono due fogli che
probabilmente ha già:

- la **visura storica** della società cessata, che mostra la data di cessazione
  e il tuo ruolo (socio, amministratore, dipendente);
- se la cessazione è **successiva** all'inizio dello sviluppo (6 febbraio 2026),
  una **dichiarazione liberatoria** o, se la società non esiste più e non c'è
  nessuno che possa firmarla, la visura che prova la cancellazione — che a quel
  punto fa lo stesso lavoro: non esiste un soggetto che possa rivendicare
  qualcosa.

Se invece la società era già cessata prima del 6 febbraio 2026, **non serve
niente**: la visura da sola chiude la questione, perché nel periodo in cui il
software è stato scritto quella società non esisteva.
