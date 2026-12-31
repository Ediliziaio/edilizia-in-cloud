# Stile dell'area azienda (dal 22/12/2026)

Riferimento visivo: Centralino e Agenti AI. La base sta in `src/styles/area-azienda.css` (classe `eic-azienda`
sul body, messa da CompanyLayout) e vale da sola per colori, schede, pulsanti e riquadri.

**Colori.** Solo blu e arancione del marchio, che cambiano con la personalizzazione dell'azienda.
Mai colori fissi (#…) per blu e arancione: si usano le classi Tailwind (`blue-*`, `sky-*`, `orange-*`,
vedi sotto quando seguono il marchio), `text-[color:var(--blu)]`, `text-primary`, nei grafici `hsl(var(--chart-1))`.
Verde = riuscito/attivo, rosso = errore/scaduto, arancio = avviso (mai giallo). Uno zero o un numero normale non è
verde né rosso. Un colore scelto dall'utente o di categoria usa la famiglia fissa `tinta-*`.

**Marchio e avvisi (25/12/2026).** `orange-*`, `blue-*`, `sky-*`, `indigo-*` sono colori fissi: un avviso resta arancio con
qualunque marchio. Il colore dell'azienda lo prendono solo gli elementi elencati in `src/styles/marchio.css`: ciò che si tocca,
ciò che è scelto, icone e titoletti. Un caso che la regola non riconosce si segna a mano: `segno-avviso` (un avviso che si
clicca, resta arancio) o `segno-marchio` (il giorno di oggi, il passo a cui sei). `eic-orange` è sempre marchio, `allerta-*` mai.
Grafici e cerchi hanno colori fissi. Il logo si mostra con `LogoAzienda`. Lo controlla `marchioENonAvvisi.test.ts`.

**Pulsanti.** Un solo pulsante arancione pieno per blocco: l'azione principale (`<Button>` o `variant="brand"`).
Gli altri `outline`/`ghost`. Azioni ripetute su ogni riga: `outline`. Filtro o vista scelta: `variant="scelta"`
(arancione chiaro), o per i <button> semplici `border-orange-200 bg-orange-50 text-orange-700`; mai nero o blu pieno.

**Schede di pagina.** `<TabsList>` senza classi di aspetto proprie: niente `bg-*`, `border-b`, `rounded-*`,
`data-[state=active]:*`. Le barre fatte a mano (link o bottoni) hanno lo stesso aspetto: contenitore bianco
bordato `rounded-xl p-1`, voce attiva arancione chiaro con testo blu.

**Numeri: una fascia sola (25/12/2026).** I numeri in cima a una pagina, a una scheda o a un grafico, in azienda e nel
superadmin, stanno sempre in `FasciaNumeri` con una `Dato` per voce (`components/shared/FasciaNumeri.tsx`, aspetto in
`styles/fascia-dati.css`): fondo azzurro sfumato, nome sopra e cifra sotto. È il segno di «questi sono dati»; filtri e
tabelle restano bianchi. `OperationalSummary`, `NumeriPagina`, `KpiMobili`, `NumeriSezione`, `StrisciaNumeri`, `KPIBox`
e `FiscalMetric` la usano già: si sceglie il più comodo, l'aspetto non cambia.
- **Mai una griglia di riquadri scritta nella pagina**, né fondi, bordi o misure passati alla fascia: si cambia lì, per tutti.
- **Una riga sola.** La fascia si stringe da sola secondo lo spazio del suo riquadro, non dello schermo; se il periodo a
  destra le toglie posto lo manda sotto; se ancora non basta scorre di lato, col bordo sfumato. Sotto i 560 px di riquadro
  (telefono, colonne laterali) diventa una griglia da tre o da due, senza mai una voce da sola in fondo.
- **Nome breve**; il resto in `spiega` (al passaggio del mouse), in `info` (dietro la «i») o in `nota` (riga piccola sotto).
- **Colore**: `fare` = arancio, `urgente` = rosso, solo per ciò che va guardato. Lo zero resta blu da solo. Mai verde.
- **In attesa** (`inAttesa`) la voce c'è già, senza cifra: niente si sposta. Un numero non letto è «—», mai 0.
- **Fanno eccezione**, perché sono quadri e non fasce: il riepilogo della singola commessa (bianco, uguale ridotto e
  aperto), quello dell'elenco Commesse. I numeri dei cruscotti usano la fascia comune dal 25/12/2026
  (`NumeroChiave`, `components/dashboard/PezziCruscotti.tsx`): nel riquadro resta solo la variazione sul periodo prima.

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
2. numeri su una riga (`OperationalSummary`), con il periodo in fondo a destra (`destra`);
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
  numeri = pannello bianco, uguale ridotto (`.numeri-ridotti`) e aperto; striscia = testo senza riquadro, vicina ai numeri.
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
   `CLASSE_AVVISO_IN_RIGA`) e a destra i pulsanti da 32, il principale per ultimo. `RiquadroCommessa` la mette da sé;
   `vista` (o `dettoSopra`) dice che è il riquadro principale: da telefono il titolo resta solo per chi ascolta.
2. **`NumeriSezione`** — una striscia sola. Blu; arancione (`daFare`) se c'è da fare; rosso (`urgente`) se è scaduto o perso.
3. **Ricerca, filtri, strumenti**, in quest'ordine: `CercaSezione`, `FiltriSezione` (con `modi` è la scelta fra due viste),
   poi «Colonne», in alto a destra. «Tutti/Tutte» è sempre il primo filtro e si mostra sempre; un filtro che conta zero no.
4. **Elenco**, oppure una riga sola tratteggiata (`EmptyRow` / `.commessa-empty`) con cosa fare: mai un riquadro alto e vuoto.

La frase che spiega la vista sta sotto al titolo, non accanto alle schede: la passa `OrderViewTransition` (`descrizione`) e
la testata la scrive solo se non ha già un `sotto`. I pulsanti sono alti 32, con carattere da 12 e peso 500, anche quelli solo
icona (con il bordo); se non stanno accanto al titolo vanno a capo a sinistra. Il titolo sta sempre alla stessa altezza:
35 pixel sotto la barra delle schede, a 768 come a 1440.

**Elenchi e tendine (24/12/2026).** Un elenco è una tabella (`TabellaCommessa`): ogni riga sta tutta su una riga e, se non ci
sta, si trascina di lato. Vale anche per il giornale dei lavori. Le lavorazioni non hanno più l'elenco delle fasi di fianco:
la fase si sceglie dalla tendina «Fase da vedere». Le tendine sono `OfficeSelect`, mai quella del browser; lo stato è una
`StatoPill`.

**La finestra «Organizza il lavoro» (24/12/2026).** Chi la apre deve sapere sempre tre cose: su cosa sta lavorando, cosa
manca, cosa succede se salva.
- L'indice a sinistra dice «nessuno» accanto alle fasi che non fa nessuno.
- Con più lavorazioni spuntate una riga dice «Quello che fai qui vale per 3 lavorazioni» e «Solo questa» la restringe. Le
  schede che valgono per una sola lavorazione lo dicono.
- Assegnare è in tre passi numerati (`.passo-lavoro`): chi, quando, cosa viene salvato. Si assegna solo in «Chi lavora».
- **Il pulsante che salva sta nel piede** (`AzioniLavorazioni`), sempre nello stesso punto. Se è spento, accanto c'è
  scritto il motivo («Scegli almeno una persona o una squadra»): mai un pulsante grigio e muto.
- Codice, menu e «Apri la fase» stanno in testata (`AzioniTestata`), non dentro la scheda.

Una vista nuova parte da questi pezzi e non aggiunge classi di aspetto. Niente fondi gialli né viola, neanche per
l'intelligenza artificiale. Un totale già scritto nella barra non si ripete in fondo all'elenco.

## Tutte le pagine: uno schema solo (23/12/2026)

«Voglio la stessa uniformità quando mi sposto da una pagina all'altra.» Clienti, Manodopera, Magazzino, Calendari, Firma,
Assistenza, Sicurezza, Fatturazione, Costi, Contabilità, Analisi acquisti, Previsionale, Personale, Contatti e Preventivi
usano la cornice `PaginaAzienda` (`components/shared/PaginaAzienda.tsx`). Una pagina nuova parte da lì, non da un suo `<h1>`.

1. **Testata**: icona e titolo a sinistra, sempre nello stesso punto. A destra i pulsanti secondari (`BOTTONE_SECONDARIO`),
   gli strumenti occasionali in «⋯» (`altre`) e per ultimo **un solo** arancione (`nuovo`, con `breve` per il telefono).
2. **Barra di vetro** con le schede (`schede`), solo se sono più di una. Le sotto-sezioni di una scheda (`VisteElenco`)
   stanno accanto al titolo, non in una seconda barra; da telefono sotto la barra, che così non scende e risale.
3. **Numeri**: `OperationalSummary`, titolo «Riepilogo». Da telefono `KpiMobili`: stessa fascia, a griglia.
   Un numero che si tocca filtra l'elenco; un secondo tocco torna a tutti.
4. **Filtri**: `BarraElenco`, una riga. Poi l'**elenco**.

Fra un blocco e l'altro 12px (`space-y-3`); il contenuto di una scheda è `<TabsContent className="mt-0 space-y-3">`.

| Misure | Computer (1440) | Telefono (390) |
| --- | --- | --- |
| Icona o freccia | x 249, y 98, 17px | x 12 |
| Titolo | x 284, y 94, 20px | x 48, 17px |
| Barra delle schede | y 136, alta 48 | x 12, larga 366, alta 50, 12px sotto la testata |

- **Chi comanda cosa.** Una scheda mette i suoi pulsanti in testata con `<ComandiPagina azioni altre nuovo />` e le sue
  sotto-sezioni con `<AccantoPagina>`, da qualunque profondità: la pagina non deve sapere cosa c'è dentro. Una sola
  `ComandiPagina` alla volta.
- **Da telefono** i pulsanti secondari entrano da soli nel «⋯»: vedi «Da telefono: una testata sola» in fondo.
- **«Cosa manca» sono due parole da toccare**, arancione scuro e grassetto: senza fondo giallo, senza riga propria. Il clic
  apre il dettaglio sopra la pagina, che non si sposta. Se conta «quanti» si usa `DaSistemare` (il numero apre l'elenco),
  altrimenti `AvvisoInRiga` (`components/shared`; `largo` per tabelle ed elenchi con pulsanti). Dove metterlo:
  nella riga dei numeri (`DaSistemare` prende la forma delle altre voci); se la scheda non ha numeri, accanto al titolo dentro
  `<AccantoPagina>`; se riguarda un riquadro solo, accanto al titolo di quel riquadro.
  Una finestra che si apre dal dettaglio si scrive fuori da `AvvisoInRiga`, perché il dettaglio si chiude.
- **Mai un pulsante che apre una scheda o una sotto-sezione già presente** nella barra o accanto al titolo.
- **Un dato già scritto nella riga dei numeri, o scelto in testata** (l'esercizio, il periodo), non si ripete a destra.
- **Un filtro arrivato da un'altra pagina** («solo questo mese», «solo questa fonte») è una riga piccola sotto i filtri con
  «Mostra tutti», non una fascia colorata.
- **Le spiegazioni lunghe** stanno in `OperationalHelp` («Come funziona»), non in un riquadro sempre aperto.
- **Gli importi nella riga dei numeri** sono arrotondati all'euro (`formatEuroRiquadro`): coi centesimi la riga si stringe o scorre.
- **Cambiando scheda la pagina sta ferma**: `PaginaAzienda` usa la stessa regola della commessa (`lib/ui/paginaFerma.ts`) e
  dentro `.eic-workspace` i pannelli non sfumano. Mentre i numeri si caricano la riga c'è già (`isLoading`), senza cifre.
- **Un numero non letto non è zero**: `—`, oppure la riga non si mostra e c'è l'errore con «Riprova».
- **Riquadri gialli**: dentro `.eic-pagina` un riquadro con `bg-amber-50`/`bg-yellow-50` diventa da solo una scheda bianca
  con il bordo sottile (`fish-agent-pipeline.css`). Non serve cambiarli uno per uno.
- **Tante schede**: `fitta` tiene la barra su una riga fra 940 e 1200px; da otto schede in su lì spariscono le icone.
- **Scuro**: `bg-white` si converte da solo, `max-sm:bg-white` no: sul telefono in scuro resterebbe un campo bianco.

## Da telefono: una testata sola (24/12/2026)

«Se cambio pagina, il bottone, quello più a destra, cambia, in alcuni casi non funziona.» Sotto i 768 px ogni pagina
dell'area azienda ha la stessa riga, disegnata da `RigaTelefono` (`components/shared/TestataTelefono.tsx`). Non si
scrive a mano: la danno `PaginaAzienda`, `TestataScheda` e `QuotePageHeader`. Una pagina nuova passa da lì.

| Pezzo | Dove sta (schermo da 390) |
| --- | --- |
| Freccia (sotto-pagine) o icona | x 12 |
| Titolo | x 48, 17 px, su una riga |
| «⋯» con tutte le secondarie | alla sinistra del principale, 40×40 |
| Azione principale, solo icona | x 338, 40×40: `nuovo` |
| Barra di vetro delle schede | x 12, larga 366, alta 50 |

- **Il principale** (`nuovo`) è «+» quando crea qualcosa; nelle schede di dettaglio è «Modifica» (matita) o l'azione del
  momento, con la sua icona. Se non c'è, il posto resta vuoto: «⋯» non si sposta. Spento, il tocco dice perché (`title`).
- **Un «Nuovo…» dentro un pannello** (Attività, Personale, Note spese, Kit) si avvolge in `NuovoInTestata`: da computer
  resta lì, da telefono sale in testata. Mai lasciarlo in mezzo alla pagina.
- **Una scheda che da telefono non si apre** (Listino, Modelli PDF: `SoloTabletDesktop`) non si offre nemmeno.
- **Le secondarie** entrano da sole nel «⋯»: `altre` (voci) e `azioni` (pulsanti veri, anche con la loro finestra).
  Mai nascoste con `max-sm:hidden` senza metterle lì.
- **La freccia** arriva da `CompanyLayout`; `indietro` serve solo se prima di uscire c'è qualcosa da salvare o confermare.
  Mai `navigate(-1)` da solo: chi apre da una notifica non ha una pagina prima (`lib/ui/indietro.ts`).
- **Le schede** che non ci stanno vanno dietro «Altro» da sole. Fra testata e barra non c'è niente: stato, codice e
  distintivi vanno sotto la barra. Una barra fatta a mano sta in `eic-barra-fissa` dentro `.eic-workspace`.
- **Elenchi**: `ElencoTelefono`, una riga compatta uguale per tutti. **Tabelle di numeri** e quelle della
  commessa (`TabellaCommessa`): restano tabelle, con tutte le colonne, e si trascinano. Mai una scheda per riga.
- **Margini**: li dà già `<main>` (12 px). Una pagina con `p-4` o `p-6` da telefono prende `max-md:p-0`, altrimenti la
  testata si sposta. Un elemento nascosto in cima con `max-md:hidden` sposta lo stesso di 12 px: si toglie dal codice.
- **Misure e caratteri** (`--tel-titolo`, `--tel-nota`…) stanno in `styles/telefono-azienda.css`, dentro `max-width: 767px`.

## Cartelle, file e visore PDF (31/12/2026)

- **Cartelle**: `CartellaVetro` in griglia, `CartellaVetroMini` negli elenchi (`components/ui/cartella-vetro.tsx`). Il colore
  lo decide il nome (`lib/documenti/tintaCartella.ts`): oro i soldi, verde certificati e sicurezza, azzurro le foto, acqua
  pratiche e schede tecniche, blu contratti e clienti. Arancione è la cartella scelta, grigia quella vuota.
- **File senza miniatura**: `FoglioFile` (`components/ui/foglio-file.tsx`), un foglio con la linguetta del tipo.
- **PDF in un pop-up**: `PdfViewer` (`components/ui/pdf-viewer.tsx`) dentro `FINESTRA_DOCUMENTO` con `TestataDocumento`
  (`components/shared/FinestraDocumento.tsx`). Mai un `<iframe>` col visore del browser. Gli editor con l'anteprima accanto
  restano su `PdfBlobLivePreviewPanel`, che segue le modifiche e le sezioni.
- **Misure**: cartelle 104×86, riquadri dei documenti bassi (anteprima 80 px, sei per riga), nome su una riga e comandi
  sopra l'anteprima. Ricerca, vista e visibilità su una riga sola.
- **QR di cantiere**: la pagina pubblica (`pages/public/DocumentiCantiere.tsx`) apre il documento dentro la pagina, mai in
  una scheda nuova (i telefoni la bloccano), e «Indietro» lo chiude. La commessa dice quanti documenti mancano dal QR.
- Il motore è il pdf.js già presente: EmbedPDF scarica PDFium da jsdelivr e la CSP (`public/_headers`) lo blocca.
