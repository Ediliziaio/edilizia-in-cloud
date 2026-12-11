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
