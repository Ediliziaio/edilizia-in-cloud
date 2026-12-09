# Componenti di terze parti

Censimento del 07/12/2026, generato da `scripts/genera-sbom.mjs` leggendo i
`package.json` **davvero installati** in `node_modules` — non il `package.json`
del progetto, che elenca solo le dipendenze dirette e non dice sotto quale
licenza arrivano le transitive. La distinta completa, in formato CycloneDX 1.5,
è in `docs/sbom.json`.

Va rigenerata sulla versione che si deposita:

```bash
bun install --frozen-lockfile && node scripts/genera-sbom.mjs
```

## Quadro d'insieme

**1.239 copie installate, 1.131 pacchetti distinti** — 90 pacchetti sono
presenti in più di una versione, e una copia non è un pacchetto: dirlo in un
numero solo gonfierebbe il conto rispetto a quello dichiarato in `package.json`.

| | Pacchetti | Copie |
|---|---:|---:|
| dipendenze dirette di produzione | 117 | 128 |
| dipendenze dirette di sviluppo | 34 | 37 |
| transitive | 980 | 1.074 |

| Licenza | Componenti |
|---|---:|
| MIT (incluse `MIT-0`, `MIT/X11`, combinazioni) | 1.004 |
| ISC | 81 |
| Apache-2.0 | 66 |
| BSD-3-Clause | 25 |
| BSD-2-Clause | 25 |
| BlueOak-1.0.0 | 12 |
| altre permissive (`0BSD`, `Unlicense`, `CC0`, `CC-BY-4.0`, `Zlib`) | 12 |
| Hippocratic-2.1 | 2 |
| doppia o da leggere (vedi sotto) | 11 |
| nessuna licenza dichiarata | 1 (vedi sotto) |

I conti sono quelli di `docs/sbom.json`, non stime: si rifanno con
`node -e` sul file, o rigenerando la distinta.

Nessuna licenza virale (GPL o AGPL) obbligatoria: **non c'è nessun componente
che imponga di aprire il codice di Edilizia in Cloud.** I quattro casi che
citano la GPL la offrono in alternativa a una licenza permissiva, e si sceglie
quella.

## I tredici componenti guardati uno per uno

| Componente | Licenza dichiarata | Esito |
|---|---|---|
| `gsap@3.15.0`, `@gsap/react@2.1.2` | Standard «no charge» GSAP | **Proprietaria, uso commerciale consentito senza pagare.** Vedi sotto. |
| `heic-to@1.6.7` | LGPL-3.0 | **L'unico vero obbligo.** Vedi sotto. |
| `jszip@3.10.1` | MIT **OR** GPL-3.0-or-later | Si sceglie MIT. |
| `ibantools@4.5.4` | MIT **or** MPL-2.0 | Si sceglie MIT. |
| `dompurify@3.4.17` | MPL-2.0 **OR** Apache-2.0 | Si sceglie Apache-2.0: niente obblighi di file-level copyleft. |
| `posthog-js@1.376.0` | «SEE LICENSE IN LICENSE» | Il file dice Apache-2.0 (Posthog/Hiberly, più Mixpanel 2015). Permissiva. |
| `@img/sharp-libvips-darwin-arm64@1.3.4` | LGPL-3.0-or-later | **Transitiva e solo di sviluppo**: binario di `sharp`, usato da `scripts/generate-blog-cover-variants.mjs` per produrre le immagini in fase di build. Non viene distribuito nell'applicazione. |
| `rgbcolor@1.0.1` | «MIT OR SEE LICENSE IN FEEL-FREE.md» | Transitiva. Il file è un permesso informale («feel free to use the code»); l'alternativa MIT copre l'uso. |
| `leaflet.heat@0.2.0` | non dichiarata nel manifesto | **BSD-2-Clause**, letta nel file `LICENSE` del pacchetto (Vladimir Agafonkin, 2014). Permissiva. |
| `png-js@1.1.0` e `@2.0.0` | non dichiarata nel manifesto | **MIT**, letta nel file `LICENSE` del pacchetto (Devon Govett, 2017). |
| `buffers@0.1.1` | **nessuna licenza, da nessuna parte** | Vedi sotto: non viene distribuita. |

### GSAP — proprietaria, ma gratuita anche in commercio

`gsap` e `@gsap/react` non sono open source: sono sotto la «Standard "No Charge"
GSAP License» di Webflow (versione in vigore dal 30/04/2025, letta il
07/12/2026 su `https://gsap.com/standard-license`). Sono usate nelle pagine di
marketing (`src/app/landing/ai-imprenditore-edile/`, `src/app/ai-edilizia/`).

Cosa dice, per quel che ci riguarda:

- **L'uso commerciale è consentito senza pagare nulla**, plugin un tempo a
  pagamento compresi.
- L'unico uso vietato è costruire uno strumento che permetta di creare
  animazioni con un'interfaccia visuale in concorrenza con Webflow. Edilizia in
  Cloud non fa niente di simile: le animazioni sono scritte nel codice delle
  pagine pubbliche.
- Non si possono rimuovere le note di proprietà dalla libreria.
- **Webflow può modificare la licenza o revocarla in caso di violazione**, ed è
  questa la sola cosa da scrivere in perizia: è una dipendenza proprietaria
  concessa in licenza, non un bene nostro, e resta usabile alle condizioni
  pubblicate in quel momento. Le versioni già scaricate restano utilizzabili
  alle condizioni accettate quando sono state prese.

### heic-to — LGPL, ed è messa nel modo giusto

`heic-to` converte in HEIF/HEIC le foto che arrivano dagli iPhone
(`src/lib/files/convertiHeic.ts`, usata dalle planimetrie e dai documenti). È
LGPL-3.0, l'unica licenza del progetto che impone qualcosa a chi distribuisce.

La posizione in cui si trova è però la migliore possibile: **non è compilata
dentro il bundle dell'applicazione.** Viene caricata a runtime come worker
separato e non modificato, da
`public/vendor/heic-to-1.6.7/worker.js`, cioè resta un file distinto,
sostituibile da chiunque con un'altra copia della stessa libreria — che è
esattamente la libertà che la LGPL vuole garantire.

Per il deposito e per la perizia:

- la libreria **non va inglobata** nel bundle in una futura ottimizzazione: se
  qualcuno la impacchettasse dentro, l'obbligo cambierebbe natura;
- va conservata nel repository la sua copia non modificata con la propria nota
  di licenza, come è oggi;
- è l'unico componente su cui far passare un occhio legale, e la domanda è una
  sola: basta la distribuzione come worker separato? La risposta tecnica è
  documentata qui sopra, la conferma spetta al consulente.

### buffers 0.1.1 — senza licenza, e per questo va detto dove sta

`buffers@0.1.1` non dichiara una licenza **da nessuna parte**: non nel manifesto
npm, non in un file di licenza (non ce n'è), non nel README, e il repository di
origine (`substack/node-buffers`) non risponde più. È una libreria del 2012.

Non è un rischio, ed è la sua posizione a dirlo. Arriva per tre livelli di
transitività — `exceljs` → `unzipper` → `binary` → `buffers` — e `unzipper`
funziona solo su Node, quindi **il bundler non la porta nell'applicazione**.
Verificato il 07/12/2026 sul `dist/` compilato: `exceljs` compare in 37 pezzi
del bundle, `unzipper` e `buffers` in **zero**. Sta nelle dipendenze di sviluppo
di fatto, non in ciò che si distribuisce: nessun obbligo di licenza sorge,
perché non c'è nessuna distribuzione di quel codice.

Per la perizia: è l'unico componente senza licenza su 1.131, non viene
distribuito, e se un giorno servisse toglierlo del tutto basta sostituire
`exceljs` — che è l'unica cosa che lo tira dentro.

## Componenti non npm — censiti

Li raccoglie lo stesso comando (`node scripts/genera-sbom.mjs`, parte
`scripts/sbom-non-npm.mjs`) e finiscono in `docs/sbom.json` accanto a quelli
npm, con `origine` a dire da dove vengono. Censimento del 07/12/2026:
**46 componenti**.

| Origine | Componenti | Licenze |
|---|---:|---|
| moduli remoti delle edge function (Deno) | 17 | MIT 13, Apache-2.0 1 (`xlsx`), BSD-2-Clause 1 (`mammoth`), LGPL-3.0 1 (`heic-to`), più `deno.land/std` e `x/xhr` |
| librerie native Android (Gradle) | 8 | Apache-2.0 7, EPL-1.0 1 (`junit`, **solo test**) |
| librerie native iOS (Swift PM) | 5 | MIT — sono le controparti native dei plugin Capacitor già censiti via npm |
| font self-hosted | 15 | **OFL-1.1**, tutte |
| codice di terzi copiato nel repository | 1 | LGPL-3.0 (`public/vendor/heic-to-1.6.7`) |

Due cose misurate mentre si faceva:

- **i font sono tutti coperti, da oggi.** Il censimento pretende che accanto a
  ogni font ci sia la sua licenza, e ha trovato che i due Inter non l'avevano:
  aggiunto `public/fonts/Inter-OFL.txt` dal progetto ufficiale. Gli altri hanno
  l'OFL accanto, e `public/fonts/preventivi/SOURCES.json` registra per ognuno
  l'origine esatta (commit del repository `google/fonts`) con lo SHA-256.
- **le licenze dei moduli remoti stanno in una tabella, non indovinate**
  (`scripts/sbom-non-npm.mjs`): ognuna letta dal modulo o dal registro npm il
  07/12/2026. Un import remoto nuovo che non è in tabella **fa fallire** la
  generazione della distinta invece di passare senza licenza. Vale lo stesso per
  un font senza licenza accanto.

Fuori da questo elenco resta lo sfondo cartografico **OpenFreeMap** (vettoriale,
senza chiave, uso commerciale consentito): è un servizio, non un componente
installato, e sta in `docs/integrazioni-esterne.md` con gli altri ventuno.
