# Descrizione funzionale e architettura

Documento per il perito (punto 2 della lista del commercialista: «descrizione
funzionale e architettura del software»). Scritto il 07/12/2026 leggendo il
codice, non la memoria: i moduli sono quelli dichiarati in
`src/lib/sidebarConfig.ts`, i conteggi si rifanno coi comandi indicati.

La descrizione tecnica per chi deve lavorarci sta in [`../../ARCHITECTURE.md`](../../ARCHITECTURE.md);
questo documento è la versione che serve a una perizia: che cosa fa il software,
com'è fatto, e come si verifica che esista e sia completo.

## 1. Che cos'è

**Edilizia in Cloud** è un gestionale in cloud per imprese edili italiane,
multi-azienda (ogni impresa vede soltanto i propri dati), venduto in
abbonamento. Copre il ciclo completo di un'impresa di costruzioni: il contatto
commerciale, il preventivo, il contratto, il cantiere, i rapportini degli
operai, gli acquisti, la fatturazione elettronica, la contabilità e il controllo
di gestione — più un assistente conversazionale («Silvio») e un insieme di
strumenti di intelligenza artificiale (render fotorealistici, lettura dei
documenti, computi).

Non è un prodotto on-premise: gira su infrastruttura cloud e si usa da browser e
da app mobile. Non esiste una versione installabile presso il cliente.

## 2. Moduli funzionali

L'elenco che segue è quello vero: le aree e le voci sono lette da
`src/lib/sidebarConfig.ts` (`export const macroAreas`), che è ciò che decide il
menu dell'applicazione. Ogni voce ha un permesso (`permissionKey`) e spesso una
chiave di piano (`featureKey`): il software è venduto a livelli, e le voci
compaiono secondo il piano e i diritti dell'utente.

| Area | Voci |
|---|---|
| **Cruscotto** | Attività, Email, Cruscotto aziendale, Chat di team, Silvio AI |
| **Direzione & Bilancio** | Controllo di Gestione (13 schede: costi, ricavi, marginalità, bilancio, indici) |
| **Cantieri & Lavori** | Commesse, Programmazione della giornata, Clienti, Manodopera e Mezzi, Magazzino, Calendario, Acquisti, Firma Elettronica, Assistenza e Manutenzione, Sicurezza Cantiere |
| **Pratiche e Progettazione** | Gare e appalti |
| **Finanza** | Fatture emesse, Scadenzario, Fatture Ricevute, Prima Nota, Tesoreria, Costi, Contabilità generale, Analisi Acquisti, Previsionale di cassa |
| **Persone** | Gestione del Personale (anagrafiche, contratti, presenze, documenti, organigramma) |
| **Formazione** | Crea corsi, Portale formazione, La mia formazione |
| **Marketing & Vendita** | Lead, Opportunità, Preventivi e Computi, Calendario commerciale, Reportistica, Pubblicità (Meta e Google), Gestione Social, Reputazione, Planimetrie, Render AI |
| **Automazioni & AI** | Automazioni, Email Marketing, SMS, WhatsApp, WhatsApp Locale, Centralino vocale, Agenti AI |
| **EiC Drive** | archivio dei contenuti multimediali dell'azienda |

Oltre a queste, e fuori dal menu dell'impresa, il software contiene:

- **l'area di amministrazione della piattaforma** (il fornitore: aziende,
  abbonamenti, crediti AI, salute delle integrazioni, email di piattaforma,
  backup);
- **l'area di campo** (`/campo`), l'interfaccia per gli operai in cantiere,
  tradotta in **undici lingue** (`src/lib/campo/lingua/lingue.ts`): italiano,
  rumeno, albanese, arabo marocchino e arabo egiziano — questi due scritti da
  destra a sinistra — tedesco, francese, inglese, spagnolo di Spagna, argentino
  e peruviano;
- **il portale del cliente finale**, dove il committente vede l'avanzamento del
  proprio cantiere e firma i documenti;
- **il sito pubblico** con blog e pagine di atterraggio.

### Le undici configurazioni di preventivo

Il modulo dei preventivi non è generico: contiene undici «preventivatori»
specializzati, uno per tipo di lavorazione (serramenti, facciate, coperture,
fotovoltaico, impianti, interni, outdoor, e altri), ciascuno col proprio
listino, le proprie regole di calcolo e il proprio documento PDF. È la parte in
cui il dominio è più denso.

## 3. Architettura

Tre strati, nessun server applicativo tradizionale.

**Frontend** — applicazione a pagina singola in React 19 e TypeScript,
compilata con Vite, interfaccia su Tailwind e Radix. Pubblicata su
**Cloudflare Pages**. Confezionata anche come applicazione mobile (Capacitor)
per iOS e Android, con il codice nativo nel repository.

**Dati e regole** — database **PostgreSQL** gestito su Supabase. La sicurezza
multi-azienda non sta nel frontend: sta nel database, in forma di regole
*row-level security* per tabella, che decidono riga per riga chi vede cosa, e di
funzioni `SECURITY DEFINER` che eseguono i controlli. Un utente che parlasse
direttamente con l'API del database vedrebbe soltanto i dati della propria
azienda e soltanto le colonne a cui ha diritto (per esempio i costi della
manodopera nei rapportini hanno un permesso per colonna, non per tabella).

**Backend a funzioni** — 533 funzioni *serverless* in Deno
(`supabase/functions/<nome>/index.ts`) per tutto ciò che non può stare nel
browser: fatturazione elettronica verso lo SDI, integrazioni con Meta, Google,
WhatsApp, posta, Stripe, generazione dei PDF, chiamate ai provider di
intelligenza artificiale, lavori programmati. I lavori ricorrenti sono
pianificati dentro il database (`pg_cron`), con i segreti nel Vault e non nel
testo dei job.

**Integrazioni esterne** — ventidue, censite in `docs/integrazioni-esterne.md`
con l'indicazione di quali sono indispensabili e quali sostituibili: fra le
principali Fatture in Cloud, Stripe, Meta (Business, WhatsApp Cloud API,
Instagram), Google (Calendar, Ads, Search Console), OpenRouter e i provider di
AI, HERE per le mappe, provider di posta e di SMS.

**Intelligenza artificiale** — non è un unico modello: è un instradamento con
catene di ripiego, un contatore di consumo e un addebito per azienda. Ogni
chiamata a pagamento ha un'azienda che la paga, con il ricarico deciso in una
tabella di configurazione; il credito esaurito genera un allarme al titolare.
Questa parte è documentata in `docs/ai-addebiti-censimento.md`.

## 4. Dimensioni misurate

Misurate il 07/12/2026 su `origin/main` al commit `161d058c1`, lo stesso a cui
sono pinzati gli altri allegati del fascicolo. I conteggi si muovono ogni
giorno: valgono per quel commit, e per il deposito si rifanno sul commit che si
deposita.

| | |
|---|---:|
| File versionati nel repository | 27.497 |
| Codice scritto per il prodotto (righe, escluso il generato e il copiato) | ≈ 3.060.020 |
| Commit | 16.647 |
| Pagine (`src/pages`) | 818 |
| Componenti (`src/components`) | 3.135 |
| Hook applicativi (`src/hooks`) | 720 |
| Funzioni di backend | 533 |
| Tabelle di database | 1.548 |
| Viste | 152 |
| Funzioni SQL scritte dal progetto | 7.570 |
| Migrazioni applicate | 6.767 |
| File di test automatico | 4.926 (548.139 righe) |
| Job di collaudo automatico in CI | 27 |

Il dettaglio dei conteggi, coi comandi per rifarli, sta in
[`sforzo-di-sviluppo.md`](sforzo-di-sviluppo.md). Quelli di questa pagina si
rifanno così:

```bash
find src/pages   -name '*.tsx'  | wc -l
find src/components -name '*.tsx' | wc -l
find src/hooks   -name '*.ts*'  | wc -l
ls supabase/functions/*/index.ts | wc -l
find src -name '*.test.ts*'     | wc -l
```

## 5. Stato di sviluppo e versione

Il software è **in produzione e in uso**: la prima impresa lavora
sull'installazione di produzione dal **26 marzo 2026**, e lo sviluppo è
continuo (media di oltre cinquanta commit al giorno sulle giornate attive).

Non segue una numerazione di versione commerciale: la versione è il commit. Per
la perizia e per il deposito si fissa una versione nominale concordata col
perito e si marca il commit esatto con un tag Git, come descritto in
[`deposito-siae.md`](deposito-siae.md).

## 6. Che il codice sorgente esista e sia completo

Il punto 2 della lista chiede «il codice sorgente, o almeno un'attestazione che
esiste ed è completo». L'attestazione non è una dichiarazione: è verificabile.

- Il codice sta in un repository Git (`Ediliziaio/edilizia-in-cloud`) con
  16.647 commit datati: la storia è la prova della costruzione progressiva.
- Il pacchetto di deposito si produce con un comando,
  `scripts/deposito/prepara-deposito.sh`, che ricava dal commit un archivio dei
  soli file versionati, un manifesto con lo SHA-256 di ciascun file dell'archivio
  e una scheda con gli hash dell'archivio e del manifesto. Chiunque, da quel
  commit, riottiene gli stessi hash.
- Il collaudo automatico (27 job) comprende compilazione dei tipi, test unitari
  e di integrazione, controllo del registro delle migrazioni e verifica delle
  regole di accesso: un software incompleto non passerebbe la compilazione.
- La distinta dei componenti di terzi è generata dal codice installato, non
  compilata a mano: `docs/sbom.json` (CycloneDX 1.5) e
  [`../../THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

## 7. Manuali e ambienti

- **Manuale d'uso:** non esiste un manuale cartaceo. La documentazione per
  l'utente è dentro il prodotto (guide contestuali, onboarding guidato,
  l'assistente Silvio che risponde sui dati dell'azienda) e sul sito pubblico
  (blog e pagine di spiegazione).
- **Documentazione tecnica:** `ARCHITECTURE.md`, `README.md` e la cartella
  `docs/` (oltre cento documenti operativi: integrazioni, sicurezza, moduli,
  procedure di deploy e di ripristino).
- **Ambienti:** produzione su Cloudflare Pages più Supabase; nessun ambiente
  on-premise. Lo sviluppo gira in locale contro il database di sviluppo; i
  deploy partono dal push sul ramo principale.
- **Continuità:** backup settimanale per azienda in formato JSON, con procedura
  di ripristino provata (`docs/piano-conferimento-siae.md` e le note di
  progetto): un backup che non ha passato la prova di ripristino non è
  considerato un backup.
