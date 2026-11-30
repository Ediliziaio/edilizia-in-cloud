# I cinque documenti del cantiere: censimento e piano a lotti

30/11/2026. Nasce dal capitolato del titolare (rapportino lavori, rendiconto lavori, giornale dei
lavori, rapportino trasporti, rendiconto trasporti: un dato inserito una volta sola). Cinque
censimenti in sola lettura su codice e dati di produzione; i numeri qui sotto sono misurati, non
stimati.

## Che cosa abbiamo trovato, in sei righe

1. **L'impianto c'è quasi tutto; il dato non ci entra.** Registro viaggi: 0 righe. Registro
   quantità: 3 movimenti veri su 2.275. Giornale automatico: costruito, acceso in 0 aziende.
   Regolarizzazioni magazzino dai rapportini: 0.
2. **89 rapportini fermi in attesa di approvazione** nelle aziende vere (il grosso su una sola azienda, da quasi quattro settimane).
   Finché non sono approvati non esistono a valle: niente costo, rendiconto, avanzamento, giornale, SAL.
3. **59 commesse in appalto su 83 hanno importo zero**: il loro ricavo vive solo nelle righe di
   rendiconto, e il margine parte dall'importo. Sono invisibili al controllo di gestione.
4. **Manca la chiave «lavorazione × giorno».** I costi arrivano alla commessa o alla fase (3 costi
   su 1.609 hanno la fase), il prodotto alla riga di rendiconto. Per questo «€/m² reale» e
   «marginalità per lavorazione» non si possono calcolare.
5. **Una falla provata:** `rapportino_rimasto_fuori(uuid)` è SECURITY DEFINER, eseguibile da
   qualsiasi utente autenticato e senza controllo di azienda.
6. **Due letture lente:** elenco rapportini 2,2 s per 1.450 righe; `v_ordine_marginalita` 2,5 s per
   288 commesse, e cresce con le commesse di *tutta* la piattaforma.

## Tre decisioni che servono prima del codice

| # | Decisione | Perché blocca |
|---|---|---|
| D1 | Il costo di un'ora: quello vero del dipendente (rapportino) o quello standard di listino (rendiconto)? | Oggi convivono e danno due margini diversi per lo stesso lavoro |
| D2 | Su un trasporto: vince il prezzo di listino scritto sulla voce o il costo calcolato? | Senza questo il costo viaggio può sommarsi alla voce |
| D3 | Le 11 pagine di giornale già visibili al cliente: restano o si chiudono? | La colonna nasce «visibile»: va cambiato il valore predefinito |

## I lotti, in ordine

### Lotto 0 — La falla (subito, piccolo)
Guardia (`puo_vedere_commessa` + `can_view_order_amounts`) su `rapportino_rimasto_fuori`, più la
scansione di tutte le `SECURITY DEFINER` eseguibili da `authenticated` e prive di controllo.
**Prova:** un utente di un'altra azienda non deve più ottenere righe. Serve una migrazione.

### Lotto 1 — Sbloccare la coda (piccolo, valore immediato)
Approvazione in blocco con anteprima di ore e conflitti (a lotti di 10-20, i trigger sono ~20 per
riga); «Annulla» separato da «Rifiuta»; avviso sui rapportini fermi da più di N giorni.
**Prova:** 89 rapportini smaltiti senza aprirli uno a uno; i costi compaiono a valle.

### Lotto 2 — Le 59 commesse invisibili (medio)
Il rendiconto confermato entra nel ricavo della commessa, così le commesse a economia tornano nel
margine. Attenzione al doppio conteggio con SAL e fatture.
**Prova:** le 59 commesse smettono di avere semaforo grigio; i totali delle altre non cambiano.

### Lotto 3 — Una sola risposta per domanda (medio)
Una regola per «le ore di un rapportino» (oggi quattro: su Demo 2 danno 31.214 contro 75.139 ore) e
una per «valore eseguito» (oggi tre, e per 7 aziende su 10 le fasi pesano tutte uguali).
**Prova:** presenze, costi del personale e riepiloghi danno lo stesso numero; avanzamento, lavori in
corso e margine a fine lavori concordano.

### Lotto 4 — I trasporti esistono davvero (medio)
Mezzo scelto (non scritto) nel viaggio; costo viaggio composto da carburante, autista, pedaggi e
quota mezzo; spese del viaggio con ricevuta; ripartizione su più commesse con i criteri del
capitolato, riusando il metodo in centesimi del riparto carburante.
**Prova:** l'esempio del capitolato (120 km, 4 h → 198 €, 1,65 €/km) torna; la somma delle quote
torna sempre al totale.

### Lotto 5 — Lavorazione per giorno (grande, il cuore)
La sottofase (e la data) arrivano sui costi e sulle ore; il valore eseguito diventa quantità ×
prezzo della voce.
**Prova:** l'esempio del capitolato (35 m² a 50 € → 1.750 prodotti, 1.050 di costi, 40%) torna per
quella lavorazione e quel giorno.

### Lotto 6 — Giornale: riservatezza e accensione (piccolo)
Valore predefinito di `visibile_cliente` a falso e colonne ridotte per il cliente; esportazione per
periodo e «solo firmate»; accendere la bozza automatica su un'azienda vera e collaudarla.
**Prova:** una pagina nuova non raggiunge il cliente senza una scelta; il PDF per il cliente non
contiene bozze.

### Lotto 7 — Prestazioni (medio)
Diritti calcolati una volta per azienda invece che per riga; filtro azienda dentro la proiezione
dell'economia; indici composti su `campo_rapportini`; via i troncamenti silenziosi
(`useCostiPersonale` a 2.000, letture senza limite).
**Prova:** elenco rapportini e marginalità sotto il secondo, misurati con utente vero.

### Lotto 8 — Il supervisore (medio)
Un controllo notturno deterministico che raccoglie ciò che già esiste (voci rimaste fuori, materiali
da regolarizzare, viaggi da completare, rapportini mancanti, DDT senza ordine) e lo propone, senza
decidere. L'AI eventualmente sopra, per il racconto.
**Prova:** ogni mattina l'elenco di cosa manca, senza falsi allarmi.

## Quello che NON facciamo
- Non si riscrive ciò che funziona: firma del giornale, catena rendiconto → SAL → fattura, DDT
  ricevuti, coda offline del rapportino, permessi per colonna.
- Non si aggiungono funzioni all'app di cantiere finché l'attrito vero è sull'ufficio (18 rapportini
  dal campo nelle aziende vere, contro 167 scritti dall'ufficio).
- Niente AI dove serve un calcolo: costi e valorizzazioni restano deterministici.

## Fonti
Censimenti del 30/11/2026 su `campo_rapportini` (4.434 righe, 96% Demo 2), `rendiconti_giornalieri`
(37), `appalto_sal` (13), `giornale_lavori` (22), `mezzi_viaggi` (0), `avanzamento_movimenti`
(2.275, di cui 3 veri), `company_costs` (1.609 su commessa, 3 con fase).
