# Tappa 8 — meno richieste al database (18/12/2026)

Tappa di sole prestazioni: nessun numero a schermo cambia. I conteggi sono fatti
sul codice (una richiesta = una chiamata a PostgREST o a una edge function),
non nel browser: aprire il Cruscotto vuol dire decine di query in parallelo sul
database di produzione, e le prove pesanti lo hanno già bloccato.

## Dashboard del builder

`E` = letture in più dei widget, senza doppioni: operandi delle formule,
confronti col periodo precedente, valori riletti sul periodo bloccato.

| Apertura | Prima | Dopo, funzione attuale | Dopo, con la proposta SQL |
|---|---|---|---|
| Dashboard salvata | 2 + E per widget (doppioni compresi) | 2 + E uniche | **2** |
| Layout d'esempio dei test (dashboard salvata) | 14 | 14, meno confronti di widget in errore e riletture a periodo uguale | 2 |
| Editor, stesso layout | 16 | 14 | 14 (l'editor non usa `resolve_dashboard`) |

Cosa è cambiato nel client:

- stessa metrica + periodo + filtri + aggregazione + scomposizione = **una**
  richiesta, qualunque sia il numero di widget (`richiesteCondivise.ts`, chiave
  a campi ordinati, `staleTime` 30 s uguale per tutti);
- il confronto parte solo se il numero principale è arrivato senza errore;
- la rilettura sul periodo bloccato parte solo se il periodo è davvero diverso
  da quello della dashboard;
- `resolve_dashboard` riceve le letture in più in `p_override_filters._richieste`.
  La funzione di oggi ignora la chiave (provato: `widgets` identici, nessun
  `extra`), e il client le legge una per una come prima. Con la proposta
  applicata arrivano in `extra` e le singole non partono.

## Cruscotto economico

| | Prima | Dopo |
|---|---|---|
| Apertura (scheda Incassi) | circa 57 | circa 52 |
| Cambio periodo | 9 | 6 (8 se i costi in cache hanno più di 60 s) |

Tolte: la RPC marketing (parte solo se il resto è caricato e vuoto, cioè quando
la pagina la mostra davvero), la seconda lettura di `company_costs` per i
fornitori a 7 giorni (derivata dai costi già letti), le due letture dei giorni
di vendita dentro gli indicatori guida (`conVendutoMensile: false`), la edge
function delle sedi (parte aprendo la scheda Commesse).

## La proposta SQL — `tappa8_resolve_dashboard_confronto.sql`

Non applicata. Provata in transazione annullata, utente di Demo Azienda 2
(`e592255e-…`), dashboard `06b5fc4b-…`:

| Controllo | Esito |
|---|---|
| Funzione attuale con `_richieste` | `widgets` identici a senza, nessun `extra` |
| Proposta, versione di prova senza il widget del margine | 334 ms con 4 letture in più, 246 ms senza |
| `extra.c1` (fatturato 2025, 4.354.350,67) | oggetto identico alla `get_metric` singola |
| `extra.c2` (commesse 2025, 45) | oggetto identico alla `get_metric` singola |
| `extra.c3` (fatturato da inizio anno) | uguale al widget `kpi_revenue` (18.097.224,19) |
| `extra.c4` (metrica inesistente) | `status: error`, codice 22023, il resto risponde |
| Widget doppione sulla stessa metrica | uguale a `kpi_revenue`, letto una volta |
| `widgets` con e senza `_richieste` | identici |
| Senza `_richieste` | nessuna chiave `extra` nella risposta |
| `applied_filters.override` | `{}`: `_richieste` non arriva a `get_metric` |
| Dopo il rollback | impronte dei due corpi invariate (`fac792ce…`, `a21ec41d…`), dashboard di nuovo `personal` |

Non provato dal vivo: il tetto dei 3 secondi sul layout intero. Su Demo 2
`margin_total` da sola impiega circa 4 s, quindi lì il ciclo esce subito,
`extra` torna vuoto e il client legge le singole come oggi (ramo coperto dal
test `dashboardRichiesteCondivise`). Non rifatto per non ripetere una query da
4 secondi in produzione.

## Cosa resta

- **Da approvare**: applicare la proposta SQL (con `apply_migration` e
  riallineamento della versione, come da CLAUDE.md). Finché non è applicata il
  guadagno del builder è solo quello dei doppioni.
- `margin_total` lenta (circa 4 s su Demo 2, col limite di 8 s del ruolo
  `authenticated`): è lei a tenere lento il batch, non il numero di chiamate.
- `economia_commesse` chiamata 4 volte su insiemi di commesse sovrapposti:
  richiede `lib/economiaCommesse` e `ComeStiamoAndando`, fuori dai file della tappa.
- `employees` letta due volte (`useMarginData` e `useCostiPersonale`).
- Incassato del mese letto due volte quando il filtro è «Questo mese»: il test
  `cruscottoNumeriCoerenti` pretende le due chiamate scritte per esteso.
- `aggregation` resta nella chiave: un KPI con `sum` esplicito e un operando di
  formula senza aggregazione non si condividono (il database la valida, toglierla
  potrebbe cambiare un esito).
- La finestra del confronto è calcolata al minuto della lettura, non del
  montaggio del widget: stesso numero, salvo a cavallo di un cambio di periodo.
- Il batch aspetta `get_dashboard` per sapere quali letture chiedere: le due
  richieste sono in fila, non in parallelo.
