# Fase 1 — Blindatura del SAL: rapporto delle prove (07/12/2026)

Migrazioni applicate in produzione e riallineate nel registro:

- `20290822100000_sal_blindatura`: il SAL emesso diventa intoccabile, il tetto del contratto è
  controllato nel database, il CIG è obbligatorio per gli enti pubblici, è ammessa una sola bozza
  per commessa e la ritenuta deve stare tra 0 e 20%.
- `20290822100100_generale_sal_variante_a_regole`: **difetto trovato durante le prove.**
  «Emetti SAL» della commessa generale falliva con `permission denied for table sal_records`
  per quasi tutti gli utenti. Tra questi il titolare dell'impresa del caso pilota, che non
  avrebbe potuto emettere la bozza per il comune committente.

## A. Prove in transazione annullata (nessun dato toccato)

Le prove impersonano l'amministratore della Demo Azienda 2 e usano SAL veri di quell'azienda.

| # | Tentativo | Esito |
|---|---|---|
| T1 | Cambiare l'importo di un SAL emesso | bloccato: «Il SAL n. 3 è già emesso: importo, numero e data non si cambiano più» |
| T2 | Cancellare un SAL emesso | bloccato: «Il SAL n. 1 è emesso: non si cancella» |
| T3 | Riportare un SAL emesso in bozza | bloccato: «non può tornare «bozza»» |
| T4 | Cambiare le voci di un SAL emesso | bloccato: «le sue voci non si cambiano più» |
| T5 | Seconda bozza sulla stessa commessa | bloccato: «C'è già un SAL in bozza su questa commessa» |
| T6 | Emettere oltre il valore del contratto | bloccato: «porta il cumulativo a 274.701,27 €, oltre il valore del contratto (269.701,27 €)» |
| T7 | Emettere entro il tetto | **passa** |
| T8 | Aggiungere il certificato a un SAL emesso | **passa** (come prima) |
| T9 | Emesso → firmato | **passa** |
| T10 | Cambiare il certificato di un SAL firmato | bloccato |
| T11 | Cambiare un certificato da cui ne dipende uno successivo | bloccato |
| T12 | Aggiungere una nota a un SAL emesso | **passa** |
| T13 | Nuova bozza con le voci (insert … returning) | **passa** |
| T14 | SAL di un ente pubblico senza CIG | bloccato |
| T15 | Lo stesso SAL dopo aver scritto il CIG | **passa** |

Correzione dell'emissione, sempre in transazione annullata:

| Azienda | Prima della correzione | Dopo la correzione |
|---|---|---|
| Impresa del caso pilota | permission denied | lordo 17.500,00 · ritenuta 87,50 · netto 17.412,50 |
| Demo Azienda | permission denied | lordo 69.030,00 · ritenuta 3.451,50 · netto 65.578,50 |
| Demo 2 sul SAL del caso pilota | — | rifiutato: «SAL di contratto non trovato» |

## B. Simulazione reale in Demo Azienda 2 (dati salvati)

L'appalto simulato è l'accordo quadro DEMO2-0017, «manutenzione strade comunali», con il
Comune di Valle Verde.

**Contratto**

| Voce | Valore |
|---|---|
| Base d'asta | 1.000.000 € |
| Ribasso | 12% |
| Sicurezza | 25.000 € |
| **Valore del contratto** | **905.000 €** |
| Anticipazione | 181.000 € (20%) |
| Ritenuta | 0,50% |
| Split payment | sì |
| CUP | B19H26000010004 |

Gli ordini di lavoro valgono 365.000 € + 520.000 €, scritti a prezzi non ribassati. È un errore
voluto: il tetto deve accorgersene all'ultimo SAL.

| Passo | Risultato |
|---|---|
| SAL 1 con il CIG vuoto | bloccato: «Contratto con un ente pubblico (split payment) senza CIG» |
| Scritto il CIG Y9X8W7V6U5 → SAL 1 | emesso: lordo 283.840,00 − ritenuta 1.419,20 − anticipazione 56.768,00 = **225.652,80** |
| Ritocco, cancellazione o riapertura del SAL 1 | bloccati |
| SAL 2 | emesso: lordo 337.320,00 − 1.686,60 − 67.464,00 = **268.169,40** |
| Seconda bozza insieme | bloccata |
| SAL 3 al 100% | bloccato: «porta il cumulativo a 910.000,00 €, oltre il valore del contratto (905.000,00 €)» |
| Atto aggiuntivo n. 1 di +5.000 € → SAL 3 | emesso: lordo 288.840,00 − 1.444,20 − 56.768,00 = **230.627,80** |

Controlli sui risultati:

- **Anticipazione recuperata:** 56.768 + 67.464 + 56.768 = 181.000 €, cioè tutta.
- **Ritenute accumulate:** 4.550,00 €, che tornano allo svincolo.

I PDF in questa cartella li produce lo stesso codice di stampa del gestionale
(`generate-sal-pdf/render.ts`), a partire dai dati salvati.

## Cosa si vede nei PDF e va nelle fasi successive

- Il verbale non cita l'atto aggiuntivo che ha portato il contratto a 910.000 € → **fase 4**,
  certificato di pagamento.
- Mancano il riepilogo dell'anticipazione (erogata, recuperata, residua) e quello delle
  ritenute accumulate → **fase 4**.
- Il SAL 3 è l'ultimo solo perché lo dice la nota: non c'è ancora il «SAL finale» → **fase 5**.
- Per il caso pilota la riga «SAL precedenti» resterebbe a zero: mancano i SAL già emessi fuori dal
  gestionale → **fase 2**.
