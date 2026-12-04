# Stato verificabile dell’implementazione

Implementazione incompleta, soltanto locale. Nessun apply, push o deploy di questo lavoro.

La registrazione di 402 attività non dimostra l’enforcement di 402 attività. Il registro `shared/authorization/resource-contracts.json` certifica al momento il solo contratto Sedi (6 azioni). Restano 396 attività senza contratto completo: `scripts/authorization/coverage.mjs --release` deve e attualmente fa fallire il gate di pubblicazione. Non rimuovere o aggirare questo gate per far passare la CI.

## Già implementato e collaudato localmente

- Metadati nullable senza backfill, compatibilità del mapper effettivo con 120 configurazioni/250 righe precedentemente rilevate, persistenza atomica CAS e audit.
- Snapshot fidato con contesti multi-azienda, commercialista e piattaforma; decisioni su proprietà, assegnazioni e ramo HR distinte.
- Deleghe amministrative su collaboratori diretti, ramo o selezione di discendenti; massimo ambito dati separato dai destinatari. Nessuna promozione da solo organigramma, subdelega o riscrittura automatica dei diritti precedenti alla revoca.
- Proiezione dei soli permessi per il workspace: nessun campo di sicurezza account. Il delegato riceve solo le proprie attività delegabili anche dopo un salvataggio; il server conserva i dinieghi nascosti.
- Pagina delegata con roster HR minimo, separata dalla scheda completa delle persone; collegamento contestuale nelle impostazioni solo quando il server conferma una delega attiva.
- Pagina ufficiale nuova con gruppi, email operative/caselle/campagne, ricerca, modifiche multiple, annullamento, confronto e protezione bozze. Le attività senza contratto restano indisponibili al salvataggio.
- Sedi: comandi semantici atomici, identità verificata per edge/service, RLS diretta restrittiva, risposta senza dati nascosti, conferma client obbligatoria e cache di lettura separata. Il nuovo permesso non concede Persone/Utenti. Limiti piano, nomi duplicati e collegamenti mantengono le regole precedenti.

## Evidenze dell’ultimo checkpoint

- 172 test in 15 file: PASS (`test-integrated-current.log`). Altri controlli dei contratti legacy server: 85 test PASS, in parte sovrapposti; non sommare i conteggi.
- PostgreSQL 17 nativo: 14 verifiche PASS, inclusi conflitti CAS, revoca durante attesa, doppia creazione concorrente, RLS effettiva e ACL.
- Confronto locale RLS su 201 sedi sintetiche: stesso numero di righe; 1,331 ms precedente / 1,597 ms nuovo; 3 initplan eseguiti al massimo una volta. È una misura locale, non una previsione di latenza produzione.
- Browser locale: 15 verifiche PASS, nessuna eccezione JS o richiesta esterna, nessun overflow a 375/768/1600 px, salvataggio senza rimontare la pagina. Tutti i dati e i salvataggi del browser sono sintetici/in memoria.
- Deno check delle due edge modificate: PASS. Lint mirato dei nuovi moduli: PASS; resta l’avviso FastRefresh del provider (non un errore).
- Due esecuzioni TypeScript complete hanno individuato solo errori nei nuovi test: prima l’inferenza di un null nella fixture, poi un’opzione Playwright usata nel selettore Testing Library. Entrambi corretti. Occorre la conferma di un’ulteriore esecuzione completa sul codice finale; non dichiarare questo controllo verde prima del risultato.

## Ancora necessario prima di pubblicare

- Completare i contratti server/UI per tutti gli altri moduli, proiezioni, file/storage, RPC ed edge. Caselle private e outbox devono mantenere privacy della fonte e attribuzione dell’attore anche nei lavori automatici.
- Collegare i controlli legacy/economici/modelli alla nuova pagina e verificare tutte le dipendenze operative, inclusi i percorsi minimi del cliente e le fasi dei rapportini.
- Completare prove delle pagine delegate, matrice PostgREST reale in ambiente isolato, replay completo delle migrazioni e regressioni dei flussi trasversali.
- Rileggere la baseline di tutte le aziende prima del rilascio, incluso il caso Federica/Vulcano, e confrontare capacità/ambiti effettivi prima/dopo. Non dedurre questo controllo dai soli mock.
- Build, TypeScript, lint e CI verdi sull’esatto commit da pubblicare; controllo collisioni delle versioni e rollout coordinato dei soli file verificati. Niente db push globale.

Gli output locali stanno in `/Users/andriciuc/outputs/implementazione-permessi-20261203`. Le migrazioni non sono state applicate. Le chat account e commerciali lavorano su perimetri distinti.
