# Rilascio Preventivi e Silvio — 3 dicembre 2026

Autorizzazione: richiesta esplicita di allineamento a main e pubblicazione in produzione, successiva ai collaudi locali. La copia di rilascio deriva da `5fde0771c32ce2c19282950da50ff269ab24d103` e integra le modifiche locali `eaa1dc2d3`, preservando le modifiche concorrenti a Programmazione, Fatture, Storage e ai modelli PDF. Il worktree principale con altro lavoro non committato non viene modificato.

## Verifiche prima della pubblicazione

- Bundle completo locale: riuscito con Node24 e toolchain locale isolata; 11.553 moduli, generazione PWA riuscita. Il build di produzione in CI conserva la toolchain e tutte le fasi già presenti su main.
- ESLint sui 305 file di codice modificati: nessun errore. Verifica separata dei ritocchi di integrazione e delle dichiarazioni dei plugin di build.
- TypeScript sul grafo dei componenti Preventivi/Silvio e su `tsconfig.node.json`: passato. Aggiunte le dichiarazioni dei due plugin di build MJS per non lasciare moduli implicitamente `any`.
- PostgreSQL nativo: 81 controlli passati, inclusi rollback, concorrenza, RLS, copie, quantità/prezzi assenti e separazione dei costi riservati.
- Prima suite integrata: 3.182/3.185 test passati. Corrette tre aspettative/fixture obsolete: valori ora dentro gli input della tabella, richiesta completa al proxy locale, versione del modello POS condivisa col renderer. Ripetizione completa definitiva: **3.185 test passati in 212 file, zero fallimenti** (`vitest.release-preventivi.config.ts`, esecuzione offline con un worker).

## Schema in produzione

Applicata solo `20290801090003_preventivi_progressivi_copie_atomiche.sql`, senza pubblicare altre migrazioni pendenti. MD5 del file locale e del contenuto registrato hosted coincidono: `6e27de94a8a1371a874f1b34a3b04e52`; SHA256 `c190ae0b30a5391c74f6a532f5ee7af2f222ab8853144d295009c964138fa74c`. Il timestamp generato dal connettore è stato ricondotto alla versione canonica del repository con confronto esatto di nome e hash e verifica di una sola riga modificata nella cronologia. Non sono stati modificati record documentali dei clienti.

Verificate tutte le 27 colonne attese sulle nove tabelle; RPC di salvataggio e copia presenti, nessuna esecuzione per `anon`, trigger riservati non eseguibili da `authenticated`. Il controllo sicurezza mantiene invariati i rilievi preesistenti; segnala in più la sola funzione intenzionalmente `SECURITY DEFINER` per il numero di revisione. Questa verifica attore, azienda, blocco, sola lettura, permesso di modifica e accesso alla sorgente prima della lettura delle revisioni; ha `search_path` vuoto e nessun grant anonimo. I relativi casi negativi sono inclusi nei controlli PostgreSQL.

## Pubblicazione

Il percorso autorizzato è il push normale a main, seguito dalla pipeline CI e dai suoi job `Deploy edge functions` e `Deploy verified frontend artifact`. Quest'ultimo scarica l'artefatto prerenderizzato dello stesso commit, lo verifica e lo pubblica su Cloudflare Pages con il relativo hash. Il controllo autobuild Cloudflare indipendente può fallire anche quando questo publisher verificato riesce: il suo stato da solo non prova quale versione sia online.

Funzioni interessate dal confronto col main allineato: `ai-preventivo-conversazione`, `computo-ai-extract`, `generate-quote-pdf`, `bgn-genera-pdf`. La pipeline calcola inoltre le dipendenze condivise rispetto all'ultimo deploy backend riuscito.

I file originali 2D, i dump, le credenziali, i log e le bozze dei collaudi restano esclusi dal commit. Le corrispondenze di prezzario con specifiche insufficienti restano da chiarire: il rilascio non inventa un prezzo o un costo per ottenere un margine completo.

## Controlli estesi della pipeline

Il primo candidato su main è stato fermato dai gate, senza pubblicazione frontend o backend. Completate 48 nuove frasi in tutte le otto lingue base (384 traduzioni); i 56 controlli lingua ora passano senza aumentare il debito ammesso. Adeguati due vecchi test al percorso aggiornato dei capitoli e alla copia atomica. Aggiunta una verifica PostgreSQL del contenuto congelato del modello su tutti e sette i verticali: 88 controlli SQL passati. I 146 test mirati di capitoli e modelli passano.

La prima verifica del prerender locale ha rilevato l’assenza delle variabili pubbliche Supabase nella copia isolata; non era un artefatto pubblicabile. Il build locale ora interrompe esplicitamente questa configurazione incompleta. Ricostruito il bundle con la stessa configurazione pubblica della CI. Il primo build CI, già configurato correttamente, ha completato build e prerender; la pubblicazione resta vincolata al candidato con tutti i gate verdi.

Chiusura dei controlli estesi: risolti tre errori TypeScript nelle fixture senza cambiare baseline o soglie; 81 test del listino prodotti e 12 test di equivalenza dizionari/JSON passati. Le prove dei prodotti verificano quantità assente→1, esplicitamente ignota→null, zero→zero e quantità decimale, oltre a foto e descrizione, negli otto moduli. Riposizionati due override spagnoli dopo lo spread della lingua base per mantenere coerenti sviluppo e bundle JSON. TypeScript mirato alle fixture e ESLint passati.

Prerender locale definitivo, dopo rebuild con configurazione pubblica: 248/248 rotte generate; verifica di 249 documenti con **zero errori**, 247 esiti OK e due avvisi SEO preesistenti (guscio app e titolo lungo di un articolo). Nessun titolo o descrizione duplicato. Routing Cloudflare generato: 49/100 voci, nessun limite superato.

Nel candidato successivo è emersa una prova di pianificazione sensibile al cambio del giorno: l’offerta con termine 2 dicembre veniva correttamente segnalata come scaduta, mentre il test cercava il testo del caso futuro. Fissata la sola data delle fixture al 25 novembre, mantenendo i timer reali e ripristinando Date a fine test. Tutti gli 8 test del popup risorse passano; nessun cambiamento alla gestione delle scadenze nell’applicazione.

Corrette anche le fixture del promemoria SDI: il caso «ieri» derivava la data da ISO UTC mentre il componente conta i giorni del calendario locale del browser. Fissata la data delle fixture a mezzogiorno e aggiunti i casi delle 23:30 e 00:30 locali. I 12 test passano sia in UTC sia in Europe/Rome; il comportamento del componente e le regole di emissione non sono stati modificati.

## Verifica effettiva online

Il candidato `1de757234d8664dcce33988f68d559c6c2e0a31d` ha completato tutti i 20 job CI (run 46997982237), le quattro funzioni backend e il publisher frontend. App, sito e deployment immutabile servono lo stesso asset `index-Yoe1plsp.js`, SHA256 `c8d1190287413c6c09d2968949890915d4f0c669b3c9ab4b41e45fd71c19523a`. Nessun problema critico di salute restituito dal controllo backend dopo il deploy.

Prova browser con dati inventati in Demo Azienda 2: Silvio crea tre lavorazioni, quantità/unità/prezzi sono modificabili e il documento compare nell’editor. Importi verificati: 6×50 + 19,32×40 + 1×1.200 = 2.272,80 €. Sconto 10%: 2.045,52 €; IVA 10%: 204,55 €; totale 2.250,07 €. Rate 30/40/30: 675,02 + 900,03 + 675,02 = 2.250,07 €. Costi manuali 180 + 483 + 800 = 1.463 €; margine 582,52 €, ricarico 39,82%. Ricaricamento completo: importi, rate e tre analisi conservati. PDF cliente scaricato: tre pagine, riepilogo e rate corretti, senza costi o margini riservati.

Il server inizialmente rifiutava il costo perché la feature `preventivi_analisi_costi` era disattivata per Demo Azienda 2, mentre la UI demo mostra tutte le funzioni. Aggiunto il solo override aziendale della demo; nessuna modifica a ruoli, permessi, RLS o configurazioni delle altre aziende. Il salvataggio è stato poi ripetuto con successo nell’interfaccia.

La prova reale ha inoltre evidenziato due piccoli difetti nella creazione dalla chat: una premessa prima di «Crea un computo» instradava alla chat generale; un titolo esplicito dopo «intitolato» includeva il testo successivo. Corrette entrambe le letture con casi positivi e negativi (domande, citazioni e negazioni), mantenendo la revisione esplicita prima del salvataggio. Eliminata nella conversione verso l’editor la sola descrizione che ripete esattamente il titolo con punteggiatura differente, conservando integralmente le specifiche diverse. Questi ritocchi richiedono un successivo passaggio completo della pipeline prima della chiusura del rilascio.
