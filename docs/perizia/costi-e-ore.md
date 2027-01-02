# Costi e ore: quello che si misura, e quello che devi dichiarare tu

Chiude il documento 04 del fascicolo per la parte che si ricava dal
repository, e prepara le tabelle da compilare per la parte che si ricava solo
dalle fatture e dai tuoi appunti.

La regola che tiene insieme tutto: **ogni cifra deve avere la sua fonte**. Le
tabelle del § 1 sono misurate e verificabili con un comando. Quelle del § 2 e
del § 3 hanno le celle vuote segnate `⟨…⟩`: vanno riempite con un documento in
mano, non a memoria. Una cifra inventata in perizia è peggio di una cifra
mancante, perché la perizia la firma un revisore che risponde di quello che
scrive.

Misurato sul commit depositato `0d3b7051bf7d68957c08d69e3070cca32c6168f1`
(`deposito-2026.1.0`) il 9 dicembre 2026.

---

## 1. Attività osservata, mese per mese (dato oggettivo)

| Mese | Commit | Giorni attivi | Somma delle finestre giornaliere | Media al giorno |
|---|---:|---:|---:|---:|
| 2026-02 (dal 6) | 1.585 | 20 | 171 h | 8,6 h |
| 2026-03 | 5.090 | 21 | 261 h | 12,4 h |
| 2026-04 | 1.001 | 30 | 422 h | 14,1 h |
| 2026-05 | 1.244 | 31 | 434 h | 14,0 h |
| 2026-06 | 1.028 | 27 | 338 h | 12,5 h |
| 2026-07 | 726 | 28 | 289 h | 10,3 h |
| 2026-08 | 300 | 24 | 208 h | 8,6 h |
| 2026-09 | 1.603 | 30 | 393 h | 13,1 h |
| 2026-10 | 1.086 | 31 | 339 h | 10,9 h |
| 2026-11 | 2.644 | 30 | 508 h | 16,9 h |
| 2026-12 (al 9) | 640 | 8 | 131 h | 16,4 h |
| **totale** | **16.947** | **280** | **3.495 h** | **12,5 h** |

**Che cos'è la «finestra giornaliera», e che cosa non è.** È la distanza fra il
primo e l'ultimo commit della giornata. Comprende le pause; **non** comprende
il lavoro fatto prima del primo commit e dopo l'ultimo, né le giornate passate a
leggere, progettare o parlare con i clienti senza scrivere codice. Non è un
registro di presenze e non va presentata come tale.

È però la misura più difendibile che il repository possa dare, perché è
verificabile da chiunque con un comando e non dipende da una dichiarazione: una
giornata con una finestra di quattordici ore è una giornata in cui si è
lavorato dalla mattina alla sera, qualunque sia la quota di pause.

**Non usare le righe di codice come cifra di valore.** Il documento 04 lo dice
e va ripetuto: un modello parametrico applicato a oltre due milioni di righe
produce centinaia di anni-persona, che è un numero indifendibile per un lavoro
di dieci mesi, perché il conteggio comprende file generati e file di dati. Le
dimensioni servono a descrivere il bene, non a valorizzarlo.

## 2. Le ore da dichiarare, per attività

Il perito ha bisogno di ore divise per attività, perché le tariffe di mercato
sono diverse per ciascuna. Le ore le dichiari tu; la colonna «come si ricostruisce»
dice su che base.

| Attività | Ore | Tariffa | Fonte della tariffa | Come si ricostruisce |
|---|---:|---:|---|---|
| Analisi, specifiche, direzione del progetto | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | i documenti di piano in `docs/` e `docs/plans/`, datati |
| Progettazione architettura e base dati | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | le 6.847 migrazioni, con data nel nome |
| Sviluppo e istruzione degli strumenti AI | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | i commit per mese del § 1 |
| Revisione del codice, correzioni, sicurezza | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | i commit che correggono, le migrazioni di sicurezza |
| Test e collaudo | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | i file sotto `src/test/`, con la data del commit |
| Documentazione e integrazioni con terzi | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | i file in `docs/`, le funzioni di integrazione |
| **Totale lavoro (A)** | | | | |

**Il metodo di ricostruzione, da scrivere nella dichiarazione.** Non serve un
registro che non esiste. Serve un criterio dichiarato e ripetibile, per esempio:

> Per ciascun mese ho considerato i giorni con almeno un commit (colonna
> «giorni attivi») e ho dichiarato una media di ⟨n⟩ ore al giorno, inferiore
> alla finestra giornaliera misurata, perché quest'ultima comprende le pause.
> Dal totale ho sottratto ⟨n⟩ giornate dedicate ad altre attività. La
> ripartizione fra le attività è stimata in percentuale sul totale, come segue:
> ⟨…⟩.

Il consulente deciderà se questa forma basta come dichiarazione sostitutiva.
La cosa che conta è che il criterio sia **scritto prima** del numero, non
ricavato dal numero che si voleva ottenere.

## 3. Costi vivi documentati (solo con fattura in mano)

Le voci sono quelle che il repository mostra come effettivamente usate: ogni
riga corrisponde a un servizio che il codice chiama. Serve, per ciascuna:
intestatario della fattura, periodo, importo.

**Regola che decide l'esito della perizia su questo punto:** se una spesa è
stata pagata da un'altra società, **non** va fra i costi del conferente. Una
fattura intestata a qualcun altro non è un costo tuo, ed esibirla come tale è
il genere di errore che fa cadere la stima.

| Voce | Fornitore (dal repository) | Periodo | Importo | Intestatario |
|---|---|---|---|---|
| Strumenti di sviluppo assistito da AI | Anthropic (Claude), OpenAI (Codex), Lovable | feb–dic 2026 | ⟨…⟩ | ⟨…⟩ |
| Database, autenticazione, archivio, funzioni | Supabase | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Hosting, CDN, servizi satellite | Cloudflare, Fly.io | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Posta, SMS, WhatsApp, telefonia | Resend, Brevo, Telnyx, Meta | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| AI a consumo usata dal prodotto | OpenRouter, Anthropic, OpenAI, Google, Cohere, Replicate, ElevenLabs, Fish Audio | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Banca, incassi, fatturazione | Stripe, Distyra, GoCardless, Salt Edge, Fatture in Cloud, Aruba | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Mappe e percorsi | Google Maps, HERE | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Monitoraggio e analisi | Sentry, PostHog | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Domini e certificati | ediliziaincloud.com, ediliziaincloud.it, edilizia.io e altri | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Hardware dedicato | i Mac usati per lo sviluppo (dalla cronologia Git: almeno tre macchine distinte, undici nomi di rete diversi) | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Consulenze e collaboratori | nessuno, se la dichiarazione di paternità resta come è scritta | — | — | — |
| **Totale costi vivi (B)** | | | | |

L'elenco dei fornitori non è dedotto: viene dai nomi delle variabili
d'ambiente delle funzioni di backend, elencati in
`componenti-di-terzi-completo.md`, § 6. I **valori** delle chiavi non stanno
nel repository: stanno nel Vault del database e nelle variabili delle funzioni.

## 4. Gli scenari, e l'avvertenza

| Scenario | Lavoro (A) | Costi (B) | Totale | Ipotesi |
|---|---:|---:|---:|---|
| Minimo: solo ore effettive e costi documentati | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | ore dichiarate × tariffa prudente |
| Intermedio: team ridotto di mercato con strumenti AI | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | dimensione e durata del team dichiarate |
| Massimo: team tradizionale senza strumenti AI | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ | da usare solo se il perito lo ritiene sostenibile |

**La cifra finale non la decidi tu e non la decido io: la determina il perito.**
Il costo di riproduzione è uno dei tre metodi di valutazione, e qualunque
numero circolato prima — compresi i 300.000 euro ipotizzati in una fase
precedente — non è un dato di partenza.

Una cautela che va scritta nella relazione, perché è vera e perché un perito
attento la solleverebbe comunque: **parte rilevante del codice è stata scritta
con strumenti di sviluppo assistito da AI.** Il tempo impiegato dall'autore non
coincide quindi con il tempo che occorrerebbe a un team tradizionale. Le due
letture vanno tenute separate e dichiarate per quello che sono — ed è il motivo
per cui il § 1 misura l'attività e non pretende di misurare le ore.

## 5. Come si rifanno le misure del § 1

```bash
# commit e giorni attivi per mese
git log deposito-2026.1.0 --format='%ad' --date=format:'%Y-%m' | sort | uniq -c
git log deposito-2026.1.0 --format='%ad' --date=short | sort -u | cut -c1-7 | uniq -c

# somma delle finestre giornaliere, per mese
python3 - <<'EOF'
import subprocess, collections, datetime
out = subprocess.run(['git','log','--format=%aI','deposito-2026.1.0'],
                     capture_output=True, text=True).stdout.split()
g = collections.defaultdict(list)
for t in out:
    d = datetime.datetime.fromisoformat(t.replace('Z','+00:00')); g[d.date()].append(d)
g.pop(datetime.date(2025,1,1), None)          # il modello iniziale, escluso
m = collections.defaultdict(lambda: [0,0,0.0])
for k, v in g.items():
    key = k.strftime('%Y-%m')
    m[key][0] += len(v); m[key][1] += 1
    m[key][2] += (max(v)-min(v)).total_seconds()/3600
for k in sorted(m):
    c, d, h = m[k]; print(f"{k}  commit {c:5d}  giorni {d:3d}  ore {h:6.0f}")
EOF
```
