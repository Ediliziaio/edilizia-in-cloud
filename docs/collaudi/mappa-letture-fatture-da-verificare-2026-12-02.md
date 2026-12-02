# Mappa preliminare delle letture delle fatture

Questa mappa non certifica che tutte le letture siano state migrate. Il registro vendite locale usa la RPC della migrazione 14200, ancora bloccata. Le altre letture seguenti devono essere analizzate e collaudate prima del rilascio.

## Totali e riepiloghi individuati

- `src/lib/fatturazione/caricaRegistroVendite.ts`: unisce i due archivi per dashboard e report; candidato locale migrato alla RPC protetta.
- `src/hooks/billing/useDashboardBillingKPI.ts` e `src/pages/azienda/fatturazione/ReportFatturazione.tsx`: dipendono da quel caricamento, oltre a ulteriori fonti di incassi.
- `src/hooks/billing/useFatturaOrdineLink.ts` e `src/lib/orders/riepilogoCommessaDati.ts`: candidati locali migrati alla lettura atomica protetta; il PDF sospende la sezione per collisioni o quote incerte. Richiedono revisione indipendente.
- `public.commessa_documenti_credito`, `public.rate_importi`, `public.rate_incassi` e `public.rate_da_incassare`: alimentano crediti e rate; non derivano tutte dal registro vendite.
- `public.v_cg_fatture_emesse` e viste/RPC derivate: la definizione osservata nel clone sopprime una riga nativa su corrispondenza numero/data/tipo senza prova di identità.
- `public.cruscotto_indicatori`: candidato locale con guardia dopo i controlli di accesso storici e rimozione della deduplica basata su data e importo; collaudato con rollback nel clone per due documenti distinti, collisione, scelta esplicita, utente non autorizzato e isolamento di un utente monotenante.
- `public.cg_get_versamenti_fiscali`, `private.cg_iva_periodi`, `public.iva_riepilogo_registri` e `public.liquidazione_iva_periodo`: guardie candidate nella 14200; prove nel clone per dati regolari, anno vuoto, collisione e permessi. `cg_iva_periodi` intercetta gli errori interni, perciò il controllo è anche prima del ciclo e nel chiamante autorizzato.
- I candidati includono ora autofatture e integrazioni IVA; la fattura stornata resta verificabile perché può comparire insieme alla nota di credito. I filtri delle due RPC IVA candidate escludono gli alias degli stati non emessi. Le prove sintetiche non sostituiscono la revisione fiscale.
- `public.fatture_vendite_iva`, `public.commessa_iva`, `public.generale_fatture_nette`, `public.generale_fatture_righe`, `public.generale_piano_righe_reali` e `private.cg_crediti_clienti_al`: percorsi fiscali/contabili individuati da verificare individualmente.
- `src/hooks/usePrimaNota.ts`, `src/components/prima-nota/NewEntryDialog.tsx` e le funzioni di riconciliazione bancaria: letture e scritture correlate ai movimenti da verificare senza alterare incassi o causali.

## Altre letture da classificare

La ricerca nei sorgenti ha individuato anche riferimenti ai due archivi o alla vista operativa in pannelli cliente e marketing, elenco e dettaglio fatture, scadenzario, avvisi numerazione, manutenzioni/assistenze, documenti fornitore e azioni dell'editor. Non tutti calcolano totali: ognuno va esaminato prima di scegliere se usare la guardia, una lettura documentale o nessuna modifica.

La bozza 14200 rimane intenzionalmente non applicabile. Una guardia separata seguita da una seconda interrogazione non assicura coerenza se un'altra transazione registra un documento tra i due passaggi; le letture economiche devono eseguire controllo e calcolo nello stesso snapshot. La scelta «stesso documento» resta sospesa finché incassi e collegamenti non siano riconciliati con evidenze verificabili.

## Dipendenze osservate nel clone

La ricerca nelle definizioni effettive del clone mostra letture dirette di `v_cg_fatture_emesse` o `fatture_vendite_iva` in `private.cg_crediti_clienti_al`, `private.cg_iva_periodi`, `private.cg_posizione_iva_al`, `public.cg_get_dettaglio_voce_mese`, `public.cg_get_health_check`, `public.cg_ricavi_provenienza`, `public.contabilita_genera_da_documenti`, `public.iva_assegna_protocollo`, `public.iva_riepilogo_registri` e `public.liquidazione_iva_periodo`. Le viste derivate e le funzioni che chiamano questi helper richiedono un'analisi aggiuntiva. Non basta correggere la vista: alcune chiamate possono restituire zero righe prima che un controllo per riga venga valutato e altre scrivono movimenti o protocolli.

`contabilita_genera_da_documenti` scrive dopo vari passaggi: un controllo preliminare non è sufficiente se un'altra transazione modifica le fatture durante l'operazione. Occorrono una serializzazione comune a tutte le fonti e prove di concorrenza, oppure un controllo finale che annulli tutte le scritture; non va presentata come protetta finché questo caso non è coperto.

Nel clone sintetico dedicato è stato sperimentato un try-lock per azienda, senza integrarlo nella migrazione: le prove coprono inserimenti simultanei da entrambe le fonti, righe e pagamenti, conflitti tra aziende, annullamento della transazione e retry. Un lock per azienda che attende può andare in deadlock quando due transazioni acquisiscono aziende in ordine inverso; il prototipo che rifiuta subito il conflitto ha superato quel caso. Sono stati inoltre riprodotti e corretti solo nel prototipo una cancellazione a cascata bloccata e un pagamento con azienda diversa dalla fattura. La protezione dei dati storici incoerenti sospende il calcolo senza modificarli. Mancano copertura completa delle dipendenze indirette, prove con permessi reali su tutte le tabelle, valutazione del carico e un percorso per risolvere le anomalie: non usare il prototipo in produzione.

## Prova di identità e riconciliazione

La proposta «stesso documento» salva canonica, motivazione, versioni e autore; non nasconde documenti, non trasferisce dati e non sblocca i riepiloghi. Il confronto sperimentale di snapshot richiede byte identici, XML UTF-8 monocorpo, indice noto, P.IVA di entrambi gli intestatari e dati fiscali coincidenti; produce un digest calcolato dal server. Non prova l'invio SDI o l'immutabilità degli originali. L'XML nativo oggi può essere sovrascritto sullo stesso percorso (`invia-sdi`, upload con `upsert: true`): il confronto seguito dalla scrittura SQL non è atomico. Occorre una versione immutabile verificata e protezione dai cambi tra lettura e decisione. La riconciliazione deve inoltre verificare e gestire riferimenti formali e non formali, inclusi rate, incassi, contabilità, banca, protocolli e commesse, con audit e scrittura atomica. Se uno dei requisiti non è dimostrabile, la proposta resta aperta e i totali sospesi.
