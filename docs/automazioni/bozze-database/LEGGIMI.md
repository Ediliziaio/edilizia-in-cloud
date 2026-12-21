# Bozze di modifiche al database — 1-4 applicate, 5-7 pronte e provate, non applicate

Qui ci sono **tutte** le bozze del lavoro sulle automazioni: quelle del motore, quelle dei moduli
operativi e quelle dei moduli economici. Stanno apposta fuori da `supabase/migrations/`, perché un
file in quella cartella va online al primo push (vedi `CLAUDE.md`).

**Le bozze 5, 6 e 7 non sono applicate**, ma sono nella versione definitiva in `pronte/` e sono state
provate sul database vero in transazione annullata il 19-20/12/2026 (17 aziende, 75 segnali in 9 secondi,
nessun doppione al secondo giro; ogni segnale operativo scatta sul dato vero della Demo 2). Le prove
hanno corretto tre errori: la tabella dei controlli acquisti sta in `public`, lo scadenzario si legge
solo come service_role (il giro va lanciato così), la rettifica della timbratura non è una richiesta di ferie.
Per applicarle: copiare i tre file in `supabase/migrations/` con lo stesso nome, nell'ordine, dopo averle
applicate con `apply_migration` e riallineate; poi il cron:
`select cron.schedule('automazioni-economia-giro', '20 5 * * *', $$ set role service_role; select public.automazioni_economia_giro(50); $$);` Si applicano una alla volta, con il via di Florin.

## In che ordine

| N. | File | Cosa fa, in parole semplici |
|---|---|---|
| 1 | `20291222100000_automazioni_tipi_iscrizione.sql` | **APPLICATA il 19/12/2026.** Permette alle automazioni di partire su una scadenza d'incasso, una fattura nativa, un mezzo, un ordine al fornitore. |
| 2 | `20291222101000_automazioni_accesa_dal.sql` | **APPLICATA il 19/12/2026.** Segna la data in cui un'automazione viene accesa, comunque la si accenda (anche dai modelli pronti). Serve a non recuperare il passato. |
| 3 | `20291222102000_automazioni_importazione_marcata.sql` | **APPLICATA il 19/12/2026.** Marca i contatti che arrivano da un'importazione nel momento in cui nascono. |
| 4 | `20291222103000_automazioni_indici_tetto_persona.sql` | **APPLICATA il 19/12/2026.** Solo velocità: rende rapido il conto dei messaggi mandati a una persona. |
| 5 | `pronte/20291222104000_automazioni_economia_eventi.sql` | Nove segnali economici: margine sotto soglia, margine in calo, costi al 50/75/90/100%, costi più avanti dei lavori, SAL non fatturato, costi non attribuiti, incasso scaduto, controllo acquisti aperto e risolto. |
| 6 | `pronte/20291222105000_automazioni_economia_fatture_banca.sql` | Diciotto segnali: fatture native, banca, solleciti, rate, varianti, ordini ai fornitori. **Dopo la 5**, perché ne usa un pezzo. |
| 7 | `pronte/20291222110000_automazioni_eventi_operativi.sql` | Tredici segnali operativi: ferie decise, assenze, rapportini, varianti, misure cambiate, collaudi, mezzo guasto, lavorazione in ritardo. |
| — | `04_catena_dagli_eventi_del_database.md` | Non è una modifica pronta: è una nota su un punto ancora aperto (vedi in fondo). |
| — | `voci-catalogo-dopo-migrazione.ts` | Non è database: sono le tredici voci operative dell'editor, tenute spente finché la 7 non è applicata. |

Le bozze 1–4 non dipendono fra loro; 5, 6 e 7 vogliono la 1 applicata prima.

## Come si applica una bozza (ogni volta uguale)

1. Rileggere sul database vero quello che la bozza dà per scontato (elenco qui sotto).
2. Provarla sul database vero **dentro una transazione annullata** (`begin; … rollback;`).
3. Applicarla con `apply_migration` — mai con `supabase db push`.
4. Riallineare subito la versione al nome del file (regola di `CLAUDE.md`).
5. Solo allora copiarla in `supabase/migrations/` con la numerazione del progetto.
6. Accendere le voci dell'editor (ultimo paragrafo) e pubblicare.

## Cosa cambia per le automazioni già attive

- **Bozze 1, 3, 4:** niente. Nessuna automazione attiva si comporta diversamente.
- **Bozza 2:** niente per quelle già accese. Da quel momento, un'automazione riaccesa prende la
  data di accensione e non recupera più il passato, a meno che non si spunti «Recupera anche l'arretrato».
- **Bozze 5, 6, 7:** aggiungono solo segnali nuovi, accanto a quello che c'è. Le automazioni di oggi
  non li ascoltano, quindi non cambiano. Unica sostituzione: nella 7 la funzione che avvisa di
  un'assenza registrata viene riscritta — chi ha un'automazione su «assenza registrata» va riguardato.
- **Attenzione a un doppione possibile:** «fattura scaduta» (di oggi) e «incasso scaduto» (nuovo)
  possono riguardare lo stesso cliente. Il motore ne fa passare uno solo per automazione ogni tre
  giorni, ma due automazioni diverse, una per segnale, scriverebbero entrambe: ne va tenuta una sola.

Quello che cambia per tutti **senza** queste bozze, appena si pubblica il motore (già scritto nel
resoconto del motore): tetto di messaggi al giorno per persona, freno alle ripetizioni, controllo
del piano e dell'azienda sospesa, blocco dei giri fra automazioni, limite di 60 giorni sul passato
per «fattura scaduta» e «ordine in ritardo».

## Cosa rileggere sul database vero prima di applicare

- **Bozza 1 (tipi):** la regola di oggi sulle iscrizioni; se anche coda, eventi e registro hanno
  una regola sul tipo. Le due domande sono scritte in fondo al file.
- **Bozza 2:** che la colonna `config_json` delle automazioni sia come la legge la bozza, e quante
  automazioni attive non hanno la data (sono quelle che continueranno a comportarsi come oggi).
- **Bozza 3:** quali funzioni di importazione esistono davvero e come scrivono la provenienza.
- **Bozza 4:** quanto sono grandi i registri: gli indici su tabelle grandi si creano senza fermare
  il lavoro (`concurrently`), fuori orario.
- **Bozze 5 e 6:** ogni tabella e funzione citata in testa ai file (semaforo del margine, conto
  economico della commessa, scadenzario, fatture native, conti e movimenti di banca, solleciti,
  rate, varianti, ordini ai fornitori). Molte sono state corrette nel tempo: il test le ha viste
  solo in copia ridotta. Poi misurare quanto durano i giri periodici sulle aziende grandi.
- **Bozza 7:** le tabelle di ferie, assenze, rapportini, varianti, misure, collaudi, mezzi e
  lavorazioni; e la funzione delle assenze che viene sostituita, per non perdere correzioni recenti.
- **Per tutte:** che nessun'altra migrazione nel frattempo abbia toccato le stesse funzioni.

## Dopo: accendere le voci nell'editor

- **Economia (27 voci):** in `src/lib/automations/economiaVociCatalogo.ts` mettere
  `SEGNALI_ECONOMIA_ACCESI = true`. Il motore le conosce già.
- **Operativo (13 voci):** seguire i quattro passi scritti in testa a `voci-catalogo-dopo-migrazione.ts`.

Un test tiene spente le une e le altre finché questo non viene fatto di proposito.

## Punto ancora aperto

`04_catena_dagli_eventi_del_database.md`: se un'automazione cambia un dato e quel cambio fa
nascere un altro segnale, il motore non sa che viene da un'automazione. Oggi lo ferma solo il
freno delle venti partenze all'ora. La soluzione è descritta nella nota, non scritta.
