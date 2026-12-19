# B14 — fine giornata, incremento locale senza nuova persistenza server

Baseline condivisa `10d1282863a175e12f4b4d2ac625e8a4d60992b3`. Tutte le modifiche sono locali; nessuna chiamata API online, DDL, dato cliente, invio, push o deploy. File Campo del primo incremento lasciati invariati durante questo secondo incarico.

## Problema dimostrato e correzione

Tre test primitivi nuovi risultavano rossi: un solo passo materiale globale per più commesse; nessuna identità locale azienda/commessa; stato materiale non distinguibile. La UI escludeva quel passo dal conteggio e poteva mostrare “Giornata chiusa” con materiali non risposti.

Ora ogni commessa ha il proprio passo materiale e link al percorso nativo `/campo/ticket/nuovo/:orderId?tipo=materiale`. La risposta del responsabile ha due soli stati effettivamente provati: **non risposto** e **nessuna necessità dichiarata**. I materiali non risposti contano nei passi rimanenti. Non si dichiara “richiesta inviata” al semplice click sul collegamento e non si equipara una dichiarazione a consegna/stock.

La chiave locale v2 comprende azienda effettiva, utente responsabile, giorno e commessa. Il DTO giornata fornisce nome e ruolo della squadra ma non un ID stabile: non viene inventato un identificativo di squadra. La dichiarazione è quindi del responsabile per commessa/giorno. Il vecchio flag globale utente/giorno resta conservato ma non applicato alle nuove commesse. Il wrapper rimonta la card al cambio contesto e non eredita risposte tra aziende/persone/giorni.

La UI esplicita “su questo telefono”, consente di rivedere la risposta e mostra l’errore se localStorage non salva (la risposta resta nella pagina). Non è implementata una persistenza server o sincronizzazione tra dispositivi. Con tutti i passi verificati il titolo è **“Controlli di fine giornata completati”**, non una chiusura amministrativa della giornata o della commessa.

## Fonte tenant e limite di autorizzazione

`campo_mia_giornata` è già nativo, ma restituisce assegnazioni dell’utente anche in più aziende e non include company_id nelle singole schede. L'hook condiviso ha una query key utente/giorni. Non sono stati modificati né RPC né hook per questa patch.

Prima di usare tali schede, la card verifica gli ID appartenenti all’azienda corrente con una SELECT minimale di `orders.id`, sotto le RLS esistenti, e successivamente legge solo `order_id,stato` dei rapportini di quell’azienda/giorno e degli ID verificati. La query key include azienda, persona, giorno e ID candidati. Le schede non verificate non vengono mostrate o usate per dichiarazioni.

Se lettura negata, nessun ID verificabile o errore rapportini/timbrature, la card mostra **“Verifica non disponibile”** con riprova, senza falso completamento. “Apri timbratura” resta raggiungibile indipendentemente dallo stato della verifica/materiali; nessun blocco dell’uscita, nessuna presenza inventata o nuova scrittura.

**Limite ancora da verificare su PostgreSQL con il ruolo vero:** un operatore autorizzato alla RPC giornata può non avere lettura diretta orders/rapportini. Non vengono ampliati grant o aggirate policy. In quel caso si degrada il riepilogo a non verificabile mantenendo timbratura, anziché mostrare falso verde. I test positivi UI di questa patch usano risposte autorizzate sintetiche, non dimostrano i privilegi installati. Un eventuale DTO nativo tenant-scoped richiede contratto, prova SQL e migrazione separata, non implementati qui.

## Correzioni dopo ispezione root e revisione indipendente

- **Copertura parziale:** la verifica restituisce `coperturaCompleta=false` quando gli ID ammessi sono meno dei candidati. Non si presume che gli esclusi siano semplicemente un'altra azienda: il DTO non consente di distinguerli da risorse negate. Il titolo diventa “Fine giornata: verifica parziale”, con nota generica e soltanto gli item autorizzati; nessun completamento, conteggio o titolo derivato dagli item esclusi. Test esplicito: due candidati, uno ammesso, tutti i suoi passi fatti e uscita registrata, nessun completamento globale.
- **Query sospesa offline:** React Query può avere `isLoading=false`, `data=undefined` e `fetchStatus=paused`. Nuovo test rosso ha riprodotto il falso completamento con zero passi. Ora l'assenza del risultato mantiene la verifica in attesa, con messaggio torna-online; non equivale a lista vuota verificata. Dopo patch il test è verde.

- **Timbrature ignote:** con rapportini in cache ma query timbrature senza dati, sospesa offline, il riepilogo orario può avere per default stato out. Un ulteriore test rosso ha riprodotto il falso completamento. Quando l'azienda usa timbrature, ora l'assenza di `dayTime.data` mantiene in attesa la verifica: `pronto` non è usato come prova di dati presenti. Il collegamento alla timbratura resta attivo. Fixture aggiornate con `data: []` per una fonte verificata realmente vuota, distinta da undefined.

## Estetica e accessibilità

Riutilizzati stileCampo, card arrotondate, palette e bottoni a pillola; ciascun cantiere ha codice visibile, stato e azioni esplicite. Touch target minimo 44px, nomi accessibili dei bottoni includono la commessa, errori con role alert, stato caricamento separato dal vuoto. Le risposte locali non barrano o nascondono richieste aperte nei moduli nativi.

## File

- `src/components/campo/FineGiornataCaposquadra.tsx`
- `src/lib/campo/fineGiornata.ts`
- `src/test/logic/campoFineGiornata.test.ts` (nuovo)
- `src/test/ui/campoFineGiornata.test.tsx` (nuovo)
- `src/test/logic/campoSpeseSegnalazioni.test.ts` (attesa chiave materiale:o1 anziché materiale globale; assert dei rapportini/uscita invariati)

## Verifiche

```sh
npx vitest run src/test/ui/campoFineGiornata.test.tsx src/test/logic/campoFineGiornata.test.ts src/test/logic/campoSpeseSegnalazioni.test.ts --maxWorkers=2
```

**3 file, 26 test PASS**, exit 0. Comprendono scope azienda effettiva con profilo invariato, persona/giorno/commessa; nessuna eredità legacy; risposte indipendenti e revisione; errore di lettura non equivale a completamento; uscita accessibile; esclusione schede non verificate e filtri/query key tenant. Test sintetici e jsdom, API mock: nessuna prova di scrittura o policy native.

ESLint sui cinque file: **PASS**, exit 0. Build e typecheck integrati demandati al root dopo review di questo candidato congelato.

## Stato e rollback

Correzioni locali verificabili consegnate al root e al revisore indipendente. **B14 rimane parziale rispetto al piano completo**: stato durevole server per cantiere/squadra, richiesta inviata e materiale confermato tra dispositivi non sono implementati; la UI non li finge. Nessuna migrazione da integrare.

Rollback dei componenti preserva i record locali v2 ma il codice precedente non li legge; una futura compatibilità deve mantenere tenant/persona/commessa e non trasformare la risposta in un flag globale. Nessun aggiornamento o cancellazione di dati server.
