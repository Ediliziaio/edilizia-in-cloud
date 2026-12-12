# Sforzo di sviluppo — base misurata per il metodo del costo di riproduzione

Allegato per la perizia. **Rimisurato il 09/12/2026 sul commit depositato**,
`0d3b7051bf7d68957c08d69e3070cca32c6168f1`, etichetta `deposito-2026.1.0`: sono
questi i numeri che vanno in perizia, perché descrivono esattamente la versione
depositata. **Qui non ci sono stime: ci sono misure, e i comandi per rifarle.**
Quante ore valgano e a che tariffa è il mestiere del perito, non di questo
documento; questo documento gli dà i numeri su cui lavorare, e dice
esplicitamente cosa ogni numero è e cosa non è.

## 1. Durata e continuità del lavoro

| | |
|---|---:|
| Primo commit di sviluppo | **6 febbraio 2026** |
| Ultimo commit misurato | 9 dicembre 2026 (il commit depositato) |
| Giorni di calendario | **307** |
| Giorni con almeno un commit | **280** (il 91% dei giorni) |
| Giorni con almeno un commit firmato dall'autore a proprio nome | 219 |
| Commit totali | **16.947** |
| Media di commit per giorno attivo | 60,5 |

Una sola revisione è anteriore al 6 febbraio 2026: porta la data del
1° gennaio 2025 ed è il **modello iniziale della piattaforma di sviluppo** usata
per creare il repository, non un'opera dell'autore né di terzi. È esclusa da
tutti i conteggi di questo documento.

```bash
git log deposito-2026.1.0 --format='%ad' --date=short | sort -u | wc -l   # giorni attivi
git rev-list --count deposito-2026.1.0                                   # commit
```

Commit e giorni attivi, mese per mese:

| Mese | Commit | Giorni attivi |
|---|---:|---:|
| 2026-02 | 1.585 | 20 |
| 2026-03 | 5.090 | 21 |
| 2026-04 | 1.001 | 30 |
| 2026-05 | 1.244 | 31 |
| 2026-06 | 1.028 | 27 |
| 2026-07 | 726 | 28 |
| 2026-08 | 300 | 24 |
| 2026-09 | 1.603 | 30 |
| 2026-10 | 1.086 | 31 |
| 2026-11 | 2.644 | 30 |
| 2026-12 (al 9) | 640 | 8 |

Nota utile al perito: **il mese di marzo 2026 è il picco** (5.090 commit) ed è
anche l'ultimo mese in cui ha lavorato lo strumento Lovable; da aprile in avanti
i commit sono meno numerosi ma molto più grandi, perché cambia il modo di
lavorare (meno micro-modifiche generate, più moduli interi).

## 2. Finestra di lavoro giornaliera

Per ogni giorno attivo si misura la distanza fra il **primo e l'ultimo commit**
di quel giorno, e si sommano.

| | |
|---|---:|
| Somma delle finestre giornaliere | **3.495 ore** |
| Media per giorno attivo | **12,5 ore** |
| Giorni con finestra superiore a 8 ore | **222 su 280** |

**Che cos'è questo numero, esattamente.** È l'arco di tempo fra il primo e
l'ultimo commit della giornata: comprende le pause, e non comprende il lavoro
fatto prima del primo commit o dopo l'ultimo. Non è un registro di presenze e
non va presentato come tale. È però una misura verificabile e prudente in un
senso preciso: una giornata con una finestra di dodici ore è una giornata in cui
si è lavorato dalla mattina alla sera, qualunque sia la quota di pause.

```bash
git log deposito-2026.1.0 --format='%aI' | ...   # script in questo documento, §5
```

## 3. Dimensione del software

Righe di testo nei file versionati, per linguaggio:

| Linguaggio | Righe | File |
|---|---:|---:|
| TypeScript | 1.975.284 | 8.742 |
| TypeScript con React (`.tsx`) | 1.442.427 | 5.881 |
| SQL (migrazioni e funzioni di database) | 650.242 | 7.064 |
| JavaScript (script e build) | 128.785 | 445 |
| Markdown (documentazione tecnica) | 125.119 | 791 |
| JSON (dati e configurazioni) | 89.530 | 256 |
| Python (strumenti di verifica) | 10.300 | 70 |
| CSS | 9.929 | 45 |
| HTML, YAML, Shell, Swift, Java | 6.822 | 69 |
| **Totale** | **4.438.438** | **23.363** |

**Il numero da mettere in perizia non è quello lordo.** Tre blocchi vanno
scorporati, perché gonfierebbero il conto e un perito attento li troverebbe:

| | Righe |
|---|---:|
| Totale lordo | 4.438.438 |
| − test automatici (5.363 file) | − 609.396 |
| − dizionari delle dieci lingue (traduzioni derivate dalla base italiana) | − 591.612 |
| − `src/integrations/supabase/types.ts`, **generato** dal database | − 177.410 |
| **Codice scritto per il prodotto** | **≈ 3.060.020** |

I test non sono codice inutile — sono il motivo per cui il sistema regge — e
contano come lavoro svolto; vanno però distinti dal prodotto. I dizionari sono
lavoro reale ma ripetitivo e in gran parte derivato. `types.ts` non è scritto da
nessuno: lo rigenera il database.

Da sapere, se il perito usa un metodo a righe di codice (COCOMO o simili): su un
progetto con 6.562 migrazioni SQL e dieci lingue, le righe sovrastimano lo
sforzo. Le **misure più solide di questo progetto sono altre**: 16.647 commit in
278 giornate di lavoro, 533 funzioni di backend, 1.548 tabelle di database,
6.767 migrazioni applicate, 27 job di collaudo automatico.

## 4. Che cosa è stato costruito, in numeri

Misurato sul database di produzione il 07/12/2026.

| | |
|---|---:|
| Tabelle | **1.548** (1.489 senza nomi da copia o archivio) |
| Viste | 152 |
| Funzioni SQL scritte dal progetto (escluse quelle delle estensioni) | **7.570** |
| Migrazioni registrate come applicate | **6.767** (6.755 file nel repository) |
| Funzioni di backend (edge function Deno) | **533** |
| Pagine e componenti dell'interfaccia | 12.763 file sotto `src/` |
| Gruppi di test critici | ~40, su **27 job** di integrazione continua |
| Lingue dell'interfaccia di campo | 10 |
| App mobili | iOS e Android (Capacitor), progetti nativi versionati |

Le query per rifare questi conti sono in §5.

## 5. Come si rifanno le misure

```bash
# giorni attivi e commit
git log origin/main --format='%ad' --date=short | sort -u | wc -l
git rev-list --count origin/main

# finestra di lavoro giornaliera, sommata
git log origin/main --format='%aI' | python3 -c "
import sys,collections,datetime
per=collections.defaultdict(list)
for l in sys.stdin:
    t=datetime.datetime.fromisoformat(l.strip())
    if t.year<2026: continue
    per[t.date()].append(t)
tot=sum((max(v)-min(v)).total_seconds()/3600 for v in per.values())
print(f'{len(per)} giorni attivi, {tot:,.0f} ore di finestra, media {tot/len(per):.1f}')"

# righe per linguaggio
git ls-tree -r --name-only origin/main | grep -E '\.(ts|tsx|sql|js|mjs|md|json|py|css)$' | xargs wc -l | tail -1

# funzioni di backend e migrazioni
ls -d supabase/functions/*/ | while read d; do [ -f "$d/index.ts" ] && echo x; done | wc -l
ls supabase/migrations/*.sql | wc -l
```

Sul database (serve l'accesso di servizio):

```sql
-- tabelle e viste nostre, escluse quelle portate dalle estensioni
with est as (select objid from pg_depend where deptype='e')
select
 (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r' and c.oid not in (select objid from est)) as tabelle,
 (select count(*) from information_schema.views where table_schema='public') as viste,
 (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.oid not in (select objid from est)) as funzioni_sql,
 (select count(*) from supabase_migrations.schema_migrations) as migrazioni;
```
