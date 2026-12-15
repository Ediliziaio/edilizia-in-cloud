/**
 * I blocchi del preventivo: le pagine che raccontano come lavora l'azienda.
 *
 * Una libreria sola per tutti i moduli (otto edili, Serramenti, Fotovoltaico):
 * per ogni blocco i testi e le foto di serie di ciascun settore, che l'azienda
 * cambia dall'editor del modello. Le scelte dell'azienda stanno nella colonna
 * `pdf_blocchi` del modello, un oggetto { [chiave]: campi cambiati }: quello che
 * non ha toccato resta di serie, anche quando i testi di serie migliorano.
 *
 * Il diario fotografico e la pagina dei documenti richiedono una scelta
 * esplicita. Le altre pagine illustrano ciò che va verificato nell’offerta.
 *
 * I testi usano solo caratteri che i PDF con i caratteri di serie sanno stampare
 * (niente frecce né pedici: «CO2», non «CO₂»).
 */
import { eIcona, type NomeIcona } from "./iconePreventivo.ts";

export type ChiaveBlocco = "comeFunziona" | "compreso" | "protezione" | "controlli" | "documenti" | "diario";

export type SettoreBlocchi =
  | "serramenti" | "fotovoltaico" | "ristrutturazione" | "bagni" | "tetti"
  | "climatizzazione" | "elettrico" | "termoidraulico" | "pavimenti" | "piscine"
  // Il preventivo generico: copertina, tabella e condizioni. I blocchi raccontati
  // e le foto di serie appartengono ai moduli verticali, che hanno la loro scheda
  // per scriverli. Il generico non ha dove salvarli (quote_templates non ha
  // `pdf_blocchi`), quindi fino al 06/11/2026 si prendeva quelli di
  // «ristrutturazione» senza che nessuno li avesse scelti né potesse toglierli.
  | "generico";

export interface VoceBlocco {
  titolo: string;
  testo: string | null;
  icona: NomeIcona | null;
}

export interface ContenutoBlocco {
  occhiello: string;
  /** Una parola fra asterischi esce in corsivo, nel colore dell'azienda. */
  titolo: string;
  intro: string | null;
  voci: VoceBlocco[];
  /** Solo «Cosa è compreso»: quello che il preventivo non comprende. */
  escluse: VoceBlocco[];
  /** Indirizzi: foto di serie (/pdf-stock/…) o caricate dall'azienda. */
  foto: string[];
  nota: string | null;
}

export interface DescrizioneBlocco {
  chiave: ChiaveBlocco;
  /** Il nome nell'editor e nell'indice del documento. */
  etichetta: string;
  descrizione: string;
  /** Promette qualcosa al cliente: l'editor chiede di rileggerlo. */
  promessa: boolean;
}

export const BLOCCHI: DescrizioneBlocco[] = [
  { chiave: "comeFunziona", etichetta: "Come funziona", descrizione: "Le lavorazioni che non si vedono, spiegate con foto tecniche", promessa: false },
  { chiave: "compreso", etichetta: "Cosa è compreso", descrizione: "Cosa comprende il prezzo, e cosa resta fuori", promessa: true },
  { chiave: "protezione", etichetta: "Protezione della casa", descrizione: "Come proteggete la casa durante i lavori", promessa: true },
  { chiave: "controlli", etichetta: "Controlli di qualità", descrizione: "Cosa verificate prima della consegna", promessa: true },
  { chiave: "documenti", etichetta: "Documenti consegnati", descrizione: "I documenti previsti per questo intervento", promessa: true },
  { chiave: "diario", etichetta: "Diario fotografico", descrizione: "Le foto delle fasi, anche di quelle che poi restano nascoste", promessa: true },
];

export const descrizioneBlocco = (chiave: ChiaveBlocco): DescrizioneBlocco =>
  BLOCCHI.find((b) => b.chiave === chiave) as DescrizioneBlocco;

/**
 * Le pagine dei blocchi nei documenti con un ordine di pagine (Serramenti,
 * Fotovoltaico): l'identificativo della pagina e il blocco che mostra. «Cosa è
 * compreso» lì non c'è: Serramenti lo sceglie preventivo per preventivo, nella
 * proposta economica.
 */
export const PAGINE_BLOCCO = {
  come_funziona: "comeFunziona",
  protezione: "protezione",
  controlli: "controlli",
  documenti: "documenti",
  diario: "diario",
} as const satisfies Record<string, ChiaveBlocco>;

export type PaginaBlocco = keyof typeof PAGINE_BLOCCO;

export const bloccoDellaPagina = (id: string): ChiaveBlocco | null =>
  (PAGINE_BLOCCO as Record<string, ChiaveBlocco>)[id] ?? null;

/** Le foto di serie stanno nel sito, in public/pdf-stock. */
export const eFotoDiSerie = (url: string | null | undefined): boolean =>
  typeof url === "string" && /(^|\/)((pdf|cover)-stock|module-art)\//.test(url);

// ─── I testi di serie ────────────────────────────────────────────────────────

const v = (titolo: string, testo: string | null, icona: NomeIcona | null = null): VoceBlocco => ({ titolo, testo, icona });
const foto = (settore: string, ...file: string[]) => file.map((f) => `/pdf-stock/${settore}/${f}.jpg`);

const NOTA_FOTO = "Immagini indicative. Per prodotti e lavorazioni consulta le voci del preventivo.";

type Parziale = Partial<ContenutoBlocco>;

const COME_FUNZIONA: Record<SettoreBlocchi, Parziale> = {
  serramenti: {
    occhiello: "Come è fatto",
    titolo: "Cosa rende *isolante* un serramento.",
    intro: "Il comfort di una finestra dipende da quattro cose: il vetro, il suo bordo, il telaio e la posa. Ecco cosa guardare, e cosa guardiamo noi.",
    voci: [
      v("Il vetro", "La composizione del vetro incide sull’isolamento termico e acustico della finestra.", "strati"),
      v("Il bordo del vetro", "Il distanziatore fra le lastre, meglio se isolante («warm edge»): meno freddo e meno condensa sugli angoli.", "temperatura"),
      v("Il telaio", "Più camere e rinforzi dentro il profilo, guarnizioni continue: tenuta all'aria e all'acqua che dura negli anni.", "casa"),
      v("La posa", "Una finestra rende quanto la sua posa: il giunto con il muro va sigillato dentro, al centro e fuori.", "installazione"),
    ],
    foto: foto("serramenti", "tecnica-posa", "tecnica-canalina"),
  },
  fotovoltaico: {
    occhiello: "Come funziona",
    titolo: "Dal tuo tetto *alla tua presa*.",
    intro: "La produzione varia durante la giornata. Il modo in cui usi l’energia dipende anche dagli orari dei consumi.",
    voci: [
      v("Produce", "I pannelli trasformano la luce in energia elettrica: con il sole pieno al massimo, con il cielo coperto meno.", "sole"),
      v("Converte", "L'inverter la trasforma nella stessa corrente che usi in casa e la manda dove serve.", "energia"),
      v("Conserva", "Con la batteria, se è prevista, l'energia del giorno resta a disposizione la sera e la notte.", "batteria"),
      v("Scambia", "Quello che non usi va in rete; quando ti serve più energia di quella che produci, la prendi dalla rete.", "rete"),
    ],
    // Una foto sola, larga: la casa in sezione con il percorso dell'energia. Le due
    // tecniche di prima restano in libreria.
    // La tavola: produzione, casa alimentata, batteria, uso serale (22/09/2026).
    foto: foto("fotovoltaico", "tavola-giorno-e-sera"),
  },
  bagni: {
    occhiello: "Sotto le piastrelle",
    titolo: "Cosa c’è *sotto le piastrelle*",
    intro: "Prima di scegliere piastrelle e sanitari, controlla quali interventi sono previsti su scarichi, tubazioni e pareti.",
    voci: [
      v("Impermeabilizzazione", "Nella zona doccia contano anche gli angoli e i raccordi con lo scarico.", "acqua"),
      v("Scarichi e pendenze", "La posizione dello scarico e la pendenza del fondo influenzano il deflusso dell’acqua.", "strati"),
      v("Impianto idrico", "Tubazioni nuove per acqua calda e fredda, rubinetti di chiusura, e una prova di tenuta prima di chiudere le pareti.", "verifica"),
      v("Aria e comfort", "Il ricambio d’aria aiuta a limitare la condensa dopo la doccia.", "ventilazione"),
    ],
    foto: foto("bagni", "tecnica-doccia-spaccato", "tecnica-impianto-idraulico"),
  },
  ristrutturazione: {
    occhiello: "Dentro le pareti",
    titolo: "Una casa rifatta *dentro*, non solo in superficie.",
    intro: "In una ristrutturazione il valore sta anche in quello che resta nascosto: impianti, sottofondi, isolamenti. È lì che si decide se la casa funzionerà bene per i prossimi trent'anni.",
    voci: [
      v("Impianti a norma", "Elettrico e idraulico rifatti secondo le norme, con la dichiarazione di conformità a fine lavori.", "energia"),
      v("Sottofondi e massetti", "Un pavimento dura se il sottofondo è in piano e asciutto: lo verifichiamo prima di posare.", "strati"),
      v("Isolamento e comfort", "Dove sono previsti, isolamenti e impianti che riducono i consumi e rendono la casa più piacevole.", "temperatura"),
      v("Un solo regista", "Demolizioni, impianti, opere murarie e finiture messe in fila da un unico referente, senza rimpalli.", "calendario"),
    ],
    foto: foto("ristrutturazione", "tecnica-casa-sezionata"),
  },
  tetti: {
    occhiello: "Come è fatto",
    titolo: "Un tetto che *respira* e non lascia passare l'acqua.",
    intro: "Un tetto fatto bene è una sequenza di strati, ognuno con il suo compito: il risultato è una casa asciutta, calda d'inverno e fresca d'estate.",
    voci: [
      v("Struttura e freno al vapore", "La base portante e un telo che impedisce all'umidità di casa di entrare nell'isolante.", "casa"),
      v("Isolante", "Lo strato che trattiene il calore d'inverno e lo tiene fuori d'estate.", "temperatura"),
      v("Ventilazione", "L'aria entra dalla gronda ed esce dal colmo: porta via il caldo e l'umidità.", "ventilazione"),
      v("Manto e raccolta delle acque", "Tegole, lattonerie e grondaie guidano l'acqua lontano dalla casa.", "acqua"),
    ],
    // Una tavola verticale (22/09/2026): struttura, isolamento, ventilazione, copertura
    // in quattro foto. Una foto sola e verticale si mostra intera, con le voci accanto.
    foto: foto("tetti", "tavola-sistema-tetto"),
  },
  climatizzazione: {
    occhiello: "Come funziona",
    titolo: "Fresco d'estate, *caldo* d'inverno.",
    intro: "Una pompa di calore sposta il calore invece di produrlo: per questo consuma poco. Ecco cosa c'è dietro.",
    voci: [
      v("Unità interna", "Diffonde l'aria nella stanza, silenziosa, con i filtri che trattengono polvere e pollini.", "ventilazione"),
      v("Unità esterna", "Scambia il calore con l'aria di fuori: d'estate lo porta via, d'inverno lo porta dentro.", "temperatura"),
      v("Linee e condensa", "Tubazioni isolate e scarico della condensa con la pendenza giusta, senza gocciolamenti.", "acqua"),
      v("Manutenzione", "Filtri puliti e controlli periodici: l'impianto consuma meno e dura di più.", "verifica"),
    ],
    // La tavola: unità esterna, split, tubazioni, regolazione (22/09/2026).
    foto: foto("climatizzazione", "tavola-come-funziona"),
  },
  elettrico: {
    occhiello: "Dentro le pareti",
    titolo: "Un impianto *sicuro*, anche dove non si vede.",
    intro: "Quello che non vedi è quello che ti protegge: quadro, protezioni, linee e messa a terra.",
    voci: [
      v("Il quadro", "Interruttori separati per zone: un guasto in cucina non spegne tutta la casa.", "energia"),
      v("Le protezioni", "Differenziali e magnetotermici che intervengono in una frazione di secondo.", "protezione"),
      v("Le linee", "Cavi della sezione giusta per ogni utenza, nelle loro canalizzazioni.", "strati"),
      v("La conformità", "A fine lavori la dichiarazione di conformità, come chiede la legge.", "conformita"),
    ],
    // Il quadro nuovo, cablato in ordine (prima: una casa in sezione con i tubi dell'acqua).
    foto: foto("elettrico", "quadro"),
  },
  termoidraulico: {
    occhiello: "Come funziona",
    titolo: "Calore e acqua, *dove servono*.",
    intro: "Un impianto termico è una catena: chi produce il calore, chi lo porta nelle stanze, chi lo regola.",
    voci: [
      v("Generatore", "Caldaia o pompa di calore, scelta in base alla casa e ai consumi.", "fiamma"),
      v("Distribuzione", "Tubazioni isolate che portano il calore senza disperderlo lungo la strada.", "strati"),
      v("Terminali", "Radiatori o pavimento radiante: il calore arriva nelle stanze, dove serve.", "temperatura"),
      v("Collaudo e conformità", "Prova di tenuta dell'impianto e dichiarazione di conformità a fine lavori.", "verifica"),
    ],
    foto: foto("ristrutturazione", "tecnica-riscaldamento-pavimento"),
  },
  pavimenti: {
    occhiello: "Sotto il pavimento",
    titolo: "Un pavimento dura se è fatto *da sotto*.",
    intro: "La finitura si vede, il sottofondo no: ma è lui che decide se il pavimento resterà in piano e senza crepe.",
    voci: [
      v("Il supporto", "Umidità, planarità e pulizia verificate prima di iniziare.", "misura"),
      v("Il massetto", "Uno strato solido e in piano, con i tempi di asciugatura rispettati.", "strati"),
      v("La posa", "Colla e schema di posa scelti per il materiale e per l'ambiente.", "installazione"),
      v("I giunti", "Lungo i muri e sulle grandi superfici lasciano lavorare il pavimento senza rotture.", "verifica"),
    ],
    // La tavola: umidità, planarità, primer, collante (22/09/2026).
    foto: foto("pavimenti", "tavola-posa-da-sotto"),
  },
  piscine: {
    occhiello: "Come funziona",
    titolo: "Acqua limpida, *grazie al circuito*.",
    intro: "Una piscina è una vasca e un circuito: l'acqua viene aspirata, filtrata, trattata e rimandata in vasca, di continuo.",
    voci: [
      v("La vasca", "Struttura, impermeabilizzazione e rivestimento: ogni strato fa la sua parte.", "strati"),
      v("Il circuito", "Skimmer, pompa, filtro e bocchette di ritorno tengono l'acqua in movimento.", "acqua"),
      v("Il trattamento", "Il dosaggio dei prodotti mantiene l'acqua limpida e sana.", "verifica"),
      v("Il locale tecnico", "Tutto l'impianto in un posto solo, facile da controllare.", "casa"),
    ],
    foto: foto("piscine", "tecnica-filtrazione", "tecnica-vasca"),
  },
  // Il preventivo generico non racconta niente di serie: copertina, tabella e
  // condizioni. La voce resta vuota, ma deve esserci: la mappa obbliga ogni
  // settore, così chi aggiunge un modulo verticale nuovo ne scrive il contenuto.
  generico: {},
};

const COMPRESO_BASE: Parziale = {
  occhiello: "Le voci del preventivo",
  titolo: "Che cosa include *il prezzo*",
  intro: "Per verificare una fornitura, cerca la sua descrizione e la quantità prevista.",
  voci: [
    v("Lavorazioni descritte nel preventivo", null, "installazione"),
    v("Materiali e accessori indicati nelle singole voci", null, "materiali"),
    v("Servizi espressamente inclusi nel prezzo", null, "verifica"),
  ],
  escluse: [
    v("Lavori aggiuntivi da concordare", null, "escluso"),
    v("Opzioni indicate con un prezzo separato e non selezionate", null, "escluso"),
  ],
};
const COMPRESO: Partial<Record<SettoreBlocchi, Parziale>> = {
  bagni: { intro: "Controlla quali sanitari e finiture hai scelto. Per ciascuno verifica se la voce comprende anche il montaggio." },
  ristrutturazione: { intro: "Controlla le voci ambiente per ambiente. Per demolizioni e ripristini verifica quali superfici sono comprese." },
  serramenti: { intro: "Per ogni apertura controlla modello, accessori e posa. Verifica anche le voci per rimozione e smaltimento." },
  fotovoltaico: { intro: "Verifica quali componenti e pratiche comprende il prezzo. Cerca la batteria fra le voci se vuoi includere l’accumulo." },
};

const PROTEZIONE_BASE: Parziale = {
  occhiello: "Prima dei lavori",
  titolo: "Come preparare *gli spazi*",
  intro: "Segnalaci le stanze che usi ogni giorno e gli oggetti delicati. Questi dettagli aiutano a organizzare il lavoro.",
  voci: [
    v("Accessi", "Indica gli orari e i passaggi disponibili per il trasporto.", "porta"),
    v("Arredi", "Concordiamo quali mobili spostare e chi se ne occupa.", "casa"),
    v("Superfici", "Segnala pavimenti o rivestimenti che richiedono attenzioni particolari.", "protezione"),
    v("Parti comuni", "Comunicaci le regole del condominio per scale e ascensore.", "chiavi"),
    v("Fine lavori", "Verifica quali attività di pulizia e ritiro dei materiali sono incluse.", "pulizia"),
  ],
  foto: foto("comune", "protezione-ambienti", "pulizia-consegna"),
};

const PROTEZIONE: Partial<Record<SettoreBlocchi, Parziale>> = {
  serramenti: {
    intro: "Per la posa serve spazio davanti alle aperture. Concordiamo come gestire tende, mobili e passaggi tra le stanze.",
    foto: [...foto("serramenti", "protezione"), ...foto("comune", "pulizia-consegna")],
  },
  fotovoltaico: {
    titolo: "Accessi e *spazi tecnici*",
    intro: "La posizione dei componenti influisce sul percorso dei cavi e sugli spazi necessari.",
    voci: [
      v("Copertura", "Come si accede alle zone interessate dai lavori?", "casa"),
      v("Apparecchi", "Dove sono previsti inverter ed eventuali batterie?", "energia"),
      v("Collegamenti", "Quali locali attraversano i cavi?", "installazione"),
      v("Utenze", "Ci sono orari in cui occorre evitare interruzioni?", "verifica"),
    ], foto: foto("fotovoltaico", "sicurezza-tetto"),
  },
  bagni: { foto: [...foto("bagni", "protezione"), ...foto("comune", "pulizia-consegna")] },
  ristrutturazione: { foto: foto("ristrutturazione", "tavola-percorso-lavori") },
  tetti: {
    titolo: "Lavori sul tetto e *accessi*",
    intro: "Prima di fissare le date, considera gli spazi disponibili attorno all’edificio e gli ambienti sotto la copertura.",
    voci: [
      v("Cortile", "Quali accessi servono a chi abita nell’edificio?", "porta"),
      v("Sottotetto", "Ci sono locali abitati o oggetti da spostare?", "casa"),
      v("Materiali", "Dove possono sostare i mezzi e dove si possono depositare i materiali?", "trasporto"),
      v("Calendario", "Le condizioni meteo possono modificare la sequenza dei lavori.", "acqua"),
    ], foto: foto("tetti", "protezione"),
  },
  piscine: {
    titolo: "Gli spazi attorno *alla piscina*",
    intro: "Gli accessi al giardino e lo spazio per i mezzi incidono sull’organizzazione dei lavori.",
    voci: [
      v("Percorsi", "Verifica le dimensioni dei cancelli e gli ostacoli sul percorso.", "trasporto"),
      v("Giardino", "Indica le piante e le pavimentazioni da conservare.", "casa"),
      v("Terra di scavo", "Controlla se il prezzo comprende il trasporto del terreno.", "smaltimento"),
      v("Ripristini", "Verifica quali sistemazioni esterne sono previste.", "finiture"),
    ], foto: foto("piscine", "protezione"),
  },
};

const CONTROLLI_BASE: Parziale = {
  occhiello: "Controlli di qualità",
  titolo: "I punti *da verificare*",
  intro: "Questa lista aiuta a individuare i controlli pertinenti ai lavori previsti.",
  voci: [
    v("Misure e livelli", null, "misura"),
    v("Fissaggi", null, "installazione"),
    v("Tenuta", null, "acqua"),
    v("Funzionamento", null, "verifica"),
    v("Finiture", null, "finiture"),
    v("Verbale, se previsto", null, "documenti"),
  ],
  foto: foto("comune", "controllo-finale"),
};

const CONTROLLI: Partial<Record<SettoreBlocchi, Parziale>> = {
  serramenti: {
    voci: [
      v("Misure e squadro", "Ogni serramento in bolla e in squadro, prima di fissarlo.", "misura"),
      v("Fissaggi", "Tasselli e ancoraggi adatti al muro, nel numero giusto.", "installazione"),
      v("Sigillature", "Il giunto con il muro chiuso dentro, al centro e fuori.", "strati"),
      v("Tenuta all'acqua e all'aria", "Verifichiamo che acqua e spifferi restino fuori.", "acqua"),
      v("Apertura e chiusura", "Ante, maniglie e ferramenta regolate, una per una.", "verifica"),
      v("Pulizia e finiture", "Stato di coprifili, davanzali e vetri.", "pulizia"),
    ],
    // La tavola della posa: rilievo, giunto, regolazione delle ante, finiture (22/09/2026).
    foto: foto("serramenti", "tavola-posa-professionale"),
  },
  fotovoltaico: {
    voci: [
      v("Struttura e fissaggi", "Staffe e profili ancorati al tetto, controllati uno per uno.", "installazione"),
      v("Cablaggi e connettori", "Collegamenti serrati e protetti, stringa per stringa.", "energia"),
      v("Protezioni elettriche", "Sezionatori e protezioni installati e provati.", "protezione"),
      v("Prova di funzionamento", "Misure elettriche e prova dell'inverter prima della messa in servizio.", "verifica"),
      v("Monitoraggio", "Se incluso, verifica come accedere ai dati di produzione.", "monitoraggio"),
      v("Verbale di collaudo", "Tutto scritto, e consegnato a te.", "documenti"),
    ],
    // La tavola: fissaggi, cablaggi, termografia, collaudo (22/09/2026).
    foto: foto("fotovoltaico", "tavola-controlli"),
  },
  bagni: {
    voci: [
      v("Impermeabilizzazione", "Controllata prima di posare le piastrelle, angoli compresi.", "acqua"),
      v("Pendenze", "L'acqua deve correre verso lo scarico, senza ristagni.", "strati"),
      v("Tenuta dell'impianto", "Prova in pressione prima di chiudere le pareti.", "verifica"),
      v("Silicone e fughe", "Continui, puliti, senza punti scoperti.", "finiture"),
      v("Sanitari e rubinetteria", "Montati, regolati e provati.", "installazione"),
      v("Pulizia finale", "Prima dell’uso verifica i tempi di asciugatura dei materiali.", "pulizia"),
    ],
    // La tavola dell'acqua: guaina, nastri angolari, pendenze, sigillature (22/09/2026).
    foto: foto("bagni", "tavola-protezione-acqua"),
  },
  ristrutturazione: {
    voci: [
      v("Quote e livelli", "Pareti a piombo, pavimenti in piano, misure rispettate.", "misura"),
      v("Tenuta degli impianti", "Prove in pressione prima di chiudere tracce e massetti.", "verifica"),
      v("Impianto elettrico", "Verifiche e misure prima della consegna.", "energia"),
      v("Planarità", "Pavimenti e pareti controllati con la staggia.", "strati"),
      v("Finiture", "Stucchi, pitture e raccordi rivisti stanza per stanza.", "finiture"),
      v("Verbale, se previsto", "Quello che abbiamo verificato, scritto e consegnato.", "documenti"),
    ],
    foto: foto("ristrutturazione", "controllo-planarita", "controllo-elettrico"),
  },
  tetti: { foto: foto("tetti", "controllo-termico") },
  // La tavola: posizionamento, prova del vuoto, condensa, avviamento (22/09/2026).
  climatizzazione: { foto: foto("climatizzazione", "tavola-installazione-collaudo") },
  // La staggia sul massetto: è il controllo di chi posa un pavimento.
  pavimenti: { foto: foto("ristrutturazione", "controllo-planarita") },
  // La livella laser su una parete (la foto di serie) non è un controllo di questi
  // mestieri: il quadro provato col tester, la prova di tenuta del collettore,
  // l'analisi dell'acqua della vasca (22/09/2026).
  elettrico: { foto: foto("ristrutturazione", "controllo-elettrico") },
  termoidraulico: { foto: foto("termoidraulico", "collaudo") },
  piscine: { foto: foto("piscine", "collaudo") },
};

const DOCUMENTI_BASE: Parziale = {
  occhiello: "A fine lavori",
  titolo: "I documenti *da conservare*",
  intro: "Questa lista aiuta a raccogliere i documenti utili. Quelli pertinenti dipendono dai lavori eseguiti e dalle pratiche previste.",
  voci: [
    v("Dichiarazioni di conformità degli impianti", null, "conformita"),
    v("Schede tecniche dei prodotti", null, "documenti"),
    v("Manuali d'uso e manutenzione", null, "documenti"),
    v("Certificati di garanzia", null, "garanzia"),
    v("Verbale di collaudo", null, "verifica"),
    v("Documenti per le detrazioni, se previste", null, "detrazione"),
    v("Fatture", null, "pagamento"),
  ],
  foto: foto("comune", "consegna-documenti"),
};

const DOCUMENTI: Partial<Record<SettoreBlocchi, Parziale>> = {
  serramenti: {
    voci: [
      v("Dichiarazione di prestazione e marcatura CE", null, "conformita"),
      v("Schede tecniche dei serramenti", null, "documenti"),
      v("Certificati di garanzia", null, "garanzia"),
      v("Istruzioni d'uso e manutenzione", null, "documenti"),
      v("Documenti per le detrazioni, se previste", null, "detrazione"),
      v("Fatture", null, "pagamento"),
    ],
    foto: foto("serramenti", "storia-consegna-collaudo"),
  },
  fotovoltaico: {
    voci: [
      v("Dichiarazione di conformità dell'impianto", null, "conformita"),
      v("Pratiche con distributore e GSE", null, "pratiche"),
      v("Schede tecniche e garanzie dei produttori", null, "garanzia"),
      v("Manuali d'uso e manutenzione", null, "documenti"),
      v("Accesso al monitoraggio", null, "monitoraggio"),
      v("Documenti per la detrazione, se prevista", null, "detrazione"),
      v("Fatture", null, "pagamento"),
    ],
    foto: foto("fotovoltaico", "consegna-app"),
  },
};

const DIARIO_BASE: Parziale = {
  occhiello: "Diario dei lavori",
  titolo: "Le fasi *in fotografia*",
  intro: "Se il preventivo prevede un diario fotografico, concordiamo le fasi da riprendere e come ricevere le immagini.",
  voci: [
    v("Prima dell'intervento", "Com'era, per poter confrontare.", "foto"),
    v("Lavorazioni nascoste", "Impianti e strati prima di chiuderli.", "strati"),
    v("Materiali installati", "Cosa è stato messo, e dove.", "materiali"),
    v("Controlli e collaudo", "Le prove fatte, con il loro esito.", "verifica"),
    v("Risultato finale", "Il lavoro consegnato.", "casa"),
  ],
  foto: foto("comune", "lavorazioni-nascoste"),
};

const DIARIO: Partial<Record<SettoreBlocchi, Parziale>> = {
  serramenti: {
    intro: "Se desideri foto della posa, indica prima quali aperture e quali dettagli ti interessano. Alcuni raccordi restano coperti dopo la finitura.",
    voci: [
      v("Prima dell'intervento", "I vecchi serramenti e i vani, com'erano.", "foto"),
      v("Posa e sigillature", "I punti che poi saranno coperti.", "strati"),
      v("Serramenti installati", "Cosa è stato messo, e dove.", "materiali"),
      v("Risultato finale", "Il lavoro consegnato.", "casa"),
    ],
    // La tavola: com'era, la posa protetta, il serramento nuovo, il collaudo (22/09/2026).
    foto: foto("serramenti", "tavola-prima-durante-dopo"),
  },
  fotovoltaico: {
    intro: "Se sono previste fotografie, indica quali passaggi ti interessa conservare prima che i pannelli coprano la struttura.",
    voci: [
      v("Il tetto prima dei lavori", "Com'era, per poter confrontare.", "foto"),
      v("Ancoraggi e struttura", "Quello che poi resta sotto i pannelli.", "installazione"),
      v("Cavi e collegamenti", "Percorsi e protezioni.", "energia"),
      v("Impianto finito", "Il lavoro consegnato.", "sole"),
    ],
    foto: foto("fotovoltaico", "installazione"),
  },
  // Le tavole del prima, durante e dopo (22/09/2026): dalla demolizione al bagno finito,
  // dalla demolizione alla consegna della casa, dallo scavo al primo bagno in piscina.
  bagni: { foto: foto("bagni", "tavola-dal-vecchio-al-nuovo") },
  ristrutturazione: { foto: foto("ristrutturazione", "tavola-un-unico-progetto") },
  piscine: { foto: foto("piscine", "tavola-come-nasce") },
  // Lavori dentro casa: la tavola generale del prima, durante e dopo.
  elettrico: { foto: foto("comune", "tavola-prima-durante-dopo") },
  termoidraulico: { foto: foto("comune", "tavola-prima-durante-dopo") },
  // La parete di un appartamento coi tubi non è il diario di un tetto o di un
  // pavimento: la tavola dei lavori sul tetto (messa in sicurezza, rimozione, strati
  // nuovi, consegna), i tubi del riscaldamento a pavimento prima del massetto (22/09/2026).
  tetti: { foto: foto("tetti", "tavola-percorso-lavori") },
  pavimenti: { foto: foto("pavimenti", "diario") },
};

const TABELLE: Record<ChiaveBlocco, { base: Parziale | null; perSettore: Partial<Record<SettoreBlocchi, Parziale>> }> = {
  comeFunziona: { base: null, perSettore: COME_FUNZIONA },
  compreso: { base: COMPRESO_BASE, perSettore: COMPRESO },
  protezione: { base: PROTEZIONE_BASE, perSettore: PROTEZIONE },
  controlli: { base: CONTROLLI_BASE, perSettore: CONTROLLI },
  documenti: { base: DOCUMENTI_BASE, perSettore: DOCUMENTI },
  diario: { base: DIARIO_BASE, perSettore: DIARIO },
};

const VUOTO: ContenutoBlocco = { occhiello: "", titolo: "", intro: null, voci: [], escluse: [], foto: [], nota: null };

/** Il blocco com'è di serie per un settore. */
export function bloccoDiSerie(chiave: ChiaveBlocco, settore: SettoreBlocchi): ContenutoBlocco {
  // Il generico non ha contenuti di serie: esce solo quello che l'azienda scrive.
  if (settore === "generico") return { ...VUOTO };
  const { base, perSettore } = TABELLE[chiave];
  const proprio = perSettore[settore] ?? {};
  const unito: ContenutoBlocco = { ...VUOTO, ...(base ?? {}), ...proprio };
  // Una pagina con foto di serie lo dice: il cliente non deve credere di vedere un cantiere dell'azienda.
  if (unito.nota == null && unito.foto.length > 0) unito.nota = NOTA_FOTO;
  return unito;
}

// ─── La libreria delle foto (public/pdf-stock) ───────────────────────────────

/** Le foto di serie per cartella: quelle del settore e quelle comuni a tutti. */
export const FOTO_LIBRERIA: Record<string, string[]> = {
  bagni: ["controllo-impermeabilizzazione", "demolizione", "installazione", "protezione", "risultato-classico", "risultato-moderno", "storia-impermeabilizzazione", "storia-prima-durante-dopo", "tavola-dal-vecchio-al-nuovo", "tavola-protezione-acqua", "tecnica-doccia", "tecnica-doccia-spaccato", "tecnica-impianto-idraulico"],
  climatizzazione: ["controllo-collaudo", "estate", "installazione", "storia-prima-durante-dopo", "tavola-come-funziona", "tavola-installazione-collaudo", "tecnica-estate-inverno", "tecnica-multisplit", "unita-esterna"],
  comune: ["consegna-documenti", "controllo-finale", "domande", "giro-consegna", "lavorazioni-nascoste", "protezione-ambienti", "pulizia-consegna", "storia-assistenza", "tavola-controlli", "tavola-cosa-comprende", "tavola-prima-durante-dopo"],
  elettrico: ["quadro", "risultato", "sera", "tracce"],
  fotovoltaico: ["auto-elettrica-wallbox", "azienda-agricola", "batteria-modulare", "capannone", "co2-alberi", "co2-auto", "co2-bosco", "co2-voli", "componenti-elettrici", "consegna-app", "controllo-termografico", "dettaglio-celle", "fasi-installatori", "installazione", "inverter-batteria-garage", "inverter-monofase", "inverter-trifase", "investimento-impianto", "kit-fissaggio", "monitoraggio-app", "pannelli-neve", "pannelli-nuvoloso", "pannelli-pioggia", "pannello-bifacciale", "pannello-standard", "pannello-total-black", "quadro-elettrico", "sicurezza-tetto", "sopralluogo", "storia-bolletta-beneficio", "storia-bolletta-serena", "storia-drone-termografia", "storia-energia-serale", "storia-flusso-energia", "tavola-controlli", "tavola-giorno-e-sera", "tecnica-giorno-sera", "tecnica-percorso-energia", "villa-tetto-coppi", "villa-tetto-piano", "villa-tramonto", "vista-drone", "wallbox"],
  pavimenti: ["diario", "installazione", "materiali", "storia-prima-durante-dopo", "tavola-posa-da-sotto", "tecnica-giunto", "tecnica-stratigrafia", "vita"],
  pergole: ["installazione", "storia-prima-dopo", "tecnica-acqua", "tecnica-lamelle"],
  piscine: ["collaudo", "famiglia", "installazione", "locale-tecnico", "protezione", "risultato", "storia-prima-durante-dopo", "tavola-come-nasce", "tecnica-filtrazione", "tecnica-vasca"],
  ristrutturazione: ["cantiere", "cantiere-ordinato", "controllo-elettrico", "controllo-planarita", "protezione-scale", "risultato", "storia-ciclo-lavori", "storia-consegna-chiavi", "storia-prima-durante-dopo", "tavola-percorso-lavori", "tavola-un-unico-progetto", "tecnica-casa-sezionata", "tecnica-riscaldamento-pavimento"],
  serramenti: ["controllo-squadro", "controllo-tenuta-acqua", "dettaglio", "installazione", "protezione", "rilievo", "risultato", "storia-consegna-collaudo", "storia-famiglia-inverno", "storia-freddo-caldo", "storia-portafinestra", "storia-prima-durante-dopo", "storia-pulizia", "storia-sopralluogo-posa", "storia-termocamera", "tavola-posa-professionale", "tavola-prima-durante-dopo", "tecnica-canalina", "tecnica-posa", "tecnica-prima-dopo"],
  termoidraulico: ["collaudo", "pompa-di-calore", "risultato"],
  tetti: ["controllo-termico", "diario", "installazione", "isolamento", "protezione", "sottotetto", "squadra", "storia-prima-durante-dopo", "storia-strati", "tavola-percorso-lavori", "tavola-sistema-tetto", "tecnica-dispersione", "tecnica-tetto-ventilato"],
};

/** Le foto che l'editor propone per un settore: le sue, poi le comuni. */
export function fotoDellaLibreria(settore: SettoreBlocchi, salvati?: unknown): Array<{ url: string; nome: string }> {
  const modulo = salvati && typeof salvati === "object" ? (salvati as Record<string, unknown>).modulo_foto : null;
  if (Array.isArray(modulo)) {
    return modulo.filter((f): f is { url: string; nome: string } => Boolean(f) && typeof f === "object" && typeof f.url === "string" && /^\/(?:module-art|pdf-stock|cover-stock)\/[a-z0-9/_-]+\.(?:jpe?g|png|webp)$/i.test(f.url) && typeof f.nome === "string");
  }
  const cartelle = [settore, "comune"];
  return cartelle.flatMap((c) => (FOTO_LIBRERIA[c] ?? []).map((f) => ({ url: `/pdf-stock/${c}/${f}.jpg`, nome: f.replace(/-/g, " ") })));
}

// ─── Le scelte dell'azienda ──────────────────────────────────────────────────

const testo = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);

function leggiVoci(grezze: unknown): VoceBlocco[] | null {
  if (!Array.isArray(grezze)) return null;
  const voci = grezze
    .filter((g): g is Record<string, unknown> => Boolean(g) && typeof g === "object")
    .map((g) => ({ titolo: testo(g.titolo) ?? "", testo: testo(g.testo), icona: eIcona(g.icona) ? g.icona : null }))
    .filter((g) => g.titolo);
  return voci.length > 0 ? voci : null;
}

/**
 * Il blocco che esce: quello di serie, con sopra ciò che l'azienda ha cambiato.
 * Un campo vuoto o un elenco vuoto torna di serie; per togliere le foto c'è
 * `senzaFoto`, per togliere l'intera pagina l'interruttore del blocco.
 */
export function leggiBlocco(chiave: ChiaveBlocco, settore: SettoreBlocchi, salvati: unknown): ContenutoBlocco {
  const tutti = salvati && typeof salvati === "object" ? (salvati as Record<string, unknown>) : {};
  const defaults = tutti.modulo_defaults && typeof tutti.modulo_defaults === "object" ? tutti.modulo_defaults as Record<string, unknown> : {};
  const serie = applicaScelteBlocco(bloccoDiSerie(chiave, settore), defaults[chiave]);
  const s = tutti[chiave] && typeof tutti[chiave] === "object" ? (tutti[chiave] as Record<string, unknown>) : {};
  return applicaScelteBlocco(serie, s);
}

/** Two layers: intervention defaults first, company overrides second. No recursion. */
function applicaScelteBlocco(serie: ContenutoBlocco, salvati: unknown): ContenutoBlocco {
  const s = salvati && typeof salvati === "object" ? salvati as Record<string, unknown> : {};
  const fotoSalvate = Array.isArray(s.foto) ? (s.foto as unknown[]).map(testo).filter((u): u is string => Boolean(u)) : [];
  const foto = s.senzaFoto === true ? [] : fotoSalvate.length > 0 ? fotoSalvate : serie.foto;
  return {
    occhiello: testo(s.occhiello) ?? serie.occhiello,
    titolo: testo(s.titolo) ?? serie.titolo,
    intro: s.intro === "" ? null : testo(s.intro) ?? serie.intro,
    voci: leggiVoci(s.voci) ?? serie.voci,
    escluse: leggiVoci(s.escluse) ?? serie.escluse,
    foto,
    // La nota sulle foto di serie resta finché resta almeno una foto di serie.
    nota: testo(s.nota) ?? (foto.some(eFotoDiSerie) ? serie.nota ?? NOTA_FOTO : null),
  };
}

/** Il settore dei blocchi per un modulo: la chiave del modulo, o quello di Serramenti e Fotovoltaico. */
export function settoreBlocchi(modulo: string): SettoreBlocchi {
  const noti: SettoreBlocchi[] = ["generico", "serramenti", "fotovoltaico", "ristrutturazione", "bagni", "tetti", "climatizzazione", "elettrico", "termoidraulico", "pavimenti", "piscine"];
  return (noti as string[]).includes(modulo) ? (modulo as SettoreBlocchi) : "ristrutturazione";
}

// ─── Le foto delle pagine ────────────────────────────────────────────────────

/**
 * Una foto sola in una pagina che non è un blocco: la chiusura dei documenti
 * edili, il percorso e il confronto di Serramenti, le garanzie del Fotovoltaico…
 * Riempie lo spazio che quelle pagine lasciavano bianco. È di serie per settore
 * e l'azienda la cambia o la toglie: sta in `pdf_blocchi` sotto «pagina_<chiave>»,
 * con la forma dei blocchi ({ foto: [indirizzo], senzaFoto }), così la firma
 * delle foto private (_shared/immaginiModelloPdf.ts) la copre già.
 */
export type ChiaveFotoPagina =
  | "chiusura" | "percorso" | "confronto" | "cta"
  | "garanzie" | "bollette" | "decisione" | "componenti" | "costi" | "cassa" | "piano"
  // Edili: la foto che riempie la pagina quando il capitolo finisce a metà foglio.
  | "chiSiamo" | "tempi" | "computo" | "investimento" | "compreso" | "recensioni" | "domande"
  // Serramenti: la foto in fondo all'ultimo foglio della proposta, dell'allegato
  // tecnico e dei dettagli economici, quando la sezione finisce a metà foglio.
  | "proposta" | "allegato" | "dettagli"
  // Fotovoltaico: le foto sotto le domande frequenti, il risparmio e la produzione.
  | "faq" | "risparmio" | "produzione";

export const FOTO_PAGINE_ETICHETTE: Record<ChiaveFotoPagina, string> = {
  chiusura: "Foto dei prossimi passi",
  percorso: "Foto del percorso",
  confronto: "Foto del confronto",
  cta: "Foto della pagina finale",
  garanzie: "Foto delle garanzie",
  bollette: "Foto di «Perché farlo ora»",
  decisione: "Foto della pagina finale",
  componenti: "Foto dei componenti",
  costi: "Foto dei costi futuri",
  cassa: "Foto della cassa a 25 anni",
  piano: "Foto del piano economico",
  chiSiamo: "Foto sotto «Chi siamo»",
  tempi: "Foto dei tempi",
  computo: "Foto in fondo al computo",
  investimento: "Foto sotto il prezzo",
  compreso: "Foto di «Cosa è compreso»",
  recensioni: "Foto di «Dicono di noi»",
  domande: "Foto delle domande",
  proposta: "Foto in fondo alla proposta",
  allegato: "Foto in fondo all'allegato tecnico",
  dettagli: "Foto in fondo ai dettagli economici",
  faq: "Foto sotto le domande frequenti",
  risparmio: "Foto del risparmio",
  produzione: "Foto della produzione",
};

/**
 * Le pagine dei preventivi edili che si riempiono con una foto quando il capitolo
 * finisce a metà foglio: capitolo del documento → chiave della foto.
 */
export const RIEMPIMENTI_EDILI = {
  chiSiamo: "chiSiamo", percorso: "percorso", garanzie: "garanzie", tempi: "tempi",
  piano: "computo", investimento: "investimento", compreso: "compreso",
  recensioni: "recensioni", domande: "domande",
} as const satisfies Record<string, ChiaveFotoPagina>;

/**
 * Le foto che riempiono le pagine dei preventivi edili, uguali per tutti i mestieri.
 * Le chiavi consegnate stanno con «Dicono di noi», la coppia al tavolo col
 * preventivo sotto le domande, il giro della casa finita sotto «Cosa è compreso»
 * (22/09/2026). Le garanzie, una fila di schede, seguono il prezzo o salgono sulla
 * pagina del blocco dopo, e non hanno bisogno di una foto.
 */
const RIEMPIMENTI_DI_SERIE: Partial<Record<ChiaveFotoPagina, string>> = {
  chiSiamo: "ristrutturazione/cantiere",
  percorso: "comune/storia-assistenza",
  recensioni: "ristrutturazione/storia-consegna-chiavi",
  domande: "comune/domande",
  compreso: "comune/giro-consegna",
  tempi: "ristrutturazione/storia-ciclo-lavori",
};

/** Le foto di serie tranne quelle che per un mestiere non vanno. */
function riempimentiSenza(...chiavi: ChiaveFotoPagina[]): Partial<Record<ChiaveFotoPagina, string>> {
  return Object.fromEntries(Object.entries(RIEMPIMENTI_DI_SERIE).filter(([k]) => !chiavi.includes(k as ChiaveFotoPagina)));
}

/** Le foto di serie: «cartella/file» in public/pdf-stock, o un percorso intero del sito. */
const FOTO_PAGINE: Partial<Record<SettoreBlocchi, Partial<Record<ChiaveFotoPagina, string>>>> = {
  serramenti: {
    percorso: "serramenti/storia-prima-durante-dopo",
    confronto: "serramenti/storia-termocamera",
    cta: "serramenti/storia-famiglia-inverno",
    // Escono solo se la sezione finisce a metà foglio. Nessuna è già nei blocchi di serie.
    proposta: "comune/consegna-documenti",
    // Il dettaglio di una finestra nuova (22/09/2026; prima una livella laser su un muro).
    allegato: "serramenti/dettaglio",
    dettagli: "serramenti/tecnica-prima-dopo",
    // Sotto il prezzo, quando la pagina economica lascia mezzo foglio bianco (07/10/2026): un salotto con le finestre nuove.
    investimento: "serramenti/risultato",
  },
  fotovoltaico: {
    garanzie: "fotovoltaico/villa-tramonto",
    bollette: "fotovoltaico/storia-bolletta-beneficio",
    decisione: "fotovoltaico/storia-energia-serale",
    componenti: "fotovoltaico/inverter-batteria-garage",
    costi: "fotovoltaico/storia-bolletta-serena",
    cassa: "fotovoltaico/villa-tetto-coppi",
    piano: "fotovoltaico/monitoraggio-app",
    // Riempiono il bianco di pagine con poco contenuto; nessuna è già in un blocco di serie.
    faq: "fotovoltaico/sopralluogo",
    risparmio: "fotovoltaico/tecnica-giorno-sera",
    produzione: "fotovoltaico/vista-drone",
    recensioni: "fotovoltaico/villa-tetto-piano",
  },
  // Edili. Una foto per pagina, mai la stessa due volte nello stesso documento:
  // né quella di copertina, né quelle dei blocchi di serie (vedi il test). Le
  // pagine che si riempiono (chi siamo, come lavoriamo, garanzie, tempi) la
  // mostrano solo se il capitolo lascia mezza pagina bianca.
  // Le garanzie, quando il prezzo riempie la sua pagina, restano da sole su un foglio:
  // lì un bagno finito (una copertina di serie che il documento non usa).
  bagni: {
    ...RIEMPIMENTI_DI_SERIE, chiusura: "bagni/risultato-classico", computo: "bagni/installazione",
    investimento: "/cover-stock/bagni/1.jpg", garanzie: "/cover-stock/bagni/3.jpg",
  },
  // La «ristrutturazione/storia-ciclo-lavori» qui è già in «Cosa è compreso».
  ristrutturazione: {
    ...RIEMPIMENTI_DI_SERIE, chiusura: "ristrutturazione/risultato", tempi: "comune/controllo-finale",
    computo: "ristrutturazione/tecnica-riscaldamento-pavimento", investimento: "/cover-stock/ristrutturazione/1.jpg",
  },
  // Le foto del mestiere (22/09/2026): la squadra sul tetto, il sottotetto finito, la
  // posa come foto dei tempi (la copertina ora è sua). Il cantiere in un appartamento
  // e il ciclo di una ristrutturazione non sono un tetto né una piscina.
  tetti: {
    ...riempimentiSenza("tempi"), chiSiamo: "tetti/squadra", tempi: "tetti/installazione",
    // In fondo al piano gli strati fotografati prima di chiuderli (non più il disegno
    // con le frecce); in «Cosa è compreso» la posa dell'isolante, non una casa finita.
    chiusura: "tetti/storia-prima-durante-dopo", computo: "tetti/diario", investimento: "tetti/sottotetto",
    compreso: "tetti/isolamento",
  },
  climatizzazione: {
    ...riempimentiSenza("tempi"), chiSiamo: "climatizzazione/controllo-collaudo", tempi: "climatizzazione/installazione",
    chiusura: "climatizzazione/storia-prima-durante-dopo",
    computo: "climatizzazione/unita-esterna", investimento: "climatizzazione/estate",
  },
  elettrico: { ...RIEMPIMENTI_DI_SERIE, chiusura: "elettrico/risultato", computo: "elettrico/tracce", investimento: "elettrico/sera" },
  termoidraulico: {
    ...RIEMPIMENTI_DI_SERIE, chiusura: "termoidraulico/risultato", computo: "bagni/tecnica-impianto-idraulico",
    investimento: "termoidraulico/pompa-di-calore",
  },
  pavimenti: {
    ...RIEMPIMENTI_DI_SERIE, tempi: "pavimenti/installazione", chiusura: "pavimenti/storia-prima-durante-dopo",
    computo: "pavimenti/materiali", investimento: "pavimenti/vita",
  },
  piscine: {
    ...riempimentiSenza("chiSiamo", "tempi"), chiSiamo: "piscine/installazione", chiusura: "piscine/risultato",
    computo: "piscine/locale-tecnico", investimento: "piscine/famiglia",
    // Dallo scavo al primo bagno: il giro di una casa finita qui non c'entra.
    compreso: "piscine/storia-prima-durante-dopo",
  },
};

export const chiaveSalvataFotoPagina = (chiave: ChiaveFotoPagina): string => `pagina_${chiave}`;

/** La foto di serie di una pagina per un settore, o null se quella pagina non ne ha. */
export function fotoPaginaDiSerie(chiave: ChiaveFotoPagina, settore: SettoreBlocchi): string | null {
  const file = FOTO_PAGINE[settore]?.[chiave];
  if (!file) return null;
  return file.startsWith("/") ? file : `/pdf-stock/${file}.jpg`;
}

/** La foto che esce in quella pagina: quella scelta dall'azienda, altrimenti quella di serie. */
export function leggiFotoPagina(chiave: ChiaveFotoPagina, settore: SettoreBlocchi, salvati: unknown): string | null {
  const tutti = salvati && typeof salvati === "object" ? (salvati as Record<string, unknown>) : {};
  const defaults = tutti.modulo_defaults && typeof tutti.modulo_defaults === "object" ? tutti.modulo_defaults as Record<string, unknown> : {};
  const s = tutti[chiaveSalvataFotoPagina(chiave)] ?? defaults[chiaveSalvataFotoPagina(chiave)];
  const scelta = s && typeof s === "object" ? (s as Record<string, unknown>) : {};
  if (scelta.senzaFoto === true) return null;
  const propria = Array.isArray(scelta.foto) ? (scelta.foto as unknown[]).map(testo).find(Boolean) : null;
  return propria ?? fotoPaginaDiSerie(chiave, settore);
}
