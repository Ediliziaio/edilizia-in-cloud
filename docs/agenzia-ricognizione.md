# Area agenzia — ricognizione rispetto al master prompt (17/12/2026)

Stato del ramo `claude/area-agenzia-9b4768`. Distingue ciò che è **implementato e provato**, ciò che è
**scritto ma non ancora in produzione** e ciò che resta **proposto**.

## 1. Cosa c'è già

| Parte | Dove | Stato |
|---|---|---|
| Ingresso `/agenzia` con barra laterale, logo, scelta del cliente in alto | `src/pages/agenzia/AgenziaLayout.tsx`, `components/agenzia/BarraLaterale.tsx`, `SceltaCliente.tsx` | implementato |
| Portafoglio clienti (lead, appuntamenti, vendite, spesa, primo contatto, avvisi) | `AgenziaClienti.tsx`, `ElencoClienti.tsx`, RPC `agenzia_riepilogo_clienti` | implementato, RPC in produzione (`20291216170000`) |
| **Da verificare oggi** (3 priorità per esteso + tutte, con osservato, confronto, causa possibile, cosa escludere, responsabile, azione) | `lib/agenzia/segnalazioni.ts`, `components/agenzia/DaVerificare.tsx` | implementato oggi, 7 test |
| **Dizionario KPI** con base «12 su 40 · 30%», n.d. motivato, somme e non medie di tassi | `lib/agenzia/kpi.ts` | implementato oggi, 14 test compreso il collaudo §11 |
| Copertura dei totali («su N clienti con spesa», «X clienti su Y») | `AgenziaClienti.tsx` | implementato oggi |
| **Dal lead all'ordine** per campagna: «Esito dei lead acquisiti» (coorte, finestra 30/60/90/180 giorni, maturità dichiarata) e «Attività del periodo»; dove si perde passo per passo; ordini non collegati dichiarati | `pages/agenzia/AgenziaPercorso.tsx`, RPC `agenzia_percorso` | pagina pronta; SQL applicato il 17/12/2026 come `supabase/migrations/20291217190100_agenzia_percorso.sql` (con il controllo sugli importi degli ordini). Corpo provato in sola lettura su un'azienda vera (settembre: 66 lead, 61 contattati) |
| Lead di tutti i clienti, campagne, commerciale (venditori, fasi, motivi di perdita), collegamenti, obiettivi, report salvati, attività ripetute, marchio dell'agenzia | pagine `Agenzia*.tsx`, RPC `agenzia_*` | codice pronto; SQL applicato il 17/12/2026 come `supabase/migrations/20291217190000_agenzia_lavoro_quotidiano.sql` |
| Ingresso nel cliente | `hooks/agenzia/useApriCliente.ts` (switch multi-azienda verificato) | implementato |
| Portale partner (link, referenze, commissioni, payout) | `routes/portalRoutes.tsx`, `pages/partner/*` | esistente, non toccato |

Accesso: chi lavora per l'agenzia usa il proprio account; i clienti sono le aziende in
`multi_company_access` attive, e il livello (completo / limitato / senza permesso) lo decide
il server da `has_permission_for_company`. Nessun identificativo dal browser apre un'azienda.

## 2. Matrice delle fonti esistenti (fuori dall'area agenzia)

| Funzione | File | Origine | Data del periodo | Copertura | Problema osservato | Intervento |
|---|---|---|---|---|---|---|
| KPI Meta Ads | `hooks/useMetaAdsReport.ts:189` | edge `meta-api-proxy` per conto | date Meta | `Promise.allSettled`: un conto che fallisce sparisce | totale parziale che sembra completo | mostrare «N conti su M» (proposto) |
| Esito CRM lead Meta / Google | `useMetaAdsReport.ts:232`, `useGoogleAdsReport.ts:122` | `marketing_contacts` + `marketing_opportunities` | `created_at` contatto | pagine da 1000, **tetto 20.000** | solo `won` (altrove anche `closed_won`, `vinto`); valore in euro, altrove centesimi; opportunità senza filtro `company_id` (solo RLS) | unificare la definizione di «vinto» (proposto) |
| Campagne → vendite | `hooks/useAdsSalesReport.ts`, `lib/reporting/adsSalesReport.ts` | contatti, opportunità, appuntamenti, `campaign_costs` | per tabella (created_at, won_at, appointment_date, date) | paginazione completa | piattaforma del costo dedotta dal nome (`search` → Google); senza `toDate` opportunità e appuntamenti non hanno periodo | — |
| Attribuzione | `lib/ads/crmAttribution.ts` | campi `attr_*`, `source` | — | — | riconoscimento con `includes` | — |
| Analisi commerciale | `hooks/useCommercialPerformanceReport.ts`, `lib/reporting/commercial*.ts` | contatti, appuntamenti, `quotes`, `orders` | per tabella; opportunità senza periodo | completa | funnel: vinti solo via `orders.quote_id`; margine per fonte = media semplice di percentuali | — |
| Ads Manager Beta | `pages/azienda/marketing/AdsManagerBeta.tsx:1065` | quattro tabelle | **nessuna** | `.limit(2000)` / `.limit(1000)` | errori → liste vuote (zero vendite finte); abbinamento nomi per sottostringa; somme che contano due volte | **non usato** dal portafoglio agenzia |
| Cruscotto partner | `pages/partner/PartnerDashboard.tsx` | `referrers`, `referral_*` | mese Roma | click non paginati | giorno dei click in UTC | — |

Il portafoglio agenzia **non** riusa Ads Manager Beta né i report a lettura dal browser: legge
aggregati calcolati nel database (RPC `agenzia_*`), una chiamata per pagina e non una per cliente,
con la spesa contata una volta per campagna e giorno (`mkt_spesa_inserzione`, livello più fine).

## 3. Dati per il percorso lead → ordine

| Passo | Fonte | Disponibile | Limite |
|---|---|---|---|
| Lead unico | `marketing_contacts` | sì | — |
| Primo tentativo | attività CRM, `call_logs` (contact_id, outcome, started_at) | sì | messaggi automatici da separare |
| Storico fasi | `marketing_opportunity_stage_history` (entered_at, nessun left_at) | sì (migrazione `20271111000030`, alimentata da trigger) | l'uscita si ricava dalla riga dopo; prima del trigger solo lo stato attuale |
| Appuntamento svolto / assenza | `appointments.status`, `is_completed`, `cancelled_at` | sì | «non presentato» scritto in 4 modi |
| Preventivo | `quotes` (contact_id, opportunity_id, sent_at, signed_at, refused_at) | sì | revisioni da raggruppare in famiglie |
| Ordine | `orders` (opportunity_id, quote_id, total_amount) | sì | **nessun contact_id**: si arriva al lead via preventivo o opportunità |
| Spesa manuale | `campaign_costs` | sì | niente id di campagna: si abbina solo per nome |

## 4. Cosa manca rispetto al master prompt (proposto, in ordine)

1. **Deleghe per ambito** (§3): oggi il perimetro è il permesso dell'utente nell'azienda cliente
   (Marketing, Contatti). Serve una tabella `agenzia_deleghe` (azienda, agenzia, ambiti, account,
   pipeline, scadenza) gestita dall'azienda in Impostazioni → «Agenzie marketing», con revoca.
   Va prima documentato con il titolare: tocca permessi di tutte le aziende.
2. ~~Esito dei lead acquisiti e percorso per campagna~~: fatto (`agenzia_percorso`), da applicare.
   Restano fuori «validi» e «qualificati», che il CRM non registra in modo uniforme: servirà una
   mappatura delle fasi per pipeline (§6 del master prompt) prima di stimarli.
3. **Ordini non collegati**: in produzione 850 ordini su 1.020 dell'ultimo anno non hanno né
   opportunità né preventivo. Finché restano così, il costo per ordine vale solo per chi collega.
4. ~~Fascia «Stai lavorando per X come Y» con ritorno~~: fatto (`FasciaAgenzia`, ritorno alla stessa pagina e agli stessi filtri). Viste salvate e spiegazione di ogni KPI: fatte.
5. Report al cliente: aggiunti i tre punti da seguire con piano d'azione e responsabile, e «Da dove vengono i numeri» (periodo, fonti, copertura Meta); report settimanale (questa settimana, settimana scorsa) ed esportazione CSV con gli stessi numeri del report. Restano: report pianificati e PDF con anteprima coi diritti del destinatario (oggi: report salvati a mano).
6. Prove di carico: il calcolo lato pagina (segnalazioni e viste) per 100 clienti sta sotto i 200 ms (`agenziaCanaliCarico.test.ts`). Resta da misurare il lato server (`agenzia_riepilogo_clienti` con 25 e 100 aziende), da fare su un ramo di prova, non in produzione.
7. «Dal lead all'ordine» ha anche i totali per canale, sommati e non mediati.
8. Dalla segnalazione all'attività (§8): «Crea attività» su ogni voce di «Da verificare oggi» apre il modulo con titolo fisso per tipo di problema, valore iniziale, cosa escludere, chi e data di ricontrollo (domani se urgente, fra tre giorni altrimenti). Una segnalazione già in carico con un'attività non scaduta scende in fondo e lo dice; una in ritardo resta al suo posto, in rosso. Restano: stato «in lavorazione/sospesa» con motivo e confronto automatico valore iniziale/aggiornato (serve una colonna su `agenzia_attivita`).
9. Copertura dei dati (§5): in Collegamenti ogni cliente ha la tabella metrica → fonte, dettaglio (giorno, campagna, gruppo, inserzione), stato (disponibile, parziale, manca l'autorizzazione, non collegata, non disponibile), cosa fare e chi. Dedotta dai collegamenti, senza letture in più. Restano fuori parole chiave e termini di ricerca Google, che il sistema non legge.
10. «Come si arriva a questo numero?» (§7.8): in «Dal lead all'ordine», per ogni campagna e per il totale, ogni passo con la regola di `agenzia_percorso`, chi resta fuori (lead senza tentativo, fissati non svolti, appuntamenti senza esito, ordini scollegati, opportunità vinte contate a parte) e il conto scritto coi numeri veri («3.000 € ÷ 150 = 20,00 €»).
11. Rispetto al solito (§8): nel report del cliente, per mese e settimana, lead, appuntamenti, vendite, venduto, spesa e costo per lead contro la media dei tre periodi prima (tre letture di `agenzia_riepilogo_clienti` filtrate sull'azienda dal server). Periodo in corso confrontato sul ritmo giornaliero; costo per lead sui totali; sotto 5 casi niente percentuale. Non c'è nei report salvati (servirebbe salvarlo con loro) né per trimestre e anno.
12. Regole e soglie (§8): pagina `/agenzia/regole` con ogni regola di segnalazioni, obiettivi e confronti — quando scatta, perché quella soglia, chi interviene, quando è urgente, quale attività nasce. I numeri vengono dalle costanti del calcolo; `agenziaRegole.test.ts` fallisce se nasce una segnalazione senza regola scritta. Soglie modificabili per agenzia: serve una tabella (proposta SQL da fare).
13. Rispetto al solito nella panoramica: sotto ogni cliente lead, vendite e costo per lead contro la media dei tre mesi prima (ritmo giornaliero se il mese è in corso), ordinamento «Più sotto il solito» e colonna nel CSV. Tre letture di `agenzia_riepilogo_clienti` per tutto il portafoglio, partite dopo i numeri principali e tenute 10 minuti; trimestre e anno non ne hanno.
14. Allora e oggi nelle attività (§8): un'attività aperta nata da una segnalazione mostra il valore di quando è nata (dagli appunti) e quello di oggi, ricalcolato con le stesse regole sul mese in corso; se la segnalazione non scatta più lo dice, in verde, e l'attività si chiude a mano. Restano gli stati «in lavorazione» e «sospesa con motivo» (serve una colonna).
15. Team (§3): pagina `/agenzia/team` con, per ogni persona, i clienti di cui è referente, le urgenze del mese su quei clienti, le attività aperte, in ritardo, per oggi e fatte negli ultimi 7 giorni; più i clienti senza referente e le attività di nessuno. Nessuna classifica: serve a distribuire il lavoro. Le attività fatte contano per chi le aveva assegnate (`fatta_da` non esce da `agenzia_attivita_elenco`).

## 5. Prove eseguite

- `src/test/logic/agenziaKpi.test.ts`: collaudo §11 — CPL 20/40/25, costo per svolto 100, costo per
  ordine 1.000/400/625, conversione 2%/10%/4%, ROAS 8×/22,5×/13,8×, Google −60% sul costo per ordine,
  preventivi 3 su 20 e 5 su 15, n.d. e zeri veri.
- `src/test/logic/agenziaSegnalazioni.test.ts`: priorità, nessun giudizio su base piccola, dati
  mancanti prima del rendimento.
- Numeri del riepilogo confrontati col conteggio diretto su quattro aziende vere (lead e spesa Meta
  identici), sola lettura.

## 6. Ripristino

Le due migrazioni sono additive (tabelle nuove `agenzia_*`, funzioni `agenzia_*`). Per toglierle:
`drop function` delle funzioni `agenzia_*` e `drop table` delle cinque tabelle `agenzia_*`; nessuna
tabella esistente viene modificata.
