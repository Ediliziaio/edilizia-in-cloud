# Nuovi tipi di commessa: piano di lavoro

**Data:** 22/12/2026 · **Stato:** approvato il 22/12; tappa 1 costruita in locale, non online · **Parte da:** Impostazioni → Tipi di commessa

## In breve

- Si aggiungono **tre tipi**: Manutenzioni, Condominio, Commessa interna.
- Le manutenzioni che hai già **non si rifanno**: entrano nelle commesse, in una macro commessa per cliente con sotto una sottocommessa per ogni cosa da curare.
- Il resto (accordo quadro, più imprese insieme, affitto, garanzia) sono **opzioni** dei tipi che esistono, non tipi nuovi.
- Si lavora in **sette tappe**. Ognuna serve da sola e si può pubblicare da sola.
- I tipi nuovi nascono **spenti**: chi non li accende non vede nessuna differenza. Per le manutenzioni vuol dire che restano le pagine di oggi.

Prima di aggiungere, vanno sistemate **alcune cose delle manutenzioni di oggi** che sembrano funzionare e non funzionano (tappa 1).

**Tre parole, sempre le stesse:** la *manutenzione* è la cosa che curi (la caldaia); il *contratto* è l'accordo a canone; la *visita* è quando ci torni.

---

## 1. Da dove si parte

### Che cosa c'è già e si riusa

| Cosa | Dove sta | Serve per |
|---|---|---|
| Manutenzioni con codice, scheda e storico | Assistenza → Manutenzioni | Manutenzione |
| Contratto con canone, inizio, scadenza | dentro la manutenzione | Manutenzione |
| Visite programmate, con lista di cose da fare e firma | dentro la manutenzione e in Assistenza | Manutenzione |
| Intervento gratuito «perché c'è il contratto» oppure a pagamento | scheda dell'intervento | Manutenzione |
| Fattura del canone per periodo, senza doppioni | dentro il contratto | Manutenzione |
| Commessa generale con commesse dentro, costi comuni, documenti | Commesse | tutti e tre |
| Il calcolo che divide i costi per millesimi, metri quadri o importo (i dati dei proprietari vanno costruiti) | commessa generale | Condominio |
| Ritenuta del 4% del condominio | Fatturazione | Condominio |
| Accordo quadro: tetto, quanto resta, avviso sotto il 10%, quota dell'impresa | contratto d'appalto | Opzioni |
| Interventi collegati alla commessa, costo della garanzia per manutenzione | Commesse e Assistenza | Opzioni |

### I numeri veri (22/12/2026)

- **Manutenzioni:** 5 in tutto, 4 su aziende di prova e 1 su un'azienda vera. La base c'è, ma quasi nessuno la usa ancora.
- **Condomini:** 98 clienti si chiamano «Condominio…», in 9 aziende; 28 commesse in 3 aziende. È un bisogno che si vede già.
- **Commesse senza cliente:** 318 tra quelle normali. Dai dati non si capisce se sono lavori interni o clienti non scritti. Quindi la commessa interna va **dichiarata**, non indovinata.

### Sei cose che oggi non funzionano

| # | Che cosa succede | Perché | Tappa |
|---|---|---|---|
| 1 | **Una funzione online può creare interventi in tutte le aziende**, e non controlla chi la chiama. Finora non risulta nessun intervento creato così | `alert-manutenzione` è pubblicata senza una verifica propria | 1, **per prima** |
| 2 | **Le visite in scadenza non creano l'intervento da sole.** Oggi si fa a mano con «Pianifica» | La stessa funzione dovrebbe farlo, ma nessuno la fa partire. E così com'è **non va accesa**: ogni giorno creerebbe un altro intervento uguale | 1 |
| 3 | **Mettere un contratto su «Cessato» dà errore** | La pagina scrive «cessato», il database accetta solo «terminato» | 1 |
| 4 | **«Rinnovo automatico» non rinnova niente.** E la spunta nasce già accesa, quindi non è detto che sia una scelta | Nessun programma prolunga il contratto; al massimo può partire un avviso | 1 la scritta, 3 il rinnovo vero |
| 5 | **Nella commessa ogni intervento gratuito risulta «in garanzia»**, anche se è compreso nel contratto o fatto per cortesia | La pagina non guarda il motivo | 1 |
| 6 | **Un contratto copre una cosa sola.** Dieci caldaie dello stesso cliente vogliono dieci contratti | Il contratto è legato a una sola manutenzione | 3 |

---

## 2. Le regole che valgono per tutto

1. **Un dato sta in un posto solo.** Lo stesso contratto si vede da Commesse e da Assistenza, ma è uno.
2. **Ogni euro si conta una volta.** La fattura del canone, l'intervento a pagamento e il lavoro extra non si sommano due volte.
3. **Spento finché non lo accendi**, azienda per azienda.
4. **Si parte in un minuto:** quattro campi, il resto dopo.
5. **«Nuova commessa» resta corta:** si vedono solo i tipi accesi. Con un tipo solo, la domanda non compare.
6. **Niente messaggi ai clienti da soli.** L'app prepara, una persona conferma.

---

## 3. Manutenzioni: una macro commessa con le sottocommesse sotto

*Deciso dal titolare il 22/12/2026. Sostituisce la scelta del 26/11, che le teneva fuori dalle commesse.*

**Per chi:** hai clienti da cui torni più volte, con o senza un canone.

### La struttura

```
MACRO     Manutenzioni — Residenza Aurora        6.000 € / anno · scade il 31/12/2027
          contratto · canoni · scadenze · margine di tutto
│
├── SOTTO    Caldaia scala A        in regola · prossima visita 14 gen
├── SOTTO    Caldaia scala B        in ritardo di 6 giorni
├── SOTTO    Cancello carraio       in regola
└── SOTTO    Sostituzione pompa     lavoro extra, commessa normale
```

| Livello | Che cos'è | Che cosa ci sta |
|---|---|---|
| **Macro** | il cliente, con il suo contratto se c'è | canone, scadenza, rinnovo, fatture del canone, totale di costi e margine |
| **Sottocommessa** | una cosa da curare (caldaia, cancello) | scheda tecnica, ogni quanto si torna, visite, rapportini, materiali, costi, foto |
| **Intervento** | una singola uscita | data, tecnico, ore, firma. **Non** è una commessa: resta un intervento |

### Le regole che la tengono in ordine

1. **Il contratto copre tutte le cose da curare sotto la macro.** I lavori extra stanno sotto anche loro, ma si fatturano a parte. Dieci caldaie, un contratto solo. Due contratti con lo stesso cliente sono due macro.
2. **Senza contratto va bene lo stesso:** la macro c'è, manca solo il canone. Unica eccezione alla regola «una macro per cliente»: la macro «Manutenzioni senza contratto», una per azienda, raccoglie i clienti con una cosa sola. Il cliente è scritto su ogni sottocommessa.
3. **Due livelli, mai tre.** Le visite stanno dentro la sottocommessa, non sotto come altre commesse: se no in un anno l'elenco avrebbe centinaia di righe.
4. **I soldi una volta sola:** il canone sta sulla macro, i costi delle uscite sulle sottocommesse, il totale li somma.
5. **Non sono cantieri:** nell'elenco Commesse la macro è una riga chiusa, con un filtro per vederla o nasconderla. Non si accendono messaggi, automazioni o fasi pensate per le commesse nuove.

### Un posto solo invece di tante pagine

| Oggi | Domani |
|---|---|
| Scheda manutenzione, pagina a parte | è la sottocommessa, scheda «Manutenzione». Il vecchio indirizzo porta lì |
| Contratto dentro ogni manutenzione | uno, sulla macro |
| Storico della manutenzione, altra pagina | dentro la sottocommessa |
| Assistenza → Manutenzioni | resta come **agenda**: che cosa scade, di tutti i clienti. Si tocca e si apre la sottocommessa |
| Creazione in punti diversi | una finestra sola: cliente → che cosa → ogni quanto → contratto (facoltativo) |

### Che cosa si aggiunge

- **Compreso o extra:** il contratto dice quante visite sono comprese. All'intervento l'app propone «compreso» o «a pagamento», e tu puoi cambiare.
- **Rinnovo vero:** avviso prima della scadenza, nuovo periodo nello storico. Il canone nuovo si conferma sempre.
- **Canoni da fatturare:** un elenco pronto, periodo per periodo, solo per i contratti attivi. La fattura nasce come bozza, già collegata alla macro.
- **Margine:** canoni ed extra contro ore, trasferte e materiali.

### Le manutenzioni che ci sono già

Un pulsante «Porta nelle commesse» mostra prima come verranno raggruppate, per cliente. Si conferma e si può tornare indietro. Niente si copia: le schede restano le stesse, cambia dove si aprono. Oggi sono 5 in tutto, quindi è il momento giusto.

**Dal telefono:** prossima visita, interventi, «Segna la visita fatta». I soldi solo a chi ha il permesso.

---

## 4. Condominio

**Per chi:** lavori su un palazzo, con un amministratore, parti comuni e a volte lavori dentro i singoli appartamenti.

### L'idea

```
Commessa «Condominio Via Verdi 12»              184.000 €
├── Parti comuni             facciata, tetto (una o più commesse)
├── Lavori privati           Int. 4 – finestre · Int. 7 – bagno (commesse normali)
├── Proprietari              24 appartamenti · 1.000/1.000
└── Quote                    per proprietario: dovuto · versato · manca
```

### Che cosa si aggiunge

- **Amministratore e condominio separati:** la fattura va al condominio, le comunicazioni all'amministratore. Un amministratore con più palazzi si scrive una volta.
- **Proprietari e millesimi**, incollati da Excel. Il totale deve fare 1.000, e se non torna l'app dice di quanto.
- **Più tabelle:** generale, scale, ascensore. Ogni lavoro comune usa la sua.
- **Riparto pronto:** quanto tocca a ciascuno, in PDF per l'amministratore.
- **Chi ha pagato e chi no**, se l'amministratore comunica i versamenti. È facoltativo: chi fattura solo al condominio non lo accende.
- **Lavori privati** collegati al palazzo ma con cliente, preventivo e fattura propri.
- **Ritenuta del 4%** proposta in fattura (il calcolo c'è già).

**Attenzione:** l'elenco dei proprietari contiene dati personali e situazioni di pagamento. Lo vede solo chi ha il permesso sugli importi, mai l'operaio dal telefono.

**Da chiarire con il commercialista:** quando la ritenuta del 4% non si applica (per esempio con i bonifici per le detrazioni) e come si riparte l'IVA. L'app propone, non decide.

---

## 5. Commessa interna

**Per chi:** lavori per te stesso, come il capannone, lo showroom, il magazzino, un mezzo da allestire.

- Niente cliente, niente prezzo, niente fattura.
- Ci sono budget, ore, materiali, fornitori, fasi e squadra. Il numero in alto è **speso su previsto**.
- **Non entra** in venduto, margine medio, incassi e classifiche.
- I costi **non spariscono**: nel controllo di gestione si vedono in una riga «Commesse interne», una volta sola.
- Si crea con due campi: nome e budget (facoltativo).

È il tipo più semplice da usare e il più delicato sotto: se un solo conteggio la dimentica, abbassa il margine di tutta l'azienda.

---

## 6. Il resto: opzioni, non tipi

| Caso | Dove va | Che cosa si aggiunge |
|---|---|---|
| **Accordo quadro** (un tetto di spesa, tanti lavori) | Appalto a contratto | quanto resta c'è già; mancano l'avviso prima della scadenza e una barra «usato su tetto» |
| **Più imprese insieme** | Appalto a contratto | la tua quota c'è già; mancano i nomi e le quote delle altre imprese |
| **Costruire per affittare** | Sviluppo immobiliare | unità «in affitto» con canone e scadenza, invece che «in vendita» |
| **Garanzia** | commessa normale chiusa | gli interventi sono già collegati; manca il totale «quanto ci è costata la garanzia» |
| **Lavori in economia** (pagati a ore e materiali) | non serve niente | è un modo di farsi pagare, non un tipo |
| **Appalto pubblico** | non serve niente | c'è già in Appalto |
| **Chiavi in mano** | non serve niente | è una commessa cliente |

---

## 7. Come cambia «Nuova commessa»

Tre gruppi, e si vedono solo le righe accese:

| Per un cliente | Più lavori insieme | Per te |
|---|---|---|
| Commessa cliente | Appalto a contratto | Commessa interna |
| Lavoro per appaltatore | Condominio | Sviluppo immobiliare |
| | Manutenzioni | Compra, ristruttura, vendi |

In **Tipi di commessa** gli stessi gruppi, nello stesso ordine: una riga e un interruttore per ciascuno.

---

## 8. Le tappe

| # | Tappa | Che cosa ottieni | Grandezza | Database |
|---|---|---|---|---|
| **1** | **Riparare le manutenzioni** | funzione protetta, «Cessato» funziona, un intervento solo per ogni visita (per chi lo accende), il rinnovo dice la verità, garanzia scritta giusta | media | sì |
| **2** | **Preparare il terreno** | niente di visibile: serve perché oggi l'app tratta ogni tipo nuovo come una vendita di case | media | sì |
| **3a** | **Manutenzioni nelle commesse** | macro e sottocommesse, una finestra sola per creare, le manutenzioni esistenti portate dentro, Assistenza come agenda | grande | sì |
| **3b** | **Contratto e soldi** | contratto sulla macro, compreso/extra, canoni da fatturare, rinnovo, margine | grande | sì |
| **4** | **Commessa interna** | i lavori per te, fuori dai margini dei clienti | media | sì |
| **5** | **Condominio, base** | palazzo, amministratore, proprietari, millesimi, riparto in PDF, lavori privati; proposta, uno per uno, per i clienti che già si chiamano «Condominio…» | grande | sì |
| **6** | **Condominio, quote** | dovuto, versato, manca | media | sì |
| **7** | **Opzioni** | accordo quadro, più imprese, affitto, garanzia: quattro lavori separati | medie | in parte |

La 1 viene prima di tutto perché oggi l'app promette cose che non fa. La 2 è obbligatoria prima della 3 e della 5. La 4 si può fare anche prima della 3. La 6 ha senso solo se qualcuno usa la 5.

### Quando una tappa è finita

- **1:** chi non è autorizzato riceve un rifiuto; un contratto si chiude senza errore; il controllo giornaliero parte davvero e, lanciato due volte, crea **un** intervento; se l'intervento viene chiuso senza firma l'app chiede se la visita è stata fatta, così la scadenza non resta ferma; le aziende che non accendono l'opzione non vedono interventi nuovi.
- **2:** sviluppo, compravendita e appalto danno gli stessi numeri di prima, confrontati su dati veri in sola lettura.
- **3a:** una manutenzione si apre da Commesse e da Assistenza e la pagina è la stessa; portare dentro le esistenti e tornare indietro non perde niente; creare dieci cose sotto un cliente non fa partire nessun messaggio, automazione o fase; i costi di un intervento compaiono una volta sola.
- **3b:** dieci cose sotto un contratto; un anno di canoni senza doppioni; un rinnovo provato con lo storico; un intervento compreso e uno extra; margine uguale al conto fatto a mano.
- **4:** con una commessa interna da 50.000 €, venduto e margine clienti non si spostano di un euro.
- **5:** 24 proprietari incollati da Excel; se i millesimi non fanno 1.000 l'app lo dice; le quote sommano al centesimo al totale dei lavori.
- **6:** un versamento parziale si vede giusto; chi non ha il permesso non vede i nomi di chi non ha pagato.
- **7:** ogni opzione accesa dà il numero giusto su un caso vero; spenta, non cambia nessuna schermata.

---

## 9. I rischi

| Rischio | Come si evita |
|---|---|
| Un tipo nuovo viene mostrato come una vendita di case: oggi succede in circa 17 punti dell'app | tappa 2: per ogni tipo si scrive una volta sola quali schede ha, e le pagine leggono da lì |
| Soldi contati due volte tra canone, intervento e commessa | un conto solo, fatto dal database, con prova su dati veri |
| La commessa interna sporca i margini | elenco di tutti i conteggi prima di cominciare e una prova per ciascuno |
| Interventi doppi: dal controllo giornaliero, o insieme a un'automazione che crea già interventi | un intervento aperto per visita, garantito dal database; chi ha già l'automazione viene avvisato prima di accendere |
| Al primo avvio arrivano tutti gli arretrati come «urgenti» | gli arretrati si mostrano in un elenco e si creano solo con la tua conferma |
| Si rinnovano contratti che nessuno ha scelto di rinnovare | la spunta nasce spenta; quelli già accesi vanno confermati prima |
| Troppe scelte in «Nuova commessa» | si vedono solo i tipi accesi |
| Costruire cose che nessuno usa | dopo la 3 e dopo la 5 ci si ferma e si prova con un'azienda vera |

---

## 10. Decisioni

**Prese il 22/12/2026**
1. Si parte dalle riparazioni (tappa 1), poi si procede.
2. Le manutenzioni entrano nelle commesse: una macro con le sottocommesse sotto.

**Ancora da prendere**
1. **Il nome del tipo:** consiglio **Manutenzioni**, perché la macro può non avere un contratto.
2. **Il rinnovo:** consiglio che si rinnovi da solo se l'hai acceso, con avviso prima; il canone nuovo sempre con conferma.
3. **Con chi si prova:** serve un'azienda che fa manutenzioni e una che lavora con i condomini.

---

## 11. Che cosa non facciamo

- Non creiamo una commessa per ogni uscita: le visite restano interventi dentro la sottocommessa.
- Non facciamo un programma per amministratori di condominio: niente bilanci, assemblee o solleciti ai proprietari.
- Non mandiamo fatture, avvisi o email ai clienti in automatico.
- Non aggiungiamo tipi per i casi della sezione 6.
- Non trasformiamo da soli i 98 clienti «Condominio…»: l'app lo propone, uno per uno.

---

## 12. Appunti tecnici

*Per chi costruisce.*

**Regole di consegna.** SQL nuovo solo in `supabase/migrations-pending/`; si applica quando il titolare dà il via, con la procedura di `CLAUDE.md`. Testi in `t("…")` e otto dizionari. Tabelle nuove con `company_id`, RLS, permessi, catalogo backup (`admin_backup_tabelle_scoperte()` vuota) e prova di INSERT … RETURNING. Dati di prova solo in Demo Azienda 2. Per ogni tappa: un piano tecnico suo, una revisione indipendente, prova a 390, 768 e 1440.

**Tappa 1** (costruita in locale; online quando si pubblica e si applica `20291231190000_manutenzioni_riparazioni`)
- `alert-manutenzione` è ritirata: risponde 410 e non scrive più. Finché non si pubblica, online c'è ancora la vecchia.
- Al suo posto `private.manutenzione_prepara_visite`, chiamata da pg_cron ogni mattina: scelta per singola ricorrenza, spenta di base, mai gli arretrati, un intervento per scadenza, nessuna automazione dell'azienda.
- Il trigger `manutenzione_visita_registrata` stacca dalla ricorrenza l'intervento rimasto aperto quando la visita è registrata altrove: senza, l'indice `visita_aperta_per_piano` bloccava tutte le visite dopo.
- Chiudere un intervento cambiando lo stato propone «Segna fatta», col giorno in cui si è andati.
- Stato `terminato` al posto di `cessato` (pagina, `check-scheduled-triggers`, Silvio). Rinnovo spento di base e scritto per quello che è.
- Motivo vero al posto di «in garanzia» per tutti (`OrderAssistenzaTab`, `scheda_commessa`).
- **Resta:** l'automazione `manutenzione_scheduled` + `crea_ticket` crea interventi senza `piano_visita_id`. Oggi non la usa nessuno.

**Tappa 2**
- **Fatto:** `DEFINIZIONI_MODELLI[...].immobiliare` ed `eImmobiliare()` al posto di `modello !== "appalto"`. Un tipo nuovo non nasce più immobiliare.
- **Da decidere col primo tipo nuovo,** perché scelgono fra due aspetti (`modello === "appalto" ? … : …`): `CommessaGeneraleDettaglio`, `PerPartire`, `QuadroPrevisionale`, `QuadroScenari`, `CronoprogrammaOperazione`, `NuovaGeneraleDialog`, `DatiScheda`, `TabellaVoci`, `formato.ts`, `numeriChiave.ts`, `perPartire.ts`, `cruscottoGenerali.ts`, `documenti.ts`, `OrdersList` (gruppi appalti/operazioni). Le altre capacità (`contratto`, `sal`, `manutenzione`, `proprietari`) si aggiungono quando servono.
- Vincoli con l'elenco dei modelli: `commesse_generali`, `company_commesse_generali_settings`, `commesse_generali_documenti_voci`. `generale_ipotesi` e `generale_letture` restano come sono.
- Vincolo `company_commesse_generali_un_modo_di_creare`: va deciso se una commessa interna accesa basta da sola. Il suo interruttore va accanto a `commessa_cliente_attiva`.
- Funzioni: `commessa_generale_crea`, `commesse_generali_commessa_cliente_salva`, `commesse_generali_impostazioni_salva`, `generale_nome_modello`, `generale_unita_assicura`, `generale_collega_vendite`, `salva_quadro_piano`. Anche `genera-contratto-ai` e gli strumenti di Silvio.

**Tappa 3**
- Macro: `commesse_generali.modello = 'manutenzione'`, creata da `commessa_generale_crea`. Sottocommessa: `orders` normale con `commessa_generale_id`. Tre livelli sono già vietati da `orders_commessa_generale_coerente`.
- Collegamento: colonna nuova `impianti_cliente.commessa_manutenzione_id` (unica, stessa azienda). **Non** usare `impianti_cliente.order_id`: oggi è la commessa che ha installato la cosa, e 4 righe su 5 ce l'hanno.
- Contratto: colonna `contratti_manutenzione.commessa_generale_id`, un solo contratto attivo per macro; `impianto_id` diventa facoltativo. Vale per tutte le sottocommesse, quindi niente tabella di collegamento. Va rifatto `manutenzione_collega_impianto`, che oggi pretende contratto e piano sulla stessa cosa.
- Interventi: `tickets.order_id` = sottocommessa, messo da un trigger quando c'è `impianto_id`. I costi arrivano già da soli: `sincronizza_costo_da_ticket` scrive in `company_costs`. Non sommarli una seconda volta nel riepilogo.
- **Trigger da esentare per le sottocommesse di manutenzione:** `auto_move_order_to_assistenza` (sposterebbe lo stato a ogni intervento), `fire_order_automation` e `trigger_internal_automations` (messaggi per «commessa creata»), `trg_applica_flusso_su_commessa_nuova` (fasi), `notify_order_status_change`. Censire tutti i trigger su `orders` prima di scrivere: sono più di quaranta.
- Fattura del canone: `ordine_id` = macro. `manutenzione_crea_fattura_canone` blocca già i periodi sovrapposti, ma non guarda stato e scadenza.
- Rinnovo: storico dei periodi in una tabella, non sovrascrivendo le date.
- Pagine: `/azienda/manutenzione/impianto/:id` e `/azienda/impianti/:id/storico` portano alla sottocommessa. `ImpiantoDetail.tsx` (1.200 righe) si divide in pezzi e si riusa come scheda della commessa.
- Permessi: chi ha solo «Manutenzioni» deve aprire la sottocommessa senza vedere le altre commesse.

**Tappa 4**
- Valore nuovo `interna` in `orders.order_type` (il vincolo oggi ammette solo `cliente` e `appaltatore_lavoro`). Lo leggono 20 file e circa 25 funzioni del database, più le viste `commesse_valore_pattuito` e `orders_visibili`. Prima il censimento, poi il codice.
- Le funzioni che trattano tutto ciò che non è `appaltatore_lavoro` come commessa cliente sono il punto da guardare per primo. Poi `v_cg_portafoglio_commesse`, `v_cg_lavori_in_corso`, `v_cg_costi_classificati`, marginalità, provvigioni e classifiche.

**Tappe 5 e 6**
- `unita_immobiliari` ha i millesimi, ma vuole una commessa per ogni unità e porta con sé la vendita. Un proprietario che paga solo le parti comuni non ha una commessa: servono tabelle proprie (proprietà, tabelle millesimali, quote, versamenti), con collegamento facoltativo alla commessa privata.
- Il calcolo del riparto parte da `ripartoOperazione.ts`. Arrotondamento: il resto alla quota più grande, come in `planimetrie/unita.ts`.
- La ritenuta è in `clausoleFattura.ts` (`ritenuta_condominio`).
- I versamenti dei proprietari **non** sono incassi: l'incasso è la fattura pagata dal condominio.

**Tappa 3a: fatta in locale il 22/12/2026, da pubblicare**
- Migrazione `20291231200000_manutenzioni_macro_commessa.sql` in `migrations-pending`, dopo la `20291231190000`. Finché non è applicata il tipo «Manutenzioni» si vede in Impostazioni ma non si accende.
- Pagine: `MacroManutenzione.tsx` (la commessa del cliente), `SchedaManutenzione` in `ImpiantoDetail.tsx` (la stessa da Commesse e da Assistenza), `PortaNelleCommesse.tsx` (le manutenzioni che ci sono già, con l'anteprima).
- `orders.di_manutenzione` segna macro e schede: niente automazioni, messaggi, fasi; fuori da cruscotto, regia, rapporto del mattino, scelta del cantiere su WhatsApp e portale del cliente. Lo scrive solo il database.
- Chi legge `orders` per contare i cantieri usa `senzaManutenzioni(lettura, await haManutenzioniNelleCommesse(azienda))`: la colonna si chiede solo dove esiste.
- Entrando nelle commesse la scheda prende gli interventi ancora aperti; quelli chiusi restano nella storia, perché il loro costo cadrebbe su mesi già passati.
- Garanzia: il costo sta sul cantiere che ha installato, anche se la garanzia si decide dopo.
- Un contratto attivo sposta da solo il cliente dalla commessa comune alla sua.

**Tappa 3b: fatta in locale il 22/12/2026, da pubblicare**
- Migrazione `20291231210000_manutenzioni_contratto_unico.sql` in `migrations-pending`, subito dopo la `200000` e insieme a lei. Finché non c'è, contratto e scheda restano come oggi.
- `contratti_manutenzione.commessa_generale_id` pieno = vale per tutte le cose della commessa, e allora `impianto_id` è vuoto. Uno solo attivo per commessa. Il contratto di una cosa sola resta possibile accanto a quello comune: i canoni si sommano e la pagina lo dice.
- Compreso o extra: `manutenzione_copertura` conta nell'anno di contratto, non di calendario. Propone, decide chi apre l'intervento.
- Canoni: `manutenzione_canoni_da_fatturare` conta i periodi dall'inizio del contratto. Se l'ultima fattura non finisce dove finisce un periodo (frequenza cambiata, date scelte a mano) riparte dal giorno dopo. La fattura nasce in bozza e la crea una persona. Cestinata la bozza, il periodo torna.
- La fattura del canone **non** scrive `ordine_id` sulla macro (diverso da quanto previsto sopra): il conto usa il collegamento del canone, così i controlli sulle commesse normali non cambiano.
- Rinnovo sempre confermato da una persona, con avviso 60 giorni prima; storico in `manutenzione_rinnovi`. Un contratto scaduto aspetta il rinnovo prima di dare canoni nuovi. Al 22/12/2026 online ci sono 5 contratti e nessuno è scaduto.
- Una commessa col contratto vivo non va nel cestino.

**Tappa 4: fatta in locale il 22/12/2026, da pubblicare**
- Migrazione `20291231220000_commessa_interna.sql` in `migrations-pending`, dopo la `200000`. Finché non c'è, l'interruttore dice che arriva con il prossimo aggiornamento.
- `orders.order_type = 'interna'`: niente cliente, prezzo, rate, lavori extra, automazioni, webhook. Il budget sta in `commesse_interne` e lo vede solo chi vede i costi.
- Fuori da venduto, preventivato, margini, medie, punto di pareggio, provvigioni e fatture. In Controllo di gestione ha una riga sua, solo con la spesa.
- Conta nel limite di commesse del piano, come le altre: da decidere se toglierla.
- Da provare quando si applica: una creazione vera in una transazione annullata, perché le prove usano controlli finti al posto di quelli veri sulle scritture.

**Tappe 5 e 6: fatte in locale il 22/12/2026, da pubblicare**
- Migrazione `20291231230000_condominio.sql` in `migrations-pending`, dopo la `200000`. Finché non c'è, il tipo «Condominio» non si accende.
- Pagine in `src/components/orders/generali/condominio/`; conti in `condominio.ts`, lettura del foglio dell'amministratore in `condominioDocumento.ts`.
- Proprietari, tabelle dei millesimi e versamenti si incollano da un foglio o si scrivono a mano. Salvando si dice quali tabelle si tolgono.
- I versamenti li dice l'amministratore e non sono incassi. Le quote si dividono al centesimo; se una tabella non fa 1.000 la pagina e il PDF lo dicono.
- La migrazione cambia anche `silvio_tool_commessa_generale`: per condomìni e manutenzioni non dice più che mancano ricavi e piano.
- Da provare quando si applica: una creazione vera in una transazione annullata. Con un commercialista: IVA e ritenuta quando il lavoro è misto.

**Tappa 7**
- `generale_contratti` ha già `tetto_accordo`, `accordo_unitario`, `coefficiente_prezzi`, `quota_pct`, `importo_totale_appalto`. `ResiduoAccordo` in `CostruisciGenerale.tsx` mostra già quanto resta e avvisa sotto il 10% e oltre il tetto.
- Garanzia: `OrderAssistenzaTab.tsx` elenca già gli interventi della commessa; il costo per manutenzione è in `ImpiantoDetail.tsx` (`costoGaranzia`). Manca la somma per commessa.

**Tappa 7: fatta in locale il 22/12/2026, da pubblicare**
- Garanzia: `costoIntervento.ts`, lo stesso conto per l'impianto e per la commessa (scheda Assistenza). Solo per chi vede i costi, senza gli interventi annullati.
- Accordo quadro: `accordoQuadro.ts`. Il tetto è quello del contratto, altrimenti il valore della commessa; la forma scritta nella scheda Dati vince. Barra nel riquadro del contratto e avvisi suoi (90, 30, 7 giorni, scaduto) al posto di quelli di fine lavori. Lo usa la edge function `generali-avvisi`: chi lo cambia tocca anche il suo `index.ts`.
- Altre imprese: testo in `dati.appalto.altre_imprese`, una riga per impresa. Compare solo se la quota nostra è una parte.
- Unità in affitto: migrazione `20291231240000_unita_in_affitto.sql` in `migrations-pending`, non dipende dalle altre. Finché non c'è, il bottone non si vede. L'affitto non è uno stato di vendita: un'affittata esce da libere, «in vendita» e listino per le agenzie; tabella e margini tengono il suo prezzo di listino. Chi la compra la compra affittata.
- Non fatto: gli incassi dei canoni. L'affitto dice canone e scadenza, non chi ha pagato.
