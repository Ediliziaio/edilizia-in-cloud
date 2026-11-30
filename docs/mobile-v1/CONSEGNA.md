# Preview mobile V1

Branch: `codex/mobile-v1-20261130` · worktree: `/Users/andriciuc/worktrees/eic-mobile-v1-20261130`.

## Apri e prova

Preview ottimizzata: <http://127.0.0.1:4187/>. Server di sviluppo: <http://127.0.0.1:4186/>. Gli indirizzi sono locali a questo Mac e rimangono utilizzabili mentre il server è aperto. Per riavviare:

```sh
cd /Users/andriciuc/worktrees/eic-mobile-v1-20261130
npm run build:mobile-v1
npm run preview:mobile-v1
```

La preview non richiede login. Il selettore in alto permette di provare Titolare, Ufficio, Commerciale, Capocantiere e Operaio. I ruoli campo vedono solo il cantiere assegnato. I dati salvati rimangono in IndexedDB nel browser; le bozze sono separate per scheda e recuperabili ricaricando la stessa scheda; cambiare indirizzo o browser significa usare un archivio diverso.

Percorsi consigliati:

1. **Cantieri → Residenza Caviglia → Lavorazioni**: crea e modifica fase e sottofase, apri una lavorazione, registra incremento o cumulativo e correggilo con motivazione. Lo storico rimane consultabile.
2. **Lavorazione → Nuovo rapportino**: cantiere e lavorazione sono proposti. Compila attività, durata, persone, foto; rivedi il riepilogo e salva. Riapri il rapporto dal diario e dalla lavorazione.
3. **Menu → Costi**: registra una spesa, allega la ricevuta, riaprila e correggila. **Fatture → FR-086/26 → Associa** permette di collegare il costo Vetro Nord. Il totale della commessa include una sola registrazione economica.
4. **Vendite → Nuovo preventivo**: scegli o crea il cliente nello stesso percorso, inserisci oggetto, voci da listino e manuali, quantità, prezzi, sconto e IVA. Salva, genera il PDF, riapri e modifica la bozza.
5. **Vendite → Opportunità**: crea una trattativa, aggiorna fase e prossima azione, quindi crea il preventivo mantenendo il cliente e l’oggetto.
6. **Conti**: cambia periodo, tocca le colonne della previsione e apri le scadenze con i relativi documenti.
7. **Menu → Simula un invio fallito**: il prossimo salvataggio fallisce una volta. Gli inserimenti rimangono disponibili anche dopo il ricaricamento; riprova per completare.

## Collegamento al gestionale

L’app principale espone `/mobile-preview/*` per la demo e `/mobile/*` per la sessione autenticata. Il secondo ingresso utilizza AuthContext, azienda effettiva, permessi e feature del prodotto. Legge cantieri e fasi tramite il client Supabase esistente con filtro azienda e RLS, senza selezionare gli importi.

**L’integrazione reale è parziale:** la nuova presentazione è applicata a Home, cantieri e navigazione. Rapportini, fasi/sottofasi, registro quantità, documenti, costi, fatture, opportunità, preventivi e conti aprono i percorsi originali del gestionale, mantenendo backend, controllo accessi, automazioni e conferme esistenti. I nuovi moduli della preview usano l’adattatore demo, non scrivono nelle tabelle reali. Non viene dichiarata una sincronizzazione demo/gestionale.

Non sono state apportate migrazioni, modifiche al database o variazioni al login, alle push e agli ingressi esistenti. Non è stato eseguito un rilascio in produzione.

## Verifica

Esito: **106 test Vitest e 12 percorsi browser superati**, nessun errore JavaScript nei percorsi provati. Lint del codice aggiunto e dell’ingresso app senza errori né avvisi; typecheck dedicato e build della preview superati. La build emette un avviso sulla dimensione del solo modulo PDF caricato a richiesta.

Le verifiche estese dell’intero gestionale non sono confermate: `VITE_APP_MODE=mobile vite build --outDir dist-mobile-v1-app` è stato interrotto dopo oltre 17 minuti (13.363 moduli trasformati, output non completato); il typecheck globale `tsc -p tsconfig.app.json` è stato interrotto dopo oltre 10 minuti senza esito. Non sono conteggiati tra i controlli superati. Il typecheck dedicato della V1 e la build della preview hanno invece terminato con codice 0.

Il registro automatico dei percorsi è in `output/mobile-v1/e2e-results.json`, con screenshot e un PDF effettivamente generato. Sono verificati dati persistenti, foto dopo riapertura, idempotenza, correzioni, IVA, ripartizioni, isolamento della vista per ruolo, bozze dopo errore, retry, offline, ricerca, periodi e pulsante indietro.

I test di dominio e integrazione usano Vitest. L’integrazione sessione è verificata con client simulato: dimostra i filtri e l’abilitazione delle query, non certifica le policy sul database remoto. Non è stata usata una sessione aziendale autenticata nel browser.

Misurazione su Chromium 148, viewport 390×844, cache fredda, build ottimizzata:

| Condizione                                                  | Contenuto principale (LCP) | Home + rete inattiva |
| ----------------------------------------------------------- | -------------------------: | -------------------: |
| Rete locale                                                 |                     356 ms |               784 ms |
| 150 ms latenza, 200 KiB/s download, 90 KiB/s upload, CPU 4× |                   1.728 ms |             2.240 ms |

Il secondo tempo include l’attesa tecnica di 500 ms per `networkidle`. Il caricamento iniziale trasferisce circa 156 kB con compressione del server. La libreria PDF non viene scaricata all’apertura. Dati riproducibili in `output/mobile-v1/performance.json`.

Il percorso rapportino automatizzato, con foto, riepilogo, doppio click di invio e riapertura, dura circa 1,7 s: è un controllo software, **non una misura umana di usabilità**. Dalla scheda lavorazione, il flusso richiede apertura, Continua e Registra, oltre alla compilazione. Da scheda cantiere, l’avanzamento è raggiungibile in tre tocchi: Lavorazioni → lavorazione → Registra avanzamento. Il tempo umano sotto il minuto va ancora misurato con persone sul campo.

## Limiti e lavoro ancora necessario

| Punto aperto                                                                                 | Impatto                                                                                                   | Passaggio necessario                                                                             |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Nuovi moduli non collegati in scrittura ai servizi reali                                     | La nuova UX completa è revisionabile nella demo; l’ingresso autenticato rimanda alle operazioni esistenti | Integrare e collaudare ogni editor con le funzioni di dominio originali su un’azienda di test    |
| Test con sessione reale non eseguito                                                         | Nessuna attestazione su RLS e flussi remoti dal browser                                                   | Collaudo con account aziendali dei ruoli previsti e record di test                               |
| Smartphone fisici/Capacitor non provati                                                      | Safe area, tastiera e back verificati solo a livello web/emulazione                                       | Prova iOS e Android reali, inclusi ripresa, allegati, deep link e notifiche                      |
| Offline della preview richiede app già caricata                                              | Bozze persistenti; nessun avvio offline a freddo o coda invii automatica                                  | Riutilizzare la coda nativa esistente nei nuovi editor; attualmente resta nei percorsi originali |
| Calcoli demo e documento PDF locale                                                          | Nessuna validazione SAL, fiscale, SdI, banca, AI o firma                                                  | Usare gli equivalenti backend e generazione documentale del gestionale                           |
| Dataset senza paginazione nella demo; ingresso reale limitato ai 100 cantieri più aggiornati | La preview copre i casi esplorati, non grandi portafogli                                                  | Integrare ricerca/paginazione server prima di sostituire l’elenco reale                          |

Il ripristino dei dati dimostrativi cancella anche le bozze locali, dopo conferma nell’interfaccia. Gli allegati rimangono solo nel browser della preview. Per l’app reale si conservano storage privato, link firmati e regole aziendali esistenti.
