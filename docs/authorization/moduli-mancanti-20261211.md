# Moduli senza contratto di permessi (11/12/2026)

`node scripts/authorization/coverage.mjs`: 410 attività nel catalogo, 99 con contratto, 311 senza (73 moduli).
Il nuovo sistema nega solo con una regola esplicita e `binding_ready` è falso: sulle attività senza contratto
decide ancora il vecchio permesso, quindi nessuno perde accesso. Il controllo resta «release_ready: false».

## Fuori dal catalogo (nessuna attività, da aggiungere)

- **Gare e appalti** (`/azienda/gare/*`, 44 tabelle `gare_*`, 42 policy): la rotta non ha nessun permesso
  (`withCompanyPermission` assente) e l'accesso lo decide `gare_private.role_for(company_id)`, un modello di ruoli
  proprio (admin/editor/…) separato da `staff_permissions`. Va dichiarata come risorsa, con il ruolo interno come base:
  le nuove attività possono solo restringere, mai allargare. L'attivazione per azienda (non tutte l'hanno) resta com'è.
- **Planimetrie** (`/azienda/planimetrie/*`, tabelle `planimetrie*`, funzioni `planimetria-*`): oggi tutto passa da
  `canViewRenderAi`, lo stesso del Render AI. Mancano attività distinte: consultare, creare/modificare, conteggio simboli,
  genera render, versioni, eliminare, prezzario collegato.

## Nel catalogo, senza contratto

- **Controllo di Gestione**: 3 attività (conto economico, KPI, dettaglio economico), ~450 punti nel codice che usano
  `can_view_controllo_gestione`.
- Finanza: costi, margini, previsionale, report, tesoreria, saldi, riconciliazione, scadenzario, pagamenti, fornitori,
  documenti mensili subappaltatori (38 attività).
- Cantieri/operatività 55, CRM/vendite 51, persone/formazione 21, configurazione e trasversali 120, automazioni/AI/team 26.

## Ordine di lavoro

1. Controllo di gestione, costi, margini, previsionale, report (sola lettura, soldi).
2. Tesoreria, saldi, riconciliazione, scadenzario, pagamenti, fornitori.
3. Gare e planimetrie (catalogo + contratti).
4. Cantieri, CRM, persone, configurazione, automazioni.

Per ogni modulo: contratto, prova su PostgreSQL vero con INSERT…RETURNING, **piano delle query prima/dopo** (nessun
peggioramento di RLS sulle tabelle grandi), poi replay completo e CI.

## Controllo di gestione: mappa del server (letta in produzione, sola lettura, 11/12/2026)

- ~46 funzioni `cg_*` (conto economico, stato patrimoniale, BEP, aging, PFN, rating, cash flow, marginalità, simulazioni…).
  Il cancello è `public._cg_assert_lettura` / `cg_puo_leggere` / `_cg_assert_enabled`, che accetta chi ha UNO fra
  `can_view_controllo_gestione`, `can_view_cruscotto`, `can_view_billing`, `can_view_costs`, `can_view_financial_reports`
  o il commercialista.
- Tabelle finanziarie con policy `permessi_finanza` → `puo_vedere_finanza`: unione di 10 permessi (CdG, cruscotto,
  billing, costi, report, prima nota, tesoreria, scadenzario, pagamenti, previsionale): bank_reconciliations, cespiti,
  cg_budget, cg_cash_flow_manuali, cg_loans, cg_tfr_*, customer_ltv_snapshots, documenti_fiscali_storico,
  movimenti_cassa_native, patrimonio_netto. Più `puo_vedere_metrica`, `puo_vedere_scadenze`, `financial_context` (ricerca).
- Conseguenza di progetto: sono UNIONI. Un diniego esplicito su un'attività CdG non deve togliere l'accesso che l'utente
  ha per un altro permesso (costi, tesoreria…): quelle tabelle le governano i contratti dei rispettivi moduli.
  Il contratto CdG governa il cancello `cg_*` e la schermata CdG; negazione sola, su `_cg_assert_lettura`.

## Avanzamento (11/12/2026, sera)

- Controllo di gestione: contratto registrato, verifica CI 62 verde (`15095dfee`).
- Costi e margini: **parziale, NON registrato nel registro dei contratti** (verifica CI 63 verde, `c7ac1c452`).
  Fatto: diritti economici centrali (`costs`, `personal`, `margins`) per viste e funzioni delle commesse/rapportini.
  Da fare prima di registrarlo: tabelle di dettaglio dei costi (company_costs, cost_budgets, cost_categories,
  ordini fornitore/RDO con prezzi, ddt valorizzazioni…) che passano da `puo_vedere_costi` (unione con acquisti);
  funzioni margine (`ordine_margine_valuta`, `contract_cost_snapshot`, analisi preventivo); schermate.
- Prossimi: previsionale, report finanziari, cruscotto (`puo_vedere_metrica`), tesoreria/scadenzario/pagamenti/fornitori.
