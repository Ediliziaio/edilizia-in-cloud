# Telefoni, pieghevoli e tablet: cosa si controlla e come

L'app è una sola e si adatta alla larghezza: non ci sono correzioni per singolo modello.

## Cosa gira da solo a ogni richiesta

`scripts/qa-telefoni-browser.mjs` (in CI: «Every page on every screen width») apre **ogni pagina** dell'app
compilata su 19 misure, da 280 a 1280 punti, in piedi e di lato, con i motori di Chrome (Android, Edge),
Safari (iPhone, iPad) e Firefox. Le pagine si ricavano dai file delle rotte: una pagina nuova entra da sola.

Il controllo diventa rosso se, a una misura qualunque, una pagina scorre di lato, un comando finisce fuori
dallo schermo, la pagina va in errore o resta bianca, un comando non ha un nome per il lettore di schermo. A 390
punti si ripete col testo al 200%. Con `--axe=<percorso di axe.min.js>` raccoglie anche le regole WCAG 2.2 AA.

```bash
npm run build:bundle
node scripts/qa-telefoni-browser.mjs dist work/telefoni-browser --pagine=/azienda/ordini --foto
```

I dati sono finti e vuoti e nessuna richiesta esce dalla macchina: si prova la forma delle pagine.

## Cosa NON dimostra

- **Non è un telefono vero.** Sono browser emulati: tastiera, fotocamera, notifiche, condivisione, gesti di
  sistema, memoria e batteria si provano solo con il dispositivo in mano. Nessun modello va dichiarato
  «provato» in base a questo controllo.
- I testi lunghi e gli importi veri allargano le pagine: elenchi pieni e permessi si provano sul laboratorio.

## Le regole comuni da rispettare

- **Altezze.** Si scrivono in `vh` come sempre: la compilazione (`scripts/altezzeDelTelefono.mjs`) aggiunge la
  misura dello spazio che resta davvero con le barre del browser aperte. Chi scrive lo stile in linea usa `dvh`.
- **Comandi al passaggio del mouse.** `opacity-0 group-hover:opacity-100` sugli schermi senza mouse si vede
  sempre (`src/index.css`). Un comando che sul telefono si apre in un altro modo porta `pointer-events-none`.
- **Menu, riquadri e conferme** non superano mai lo schermo e scorrono dentro di sé (componenti in
  `src/components/ui`). Niente pannelli che salgono dal basso.
- **Righe di contenuto flessibili:** `min-w-0` sul testo che deve accorciarsi. `overflow-hidden` messo per
  nascondere una pagina troppo larga nasconde anche i comandi: si corregge la causa.
- **Nomi per il lettore di schermo.** Un pulsante con la sola icona, o con il testo nascosto sul telefono
  (`hidden sm:inline`), porta `aria-label`. Interruttori, spunte, scelte e menu a tendina prendono da soli la
  scritta accanto (`src/lib/accessibilita/nomeDalTesto.ts`); se nel riquadro ce n'è più d'uno, il nome va scritto.
- **Griglie.** Una griglia che diventa a colonne solo sul computer parte da `grid-cols-1`: senza, la colonna si
  allarga col contenuto e la pagina scorre di lato.
- **Tornare indietro** senza una pagina prima (collegamento da una notifica): `haPaginaPrima()` e una pagina certa.

## Stato della pagina quando cambia la forma dello schermo

- Girare il telefono, aprire un pieghevole o dividere lo schermo può far passare una pagina dalla versione da telefono a
  quella da computer. Il contenuto deve restare nello stesso punto dell'albero React (stessa `key`), altrimenti il modulo
  si rifà da capo e si perde ciò che si stava scrivendo. Lo controlla `src/test/ui/rotazioneNonPerdeIlTesto.test.tsx`.
- `AdminLayout` dal 01/01/2027 ha un albero solo, come `SettingsLayout`: `<main>` e `<Outlet>` restano allo stesso posto sopra e sotto i 768 px.
- Con i caratteri ingranditi del browser `html` prende `data-testo-grande`: le scritte dei pulsanti vanno a capo.
- Nell'app Android, mentre si scrive con la tastiera aperta, `html` prende `data-tastiera` e la barra in basso si toglie.

## Stato al 1° gennaio 2027

Controllo automatico in emulazione: 582 pagine, 19 larghezze (280–1280 px), testo al 100% e al 200%.
Le correzioni sono nei componenti comuni, non per modello. Nessun telefono fisico è stato provato.

Limiti noti:
- circa 80 pagine, quasi tutte pubbliche, hanno animazioni e non si fermano entro 15 secondi: vengono misurate lo stesso;
- testo bianco sull'arancio del marchio sotto il rapporto di contrasto AA;
- la prima volta in assoluto che si apre il rapportino la pagina si sposta quando arriva l'avviso della posizione (CLS 0,19 in
  laboratorio); dalle volte dopo il posto è già tenuto (`lib/mobile/postoRicordato.ts`).
