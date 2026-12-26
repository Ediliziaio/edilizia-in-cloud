# Piano: subappalto semplice, da «chiedo un prezzo» a «firmo il contratto»

26 dicembre 2026. Base: `origin/main` `65798fcbb6`.

## Da dove si parte

Numeri di produzione, sola lettura, 26/12/2026: 6 richieste in 5 commesse di 2 aziende, **nessuna inviata dall'app**.
Le ditte attive sono 341: 56 hanno l'email in anagrafica, 8 hanno un accesso al portale.

Chiedere il prezzo a tre ditte costa circa 13 clic: tre bozze, poi tre email aperte una per volta.
Il giro si ferma prima dell'invio, quindi si comincia da lì.

| Parte | Oggi | Obiettivo |
|---|---|---|
| Pop-up «Organizza il lavoro» | 7,5 | 9 |
| Dalla richiesta all'offerta | 5 | 9 |

## Blocco 1 — Chiedere e inviare (in questo ramo)

1. **Più ditte da subito.** Un elenco solo con ricerca, email e DURC accanto al nome. Niente «prima una, poi le altre».
2. **Lavori a corpo in una riga.** Descrizione in vista; fase e sottofase si aprono solo per cambiarle.
3. **«Risposta entro» in vista**, non in una sezione chiusa. La data finisce anche nel testo dell'email.
4. **«Continua all'invio».** Un riquadro con tutte le ditte: si completa l'email mancante, si preme una volta.
   Ogni ditta riceve la propria email, con PDF ed Excel. Se una non parte, si riprova solo quella.
5. **Eliminare una bozza, annullare una richiesta inviata** (col motivo, e si può riaprire).
   Migrazione `20300130120000_subappalto_annulla_richiesta.sql`.
6. **Pop-up.** Se la spesa supera il previsto, il margine mostrato è quello di oggi, col previsto accanto.
   Una fase chiusa non propone più di chiedere preventivi. L'inizio preso dai rapportini si legge vicino al campo vuoto.

**Fatto quando:** tre ditte si contattano in 6 clic o meno, e nessuna email parte senza il pulsante finale.

## Blocco 2 — La ditta risponde senza account

> Realizzato il 26/12/2026. Migrazione `20300130130000_subappalto_risposta_da_link.sql`.

1. **Link personale nell'email.** Si apre dal telefono, senza registrarsi: voci, quantità, prezzo, nota per riga.
2. **Prezzi parziali e rifiuto.** «Questa voce non la faccio» e «Non partecipo», col motivo facoltativo.
3. **Allegato della ditta** (il suo PDF) salvato nella richiesta.
4. **Il portale con accesso** usa le stesse regole: oggi pretende un prezzo per ogni voce.

Regole di sicurezza: gettone casuale salvato solo come impronta, scadenza, revoca all'annullamento, limite di tentativi;
la pagina mostra solo le righe di quella richiesta, mai il venduto o le altre ditte.
La porta pubblica è la funzione edge `preventivo-ditta`: le funzioni SQL restano chiuse ad `anon`, quindi non serve `funzioni_pubbliche_di_proposito`.

**Fatto quando:** una ditta senza account risponde dal telefono e l'offerta compare in commessa da sola.

## Blocco 3 — Nessuna richiesta dimenticata

1. **Avviso all'ufficio** quando arriva un'offerta o un rifiuto: campanella e email a chi ha inviato.
2. **Sollecito** due giorni prima della scadenza e il giorno stesso, solo a chi non ha risposto. Si spegne per singola richiesta.
3. **«Aperta il…»**: si vede se la ditta ha aperto il link.
4. **Annullamento comunicato**: chi annulla sceglie se avvisare la ditta.

Gli invii alle ditte passano da Elastic o dalla casella collegata, non da Resend. Il cron aspetta al massimo 15 secondi.

## Blocco 4 — Scegliere bene

1. **Confronto in evidenza** appena ci sono due offerte: totale, voci mancanti, distanza dal costo previsto.
2. **Confronto a parità di voci**: un'offerta che ne salta due non deve sembrare la più bassa.
3. **Simulazione condivisa**: oggi resta nel browser di chi la fa.
4. **«Assegna a questa ditta»** apre il contratto già compilato; alle altre, se vuoi, parte il «non selezionata».
5. **DURC scaduto o mancante** segnalato qui, prima del contratto.

## Blocco 5 — Un ingresso solo, meno anagrafica a mano

1. **Un solo ingresso al subappalto.** «Chi lavora → Ditte e subappaltatori» porta alla stessa richiesta.
2. **Ditta nuova al volo**: nome ed email dentro l'elenco, il resto dopo.
3. **Ditte adatte in cima**: per lavorazione, zona e lavori già fatti insieme.
4. **Richieste di tutte le commesse** in una pagina: in attesa, in scadenza, da confrontare.

## Ordine e motivo

1 → 2 → 3 → 4 → 5. Il 2 senza il 1 non riceve invii; il 3 ha bisogno del link per sapere chi ha aperto e risposto;
il 4 serve quando arrivano almeno due offerte.

Da rivedere dopo un mese: richieste inviate, risposte ricevute, giorni tra invio e offerta, contratti nati da un'offerta.
