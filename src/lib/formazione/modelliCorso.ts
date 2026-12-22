/**
 * Modelli per partire: testi veri e brevi, da adattare. Dove serve un dato dell'azienda c'è «[completa: …]», e finché
 * resta il corso non si pubblica (vedi `cosaManca`). Prima (fino al 22/12/2026) i contenuti erano solo un elenco di
 * argomenti con scritto «PDF · 12 pagine» o «Video · 12 min»: nessun PDF e nessun video.
 */
import type { PortalAssetType } from "@/lib/portalLearningApi";
import type { Contenuto, ModelloCorso, Modulo } from "@/lib/formazione/corsi";

type Parte = [titolo: string, contenuti: Array<[tipo: PortalAssetType, titolo: string, testo: string]>];

function modello(dati: Omit<ModelloCorso, "modules" | "assets">, parti: Parte[]): ModelloCorso {
  const modules: Modulo[] = [];
  const assets: Contenuto[] = [];
  parti.forEach(([titolo, contenuti], m) => {
    const moduleId = `${dati.id}-m${m + 1}`;
    modules.push({ id: moduleId, title: titolo, description: "", lessons: contenuti.length, duration: "", completedRate: 0 });
    contenuti.forEach(([type, title, content], c) => {
      assets.push({ id: `${moduleId}-c${c + 1}`, title, type, duration: "", moduleId, downloadable: false, content });
    });
  });
  return { ...dati, modules, assets };
}

export const MODELLI_CORSO: ModelloCorso[] = [
  modello(
    {
      id: "tpl-onboarding",
      title: "Benvenuto in azienda",
      description: "Il primo giorno, gli orari e a chi chiedere.",
      area: "onboarding",
      audience: "tutti",
    },
    [
      ["Il primo giorno", [
        ["procedura", "Cosa fare appena arrivi",
          "1. Presentati al tuo responsabile: [completa: nome e telefono].\n2. Consegna in ufficio documento, codice fiscale e IBAN, se non l'hai già fatto.\n3. Firma il contratto e fatti dare la tua copia.\n4. Scarica l'app dell'azienda ed entra con l'accesso ricevuto.\n5. Ritira quello che ti serve per lavorare: abiti, scarpe, attrezzi, chiavi.\n6. Prima di andare via chiedi dove e a che ora presentarti domani."],
      ]],
      ["Orari e assenze", [
        ["testo", "Orari, ferie e malattia",
          "Orario di lavoro: [completa: orario e pausa].\n\nFerie e permessi si chiedono dall'app, con almeno [completa: giorni] giorni di anticipo. Valgono solo quando la richiesta risulta approvata.\n\nMalattia: avvisa subito il tuo responsabile, prima dell'inizio del turno. Poi vai dal medico e manda in ufficio il numero del certificato.\n\nRitardo: basta un messaggio, ma prima dell'orario di inizio."],
        ["testo", "A chi chiedere",
          "Lavoro e cantiere: il tuo responsabile.\nBusta paga, contratto e documenti: [completa: nome in ufficio].\nProblemi con l'app: [completa: nome].\n\nSe hai un dubbio chiedi prima di fare: costa meno che rifare."],
      ]],
    ],
  ),
  modello(
    {
      id: "tpl-sicurezza",
      title: "Sicurezza in cantiere: il ripasso",
      description: "Le regole di tutti i giorni. È un ripasso interno: non sostituisce il corso obbligatorio con attestato.",
      area: "sicurezza",
      audience: "operai",
    },
    [
      ["Prima di entrare", [
        ["testo", "Cosa indossare sempre",
          "Casco allacciato, scarpe antinfortunistiche, guanti adatti al lavoro e abiti ad alta visibilità.\n\nIn più, quando serve: occhiali per tagliare e smerigliare, cuffie o tappi con macchine rumorose, mascherina con polvere, imbracatura in quota.\n\nSe un dispositivo è rotto o manca, fermati e chiedilo. Non si comincia senza."],
        ["procedura", "Il controllo di inizio giornata",
          "1. Guarda la zona dove lavori: buche, bordi liberi, cavi, materiale in bilico.\n2. Controlla scale, ponteggi e parapetti prima di salirci.\n3. Controlla cavi e spine degli attrezzi elettrici.\n4. Verifica dove sono estintore, cassetta di pronto soccorso e uscita.\n5. Se qualcosa non va, avvisa il capocantiere e non usare quella zona."],
      ]],
      ["Lavori a rischio", [
        ["testo", "In quota e con i carichi",
          "Sopra i due metri serve sempre una protezione: parapetto, ponteggio o imbracatura agganciata a un punto sicuro. La scala serve per salire o per lavori brevi, non come piano di lavoro.\n\nNon passare e non sostare sotto un carico sospeso.\n\nQuando sollevi a mano piega le gambe, tieni il peso vicino e fatti aiutare se è pesante o ingombrante."],
      ]],
      ["Se succede qualcosa", [
        ["procedura", "Infortunio o emergenza",
          "1. Fermati e metti in sicurezza la zona, senza metterti in pericolo.\n2. Chiama il 112 e spiega dove siete, cosa è successo e quante persone sono coinvolte.\n3. Non spostare chi è ferito, a meno che non ci sia un pericolo immediato.\n4. Avvisa il capocantiere e gli addetti al primo soccorso: [completa: nomi].\n5. Segnala anche gli incidenti mancati: servono a evitare il prossimo."],
        ["quiz", "Domande di verifica",
          "1. Cosa fai se manca un dispositivo di protezione?\n2. Da che altezza serve una protezione contro le cadute?\n3. Puoi passare sotto un carico sospeso?\n4. Che numero chiami in emergenza e cosa dici?\n5. A chi segnali un pericolo?"],
      ]],
    ],
  ),
  modello(
    {
      id: "tpl-procedure-operative",
      title: "Come lavoriamo: materiale e rapportini",
      description: "Cosa fare quando arriva la merce e a fine giornata.",
      area: "procedure",
      audience: "tutti",
    },
    [
      ["Quando arriva il materiale", [
        ["procedura", "Controllare la merce e il documento di trasporto",
          "1. Prima di firmare conta i colli e confrontali con il documento di trasporto.\n2. Guarda se ci sono danni e fai una foto.\n3. Se manca qualcosa o è rovinato, scrivilo sul documento prima di firmare.\n4. Fotografa il documento e caricalo nell'app, sulla commessa giusta.\n5. Metti il materiale al riparo e avvisa chi lo aspetta."],
      ]],
      ["A fine giornata", [
        ["procedura", "Compilare il rapportino",
          "1. Apri l'app e scegli il cantiere dove hai lavorato.\n2. Segna le ore vere, anche se sono più o meno del solito.\n3. Scrivi cosa è stato fatto e cosa resta da fare.\n4. Aggiungi almeno una foto del lavoro.\n5. Invia il rapportino in giornata: domani i dettagli non si ricordano più."],
      ]],
    ],
  ),
  modello(
    {
      id: "tpl-regolamento-interno",
      title: "Regolamento interno",
      description: "Le regole dell'azienda, da leggere e confermare.",
      area: "procedure",
      audience: "tutti",
    },
    [
      ["Le regole", [
        ["testo", "Comportamento e strumenti",
          "Rispetto: con colleghi, clienti e vicini del cantiere si parla con educazione.\n\nMezzi e attrezzi dell'azienda si usano solo per lavoro, si tengono puliti e i guasti si segnalano subito.\n\nTelefono: durante il lavoro solo per necessità, mai mentre si guida o si usa una macchina.\n\nAlcol e droghe: vietati prima e durante il lavoro.\n\nFumo: solo dove è permesso.\n\nAltre regole: [completa: regole della vostra azienda]."],
        ["testo", "Dati e riservatezza",
          "Non dare a nessuno indirizzi, telefoni o foto dei clienti.\n\nLe foto del cantiere si caricano nell'app, non sui social, salvo permesso dell'azienda.\n\nLe password sono personali: non si prestano e non si scrivono sui foglietti."],
      ]],
      ["Conferma", [
        ["quiz", "Hai capito tutto?",
          "1. A chi segnali un guasto a un mezzo?\n2. Dove si caricano le foto del cantiere?\n3. Puoi prestare la tua password a un collega?\n\nSe hai un dubbio parlane con il responsabile prima di segnare il corso come fatto."],
      ]],
    ],
  ),
  modello(
    {
      id: "tpl-vendita",
      title: "Dalla telefonata alla firma",
      description: "Cosa chiedere, come presentare il preventivo e come richiamare.",
      area: "commerciale",
      audience: "commerciali",
    },
    [
      ["La prima telefonata", [
        ["testo", "Le domande da fare",
          "Che lavoro serve e in che edificio?\nPerché proprio adesso? È successo qualcosa?\nEntro quando vorrebbe finire?\nChi decide insieme a lei?\nHa già altri preventivi?\nHa un'idea della spesa?\n\nChiudi sempre con una data: il sopralluogo o la prossima telefonata."],
      ]],
      ["Il preventivo", [
        ["testo", "Presentarlo bene",
          "Presentalo di persona o in videochiamata, non solo per email.\n\nParti da quello che il cliente ti ha raccontato, poi spiega cosa fate, in quanto tempo e con quali garanzie. Il prezzo viene dopo.\n\nSe dice che è caro chiedi: «Rispetto a cosa?». Confrontate le voci, non solo il totale. Lo sconto non è la prima risposta: puoi cambiare quello che è compreso."],
        ["procedura", "Dopo l'invio",
          "1. Il giorno dopo chiama per sapere se è tutto chiaro.\n2. Dopo tre giorni chiedi cosa manca per decidere.\n3. Dopo una settimana proponi una data di inizio lavori.\n4. Se dice di no chiedi il motivo e scrivilo nella scheda: serve per il prossimo."],
      ]],
    ],
  ),
];
