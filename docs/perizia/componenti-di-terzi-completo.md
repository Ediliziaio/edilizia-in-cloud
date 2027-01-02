# Componenti di terzi: l'inventario completo e le licenze verificate

Chiude i tre punti lasciati aperti dal documento 03 del fascicolo: l'elenco
completo comprensivo delle dipendenze **indirette**, l'inventario dei contenuti
non-codice (font, modelli 3D, immagini, moduli WebAssembly) e la verifica delle
licenze che il documento segnalava come «da verificare».

Tutto quello che segue è misurato sul commit depositato
`0d3b7051bf7d68957c08d69e3070cca32c6168f1`, etichetta `deposito-2026.1.0`.

---

## 1. L'elenco completo esiste, ed è nel pacchetto

Il documento 03 diceva: «Sono state esaminate solo le dipendenze dirette. Le
dipendenze indirette (migliaia di pacchetti) richiedono la generazione di un
elenco completo (SBOM) dopo l'installazione del progetto.»

L'elenco c'è: **`docs/sbom.json`**, formato **CycloneDX 1.5**, **1.285
componenti**, dentro l'archivio depositato. Non copre solo npm: copre ogni
ecosistema che il progetto usa.

| Da dove viene | Componenti |
|---|---|
| npm (pacchetti JavaScript/TypeScript) | 1.239 |
| Deno (le funzioni di backend) | 17 |
| Maven (dipendenze dell'app Android) | 8 |
| Swift Package Manager (app iOS) | 5 |
| Font copiati nel repository | 15 |
| Librerie copiate a mano (`public/vendor/`) | 1 |

| Ambito | Componenti |
|---|---|
| Indirette (tirate dentro da altre) | **1.074** |
| Dirette di produzione | 128 |
| Dirette di sviluppo | 37 |
| Caricate a runtime (font, worker, modelli) | 43 |
| Solo per i test, mai distribuite | 3 |

Le 151 dipendenze dirette del documento 03 sono quindi **l'11 %** dell'albero.
Le altre 1.074 non sono scelte: sono le dipendenze delle dipendenze.

## 2. Le licenze di tutti i 1.285 componenti

| Licenza | Componenti | Natura |
|---|---|---|
| MIT | 1.015 | permissiva |
| ISC | 81 | permissiva |
| Apache-2.0 | 74 | permissiva |
| BSD-2-Clause | 26 | permissiva |
| BSD-3-Clause | 25 | permissiva |
| OFL-1.1 | 15 | font, permissiva con vincolo sulla rivendita del font |
| BlueOak-1.0.0 | 12 | permissiva |
| LGPL-3.0 (e `-or-later`) | 4 | **copyleft debole** |
| Hippocratic-2.1 | 2 | licenza «etica», non OSI |
| CC-BY-4.0 | 2 | dati, con attribuzione |
| altre permissive e doppie licenze | 29 | vedi § 3 |

**1.233 componenti su 1.285 — il 96 % — stanno in sei licenze permissive
classiche**: MIT, ISC, Apache-2.0, BSD-2, BSD-3, BlueOak. Contando anche le
minori dello stesso tipo (0BSD, Unlicense, CC0, MIT-0 e le combinazioni fra
queste) si arriva a 1.252. Nessun obbligo oltre alla conservazione dell'avviso
di copyright, che `THIRD_PARTY_NOTICES.md` assolve.

**Nessun componente è GPL o AGPL pieno.** È il punto che conta: non esiste in
tutto l'albero una licenza che imponga di pubblicare il codice sorgente del
prodotto. Le due doppie licenze che contengono una GPL (`jszip`, `rgbcolor`)
sono doppie proprio per questo: si prende l'altro ramo.

## 3. Le licenze da guardare una per una — tutte e tredici

### Risolte dalla lettura del file di licenza vero

**`posthog-js@1.376.0` — è Apache-2.0.** Il documento 03 la dava come «vedi
file di licenza del pacchetto», perché il campo `license` di npm dice
`SEE LICENSE IN LICENSE`. Letto quel file: «Copyright 2020 Posthog / Hiberly,
Inc. … Licensed under the Apache License, Version 2.0». Permissiva, nessun
obbligo oltre all'avviso. **Non serve nessun parere.**

**`gsap@3.15.0` e `@gsap/react@2.1.2` — gratuite anche per uso commerciale, e
il nostro uso non è fra quelli vietati.** La «Standard "No Charge" GSAP
License» (data di efficacia 30 aprile 2025, ultima modifica 30 maggio 2025,
concessa da Webflow) autorizza «the implementation and/or use of GSAP Products
on any website, web application, or digital interface by any person or entity».
La pagina dei prezzi dichiara: «GSAP is now 100% free for all users, thanks to
Webflow's support», plugin un tempo a pagamento compresi.

L'**unico** uso vietato è definito così: «any implementation and/or use of GSAP
Products in tools that allow users to build visual animations without code that
encourages, induces, or materially assists in creating a solution that competes
with Webflow's visual animation building capabilities». Edilizia in Cloud è un
gestionale per imprese edili: non è uno strumento per costruire animazioni senza
codice, e non compete con Webflow. **L'uso è dentro la licenza.**

Resta **una domanda per il consulente**, e non è un difetto del software: le
pagine di licenza GSAP **non dicono nulla sulla cedibilità** della licenza a
un'altra persona giuridica, e il § IV precisa che la licenza «does not transfer
any ownership rights in GSAP Products to you». Poiché la licenza è concessa a
chiunque — «any person or entity» — e gratuitamente, la società conferitaria la
riceve a sua volta per il solo fatto di usare la libreria: non c'è un contratto
da cedere. Va però messo per iscritto nella relazione, perché è una libreria
proprietaria dentro un bene conferito.

### Risolte scegliendo il ramo della doppia licenza

Tre dipendenze sono a doppia licenza: chi le usa scegli quale applicare, e la
scelta va solo dichiarata. È già fatta in `THIRD_PARTY_NOTICES.md`.

| Componente | Doppia licenza | Ramo scelto | Perché |
|---|---|---|---|
| `jszip@3.10.1` | MIT **oppure** GPL-3.0-or-later | **MIT** | evita ogni obbligo di pubblicazione |
| `dompurify@3.4.17` | MPL-2.0 **oppure** Apache-2.0 | **Apache-2.0** | evita il copyleft per-file della MPL |
| `ibantools@4.5.4` | MIT **oppure** MPL-2.0 | **MIT** | come sopra |
| `rgbcolor@1.0.1` (indiretta) | MIT **oppure** «SEE LICENSE IN FEEL-FREE.md» | **MIT** | ramo esplicito |

### L'unico obbligo vero, e come è assolto

**`heic-to@1.6.7` — LGPL-3.0.** Converte le foto HEIC degli iPhone
(`src/lib/files/convertiHeic.ts`). È l'unica licenza del progetto che impone
qualcosa a chi distribuisce il software.

L'obbligo della LGPL è che l'utente finale possa **sostituire** la libreria con
una propria versione. Nel progetto la condizione è soddisfatta nel modo più
pulito possibile: la libreria **non è compilata dentro il bundle**
dell'applicazione. È copiata, non modificata, in
`public/vendor/heic-to-1.6.7/` e caricata a runtime come worker separato
(`${BASE_URL}vendor/heic-to-1.6.7/worker.js`). Chiunque può sostituire quel
file con un'altra copia della stessa libreria senza ricompilare niente. Nella
cartella ci sono il `LICENSE` originale e un `NOTICE.md`.

Due note oneste:
- la licenza dichiarata da npm è `LGPL-3.0` perché il pacchetto **incorpora
  libheif 1.23.7**, che è LGPL. È da lì che viene l'obbligo;
- il `NOTICE.md` della copia nel repository diceva «MIT license retained», che
  è **sbagliato**. Corretto nello stesso commit di questo documento: una
  dichiarazione di licenza falsa in un pacchetto consegnato al perito è peggio
  dell'obbligo che nasconde.

**`@img/sharp-libvips-darwin-arm64@1.3.4` — LGPL-3.0-or-later, e non viene
distribuita.** È il binario di `libvips` che `sharp` usa per le immagini.
`sharp` è una dipendenza **di sviluppo**: gira sulla macchina di sviluppo per
preparare le immagini, non finisce né nel browser né nel backend. Un
componente non distribuito non fa nascere obblighi di distribuzione.

### Le due «etiche», e perché non limitano l'uso commerciale

**`react-leaflet@5.0.0` e `@react-leaflet/core@3.0.0` — Hippocratic-2.1.**
Letta riga per riga, la licenza concede «free of charge … to any person or
entity … to do everything with the Software that would otherwise infringe» il
copyright del concedente. **Non c'è nessuna restrizione sull'uso commerciale,
né sul tipo di cliente, né un obbligo di pubblicare il sorgente.** I vincoli
sono tre:

1. **attribuzione**: chi riceve una copia del software deve ricevere anche la
   licenza e l'avviso di copyright (assolto da `THIRD_PARTY_NOTICES.md`);
2. **rispetto dei diritti umani**: il software non va usato per attività che
   violino le «Human Rights Laws»; una mappa dentro un gestionale edile non ha
   modo di toccare quella clausola;
3. **arbitrato** secondo le Hague Rules per le controversie su quella clausola,
   con la facoltà del licenziatario di non partecipare — al prezzo della
   cessazione della licenza.

Il punto per il perito è che la Hippocratic **non è riconosciuta come licenza
open source dall'OSI**, e una società che acquisisce il bene si trova con una
clausola risolutiva potestativa in capo a un terzo. Il rischio pratico è
nullo; la decisione se sostituire la libreria (esiste l'alternativa diretta:
usare `leaflet`, BSD-2-Clause, senza il wrapper React) è del consulente. Lo
sforzo di sostituzione è contenuto: la libreria è usata solo nelle viste di
mappa.

### Le minori, per completezza

| Componente | Licenza | Perché non è un problema |
|---|---|---|
| `caniuse-lite` (2 versioni) | CC-BY-4.0 | tabella dati dei browser, usata **in compilazione** da autoprefixer; non finisce nel prodotto. Attribuzione già nei notices |
| `junit:junit@4.13.2` | EPL-1.0 | dipendenza **di test** dell'app Android (`android/app/build.gradle`, `testImplementation`): non entra nell'APK |
| `buffers@0.1.1` | nessuna licenza dichiarata | indiretta, catena `binary` → `buffers`, dipendenza di sviluppo. Pacchetto del 2011 senza campo `license`. Non distribuito. Se il consulente vuole azzerare il dubbio, si rimuove la catena che lo porta |
| 15 font | OFL-1.1 | la OFL vieta di **vendere i font da soli**, non di usarli in un prodotto. Nessuno vende i font |

## 4. Contenuti non-codice: l'inventario

Il documento 03 segnalava: «Non sono state esaminate le librerie incluse come
file nelle cartelle del repository (ad esempio font, modelli 3D, immagini di
riferimento, moduli WebAssembly)». Eccole.

| Cartella | File | Peso | Provenienza e diritti |
|---|---|---|---|
| `public/planimetrie/modelli/` | 119 | 32 MB | **documentata in `LICENZE.md`**: arredi Poly Haven (CC0 1.0) e Kenney (CC0), 81 file con prefisso `kenney-`. Alcuni file hanno anche un `.provenienza.json` singolo |
| `public/render-references/` | 1.110 | 52 MB | **documentata in `CREDITS.md`**: Wikimedia Commons e Poly Haven, con titolo originale, autore e licenza riga per riga (CC0, CC BY, CC BY-SA, pubblico dominio). Le CC BY-SA richiedono proprio quella tabella |
| `public/fonts/` | 26 | 5,4 MB | OFL-1.1, nel SBOM come 15 componenti `font` |
| `public/pdfjs-wasm/` | 4 moduli | — | moduli WebAssembly di **pdf.js**, Apache-2.0, stessa licenza del pacchetto `pdfjs-dist` già inventariato |
| `public/vendor/heic-to-1.6.7/` | 4 | — | LGPL-3.0, vedi § 3 |
| `public/module-art/` | 232 | 77 MB | **immagini generate dal progetto stesso** con i generatori di immagini, secondo i prompt in `docs/prompt-immagini-modelli.md` e `docs/immagini-master-prompt.md` |
| `public/module-detail/` | 160 | 49 MB | come sopra |
| `public/module-thumbs/` | 125 | 8,6 MB | miniature derivate dalle copertine di `module-art` |
| `public/cover-stock/` | 111 | 41 MB | come `module-art` |
| `public/templates/` | 666 | 58 MB | grafica dei modelli di documento, generata dal progetto |
| `public/pdf-stock/` | 182 | 23 MB | grafica di repertorio dei PDF; due cartelle hanno un `*-provenienza.json` |
| `public/blog/` | 301 | 23 MB | copertine e illustrazioni degli articoli, generate dal progetto |
| `public/images/`, `public/operational/` | 83 | 12 MB | grafica dell'interfaccia, prodotta dal progetto |

**Il punto che il consulente deve vedere.** Le immagini di repertorio — circa
1.800 file fra `module-art`, `module-detail`, `module-thumbs`, `cover-stock`,
`templates`, `pdf-stock`, `blog`, `images` — **non vengono da banche immagini
di terzi: sono state generate con i generatori di immagini AI del progetto**, a
partire dai prompt scritti dal conferente e conservati nel repository
(`docs/prompt-immagini-modelli.md`, `docs/immagini-master-prompt.md`,
`docs/immagini-da-creare.md`). Quindi:

- **non c'è un diritto d'autore di terzi da acquisire** su quelle immagini;
- la domanda sulla loro titolarità è **la stessa** già affrontata per il codice
  in `titolarita-output-strumenti-ai.md`: i termini d'uso dei fornitori
  attribuiscono all'utente i diritti sull'output;
- le uniche immagini di provenienza esterna sono quelle di
  `public/render-references/` (riferimenti visivi per il modello, da Wikimedia
  Commons) e i modelli 3D (Poly Haven e Kenney, CC0): **tutte con licenza
  libera e tutte già attribuite nei due file di crediti**.

Per i due file di crediti vale una raccomandazione: l'attribuzione richiesta
dalle CC BY-SA deve restare **nel software distribuito**, non solo nel
repository. Oggi i file `CREDITS.md` e `LICENZE.md` stanno sotto `public/`,
quindi sono serviti dall'applicazione e raggiungibili da URL. La condizione è
soddisfatta.

## 5. Le cartelle satellite

Il documento 03 segnalava anche i «servizi in cartelle satellite con propri
file di dipendenze». Sono sette, e le loro dipendenze sono già nel SBOM:

| Cartella | Dipendenze dichiarate | Che cos'è |
|---|---|---|
| `scraper-worker/` | 6 | raccolta dati per il lead scraper |
| `services/gare-appalti/` | 4 | servizio delle gare d'appalto |
| `services/smts/` | 0 | gateway di messaggistica |
| `services/planimetria-motore/cloudflare/` | 2 | motore delle planimetrie |
| `tools/local-build/` | 1 | strumento di compilazione locale |
| `scripts/commercial-native/` | 2 | script dell'app nativa |
| `dev/fotovoltaico-locale/dependencies/` | 1 | ambiente di prova del fotovoltaico |

Sedici dipendenze in tutto, tutte permissive.

## 6. Servizi esterni: non sono parte del bene

Il documento 03 chiede, per ciascun servizio, «titolare dell'account, piano e
cedibilità dell'account alla società». L'elenco lo ricava il repository dai
nomi delle variabili d'ambiente delle funzioni di backend (i **valori** non
stanno nel repository: stanno nel Vault e nelle variabili delle funzioni).
Le tre colonne a destra le può compilare solo il titolare.

| Servizio | A che serve | Intestatario | Piano | Cedibile |
|---|---|---|---|---|
| Supabase | database, autenticazione, archivio file, funzioni | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Cloudflare | hosting del sito, CDN, Pages | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Stripe | incassi degli abbonamenti | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Anthropic (Claude) | AI del prodotto | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| OpenRouter | instradamento dei modelli AI | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| OpenAI | AI del prodotto, immagini | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Google (Gemini, Maps, Solar, Geocoding, Gmail, OAuth, Ads) | AI, mappe, calendario, posta, pubblicità | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Cohere | riordino dei risultati di ricerca | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Replicate | modelli di immagine | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| ElevenLabs, Fish Audio | voce | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Telnyx | telefonia e SMS | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Brevo | SMS | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Resend | posta transazionale e marketing | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Meta (WhatsApp Cloud API, Instagram, CAPI) | messaggistica e pubblicità | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Fatture in Cloud | fatturazione elettronica | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Aruba | invio allo SDI | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Distyra, GoCardless, Salt Edge | conti bancari e incassi | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Sentry | errori | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| PostHog | analisi d'uso | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| Fly.io | servizi satellite | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |
| HERE | percorsi stradali | ⟨…⟩ | ⟨…⟩ | ⟨…⟩ |

Nessuno di questi è parte del bene conferito: sono contratti di fornitura, che
la società conferitaria sottoscrive a proprio nome o riceve per cessione del
contratto. Il software funziona con le chiavi di chi lo gestisce: cambiare
intestatario non tocca il codice.

## 7. Conclusione, in una riga

**Nessuna dipendenza, fra 1.285, impedisce o limita il conferimento del
software a una società e il suo uso commerciale.** Un solo obbligo vero
(`heic-to`, LGPL) ed è già assolto nel modo giusto; due licenze non standard
(`react-leaflet`) senza vincoli commerciali e sostituibili se il consulente lo
preferisce; una libreria proprietaria gratuita (`gsap`) il cui unico divieto
riguarda un prodotto che non è questo. Le quattro verifiche che il documento 06
chiedeva — GSAP, heic-to, react-leaflet, posthog-js — sono fatte: una è
risultata permissiva, una è in regola, una è senza vincoli d'uso, una è dentro
la licenza.

## 8. Come si rifanno queste misure

```bash
# l'elenco completo
node scripts/genera-sbom.mjs    # npm; rigenera docs/sbom.json
node scripts/sbom-non-npm.mjs   # Deno, Maven, Swift, font, copie a mano

# le licenze di tutto l'albero, per licenza
python3 - <<'EOF'
import json, collections
c = json.load(open('docs/sbom.json'))['components']
def lic(x):
    out = []
    for l in x.get('licenses') or []:
        if 'license' in l: out.append(l['license'].get('id') or l['license'].get('name'))
        elif 'expression' in l: out.append(l['expression'])
    return ' / '.join(out) if out else 'NON DICHIARATA'
for k, v in collections.Counter(lic(x) for x in c).most_common():
    print(f"{v:5d}  {k}")
EOF

# il testo vero di una licenza, che è l'unica fonte che conta
cat node_modules/<pacchetto>/LICENSE
```
