// Generato con node scripts/build-mcp-fv.mjs. Modificare le sorgenti del wizard.

// supabase/functions/_shared/fvSerieOraria.ts
var N = 8760;
var mesi = Uint8Array.from({ length: N }, (_, i) => new Date(Date.UTC(2023, 0, 1, i)).getUTCMonth());

// supabase/functions/_shared/fvSimulazioneEnergetica.ts
var mesiOre = Uint8Array.from({ length: 8760 }, (_, i) => new Date(Date.UTC(2023, 0, 1, i)).getUTCMonth());

// supabase/functions/_shared/fvMappa.ts
var rad = Math.PI / 180;

// supabase/functions/_shared/fvCopertinaIndustriale.ts
var IMMAGINE_COPERTINA_INDUSTRIALE = "/pdf-stock/fotovoltaico/industriale/capannone-copertina-v1.webp";
var IMMAGINE_COPERTINA_NOLEGGIO = "/pdf-stock/interventi/fv-locazione.jpg";
function fotoIndustrialeStandard(modello) {
  return modello === "aziendale-noleggio" ? IMMAGINE_COPERTINA_NOLEGGIO : IMMAGINE_COPERTINA_INDUSTRIALE;
}

// supabase/functions/_shared/fvPagine.ts
var FV_PDF_PAGES_META = [
  // Ordine di default in stile vendita (la "linea retta" di Belfort): prima la
  // FIDUCIA (chi siamo + garanzie) e il percorso, poi il DESIDERIO (prodotto e
  // prova), poi il VALORE (risparmio, cassa 25 anni), e SOLO dopo il PREZZO
  // (investimento + rata) e l'URGENZA. Il prezzo non si mostra mai prima del
  // valore. Questo e' lo standard; l'utente puo' sempre ri-trascinare.
  // — Atto 1: Fiducia —
  { id: "chi_siamo", label: "Chi siamo \xB7 presentazione", descrizione: "Presentazione, foto del team, punti di forza e contatti dell\u2019installatore.", obbligatoria: false, diSerie: false },
  { id: "garanzie", label: "Chi siamo e garanzie", descrizione: "Azienda, prova sociale, certificazioni e garanzie.", obbligatoria: false },
  { id: "iter", label: "Percorso cliente", descrizione: "Iter pratiche, installazione, allaccio e servizi inclusi.", obbligatoria: false },
  // — Atto 2: Desiderio (prodotto e prova) —
  // Come funziona un impianto, con due foto tecniche: prima dell'impianto del cliente.
  { id: "come_funziona", label: "Come funziona un impianto", descrizione: "Produce, converte, conserva, scambia: spiegato con due foto tecniche.", obbligatoria: false },
  { id: "anteprima", label: "Anteprima impianto", descrizione: "Vista tetto, layout pannelli e fonte dati.", obbligatoria: false },
  // Il piano di posa disegnato nel preventivo (editor in Fase 5): esce solo se è stato disegnato.
  { id: "piano_tetto", label: "Piano di posa sul tetto", descrizione: "I pannelli disegnati in scala sulla vista satellitare del tetto. Esce solo se il piano \xE8 stato disegnato nella Fase 5.", obbligatoria: false },
  { id: "componenti", label: "Componenti scelti", descrizione: "Prodotti reali scelti nel preventivo e arricchiti dal listino.", obbligatoria: true },
  { id: "schede_prodotti", label: "Prodotti \xB7 foto e caratteristiche", descrizione: "Foto, modelli, quantit\xE0 e caratteristiche dei prodotti della proposta, per casa e azienda.", obbligatoria: false, diSerie: false },
  { id: "monitoraggio", label: "App e monitoraggio", descrizione: "App inclusa, gratuita o a pagamento e servizi aggiuntivi. Esce solo quando il monitoraggio \xE8 attivato nel modello.", obbligatoria: false },
  { id: "macro_categorie", label: "Pagine linee prodotto", descrizione: "Pagine dedicate lette dalle macro-categorie del listino.", obbligatoria: false },
  { id: "produzione", label: "Produzione", descrizione: "Producibilita mensile, fonte dati e qualita tetto.", obbligatoria: false },
  { id: "flussi", label: "Flussi energia", descrizione: "Autoconsumo, autosufficienza e energia ceduta.", obbligatoria: false },
  { id: "giorno_sera", label: "Casa \xB7 giorno e sera", descrizione: "Funzionamento illustrato della casa, con o senza accumulo. Nessuna curva oraria inventata.", obbligatoria: false, diSerie: false },
  // — Atto 3: Valore (quanto guadagna, prima del costo) —
  { id: "risparmio", label: "Risparmio", descrizione: "Bolletta prima/dopo e risparmio mensile.", obbligatoria: false },
  { id: "costi_futuri", label: "Costi futuri", descrizione: "Scenario costo energia nei prossimi anni.", obbligatoria: false },
  { id: "cassa_25", label: "Cassa 25 anni", descrizione: "Cashflow, breakeven e valore cumulato.", obbligatoria: false },
  { id: "co2", label: "Impatto CO2", descrizione: "Beneficio ambientale in equivalenze semplici.", obbligatoria: false },
  // — Atto 4: Offerta (ora il prezzo, e sembra piccolo) —
  { id: "investimento", label: "Investimento", descrizione: "Prezzo, proposta di valore, inclusi e detrazione.", obbligatoria: true },
  { id: "ambito_offerta", label: "Inclusioni ed esclusioni", descrizione: "Attivit\xE0 incluse, escluse e verifiche da confermare, scritte nel modello.", obbligatoria: false, diSerie: false },
  { id: "azienda_sintesi", label: "Azienda \xB7 risparmio e pagamenti", descrizione: "Risparmio, formula selezionata, canoni o rate e saldo aziendale.", obbligatoria: false, diSerie: false },
  { id: "azienda_flussi", label: "Azienda \xB7 flussi negli anni", descrizione: "Grafico e tabella dei flussi di cassa aziendali.", obbligatoria: false, diSerie: false },
  { id: "azienda_scadenze", label: "Azienda \xB7 scadenze e bolletta", descrizione: "Bolletta residua e scadenze effettive del primo anno.", obbligatoria: false, diSerie: false },
  { id: "azienda_ipotesi", label: "Azienda \xB7 dati e ipotesi", descrizione: "Fonti, IVA, costi e ipotesi economiche esplicite.", obbligatoria: false, diSerie: false },
  { id: "piano_pagamento", label: "Piano economico", descrizione: "Rata, risparmio e costo netto mensile. Esce solo con un finanziamento.", obbligatoria: false },
  // Spenta di serie dal 22/09/2026. Dal 23/12/2026 usa solo i dati del preventivo; il nome
  // interno resta quello di prima perché è salvato nei modelli delle aziende.
  { id: "bollette_240", label: "Perch\xE9 farlo ora", descrizione: "Quanto spende oggi il cliente per l'energia e quanto spenderebbe negli anni, con i dati del preventivo.", obbligatoria: false, diSerie: false },
  // — Durante e dopo i lavori: rispondono ai dubbi proprio quando il cliente decide.
  // Documenti e diario richiedono una scelta esplicita nel modello.
  { id: "protezione", label: "Sicurezza sul tetto", descrizione: "Come lavorate sul tetto e proteggete la casa.", obbligatoria: false },
  { id: "controlli", label: "Controlli di qualit\xE0", descrizione: "Cosa verificate prima di mettere in servizio l'impianto.", obbligatoria: false },
  { id: "documenti", label: "Documenti consegnati", descrizione: "Conformit\xE0, pratiche, garanzie e monitoraggio consegnati al cliente.", obbligatoria: false, diSerie: false },
  { id: "diario", label: "Diario fotografico", descrizione: "Le foto dell'installazione, anche di quello che poi resta sotto i pannelli.", obbligatoria: false, diSerie: false },
  // Il voto su Google o Trustpilot (Profilo azienda), le parole dei clienti e le foto
  // degli impianti fatti (dal 22/09/2026): prima erano due riquadri nella pagina delle
  // garanzie, in testa al documento. Qui stanno con le domande, dove il cliente decide.
  { id: "recensioni", label: "Dicono di noi", descrizione: "Il voto su Google o Trustpilot, le parole dei clienti e le foto dei vostri impianti. Esce se c'\xE8 almeno uno dei tre.", obbligatoria: false },
  // — Atto 5: Chiusura —
  { id: "faq", label: "FAQ", descrizione: "Domande e risposte scritte nel modello: senza, la pagina non esce.", obbligatoria: false },
  { id: "decisione", label: "CTA e firma", descrizione: "Riepilogo offerta e contatti; dopo, le condizioni, la pagina della firma e il modulo di recesso.", obbligatoria: true }
];
var FV_PDF_PAGES_DEFAULT = FV_PDF_PAGES_META.map((page) => ({
  id: page.id,
  visible: page.diSerie !== false
}));

// supabase/functions/_shared/fvModelliAzienda.ts
var FV_MODELLI_AZIENDA = ["aziendale", "aziendale-noleggio"];
var isFvModelloAzienda = (id) => FV_MODELLI_AZIENDA.some((v) => v === id);
var FV_PAGINE_AZIENDA = {
  azienda_sintesi: { label: "Azienda \xB7 risparmio e pagamenti", occhiello: "Analisi economica aziendale", titolo: "Risparmio e modalit\xE0 di pagamento.", intro: "I risultati dell\u2019impianto e le condizioni della formula selezionata nella fase Finanza." },
  azienda_flussi: { label: "Azienda \xB7 flussi negli anni", occhiello: "Flussi nel tempo", titolo: "Il saldo, anno per anno.", intro: "Risparmi, pagamenti e altri flussi con le ipotesi della simulazione." },
  azienda_scadenze: { label: "Azienda \xB7 scadenze e bolletta", occhiello: "Scadenze di pagamento", titolo: "I primi dodici mesi.", intro: "Bolletta residua e scadenze effettive, con l\u2019avvio separato." },
  azienda_ipotesi: { label: "Azienda \xB7 dati e ipotesi", occhiello: "Dati e ipotesi", titolo: "Da cosa dipendono i numeri.", intro: "Fonti, costi, IVA e ipotesi utilizzate nel calcolo." }
};

// src/lib/moduli-vendita/fvBusinessTemplates.ts
var foto = "/pdf-stock/fotovoltaico/capannone.jpg";
var blocco = (titolo, intro, voci, immagine) => ({ titolo, intro, occhiello: "FOTOVOLTAICO PER LE IMPRESE", voci: voci.map(([titolo2, testo]) => ({ titolo: titolo2, testo, icona: "verifica" })), escluse: [], foto: immagine ? [immagine] : [], nota: immagine ? "Immagine illustrativa: non identifica il sito del cliente n\xE9 un lavoro dell\u2019installatore." : null });
function personalizzaModelloAzienda(t, id) {
  const noleggio = id === "aziendale-noleggio", ordine = ["chi_siamo", "garanzie", "come_funziona", "piano_tetto", "componenti", "schede_prodotti", "monitoraggio", "produzione", "flussi", "ambito_offerta", "investimento", "azienda_sintesi", "azienda_flussi", "azienda_scadenze", "azienda_ipotesi", "iter", "protezione", "controlli", "documenti", "recensioni", "faq", "decisione"];
  t = {
    ...structuredClone(t),
    id: `local-fotovoltaico-${id}`,
    pdf_cover_hero: noleggio ? "Noleggio dell\u2019impianto\nfotovoltaico" : "Fotovoltaico\nper la tua impresa",
    pdf_cover_eyebrow: noleggio ? "FOTOVOLTAICO AZIENDALE \xB7 NOLEGGIO OPERATIVO" : "FOTOVOLTAICO PER LE IMPRESE",
    pdf_cover_subhero: "Produzione stimata e consumi aziendali nelle ore di attivit\xE0.",
    pdf_cover_subhero_template: "",
    pdf_cover_image_url: fotoIndustrialeStandard(id),
    pdf_cover_bg_color: "#163d40",
    pdf_cover_text_color: "#ffffff",
    pdf_cover_title_size: 38,
    pdf_cover_subtitle_size: 12,
    pdf_cover_eyebrow_size: 8,
    pdf_cover_overlay_opacity: 72,
    pdf_cover_overlay_style: "gradient",
    pdf_cover_show_decoration: false,
    chi_siamo_titolo: "Un referente per l\u2019energia della tua impresa",
    render_disclaimer: "Immagini illustrative del modello. Foto, ortofoto e render del cliente vanno identificati con la loro fonte; la disposizione commerciale richiede conferma tecnica.",
    percorso_cliente_intro: "<p>Dai consumi dell\u2019attivit\xE0 alla configurazione dell\u2019impianto: sopralluogo, proposta, verifiche e programma delle lavorazioni si definiscono sul sito concreto. Pratiche, responsabilit\xE0 e servizi inclusi sono quelli elencati nell\u2019offerta.</p>",
    valore_proposta_html: noleggio ? "<p>Il valore della fornitura \xE8 la base di riferimento del noleggio. Canoni, periodicit\xE0, durata, assicurazione, manutenzione e condizioni finali si leggono nel prospetto aziendale e nell\u2019offerta del concedente. Il risparmio energetico \xE8 una stima distinta dai pagamenti.</p>" : "<p>Moduli, inverter, strutture e lavorazioni sono identificati nella fornitura. Acquisto diretto, finanziamento e leasing hanno flussi differenti: il prospetto riporta la formula selezionata nella fase Finanza, con IVA e ipotesi esplicite.</p>",
    consulente_descrizione_default: "Rivediamo consumi, copertura, componenti, servizi e condizioni della formula scelta prima della conferma.",
    usp: [{ titolo: "Il profilo della tua attivit\xE0", descrizione: "Consumi e orari di lavoro guidano la stima dell\u2019autoconsumo." }, { titolo: "Un impianto riconoscibile", descrizione: "Disposizione, componenti e lavorazioni corrispondono alla fornitura descritta." }, { titolo: "Numeri leggibili", descrizione: "Bolletta, pagamenti e saldo restano distinti e accompagnati dalle ipotesi." }],
    garanzie_conversione: [{ icona: "sun", titolo: "Componenti identificati", descrizione: "Marca, modello e garanzie effettive provengono dal listino e dalle schede dei produttori." }, { icona: "tools", titolo: "Verifica della copertura", descrizione: "Misure, portata, accessi e interferenze si verificano prima di definire la posa." }, { icona: "shield", titolo: "Fornitura e responsabilit\xE0", descrizione: "Servizi inclusi, esclusioni, assicurazione e manutenzione sono quelli esplicitamente concordati." }, { icona: "clock", titolo: "Referente e assistenza", descrizione: "Modalit\xE0 di contatto e servizi successivi vanno indicati nelle condizioni dell\u2019offerta." }],
    cronoprogramma: [{ fase: "Sopralluogo e consumi", durata: "Da concordare", descrizione: "Copertura, accessi, bollette, profilo dell\u2019attivit\xE0 e impianto elettrico esistente." }, { fase: "Configurazione e proposta", durata: "Da concordare", descrizione: "Layout, componenti, stima della produzione, fornitura e formula economica." }, { fase: noleggio ? "Conferma tecnica e condizioni del noleggio" : "Conferma tecnica e condizioni economiche", durata: "Da concordare", descrizione: noleggio ? "Offerta del concedente, coperture, servizi, responsabilit\xE0 e fine contratto. Approvazione del concedente da ottenere." : "Ambito della fornitura e pagamenti. Eventuali finanziamento e leasing richiedono condizioni verificate." }, { fase: "Installazione e consegna", durata: "Da concordare", descrizione: "Lavorazioni programmate, prove, pratiche applicabili, connessione e documenti concordati." }],
    faq_items: [{ domanda: "Il tetto deve essere rifatto?", risposta: "Stato, portata e accessibilit\xE0 della copertura richiedono verifica. Opere edili e interventi sulla copertura sono inclusi solo se elencati." }, { domanda: "Il risparmio coprir\xE0 tutti i pagamenti?", risposta: "Dipende da produzione, autoconsumo, tariffe e condizioni della formula scelta. Il prospetto mostra anche eventuali saldi negativi." }, { domanda: "IVA e vantaggi fiscali sono gi\xE0 recuperati?", risposta: "Entrano nel calcolo solo con i parametri esplicitamente inseriti per il cliente. Il modello non attribuisce benefici fiscali automatici." }, { domanda: noleggio ? "Cosa comprende il canone?" : "Posso scegliere finanziamento o leasing?", risposta: noleggio ? "Soltanto beni e servizi previsti dalle condizioni selezionate. Assicurazione, manutenzione e costi accessori devono essere specificati; la tabella non li include automaticamente." : "S\xEC, quando \xE8 disponibile un\u2019offerta verificata. Finanziamento e leasing hanno anticipi, scadenze e condizioni finali distinti." }, { domanda: noleggio ? "Di chi sar\xE0 l\u2019impianto alla scadenza?" : "Cosa comprende l\u2019installazione?", risposta: noleggio ? "La propriet\xE0 finale, la restituzione o l\u2019eventuale acquisto seguono il contratto. Non viene presunto un riscatto n\xE9 un uso gratuito dopo la scadenza." : "Sono comprese le lavorazioni indicate. Accessi speciali, adeguamenti, connessione e costi di terzi vanno distinti nelle inclusioni ed esclusioni." }, { domanda: "Quali dati servono per preparare la proposta?", risposta: "Le bollette degli ultimi dodici mesi e gli orari di attivit\xE0 aiutano a stimare i consumi. Se disponibili, sono utili anche i dati di prelievo per fascia oraria." }, { domanda: "Quando sar\xE0 attivo?", risposta: "Tempi di fornitura, lavorazioni e passaggi con distributore o altri soggetti vanno concordati sul caso concreto." }],
    pdf_cta_finale_titolo: "La proposta per la tua impresa.\nIl prossimo passo.",
    pdf_cta_finale_testo: "<p>Rivediamo insieme sito, configurazione, fornitura e condizioni economiche. Il sopralluogo e le verifiche completano i dati prima della conferma definitiva.</p>",
    modulo_recesso_attivo: false,
    urgenza_attiva: false,
    pdf_pages_order: [...ordine.map((id2) => ({ id: id2, visible: !["documenti", "diario", "chi_siamo", "schede_prodotti", "ambito_offerta"].includes(id2) })), ...FV_PDF_PAGES_META.filter((p) => !ordine.includes(p.id)).map((p) => ({ id: p.id, visible: false }))]
  };
  const old = t.pdf_blocchi ?? {};
  t.pdf_blocchi = {
    ...old,
    copertina_industriale: { attiva: true, foto_illustrativa: true },
    modulo_intervento: id,
    azienda_variante: id,
    modulo_edizione: 1,
    modulo_foto: [{ url: foto, nome: "Copertura industriale \xB7 immagine illustrativa" }, { url: "/pdf-stock/fotovoltaico/dettaglio-celle.jpg", nome: "Moduli \xB7 immagine illustrativa" }],
    azienda_foto_versione: 2,
    pagina_produzione: { foto: [foto], senzaFoto: false },
    pagina_decisione: { foto: [foto], senzaFoto: false },
    azienda_pagine: Object.fromEntries(Object.entries(FV_PAGINE_AZIENDA).map(([k, v]) => [k, { occhiello: v.occhiello, titolo: k === "azienda_sintesi" && noleggio ? "Il noleggio della tua impresa." : v.titolo, intro: v.intro }])),
    comeFunziona: blocco("L\u2019energia del tetto,\nnel lavoro di ogni giorno.", noleggio ? "Per valutare il noleggio confronta il canone con il valore dell\u2019energia che l\u2019attivit\xE0 pu\xF2 utilizzare. Considera anche la durata del contratto, i servizi compresi e le condizioni alla scadenza." : "Due imprese con lo stesso consumo annuo possono utilizzare quote diverse di energia solare. Per leggere la stima confronta le ore di produzione con i turni, le pause e i giorni di chiusura.", [["Produzione", "Moduli e inverter trasformano l\u2019irraggiamento disponibile in energia elettrica."], ["Autoconsumo", "L\u2019energia utilizzata durante la produzione riduce gli acquisti dalla rete."], ["Scambio con la rete", "L\u2019energia non utilizzata viene immessa; il fabbisogno residuo viene prelevato."], ["Gestione", "Accumulo e gestione dei carichi incidono solo se previsti nella configurazione."]], "/pdf-stock/fotovoltaico/dettaglio-celle.jpg"),
    protezione: blocco("Lavorare sul tetto,\ncoordinarsi con l\u2019attivit\xE0.", "Accessi, movimentazione e interferenze con le attivit\xE0 aziendali vanno pianificati.", [["Copertura", "Verificare stato, accessibilit\xE0 e aree interessate dalla posa."], ["Interferenze", "Concordare percorsi, aree di deposito e lavorazioni durante l\u2019attivit\xE0."], ["Interruzioni", "Programmare e comunicare eventuali interruzioni elettriche."], ["Esclusioni", "Opere e mezzi ulteriori richiedono una voce esplicita nella fornitura."]]),
    controlli: blocco("Dalla configurazione\nai riscontri finali.", "Le verifiche riguardano le componenti e le lavorazioni previste dal progetto.", [["Fornitura", "Confrontare modelli e quantit\xE0 con la proposta confermata."], ["Posa", "Verificare le parti installate rispetto alla configurazione tecnica."], ["Funzionamento", "Eseguire le prove applicabili alla fornitura."], ["Monitoraggio", "Verificare i servizi concordati e gli accessi previsti."]]),
    documenti: blocco("Un fascicolo\nper l\u2019impianto dell\u2019impresa.", "La documentazione consegnata segue l\u2019incarico e le attivit\xE0 effettivamente eseguite.", [["Componenti", "Schede, identificazione e condizioni di garanzia dei prodotti."], ["Impianto", "Elaborati e dichiarazioni previsti per le opere eseguite."], ["Pratiche", "Documenti delle pratiche e della connessione comprese nell\u2019incarico."], ["Gestione", "Istruzioni, manutenzione concordata e riferimenti di assistenza."]]),
    testata_garanzie: { occhiello: "L\u2019IMPRESA CHE TI ACCOMPAGNA", titolo: "Un referente,\ndal tetto alla consegna.", intro: "Presentazione, prodotti, garanzie e assistenza secondo i dati dell\u2019installatore." },
    testata_domande: { occhiello: "PRIMA DELLA CONFERMA", titolo: "Le risposte per la tua impresa.", intro: noleggio ? "Fornitura, canoni e condizioni finali da leggere insieme." : "Configurazione, servizi e modalit\xE0 di pagamento da concordare." }
  };
  t.pdf_blocchi.protezione = { ...t.pdf_blocchi.protezione, foto: [foto], nota: "Immagine illustrativa di una copertura industriale. Non \xE8 un rilievo del cliente." };
  t.pdf_blocchi.documenti = { ...t.pdf_blocchi.documenti, foto: ["/pdf-stock/fotovoltaico/componenti-elettrici.jpg"], nota: "Componenti illustrativi: documenti e prodotti consegnati sono quelli previsti nell\u2019incarico." };
  delete t.pdf_blocchi.modulo_defaults;
  t.pdf_blocchi.modulo_defaults = structuredClone(t.pdf_blocchi);
  return t;
}

// src/lib/moduli-vendita/condizioniModello.ts
function ereditaCondizioniModello(base) {
  const text = base.condizioni_legali_testo?.trim() || null;
  return {
    condizioni_legali_testo: text,
    condizioni_legali_attivo: !!text && base.condizioni_legali_attivo !== false,
    modulo_recesso_attivo: base.modulo_recesso_attivo === true
  };
}

// src/lib/moduli-vendita/bgnEditorialPhotography.ts
var BGN_ACCESSIBILITY_CHECK_IMAGE = "/module-art/bagni-accessibilita-verifica-supporti-v1.jpg";
var BGN_ACCESSIBILITY_CLOSING_IMAGE = "/module-art/bagni-accessibilita-chiusura-v1.jpg";
var BGN_FIXTURE_CHECK_IMAGE = "/module-art/bagni-verifica-lavabo-v1.jpg";
var BGN_FINISH_CHECK_IMAGE = "/module-art/bagni-rinnovo-verifica-finiture-v1.jpg";
var BGN_SHOWER_CHECK_IMAGE = "/pdf-stock/bagni/controllo-impermeabilizzazione.jpg";
var BGN_CHECK_IMAGES = {
  completo: BGN_SHOWER_CHECK_IMAGE,
  "vasca-doccia": BGN_SHOWER_CHECK_IMAGE,
  doccia: BGN_SHOWER_CHECK_IMAGE,
  sanitari: BGN_FIXTURE_CHECK_IMAGE,
  accessibilita: BGN_ACCESSIBILITY_CHECK_IMAGE,
  rinnovo: BGN_FINISH_CHECK_IMAGE
};

// src/lib/moduli-vendita/tettiPhotographyCorrections.ts
var TETTI_PHOTOGRAPHY_CORRECTIONS = {
  lattoneria: {
    pagina_percorso: {
      oldUrl: "/module-art/tetti-lattoneria-cover.jpg",
      newUrl: "/pdf-stock/comune/domande.jpg"
    }
  },
  isolamento: {
    pagina_chiusura: {
      oldUrl: "/pdf-stock/tetti/isolamento.jpg",
      newUrl: "/module-art/tetti.jpg"
    }
  },
  riparazioni: {
    pagina_chiusura: {
      oldUrl: "/module-art/tetti-riparazioni-cover.jpg",
      newUrl: "/pdf-stock/tetti/squadra.jpg"
    }
  },
  impermeabilizzazione: {
    protezione: {
      oldUrl: "/pdf-stock/tetti/protezione.jpg",
      newUrl: "/module-art/tetti-terrazzo-protezioni-v1.jpg"
    },
    controlli: {
      oldUrl: "/pdf-stock/tetti/controllo-termico.jpg",
      newUrl: "/module-art/tetti-terrazzo-raccordi-v1.jpg"
    },
    pagina_chiusura: {
      oldUrl: "/module-art/tetti-impermeabilizzazione-cover.jpg",
      newUrl: "/module-art/tetti-terrazzo-finitura.jpg"
    },
    pagina_percorso: {
      oldUrl: "/module-art/tetti-terrazzo-finitura.jpg",
      newUrl: "/pdf-stock/comune/domande.jpg"
    },
    diario: {
      oldUrl: "/pdf-stock/tetti/installazione.jpg",
      newUrl: "/module-art/tetti-impermeabilizzazione-cover.jpg"
    },
    // This was an implicit sector fallback, not necessarily stored in old defaults.
    // null means { foto: [], senzaFoto: true }; do not remove a custom timeline photo.
    pagina_tempi: {
      oldUrl: "/pdf-stock/tetti/installazione.jpg",
      newUrl: null
    }
  }
};

// src/lib/moduli-vendita/idrPhotoCorrections.ts
var idrPhotoCorrectionMap = (changes) => changes.reduce((map, change) => {
  (map[change.moduleId] ??= {})[change.key] = { oldUrl: change.oldUrl, newUrl: change.newUrl };
  return map;
}, {});
var IDR_PHOTO_CORRECTIONS = [
  {
    "moduleId": "caldaia",
    "key": "comeFunziona",
    "oldUrl": "/module-art/termoidraulica-caldaia.jpg",
    "newUrl": "/module-art/termoidraulica-caldaia-wide-v3.jpg"
  },
  {
    "moduleId": "pompa-calore",
    "key": "comeFunziona",
    "oldUrl": "/module-art/termoidraulica.jpg",
    "newUrl": "/pdf-stock/termoidraulico/pompa-di-calore.jpg"
  },
  {
    "moduleId": "manutenzione",
    "key": "comeFunziona",
    "oldUrl": "/module-art/termoidraulica.jpg",
    "newUrl": "/pdf-stock/termoidraulico/pompa-di-calore.jpg"
  },
  {
    "moduleId": "caldaia",
    "key": "controlli",
    "oldUrl": "/pdf-stock/comune/controllo-finale.jpg",
    "newUrl": "/module-art/termoidraulica-caldaia.jpg"
  },
  {
    "moduleId": "pompa-calore",
    "key": "controlli",
    "oldUrl": "/pdf-stock/comune/controllo-finale.jpg",
    "newUrl": "/module-art/termoidraulica.jpg"
  },
  {
    "moduleId": "ibrido",
    "key": "controlli",
    "oldUrl": "/pdf-stock/comune/controllo-finale.jpg",
    "newUrl": "/module-art/termoidraulica-caldaia.jpg"
  },
  {
    "moduleId": "terminali",
    "key": "controlli",
    "oldUrl": "/pdf-stock/comune/controllo-finale.jpg",
    "newUrl": "/module-art/termoidraulica-terminali-detail.jpg"
  },
  {
    "moduleId": "manutenzione",
    "key": "controlli",
    "oldUrl": "/pdf-stock/comune/controllo-finale.jpg",
    "newUrl": "/pdf-stock/termoidraulico/collaudo.jpg"
  },
  {
    "moduleId": "caldaia",
    "key": "pagina_chiusura",
    "oldUrl": "/module-art/termoidraulica-caldaia.jpg",
    "newUrl": "/pdf-stock/comune/domande.jpg"
  },
  {
    "moduleId": "manutenzione",
    "key": "pagina_chiusura",
    "oldUrl": "/pdf-stock/termoidraulico/collaudo.jpg",
    "newUrl": "/pdf-stock/comune/domande.jpg"
  },
  {
    "moduleId": "ibrido",
    "key": "pagina_chiusura",
    "oldUrl": "/module-art/termoidraulica-ibrido-cover-v2.jpg",
    "newUrl": "/module-art/termoidraulica-ibrido-cover.jpg"
  },
  {
    "moduleId": "acqua-calda",
    "key": "pagina_chiusura",
    "oldUrl": "/module-art/termoidraulica-acqua-calda-cover-v2.jpg",
    "newUrl": "/module-art/termoidraulica-acqua-calda-cover.jpg"
  },
  {
    "moduleId": "terminali",
    "key": "pagina_chiusura",
    "oldUrl": "/module-art/termoidraulica-terminali-cover.jpg",
    "newUrl": "/module-art/termoidraulica-terminali-closing-v3.jpg"
  },
  {
    "moduleId": "idrico",
    "key": "pagina_chiusura",
    "oldUrl": "/module-art/termoidraulica-idrico-cover.jpg",
    "newUrl": "/module-art/termoidraulica-acqua-calda-comfort.jpg"
  },
  {
    "moduleId": "ibrido",
    "key": "pagina_investimento",
    "oldUrl": "/module-art/termoidraulica-ibrido-cover.jpg",
    "newUrl": null
  },
  {
    "moduleId": "acqua-calda",
    "key": "pagina_investimento",
    "oldUrl": "/module-art/termoidraulica-acqua-calda-cover.jpg",
    "newUrl": null
  },
  {
    "moduleId": "idrico",
    "key": "pagina_investimento",
    "oldUrl": "/module-art/termoidraulica-acqua-calda-comfort.jpg",
    "newUrl": null
  }
];
var IDR_PHOTOGRAPHY_CORRECTIONS = idrPhotoCorrectionMap(IDR_PHOTO_CORRECTIONS);

// src/lib/moduli-vendita/sportCatalog.ts
var sportCovers = {
  2: "calcio-rinnovo-v2",
  3: "padel-v2",
  13: "indoor-v2"
};
var sportPhoto = (n) => `/pdf-stock/sport/${sportCovers[n] ?? n}.jpg`;
var sports = [
  {
    id: "sport-calcio",
    name: "Costruzione campo da calcio e calcetto",
    question: "Dove finisce l\u2019acqua dopo la pioggia?",
    answer: "Prima di scegliere il manto si individuano le zone pi\xF9 basse e il punto di scarico. Le pendenze del fondo devono accompagnare l\u2019acqua fino ai drenaggi.",
    hero: "Realizzazione del\ncampo da calcio",
    cover: 1,
    detail: 33,
    subtitle: "Dal terreno al fischio d\u2019inizio, un campo su misura per le ore di gioco previste.",
    survey: "quote del terreno e recapiti delle acque",
    design: "drenaggio e sottofondo in funzione del suolo",
    work: "posa del manto e tracciatura delle aree",
    check: "continuit\xE0 delle giunzioni e posizione delle porte",
    option: "porte mobili e reti fermapalloni",
    care: "spazzolatura e distribuzione dell\u2019intaso sui manti sintetici"
  },
  {
    id: "sport-calcio-rinnovo",
    name: "Rifacimento campo da calcio e calcetto",
    question: "Si pu\xF2 conservare il sottofondo del vecchio campo?",
    answer: "Le zone di porta sono un buon punto di partenza. Dopo aver sollevato il tappeto si distingue un difetto del manto da un cedimento che richiede una ripresa del fondo.",
    hero: "Rinnovo del\ncampo da calcio",
    cover: 2,
    detail: 32,
    subtitle: "Rinnovare il manto salvaguardando le parti del campo ancora efficienti.",
    survey: "avvallamenti e ristagni nelle aree di porta",
    design: "rimozione del tappeto e recupero degli strati idonei",
    work: "ripristino del fondo e stesura del nuovo manto",
    check: "raccordi laterali e linee di gioco",
    option: "rifacimento integrale dei drenaggi",
    care: "controllo dei bordi nelle zone di maggiore usura"
  },
  {
    id: "sport-padel",
    name: "Costruzione campo da padel",
    question: "\xC8 possibile usare una platea esistente?",
    answer: "Contano le quote, lo spazio per gli ancoraggi e la posizione degli accessi. Il confronto con i disegni della struttura chiarisce quali adattamenti servono prima di montare le vetrate.",
    hero: "Realizzazione del\ncampo da padel",
    cover: 3,
    detail: 34,
    subtitle: "Struttura, vetri e terreno di gioco coordinati con gli spazi del circolo.",
    survey: "ingombri, accessi e quote della platea",
    design: "opere edili e ancoraggi della struttura",
    work: "montaggio delle vetrate e posa del tappeto",
    check: "allineamento dei pannelli e continuit\xE0 del manto",
    option: "illuminazione del campo e allacciamenti",
    care: "pulizia dei vetri e cura del tappeto secondo le schede del produttore"
  },
  {
    id: "sport-padel-rinnovo",
    name: "Rifacimento campo da padel",
    question: "Bisogna sostituire anche i vetri?",
    answer: "Il rinnovo del tappeto pu\xF2 essere indipendente dalle pareti. Prima della posa si controllano soglie, raccordi e condizioni dei pannelli per individuare eventuali interventi separati.",
    hero: "Rinnovo del\ncampo da padel",
    cover: 4,
    detail: 35,
    subtitle: "Il rinnovo del tappeto parte dall\u2019esame della struttura esistente.",
    survey: "usura nelle zone di battuta e stato dei vetri",
    design: "rimozione del manto e verifica della base",
    work: "ripresa dei dislivelli e posa della nuova erba",
    check: "giunzioni, soglie e distribuzione della sabbia",
    option: "sostituzione di vetri e proiettori",
    care: "redistribuzione dell\u2019intaso nelle zone di servizio"
  },
  {
    id: "sport-tennis",
    name: "Costruzione campo da tennis",
    question: "Come cambia la scelta tra terra e resina?",
    answer: "Oltre al rimbalzo desiderato contano l\u2019esposizione, le ore di gioco e il tempo disponibile per la cura quotidiana. La scelta incide anche sugli strati sotto la finitura.",
    hero: "Realizzazione del\ncampo da tennis",
    cover: 5,
    detail: 36,
    subtitle: "Una superficie scelta in base al ritmo di gioco e alla gestione del circolo.",
    survey: "esposizione, pendenze e spazi di fondo campo",
    design: "sottofondo compatibile con il rivestimento scelto",
    work: "realizzazione della superficie e finitura delle linee",
    check: "posizione dei pali e regolazione della rete",
    option: "impianto di irrigazione per terra battuta",
    care: "cura della superficie in base al materiale e alla stagione"
  },
  {
    id: "sport-tennis-rinnovo",
    name: "Rifacimento campo da tennis",
    question: "\xC8 sufficiente ridipingere le linee?",
    answer: "Se il colore \xE8 consumato ma il fondo \xE8 compatto, si pu\xF2 valutare un rinnovo superficiale. Dove il rivestimento si stacca occorre prima capire perch\xE9 ha perso aderenza.",
    hero: "Rinnovo del\ncampo da tennis",
    cover: 6,
    detail: 37,
    subtitle: "Dal recupero del fondo alla nuova finitura delle linee di servizio.",
    survey: "crepe, usura e aderenza del vecchio strato",
    design: "asportazione delle parti incoerenti",
    work: "riparazione del supporto e rinnovo della finitura",
    check: "uniformit\xE0 del rivestimento e tracciature",
    option: "nuovi pali e rete da gioco",
    care: "pulizia delle linee con prodotti compatibili"
  },
  {
    id: "sport-basket",
    name: "Costruzione campo da basket",
    question: "Quando si decide la posizione dei canestri?",
    answer: "Prima di realizzare il fondo si riportano sul disegno gli assi dei tabelloni, gli ingombri dei sostegni e le fasce libere. Le linee di tiro seguono lo stesso riferimento.",
    hero: "Realizzazione del\ncampo da basket",
    cover: 7,
    detail: 38,
    subtitle: "Il campo da gioco prende forma intorno ai canestri e alle fasce di rispetto.",
    survey: "orientamento e spazi dietro i tabelloni",
    design: "supporto e predisposizioni per i canestri",
    work: "posa della pavimentazione e tracciatura delle lunette",
    check: "assi dei canestri e geometria delle aree",
    option: "tabelloni elettronici e protezioni accessorie",
    care: "ispezione delle zone sotto canestro"
  },
  {
    id: "sport-basket-rinnovo",
    name: "Rifacimento campo da basket",
    question: "Come si trattano le fessure sotto canestro?",
    answer: "Si distinguono le crepe della finitura da quelle che interessano il supporto. Questa verifica orienta la scelta fra riparazioni locali e rinnovo di una zona pi\xF9 ampia.",
    hero: "Rinnovo del\ncampo da basket",
    cover: 8,
    detail: 39,
    subtitle: "Recuperare il supporto e ridare leggibilit\xE0 alle aree di tiro.",
    survey: "fessure sotto canestro e usura delle lunette",
    design: "rimozione delle finiture in distacco",
    work: "ripristino della base e nuovo ciclo colorato",
    check: "continuit\xE0 dei raccordi e linee di tiro",
    option: "sostituzione dei sostegni dei canestri",
    care: "monitoraggio delle fessure trattate"
  },
  {
    id: "sport-polivalente",
    name: "Costruzione campo polivalente",
    question: "Come si evitano linee di gioco poco leggibili?",
    answer: "Si assegna un colore a ogni disciplina e si confrontano gli incroci sul disegno del campo. Si verifica poi che le attrezzature mobili lascino libere le altre aree di gioco.",
    hero: "Nuovo campo\npolivalente",
    cover: 9,
    detail: 40,
    subtitle: "Discipline diverse, linee riconoscibili e attrezzature coordinate.",
    survey: "discipline previste e spazi di gioco condivisi",
    design: "supporto comune e schema dei colori",
    work: "posa del rivestimento e marcature distinte",
    check: "incroci delle linee e sedi degli accessori",
    option: "attrezzature amovibili per singola disciplina",
    care: "pulizia degli innesti delle attrezzature rimovibili"
  },
  {
    id: "sport-polivalente-rinnovo",
    name: "Riqualificazione campo polivalente",
    question: "Le vecchie linee rimarranno visibili?",
    answer: "Una prova su una zona circoscritta aiuta a scegliere fra rimozione e copertura delle marcature. Il nuovo schema viene confrontato con gli innesti gi\xE0 presenti.",
    hero: "Rinnovo del campo\npolivalente",
    cover: 10,
    detail: 41,
    subtitle: "Nuovi usi per la piastra esistente, con percorsi e colori ripensati.",
    survey: "vecchie marcature e incompatibilit\xE0 tra discipline",
    design: "eliminazione delle linee obsolete",
    work: "riprese localizzate e nuova segnaletica sportiva",
    check: "leggibilit\xE0 dei colori e raccordi con i bordi",
    option: "spostamento delle recinzioni",
    care: "controllo del contrasto nei punti di sovrapposizione"
  },
  {
    id: "sport-atletica",
    name: "Realizzazione pista di atletica",
    question: "Perch\xE9 il cordolo conta anche in rettilineo?",
    answer: "Il bordo interno \xE8 un riferimento per le corsie e la raccolta delle acque. Raggi, quote e collegamenti con le canalette vanno letti insieme prima della posa.",
    hero: "Nuova pista\ndi atletica",
    cover: 11,
    detail: 42,
    subtitle: "Dal disegno delle curve alla finitura delle corsie e delle partenze.",
    survey: "raggi di curvatura, quote e sviluppo del rettilineo",
    design: "fondazione e raccolta delle acque lungo il cordolo",
    work: "stesura del manto elastico e tracciamento delle corsie",
    check: "larghezze delle corsie e raccordi in curva",
    option: "pedane per salti e lanci",
    care: "pulizia delle canalette lungo il bordo interno"
  },
  {
    id: "sport-atletica-rinnovo",
    name: "Rifacimento pista di atletica",
    question: "Si possono rinnovare solo curve e partenze?",
    answer: "Si pu\xF2 valutare un intervento per zone quando gli strati vicini sono stabili. Ai margini della ripresa contano lo spessore e la compatibilit\xE0 con il materiale esistente.",
    hero: "Rinnovo della pista\ndi atletica",
    cover: 12,
    detail: 43,
    subtitle: "Individuare i tratti usurati e raccordare il nuovo manto alla pista.",
    survey: "distacchi in curva e usura delle partenze",
    design: "rimozione selettiva degli strati deteriorati",
    work: "ripresa della base e rinnovo dello strato di corsa",
    check: "transizioni di spessore e marcature di partenza",
    option: "ricostruzione delle canalette perimetrali",
    care: "ispezione periodica dei raccordi tra vecchio e nuovo"
  },
  {
    id: "sport-indoor",
    name: "Pavimentazioni sportive indoor",
    question: "Il nuovo pavimento cambia la quota delle porte?",
    answer: "Lo spessore complessivo comprende anche gli strati sotto la finitura. Prima della scelta si confrontano soglie, apertura delle porte e sedi delle attrezzature.",
    hero: "Pavimentazione sportiva\nper interni",
    cover: 13,
    detail: 44,
    subtitle: "Un pavimento per la palestra, dalle soglie alle linee di gioco.",
    survey: "umidit\xE0 del supporto e quote delle porte",
    design: "sistema di posa e finitura per le attivit\xE0 previste",
    work: "installazione del pavimento e raccordi perimetrali",
    check: "giunti, soglie e tracciature della palestra",
    option: "smontaggio delle tribune mobili",
    care: "detersione con prodotti ammessi per la finitura"
  },
  {
    id: "sport-manutenzione",
    name: "Manutenzione impianti sportivi",
    question: "Come limitare i fermi durante il campionato?",
    answer: "Il registro delle ore di gioco aiuta a riconoscere le zone pi\xF9 sollecitate. Gli interventi si possono raggruppare per area e programmare nelle finestre libere tra gli allenamenti.",
    hero: "Manutenzione\ndell\u2019impianto sportivo",
    cover: 14,
    detail: 45,
    subtitle: "Programmare la cura delle superfici tra allenamenti e gare.",
    survey: "zone di maggiore passaggio e storico degli interventi",
    design: "priorit\xE0 e frequenze in base alle ore di utilizzo",
    work: "pulizia mirata e regolazioni previste",
    check: "stato delle aree trattate e criticit\xE0 residue",
    option: "sostituzione completa del manto",
    care: "annotazione di usura e anomalie dopo le gare"
  },
  {
    id: "sport-coperture",
    name: "Coperture impianti sportivi",
    question: "Come si valuta lo spazio utile sotto la copertura?",
    answer: "L\u2019altezza al centro da sola non basta. Si confrontano i punti pi\xF9 bassi, gli ingombri laterali e la posizione dei sostegni con le traiettorie di gioco.",
    hero: "Coperture per\nimpianti sportivi",
    cover: 15,
    detail: 46,
    subtitle: "Una copertura coordinata con gli ingombri di gioco e le strutture esistenti.",
    survey: "luci libere, appoggi e percorsi dei mezzi",
    design: "geometria della struttura e raccolta delle acque",
    work: "montaggio degli elementi portanti e del rivestimento",
    check: "raccordi del telo e punti di deflusso",
    option: "chiusure laterali e riscaldamento",
    care: "ispezione dei raccordi da parte di personale qualificato"
  },
  {
    id: "sport-illuminazione",
    name: "Illuminazione sportiva",
    question: "Allenamenti e partite richiedono la stessa luce?",
    answer: "Si possono studiare scenari di accensione diversi. Disposizione e orientamento dei proiettori incidono sulle ombre in campo e sulla luce dispersa oltre il perimetro.",
    hero: "Illuminazione\ndelle aree di gioco",
    cover: 16,
    detail: 47,
    subtitle: "Definire le zone da illuminare per allenamenti e gare serali.",
    survey: "posizione dei sostegni e alimentazioni disponibili",
    design: "distribuzione dei proiettori per scenario di utilizzo",
    work: "installazione dei corpi illuminanti e regolazione",
    check: "orientamento e uniformit\xE0 nelle zone previste",
    option: "nuovi pali e ampliamento della potenza disponibile",
    care: "pulizia delle ottiche affidata a personale qualificato"
  },
  {
    id: "sport-recinzioni",
    name: "Recinzioni e attrezzature sportive",
    question: "Dove conviene collocare i cancelli?",
    answer: "Si distinguono gli ingressi degli atleti dai varchi per i mezzi di manutenzione. La larghezza utile dipende anche dagli ingombri delle attrezzature da movimentare.",
    hero: "Recinzioni per\ncampi sportivi",
    cover: 17,
    detail: 48,
    subtitle: "Protezione del perimetro e accessi pensati per atleti e mezzi.",
    survey: "sviluppo dei lati e posizione dei varchi",
    design: "altezza delle reti e tipologia dei sostegni",
    work: "posa di montanti, pannelli e attrezzature indicate",
    check: "tensione delle reti e apertura dei cancelli",
    option: "motorizzazione dei varchi",
    care: "controllo di reti, cerniere e fissaggi"
  },
  {
    id: "sport-centro",
    name: "Realizzazione centro sportivo completo",
    question: "\xC8 possibile aprire il centro per lotti?",
    answer: "Ogni lotto va valutato insieme agli accessi e ai servizi che condivide con gli altri. Una prima area pu\xF2 essere programmata separatamente se i percorsi restano indipendenti dal cantiere.",
    hero: "Progetto del\ncentro sportivo",
    cover: 18,
    detail: 49,
    subtitle: "Un piano per coordinare campi, servizi e percorsi tra le diverse aree.",
    survey: "flussi di pubblico, atleti e mezzi di servizio",
    design: "suddivisione in lotti e reti comuni",
    work: "realizzazione delle aree sportive per fasi",
    check: "collegamenti tra lotti e accessibilit\xE0 dei percorsi",
    option: "arredi degli spogliatoi e sistemi di prenotazione",
    care: "calendario di cura distinto per ciascuna area"
  }
];

// src/lib/moduli-vendita/sportEditorial.ts
var sentence = (s) => s[0].toUpperCase() + s.slice(1) + ".";
function sportPhotos(s) {
  return {
    cover: sportPhoto(s.cover),
    comeFunziona: sportPhoto(s.detail),
    protezione: sportPhoto(22),
    controlli: sportPhoto([15, 16, 17, 18].includes(s.cover) ? 21 : [3, 4, 13].includes(s.cover) ? 23 : 53),
    compreso: sportPhoto([15, 16, 17].includes(s.cover) ? 51 : [7, 8, 11, 12, 13].includes(s.cover) ? 50 : 24),
    documenti: sportPhoto(25),
    diario: sportPhoto(26),
    pagina_chiSiamo: sportPhoto(20),
    pagina_percorso: sportPhoto([15, 16, 17].includes(s.cover) ? 23 : 51),
    pagina_tempi: sportPhoto(27),
    pagina_garanzie: sportPhoto(30),
    pagina_domande: sportPhoto(28),
    pagina_recensioni: sportPhoto(31),
    pagina_investimento: sportPhoto(19),
    pagina_chiusura: sportPhoto(29)
  };
}
var introduzioni = {
  "sport-calcio": "Il numero di allenamenti e partite previsti nella settimana orienta la scelta della superficie. Considera anche le fasce laterali e i percorsi tra campo e spogliatoi.",
  "sport-calcio-rinnovo": "Le aree davanti alle porte possono usurarsi pi\xF9 del resto del campo. Distingui gli interventi localizzati dal rinnovo del manto e dalle opere sugli strati sottostanti.",
  "sport-padel": "Per valutare lo spazio disponibile considera il campo, gli ingressi e il passaggio dei giocatori tra una partita e l\u2019altra. Verifica quali opere sono previste intorno alla struttura.",
  "sport-padel-rinnovo": "La superficie di gioco, le pareti e le chiusure possono richiedere interventi in momenti diversi. Controlla quali elementi vengono mantenuti e per quanto tempo il campo rester\xE0 indisponibile.",
  "sport-tennis": "Frequenza d\u2019uso e tempo disponibile per la manutenzione incidono sulla scelta della superficie. Considera anche lo spazio oltre le linee di gioco e gli accessi al campo.",
  "sport-tennis-rinnovo": "Le zone di fondo campo e quelle vicino alla rete possono mostrare segni diversi. Distingui il ripristino delle aree usurate dalla nuova finitura sull\u2019intero campo.",
  "sport-basket": "Considera sia il campo segnato a terra sia lo spazio attorno ai canestri. La posizione dei sostegni e degli accessi incide sulla disposizione delle attrezzature.",
  "sport-basket-rinnovo": "Individua le zone pi\xF9 utilizzate sotto i canestri. Nel preventivo puoi distinguere le riprese del fondo dal rinnovo della superficie, delle linee e delle attrezzature.",
  "sport-polivalente": "Parti dalle discipline che si alterneranno sul campo. Colori delle linee, posizione delle attrezzature e spazio per riporle incidono sul passaggio da un\u2019attivit\xE0 all\u2019altra.",
  "sport-polivalente-rinnovo": "Prima di rifare le linee, considera quali attivit\xE0 rimangono in programma. Verifica se le nuove tracciature coincidono con i punti di fissaggio delle attrezzature esistenti.",
  "sport-atletica": "Il numero di corsie e le specialit\xE0 previste definiscono le superfici interessate. Distingui l\u2019anello di corsa dalle pedane e dalle altre aree dedicate agli allenamenti.",
  "sport-atletica-rinnovo": "Curve, rettilinei e zone di partenza possono presentare usure diverse. Controlla quali tratti richiedono un ripristino del fondo e dove si rinnova lo strato superficiale.",
  "sport-indoor": "Le attivit\xE0 previste nella palestra orientano la scelta della pavimentazione. Considera anche il passaggio delle attrezzature mobili e i raccordi con porte e locali adiacenti.",
  "sport-manutenzione": "Il calendario delle gare aiuta a individuare i periodi disponibili. Confronta gli interventi ricorrenti con le attivit\xE0 che richiedono la chiusura di una parte dell\u2019impianto.",
  "sport-coperture": "Per valutare la copertura considera l\u2019altezza libera sopra l\u2019area di gioco e l\u2019ingombro dei sostegni. Controlla quali accessi e percorsi rimangono disponibili lungo il perimetro.",
  "sport-illuminazione": "Individua le zone utilizzate la sera e gli orari delle attivit\xE0. L\u2019illuminazione del campo, delle tribune e dei percorsi di accesso pu\xF2 essere prevista in voci distinte.",
  "sport-recinzioni": "Una recinzione lungo il campo pu\xF2 avere tratti di altezze diverse. Individua le zone dietro le porte e gli accessi necessari per giocatori, pubblico e mezzi di manutenzione.",
  "sport-centro": "Segui il percorso di chi arriva al centro, dagli ingressi agli spogliatoi e ai campi. Questo aiuta a distinguere le opere comuni da quelle dedicate alle singole discipline."
};
function edition(s) {
  const photos = sportPhotos(s);
  const journey = [
    ["Analisi e sopralluogo", "Esaminiamo sul posto " + s.survey + "."],
    ["Scelte tecniche", "Confrontiamo le alternative con il gestore e riportiamo nel computo quella scelta."],
    ["Organizzazione e lavori", "Fissiamo le date di accesso dei mezzi e indichiamo quali aree resteranno chiuse."],
    ["Verifiche e consegna", "Esaminiamo insieme il lavoro finito e annotiamo eventuali interventi ancora da completare."]
  ];
  const checks = [
    ["Prima dei lavori", "Confronto tra rilievo e progetto per " + s.survey + "."],
    ["Durante l\u2019intervento", "Riscontro con le voci approvate per " + s.work + "."],
    ["Alla consegna", sentence(s.check)],
    ["Gestione successiva", sentence(s.care)]
  ];
  const scope = "Sono comprese soltanto le voci del piano dei lavori, nelle quantit\xE0 indicate. Le immagini illustrano possibili soluzioni.";
  return {
    title: s.hero,
    eyebrow: s.name,
    subtitle: s.subtitle,
    cover: photos.cover,
    images: Object.entries(photos).slice(1).map(([name, url]) => ({ name: s.name + " \xB7 " + name.replace("pagina_", ""), url })),
    needs: [["Il punto di partenza", sentence(s.survey)], ["Le scelte da fare", sentence(s.design)]],
    solution: [["Intervento proposto", sentence(s.work)], ["Risultato da verificare", sentence(s.check)]],
    usp: checks.slice(1),
    journey,
    schedule: [["Rilievo", sentence(s.survey)], ["Preparazione", sentence(s.design)], ["Esecuzione", sentence(s.work)], ["Consegna", sentence(s.check)]],
    guarantees: [
      ["Materiali", "Per i prodotti forniti valgono le condizioni applicabili riportate nelle relative schede."],
      ["Intervento", "Per posa e lavorazioni si rimanda alle condizioni della proposta e alle garanzie di legge."],
      ["Cura nel tempo", sentence(s.care)]
    ],
    faq: [
      [s.question, s.answer],
      ["Cosa portare al sopralluogo?", "Se disponibili, portate una planimetria, il calendario delle attivit\xE0 e le schede dei materiali gi\xE0 presenti."],
      ["Quando si pu\xF2 riprendere l\u2019attivit\xE0?", "Prima di riaprire le prenotazioni, concordate con il referente dei lavori la data di riconsegna e gli eventuali tempi di attesa indicati dai produttori."],
      ["Come si gestiscono i lavori extra?", "Prima di procedere concordiamo costi e tempi delle modifiche. Una voce distinta chiarisce se la proposta comprende " + s.option + "."],
      ["Cosa si verifica alla consegna?", "Tra i riscontri da concordare figurano " + s.check + ". Eventuali collaudi richiedono un incarico specifico."],
      ["Come programmare la manutenzione?", "La frequenza dipende dalle ore di utilizzo e dalle indicazioni sui materiali. Nel piano di cura consideriamo " + s.care + "."]
    ],
    blocks: {
      comeFunziona: {
        title: "Le scelte *tecniche*",
        intro: introduzioni[s.id],
        items: [["Scelta principale", sentence(s.design)], ["Da valutare a parte", sentence(s.option)], ["Uso quotidiano", "Chi gestir\xE0 l\u2019impianto e quanto tempo potr\xE0 dedicare alla manutenzione?"], ["Cura programmata", sentence(s.care)]],
        photo: photos.comeFunziona
      },
      compreso: {
        title: "Cosa \xE8 *compreso*",
        intro: scope,
        photo: photos.compreso,
        items: [["Quantit\xE0", "Per le opere a misura, ogni riga indica quantit\xE0, unit\xE0 e prezzo unitario."], ["Prezzi a corpo", "Il prezzo copre le attivit\xE0 descritte nella singola voce. Eventuali aggiunte richiedono un accordo scritto."]],
        excluded: [["Salvo voce espressa", sentence(s.option)], ["Incarichi separati", "Omologazioni, certificazioni o collaudi ulteriori richiedono conferma."]]
      },
      protezione: {
        title: "Organizzazione e *sicurezza*",
        intro: "Prima di aprire il cantiere, individuiamo insieme al gestore le attivit\xE0 che possono proseguire nelle aree vicine.",
        photo: photos.protezione,
        items: [["Accessi", "Concordare i percorsi dei mezzi e delimitare le aree operative."], ["Attivit\xE0 sportive", "Separare gli utenti dal cantiere e programmare le eventuali sospensioni."], ["Materiali", "Individuare i depositi e proteggere le strutture esistenti."], ["Riapertura", "Concordare pulizia, rimozione delle delimitazioni e riconsegna delle aree."]]
      },
      controlli: { title: "Controlli di *qualit\xE0*", intro: "I controlli riguardano le lavorazioni indicate nel preventivo.", items: checks, photo: photos.controlli },
      documenti: {
        title: "Documenti *di consegna*",
        intro: "Il fascicolo dipende dalle opere eseguite e dagli incarichi previsti.",
        photo: photos.documenti,
        items: [["Schede e istruzioni", "Documentazione tecnica dei materiali e indicazioni per la gestione."], ["Foto e verifiche", sentence(s.check) + " Eventuali foto e verbali secondo l\u2019offerta."], ["Attestazioni", "Dichiarazioni e certificazioni solo ove applicabili e previste."]]
      },
      diario: { title: "Il diario *fotografico*", intro: "Le immagini di esempio illustrano il metodo. Se \xE8 previsto un resoconto fotografico, concordiamo le riprese con il gestore.", items: [
        ["Prima", "Vista generale dell\u2019area e dettaglio delle parti da conservare."],
        ["Durante", "Passaggi che resteranno nascosti dopo la posa o il montaggio."],
        ["Dopo", "Vista dalla stessa posizione iniziale per confrontare il risultato."]
      ], photo: photos.diario }
    }
  };
}
var sportContent = Object.fromEntries(sports.map((s) => [s.id, edition(s)]));

// src/lib/moduli-vendita/settoriServizi.ts
var settoriServizi = [
  {
    "id": "trasporti",
    "title": "Trasporti e logistica",
    "survey": "Percorso, carico utile e finestre di accesso",
    "start": "Presa in carico della merce",
    "end": "Verifica dei viaggi e delle consegne",
    "extra": "Pedaggi e tempi di attesa",
    "items": [
      {
        "id": "trasporti-materiali-edili-su-pallet",
        "title": "Materiali edili su pallet",
        "focus": "Numero di bancali e necessit\xE0 di una sponda idraulica",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-fornitura-inerti-in-cantiere",
        "title": "Fornitura inerti in cantiere",
        "focus": "Portata e viaggi della cava",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-trasporto-terra-tra-cantieri",
        "title": "Trasporto terra tra cantieri",
        "focus": "Volume per cassone",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-trasferimento-macchine-operatrici",
        "title": "Trasferimento macchine operatrici",
        "focus": "Rampe e sagoma",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-trasporto-eccezionale",
        "title": "Trasporto eccezionale",
        "focus": "Itinerario e autorizzazioni",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-consegna-con-autogru",
        "title": "Consegna con autogru",
        "focus": "Sbraccio e punti di scarico",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-trasporto-con-bilico",
        "title": "Trasporto con bilico",
        "focus": "Metri di pianale occupati",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-distribuzione-con-motrice",
        "title": "Distribuzione con motrice",
        "focus": "Tappe e colli per fermata",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-servizio-con-ribaltabile",
        "title": "Servizio con ribaltabile",
        "focus": "Cicli di scarico",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-trasporto-prefabbricati",
        "title": "Trasporto prefabbricati",
        "focus": "Appoggi e ingombri",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-movimentazione-container",
        "title": "Movimentazione container",
        "focus": "Formato e piazzamento",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-trasferimento-ponteggi",
        "title": "Trasferimento ponteggi",
        "focus": "Fasci e telai di ritorno",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-camion-con-conducente",
        "title": "Camion con conducente",
        "focus": "Ore di disponibilit\xE0",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-navetta-di-cantiere",
        "title": "Navetta di cantiere",
        "focus": "Turni e fermate",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      },
      {
        "id": "trasporti-logistica-di-piazzale",
        "title": "Logistica di piazzale",
        "focus": "Flussi e aree di deposito",
        "unit": "h",
        "quantity": 8,
        "price": 45
      },
      {
        "id": "trasporti-trasloco-industriale",
        "title": "Trasloco industriale",
        "focus": "Linee e sequenza di rimontaggio",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "trasporti-consegne-programmate",
        "title": "Consegne programmate",
        "focus": "Frequenza e zone servite",
        "unit": "cad",
        "quantity": 5,
        "price": 216
      }
    ],
    "summary": "Percorso, carico utile e finestre di accesso. Verifica dei viaggi e delle consegne."
  },
  {
    "id": "subappalti",
    "title": "Offerte di subappalto",
    "survey": "Capitolato, responsabilit\xE0 e scadenze",
    "start": "Verbale di avvio delle attivit\xE0",
    "end": "Quantit\xE0 riconosciute e SAL",
    "extra": "Lavori extra fuori capitolato",
    "items": [
      {
        "id": "subappalti-subappalto-di-sola-manodopera",
        "title": "Subappalto di sola manodopera",
        "focus": "Qualifiche e dotazioni del committente",
        "unit": "h",
        "quantity": 8,
        "price": 45
      },
      {
        "id": "subappalti-subappalto-con-fornitura",
        "title": "Subappalto con fornitura",
        "focus": "Distinta dei materiali inclusi",
        "unit": "mq",
        "quantity": 150,
        "price": 66
      },
      {
        "id": "subappalti-subappalto-a-corpo",
        "title": "Subappalto a corpo",
        "focus": "Confini del lotto e prezzo fisso",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-subappalto-a-misura",
        "title": "Subappalto a misura",
        "focus": "Regole di misurazione",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "subappalti-lavori-in-economia",
        "title": "Lavori in economia",
        "focus": "Rendicontazione dei giustificativi",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-tariffa-oraria-specialistica",
        "title": "Tariffa oraria specialistica",
        "focus": "Ore e maggiorazioni",
        "unit": "h",
        "quantity": 8,
        "price": 45
      },
      {
        "id": "subappalti-squadra-a-giornata",
        "title": "Squadra a giornata",
        "focus": "Organico e durata del turno",
        "unit": "cad",
        "quantity": 3,
        "price": 960
      },
      {
        "id": "subappalti-mezzi-con-operatori-in-subappalto",
        "title": "Mezzi con operatori in subappalto",
        "focus": "Ore macchina e carburante",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-affidamento-di-fase",
        "title": "Affidamento di fase",
        "focus": "Prerequisiti e passaggio di fase",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-subappalto-chiavi-in-mano",
        "title": "Subappalto chiavi in mano",
        "focus": "Opere coordinate e collaudo",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-quotazione-su-computo-ricevuto",
        "title": "Quotazione su computo ricevuto",
        "focus": "Codici e quantit\xE0 del committente",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-offerta-a-ribasso",
        "title": "Offerta a ribasso",
        "focus": "Base di gara e voci escluse",
        "unit": "corpo",
        "quantity": 1,
        "price": 3500
      },
      {
        "id": "subappalti-lavorazioni-extracontrattuali",
        "title": "Lavorazioni extracontrattuali",
        "focus": "Ordine aggiuntivo e consuntivo",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-variante-in-subappalto",
        "title": "Lavoro extra in subappalto",
        "focus": "Voci sostituite e differenza netta",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-accordo-quadro-annuale",
        "title": "Accordo quadro annuale",
        "focus": "Plafond e listino applicabile",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-assistenza-muraria-agli-impiantisti",
        "title": "Assistenza muraria agli impiantisti",
        "focus": "Tracce e ripristini",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "subappalti-posa-conto-terzi",
        "title": "Posa conto terzi",
        "focus": "Supporti e materiali in consegna",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      }
    ],
    "summary": "Capitolato, responsabilit\xE0 e scadenze. Quantit\xE0 riconosciute e SAL."
  },
  {
    "id": "florovivaismo",
    "title": "Giardini, fiori e vivai",
    "survey": "Esposizione, terreno e disponibilit\xE0 di acqua",
    "start": "Preparazione del letto di impianto",
    "end": "Conteggio piante e verifica attecchimento",
    "extra": "Cure dopo la consegna",
    "items": [
      {
        "id": "florovivaismo-fornitura-e-posa-di-fiori",
        "title": "Fornitura e posa di fiori",
        "focus": "Specie e diametro del vaso",
        "unit": "cad",
        "quantity": 120,
        "price": 4
      },
      {
        "id": "florovivaismo-aiuole-ornamentali",
        "title": "Aiuole ornamentali",
        "focus": "Densit\xE0 di impianto al metro quadro",
        "unit": "cad",
        "quantity": 150,
        "price": 6
      },
      {
        "id": "florovivaismo-allestimenti-floreali-stagionali",
        "title": "Allestimenti floreali stagionali",
        "focus": "Cicli di fioritura e ricambio",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "florovivaismo-piante-da-vivaio",
        "title": "Piante da vivaio",
        "focus": "Variet\xE0 e altezza alla consegna",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "florovivaismo-alberi-ad-alto-fusto",
        "title": "Alberi ad alto fusto",
        "focus": "Circonferenza e tutoraggio",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "florovivaismo-formazione-di-siepi",
        "title": "Formazione di siepi",
        "focus": "Passo e numero di file",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "florovivaismo-potatura-alberi",
        "title": "Potatura alberi",
        "focus": "Diametro della chioma",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "florovivaismo-abbattimento-alberi",
        "title": "Abbattimento alberi",
        "focus": "Accessibilit\xE0 e sezioni da rimuovere",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "florovivaismo-tree-climbing",
        "title": "Tree climbing",
        "focus": "Ancoraggi e ore in quota",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "florovivaismo-prato-a-rotoli",
        "title": "Prato a rotoli",
        "focus": "Superficie e sfrido del tappeto",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "florovivaismo-semina-prato-naturale",
        "title": "Semina prato naturale",
        "focus": "Miscuglio e dose di seme",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "florovivaismo-giardini-verticali",
        "title": "Giardini verticali",
        "focus": "Moduli e fertirrigazione",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "florovivaismo-tetti-verdi-estensivi",
        "title": "Tetti verdi estensivi",
        "focus": "Spessore drenante e sedum",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "florovivaismo-giardini-pensili-intensivi",
        "title": "Giardini pensili intensivi",
        "focus": "Substrato e vasche",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "florovivaismo-giardini-rocciosi",
        "title": "Giardini rocciosi",
        "focus": "Massi e specie tappezzanti",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "florovivaismo-fioriere-per-terrazzi",
        "title": "Fioriere per terrazzi",
        "focus": "Capienza e riserva idrica",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "florovivaismo-laghetti-ornamentali",
        "title": "Laghetti ornamentali",
        "focus": "Volume e filtrazione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      }
    ],
    "summary": "Esposizione, terreno e disponibilit\xE0 di acqua. Conteggio piante e verifica attecchimento."
  },
  {
    "id": "verde-ciclico",
    "title": "Cura programmata del verde",
    "survey": "Calendario stagionale e aree servite",
    "start": "Censimento del verde",
    "end": "Registro dei passaggi",
    "extra": "Emergenze meteorologiche",
    "items": [
      {
        "id": "verde-ciclico-verde-condominiale-annuale",
        "title": "Verde condominiale annuale",
        "focus": "Turni e cortili condivisi",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "verde-ciclico-manutenzione-parchi-pubblici",
        "title": "Manutenzione parchi pubblici",
        "focus": "Zone e frequenze di sfalcio",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "verde-ciclico-cura-fitosanitaria",
        "title": "Cura fitosanitaria",
        "focus": "Specie e monitoraggio",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "verde-ciclico-recupero-aree-verdi-degradate",
        "title": "Recupero aree verdi degradate",
        "focus": "Superfici da rigenerare",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "verde-ciclico-arieggiatura-del-prato",
        "title": "Arieggiatura del prato",
        "focus": "Passate e feltro",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "verde-ciclico-trasemina-del-tappeto-erboso",
        "title": "Trasemina del tappeto erboso",
        "focus": "Zone diradate e seme",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "verde-ciclico-concimazione-stagionale",
        "title": "Concimazione stagionale",
        "focus": "Superficie e cicli nutritivi",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "verde-ciclico-diserbo-manuale-aiuole",
        "title": "Diserbo manuale aiuole",
        "focus": "Infestanti e densit\xE0",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "verde-ciclico-pacciamatura-con-corteccia",
        "title": "Pacciamatura con corteccia",
        "focus": "Spessore dello strato",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "verde-ciclico-fresatura-ceppaie",
        "title": "Fresatura ceppaie",
        "focus": "Diametro dei ceppi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "verde-ciclico-gestione-filari-stradali",
        "title": "Gestione filari stradali",
        "focus": "Esemplari e tratti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "verde-ciclico-ripristino-dopo-tempesta",
        "title": "Ripristino dopo tempesta",
        "focus": "Rami caduti e accessi",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "verde-ciclico-cura-uliveti-ornamentali",
        "title": "Cura uliveti ornamentali",
        "focus": "Numero di piante e sagoma",
        "unit": "h",
        "quantity": 8,
        "price": 45
      },
      {
        "id": "verde-ciclico-pulizia-sottobosco",
        "title": "Pulizia sottobosco",
        "focus": "Estensione e pendenza",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "verde-ciclico-sfalcio-scarpate",
        "title": "Sfalcio scarpate",
        "focus": "Lunghezza e inclinazione",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "verde-ciclico-cura-piante-da-interno",
        "title": "Cura piante da interno",
        "focus": "Vasi e visite mensili",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "verde-ciclico-raccolta-foglie-stagionale",
        "title": "Raccolta foglie stagionale",
        "focus": "Passaggi e volume raccolto",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      }
    ],
    "summary": "Calendario stagionale e aree servite. Registro dei passaggi."
  },
  {
    "id": "noli",
    "title": "Noleggi di cantiere",
    "survey": "Durata, accessibilit\xE0 e dotazioni",
    "start": "Consegna e verbale di stato",
    "end": "Restituzione del mezzo e verifica delle ore di utilizzo",
    "extra": "Danni e proroghe",
    "items": [
      {
        "id": "noli-noleggio-miniescavatore",
        "title": "Noleggio miniescavatore",
        "focus": "Classe e benne",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-pala-gommata",
        "title": "Noleggio pala gommata",
        "focus": "Capacit\xE0 della benna",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-rullo-compattatore",
        "title": "Noleggio rullo compattatore",
        "focus": "Larghezza del tamburo",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-dumper",
        "title": "Noleggio dumper",
        "focus": "Carico utile",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-sollevatore-telescopico",
        "title": "Noleggio sollevatore telescopico",
        "focus": "Altezza e accessori",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-carrello-elevatore",
        "title": "Noleggio carrello elevatore",
        "focus": "Portata e tipo di alimentazione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-gru-a-torre",
        "title": "Noleggio gru a torre",
        "focus": "Braccio e mesi di servizio",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-gruppo-elettrogeno",
        "title": "Noleggio gruppo elettrogeno",
        "focus": "Potenza e autonomia",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-compressore",
        "title": "Noleggio compressore",
        "focus": "Pressione e portata",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-torre-faro",
        "title": "Noleggio torre faro",
        "focus": "Copertura luminosa",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-pompe-sommerse",
        "title": "Noleggio pompe sommerse",
        "focus": "Prevalenza e tubazioni",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-betoniera",
        "title": "Noleggio betoniera",
        "focus": "Capacit\xE0 del bicchiere",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-tagliagiunti",
        "title": "Noleggio tagliagiunti",
        "focus": "Profondit\xE0 e disco",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "noli-noleggio-casseri",
        "title": "Noleggio casseri",
        "focus": "Superficie e cicli di getto",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-box-ufficio",
        "title": "Noleggio box ufficio",
        "focus": "Moduli e arredi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-bagni-mobili",
        "title": "Noleggio bagni mobili",
        "focus": "Cabine e ricambi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "noli-noleggio-barriere-mobili",
        "title": "Noleggio barriere mobili",
        "focus": "Metri di delimitazione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      }
    ],
    "summary": "Durata, accessibilit\xE0 e dotazioni. Restituzione del mezzo e verifica delle ore di utilizzo."
  },
  {
    "id": "igiene",
    "title": "Igiene civile e industriale",
    "survey": "Materiali, locali e turni disponibili",
    "start": "Protezione delle superfici",
    "end": "Controllo dei locali trattati",
    "extra": "Rimozione di residui speciali",
    "items": [
      {
        "id": "igiene-lavaggio-pannelli-fotovoltaici",
        "title": "Lavaggio pannelli fotovoltaici",
        "focus": "Moduli e accessi in quota",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-pulizia-autorimesse",
        "title": "Pulizia autorimesse",
        "focus": "Stalli e macchie di olio",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-sanificazione-spogliatoi",
        "title": "Sanificazione spogliatoi",
        "focus": "Docce e armadietti",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-igiene-cucine-professionali",
        "title": "Igiene cucine professionali",
        "focus": "Postazioni e superfici alimentari",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-sgrassaggio-cappe",
        "title": "Sgrassaggio cappe",
        "focus": "Filtri e condotte",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "igiene-pulizia-celle-frigorifere",
        "title": "Pulizia celle frigorifere",
        "focus": "Volumi e fermo impianto",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "igiene-lavaggio-moquette",
        "title": "Lavaggio moquette",
        "focus": "Fibre e tempi di asciugatura",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-detersione-imbottiti",
        "title": "Detersione imbottiti",
        "focus": "Sedute e tessuti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "igiene-cristallizzazione-marmo",
        "title": "Cristallizzazione marmo",
        "focus": "Stato e lucidatura",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-deceratura-linoleum",
        "title": "Deceratura linoleum",
        "focus": "Strati di cera",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-lavaggio-tende-da-sole",
        "title": "Lavaggio tende da sole",
        "focus": "Teli e smontaggio",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-pulizia-silos",
        "title": "Pulizia silos",
        "focus": "Volume e residui",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-pulizia-scaffalature",
        "title": "Pulizia scaffalature",
        "focus": "Livelli e corsie",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-depolverazione-travi",
        "title": "Depolverazione travi",
        "focus": "Quota e sviluppo",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-igiene-strutture-ricettive",
        "title": "Igiene strutture ricettive",
        "focus": "Camere e cambi ospite",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-pulizia-palestre",
        "title": "Pulizia palestre",
        "focus": "Attrezzi e campi",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "igiene-rimozione-graffiti",
        "title": "Rimozione graffiti",
        "focus": "Tracce e porosit\xE0",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      }
    ],
    "summary": "Materiali, locali e turni disponibili. Controllo dei locali trattati."
  },
  {
    "id": "spurghi",
    "title": "Spurghi e reti di scarico",
    "survey": "Punti di accesso e distanza dal mezzo",
    "start": "Ispezione degli accessi",
    "end": "Prova di deflusso e rapporto",
    "extra": "Riparazioni murarie",
    "items": [
      {
        "id": "spurghi-spurgo-fosse-biologiche",
        "title": "Spurgo fosse biologiche",
        "focus": "Volume aspirato",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "spurghi-svuotamento-vasche-imhoff",
        "title": "Svuotamento vasche Imhoff",
        "focus": "Fanghi e comparti",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "spurghi-disostruzione-colonne",
        "title": "Disostruzione colonne",
        "focus": "Altezza e diramazioni",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "spurghi-lavaggio-rete-fognaria",
        "title": "Lavaggio rete fognaria",
        "focus": "Metri di condotta",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "spurghi-videoispezione-tubazioni",
        "title": "Videoispezione tubazioni",
        "focus": "Diametro e tracciato",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "spurghi-pulizia-caditoie",
        "title": "Pulizia caditoie",
        "focus": "Numero di griglie",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "spurghi-aspirazione-pozzetti",
        "title": "Aspirazione pozzetti",
        "focus": "Profondit\xE0 e sedimenti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "spurghi-pulizia-degrassatori",
        "title": "Pulizia degrassatori",
        "focus": "Capienza e grassi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "spurghi-disostruzione-pluviali",
        "title": "Disostruzione pluviali",
        "focus": "Discese e curve",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "spurghi-pulizia-vasche-di-prima-pioggia",
        "title": "Pulizia vasche di prima pioggia",
        "focus": "Depositi e scomparti",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "spurghi-svuotamento-locali-allagati",
        "title": "Svuotamento locali allagati",
        "focus": "Battente e superficie",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "spurghi-manutenzione-pompe-di-sollevamento",
        "title": "Manutenzione pompe di sollevamento",
        "focus": "Pompe e galleggianti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "spurghi-ricerca-tracciato-scarichi",
        "title": "Ricerca tracciato scarichi",
        "focus": "Tratte da localizzare",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "spurghi-pulizia-canalette",
        "title": "Pulizia canalette",
        "focus": "Metri e grigliati",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "spurghi-prova-di-tenuta-fognaria",
        "title": "Prova di tenuta fognaria",
        "focus": "Sezioni e punti di prova",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "spurghi-risanamento-scarichi-senza-scavo",
        "title": "Risanamento scarichi senza scavo",
        "focus": "Metri di rivestimento interno",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "spurghi-pulizia-pozzi-perdenti",
        "title": "Pulizia pozzi perdenti",
        "focus": "Anelli e fondo drenante",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      }
    ],
    "summary": "Punti di accesso e distanza dal mezzo. Prova di deflusso e rapporto."
  },
  {
    "id": "recupero",
    "title": "Rifiuti e recupero materiali",
    "survey": "Tipologia di rifiuto, peso e sito di ritiro",
    "start": "Identificazione dei lotti",
    "end": "Verifica dei pesi e dei conferimenti",
    "extra": "Analisi di caratterizzazione",
    "items": [
      {
        "id": "recupero-cassoni-scarrabili",
        "title": "Cassoni scarrabili",
        "focus": "Capacit\xE0 e giorni di stazionamento",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "recupero-ritiro-cartongesso",
        "title": "Ritiro cartongesso",
        "focus": "Lastre separate e peso",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-recupero-rottami-ferrosi",
        "title": "Recupero rottami ferrosi",
        "focus": "Qualit\xE0 del metallo",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-recupero-rame-da-cavi",
        "title": "Recupero rame da cavi",
        "focus": "Sezione e guaina",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-ritiro-legno-da-demolizione",
        "title": "Ritiro legno da demolizione",
        "focus": "Trattamenti e chiodature",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-ritiro-vetro-piano",
        "title": "Ritiro vetro piano",
        "focus": "Spessore e imballaggio",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-ritiro-imballaggi-misti",
        "title": "Ritiro imballaggi misti",
        "focus": "Frazioni e pressatura",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-raccolta-plastiche-da-cantiere",
        "title": "Raccolta plastiche da cantiere",
        "focus": "Polimeri e contaminazioni",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-recupero-fresato-stradale",
        "title": "Recupero fresato stradale",
        "focus": "Massa e provenienza",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-frantumazione-calcestruzzo",
        "title": "Frantumazione calcestruzzo",
        "focus": "Pezzatura in uscita",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-vagliatura-terre",
        "title": "Vagliatura terre",
        "focus": "Granulometria richiesta",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "recupero-ritiro-sfalci-e-potature",
        "title": "Ritiro sfalci e potature",
        "focus": "Volume del verde",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "recupero-ritiro-guaine-bituminose",
        "title": "Ritiro guaine bituminose",
        "focus": "Superficie e stratificazione",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-raccolta-apparecchiature-elettriche",
        "title": "Raccolta apparecchiature elettriche",
        "focus": "Apparecchi e categorie",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-ritiro-isolanti",
        "title": "Ritiro isolanti",
        "focus": "Tipo di pannello",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "recupero-sgombero-locali",
        "title": "Sgombero locali",
        "focus": "Ingombri e piani",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "recupero-selezione-macerie-in-situ",
        "title": "Selezione macerie in situ",
        "focus": "Frazioni da separare",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      }
    ],
    "summary": "Tipologia di rifiuto, peso e sito di ritiro. Verifica dei pesi e dei conferimenti."
  },
  {
    "id": "bonifiche",
    "title": "Bonifiche ambientali",
    "survey": "Estensione, caratterizzazione e vincoli del sito",
    "start": "Delimitazione delle aree",
    "end": "Documentazione di fine intervento",
    "extra": "Campionamenti aggiuntivi",
    "items": [
      {
        "id": "bonifiche-bonifica-coperture-in-amianto",
        "title": "Bonifica coperture in amianto",
        "focus": "Lastre e stato di conservazione",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "bonifiche-incapsulamento-cemento-amianto",
        "title": "Incapsulamento cemento amianto",
        "focus": "Superficie da trattare",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "bonifiche-bonifica-serbatoi-interrati",
        "title": "Bonifica serbatoi interrati",
        "focus": "Capacit\xE0 e prodotto residuo",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "bonifiche-rimozione-cisterne-dismesse",
        "title": "Rimozione cisterne dismesse",
        "focus": "Volume e terreno circostante",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "bonifiche-bonifica-terreni-contaminati",
        "title": "Bonifica terreni contaminati",
        "focus": "Volumi per lotto",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "bonifiche-trattamento-acque-di-falda",
        "title": "Trattamento acque di falda",
        "focus": "Portata e periodo",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "bonifiche-decontaminazione-dopo-incendio",
        "title": "Decontaminazione dopo incendio",
        "focus": "Superfici annerite",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "bonifiche-risanamento-da-muffa",
        "title": "Risanamento da muffa",
        "focus": "Condensa e pareti interessate",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "bonifiche-rimozione-guano",
        "title": "Rimozione guano",
        "focus": "Zone di accumulo",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "bonifiche-bonifica-fibre-minerali",
        "title": "Bonifica fibre minerali",
        "focus": "Tipologia di coibente",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "bonifiche-ripristino-dopo-sversamento",
        "title": "Ripristino dopo sversamento",
        "focus": "Estensione della dispersione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "bonifiche-campionamento-suolo",
        "title": "Campionamento suolo",
        "focus": "Punti e profondit\xE0",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "bonifiche-monitoraggio-qualita-aria",
        "title": "Monitoraggio qualit\xE0 aria",
        "focus": "Stazioni e campagne",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "bonifiche-rimozione-discariche-abusive",
        "title": "Rimozione discariche abusive",
        "focus": "Classi di materiali",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "bonifiche-disinfestazione-insetti",
        "title": "Disinfestazione insetti",
        "focus": "Specie e richiami",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "bonifiche-derattizzazione-perimetrale",
        "title": "Derattizzazione perimetrale",
        "focus": "Postazioni di controllo",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "bonifiche-allontanamento-volatili",
        "title": "Allontanamento volatili",
        "focus": "Sviluppo dei cornicioni",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      }
    ],
    "summary": "Estensione, caratterizzazione e vincoli del sito. Documentazione di fine intervento."
  },
  {
    "id": "terra",
    "title": "Movimento terra specialistico",
    "survey": "Sezioni, quote e natura del terreno",
    "start": "Tracciamento delle sezioni",
    "end": "Rilievo delle quote finali",
    "extra": "Roccia imprevista",
    "items": [
      {
        "id": "terra-scotico-vegetale",
        "title": "Scotico vegetale",
        "focus": "Spessore fertile",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "terra-trincee-per-fibra-ottica",
        "title": "Trincee per fibra ottica",
        "focus": "Sezione ridotta",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "terra-scavo-piscina-privata",
        "title": "Scavo piscina privata",
        "focus": "Sagoma della vasca",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "terra-modellazione-scarpate",
        "title": "Modellazione scarpate",
        "focus": "Profilo di progetto",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "terra-formazione-rilevati",
        "title": "Formazione rilevati",
        "focus": "Strati e volume compattato",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "terra-compattazione-sottofondi",
        "title": "Compattazione sottofondi",
        "focus": "Grado richiesto",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "terra-stabilizzazione-a-calce",
        "title": "Stabilizzazione a calce",
        "focus": "Spessore da stabilizzare",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "terra-riempimento-cave",
        "title": "Riempimento cave",
        "focus": "Volume dei vuoti",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "terra-livellamento-laser",
        "title": "Livellamento laser",
        "focus": "Tolleranza altimetrica",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "terra-scavo-in-roccia",
        "title": "Scavo in roccia",
        "focus": "Durezza e fratture",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "terra-spinta-tubazioni-senza-scavo",
        "title": "Spinta tubazioni senza scavo",
        "focus": "Diametro e attraversamenti",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "terra-abbassamento-falda",
        "title": "Abbassamento falda",
        "focus": "Punti di emungimento",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "terra-palancolate-provvisorie",
        "title": "Palancolate provvisorie",
        "focus": "Profondit\xE0 di infissione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "terra-difese-spondali",
        "title": "Difese spondali",
        "focus": "Sezioni e massi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "terra-gabbionate",
        "title": "Gabbionate",
        "focus": "Volume e maglia",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "terra-pulizia-fossati",
        "title": "Pulizia fossati",
        "focus": "Sviluppo e sedimenti",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "terra-formazione-argini",
        "title": "Formazione argini",
        "focus": "Quota di sommit\xE0",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      }
    ],
    "summary": "Sezioni, quote e natura del terreno. Rilievo delle quote finali."
  },
  {
    "id": "stabili",
    "title": "Servizi condominiali programmati",
    "survey": "Scala, unit\xE0 e frequenza delle visite",
    "start": "Inventario parti comuni",
    "end": "Rapporto per amministratore",
    "extra": "Interventi in propriet\xE0 private",
    "items": [
      {
        "id": "stabili-portierato-diurno",
        "title": "Portierato diurno",
        "focus": "Turni di presidio",
        "unit": "h",
        "quantity": 8,
        "price": 45
      },
      {
        "id": "stabili-sostituzione-cassette-postali",
        "title": "Sostituzione cassette postali",
        "focus": "Caselle e targhette",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-manutenzione-cancelli-condominiali",
        "title": "Manutenzione cancelli condominiali",
        "focus": "Azionamenti e verifiche",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-controllo-luci-di-emergenza",
        "title": "Controllo luci di emergenza",
        "focus": "Corpi e autonomia",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "stabili-lettura-contatori-divisionali",
        "title": "Lettura contatori divisionali",
        "focus": "Utenze e letture",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-pulizia-grondaie",
        "title": "Pulizia grondaie",
        "focus": "Metri di canale",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-ispezione-coperture-comuni",
        "title": "Ispezione coperture comuni",
        "focus": "Punti di accesso",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-controllo-linee-vita",
        "title": "Controllo linee vita",
        "focus": "Dispositivi e registro",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "stabili-gestione-locale-rifiuti",
        "title": "Gestione locale rifiuti",
        "focus": "Bidoni e turni",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "stabili-servizio-neve-condominiale",
        "title": "Servizio neve condominiale",
        "focus": "Rampe e uscite",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-gestione-piscina-condominiale",
        "title": "Gestione piscina condominiale",
        "focus": "Periodo di apertura",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-cura-zona-giochi-comune",
        "title": "Cura zona giochi comune",
        "focus": "Attrezzature e visite",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-revisione-autoclave",
        "title": "Revisione autoclave",
        "focus": "Serbatoi e pressione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-manutenzione-citofoni",
        "title": "Manutenzione citofoni",
        "focus": "Posti interni",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-revisione-portoni-di-ingresso",
        "title": "Revisione portoni di ingresso",
        "focus": "Chiudiporta e serrature",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-tinteggiatura-posti-auto",
        "title": "Tinteggiatura posti auto",
        "focus": "Numerazione degli stalli",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "stabili-manutenzione-rastrelliere",
        "title": "Manutenzione rastrelliere",
        "focus": "Posti bici e fissaggi",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      }
    ],
    "summary": "Scala, unit\xE0 e frequenza delle visite. Rapporto per amministratore."
  },
  {
    "id": "impianti-fabbrica",
    "title": "Manutenzioni industriali",
    "survey": "Reparti, ore macchina e finestre di fermo",
    "start": "Consegna della linea",
    "end": "Prova di riavvio e registro",
    "extra": "Ricambi fuori distinta",
    "items": [
      {
        "id": "impianti-fabbrica-revisione-nastri-trasportatori",
        "title": "Revisione nastri trasportatori",
        "focus": "Rulli e sviluppo",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "impianti-fabbrica-allineamento-motori",
        "title": "Allineamento motori",
        "focus": "Assi e giunti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-analisi-vibrazionale",
        "title": "Analisi vibrazionale",
        "focus": "Punti di misura",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-termografia-quadri",
        "title": "Termografia quadri",
        "focus": "Quadri e circuiti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-revisione-riduttori",
        "title": "Revisione riduttori",
        "focus": "Rapporto e taglia",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-manutenzione-oleodinamica",
        "title": "Manutenzione oleodinamica",
        "focus": "Cilindri e tubi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-ricerca-perdite-aria-compressa",
        "title": "Ricerca perdite aria compressa",
        "focus": "Linee e utenze",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "impianti-fabbrica-revisione-ventilatori",
        "title": "Revisione ventilatori",
        "focus": "Ventole e cuscinetti",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "impianti-fabbrica-pulizia-scambiatori",
        "title": "Pulizia scambiatori",
        "focus": "Superficie di scambio",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-taratura-sensori",
        "title": "Taratura sensori",
        "focus": "Campi di misura",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-lubrificazione-programmata",
        "title": "Lubrificazione programmata",
        "focus": "Punti e intervalli",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-revisione-pompe-di-processo",
        "title": "Revisione pompe di processo",
        "focus": "Tenute e giranti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-adeguamento-ripari-macchina",
        "title": "Adeguamento ripari macchina",
        "focus": "Perimetri di protezione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-ripristino-baie-di-carico",
        "title": "Ripristino baie di carico",
        "focus": "Pedane e respingenti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-manutenzione-carriponte",
        "title": "Manutenzione carriponte",
        "focus": "Campate e argani",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "impianti-fabbrica-smontaggio-linea-produttiva",
        "title": "Smontaggio linea produttiva",
        "focus": "Moduli da scollegare",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "impianti-fabbrica-manutenzione-torri-evaporative",
        "title": "Manutenzione torri evaporative",
        "focus": "Celle e pacchi di scambio",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      }
    ],
    "summary": "Reparti, ore macchina e finestre di fermo. Prova di riavvio e registro."
  },
  {
    "id": "urgenze",
    "title": "Pronto intervento",
    "survey": "Orario di chiamata, posizione e accessibilit\xE0",
    "start": "Uscita del tecnico",
    "end": "Rapporto di intervento",
    "extra": "Ripristini definitivi",
    "items": [
      {
        "id": "urgenze-apertura-porta-bloccata",
        "title": "Apertura porta bloccata",
        "focus": "Tipo di chiusura",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-sostituzione-urgente-cilindro",
        "title": "Sostituzione urgente cilindro",
        "focus": "Misura e chiavi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-chiusura-provvisoria-vetrina",
        "title": "Chiusura provvisoria vetrina",
        "focus": "Luce da proteggere",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "urgenze-sblocco-serranda",
        "title": "Sblocco serranda",
        "focus": "Stecche e guide",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "urgenze-ripristino-blackout",
        "title": "Ripristino blackout",
        "focus": "Linee interessate",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "urgenze-riparazione-tubo-rotto",
        "title": "Riparazione tubo rotto",
        "focus": "Tratto da sostituire",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "urgenze-emergenza-caldaia",
        "title": "Emergenza caldaia",
        "focus": "Errore e modello",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-ripristino-climatizzatore",
        "title": "Ripristino climatizzatore",
        "focus": "Unit\xE0 in avaria",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "urgenze-protezione-tetto-danneggiato",
        "title": "Protezione tetto danneggiato",
        "focus": "Area da coprire",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-messa-in-sicurezza-intonaco",
        "title": "Messa in sicurezza intonaco",
        "focus": "Zone in distacco",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-recinzione-urgente-cantiere",
        "title": "Recinzione urgente cantiere",
        "focus": "Varco da chiudere",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-ripristino-cancello-incidentato",
        "title": "Ripristino cancello incidentato",
        "focus": "Ante e supporti",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "urgenze-sblocco-basculante",
        "title": "Sblocco basculante",
        "focus": "Molle e dimensione",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "urgenze-sostituzione-sanitario-danneggiato",
        "title": "Sostituzione sanitario danneggiato",
        "focus": "Attacchi e modello",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-tamponamento-infiltrazione",
        "title": "Tamponamento infiltrazione",
        "focus": "Zona bagnata",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "urgenze-intervento-su-pompa-sommersa",
        "title": "Intervento su pompa sommersa",
        "focus": "Profondit\xE0 di recupero",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urgenze-presidio-tecnico-festivo",
        "title": "Presidio tecnico festivo",
        "focus": "Ore di reperibilit\xE0",
        "unit": "h",
        "quantity": 8,
        "price": 45
      }
    ],
    "summary": "Orario di chiamata, posizione e accessibilit\xE0. Rapporto di intervento."
  },
  {
    "id": "rurale",
    "title": "Edilizia agricola e rurale",
    "survey": "Appezzamenti, colture e percorsi agricoli",
    "start": "Rilievo del fondo",
    "end": "Verifica funzionale delle opere",
    "extra": "Allacciamenti alla rete",
    "items": [
      {
        "id": "rurale-serre-a-tunnel",
        "title": "Serre a tunnel",
        "focus": "Campate e film",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "rurale-recinti-per-pascolo",
        "title": "Recinti per pascolo",
        "focus": "Pali e conduttori",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "rurale-ricoveri-per-bestiame",
        "title": "Ricoveri per bestiame",
        "focus": "Posti e ventilazione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "rurale-fienili",
        "title": "Fienili",
        "focus": "Volume di stoccaggio",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "rurale-trincee-per-insilati",
        "title": "Trincee per insilati",
        "focus": "Pareti e fondo",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "rurale-stalle-a-stabulazione-libera",
        "title": "Stalle a stabulazione libera",
        "focus": "Cuccette e corsie",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "rurale-vasche-per-liquami",
        "title": "Vasche per liquami",
        "focus": "Capienza utile",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "rurale-strade-poderali",
        "title": "Strade poderali",
        "focus": "Fondo e carreggiata",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "rurale-drenaggio-agricolo",
        "title": "Drenaggio agricolo",
        "focus": "Interasse dreni",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "rurale-impianto-vigneto",
        "title": "Impianto vigneto",
        "focus": "Filari e sostegni",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "rurale-nuovo-frutteto",
        "title": "Nuovo frutteto",
        "focus": "Sesto di impianto",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "rurale-reti-antigrandine",
        "title": "Reti antigrandine",
        "focus": "Altezza e superficie",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "rurale-impianto-irriguo-a-goccia",
        "title": "Impianto irriguo a goccia",
        "focus": "Ali gocciolanti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "rurale-bacino-irriguo",
        "title": "Bacino irriguo",
        "focus": "Volume invasato",
        "unit": "mc",
        "quantity": 8,
        "price": 55
      },
      {
        "id": "rurale-terrazzamenti-agricoli",
        "title": "Terrazzamenti agricoli",
        "focus": "Dislivello e bancate",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "rurale-ripristino-muri-a-secco",
        "title": "Ripristino muri a secco",
        "focus": "Pietra recuperabile",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "rurale-pozzi-agricoli",
        "title": "Pozzi agricoli",
        "focus": "Profondit\xE0 di captazione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      }
    ],
    "summary": "Appezzamenti, colture e percorsi agricoli. Verifica funzionale delle opere."
  },
  {
    "id": "memoriali",
    "title": "Opere cimiteriali",
    "survey": "Misure, materiali lapidei e accessi",
    "start": "Verifica dello spazio assegnato",
    "end": "Controllo finiture e iscrizioni",
    "extra": "Diritti e concessioni",
    "items": [
      {
        "id": "memoriali-lapide-in-marmo",
        "title": "Lapide in marmo",
        "focus": "Formato e spessore",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-incisioni-commemorative",
        "title": "Incisioni commemorative",
        "focus": "Caratteri e doratura",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-cappella-di-famiglia",
        "title": "Cappella di famiglia",
        "focus": "Volume e rivestimenti",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "memoriali-monumento-funerario",
        "title": "Monumento funerario",
        "focus": "Sagoma e basamento",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "memoriali-rivestimento-loculi",
        "title": "Rivestimento loculi",
        "focus": "Lastre e agganci",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-restauro-pietra-tombale",
        "title": "Restauro pietra tombale",
        "focus": "Stato delle superfici",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-posa-accessori-in-bronzo",
        "title": "Posa accessori in bronzo",
        "focus": "Elementi e fissaggi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-cornici-portafoto",
        "title": "Cornici portafoto",
        "focus": "Formato e supporto",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-copertura-tomba-a-terra",
        "title": "Copertura tomba a terra",
        "focus": "Superficie orizzontale",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-fornitura-cippi",
        "title": "Fornitura cippi",
        "focus": "Numero e sezione",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "memoriali-vialetti-cimiteriali",
        "title": "Vialetti cimiteriali",
        "focus": "Sviluppo pedonale",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "memoriali-ampliamento-ossari",
        "title": "Ampliamento ossari",
        "focus": "Celle e frontali",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "memoriali-colombari-prefabbricati",
        "title": "Colombari prefabbricati",
        "focus": "Moduli e file",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-pulizia-periodica-sepolture",
        "title": "Pulizia periodica sepolture",
        "focus": "Passaggi annuali",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "memoriali-illuminazione-votiva",
        "title": "Illuminazione votiva",
        "focus": "Punti di collegamento",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "memoriali-impermeabilizzazione-cappelle",
        "title": "Impermeabilizzazione cappelle",
        "focus": "Giunti e falde",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "memoriali-recupero-cancellate-storiche",
        "title": "Recupero cancellate storiche",
        "focus": "Decori da conservare",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      }
    ],
    "summary": "Misure, materiali lapidei e accessi. Controllo finiture e iscrizioni."
  },
  {
    "id": "segnaletica",
    "title": "Segnaletica e viabilit\xE0",
    "survey": "Planimetria, traffico e supporti",
    "start": "Tracciamento delle posizioni",
    "end": "Verifica di visibilit\xE0",
    "extra": "Deviazioni straordinarie",
    "items": [
      {
        "id": "segnaletica-segnaletica-verticale",
        "title": "Segnaletica verticale",
        "focus": "Pali e pannelli",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-cartelli-di-cantiere",
        "title": "Cartelli di cantiere",
        "focus": "Formati e supporti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-segnaletica-temporanea",
        "title": "Segnaletica temporanea",
        "focus": "Durata e spostamenti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-portali-stradali",
        "title": "Portali stradali",
        "focus": "Luce libera",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "segnaletica-delineatori-di-margine",
        "title": "Delineatori di margine",
        "focus": "Interasse e tratti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-segnaletica-tattile",
        "title": "Segnaletica tattile",
        "focus": "Percorsi e codici",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "segnaletica-segnaletica-ciclabile",
        "title": "Segnaletica ciclabile",
        "focus": "Simboli e incroci",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "segnaletica-numerazione-civica",
        "title": "Numerazione civica",
        "focus": "Targhe e edifici",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-specchi-parabolici",
        "title": "Specchi parabolici",
        "focus": "Diametro e staffe",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "segnaletica-dissuasori-di-velocita",
        "title": "Dissuasori di velocit\xE0",
        "focus": "Moduli e larghezza",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "segnaletica-barriere-di-sicurezza-stradali",
        "title": "Barriere di sicurezza stradali",
        "focus": "Terminali e sviluppo",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-semafori-mobili",
        "title": "Semafori mobili",
        "focus": "Cicli e durata",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-pannelli-a-messaggio-variabile",
        "title": "Pannelli a messaggio variabile",
        "focus": "Dimensioni e controllo",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-indicazioni-turistiche",
        "title": "Indicazioni turistiche",
        "focus": "Destinazioni e frecce",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-rimozione-vecchie-strisce",
        "title": "Rimozione vecchie strisce",
        "focus": "Lunghezza e vernice",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "segnaletica-occhi-di-gatto-stradali",
        "title": "Occhi di gatto stradali",
        "focus": "Inserti riflettenti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "segnaletica-segnaletica-interna-magazzini",
        "title": "Segnaletica interna magazzini",
        "focus": "Corsie e aree pedonali",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      }
    ],
    "summary": "Planimetria, traffico e supporti. Verifica di visibilit\xE0."
  },
  {
    "id": "urbano",
    "title": "Arredo urbano e parchi giochi",
    "survey": "Destinazione, fasce di et\xE0 e spazi liberi",
    "start": "Tracciamento delle aree di posa",
    "end": "Controllo dei fissaggi",
    "extra": "Opere di fondazione speciali",
    "items": [
      {
        "id": "urbano-panchine-pubbliche",
        "title": "Panchine pubbliche",
        "focus": "Sedute e ancoraggi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-cestini-per-rifiuti",
        "title": "Cestini per rifiuti",
        "focus": "Capienza e raccolta differenziata",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-rastrelliere-biciclette",
        "title": "Rastrelliere biciclette",
        "focus": "Posti e ingombri",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-fontanelle-pubbliche",
        "title": "Fontanelle pubbliche",
        "focus": "Attacchi e scarichi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-pensiline-autobus",
        "title": "Pensiline autobus",
        "focus": "Moduli e sedute",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-dissuasori-pedonali",
        "title": "Dissuasori pedonali",
        "focus": "Passaggi e interassi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-giochi-a-molla",
        "title": "Giochi a molla",
        "focus": "Et\xE0 e supporti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-installazione-altalene",
        "title": "Installazione altalene",
        "focus": "Posti e spazio di oscillazione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-scivoli-per-parchi",
        "title": "Scivoli per parchi",
        "focus": "Altezza di partenza",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-torri-gioco-multifunzione",
        "title": "Torri gioco multifunzione",
        "focus": "Percorsi e piattaforme",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-pavimentazione-antitrauma",
        "title": "Pavimentazione antitrauma",
        "focus": "Spessore e area di caduta",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "urbano-giochi-inclusivi",
        "title": "Giochi inclusivi",
        "focus": "Accessibilit\xE0 e percorsi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-aree-cani",
        "title": "Aree cani",
        "focus": "Recinto e dotazioni",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "urbano-tavoli-da-picnic",
        "title": "Tavoli da picnic",
        "focus": "Postazioni e accessi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-orti-urbani",
        "title": "Orti urbani",
        "focus": "Cassoni e lotti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-bacheche-informative",
        "title": "Bacheche informative",
        "focus": "Formati e protezione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "urbano-ispezione-parchi-giochi",
        "title": "Ispezione parchi giochi",
        "focus": "Inventario e frequenza",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      }
    ],
    "summary": "Destinazione, fasce di et\xE0 e spazi liberi. Controllo dei fissaggi."
  },
  {
    "id": "officina",
    "title": "Carpenteria specialistica",
    "survey": "Disegni, carichi e ambiente di posa",
    "start": "Rilievo dei punti di attacco",
    "end": "Controllo dimensionale",
    "extra": "Trattamenti speciali",
    "items": [
      {
        "id": "officina-passerelle-di-servizio",
        "title": "Passerelle di servizio",
        "focus": "Luce e piano di calpestio",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "officina-grigliati-zincati",
        "title": "Grigliati zincati",
        "focus": "Maglia e spessore",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "officina-botole-di-ispezione",
        "title": "Botole di ispezione",
        "focus": "Luce netta e cerniere",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "officina-scale-alla-marinara",
        "title": "Scale alla marinara",
        "focus": "Altezza di accesso",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "officina-rampe-di-carico",
        "title": "Rampe di carico",
        "focus": "Portata e pendenza",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "officina-balaustre-inox",
        "title": "Balaustre inox",
        "focus": "Montanti e corrimano",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "officina-basamenti-per-macchinari",
        "title": "Basamenti per macchinari",
        "focus": "Fori e appoggi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "officina-staffe-per-impianti",
        "title": "Staffe per impianti",
        "focus": "Interasse supporti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "officina-portali-di-rinforzo",
        "title": "Portali di rinforzo",
        "focus": "Profilati e nodi",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "officina-lamiere-piegate",
        "title": "Lamiere piegate",
        "focus": "Sviluppo e pieghe",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "officina-taglio-laser-conto-terzi",
        "title": "Taglio laser conto terzi",
        "focus": "Spessore e lunghezza tagli",
        "unit": "kg",
        "quantity": 200,
        "price": 1.2
      },
      {
        "id": "officina-zincatura-a-caldo",
        "title": "Zincatura a caldo",
        "focus": "Massa da trattare",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "officina-verniciatura-a-polveri",
        "title": "Verniciatura a polveri",
        "focus": "Superficie e colore",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "officina-sabbiatura-carpenterie",
        "title": "Sabbiatura carpenterie",
        "focus": "Stato del supporto",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "officina-rivestimenti-in-corten",
        "title": "Rivestimenti in corten",
        "focus": "Pannellatura e giunti",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "officina-scaffalature-portapallet",
        "title": "Scaffalature portapallet",
        "focus": "Campate e livelli",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "officina-saldatura-in-opera",
        "title": "Saldatura in opera",
        "focus": "Sviluppo cordoni",
        "unit": "h",
        "quantity": 8,
        "price": 45
      }
    ],
    "summary": "Disegni, carichi e ambiente di posa. Controllo dimensionale."
  },
  {
    "id": "interni-legno",
    "title": "Arredi e finiture su misura",
    "survey": "Vano finito, essenze e ferramenta",
    "start": "Rilievo esecutivo degli ingombri",
    "end": "Registrazione ante e finiture",
    "extra": "Modifiche alle utenze",
    "items": [
      {
        "id": "interni-legno-arredo-sottoscala",
        "title": "Arredo sottoscala",
        "focus": "Profondit\xE0 e vani",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "interni-legno-nicchie-attrezzate",
        "title": "Nicchie attrezzate",
        "focus": "Ripiani e incassi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-parete-tv",
        "title": "Parete TV",
        "focus": "Passacavi e mensole",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-letto-a-scomparsa",
        "title": "Letto a scomparsa",
        "focus": "Meccanismo e apertura",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "interni-legno-testiere-alberghiere",
        "title": "Testiere alberghiere",
        "focus": "Luci e comodini",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-banco-reception",
        "title": "Banco reception",
        "focus": "Postazioni e piano",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-bancone-bar",
        "title": "Bancone bar",
        "focus": "Vani e finitura",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-espositori-museali",
        "title": "Espositori museali",
        "focus": "Teche e accessi",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-tavoli-su-disegno",
        "title": "Tavoli su disegno",
        "focus": "Piano e gambe",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-panche-contenitore",
        "title": "Panche contenitore",
        "focus": "Lunghezza e seduta",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-mensole-sospese",
        "title": "Mensole sospese",
        "focus": "Portata e supporto",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "interni-legno-porte-raso-muro",
        "title": "Porte raso muro",
        "focus": "Controtelaio e finitura",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-pannelli-acustici-in-legno",
        "title": "Pannelli acustici in legno",
        "focus": "Doghe e feltro",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "interni-legno-frangisole-in-legno",
        "title": "Frangisole in legno",
        "focus": "Passo delle lamelle",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "interni-legno-rivestimento-gradini",
        "title": "Rivestimento gradini",
        "focus": "Alzate e pedate",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "interni-legno-restauro-persiane",
        "title": "Restauro persiane",
        "focus": "Lamelle da sostituire",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "interni-legno-ripristino-parquet",
        "title": "Ripristino parquet",
        "focus": "Spessore levigabile",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      }
    ],
    "summary": "Vano finito, essenze e ferramenta. Registrazione ante e finiture."
  },
  {
    "id": "tecnici",
    "title": "Indagini e servizi tecnici",
    "survey": "Planimetrie, accessi e finalit\xE0 della relazione",
    "start": "Definizione dei punti di indagine",
    "end": "Consegna elaborati e risultati",
    "extra": "Prove di laboratorio esterne",
    "items": [
      {
        "id": "tecnici-rilievo-laser-scanner",
        "title": "Rilievo laser scanner",
        "focus": "Stazioni e densit\xE0 della nuvola",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "tecnici-fotogrammetria-da-drone",
        "title": "Fotogrammetria da drone",
        "focus": "Area e risoluzione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-tracciamento-topografico",
        "title": "Tracciamento topografico",
        "focus": "Capisaldi e punti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-riconfinamento-particelle",
        "title": "Riconfinamento particelle",
        "focus": "Vertici e documenti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-indagine-geologica",
        "title": "Indagine geologica",
        "focus": "Sondaggi e stratigrafia",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-prove-penetrometriche",
        "title": "Prove penetrometriche",
        "focus": "Profondit\xE0 e postazioni",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-termografia-involucro",
        "title": "Termografia involucro",
        "focus": "Prospetti ed esposizione",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-prova-di-tenuta-aria",
        "title": "Prova di tenuta aria",
        "focus": "Volume riscaldato",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "tecnici-diagnosi-energetica",
        "title": "Diagnosi energetica",
        "focus": "Consumi e zone",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-certificazione-energetica",
        "title": "Certificazione energetica",
        "focus": "Unit\xE0 e dati impianto",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-valutazione-acustica",
        "title": "Valutazione acustica",
        "focus": "Ricettori e sorgenti",
        "unit": "ml",
        "quantity": 16,
        "price": 32
      },
      {
        "id": "tecnici-prove-di-carico",
        "title": "Prove di carico",
        "focus": "Campate e strumenti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-indagini-pacometriche",
        "title": "Indagini pacometriche",
        "focus": "Superfici da mappare",
        "unit": "mq",
        "quantity": 30,
        "price": 24
      },
      {
        "id": "tecnici-modellazione-bim",
        "title": "Modellazione BIM",
        "focus": "Discipline e dettaglio",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "tecnici-verifica-interferenze-bim",
        "title": "Verifica interferenze BIM",
        "focus": "Modelli da coordinare",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      },
      {
        "id": "tecnici-contabilita-di-cantiere",
        "title": "Contabilit\xE0 di cantiere",
        "focus": "SAL e libretti",
        "unit": "cad",
        "quantity": 2,
        "price": 120
      },
      {
        "id": "tecnici-perizia-danni",
        "title": "Perizia danni",
        "focus": "Locali e cause da esaminare",
        "unit": "corpo",
        "quantity": 1,
        "price": 840
      }
    ],
    "summary": "Planimetrie, accessi e finalit\xE0 della relazione. Consegna elaborati e risultati."
  }
];

// src/lib/moduli-vendita/settori.ts
var settori = [
  {
    id: "costruzioni",
    title: "Nuove costruzioni",
    summary: "Dal progetto alla consegna, con un confine chiaro fra opere, impianti e finiture.",
    survey: "Elaborati aggiornati, superfici per piano e accesso al lotto",
    start: "Allestimento del cantiere",
    end: "Verifica delle opere con il capitolato",
    extra: "Allacciamenti esterni",
    items: [
      {
        id: "costruzioni-villa-chiavi-in-mano",
        title: "Villa chiavi in mano",
        focus: "Capitolato delle finiture e dotazioni",
        unit: "mq",
        quantity: 150,
        price: 1650
      },
      {
        id: "costruzioni-villa-bifamiliare",
        title: "Villa bifamiliare",
        focus: "Divisione delle parti comuni e degli accessi",
        unit: "mq",
        quantity: 260,
        price: 1490
      },
      {
        id: "costruzioni-costruzione-al-grezzo",
        title: "Costruzione al grezzo",
        focus: "Strutture e tamponamenti previsti",
        unit: "mq",
        quantity: 180,
        price: 580
      },
      {
        id: "costruzioni-grezzo-avanzato",
        title: "Grezzo avanzato",
        focus: "Chiusure esterne e predisposizioni impiantistiche",
        unit: "mq",
        quantity: 140,
        price: 940
      },
      {
        id: "costruzioni-palazzina-residenziale",
        title: "Palazzina residenziale",
        focus: "Numero di alloggi e vani comuni",
        unit: "mq",
        quantity: 650,
        price: 1320
      },
      {
        id: "costruzioni-demolizione-e-ricostruzione",
        title: "Demolizione e ricostruzione",
        focus: "Volumi da rimuovere e sagoma del nuovo edificio",
        unit: "mq",
        quantity: 210,
        price: 1750
      },
      {
        id: "costruzioni-ampliamento-abitazione",
        title: "Ampliamento abitazione",
        focus: "Collegamento tra edificio e nuovo volume",
        unit: "mq",
        quantity: 36,
        price: 1560
      },
      {
        id: "costruzioni-sopraelevazione",
        title: "Sopraelevazione",
        focus: "Superficie aggiunta e raccordo con la copertura",
        unit: "mq",
        quantity: 80,
        price: 1620
      },
      {
        id: "costruzioni-garage-e-autorimesse",
        title: "Garage e autorimesse",
        focus: "Posti auto, accessi e rampe",
        unit: "mq",
        quantity: 45,
        price: 830
      },
      {
        id: "costruzioni-costruzione-su-progetto",
        title: "Costruzione su progetto",
        focus: "Revisione del progetto e quantit\xE0 da capitolato",
        unit: "mq",
        quantity: 160,
        price: 1320
      }
    ]
  },
  {
    id: "scavi",
    title: "Scavi e movimento terra",
    summary: "Volumi, distanze di trasporto e destinazione dei materiali incidono sul costo del lavoro.",
    survey: "Quote di progetto, accessi dei mezzi e sottoservizi segnalati",
    start: "Trasferimento dei mezzi sul posto",
    end: "Riscontro delle quantit\xE0 movimentate",
    extra: "Oneri di conferimento",
    items: [
      {
        id: "scavi-scavi-per-fondazioni",
        title: "Scavi per fondazioni",
        focus: "Sezioni e profondit\xE0 di progetto",
        unit: "mc",
        quantity: 180,
        price: 22
      },
      {
        id: "scavi-sbancamento",
        title: "Sbancamento",
        focus: "Confronto fra quote iniziali e finali",
        unit: "mc",
        quantity: 650,
        price: 14
      },
      {
        id: "scavi-demolizioni",
        title: "Demolizioni",
        focus: "Volumi e materiali da separare",
        unit: "mc",
        quantity: 110,
        price: 49
      },
      {
        id: "scavi-trasporto-e-conferimento",
        title: "Trasporto e conferimento",
        focus: "Distanza e tipologia dei materiali",
        unit: "mc",
        quantity: 90,
        price: 32
      },
      {
        id: "scavi-preparazione-del-terreno",
        title: "Preparazione del terreno",
        focus: "Livelli e aree da mantenere",
        unit: "mq",
        quantity: 750,
        price: 6
      },
      {
        id: "scavi-fognature-e-sottoservizi",
        title: "Fognature e sottoservizi",
        focus: "Tracciato, pozzetti e profondit\xE0",
        unit: "ml",
        quantity: 75,
        price: 105
      },
      {
        id: "scavi-drenaggi",
        title: "Drenaggi",
        focus: "Percorso e punto di recapito",
        unit: "ml",
        quantity: 60,
        price: 79
      },
      {
        id: "scavi-muri-di-contenimento",
        title: "Muri di contenimento",
        focus: "Sezioni e sviluppo del muro",
        unit: "mc",
        quantity: 24,
        price: 450
      },
      {
        id: "scavi-sistemazione-piazzali",
        title: "Sistemazione piazzali",
        focus: "Superficie e spessore del fondo",
        unit: "mq",
        quantity: 530,
        price: 25
      },
      {
        id: "scavi-noleggio-mezzi-con-operatore",
        title: "Noleggio mezzi con operatore",
        focus: "Tipo di macchina e ore minime",
        unit: "h",
        quantity: 24,
        price: 90
      }
    ]
  },
  {
    id: "industria",
    title: "Edilizia industriale e capannoni",
    summary: "Organizziamo le lavorazioni intorno ai turni, alle baie di carico e alle aree produttive.",
    survey: "Planimetria dello stabilimento e periodi di fermo disponibili",
    start: "Delimitazione delle aree operative",
    end: "Riconsegna per reparti",
    extra: "Spostamento dei macchinari",
    items: [
      {
        id: "industria-nuovo-capannone",
        title: "Nuovo capannone",
        focus: "Luci libere e altezza utile",
        unit: "mq",
        quantity: 1200,
        price: 560
      },
      {
        id: "industria-ristrutturazione-capannone",
        title: "Ristrutturazione capannone",
        focus: "Reparti interessati e lavorazioni per fase",
        unit: "mq",
        quantity: 820,
        price: 275
      },
      {
        id: "industria-coperture-industriali",
        title: "Coperture industriali",
        focus: "Falde, lucernari e scarichi",
        unit: "mq",
        quantity: 1600,
        price: 74
      },
      {
        id: "industria-pavimenti-industriali",
        title: "Pavimenti industriali",
        focus: "Carichi indicati a progetto e giunti",
        unit: "mq",
        quantity: 1100,
        price: 58
      },
      {
        id: "industria-ampliamento-stabilimento",
        title: "Ampliamento stabilimento",
        focus: "Raccordi con il fabbricato esistente",
        unit: "mq",
        quantity: 480,
        price: 630
      },
      {
        id: "industria-soppalchi-industriali",
        title: "Soppalchi industriali",
        focus: "Ingombri e portate di progetto",
        unit: "mq",
        quantity: 185,
        price: 315
      },
      {
        id: "industria-coibentazione-industriale",
        title: "Coibentazione industriale",
        focus: "Superfici disperdenti e spessori",
        unit: "mq",
        quantity: 640,
        price: 68
      },
      {
        id: "industria-portoni-industriali",
        title: "Portoni industriali",
        focus: "Luce netta e frequenza dei passaggi",
        unit: "cad",
        quantity: 4,
        price: 3900
      },
      {
        id: "industria-magazzini-e-logistica",
        title: "Magazzini e logistica",
        focus: "Corsie di manovra e zone di carico",
        unit: "mq",
        quantity: 710,
        price: 345
      },
      {
        id: "industria-manutenzione-stabilimenti",
        title: "Manutenzione stabilimenti",
        focus: "Reparti e finestre di intervento",
        unit: "h",
        quantity: 36,
        price: 56
      }
    ]
  },
  {
    id: "metallo",
    title: "Fabbri e carpenteria metallica",
    summary: "Dal disegno su misura alla posa, definiamo finiture e punti di raccordo.",
    survey: "Misure sul posto, supporti e disegno approvato",
    start: "Preparazione in officina",
    end: "Controllo di misure e finiture",
    extra: "Motorizzazioni e collegamenti elettrici",
    items: [
      {
        id: "metallo-cancelli-carrabili-e-pedonali",
        title: "Cancelli carrabili e pedonali",
        focus: "Luce del passaggio e spazio di apertura",
        unit: "cad",
        quantity: 2,
        price: 2150
      },
      {
        id: "metallo-recinzioni-metalliche",
        title: "Recinzioni metalliche",
        focus: "Interassi e dislivelli lungo il confine",
        unit: "ml",
        quantity: 52,
        price: 156
      },
      {
        id: "metallo-ringhiere-e-parapetti",
        title: "Ringhiere e parapetti",
        focus: "Sviluppo e finitura dei corrimano",
        unit: "ml",
        quantity: 25,
        price: 245
      },
      {
        id: "metallo-scale-in-ferro",
        title: "Scale in ferro",
        focus: "Dislivello e ingombro della rampa",
        unit: "cad",
        quantity: 1,
        price: 6400
      },
      {
        id: "metallo-soppalchi-in-acciaio",
        title: "Soppalchi in acciaio",
        focus: "Superficie e appoggi di progetto",
        unit: "mq",
        quantity: 42,
        price: 380
      },
      {
        id: "metallo-strutture-metalliche",
        title: "Strutture metalliche",
        focus: "Peso da distinta e tipi di profilo",
        unit: "kg",
        quantity: 2400,
        price: 6
      },
      {
        id: "metallo-pensiline",
        title: "Pensiline",
        focus: "Sporgenza e raccordi alla parete",
        unit: "mq",
        quantity: 12,
        price: 410
      },
      {
        id: "metallo-tettoie-metalliche",
        title: "Tettoie metalliche",
        focus: "Area coperta e raccolta delle acque",
        unit: "mq",
        quantity: 45,
        price: 265
      },
      {
        id: "metallo-inferriate-su-misura",
        title: "Inferriate su misura",
        focus: "Vani e parti apribili",
        unit: "cad",
        quantity: 5,
        price: 620
      },
      {
        id: "metallo-cancelli-automatici",
        title: "Cancelli automatici",
        focus: "Corsa e predisposizioni disponibili",
        unit: "cad",
        quantity: 1,
        price: 3750
      },
      {
        id: "metallo-carpenteria-su-disegno",
        title: "Carpenteria su disegno",
        focus: "Distinta dei pezzi e trattamenti",
        unit: "kg",
        quantity: 720,
        price: 8
      },
      {
        id: "metallo-riparazioni-metalliche",
        title: "Riparazioni metalliche",
        focus: "Elementi da recuperare e ricambi",
        unit: "h",
        quantity: 12,
        price: 55
      }
    ]
  },
  {
    id: "legno",
    title: "Case in legno e prefabbricati",
    summary: "Definiamo cosa arriva pronto in cantiere e quali opere completare sul posto.",
    survey: "Elaborati esecutivi, piano di appoggio e accesso per la consegna",
    start: "Organizzazione della consegna dei moduli",
    end: "Verifica dei raccordi fra elementi",
    extra: "Opere di fondazione",
    items: [
      {
        id: "legno-casa-in-legno-chiavi-in-mano",
        title: "Casa in legno chiavi in mano",
        focus: "Pacchetto delle pareti e finiture",
        unit: "mq",
        quantity: 135,
        price: 1790
      },
      {
        id: "legno-casa-a-telaio",
        title: "Casa a telaio",
        focus: "Stratigrafia e rivestimenti esterni",
        unit: "mq",
        quantity: 148,
        price: 1130
      },
      {
        id: "legno-casa-in-xlam",
        title: "Casa in XLAM",
        focus: "Dimensioni dei pannelli e schema delle aperture",
        unit: "mq",
        quantity: 120,
        price: 1240
      },
      {
        id: "legno-modulo-abitativo-prefabbricato",
        title: "Modulo abitativo prefabbricato",
        focus: "Moduli e dotazioni interne",
        unit: "cad",
        quantity: 2,
        price: 38500
      },
      {
        id: "legno-ampliamento-in-legno",
        title: "Ampliamento in legno",
        focus: "Giunto fra i due edifici",
        unit: "mq",
        quantity: 42,
        price: 1350
      },
      {
        id: "legno-sopraelevazione-in-legno",
        title: "Sopraelevazione in legno",
        focus: "Ingombro e raccordo con il vano scala",
        unit: "mq",
        quantity: 90,
        price: 1450
      },
      {
        id: "legno-bungalow-prefabbricato",
        title: "Bungalow prefabbricato",
        focus: "Distribuzione e dotazioni per unit\xE0",
        unit: "cad",
        quantity: 3,
        price: 26700
      },
      {
        id: "legno-garage-prefabbricato",
        title: "Garage prefabbricato",
        focus: "Dimensioni utili e porte",
        unit: "mq",
        quantity: 32,
        price: 690
      }
    ]
  },
  {
    id: "strade",
    title: "Asfalti e opere stradali",
    summary: "Separiamo preparazione del fondo, strati di finitura e ripristini lungo il tracciato.",
    survey: "Sezioni, traffico previsto e tratti accessibili",
    start: "Trasferimento delle macchine operatrici",
    end: "Verifica delle superfici finite",
    extra: "Modifiche ai sottoservizi",
    items: [
      {
        id: "strade-asfaltatura-strade",
        title: "Asfaltatura strade",
        focus: "Estensione e spessori degli strati",
        unit: "mq",
        quantity: 1900,
        price: 24
      },
      {
        id: "strade-rifacimento-asfalto",
        title: "Rifacimento asfalto",
        focus: "Profondit\xE0 di fresatura",
        unit: "mq",
        quantity: 850,
        price: 31
      },
      {
        id: "strade-piazzali-carrabili",
        title: "Piazzali carrabili",
        focus: "Carichi e accessi dei mezzi",
        unit: "mq",
        quantity: 1450,
        price: 35
      },
      {
        id: "strade-parcheggi",
        title: "Parcheggi",
        focus: "Stalli e corsie di circolazione",
        unit: "mq",
        quantity: 780,
        price: 29
      },
      {
        id: "strade-marciapiedi",
        title: "Marciapiedi",
        focus: "Sviluppo e raccordi agli accessi",
        unit: "mq",
        quantity: 210,
        price: 72
      },
      {
        id: "strade-cordoli-stradali",
        title: "Cordoli stradali",
        focus: "Sezioni e tratti curvi",
        unit: "ml",
        quantity: 130,
        price: 42
      },
      {
        id: "strade-segnaletica-orizzontale",
        title: "Segnaletica orizzontale",
        focus: "Tipo e lunghezza delle linee",
        unit: "ml",
        quantity: 480,
        price: 5
      },
      {
        id: "strade-ripristini-dopo-scavo",
        title: "Ripristini dopo scavo",
        focus: "Larghezza della fascia da ripristinare",
        unit: "mq",
        quantity: 170,
        price: 46
      }
    ]
  },
  {
    id: "risanamento",
    title: "Impermeabilizzazioni e risanamenti",
    summary: "Distinguiamo il rilievo delle cause dai lavori sulle superfici interessate.",
    survey: "Mappa dei fenomeni, stato del supporto e scarichi",
    start: "Preparazione delle aree interessate",
    end: "Documentazione delle zone trattate",
    extra: "Ripristini estetici nelle zone vicine",
    items: [
      {
        id: "risanamento-terrazzo-con-demolizione",
        title: "Terrazzo con demolizione",
        focus: "Strati da rimuovere e quote delle soglie",
        unit: "mq",
        quantity: 64,
        price: 146
      },
      {
        id: "risanamento-terrazzo-senza-demolizione",
        title: "Terrazzo senza demolizione",
        focus: "Compatibilit\xE0 del rivestimento esistente",
        unit: "mq",
        quantity: 58,
        price: 69
      },
      {
        id: "risanamento-impermeabilizzazione-balconi",
        title: "Impermeabilizzazione balconi",
        focus: "Bordi, soglie e gocciolatoi",
        unit: "mq",
        quantity: 22,
        price: 93
      },
      {
        id: "risanamento-protezione-delle-fondazioni",
        title: "Protezione delle fondazioni",
        focus: "Porzioni interrate accessibili",
        unit: "mq",
        quantity: 94,
        price: 67
      },
      {
        id: "risanamento-cantine-e-seminterrati",
        title: "Cantine e seminterrati",
        focus: "Estensione dei fenomeni sulle pareti",
        unit: "mq",
        quantity: 85,
        price: 82
      },
      {
        id: "risanamento-umidita-di-risalita",
        title: "Umidit\xE0 di risalita",
        focus: "Spessori e tipologia delle murature",
        unit: "ml",
        quantity: 32,
        price: 115
      },
      {
        id: "risanamento-infiltrazioni-localizzate",
        title: "Infiltrazioni localizzate",
        focus: "Punti di ingresso da accertare",
        unit: "cad",
        quantity: 3,
        price: 315
      },
      {
        id: "risanamento-membrane-industriali",
        title: "Membrane industriali",
        focus: "Giunti, risvolti e attraversamenti",
        unit: "mq",
        quantity: 1050,
        price: 48
      },
      {
        id: "risanamento-vasche-e-serbatoi",
        title: "Vasche e serbatoi",
        focus: "Uso previsto e superfici interne",
        unit: "mq",
        quantity: 67,
        price: 92
      },
      {
        id: "risanamento-ricerca-perdite",
        title: "Ricerca perdite",
        focus: "Tratti da esaminare e prove concordate",
        unit: "h",
        quantity: 6,
        price: 69
      }
    ]
  },
  {
    id: "condomini",
    title: "Condomini e parti comuni",
    summary: "Una proposta per l\u2019assemblea con lavori per zona e tempi di accesso condivisi.",
    survey: "Scale, unit\xE0 coinvolte e fasce orarie concordate",
    start: "Avvisi e protezioni dei passaggi comuni",
    end: "Sopralluogo finale con il referente",
    extra: "Lavori nelle propriet\xE0 private",
    items: [
      {
        id: "condomini-rinnovo-androne",
        title: "Rinnovo androne",
        focus: "Pavimenti e pareti da conservare",
        unit: "mq",
        quantity: 54,
        price: 145
      },
      {
        id: "condomini-tinteggiatura-vano-scala",
        title: "Tinteggiatura vano scala",
        focus: "Piani, rampe e pianerottoli",
        unit: "mq",
        quantity: 420,
        price: 16
      },
      {
        id: "condomini-cortile-condominiale",
        title: "Cortile condominiale",
        focus: "Percorsi pedonali e accessi ai box",
        unit: "mq",
        quantity: 340,
        price: 74
      },
      {
        id: "condomini-autorimessa-comune",
        title: "Autorimessa comune",
        focus: "Posti auto e fasi di chiusura",
        unit: "mq",
        quantity: 560,
        price: 58
      },
      {
        id: "condomini-lastrico-solare",
        title: "Lastrico solare",
        focus: "Zone di accesso e scarichi",
        unit: "mq",
        quantity: 290,
        price: 108
      },
      {
        id: "condomini-colonne-di-scarico",
        title: "Colonne di scarico",
        focus: "Piani serviti e punti di accesso",
        unit: "ml",
        quantity: 48,
        price: 149
      },
      {
        id: "condomini-illuminazione-parti-comuni",
        title: "Illuminazione parti comuni",
        focus: "Punti luce e comandi",
        unit: "cad",
        quantity: 32,
        price: 130
      },
      {
        id: "condomini-recupero-balconi-in-serie",
        title: "Recupero balconi in serie",
        focus: "Numero e stato dei singoli balconi",
        unit: "cad",
        quantity: 16,
        price: 1800
      },
      {
        id: "condomini-manutenzione-condominiale",
        title: "Manutenzione condominiale",
        focus: "Numero di visite e aree comuni",
        unit: "cad",
        quantity: 12,
        price: 235
      },
      {
        id: "condomini-interventi-per-l-assemblea",
        title: "Interventi per l\u2019assemblea",
        focus: "Lotti prioritari e alternative da votare",
        unit: "corpo",
        quantity: 1,
        price: 15600
      }
    ]
  },
  {
    id: "strutture",
    title: "Consolidamenti e strutture",
    summary: "Dal quadro dei dissesti alle opere indicate dal progettista, con controlli per ogni zona.",
    survey: "Relazione tecnica ed elementi identificati nelle tavole",
    start: "Rilievo dei punti di intervento",
    end: "Confronto con gli elaborati di progetto",
    extra: "Indagini e prove specialistiche",
    items: [
      {
        id: "strutture-consolidamento-fondazioni",
        title: "Consolidamento fondazioni",
        focus: "Tratti di fondazione interessati",
        unit: "ml",
        quantity: 26,
        price: 710
      },
      {
        id: "strutture-rinforzo-murature",
        title: "Rinforzo murature",
        focus: "Tipologia e spessori dei paramenti",
        unit: "mq",
        quantity: 120,
        price: 155
      },
      {
        id: "strutture-rinforzo-solai",
        title: "Rinforzo solai",
        focus: "Luci e appoggi indicati nel progetto",
        unit: "mq",
        quantity: 93,
        price: 215
      },
      {
        id: "strutture-recupero-calcestruzzo",
        title: "Recupero calcestruzzo",
        focus: "Estensione del degrado",
        unit: "mq",
        quantity: 76,
        price: 142
      },
      {
        id: "strutture-miglioramento-sismico",
        title: "Miglioramento sismico",
        focus: "Elementi identificati nella relazione",
        unit: "corpo",
        quantity: 1,
        price: 36500
      },
      {
        id: "strutture-cerchiature-strutturali",
        title: "Cerchiature strutturali",
        focus: "Vani e misure dei telai",
        unit: "cad",
        quantity: 3,
        price: 2850
      },
      {
        id: "strutture-ripristino-travi-e-pilastri",
        title: "Ripristino travi e pilastri",
        focus: "Numero di elementi e sezioni",
        unit: "cad",
        quantity: 8,
        price: 980
      },
      {
        id: "strutture-monitoraggio-fessure",
        title: "Monitoraggio fessure",
        focus: "Punti di osservazione e frequenza",
        unit: "cad",
        quantity: 6,
        price: 190
      }
    ]
  },
  {
    id: "ponteggi",
    title: "Ponteggi e noleggi",
    summary: "Separiamo i costi di montaggio dalle giornate di utilizzo e dalle eventuali proroghe.",
    survey: "Accessi, ingombri, durata prevista e spazio di deposito",
    start: "Trasporto di andata",
    end: "Ritiro e riscontro delle dotazioni",
    extra: "Proroghe oltre il periodo concordato",
    items: [
      {
        id: "ponteggi-ponteggio-di-facciata",
        title: "Ponteggio di facciata",
        focus: "Superficie per il primo mese inclusa nel prezzo a misura",
        unit: "mq",
        quantity: 450,
        price: 24
      },
      {
        id: "ponteggi-ponteggio-multidirezionale",
        title: "Ponteggio multidirezionale",
        focus: "Sviluppo su geometrie irregolari per il primo mese",
        unit: "mq",
        quantity: 310,
        price: 34
      },
      {
        id: "ponteggi-noleggio-mensile-ponteggio",
        title: "Noleggio mensile ponteggio",
        focus: "Superficie gi\xE0 montata per un mese aggiuntivo",
        unit: "mq",
        quantity: 460,
        price: 4
      },
      {
        id: "ponteggi-piattaforma-aerea",
        title: "Piattaforma aerea",
        focus: "Ore di impiego e accessibilit\xE0",
        unit: "h",
        quantity: 16,
        price: 83
      },
      {
        id: "ponteggi-trabattelli",
        title: "Trabattelli",
        focus: "Numero di unit\xE0 per settimana",
        unit: "cad",
        quantity: 3,
        price: 145
      },
      {
        id: "ponteggi-noleggio-macchine-edili",
        title: "Noleggio macchine edili",
        focus: "Ore di utilizzo e accessori",
        unit: "h",
        quantity: 40,
        price: 46
      },
      {
        id: "ponteggi-coperture-provvisorie",
        title: "Coperture provvisorie",
        focus: "Superficie coperta per il primo mese",
        unit: "mq",
        quantity: 185,
        price: 48
      }
    ]
  },
  {
    id: "antincendio",
    title: "Impianti antincendio",
    summary: "Le dotazioni sono organizzate per zona e per riferimento al progetto specialistico.",
    survey: "Inventario dei dispositivi ed elaborati disponibili",
    start: "Censimento delle posizioni",
    end: "Riepilogo delle dotazioni per zona",
    extra: "Pratiche e incarichi professionali",
    items: [
      {
        id: "antincendio-rete-idranti",
        title: "Rete idranti",
        focus: "Sviluppo indicato nel progetto",
        unit: "ml",
        quantity: 150,
        price: 92
      },
      {
        id: "antincendio-impianto-sprinkler",
        title: "Impianto sprinkler",
        focus: "Zone e punti previsti a progetto",
        unit: "cad",
        quantity: 96,
        price: 146
      },
      {
        id: "antincendio-rivelazione-incendi",
        title: "Rivelazione incendi",
        focus: "Numero dei punti per reparto",
        unit: "cad",
        quantity: 48,
        price: 152
      },
      {
        id: "antincendio-porte-tagliafuoco",
        title: "Porte tagliafuoco",
        focus: "Dimensioni dei vani e finiture",
        unit: "cad",
        quantity: 9,
        price: 960
      },
      {
        id: "antincendio-fornitura-estintori",
        title: "Fornitura estintori",
        focus: "Dotazioni da distinta",
        unit: "cad",
        quantity: 24,
        price: 94
      },
      {
        id: "antincendio-manutenzione-antincendio",
        title: "Manutenzione antincendio",
        focus: "Numero dei dispositivi in inventario",
        unit: "cad",
        quantity: 50,
        price: 29
      },
      {
        id: "antincendio-compartimentazioni",
        title: "Compartimentazioni",
        focus: "Superfici da elaborati specialistici",
        unit: "mq",
        quantity: 140,
        price: 117
      }
    ]
  },
  {
    id: "ascensori",
    title: "Ascensori e accessibilit\xE0",
    summary: "Confrontiamo ingombri disponibili, livelli serviti e opere accessorie.",
    survey: "Dislivelli, accessi ai piani e dimensioni del vano",
    start: "Rilievo del percorso",
    end: "Consegna dei documenti previsti",
    extra: "Adeguamenti edili esterni al vano",
    items: [
      {
        id: "ascensori-ascensore-condominiale",
        title: "Ascensore condominiale",
        focus: "Fermate e dimensione della cabina",
        unit: "cad",
        quantity: 1,
        price: 34500
      },
      {
        id: "ascensori-ascensore-esterno",
        title: "Ascensore esterno",
        focus: "Ingombro del castelletto e accessi",
        unit: "cad",
        quantity: 1,
        price: 48500
      },
      {
        id: "ascensori-piattaforma-elevatrice",
        title: "Piattaforma elevatrice",
        focus: "Dislivello e area di manovra",
        unit: "cad",
        quantity: 1,
        price: 12900
      },
      {
        id: "ascensori-servoscala",
        title: "Servoscala",
        focus: "Rampe e pianerottoli",
        unit: "cad",
        quantity: 1,
        price: 8450
      },
      {
        id: "ascensori-ammodernamento-ascensore",
        title: "Ammodernamento ascensore",
        focus: "Componenti da conservare",
        unit: "cad",
        quantity: 1,
        price: 16300
      },
      {
        id: "ascensori-manutenzione-ascensori",
        title: "Manutenzione ascensori",
        focus: "Numero di passaggi concordati",
        unit: "cad",
        quantity: 6,
        price: 210
      }
    ]
  },
  {
    id: "falegnameria",
    title: "Falegnameria e arredi",
    summary: "Dal rilievo alla scelta di essenze, ferramenta e finiture su campione.",
    survey: "Pareti fuori squadra, ingombri e punti impianto",
    start: "Rilievo e disegno esecutivo",
    end: "Regolazione e verifica delle finiture",
    extra: "Modifiche alle prese e agli impianti",
    items: [
      {
        id: "falegnameria-cucina-su-misura",
        title: "Cucina su misura",
        focus: "Sviluppo delle basi e colonne",
        unit: "ml",
        quantity: 6,
        price: 1480
      },
      {
        id: "falegnameria-armadio-a-muro",
        title: "Armadio a muro",
        focus: "Larghezza utile e apertura delle ante",
        unit: "ml",
        quantity: 4,
        price: 910
      },
      {
        id: "falegnameria-cabina-armadio",
        title: "Cabina armadio",
        focus: "Moduli e accessori interni",
        unit: "ml",
        quantity: 7,
        price: 680
      },
      {
        id: "falegnameria-libreria-su-misura",
        title: "Libreria su misura",
        focus: "Campate e profondit\xE0 dei ripiani",
        unit: "mq",
        quantity: 10,
        price: 540
      },
      {
        id: "falegnameria-mobile-bagno",
        title: "Mobile bagno",
        focus: "Posizione degli scarichi",
        unit: "cad",
        quantity: 2,
        price: 1250
      },
      {
        id: "falegnameria-boiserie",
        title: "Boiserie",
        focus: "Raccordi con porte e prese",
        unit: "mq",
        quantity: 28,
        price: 245
      },
      {
        id: "falegnameria-scala-in-legno",
        title: "Scala in legno",
        focus: "Numero e forma dei gradini",
        unit: "cad",
        quantity: 15,
        price: 290
      },
      {
        id: "falegnameria-arredi-per-negozi",
        title: "Arredi per negozi",
        focus: "Banchi e moduli espositivi",
        unit: "ml",
        quantity: 12,
        price: 1050
      },
      {
        id: "falegnameria-arredi-per-uffici",
        title: "Arredi per uffici",
        focus: "Numero e configurazione delle postazioni",
        unit: "cad",
        quantity: 14,
        price: 830
      },
      {
        id: "falegnameria-restauro-mobili",
        title: "Restauro mobili",
        focus: "Stato delle superfici e ferramenta",
        unit: "h",
        quantity: 26,
        price: 53
      }
    ]
  },
  {
    id: "pulizie",
    title: "Pulizie professionali",
    summary: "Programmiamo gli interventi in base alle superfici e alla disponibilit\xE0 dei locali.",
    survey: "Materiali delicati, aree occupate e orari di accesso",
    start: "Preparazione di prodotti e attrezzature",
    end: "Controllo finale con il referente",
    extra: "Rimozione di macerie e rifiuti speciali",
    items: [
      {
        id: "pulizie-pulizia-di-fine-cantiere",
        title: "Pulizia di fine cantiere",
        focus: "Residui di lavorazione e superfici",
        unit: "mq",
        quantity: 180,
        price: 6
      },
      {
        id: "pulizie-pulizia-post-ristrutturazione",
        title: "Pulizia post ristrutturazione",
        focus: "Arredi presenti e protezioni",
        unit: "mq",
        quantity: 110,
        price: 7
      },
      {
        id: "pulizie-pulizia-uffici",
        title: "Pulizia uffici",
        focus: "Ore mensili e fasce di accesso",
        unit: "h",
        quantity: 48,
        price: 26
      },
      {
        id: "pulizie-pulizia-condomini",
        title: "Pulizia condomini",
        focus: "Passaggi mensili e piani serviti",
        unit: "cad",
        quantity: 8,
        price: 68
      },
      {
        id: "pulizie-pulizie-industriali",
        title: "Pulizie industriali",
        focus: "Superficie libera dai macchinari",
        unit: "mq",
        quantity: 1600,
        price: 3
      },
      {
        id: "pulizie-vetri-e-vetrate",
        title: "Vetri e vetrate",
        focus: "Superfici accessibili per lato",
        unit: "mq",
        quantity: 94,
        price: 5
      },
      {
        id: "pulizie-trattamento-pavimenti",
        title: "Trattamento pavimenti",
        focus: "Materiale e stato della finitura",
        unit: "mq",
        quantity: 210,
        price: 9
      }
    ]
  },
  {
    id: "studi",
    title: "Studi tecnici e progettazione",
    summary: "Per ogni incarico indichiamo elaborati, revisioni e modalit\xE0 di consegna.",
    survey: "Documentazione disponibile, obiettivi e referenti",
    start: "Raccolta e verifica dei documenti",
    end: "Consegna e presentazione degli elaborati",
    extra: "Diritti di segreteria e incarichi a terzi",
    items: [
      {
        id: "studi-rilievo-architettonico",
        title: "Rilievo architettonico",
        focus: "Superficie da restituire in pianta",
        unit: "mq",
        quantity: 210,
        price: 5
      },
      {
        id: "studi-studio-di-fattibilita",
        title: "Studio di fattibilit\xE0",
        focus: "Alternative da confrontare",
        unit: "corpo",
        quantity: 1,
        price: 1450
      },
      {
        id: "studi-progettazione-architettonica",
        title: "Progettazione architettonica",
        focus: "Fasi e tavole richieste",
        unit: "corpo",
        quantity: 1,
        price: 6500
      },
      {
        id: "studi-progettazione-strutturale",
        title: "Progettazione strutturale",
        focus: "Opere e livelli di dettaglio",
        unit: "corpo",
        quantity: 1,
        price: 4800
      },
      {
        id: "studi-progettazione-impiantistica",
        title: "Progettazione impiantistica",
        focus: "Discipline e schemi inclusi",
        unit: "corpo",
        quantity: 1,
        price: 3150
      },
      {
        id: "studi-direzione-lavori",
        title: "Direzione lavori",
        focus: "Visite programmate in cantiere",
        unit: "cad",
        quantity: 16,
        price: 240
      },
      {
        id: "studi-coordinamento-sicurezza",
        title: "Coordinamento sicurezza",
        focus: "Fasi e durata dell\u2019incarico",
        unit: "corpo",
        quantity: 1,
        price: 2900
      },
      {
        id: "studi-pratiche-edilizie",
        title: "Pratiche edilizie",
        focus: "Procedimento e allegati richiesti",
        unit: "corpo",
        quantity: 1,
        price: 1780
      },
      {
        id: "studi-aggiornamento-catastale",
        title: "Aggiornamento catastale",
        focus: "Unit\xE0 da aggiornare",
        unit: "cad",
        quantity: 3,
        price: 590
      },
      {
        id: "studi-computo-metrico-e-capitolato",
        title: "Computo metrico e capitolato",
        focus: "Capitoli e livello di dettaglio",
        unit: "corpo",
        quantity: 1,
        price: 1680
      }
    ]
  },
  ...settoriServizi
];
var fotoSettore = (id) => "/pdf-stock/settori/" + id + ".jpg";
var copertineArea = /* @__PURE__ */ new Set([
  "costruzioni-costruzione-al-grezzo",
  "scavi-sbancamento",
  "industria-nuovo-capannone",
  "metallo-scale-in-ferro",
  "legno-casa-a-telaio",
  "strade-asfaltatura-strade",
  "risanamento-terrazzo-senza-demolizione",
  "condomini-cortile-condominiale",
  "strutture-miglioramento-sismico",
  "ponteggi-ponteggio-di-facciata",
  "antincendio-impianto-sprinkler",
  "ascensori-ascensore-condominiale",
  "falegnameria-libreria-su-misura",
  "pulizie-pulizia-di-fine-cantiere",
  "studi-progettazione-architettonica"
]);
var specialita = settori.flatMap(
  (area) => Array.from(area.items).map((item) => ({
    ...item,
    area,
    cover: copertineArea.has(item.id) ? fotoSettore(area.id) : `/pdf-stock/interventi/${item.id}.jpg`
  }))
);
var indice = new Map(
  specialita.map((s) => [s.id, s])
);

// src/lib/moduli-vendita/areas.ts
var intervention = (id, title, summary, ...fields) => ({ id, title, summary, fields, status: "planned" });
var SALES_AREAS = [
  { id: "serramenti", title: "Serramenti", sourceModule: "serramenti", summary: "Finestre, oscuranti, porte e protezione dagli insetti.", interventions: [
    intervention("finestre", "Finestre e portefinestre", "Sostituzione o nuova installazione di infissi su misura.", "Misure e quantit\xE0", "Materiale, apertura e vetro", "Prestazioni richieste", "Rimozione e posa"),
    intervention("persiane", "Persiane e scuri", "Oscuranti esterni, ferramenta e sistemi di fissaggio.", "Misure e aperture", "Materiale e lamelle", "Ferramenta e colore", "Fissaggi e posa"),
    intervention("avvolgibili", "Avvolgibili e cassonetti", "Sostituzione o installazione di teli, guide e cassonetti.", "Dimensioni e materiale del telo", "Cassonetto e guide", "Motorizzazione", "Smontaggio e installazione"),
    intervention("zanzariere", "Zanzariere", "Soluzioni su misura per finestre e portefinestre.", "Misure e quantit\xE0", "Tipologia di apertura", "Rete e colore", "Installazione"),
    intervention("porte-ingresso", "Porte d'ingresso e blindate", "Ingresso, chiusure e rivestimenti personalizzati.", "Dimensioni e apertura", "Prestazioni e serratura", "Rivestimenti e accessori", "Rimozione e posa"),
    intervention("porte-interne", "Porte interne", "Porte a battente, scorrevoli e relativi accessori.", "Vano e misure", "Apertura e telaio", "Finiture e maniglie", "Posa e ripristini"),
    intervention("combinato", "Intervento combinato", "Struttura prevista per riunire pi\xF9 lavorazioni della stessa area in una sola offerta.", "Interventi da includere", "Abbinamenti per vano", "Lavorazioni comuni", "Riepilogo unico"),
    intervention("portoni-garage", "Portoni garage", "Sezionale, basculante o scorrevole con motore e sicurezze.", "Vano e spazio interno", "Tipo e pannelli", "Motore e sicurezze", "Posa e sblocco manuale"),
    intervention("grate", "Grate e inferriate", "Grate fisse o apribili per la sicurezza delle aperture.", "Vani e accessi", "Fissa o apribile", "Disegno e serratura", "Ancoraggi e posa")
  ] },
  { id: "tetti", title: "Tetti", sourceModule: "tetti", summary: "Rifacimenti, ripasso, isolamento e manutenzione delle coperture.", interventions: [
    intervention("rifacimento", "Rifacimento completo del tetto", "Dalla rimozione della copertura alla nuova stratigrafia.", "Superficie e geometria", "Stratigrafia e manto", "Demolizioni e smaltimenti", "Accessi e opere provvisionali"),
    intervention("ripasso", "Ripasso del tetto", "Recupero del manto riutilizzabile e sostituzioni necessarie.", "Superficie da ripassare", "Stato del manto", "Elementi da recuperare e sostituire", "Colmi, raccordi e accessi"),
    intervention("riparazioni", "Riparazioni e infiltrazioni", "Interventi localizzati, con perimetro ed esclusioni espliciti.", "Zone e difetti rilevati", "Diagnosi e sopralluogo", "Lavorazioni localizzate", "Accessi e verifiche finali"),
    intervention("isolamento", "Isolamento tetto e sottotetto", "Coibentazione della copertura o del solaio sottotetto.", "Superficie e supporto", "Materiale e spessore", "Raccordi e continuit\xE0", "Finiture e accessibilit\xE0"),
    intervention("impermeabilizzazione", "Coperture piane e terrazzi", "Preparazione e impermeabilizzazione delle superfici.", "Superficie e pendenze", "Stato del supporto", "Sistema impermeabilizzante", "Scarichi e risvolti"),
    intervention("lattoneria", "Grondaie e lattoneria", "Canali, pluviali, scossaline e raccordi.", "Sviluppi in metri lineari", "Materiale e sezioni", "Raccordi e pezzi speciali", "Accessi e montaggio"),
    intervention("amianto", "Bonifica amianto", "Rimozione o incapsulamento del cemento-amianto, con procedura e smaltimento.", "Superfici da bonificare", "Stato delle lastre", "Rimozione o incapsulamento", "Smaltimento e documenti"),
    intervention("linea-vita", "Linea vita e anticaduta", "Ancoraggi e percorsi certificati per accedere in sicurezza alla copertura.", "Percorsi e ancoraggi", "Struttura di fissaggio", "Posa e raccordi", "Elaborato e certificazione"),
    intervention("lucernari", "Lucernari e finestre da tetto", "Aperture nel manto con raccordi a tenuta, oscuranti e finiture.", "Numero e posizione", "Tipo di manto", "Raccordi impermeabili", "Oscuranti e sguinci")
  ] },
  { id: "ristrutturazioni", title: "Ristrutturazioni", sourceModule: "ristrutturazione", summary: "Lavori completi o parziali, organizzati per ambienti e capitoli.", interventions: [
    intervention("completa", "Ristrutturazione completa", "Un progetto coordinato per l'intera abitazione.", "Ambienti e superfici", "Demolizioni e opere edili", "Impianti e finiture", "Fasi, inclusioni ed esclusioni"),
    intervention("parziale", "Ristrutturazione parziale", "Solo gli ambienti e le lavorazioni scelti dal cliente.", "Ambienti interessati", "Lavorazioni da includere", "Elementi da conservare", "Protezione e ripristini"),
    intervention("commerciale", "Negozi e uffici", "Rinnovo degli spazi destinati all'attivit\xE0.", "Uso e superfici", "Distribuzione degli spazi", "Impianti e allestimenti", "Vincoli operativi e fasi"),
    intervention("spazi", "Redistribuzione degli spazi", "Demolizioni, nuove pareti e opere connesse.", "Stato attuale e progetto", "Pareti e aperture", "Spostamenti impianti", "Ripristini e finiture"),
    intervention("computo", "Intervento a computo", "Composizione libera per capitoli e quantit\xE0.", "Capitoli", "Voci e unit\xE0 di misura", "Quantit\xE0 e lavorazioni", "Inclusioni ed esclusioni"),
    intervention("cucina", "Rifacimento cucina", "Impianti, rivestimenti e predisposizioni per la nuova cucina.", "Nuovo layout", "Impianti da spostare", "Rivestimenti e pavimento", "Predisposizioni"),
    intervention("sottotetto", "Mansarda e sottotetto", "Recupero abitabile: isolamento, luce e impianti.", "Requisiti di abitabilit\xE0", "Isolamento della falda", "Finestre e impianti", "Finiture"),
    intervention("aperture-portanti", "Aperture nei muri portanti", "Nuove aperture con rinforzo, su progetto del tecnico.", "Muro da aprire", "Progetto e calcoli", "Rinforzo (cerchiatura)", "Ripristini"),
    intervention("condominio", "Parti comuni del condominio", "Androni, scale e parti comuni, per fasi.", "Parti comuni interessate", "Accessi e sicurezza", "Fasi", "Referente"),
    intervention("montascale", "Montascale e piattaforme", "Montascale, servoscala e piattaforme elevatrici.", "Esigenza d'uso", "Scala reale", "Alimentazione", "Collaudo")
  ] },
  {
    id: "sport",
    title: "Sport e impianti sportivi",
    sourceModule: "ristrutturazione",
    summary: "Costruzione, riqualificazione, rifacimento e manutenzione di campi e strutture sportive.",
    interventions: sports.map((s) => intervention(s.id, s.name, s.subtitle, s.survey, s.design, s.work, s.check))
  },
  { id: "pareti-soffitti", title: "Pareti e soffitti", sourceModule: "ristrutturazione", summary: "Pittura, carta da parati, cartongesso e risanamento delle pareti.", interventions: [
    intervention("tinteggiatura-interna", "Tinteggiatura interna", "Preparazione del fondo e mani di finitura sulle pareti indicate.", "Superfici da tinteggiare", "Stato del fondo", "Tinta e finitura", "Protezioni e pulizia"),
    intervention("carta-da-parati", "Carta da parati", "Preparazione del muro e posa allineata del disegno.", "Pareti da rivestire", "Stato del fondo", "Tipo di carta e motivo", "Raccordi e giunzioni"),
    intervention("cartongesso", "Pareti in cartongesso", "Pareti e contropareti a secco, con isolante e predisposizioni.", "Posizione e funzione", "Tipo di lastra", "Impianti da predisporre", "Isolamento e finitura"),
    intervention("controsoffitti", "Controsoffitti e velette", "Abbassamenti in cartongesso per luce, impianti e isolamento.", "Quota e funzione", "Struttura e lastre", "Luci e ispezioni", "Finitura di consegna"),
    intervention("decorativi", "Finiture decorative", "Stucco veneziano, microcemento e resine a parete.", "Superfici e effetto", "Preparazione del fondo", "Campione e ciclo", "Protezione finale"),
    intervention("umidita", "Umidit\xE0 e muffa", "Diagnosi della causa, risanamento del muro e finitura traspirante.", "Origine dell'umidit\xE0", "Superfici interessate", "Ciclo di risanamento", "Limiti e indicazioni d'uso"),
    intervention("acustica", "Isolamento acustico", "Contropareti e soffitti fonoisolanti sul rumore reale.", "Tipo di rumore", "Via del suono", "Stratigrafia", "Risultato atteso")
  ] },
  { id: "pergole", title: "Pergole e tende", sourceModule: "ristrutturazione", summary: "Pergole, tende da sole, vetrate e tettoie per gli spazi esterni.", interventions: [
    intervention("pergola-bioclimatica", "Pergola bioclimatica", "Lamelle orientabili, motori e scarico dell'acqua.", "Spazio e appoggi", "Copertura e comandi", "Acqua e vento", "Accessori"),
    intervention("pergola-telo", "Pergola con telo", "Struttura leggera con telo avvolgibile o a pacchetto.", "Zona da coprire", "Telo e sistema", "Tensione e vento", "Comandi"),
    intervention("tende-sole", "Tende da sole", "Tende a bracci, a cassonetto o verticali su misura.", "Misure delle aperture", "Tipo e tessuto", "Fissaggi e supporto", "Comandi"),
    intervention("vetrate", "Vetrate e chiusure balcone", "Vetrate panoramiche e chiusure di balconi e logge.", "Lati da chiudere", "Sistema e requisiti", "Pratiche e vincoli", "Ferramenta"),
    intervention("carport", "Carport e tettoie", "Coperture per auto, legna o ingressi.", "Spazio e uso", "Copertura", "Fondazioni e ancoraggi", "Scarico dell'acqua")
  ] },
  { id: "bagni", title: "Bagni", sourceModule: "bagni", summary: "Dal bagno completo alla sostituzione di vasca, doccia o sanitari.", interventions: [
    intervention("completo", "Ristrutturazione completa del bagno", "Demolizioni, impianti, rivestimenti e arredi coordinati.", "Rilievo e disposizione", "Impianti", "Sanitari e rivestimenti", "Demolizioni e posa"),
    intervention("vasca-doccia", "Da vasca a doccia", "Trasformazione della zona vasca in una nuova doccia.", "Vano disponibile", "Piatto e box doccia", "Scarichi e rubinetteria", "Rivestimenti e ripristini"),
    intervention("doccia", "Rifacimento zona doccia", "Rinnovo della doccia e delle superfici interessate.", "Misure", "Impermeabilizzazione", "Piatto, box e rubinetteria", "Smontaggi e ripristini"),
    intervention("sanitari", "Sanitari e rubinetteria", "Sostituzione di elementi senza rifacimento completo.", "Elementi e quantit\xE0", "Attacchi esistenti", "Modelli e accessori", "Installazione e smaltimento"),
    intervention("accessibilita", "Bagno accessibile", "Adeguamento secondo le esigenze d'uso rilevate.", "Esigenze e spazi di manovra", "Sanitari e ausili", "Accesso alla doccia", "Opere e adattamenti"),
    intervention("rinnovo", "Rinnovo estetico", "Aggiornamento di finiture e arredi conservando quanto possibile.", "Elementi da conservare", "Superfici da rinnovare", "Arredi e accessori", "Preparazione e posa")
  ] },
  { id: "fotovoltaico", title: "Fotovoltaico", sourceModule: "fotovoltaico", summary: "Nuovi impianti, accumulo e interventi su impianti esistenti.", interventions: [
    intervention("nuovo", "Nuovo impianto fotovoltaico", "Proposta di impianto con accumulo opzionale.", "Consumi e obiettivi", "Sito e superficie disponibile", "Moduli e inverter", "Accumulo e installazione"),
    intervention("aziendale", "Fotovoltaico aziende", "Modello aziendale per acquisto diretto, finanziamento o leasing.", "Consumi dell\u2019attivit\xE0", "Copertura e configurazione", "Fornitura e servizi", "Risparmio e pagamenti"),
    intervention("aziendale-noleggio", "Fotovoltaico aziende \xB7 Noleggio operativo", "Modello aziendale con canoni e condizioni del noleggio.", "Consumi e impianto", "Canoni e durata", "Assicurazione e servizi", "Fine contratto"),
    intervention("accumulo", "Aggiunta accumulo", "Integrazione di batterie nell'impianto esistente.", "Impianto e inverter esistenti", "Compatibilit\xE0", "Capacit\xE0 richiesta", "Installazione e configurazione"),
    intervention("ampliamento", "Ampliamento impianto", "Incremento della potenza e componenti necessari.", "Configurazione esistente", "Potenza aggiuntiva", "Spazi e compatibilit\xE0", "Adeguamenti e installazione"),
    intervention("componenti", "Sostituzione componenti", "Inverter e altri componenti da sostituire.", "Componenti esistenti", "Motivo della sostituzione", "Ricambi compatibili", "Installazione e verifiche"),
    intervention("manutenzione", "Manutenzione e verifica", "Controlli e lavorazioni su impianti esistenti.", "Dati impianto", "Controlli previsti", "Pulizia e interventi", "Rapporto finale")
  ] },
  { id: "climatizzazione", title: "Climatizzazione", sourceModule: "climatizzazione", summary: "Climatizzatori, canalizzati, ventilazione e manutenzione.", interventions: [
    intervention("monosplit", "Impianto monosplit", "Una unit\xE0 interna con relativa unit\xE0 esterna.", "Ambiente e fabbisogno", "Unit\xE0 selezionate", "Linee e scarichi", "Installazione"),
    intervention("multisplit", "Impianto multisplit", "Pi\xF9 ambienti serviti da un sistema coordinato.", "Ambienti e unit\xE0 interne", "Unit\xE0 esterna", "Percorsi e lunghezze", "Installazione e configurazione"),
    intervention("canalizzato", "Impianto canalizzato", "Distribuzione dell'aria attraverso canalizzazioni.", "Ambienti e zone", "Unit\xE0 e canali", "Bocchette e regolazione", "Opere connesse"),
    intervention("sostituzione", "Sostituzione climatizzatori", "Rinnovo degli apparecchi esistenti.", "Apparecchi da sostituire", "Compatibilit\xE0 delle linee", "Nuove unit\xE0", "Rimozione e montaggio"),
    intervention("manutenzione", "Manutenzione e pulizia", "Interventi programmati sulle unit\xE0.", "Unit\xE0 e quantit\xE0", "Stato rilevato", "Pulizie e controlli", "Periodicit\xE0"),
    intervention("vmc", "Ventilazione meccanica controllata", "Ricambio d'aria centralizzato o puntuale.", "Ambienti e ricambi richiesti", "Sistema e unit\xE0", "Passaggi e canalizzazioni", "Posa e regolazione")
  ] },
  { id: "termoidraulica", title: "Termoidraulica e riscaldamento", sourceModule: "termoidraulico", summary: "Caldaie, pompe di calore, distribuzione e impianti idrici.", interventions: [
    intervention("caldaia", "Sostituzione caldaia", "Generatore e adattamenti all'impianto esistente.", "Impianto attuale", "Generatore proposto", "Scarichi e collegamenti", "Rimozione e installazione"),
    intervention("pompa-calore", "Pompa di calore", "Sistema per riscaldamento e acqua calda secondo progetto.", "Fabbisogno e terminali", "Generatore e accumuli", "Spazi e alimentazione", "Adeguamenti e installazione"),
    intervention("ibrido", "Sistema ibrido", "Integrazione di generatori e relativa regolazione.", "Impianto esistente", "Generatori", "Accumuli e regolazione", "Collegamenti e posa"),
    intervention("radiante", "Riscaldamento a pavimento", "Sistema radiante e opere necessarie.", "Superfici e quote", "Pannelli e circuiti", "Collettori e regolazione", "Massetti e opere connesse"),
    intervention("terminali", "Radiatori e terminali", "Sostituzione o aggiunta di corpi scaldanti.", "Ambienti e quantit\xE0", "Tipologie e dimensioni", "Valvole e collegamenti", "Installazione"),
    intervention("idrico", "Impianto idrico-sanitario", "Distribuzione dell'acqua e scarichi.", "Punti di utilizzo", "Reti e percorsi", "Materiali e accessori", "Opere murarie e verifiche"),
    intervention("acqua-calda", "Acqua calda sanitaria", "Produzione e accumulo di acqua calda.", "Utenze e fabbisogno", "Generatore o scaldacqua", "Accumulo", "Collegamenti e posa"),
    intervention("manutenzione", "Riparazione e manutenzione", "Diagnosi, ricambi e interventi sull'impianto.", "Guasto o servizio richiesto", "Ore e uscita", "Ricambi", "Verifiche finali"),
    intervention("conto-termico", "Conto Termico 3.0", "Pompa di calore o generatore rinnovabile con il contributo del GSE.", "Impianto da sostituire", "Generatore proposto", "Contributo GSE", "Risparmio negli anni"),
    intervention("full-electric", "Casa Full Electric", "Pompa di calore, induzione, fotovoltaico e batteria: la casa senza gas.", "Consumi e bollette di oggi", "Sistema proposto", "Energia e bollette di domani", "Incentivi e beneficio negli anni"),
    intervention("pellet", "Stufe e caldaie a pellet", "Generatore a pellet ad aria o ad acqua, con scarico fumi.", "Uso e potenza", "Ad aria o ad acqua", "Scarico fumi e aria", "Installazione e avviamento"),
    intervention("solare-termico", "Solare termico", "Collettori e accumulo per l'acqua calda, integrati col generatore.", "Fabbisogno di acqua calda", "Tetto ed esposizione", "Accumulo e integrazione", "Installazione e avviamento"),
    intervention("trattamento-acqua", "Trattamento dell'acqua", "Addolcitore e filtri sull'acqua reale di casa.", "Analisi dell'acqua", "Apparecchio adatto", "Collegamenti e scarico", "Installazione e avviamento")
  ] },
  { id: "elettrico", title: "Elettrico e domotica", sourceModule: "elettrico", summary: "Impianti, punti luce, automazioni e ricarica elettrica.", interventions: [
    intervention("completo", "Impianto elettrico completo", "Rete elettrica organizzata per ambienti e circuiti.", "Ambienti e dotazioni", "Punti e circuiti", "Quadri e protezioni", "Posa e verifiche"),
    intervention("adeguamento", "Adeguamento impianto", "Intervento sull'impianto esistente secondo le necessit\xE0 rilevate.", "Stato esistente", "Interventi previsti", "Componenti da conservare", "Verifiche"),
    intervention("punti", "Punti luce, prese e linee", "Aggiunte e spostamenti localizzati.", "Punti e quantit\xE0", "Percorsi e lunghezze", "Serie civile", "Opere e ripristini"),
    intervention("quadro", "Quadro elettrico", "Installazione o sostituzione del quadro.", "Circuiti e potenze", "Protezioni", "Carpenteria", "Collegamenti e verifiche"),
    intervention("domotica", "Domotica e automazioni", "Controllo coordinato degli elementi dell'edificio.", "Funzioni richieste", "Dispositivi", "Integrazioni", "Configurazione e consegna"),
    intervention("videocitofonia", "Videocitofonia", "Postazioni esterne e interne.", "Ingressi e utenze", "Postazioni", "Cablaggi", "Installazione e configurazione"),
    intervention("ricarica", "Ricarica veicoli elettrici", "Punto di ricarica e infrastruttura necessaria.", "Potenza disponibile", "Dispositivo", "Linea e protezioni", "Installazione e configurazione"),
    intervention("antifurto", "Antifurto e videosorveglianza", "Centrale, sensori e telecamere sugli accessi reali.", "Aree e accessi", "Sensori e telecamere", "Centrale e avvisi", "Configurazione e prova"),
    intervention("illuminazione", "Illuminazione", "Punti luce, comandi e apparecchi per ogni ambiente.", "Mappa della luce", "Apparecchi e comandi", "Esterni e alimentazioni", "Posa e regolazioni"),
    intervention("automazioni", "Cancelli e portoni automatici", "Motore, comandi e sicurezze sul cancello reale.", "Cancello e peso", "Motore e alimentazione", "Sicurezze del movimento", "Comandi e sblocco"),
    intervention("rete-dati", "Rete dati e antenna", "Prese dati, cablaggio e antenna sulla casa reale.", "Punti dati", "Cablaggio e categoria", "Centro stella", "Antenna e segnale")
  ] },
  { id: "pavimenti", title: "Pavimenti e rivestimenti", sourceModule: "pavimenti", summary: "Posa, rifacimenti, resine e recupero delle superfici.", interventions: [
    intervention("sovrapposizione", "Posa su fondo esistente", "Nuova pavimentazione conservando il fondo compatibile.", "Superficie e supporto", "Materiale e formato", "Preparazione", "Posa e finiture"),
    intervention("rifacimento", "Rimozione e rifacimento", "Demolizione, preparazione e nuova posa.", "Superfici", "Rimozioni e smaltimenti", "Sottofondi", "Materiali e posa"),
    intervention("resina", "Pavimentazione in resina", "Ciclo di preparazione e finitura in resina.", "Superficie e destinazione", "Supporto", "Ciclo e finitura", "Preparazione e applicazione"),
    intervention("parquet", "Recupero parquet", "Levigatura, riparazioni e nuova finitura.", "Superficie e stato", "Riparazioni", "Levigatura", "Finitura"),
    intervention("pareti", "Rivestimenti a parete", "Posa su superfici verticali.", "Superfici", "Materiale e formato", "Supporto e preparazione", "Tagli e posa"),
    intervention("esterni", "Pavimentazioni esterne", "Superfici esterne e relative preparazioni.", "Superficie e utilizzo", "Pendenze e sottofondo", "Materiali", "Posa e drenaggio"),
    intervention("posa-parquet", "Posa parquet", "Parquet prefinito o massello sul supporto giusto.", "Superficie e fondo", "Prefinito o massello", "Disegno e giunti", "Posa e raccordi"),
    intervention("scale", "Rivestimento scale", "Pedate, alzate e profili su misura per la scala.", "Misure dei gradini", "Materiale e sicurezza", "Profili e bordo", "Posa e raccordi"),
    intervention("levigatura", "Levigatura marmo e cotto", "Recupero di marmo, cotto e graniglia esistenti.", "Materiale e stato", "Ciclo di lavorazione", "Finitura", "Trattamento e cura")
  ] },
  { id: "giardini", title: "Giardini e verde", sourceModule: "pavimenti", summary: "Nuovo verde, manutenzione, irrigazione e recinzioni per gli spazi esterni.", interventions: [
    intervention("giardino", "Realizzazione giardino", "Preparazione del terreno, prato ed essenze per il nuovo verde.", "Spazio e uso", "Terreno e drenaggio", "Prato ed essenze", "Opere a contorno"),
    intervention("verde", "Manutenzione del verde", "Sfalci, potature e cure stagionali sul giardino reale.", "Il verde presente", "Interventi e frequenze", "Stagione e residui", "Programma"),
    intervention("irrigazione", "Impianto di irrigazione", "Settori, portate e centralina sul giardino reale.", "Aree da irrigare", "Acqua disponibile", "Settori e programmi", "Scavo e collaudo"),
    intervention("recinzioni", "Recinzioni e cancelli", "Pali, pannelli e cancelli sul confine verificato.", "Confine e terreno", "Materiale e altezza", "Accessi e cancelli", "Fondazioni e posa")
  ] },
  { id: "piscine", title: "Piscine", sourceModule: "piscine", summary: "Nuove realizzazioni, rinnovi, impianti e cura stagionale.", interventions: [
    intervention("nuova", "Nuova piscina", "Struttura, impianti e finiture della nuova piscina.", "Dimensioni e terreno", "Struttura", "Impianti", "Finiture e accessori"),
    intervention("ristrutturazione", "Ristrutturazione piscina", "Rinnovo della struttura esistente.", "Stato e dimensioni", "Opere strutturali previste", "Impianti da adeguare", "Finiture"),
    intervention("rivestimento", "Rivestimento e impermeabilizzazione", "Ripristino delle superfici interne.", "Superficie e supporto", "Rimozioni", "Sistema impermeabilizzante", "Rivestimento"),
    intervention("impianti", "Adeguamento impianti", "Filtrazione, circolazione e trattamento dell'acqua.", "Impianto esistente", "Componenti", "Collegamenti", "Installazione e verifiche"),
    intervention("accessori", "Coperture e accessori", "Aggiunta di dotazioni alla piscina.", "Dimensioni", "Dotazioni scelte", "Predisposizioni", "Montaggio"),
    intervention("manutenzione", "Manutenzione stagionale", "Apertura, chiusura e interventi periodici.", "Dati piscina", "Servizi richiesti", "Materiali e ricambi", "Periodicit\xE0")
  ] },
  { id: "facciate", title: "Facciate e isolamento", sourceModule: "ristrutturazione", summary: "Cappotto, rinnovo delle facciate e ripristini esterni.", interventions: [
    intervention("cappotto", "Cappotto termico esterno", "Sistema di isolamento e finitura delle facciate.", "Superfici e supporto", "Isolante e spessore", "Raccordi e finitura", "Ponteggi e accessi"),
    intervention("rifacimento", "Rifacimento facciata", "Ripristino di intonaci e finiture senza cappotto.", "Superficie e stato", "Rimozioni e ripristini", "Ciclo di finitura", "Accessi"),
    intervention("balconi", "Balconi e frontalini", "Ripristini delle parti esterne interessate.", "Elementi e quantit\xE0", "Degrado rilevato", "Lavorazioni previste", "Accessi e protezioni"),
    intervention("tinteggiatura", "Tinteggiatura esterna", "Preparazione e rinnovo del colore.", "Superfici", "Stato del supporto", "Ciclo e colore", "Accessi e protezioni"),
    intervention("interno", "Isolamento interno", "Coibentazione dall'interno degli ambienti.", "Superfici", "Sistema e spessore", "Raccordi", "Finiture e ripristini"),
    intervention("riparazioni", "Riparazioni localizzate", "Interventi puntuali sulle facciate.", "Zone interessate", "Difetti rilevati", "Lavorazioni", "Accessi e finiture"),
    intervention("ventilata", "Facciata ventilata", "Sottostruttura, isolante e rivestimento con camera d'aria.", "Superfici e supporto", "Sottostruttura e ancoraggi", "Isolante e camera d'aria", "Rivestimento e nodi"),
    intervention("pietra", "Rivestimenti in pietra", "Pietra e listelli su facciata, con ancoraggio verificato.", "Superfici e supporto", "Materiale e formato", "Posa e ancoraggio", "Pezzi speciali e nodi"),
    intervention("pulizia", "Pulizia e protezione", "Pulizia dello sporco e trattamento protettivo delle facciate.", "Superfici e sporco", "Materiale della facciata", "Metodo di pulizia", "Trattamento protettivo")
  ] },
  ...settori.map((a) => ({
    id: a.id,
    title: a.title,
    summary: a.summary,
    sourceModule: "ristrutturazione",
    interventions: Array.from(a.items).map((i) => intervention(i.id, i.title, i.focus + ".", a.survey, i.focus, a.start, a.end))
  }))
];

// src/lib/moduli-vendita/serramentiEditorialPhotography.ts
var SERRAMENTI_DETAIL_IMAGES = {
  finestre: "/module-art/serramenti-finestre-dettaglio-v1.jpg",
  avvolgibili: "/module-art/serramenti-avvolgibili-dettaglio-v1.jpg",
  zanzariere: "/module-art/serramenti-zanzariere-dettaglio-v1.jpg",
  "porte-ingresso": "/module-art/serramenti-porte-ingresso-dettaglio-v1.jpg"
};

// src/lib/moduli-vendita/modulePhotography.ts
var record = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
var common = "/pdf-stock/comune/";
var sectorPhotos = {
  serramenti: { protection: "/pdf-stock/serramenti/protezione.jpg", checks: "/pdf-stock/serramenti/controllo-squadro.jpg", process: "/pdf-stock/serramenti/rilievo.jpg" },
  ristrutturazione: { protection: "/pdf-stock/ristrutturazione/protezione-scale.jpg", checks: "/pdf-stock/ristrutturazione/controllo-planarita.jpg", process: "/pdf-stock/ristrutturazione/cantiere-ordinato.jpg" },
  bagni: { protection: "/pdf-stock/bagni/protezione.jpg", checks: `${common}controllo-finale.jpg`, process: "/pdf-stock/bagni/installazione.jpg" },
  tetti: { protection: "/pdf-stock/tetti/protezione.jpg", checks: "/pdf-stock/tetti/controllo-termico.jpg", process: "/pdf-stock/tetti/installazione.jpg" },
  termoidraulico: { protection: `${common}protezione-ambienti.jpg`, checks: "/pdf-stock/termoidraulico/collaudo.jpg", process: "/pdf-stock/termoidraulico/risultato.jpg" },
  fotovoltaico: { protection: "/pdf-stock/fotovoltaico/sopralluogo.jpg", checks: "/pdf-stock/fotovoltaico/controllo-termografico.jpg", process: "/pdf-stock/fotovoltaico/installazione.jpg" }
};
var hasPhoto = (value) => Array.isArray(record(value).foto) && record(value).foto.some((v) => typeof v === "string" && v.length > 0);
var note = "Immagine illustrativa: non documenta un lavoro aziendale, una verifica eseguita o l'immobile del cliente. Le attivit\xE0 incluse sono quelle della proposta.";
function completeModulePhotography(value, sector) {
  const blocks = structuredClone(record(value));
  const source = sectorPhotos[sector];
  if (!source) return blocks;
  const p = { ...source };
  if (sector === "tetti" && blocks.modulo_intervento === "impermeabilizzazione") {
    p.protection = TETTI_PHOTOGRAPHY_CORRECTIONS.impermeabilizzazione.protezione.newUrl;
    p.checks = TETTI_PHOTOGRAPHY_CORRECTIONS.impermeabilizzazione.controlli.newUrl;
  }
  if (sector === "bagni") p.checks = BGN_CHECK_IMAGES[blocks.modulo_intervento] ?? p.checks;
  if (sector === "fotovoltaico") {
    if (["accumulo", "componenti"].includes(String(blocks.modulo_intervento))) {
      p.protection = "/pdf-stock/fotovoltaico/inverter-batteria-garage.jpg";
      p.checks = "/pdf-stock/fotovoltaico/quadro-elettrico.jpg";
      p.process = "/pdf-stock/fotovoltaico/componenti-elettrici.jpg";
    } else if (blocks.modulo_intervento === "manutenzione") {
      p.process = "/pdf-stock/fotovoltaico/quadro-elettrico.jpg";
    }
  }
  if (sector === "bagni" && ["sanitari", "rinnovo"].includes(String(blocks.modulo_intervento))) {
    const detail = record(blocks.comeFunziona).foto;
    if (Array.isArray(detail) && typeof detail[0] === "string") p.process = detail[0];
  }
  if (sector === "bagni" && blocks.modulo_intervento === "accessibilita") {
    p.process = BGN_CHECK_IMAGES.accessibilita;
  }
  if (sector === "termoidraulico") {
    const detail = record(blocks.comeFunziona).foto;
    if (Array.isArray(detail) && typeof detail[0] === "string") p.process = detail[0];
    if (blocks.modulo_intervento === "acqua-calda") p.checks = "/module-art/termoidraulica-acqua-calda-verifica.jpg";
    else p.checks = IDR_PHOTO_CORRECTIONS.find((change) => change.moduleId === blocks.modulo_intervento && change.key === "controlli")?.newUrl ?? p.checks;
  }
  const suggestions = { protezione: p.protection, controlli: p.checks, documenti: `${common}consegna-documenti.jpg`, diario: p.process };
  if (sector === "serramenti") {
    const detail = SERRAMENTI_DETAIL_IMAGES[blocks.modulo_intervento];
    if (detail) suggestions.comeFunziona = detail;
  }
  for (const [key, url] of Object.entries(suggestions)) {
    if (blocks[key] && !hasPhoto(blocks[key])) blocks[key] = { ...record(blocks[key]), foto: [url], senzaFoto: false, nota: note };
  }
  const library = Array.isArray(blocks.modulo_foto) ? blocks.modulo_foto : [];
  const used = new Set(Object.values(blocks).flatMap((v) => Array.isArray(record(v).foto) ? record(v).foto : []));
  const closing = sector === "serramenti" ? "pagina_cta" : sector === "fotovoltaico" ? "pagina_decisione" : "pagina_chiusura";
  if (!hasPhoto(blocks[closing])) {
    const available = sector === "bagni" && blocks.modulo_intervento === "accessibilita" ? { url: BGN_ACCESSIBILITY_CLOSING_IMAGE } : library.find((photo2, i) => i > 0 && !used.has(photo2.url)) ?? library[0];
    if (available) blocks[closing] = { foto: [available.url], senzaFoto: false };
  }
  const actual = Object.values(blocks).flatMap((v) => Array.isArray(record(v).foto) ? record(v).foto : []);
  blocks.modulo_foto = [...new Map([...library, ...actual.filter((url) => !library.some((photo2) => photo2.url === url)).map((url) => ({ url, nome: "Foto editoriale \xB7 illustrativa" }))].map((photo2) => [photo2.url, photo2])).values()];
  blocks.modulo_foto_revisione = 2;
  return blocks;
}

// supabase/functions/_shared/fvIntervento.ts
var FV_ACCUMULO_PAGINE_NON_APPLICABILI = /* @__PURE__ */ new Set([
  "anteprima",
  "produzione",
  "flussi",
  "risparmio",
  "costi_futuri",
  "cassa_25",
  "co2",
  "bollette_240",
  "piano_pagamento"
]);

// src/lib/moduli-vendita/fvEditorialContent.ts
var img = (name) => `/pdf-stock/fotovoltaico/${name}.jpg`;
var FV_EDITORIAL = {
  nuovo: {
    title: "Nuovo impianto fotovoltaico",
    hero: "Fotovoltaico\nper la tua casa",
    subtitle: "Un progetto fotovoltaico costruito sui tuoi consumi, sul tuo tetto e sulle tue priorit\xE0.",
    cover: img("villa-tetto-coppi"),
    detail: img("dettaglio-celle"),
    scope: "La fornitura comprende soltanto pannelli, inverter, strutture, protezioni e lavorazioni elencate. Accumulo, backup, opere sul tetto e adeguamenti elettrici richiedono voci esplicite. Produzione, autoconsumo e risparmio sono stime da accompagnare con dati, ipotesi e fonte del calcolo.",
    checks: [["Il tetto disponibile", "Superfici utilizzabili, orientamento, ombre, accessi e condizioni della copertura guidano il layout dei moduli."], ["Il tuo profilo di consumo", "Le bollette e gli orari di utilizzo aiutano a confrontare produzione disponibile e fabbisogno, senza presumere autoconsumo totale."], ["Componenti coordinati", "Potenza dei moduli, inverter, strutture e protezioni devono appartenere a una configurazione definita nel progetto."], ["Scelte aggiuntive", "Batteria, gestione dei carichi e backup vengono descritti e quotati separatamente quando previsti."]],
    phases: [["Sopralluogo e dati", "Raccogliamo consumi e informazioni sulla copertura e sull'impianto elettrico."], ["Progetto e conferma", "Confrontiamo layout, componenti, stime documentate, servizi inclusi e condizioni."], ["Installazione programmata", "Concordiamo accessi, protezioni, montaggio e collegamenti previsti."], ["Verifiche e consegna", "Definiamo controlli, pratiche applicabili, monitoraggio e documenti della fornitura."]],
    faq: [["La batteria \xE8 sempre compresa?", "No. Capacit\xE0, modello e lavorazioni dell'accumulo devono risultare tra le voci dell'offerta."], ["Quanta energia produrr\xE0?", "La stima richiede localit\xE0, orientamento, inclinazione, ombre e dati dei componenti. Va accompagnata da ipotesi e fonte, non ricavata dalla fotografia."], ["Il tetto deve essere rifatto?", "Lo stato della copertura va verificato. Le opere edili eventualmente necessarie non sono implicitamente comprese nel fotovoltaico."], ["Posso usare energia durante un blackout?", "Solo con una configurazione di emergenza espressamente prevista e verificata. Non \xE8 una funzione automatica di ogni impianto."], ["Quando sar\xE0 attivo?", "Il programma distingue disponibilit\xE0 dei materiali, installazione ed eventuali passaggi con soggetti esterni. Le date si concordano sul caso concreto."], ["Quali pratiche sono incluse?", "La proposta deve elencare incarichi, documenti e servizi compresi, distinguendoli da attivit\xE0 e costi di terzi."], ["Il risparmio \xE8 garantito?", "Una simulazione dipende da consumo, produzione, tariffe e uso. Le ipotesi devono essere leggibili e non equivalgono a una garanzia di risultato."], ["Come confermo i prodotti?", "Confronta marca, modello, quantit\xE0, schede e accessori. Le immagini del modello sono illustrative, non identificano la fornitura definitiva."]]
  },
  ampliamento: {
    title: "Ampliamento fotovoltaico",
    hero: "Ampliamento\ndel fotovoltaico",
    subtitle: "Nuove componenti, compatibilit\xE0 e lavorazioni distinte da ci\xF2 che possiedi gi\xE0.",
    cover: img("dettaglio-celle"),
    detail: img("villa-tetto-coppi"),
    scope: "L'offerta riguarda la sola estensione descritta. Potenza esistente, potenza aggiunta e configurazione finale devono essere distinte. Il riuso di inverter, cablaggi e strutture \xE8 subordinato a verifica. Non sono inclusi automaticamente rinnovo dell'intero impianto, accumulo o ripristini della copertura.",
    checks: [["Punto di partenza", "Identifichiamo moduli, inverter, schema e documentazione dell'impianto esistente."], ["Spazio per crescere", "Valutiamo superfici libere, ombre, orientamenti e accessi della sola zona interessata."], ["Interfaccia vecchio e nuovo", "Moduli, stringhe, inverter e protezioni vanno verificati insieme: non basta aggiungere pannelli."], ["Beneficio aggiuntivo", "L'eventuale simulazione deve confrontare prima e dopo, separando il contributo dell'ampliamento dalla produzione gi\xE0 disponibile."]],
    phases: [["Rilievo dell'esistente", "Documenti e componenti installati, spazi disponibili e obiettivi dell'estensione."], ["Configurazione dell'ampliamento", "Potenza aggiunta, componenti riutilizzati o sostituiti e opere accessorie."], ["Integrazione programmata", "Accessi, lavorazioni, interruzioni previste e collegamenti secondo progetto."], ["Verifica della configurazione finale", "Riscontri sulle nuove parti, aggiornamenti applicabili e consegna dei riferimenti."]],
    faq: [["Posso conservare il mio inverter?", "Dipende da caratteristiche, capacit\xE0 disponibile e configurazione. La verifica precede l'ordine."], ["I nuovi moduli devono essere uguali?", "La compatibilit\xE0 va valutata sul progetto; non si presume dal solo aspetto o dalla potenza nominale."], ["Il prezzo riguarda tutto l'impianto?", "No, riguarda le componenti e le opere dell'estensione elencate. Le parti esistenti vanno identificate separatamente."], ["La produzione aumenter\xE0 in proporzione ai pannelli?", "Non necessariamente. Ombre, orientamento, configurazione e limiti dei componenti incidono sul risultato."], ["Sono necessarie pratiche aggiuntive?", "Va verificato sul caso concreto. L'offerta deve chiarire attivit\xE0 comprese e responsabilit\xE0."], ["\xC8 compresa una batteria?", "Solo se compare nella fornitura con modello, capacit\xE0, accessori e lavorazioni."], ["L'impianto dovr\xE0 fermarsi?", "Le interruzioni necessarie devono essere programmate e comunicate prima delle lavorazioni."], ["La garanzia copre anche le parti vecchie?", "Non automaticamente: condizioni e copertura si riferiscono ai prodotti e alle opere effettivamente forniti."]]
  },
  componenti: {
    title: "Sostituzione componenti",
    hero: "Interventi sui componenti\ndel fotovoltaico",
    subtitle: "Una sostituzione mirata, con prodotti identificati e compatibilit\xE0 verificata.",
    cover: img("inverter-monofase"),
    detail: img("componenti-elettrici"),
    scope: "La proposta riguarda soltanto i componenti identificati e le lavorazioni indicate. Diagnosi ulteriori, guasti ad altre parti, adeguamenti, ponteggi e ripristini vanno concordati se non compresi. La sostituzione non rinnova automaticamente l'intero impianto n\xE9 tutte le sue garanzie.",
    checks: [["Componente da sostituire", "Marca, modello, funzione e motivo dell'intervento devono essere riconoscibili nel riepilogo."], ["Prodotto proposto", "Confrontiamo caratteristiche e interfacce con le schede del nuovo componente, senza presumere equivalenza dal solo ingombro."], ["Collegamenti e accessori", "Adattatori, cablaggi, protezioni e configurazioni necessari vanno esplicitati nella fornitura."], ["Riscontro finale", "Le verifiche riguardano il componente sostituito e la sua interazione prevista con l'impianto."]],
    phases: [["Identificazione e diagnosi", "Raccogliamo segnalazione, dati del prodotto e riscontri disponibili."], ["Scelta del ricambio", "Confermiamo compatibilit\xE0, disponibilit\xE0, prezzo e limiti dell'intervento."], ["Sostituzione", "Programmiamo accesso, interruzione e lavorazioni concordate."], ["Prova e consegna", "Documentiamo componente nuovo, configurazione e riferimenti per l'assistenza."]],
    faq: [["Il ricambio sar\xE0 identico?", "La disponibilit\xE0 pu\xF2 richiedere un modello diverso. La compatibilit\xE0 va confermata prima dell'installazione."], ["La diagnosi \xE8 compresa?", "Solo nelle attivit\xE0 indicate, con eventuali limiti di tempo o approfondimenti da concordare."], ["Sono compresi tutti i guasti?", "No. Difetti diversi da quelli quotati richiedono una valutazione e un accordo separati."], ["Aumenter\xE0 la produzione?", "La sostituzione non implica automaticamente un incremento. Prestazioni e obiettivi devono essere documentati."], ["Chi gestisce il componente rimosso?", "Ritiro e gestione vanno indicati tra i servizi compresi o esclusi."], ["Cambier\xE0 l'app di monitoraggio?", "Pu\xF2 dipendere dal ricambio. Accessi, servizi e compatibilit\xE0 vanno verificati e comunicati."], ["Quanto dura il fermo?", "Dipende da disponibilit\xE0 e intervento. Il periodo previsto viene concordato, non desunto dal modello."], ["Quale garanzia ricever\xF2?", "Quella applicabile al componente e alle lavorazioni fornite, secondo i documenti e le condizioni concordate."]]
  },
  manutenzione: {
    title: "Manutenzione fotovoltaico",
    hero: "Manutenzione\ndel fotovoltaico",
    subtitle: "Controlli concordati, evidenze leggibili e interventi aggiuntivi solo se autorizzati.",
    cover: img("controllo-termografico"),
    detail: img("dettaglio-celle"),
    scope: "Sono comprese solo le attivit\xE0 e le frequenze elencate. Pulizia, termografia, misure, ricambi e riparazioni sono prestazioni distinte, non incluse dalla sola immagine. Il servizio non garantisce assenza di guasti futuri n\xE9 un incremento fisso di produzione.",
    checks: [["Perimetro del servizio", "Numero e posizione dei moduli, inverter e parti accessibili definiscono cosa verr\xE0 controllato."], ["Attivit\xE0 concordate", "Controllo visivo, pulizia e prove strumentali vanno descritti singolarmente con gli eventuali limiti."], ["Condizioni e accessi", "Accessibilit\xE0, meteo e condizioni del sito possono modificare il programma o richiedere mezzi dedicati."], ["Esiti e priorit\xE0", "Le anomalie rilevate si distinguono dalle parti non verificabili. Gli interventi proposti richiedono approvazione."]],
    phases: [["Raccolta informazioni", "Impianto, segnalazioni, precedenti interventi e disponibilit\xE0 di accesso."], ["Programma del servizio", "Attivit\xE0, frequenza, condizioni di esecuzione e prezzo concordati."], ["Controlli previsti", "Esecuzione delle sole verifiche e attivit\xE0 comprese, con i riscontri disponibili."], ["Rapporto e prossime azioni", "Esiti, limiti del controllo, priorit\xE0 ed eventuali proposte aggiuntive da autorizzare."]],
    faq: [["La pulizia \xE8 sempre inclusa?", "No, deve comparire tra le attivit\xE0 con superfici e modalit\xE0 concordate."], ["La termografia \xE8 compresa?", "Solo se espressamente prevista. Le foto del modello sono illustrative e non ampliano il servizio."], ["Sono inclusi i ricambi?", "Soltanto quelli elencati. Ricambi e riparazioni emersi dai controlli vengono proposti separatamente."], ["Quanto spesso serve intervenire?", "La frequenza dipende da sito, componenti, istruzioni dei produttori e condizioni d'uso."], ["Avr\xF2 pi\xF9 produzione?", "Non \xE8 possibile promettere un aumento fisso dal solo servizio. Eventuali confronti richiedono dati comparabili."], ["Cosa succede se piove?", "Le attivit\xE0 dipendenti dal meteo possono essere riprogrammate secondo le condizioni concordate."], ["Ricever\xF2 un rapporto?", "Se previsto, il rapporto descrive attivit\xE0 svolte, riscontri, parti non controllate e azioni suggerite."], ["Il servizio copre i guasti futuri?", "No. Eventuali assistenza continuativa, reperibilit\xE0 e coperture devono essere definite in un accordo specifico."]]
  }
};

// src/lib/moduli-vendita/fullFvModules.ts
var pagineResidenziali = [
  "garanzie",
  "iter",
  "come_funziona",
  "anteprima",
  "piano_tetto",
  "componenti",
  "macro_categorie",
  "produzione",
  "flussi",
  "risparmio",
  "costi_futuri",
  "cassa_25",
  "co2",
  "investimento",
  "piano_pagamento",
  "bollette_240",
  "protezione",
  "controlli",
  "documenti",
  "diario",
  "recensioni",
  "faq",
  "decisione"
];
var photo = "/module-art/fotovoltaico-accumulo-cover.jpg";
var block = (titolo, intro, items, image) => ({
  occhiello: "ACCUMULO SU IMPIANTO ESISTENTE",
  titolo,
  intro,
  voci: items.map(([titolo2, testo], i) => ({ titolo: titolo2, testo, icona: ["verifica", "strati", "installazione", "documenti"][i % 4] })),
  escluse: [],
  foto: image ? [image] : [],
  senzaFoto: !image,
  nota: image ? "Immagine illustrativa. Apparecchiature e collocazione definitive sono quelle confermate nel progetto." : null
});
function createFullFvTemplate(base, companyId, id) {
  if (isFvModelloAzienda(id)) {
    const t2 = personalizzaModelloAzienda(createEditorialFvTemplate(base, companyId, "nuovo"), id);
    t2.recensioni = structuredClone(base.recensioni ?? []);
    t2.certificazioni = structuredClone(base.certificazioni ?? []);
    t2.cantieri_galleria = structuredClone(base.cantieri_galleria ?? []);
    t2.gallery_lavori = structuredClone(base.gallery_lavori ?? []);
    return t2;
  }
  if (id !== "accumulo") return createEditorialFvTemplate(base, companyId, id);
  const t = {
    ...structuredClone(base),
    id: `local-fotovoltaico-${id}`,
    company_id: companyId,
    pdf_cover_hero: "Batteria di accumulo\nper il tuo fotovoltaico",
    pdf_cover_subhero: "Un sistema di accumulo da integrare nel tuo impianto esistente.",
    pdf_cover_subhero_template: "Accumulo {accumulo_kwh}: compatibilit\xE0, componenti e lavorazioni da confermare per {indirizzo}.",
    pdf_cover_eyebrow: "AGGIUNTA SISTEMA DI ACCUMULO",
    pdf_cover_image_url: photo,
    pdf_cover_overlay_opacity: 70,
    pdf_cover_bg_color: "#173c40",
    pdf_cover_text_color: "#ffffff",
    pdf_cover_text_vertical: "bottom",
    pdf_cover_text_align: "left",
    pdf_cover_title_size: 34,
    pdf_cover_subtitle_size: 12,
    pdf_cover_eyebrow_size: 10,
    pdf_cover_overlay_style: "gradient",
    pdf_cover_show_decoration: false,
    pdf_cover_show_client_card: true,
    colore_primario: base.colore_primario || "#173c40",
    colore_accento: base.colore_accento || "#bb8438",
    presentazione_impresa_html: base.presentazione_impresa_html || "",
    chi_siamo_titolo: "La tua integrazione, con un referente chiaro",
    foto_team_url: base.foto_team_url || null,
    recensioni: [],
    cantieri_galleria: [],
    gallery_lavori: [],
    certificazioni: [],
    percorso_cliente_intro: "<p>Prima di scegliere la batteria si verificano inverter, configurazione esistente, spazio disponibile e profilo dei consumi. L'offerta riguarda l'integrazione descritta, non la fornitura di un nuovo impianto fotovoltaico completo.</p>",
    consulente_descrizione_default: "Confronta con il referente la compatibilit\xE0, le dotazioni incluse e le condizioni prima di confermare l'integrazione.",
    render_disclaimer: "Immagini illustrative: non identificano una marca, un modello o un'installazione gi\xE0 realizzata. Schede prodotto e progetto definiscono la fornitura.",
    valore_proposta_html: "<p><strong>Solo ci\xF2 che aggiungiamo.</strong> Batteria, dispositivi e lavorazioni sono elencati separatamente. L'impianto esistente resta il punto di partenza e non \xE8 incluso come nuova fornitura.</p><p>Capacit\xE0 nominale e utile, potenza disponibile, compatibilit\xE0 e funzioni di emergenza vanno confermate nelle schede. Non sono inclusi automaticamente nuovi pannelli, sostituzione dell'inverter, backup o adeguamenti estranei alle voci dell'offerta.</p>",
    garanzie_conversione: [
      { icona: "battery", titolo: "Batteria identificata", descrizione: "Modello, capacit\xE0, condizioni di utilizzo e garanzia fanno riferimento alla documentazione del produttore scelto." },
      { icona: "tools", titolo: "Compatibilit\xE0 verificata", descrizione: "Inverter, dispositivi di controllo e componenti esistenti vengono valutati prima di confermare la configurazione." },
      { icona: "shield", titolo: "Ambito dell'integrazione", descrizione: "La proposta distingue le opere nuove dai componenti gi\xE0 presenti, senza estendere implicitamente le garanzie all'intero impianto." },
      { icona: "clock", titolo: "Uso e assistenza", descrizione: "Istruzioni, contatto per le segnalazioni ed eventuali servizi successivi vengono concordati e documentati." }
    ],
    usp: [
      { titolo: "Partiamo dai dati esistenti", descrizione: "Documentazione dell'inverter e consumi aiutano a scegliere una configurazione pertinente." },
      { titolo: "Distinguiamo capacit\xE0 e potenza", descrizione: "Energia accumulabile e potenza erogabile sono dati diversi, da leggere nelle schede del sistema." },
      { titolo: "Risparmi senza scorciatoie", descrizione: "Il beneficio aggiuntivo si valuta rispetto all'impianto gi\xE0 presente, non rispetto a una casa senza fotovoltaico." }
    ],
    cronoprogramma: [
      { fase: "Verifica dell'impianto esistente", durata: "Da concordare", descrizione: "Modello dell'inverter, configurazione, documentazione disponibile e spazio per la batteria." },
      { fase: "Scelta e conferma", durata: "Da concordare", descrizione: "Capacit\xE0 utile, potenza, dispositivi necessari, dotazioni incluse e condizioni." },
      { fase: "Installazione e configurazione", durata: "Da concordare", descrizione: "Posizionamento e integrazione secondo progetto e indicazioni dei produttori." },
      { fase: "Verifica e consegna", durata: "Da concordare", descrizione: "Controlli previsti, configurazione del monitoraggio e documenti concordati." }
    ],
    faq_items: [
      { domanda: "Posso aggiungere qualsiasi batteria?", risposta: "No. Modello dell'inverter, sistema di gestione e configurazione esistente devono essere compatibili con la soluzione proposta." },
      { domanda: "La batteria aumenta la produzione dei pannelli?", risposta: "Non genera energia solare aggiuntiva: pu\xF2 conservare parte dell'energia disponibile per usarla in un altro momento, nei limiti del sistema." },
      { domanda: "Avr\xF2 corrente durante un blackout?", risposta: "Non automaticamente. La funzione di emergenza richiede una configurazione dedicata e deve essere espressamente descritta e verificata nell'offerta." },
      { domanda: "Quanto risparmier\xF2 in pi\xF9?", risposta: "Serve un confronto tra la situazione attuale e quella con accumulo, con ipotesi sui consumi, sulle tariffe e sul funzionamento del sistema. Il risparmio dell'intero fotovoltaico non coincide con quello aggiuntivo della batteria." },
      { domanda: "\xC8 compreso un nuovo inverter?", risposta: "Solo se elencato tra i componenti. Un'eventuale sostituzione o integrazione deve risultare nelle voci e nel prezzo." },
      { domanda: "Dove verr\xE0 installata?", risposta: "Collocazione, accessi e condizioni ambientali vengono verificati rispetto al prodotto e al progetto. La foto del modello \xE8 soltanto illustrativa." },
      { domanda: "Quali documenti ricever\xF2?", risposta: "La documentazione applicabile all'integrazione, le schede e le istruzioni disponibili dei prodotti e i riferimenti concordati per monitoraggio e assistenza." }
    ],
    pdf_cta_finale_titolo: "Confermiamo la\nconfigurazione giusta.",
    pdf_cta_finale_testo: "<p>Prima della conferma, controlliamo insieme impianto esistente, capacit\xE0 e potenza della batteria, eventuale backup, componenti inclusi e condizioni dell'offerta.</p>",
    ...ereditaCondizioniModello(base),
    urgenza_attiva: false,
    urgenza_titolo: "",
    urgenza_descrizione: "",
    noleggio_operativo_attivo: false,
    noleggio_note_legali: "",
    pdf_pages_order: pagineResidenziali.map((id2) => ({ id: id2, visible: !["documenti", "diario"].includes(id2) && !FV_ACCUMULO_PAGINE_NON_APPLICABILI.has(id2) })),
    pdf_blocchi: {
      modulo_intervento: "accumulo",
      modulo_edizione: 2,
      modulo_foto: [{ url: photo, nome: "Sistema di accumulo \xB7 illustrativa" }],
      testata_garanzie: { occhiello: "COMPATIBILIT\xC0 E ASSISTENZA", titolo: "Le basi di una\nscelta consapevole.", intro: "Componenti identificati, verifiche preliminari e un ambito definito." },
      testata_domande: { occhiello: "PRIMA DI CONFERMARE", titolo: "Le risposte\nsull'accumulo.", intro: "Le differenze che contano quando integri un impianto gi\xE0 presente." },
      comeFunziona: block("L'energia disponibile,\nnel momento utile.", "La batteria permette di usare pi\xF9 tardi parte dell\u2019energia prodotta di giorno. Per valutarne la capacit\xE0, confronta l\u2019energia che immetti in rete con quella che prelevi la sera.", [
        ["Capacit\xE0", "Nominale e utile non sono la stessa cosa: la fornitura riporta i valori del sistema scelto."],
        ["Potenza", "La potenza di carica e scarica determina ci\xF2 che il sistema pu\xF2 gestire istante per istante."],
        ["Compatibilit\xE0", "Inverter e controllo devono essere compatibili; eventuali dispositivi aggiuntivi vanno elencati."],
        ["Limiti", "Riserva, perdite e modalit\xE0 d'uso incidono sul risultato. Il backup \xE8 una dotazione distinta."]
      ], photo),
      protezione: block("Uno spazio adatto\nal sistema scelto.", "Collocazione e installazione si definiscono dopo la verifica tecnica. Le immagini non sostituiscono il progetto o le istruzioni del produttore.", [
        ["Locale e accessi", "Verificare spazi, accessibilit\xE0 e condizioni del luogo rispetto al prodotto proposto."],
        ["Superfici", "Individuare le aree interessate dalla movimentazione e le protezioni previste."],
        ["Impianto esistente", "Pianificare le lavorazioni e le eventuali interruzioni da comunicare al cliente."],
        ["Perimetro", "Eventuali adeguamenti ulteriori si quantificano separatamente prima dell'esecuzione."]
      ]),
      controlli: block("Collegamento all\u2019impianto\nesistente", "Il riscontro finale riguarda la configurazione prevista, con le verifiche applicabili ai componenti installati.", [
        ["Componenti", "Confrontare modelli, capacit\xE0 e dispositivi con la fornitura concordata."],
        ["Comunicazione", "Verificare l'interazione prevista tra accumulo, inverter e sistema di controllo."],
        ["Monitoraggio", "Controllare la lettura dei dati e la configurazione degli accessi concordati."],
        ["Funzioni aggiuntive", "Verificare solo le funzioni previste, distinguendo l'eventuale backup dall'uso ordinario."]
      ]),
      documenti: block("I documenti\ndella tua integrazione.", "La consegna documentale si riferisce all'intervento descritto. Pratiche e adempimenti applicabili vanno verificati sul caso concreto.", [
        ["Fornitura", "Elenco e identificazione dei componenti nuovi e delle opere eseguite."],
        ["Prodotti", "Schede disponibili, condizioni di garanzia e istruzioni dei produttori."],
        ["Intervento", "Documentazione tecnica e dichiarazioni previste per l'integrazione realizzata."],
        ["Uso", "Indicazioni per monitoraggio, manutenzione e segnalazioni al referente concordato."]
      ]),
      diario: block("L'integrazione,\nresa riconoscibile.", "Le fotografie concordate documentano le nuove parti e il loro contesto. Non vengono presentate immagini illustrative come prove di lavori eseguiti.", [
        ["Stato iniziale", "Configurazione esistente e posizione prevista prima dell'intervento."],
        ["Lavorazioni", "Dettagli utili delle sole opere comprese, dove documentabili."],
        ["Consegna", "Sistema completato e riferimenti dei componenti installati."]
      ]),
      ...Object.fromEntries(["garanzie", "bollette", "componenti", "costi", "cassa", "piano", "faq", "risparmio", "produzione", "recensioni"].map((p) => [`pagina_${p}`, { senzaFoto: true }])),
      pagina_decisione: { foto: [photo] }
    }
  };
  t.pdf_blocchi = completeModulePhotography(t.pdf_blocchi, "fotovoltaico");
  t.pdf_blocchi = { ...t.pdf_blocchi, modulo_defaults: structuredClone(t.pdf_blocchi) };
  return t;
}
var introduzioni2 = {
  "nuovo": "Osserva in quali ore usi gli elettrodomestici pi\xF9 spesso. A parit\xE0 di consumo annuo, la parte di energia che puoi usare direttamente dipende da quanto i consumi coincidono con la produzione.",
  "ampliamento": "Per valutare l\u2019ampliamento, confronta la produzione attuale con le ore in cui prelevi ancora energia dalla rete. Indica anche eventuali nuovi consumi previsti, come la ricarica dell\u2019auto.",
  "componenti": "Individua il componente da sostituire e quelli che resteranno in servizio. Marca e modello dell\u2019impianto esistente aiutano a capire quali collegamenti e adattamenti sono previsti.",
  "manutenzione": "Se hai notato una variazione nella produzione, indica da quando e in quali condizioni. Nel preventivo distingui le verifiche iniziali dagli eventuali ricambi e dalle riparazioni."
};
function createEditorialFvTemplate(base, companyId, id) {
  const c = FV_EDITORIAL[id];
  const t = createFullFvTemplate(base, companyId, "accumulo");
  const editorialBlock = (title, intro, entries, image) => ({ ...block(title, intro, entries, image), occhiello: c.title.toUpperCase() });
  Object.assign(t, {
    id: `local-fotovoltaico-${id}`,
    pdf_cover_hero: c.hero,
    pdf_cover_subhero: c.subtitle,
    pdf_cover_subhero_template: "",
    pdf_cover_eyebrow: c.title.toUpperCase(),
    pdf_cover_image_url: c.cover,
    chi_siamo_titolo: "Chi segue la tua proposta",
    percorso_cliente_intro: `<p>${c.subtitle}</p>`,
    valore_proposta_html: `<p>${c.scope}</p>`,
    consulente_descrizione_default: "Confronta con il referente prodotti, lavorazioni, responsabilit\xE0 e condizioni prima di confermare.",
    usp: c.checks.slice(0, 3).map(([titolo, descrizione]) => ({ titolo, descrizione })),
    cronoprogramma: c.phases.map(([fase, descrizione]) => ({ fase, descrizione, durata: "Da concordare" })),
    faq_items: c.faq.map(([domanda, risposta]) => ({ domanda, risposta })),
    garanzie_conversione: [
      { icona: "shield", titolo: "Lavori inclusi", descrizione: c.scope },
      { icona: "tools", titolo: c.checks[2][0], descrizione: c.checks[2][1] },
      { icona: "clock", titolo: "Programma concordato", descrizione: c.phases[2][1] },
      { icona: "document", titolo: "Consegna documentata", descrizione: c.phases[3][1] }
    ],
    pdf_cta_finale_titolo: "Prima di confermare",
    pdf_cta_finale_testo: `<p>Rivediamo insieme ${c.title.toLowerCase()}: attivit\xE0, componenti, prezzo e condizioni. Le parti non elencate restano da concordare.</p>`
  });
  t.pdf_blocchi = {
    modulo_intervento: id,
    modulo_edizione: 2,
    modulo_foto: [{ url: c.cover, nome: `${c.title} \xB7 copertina illustrativa` }, { url: c.detail, nome: "Dettaglio \xB7 immagine illustrativa" }, { url: "/pdf-stock/fotovoltaico/controllo-termografico.jpg", nome: "Controllo strumentale \xB7 solo se previsto, illustrativa" }, { url: "/pdf-stock/fotovoltaico/sopralluogo.jpg", nome: "Sopralluogo \xB7 illustrativa" }, { url: "/pdf-stock/fotovoltaico/consegna-app.jpg", nome: "Spiegazione e consegna \xB7 illustrativa" }].filter((x, i, all) => all.findIndex((y) => y.url === x.url) === i),
    comeFunziona: editorialBlock(c.title, introduzioni2[id], c.checks, c.detail),
    protezione: editorialBlock("Prima delle lavorazioni.\nSpazi e responsabilit\xE0.", c.scope, [c.checks[0], ["Accessi e aree interessate", "Concordare accessi, mezzi e aree di deposito riferiti alle attivit\xE0 descritte."], ["Interruzioni e interferenze", "Comunicare le interruzioni previste e coordinare le lavorazioni con l'utilizzo dell'immobile."], ["Parti da conservare", "Distinguere le componenti interessate dalle parti esistenti che restano escluse."]], "/pdf-stock/fotovoltaico/sopralluogo.jpg"),
    controlli: editorialBlock("Controlli sui componenti", "I controlli dipendono dai componenti e dai collegamenti previsti.", c.checks),
    documenti: editorialBlock("Un dossier da conservare.", "Documenti pertinenti all'intervento, non certificazioni o coperture presunte. Monitoraggio e app soltanto se inclusi.", [["Riepilogo delle attivit\xE0", c.scope], ["Prodotti e materiali", "Identificare i componenti forniti con schede, istruzioni e condizioni applicabili."], ["Riscontri e limiti", "Annotare verifiche svolte, parti non controllate ed eventuali attivit\xE0 residue."], ["Referente e assistenza", "Conservare i contatti e distinguere assistenza inclusa da servizi aggiuntivi."]], "/pdf-stock/fotovoltaico/consegna-app.jpg"),
    diario: editorialBlock("Le immagini del tuo intervento.", "Se concordata, la documentazione fotografica accompagna le fasi reali. Le foto illustrative del modello non sono lavori dell'azienda.", [["Prima", c.phases[0][1]], ["Durante", c.phases[2][1]], ["Consegna", c.phases[3][1]]]),
    testata_garanzie: { occhiello: "IMPEGNI E ASSISTENZA", titolo: "Chiarezza,\nanche dopo l'intervento.", intro: "Perimetro, prodotti e riferimenti da confermare nella proposta." },
    testata_domande: { occhiello: "LE TUE DOMANDE", titolo: "Prima di scegliere.", intro: c.title },
    ...Object.fromEntries(["garanzie", "componenti", "costi", "piano", "faq", "recensioni", "decisione"].map((p) => [`pagina_${p}`, { senzaFoto: true }]))
  };
  if (id === "componenti") {
    t.pdf_blocchi.protezione = { ...t.pdf_blocchi.protezione, foto: ["/pdf-stock/fotovoltaico/inverter-batteria-garage.jpg"] };
    t.pdf_blocchi.pagina_decisione = { foto: [c.cover], senzaFoto: false };
    t.pdf_blocchi.modulo_foto = t.pdf_blocchi.modulo_foto.filter((photo2) => !["/pdf-stock/fotovoltaico/controllo-termografico.jpg", "/pdf-stock/fotovoltaico/sopralluogo.jpg"].includes(photo2.url));
  }
  t.pdf_blocchi = completeModulePhotography(t.pdf_blocchi, "fotovoltaico");
  t.pdf_blocchi.modulo_defaults = structuredClone(t.pdf_blocchi);
  return t;
}
export {
  createFullFvTemplate
};
