# Telefoni, pieghevoli e tablet: cosa si controlla e come

L'app è una sola e si adatta alla larghezza: non ci sono correzioni per singolo modello.

## Cosa gira da solo a ogni richiesta

`scripts/qa-telefoni-browser.mjs` (in CI: «Every page on every screen width») apre **ogni pagina** dell'app
compilata su 19 misure, da 280 a 1280 punti, in piedi e di lato, con i motori di Chrome (Android, Edge),
Safari (iPhone, iPad) e Firefox. Le pagine si ricavano dai file delle rotte: una pagina nuova entra da sola.

Il controllo diventa rosso se, a una misura qualunque, una pagina scorre di lato, un comando finisce fuori
dallo schermo, la pagina va in errore o resta bianca, un comando non ha un nome per il lettore di schermo.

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
