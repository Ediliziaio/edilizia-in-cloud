import type { TettoGeom } from "../../../../shared/planimetrie/tetto.ts";
import type { CollettoreRadiante, TracciatoImpianto, ZonaRadiante } from "../../../../shared/planimetrie/modello.ts";
import type { CircuitoRadiante } from "../../../../shared/planimetrie/circuitiRadianti.ts";
/**
 * Tipi del 3D delle planimetrie.
 *
 * Due famiglie:
 *  - `PiantaPer3D` è ciò che la costruzione del 3D legge: muri, aperture, locali ed
 *    elementi di UN livello, in centimetri, nelle coordinate della pianta (x verso
 *    destra, y verso il basso, come sullo schermo). La produce `adattatore.ts` dal
 *    modello della planimetria: se il modello cambia, cambia l'adattatore, non il 3D.
 *  - `Scena3D` è il risultato: mesh già triangolate, in metri, con l'asse Y verso
 *    l'alto (convenzione di glTF e di three.js). Il punto (x, y) della pianta va in
 *    (x/100, 0, y/100): guardando dall'alto con il nord in cima si rivede la pianta.
 */

export type StatoOggetto = "esistente" | "demolire" | "nuovo";

/** Cosa mostrare: lo stato di fatto, il progetto, o entrambi con i colori giallo/rosso. */
export type Vista3D = "fatto" | "progetto" | "confronto";

export interface Punto2 {
  x: number;
  y: number;
}

export interface MuroPer3D {
  id: string;
  /** Asse del muro, in cm. */
  a: Punto2;
  b: Punto2;
  spessore: number;
  altezza: number;
  stato: StatoOggetto;
  /** Ante e sistema scelti da chi ha fatto la pianta: senza, la finestra resta il solo vetro. */
  ante?: number;
  scorrevole?: boolean;
}

/** `varco` = passaggio senza infisso. */
export type TipoApertura = "porta" | "finestra" | "portafinestra" | "varco";

export interface AperturaPer3D {
  id: string;
  muroId: string;
  tipo: TipoApertura;
  /** Distanza del CENTRO dell'apertura dall'estremo `a` del muro, lungo l'asse, in cm. */
  posizione: number;
  larghezza: number;
  altezza: number;
  /** Altezza del davanzale dal pavimento (0 per le porte), in cm. */
  davanzale: number;
  /** Numero di ante e se scorre: assente = telaio non disegnato. */
  ante?: number;
  scorrevole?: boolean;
  /** Una vetrata fissa resta chiusa durante la visita. */
  fisso?: boolean;
  /** Lato delle cerniere per la posizione della maniglia. */
  cardineP2?: boolean;
  latoApertura?: "sinistra" | "destra";
  /** Oscurante e cassonetto scelti da chi ha fatto la pianta (tapparella, veneziana, persiana, scuri). */
  oscurante?: { tipo: "tapparella" | "veneziana" | "persiana" | "scuro"; ante: number; cassonetto?: { tipo: "monoblocco" | "a_filo" | "esterno"; altezza: number; profondita: number } };
  /** Zanzariera (sul filo interno del vano); `altezzaPersa` = cm presi in testa da un cassonetto monoblocco. */
  zanzariera?: { tipo: "laterale" | "verticale" | "plisse" | "battente" | "incastro"; altezzaPersa: number };
  /**
   * esistente = c'è e resta; nuovo = da aprire in un muro (demolizione della muratura);
   * demolire = da chiudere (tamponamento, muratura nuova).
   */
  stato: StatoOggetto;
}

export interface LocalePer3D {
  finiture?: import("../../../../shared/planimetrie/modello.ts").Finiture;
  id: string;
  nome: string;
  destinazione: string;
  /** Contorno interno del locale (filo muro), in cm. */
  contorno: Punto2[];
  altezza: number;
  unita?: string;
  aperto?: boolean;
}

export interface ElementoPer3D {
  /** Quota della base, cm dal pavimento; assente conserva la posa del modello legacy. */
  quotaDaPavimento?: number;
  id: string;
  /** wc, bidet, lavabo, doccia, vasca, letto, divano, tavolo, sedia, cucina, frigorifero, armadio, comodino, caldaia… */
  tipo: string;
  /** Centro dell'ingombro in pianta (y verso il basso), in cm. */
  centro: Punto2;
  /** Gradi, in senso orario sulla pianta. A 0° il retro dell'elemento guarda verso l'alto della pianta. */
  rotazione: number;
  /** Ingombro in cm; se mancano si usano le misure tipiche del tipo. */
  larghezza?: number;
  profondita?: number;
  altezza?: number;
  localeId?: string;
  colore?: string;
  modello?: string;
  trattiSimbolo?: Punto2[][];
  alzateCad?: import("../../../../shared/planimetrie/modello.ts").AlzataCad[];
  /** Ascensore: senza la cabina (ai piani dove non si ferma, resta il vano con la porta di piano). */
  senzaCabina?: boolean;
  /** Altezza fino al pavimento del piano sopra, in cm (travi e solai ci arrivano a filo). */
  interpiano?: number;
}

/** Lotto e aree esterne: superfici a terra (y verso il basso, cm). */
export interface AreaPer3D {
  id: string;
  tipo: string;
  contorno: Punto2[];
  /** Solo per il lotto: la recinzione lungo il confine (predefinito: sì). */
  recinzione?: boolean;
  /** Quota della superficie, in cm (terrazzamenti, rialzi). */
  quota?: number;
}

export interface PiantaPer3D {
  interventiEdilizi?: import("../../../../shared/planimetrie/interventiEdilizi").InterventoEdilizio[];
  statoInterventi?: import("../../../../shared/planimetrie/modello").StatoPianta;
  /** Zone e facce in coordinate canoniche del documento (Y verso l’alto). */
  superficiFiniture?: import("../../../../shared/planimetrie/superficiFiniture").SuperficieFinituraProgetto[];
  nord?: number;
  infissiProgetto?: import("../../../../shared/planimetrie/materialiProgetto.ts").InfissiProgetto;
  muri: MuroPer3D[];
  aperture: AperturaPer3D[];
  locali: LocalePer3D[];
  elementi: ElementoPer3D[];
  tracciatiImpianti?: TracciatoImpianto[];
  pavimentoRadiante?: ZonaRadiante[];
  reteRadiante?: { collettore: CollettoreRadiante; circuiti: CircuitoRadiante[] };
  /** Reti aerauliche visualizzate nello studio della tavola, in cm. */
  canaliAria?: { id: string; rete: "mandata" | "ripresa"; da: Punto2; a: Punto2; larghezza?: number; altezza?: number; quota: number }[];
  raccordiAria?: RaccordoAria3D[];
  incrociAria?: IncrocioAria3D[];
  aree?: AreaPer3D[];
  /** Il tetto sopra il piano (Livello.tetto): si vede quando c'è il soffitto. */
  tetto?: TettoGeom;
  /** Punti quotati del terreno (cm, y in giù): con due o più il prato intorno è in pendenza. */
  terreno?: Array<{ x: number; y: number; quota: number }>;
}

export type RaccordoAria3D = {
  id: string;
  tipo: "curva" | "derivazione";
  rete: "mandata" | "ripresa";
  punto: Punto2;
  rami: { trattoId: string; asse: "x" | "y"; verso: -1 | 1 }[];
  coperto: boolean;
  selezionato?: boolean;
};

export type IncrocioAria3D = {
  id: string;
  punto: Punto2;
  quoteCm: [number, number];
  selezionato?: boolean;
};

// ─── Risultato ──────────────────────────────────────────────────────────────

export type V3 = [number, number, number];

export type GenereMesh = "muro" | "vano" | "tamponamento" | "nodo" | "pavimento" | "soffitto" | "vetro" | "elemento";

export type StratoEsploso3D = "fondazioni" | "pavimenti" | "impianti" | "pareti" | "arredi" | "soffitti" | "copertura";

export type ModelloAuto3D = "compatta" | "berlina" | "suv" | "highland" | "station_wagon_tevy";

export interface PosizioneModello3D<Modello extends string> {
  modello: Modello;
  centro: V3;
  misure: V3;
  rotazione: number;
  colore?: string;
}

export interface Mesh3D {
  id: string;
  /** Nome leggibile, finisce nei file esportati (Blender lo mostra nell'elenco oggetti). */
  nome: string;
  genere: GenereMesh;
  /** Chiave in `Scena3D.materiali`. */
  materiale: string;
  /** id dell'oggetto della pianta da cui viene (muro, apertura, locale, elemento). */
  riferimento: string;
  /** Solo per i muri perimetrali: verso l'esterno della casa, in pianta (x, z). La facciata si applica da quel lato. */
  esterno?: [number, number];
  /** Strato esplicito per gli elementi che condividono lo stesso genere di mesh. */
  stratoEsploso?: StratoEsploso3D | null;
  /** La carrozzeria individua la posa dell'auto. Il visore e i render caricano il modello di dettaglio. */
  auto?: PosizioneModello3D<ModelloAuto3D>;
  /** Una parte del modello leggero conserva la posa del corrispondente asset di catalogo. */
  arredoCatalogo?: PosizioneModello3D<import("../../../../shared/planimetrie/modelliArredo").ModelloCatalogo3D>;
  posizioni: number[];
  normali: number[];
  /** UV originali del modello importato, nel verso glTF (V = 0 in alto). */
  uv?: number[];
  indici: number[];
  /** Facce piane (rettangoli e poligoni) prima della triangolazione. */
  facce: number;
}

export interface Materiale3D {
  nome: string;
  /** Colore sRGB, "#rrggbb". */
  colore: string;
  /** 1 = opaco. */
  opacita: number;
  ruvidita: number;
  metallico?: number;
  velluto?: { colore: string; ruvidita: number };
  speculare?: { colore: string; intensita: number };
  emissione?: { colore: string; intensita: number };
  doppioLato?: boolean;
  /** Campione reale, ripetuto in metri (non dipende dalle dimensioni della stanza). */
  finituraProgetto?: boolean;
  /** `rotazione` in gradi: verso della posa sulle facce orizzontali (vedi `uvFinitura`). */
  tessitura?: { trama: string; metri: [number, number]; tinta?: string; occlusioneMetallo?: boolean; rotazione?: number };
}

export interface Limiti3D {
  min: V3;
  max: V3;
}

export interface Scena3D {
  mesh: Mesh3D[];
  nord?: number;
  materiali: Record<string, Materiale3D>;
  limiti: Limiti3D;
  scaviPiscine?: Array<import("./piscina").ScavoPiscina>;
  /** Cose della pianta che il 3D ha dovuto correggere o saltare, in parole semplici. */
  avvisi: string[];
  /** Linee degli impianti disegnate, con i metri stimati (sfrido compreso). Solo con `impianti`. */
  impianti?: Array<{ linea: string; nome: string; colore: string; metri: number; superficieMq?: number; circuiti?: CircuitoRadiante[] }>;
}

export interface OpzioniScena {
  /** Pareti aperte verso la camera nello spaccato; esclude il loro battiscopa. */
  paretiSezionate?: ReadonlySet<string>;
  vista?: Vista3D;
  /** Soffitto dei locali. Predefinito: sì. */
  soffitto?: boolean;
  /** Apre le portefinestre percorribili e disegna le soglie nel visore a piedi. */
  passaggiAperti?: boolean;
  /** Sanitari e arredi. Predefinito: sì. */
  elementi?: boolean;
  /**
   * Un prato tutto intorno (metri oltre l'ingombro), per le viste da fuori: senza, piscine e
   * alberi restano sospesi nel vuoto. I limiti della scena non lo contano. Predefinito: niente.
   */
  terreno?: number;
  /** Le tubazioni e i cavi stimati dai simboli degli impianti (quadro, prese, collettore, scarichi, clima). Predefinito: no. */
  impianti?: boolean;
  /** Senza il pavimento del vano scala (piani sopra il primo: la scala sale dal piano sotto). */
  foroScala?: boolean;
  /** Buchi nel pavimento (la scala e l'ascensore del piano sotto passano di qui): poligoni in cm. */
  buchiPavimento?: Punto2[][];
  /** Buchi nel soffitto (la scala e l'ascensore di questo piano salgono): poligoni in cm. */
  buchiSoffitto?: Punto2[][];
  /** Zoccolatura alla base dei muri esterni e marciapiede intorno (solo il piano terra). Predefinito: sì. */
  zoccolo?: boolean;
  /** Le fondazioni sotto il piano: cordoli sotto le pareti portanti, plinti sotto i pilastri. Predefinito: no. */
  fondazioni?: boolean;
}

// ─── Telecamera ─────────────────────────────────────────────────────────────

export interface Telecamera3D {
  posizione: V3;
  guarda: V3;
  /** Direzione "su" dello schermo. Predefinito [0, 1, 0]; dall'alto [0, 0, -1] (nord in cima). */
  alto?: V3;
  /** Altezza in metri di un fotogramma ortografico; assente per le viste prospettiche. */
  campoVerticale?: number;
  /** Campo visivo verticale in gradi per le telecamere prospettiche. */
  fov: number;
}
