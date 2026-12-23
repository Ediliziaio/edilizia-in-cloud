# Stile dell'area azienda (dal 22/12/2026)

Riferimento visivo: Centralino e Agenti AI. La base sta in `src/styles/area-azienda.css` (classe `eic-azienda`
sul body, messa da CompanyLayout) e vale da sola per colori, schede, pulsanti e riquadri.

**Colori.** Solo blu e arancione del marchio, che cambiano con la personalizzazione dell'azienda.
Mai colori fissi (#…) per blu e arancione: si usano le classi Tailwind (`blue-*`, `sky-*`, `orange-*`,
già legate al marchio), `text-[color:var(--blu)]`, `text-primary`, nei grafici `hsl(var(--chart-1))`.
Verde = riuscito/attivo, rosso = errore/scaduto, giallo = avviso. Uno zero o un numero normale non è
verde né rosso. Un colore scelto dall'utente o di categoria usa la famiglia fissa `tinta-*`.

**Pulsanti.** Un solo pulsante arancione pieno per blocco: l'azione principale (`<Button>` o `variant="brand"`).
Gli altri `outline`/`ghost`. Azioni ripetute su ogni riga: `outline`. Filtro o vista scelta: `variant="scelta"`
(arancione chiaro), o per i <button> semplici `border-orange-200 bg-orange-50 text-orange-700`; mai nero o blu pieno.

**Schede di pagina.** `<TabsList>` senza classi di aspetto proprie: niente `bg-*`, `border-b`, `rounded-*`,
`data-[state=active]:*`. Le barre fatte a mano (link o bottoni) hanno lo stesso aspetto: contenitore bianco
bordato `rounded-xl p-1`, voce attiva arancione chiaro con testo blu.

**Numeri.** `ContenutoNumero` (`components/ui/riquadro-numero.tsx`) dentro un contenitore `eic-numero`
(`data-colore="arancio"` solo per ciò che chiede attenzione). Niente bordi colorati a sinistra, sfumature, ombre.
Riepiloghi: contenitore `eic-riepilogo` (chiaro) al posto dei blocchi blu scuro con scritte bianche; dentro,
testi `text-foreground` / `text-muted-foreground`, cifre `text-[color:var(--blu)]`, riquadri interni
`border bg-slate-50/70 dark:bg-white/5`.

**Pannelli.** Bianchi, bordo sottile, `rounded-xl`, niente ombre e niente riquadri dentro riquadri inutili.
**Telefono.** Denso, pochi pulsanti, niente esporta/importa. Si controlla anche a 390px e nel tema scuro.
**Tema scuro.** `src/styles/area-azienda-scuro.css` dà da solo il tono scuro alle classi scritte per il chiaro
(`bg-white`, `bg-slate-50`, `text-amber-900`, `hover:bg-orange-50`…): `dark:` serve solo per eccezioni e colori `#…`.
Ciò che deve restare un foglio bianco (anteprime di documenti, email, PDF) prende la classe `foglio-bianco`.
Mai `light-dark()`: l'app usa la classe `.dark`, quella funzione non la vede.

**Pagine «vetro» (dal 23/12/2026).** Centralino, Agenti AI, Automazioni, Email Marketing, SMS, WhatsApp e WhatsApp
QR Code. Il contenitore della pagina ha la classe `eic-workspace` (regole in `components/ui/fish-agent-pipeline.css`):
fondo chiaro, sui bordi un filo di luce arancione → blu del marchio che si accende vicino al mouse. Sfocatura solo
sulla barra delle schede. Niente ombre, macchie di colore dietro, fondo più scuro o forme più ovali.
- Intestazione: `<header>` con `eic-workspace-icon eic-icona-pagina` e `<h1 className="text-xl font-bold …">`, poi la
  barra `WorkspaceTabs` dentro `eic-barra-fissa`. Titolo e schede stanno alla stessa altezza in tutte le pagine.
- **Il titolo non si anima:** cambiando pagina compare fermo. `eic-motion-enter` solo per ciò che si apre dentro la pagina.
- **Le icone non cambiano colore al passaggio del mouse:** reagisce solo il filo del bordo.
- Elenco vuoto: icona `eic-icona-vuoto`, una frase, al massimo un pulsante.
- WhatsApp: logo verde `WhatsAppSegno` (`components/integrations/brand-logos.tsx`) nel menu e nell'intestazione.
  Il canale a QR si chiama «WhatsApp QR Code», non più «WhatsApp Locale» (indirizzo e codice restano `whatsapp-locale`).


**Commesse (23/12/2026).** La barra delle nove schede è la stessa delle pagine «vetro» (`WorkspaceTabs` dentro
`eic-workspace`, solo attorno alla barra): `eic-barra-piena` la stringe secondo lo spazio, così resta su una riga da
1024 px in su. Il riepilogo sono due pannelli bianchi staccati, numeri e grafico, col filo di luce; dentro, i numeri
stanno in `.riquadro-riepilogo` (`area-azienda.css`): fondo appena tinto del blu del marchio, senza bordo, cifra blu in
grassetto, icona arancione in un tassello bianco. Le misure dei caratteri sono quelle di prima e non si toccano.

**Schema unico delle schede di Commesse (23/12/2026).** Sempre tre righe, sempre nello stesso ordine e alla stessa altezza:
1. titolo con icona, eventuali sotto-sezioni accanto; a destra pulsanti secondari, «…» e un solo pulsante arancione;
2. numeri su una riga (`OperationalSummary fascia`), con il periodo in fondo a destra (`destra`);
3. `BarraElenco`: ricerca e filtri a sinistra; a destra colonne e, per ultimo, il selettore delle viste (`VisteElenco`,
   `OperationalViewSwitch`). Il selettore è l'ultimo apposta: quando le colonne spariscono resta sotto il mouse.
Niente righe per una sola icona o una sola scritta. Cifre arancioni solo se c'è da intervenire (mai sullo zero).

**Pagina della singola commessa (23/12/2026).** Le azioni e la completezza (`CompletaConSilvio`, pulsante con anello, i
dettagli si aprono al clic) stanno nella testata accanto a «Modifica», non in righe proprie. I numeri stanno in
`PannelloNumeri` + `RiquadroNumero`: bordo sottile della stessa tinta, filo arancione → blu solo sul pannello, bordo
arancio chiaro al passaggio del mouse. L'anello compare solo quando c'è una parte di un totale: mai vuoto.
Stato, lavorazioni, date e prossima attività sono una striscia bassa (`.striscia-commessa`), non riquadri.
La pagina non ha un fondo suo: niente `bg-…` sul contenitore né sulla testata, e niente margini laterali in più (li dà
già `<main>`), altrimenti si vede un quadrato attorno al contenuto. Le barre che restano ferme usano `.commessa-fascia-ferma`.

**Pagina della commessa, ordine e dati mancanti (23/12/2026).** Dall'alto: testata, barra delle schede, numeri, striscia,
contenuto. La barra sta sopra i numeri apposta: fuori dalla Panoramica i numeri sono una riga sola (`suUnaRiga`, si apre
con «Espandi» e resta aperta cambiando scheda), e con la barra sotto ogni cambio di scheda la farebbe saltare.
- I tre elementi in alto hanno ognuno un aspetto suo, altrimenti sembrano la stessa cosa: schede = barra di vetro;
  numeri = pannello azzurro (`--vetro` tinto in `.numeri-ridotti`); striscia = testo senza riquadro, vicina ai numeri.
- I numeri ridotti sono due righe, previsto sopra e reale sotto, con le cifre incolonnate. La percentuale accanto
  (`quotaRidotta`, da 1280 px) riguarda la cifra che si legge: per i costi sono i registrati sul previsto, senza ordini aperti.
- I nomi delle schede sono interi da 768 px in su; quelli corti solo da telefono.
- Le due barre ferme (aree e viste interne, `OrderWorkspaceNav`) usano lo stesso vetro delle altre pagine con
  `.eic-barra-vetro`. La sfocatura della fascia dietro sta in `::before`: messa sul contenitore spegne quella della barra.
  La barra interna è a `z-index: 15`, sopra le testate ferme dei riquadri (z-10).
- L'anello del focus sulle schede è di 1 px: Chrome lo mostra anche dopo un clic, appena si tocca un tasto.
- La Panoramica, sotto la striscia, ha due riquadri affiancati da 1024 px e poi i documenti. A sinistra «Da fare»
  (`LinkedAppointments`): avvisi (`AvvisoCommessa` + `VoceAvviso`), appuntamenti e in fondo «Prima di partire», in un elenco
  solo. Sotto, le note interne, che riempiono la colonna. A destra «Dati della commessa»: una `RigaScheda` per dato
  (nome, dato, azione), non un riquadro per dato. Un avviso nuovo va in `prima`, un dato nuovo è un'altra `RigaScheda`.
- Una voce da fare: tessera con l'icona (o il giorno), cosa fare in grassetto, una riga piccola di contesto, l'azione
  scritta in blu. Si tocca tutta la riga. Mai fondi gialli e mai righe larghe quanto la pagina: provati e rifiutati.
- Una percentuale ha un valore solo: «Costi registrati» dice la quota spesa sul previsto, uguale nell'anello e nella
  scritta, e gli ordini aperti stanno a parte in testata.
- Un dato che manca non è «—» né «0,00 €»: è una frase. Arancione in grassetto (`DA_FARE`) solo se chi guarda può
  sistemarlo e il clic lo porta lì; altrimenti grigia. «—» resta per ciò che sta caricando o non si è letto.
- Un pulsante spento dice il motivo al clic e, se si può, offre il rimedio (`contattaRimedio`, `invoiceRimedio`).
- Il ritardo («In ritardo di N giorni») usa `ritardoLavori`, la stessa regola della pipeline.
- I riquadri della Panoramica stanno in `.riquadri-commessa`: stessi bordi, rientri, icona arancione e altezza dei
  pulsanti. Un riquadro nuovo prende `riquadro-commessa` (`riquadro-largo` se va a tutta larghezza) e non aggiunge barre
  colorate; prima però vale la pena chiedersi se basta una riga in uno dei due che ci sono.

## Cambiare scheda, testate e finestre (23/12/2026)

- **Cambiando scheda o sotto-scheda la pagina sta ferma:** niente dissolvenza, niente scorrimento. Solo se l'inizio del
  contenuto è già coperto dalle barre ferme si riparte subito sotto, di colpo (`ripartiSottoLaBarra`), e una scheda più
  corta non fa risalire la pagina (`useAltezzaFerma`). Attenzione: `html` ha `scroll-behavior: smooth`, quindi per un
  salto secco serve `behavior: "instant"`, non `"auto"`.
- **Un segnaposto è alto quanto ciò che sostituisce,** e un dato già letto non sparisce mentre lo si rilegge in sottofondo.
- **Una riga sola per titolo e azioni:** a sinistra titolo e cosa manca, a destra i pulsanti, il principale per ultimo e
  gli strumenti occasionali in «⋯». Mai un pulsante che apre una scheda già presente nella barra lì sopra.
- **«Cosa manca» è una parola da toccare** (`CLASSE_AVVISO_IN_RIGA`), senza fondo colorato e senza riga propria.
- **«Seleziona tutto» sta in testa alla colonna delle caselle;** da telefono, senza testata, resta scritto nella barra.
- **La linea sotto la striscia di stato** (2px, arancio → blu) divide «com'è messa la commessa» dal lavoro. Nella barra
  delle sotto-schede il pezzo di bordo sotto la voce aperta è più grosso (3px, arancione).
- **Finestre di creazione:** niente «Es.» scritti grandi nel titolo, niente margini vuoti ai lati; i campi che servono
  quasi sempre si vedono subito, l'area dell'azienda sta accanto alla persona.

## Le schede di una commessa: uno schema solo (23/12/2026)

Prima ogni sotto-scheda aveva la sua testata: titoli da 15, 16, 18 e 24 punti, pulsanti alti 28, 36 o 40, filtri di quattro
forme, avvisi gialli. Ora Cantiere, Materiali, Costi ed Economia usano i pezzi di `components/orders/SezioneCommessa.tsx`:

1. **`TestataSezione`** — icona arancione, titolo da 15 in grassetto, conteggio, cosa manca (parole da toccare con
   `CLASSE_AVVISO_IN_RIGA`) e a destra i pulsanti da 36, il principale per ultimo. `RiquadroCommessa` la mette da sé;
   `vista` (o `dettoSopra`) dice che è il riquadro principale: da telefono il titolo resta solo per chi ascolta.
2. **`NumeriSezione`** — una striscia sola. Blu; arancione (`daFare`) se c'è da fare; rosso (`urgente`) se è scaduto o perso.
3. **Ricerca, filtri, strumenti**, in quest'ordine: `CercaSezione`, `FiltriSezione` (con `modi` è la scelta fra due viste),
   poi «Colonne». Un filtro che conta zero non si mostra; «Tutti» sì.
4. **Elenco**, oppure una riga sola tratteggiata (`EmptyRow` / `.commessa-empty`) con cosa fare: mai un riquadro alto e vuoto.

La frase che spiega la vista sta sotto al titolo, non accanto alle schede: la passa `OrderViewTransition` (`descrizione`) e
la testata la scrive solo se non ha già un `sotto`. I pulsanti hanno tutti carattere da 14 e peso 500, anche quelli solo
icona (con il bordo); se non stanno accanto al titolo vanno a capo a sinistra. Il titolo sta sempre alla stessa altezza:
35 pixel sotto la barra delle schede, a 768 come a 1440.

Una vista nuova parte da questi pezzi e non aggiunge classi di aspetto. Niente fondi gialli né viola, neanche per
l'intelligenza artificiale. Un totale già scritto nella barra non si ripete in fondo all'elenco.
