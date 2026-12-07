# Il processo del magazzino: bolla, fattura, giacenza

07/12/2026. Il processo che un'azienda deve seguire, e perché è quello giusto.
I numeri sono misurati sul database di produzione, non ricordati.

Accompagna `docs/flussi-merce-bolle.md` (il censimento delle strade d'ingresso) e
`docs/piano-ddt-bolle-fatture.md` (il piano del 29/10, le cui fasi 1-3 sono fatte).

---

## 1. Il fatto che decide tutto

**Nessuno dei due documenti è la verita. Sono complementari campo per campo.**
Misurato il 07/12/2026 sulle 924 righe di bolla caricate e sulle righe delle fatture.

| Campo | Righe di bolla | Righe di fattura |
|---|---|---|
| **Codice articolo del fornitore** | Azienda B 67/67 · Azienda C 36/36 · Azienda D 95/121 · Azienda A 254/618 | **76 su 6.872** |
| **Unita di misura** | 84-100% | `null` su tutte le righe di Azienda B (nell'XML c'e in 918 fatture su 1.383, ma il parser la salvava solo da dicembre) |
| Quantita | 85-100% | ~100% |
| Prezzo | Azienda B 67/67 · Azienda A 341/618 · Azienda C 1/36 | 100% |
| Quando e arrivata la merce | si | no |
| Per quale cantiere | si (`destinazione`) | no |
| Certezza che la spesa esista | nessuna | si, e un documento fiscale |

I codici letti dalle bolle sono buoni, non spazzatura dell'OCR: `A0017799`
CARTONG. BIANCO 1200X2000, `A0727972` FUGABELLA COLOR 4X3 KG, `51603435`
QUARRY GREY OUT R11 60X60, `RCK35S4-S` Cls C 28-35 S4 XC1XC2.

**Quindi ogni campo ha un padrone, e il padrone e il documento che quel campo ce
l'ha piu spesso:**

- dalla **bolla**: codice articolo, unita di misura, data di arrivo, cantiere;
- dalla **fattura**: prezzo, imponibile, IVA, e l'esistenza della spesa;
- la **quantita da entrambi**, e la differenza non e un fastidio: e il controllo.

Caso reale, Azienda B. Bolla: `A0727972 · FUGABELLA COLOR 4X3 KG · 18 kg · 3,738 EUR`.
Fattura: `FUGABELLA COLOR 4X3 KG · 21 · 3,2957 EUR`. Descrizione identica, quantita e
prezzo diversi. E la riga da mettere davanti al titolare.

### La bolla insegna il dizionario del fornitore

Conseguenza che cambia l'ordine del lavoro. La fattura non ha il codice articolo, la
bolla si:

```
bolla:    A0727972  ·  FUGABELLA COLOR 4X3 KG  ·  kg
                            | impara
fattura:              FUGABELLA COLOR 4X3 KG        -> stesso articolo, da se
```

Imparato il legame una volta dalla bolla, le fatture successive di quel fornitore si
abbinano da sole **anche quando la bolla non c'e**. La tabella e gia in piedi
(`fattura_equivalenze_fornitore`) e vuota. La bolla non e un peso burocratico: e il
solo posto dove l'anagrafica del fornitore si costruisce, e si costruisce gratis
mentre la merce arriva.

L'abbinamento per sola descrizione **esatta** non basta: su Azienda B 17 delle 58
descrizioni di bolla compaiono identiche in fattura (29%). Le altre differiscono per
confezionamento o prefissi (`POROTON P800 30X25X19` sulla bolla,
`BLOCCHI POROTON P800  30X25X19     PK.60  TO` in fattura). Serve quindi: codice
quando c'e, descrizione normalizzata altrimenti, e il dizionario che impara dalle
conferme di chi guarda.

### Normalizzare l'unita prima di confrontare

Azienda C scrive la stessa unita come `mc` e `m3` sulla stessa bolla. Il confronto fra
quantita passa da `unitaConsumoConfrontabile` (gia esistente), mai dal testo grezzo.

### Cosa resta vero della lettura difficile

La bolla e comunque il documento fragile: fotografata, a volte accartocciata. Delle
265 bolle di Azienda A **209 sono state inserite senza passare dalla lettura AI**. Ma la
risposta non e rinunciare alle righe: e che **cio che la bolla non dice, lo dira la
fattura** — e viceversa. Nessun campo dipende da un solo documento, tranne quelli che
solo quel documento possiede.

## 2. Il processo, in tre tempi

```
 T1  ARRIVO — giorno 0, in cantiere o in magazzino
 ┌──────────────────────────────────────────────────────────────┐
 │  Foto della bolla  →  numero · data · fornitore · dove va    │
 │                                                              │
 │  Esito: «la merce è arrivata».                               │
 │  · a cantiere  → niente giacenza, costo in attesa            │
 │  · a magazzino → giacenza con valore PROVVISORIO             │
 │  Nessun costo registrato. Nessuna riga digitata.             │
 └──────────────────────────────────────────────────────────────┘
                                │
                                │  passano 5 · 40 giorni
                                ▼
 T2  FATTURA — automatico, quando lo SDI consegna l'XML
 ┌──────────────────────────────────────────────────────────────┐
 │  L'XML cita le bolle che copre (numero + data).              │
 │  Il sistema le cerca e le aggancia da sé.                    │
 │                                                              │
 │  Le righe della FATTURA diventano le righe della BOLLA:      │
 │  quantità, descrizione, unità, prezzo. Esatte.               │
 │                                                              │
 │  Esito: la bolla si completa da sola. Il valore entra.       │
 │  Il costo nasce QUI, una volta sola.                         │
 └──────────────────────────────────────────────────────────────┘
                                │
                                ▼
 T3  DESTINO — automatico, deciso dalla bolla
 ┌───────────────────────────────┬──────────────────────────────┐
 │  bolla → CANTIERE             │  bolla → MAGAZZINO           │
 │  costo della commessa, subito │  giacenza valorizzata        │
 │  nessuna giacenza             │  costo alla futura uscita,   │
 │                               │  al medio ponderato          │
 └───────────────────────────────┴──────────────────────────────┘
```

Il punto di T2 non è l'automazione per sé: è che **l'incertezza della bolla si
risolve da sola col tempo**, senza che nessuno ritorni sul documento.

---

## 3. Gli stati della bolla

Lo stato lo calcola il sistema. L'utente non lo imposta.

| Stato | Che cosa significa | Chi deve fare qualcosa |
|---|---|---|
| **Arrivata** | ho la foto e l'intestazione | nessuno |
| **Da fatturare** | la merce è dentro, il valore è provvisorio | nessuno: si aspetta la fattura |
| **Fatturata** | agganciata alla fattura, valore vero | nessuno. È lo stato finale buono |
| **Discordante** | la fattura dice quantità o prezzi diversi dalla bolla | **l'ufficio, subito** |
| **Senza bolla** | fattura di merce che non ha una bolla in casa | l'ufficio, quando può |

Lo stato *Discordante* è il motivo per cui conviene avere entrambi i documenti.
Non è burocrazia: è il controllo. «Ti hanno fatturato 120 sacchi di cemento, la bolla
firmata in cantiere dice 100.» Oggi nessuno dà questa informazione al titolare, e la
differenza la paga.

Le due uniche liste che chiedono attenzione sono queste:

1. **Discordanze** — bolla e fattura non tornano.
2. **Merce in casa non fatturata** — oltre i termini: o manca una fattura, o la bolla è doppia.

Tutto il resto scorre senza che nessuno guardi.

---

## 4. Le quattro regole antidoppione

Sono invarianti, non controlli nell'interfaccia: vanno nel database.

**R1 — Il costo nasce da un documento solo: la fattura.**
L'ODA è la *previsione* del costo, la fattura è il costo. La bolla **non genera mai**
un costo. Oggi esiste una strada che lo fa (`ddt_ricezione.company_cost_id`, il
pulsante «registra il costo dalla bolla»): non è ancora stata usata da nessuna azienda
vera (0 su 589 bolle), e va chiusa prima che lo sia. Unica eccezione, dichiarata: il
fornitore che non fattura.

**R2 — Una riga di bolla si carica una volta sola.**
Già vero: `ddt_conferma_consegna` scrive `ddt_consegne` con chiave di idempotenza e
rifiuta una quantità oltre quella ancora da confermare sulla bolla. Il problema non è il
vincolo, è che la conferma non la fa nessuno: Azienda A ha 571 righe su 618 mai
confermate. Vedi `docs/piano-magazzino-bolla-fattura.md`, lotto 1.

**R3 — Una riga di fattura si assegna una volta sola.**
Già vero: commesse + magazzino + spese generali = imponibile, con il vincolo che la
somma torni. Il motore c'è ed è buono (divide una fattura bolla per bolla usando i
riferimenti di riga dell'XML: una fattura di calcestruzzo, 71 voci in 41 bolle).

**R4 — La merce in cantiere non entra in giacenza; la merce in giacenza non è costo
di nessuna commessa finché non esce.**
Già tre vincoli sul database dal 29/10.

---

## 5. Che cosa manca

Il piano di lavoro, con i lotti e le verifiche, è in
`docs/piano-magazzino-bolla-fattura.md`. In breve: i collegamenti esistono
(`ddt_consegne` per bolla→movimento, `fattura_ddt` per fattura→bolla, agganciata al 91%
su Azienda A); manca che si usino. La conferma della consegna non la fa nessuno,
l'aggancio è spento in quattro aziende, il dizionario del fornitore ha una riga, e la
quota a magazzino vale 0 €.

---

## 6. Perché questo processo scala

**L'azienda che carica solo le fatture** percorre lo stesso processo partendo da T2: è la
fattura a creare la bolla che manca, e la merce entra in magazzino dalla ripartizione
(«questa voce va a magazzino»). Se la bolla arriva dopo, si fonde con quella creata dalla
fattura invece di aggiungersi. L'ordine in cui arrivano i documenti non cambia la giacenza
finale. Le regole sono in `docs/piano-magazzino-bolla-fattura.md`, F12.

**L'azienda senza magazzino salta T1.** La maggioranza delle aziende in piattaforma non
ha giacenze: riceve fatture e le ripartisce sui cantieri. Per loro il processo è lo
stesso con un tempo in meno — non un altro processo, e non una funzione da spegnere.

**L'azienda col magazzino percorre tutti e tre i tempi**, e la fatica che le chiediamo
in cantiere è una foto e quattro campi.

**Nessuno dei due dipende dalla qualità dell'OCR.** È questo che lo rende sostenibile:
la precisione non viene dalla disciplina di chi carica, viene dal documento fiscale che
arriva comunque.
