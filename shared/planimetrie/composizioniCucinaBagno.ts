import type { ModelloArredo } from "./modelliArredo.ts";

type Modulo = "cassettiera" | "anta" | "lavello" | "doppio" | "induzione" | "domino" | "forno" | "dispensa" | "vani";
type Pietra = "quarzo" | "piano_travertino" | "inox";
type Frontale = "laccato" | "rovere_chiaro" | "grafite";
interface Cucina { tipo: "cucina" | "isola_cucina"; moduli: Modulo[]; top: Pietra; ante: Frontale; mensole: number; snack: boolean }
interface Lavabo { tipo: "lavabo"; vasche: number; forma: number; lato: number; base: "sospesa" | "piedini" | "consolle"; top: Pietra; ante: Frontale }
interface Vasca { tipo: "vasca"; forma: number; seduta: boolean; zoccolo: boolean; ripiano: number }
interface Angolare { tipo: "cucina_angolare"; principale: Cucina; ritorno: Cucina }
export type ComposizioneLineare = Cucina | Lavabo | Vasca;
export type Composizione = ComposizioneLineare | Angolare;
type Scheda = ModelloArredo & { misure: NonNullable<ModelloArredo["misure"]>; composizione: Composizione };

function cucina(id: string, nome: string, descrizione: string, larghezza: number, profondita: number,
  moduli: Modulo[], ante: Frontale, top: Pietra, mensole = 0, isola = false, snack = false): Scheda {
  return { id, nome, descrizione, render: descrizione, misure: { larghezza, profondita, altezza: 91 },
    composizione: { tipo: isola ? "isola_cucina" : "cucina", moduli, ante, top, mensole, snack } };
}
function angolare(id: string, nome: string, descrizione: string, larghezza: number, profondita: number,
  principali: Modulo[], sulRitorno: Modulo[], ante: Frontale, top: Pietra, mensole = 0): Scheda {
  const braccio = (moduli: Modulo[], mensole: number): Cucina => ({ tipo: "cucina", moduli, ante, top, mensole, snack: false });
  return { id, nome, descrizione, render: descrizione, misure: { larghezza, profondita, altezza: 91 },
    composizione: { tipo: "cucina_angolare", principale: braccio(principali, mensole), ritorno: braccio(sulRitorno, 0) } };
}
function lavabo(id: string, nome: string, descrizione: string, larghezza: number, profondita: number,
  vasche: number, forma: number, lato: number, base: Lavabo["base"], ante: Frontale, top: Pietra): Scheda {
  return { id, nome, descrizione, render: descrizione, misure: { larghezza, profondita, altezza: 86 },
    composizione: { tipo: "lavabo", vasche, forma, lato, base, ante, top } };
}
function vasca(id: string, nome: string, descrizione: string, larghezza: number, profondita: number, altezza: number,
  forma: number, seduta: boolean, zoccolo: boolean, ripiano: number): Scheda {
  return { id, nome, descrizione, render: descrizione, misure: { larghezza, profondita, altezza },
    composizione: { tipo: "vasca", forma, seduta, zoccolo, ripiano } };
}

/** Composizioni di progetto con misure nominali in cm. Per le cucine H indica il piano di lavoro. */
export const COMPOSIZIONI_CUCINA_BAGNO: readonly Scheda[] = [
  cucina("mini_domino", "Monoblocco con domino", "Blocco compatto con lavello, cassetti e piastra a due zone.", 150, 60,
    ["lavello", "cassettiera", "domino"], "laccato", "inox"),
  cucina("linea_dispensa", "Linea con colonna dispensa", "Colonna a sinistra, lavello singolo e cottura sul modulo di destra.", 240, 64,
    ["dispensa", "lavello", "cassettiera", "induzione"], "rovere_chiaro", "quarzo"),
  cucina("mensole_nordiche", "Cucina nordica a mensole", "Due mensole sospese in rovere, lavello, forno e piano cottura separato.", 300, 62,
    ["cassettiera", "lavello", "anta", "forno", "induzione"], "laccato", "quarzo", 2),
  cucina("doppio_lavello_acciaio", "Linea inox con doppia vasca", "Lavello a due vasche in acciaio, vani a giorno e base forno.", 336, 66,
    ["forno", "induzione", "cassettiera", "doppio", "vani"], "grafite", "inox"),
  cucina("atelier_rovere", "Atelier in rovere con vani a giorno", "Due moduli a giorno separano lavaggio e cottura. Mensola continua sul banco.", 360, 68,
    ["lavello", "vani", "cassettiera", "vani", "induzione", "anta"], "rovere_chiaro", "piano_travertino", 1),
  cucina("doppia_torre", "Composizione tra due colonne", "Due colonne terminali racchiudono basi attrezzate con lavello, forno e induzione.", 420, 64,
    ["dispensa", "cassettiera", "lavello", "anta", "forno", "induzione", "dispensa"], "laccato", "quarzo"),
  cucina("gourmet_doppia_cottura", "Gourmet a doppia cottura", "Domino e induzione su basi distinte, piano di preparazione e lavello.", 330, 70,
    ["domino", "cassettiera", "induzione", "forno", "lavello"], "grafite", "piano_travertino"),
  angolare("angolo_lavaggio", "Cucina a L con ritorno lavaggio", "Cottura sul lato lungo, lavello e piano libero sul ritorno.", 300, 185,
    ["anta", "cassettiera", "forno", "induzione", "vani"], ["lavello", "anta"], "rovere_chiaro", "quarzo"),
  angolare("angolo_torre", "Cucina ad angolo con dispensa", "Dispensa in testata sul lato lungo, lavello a due vasche e cottura sul ritorno.", 360, 240,
    ["anta", "doppio", "cassettiera", "forno", "dispensa"], ["vani", "induzione", "cassettiera"], "laccato", "piano_travertino"),
  angolare("angolo_atelier", "Atelier ad angolo con mensole", "Mensole a giorno sopra le basi di rovere, lavello sul lato lungo e domino nel ritorno corto.", 270, 168,
    ["anta", "lavello", "cassettiera", "vani"], ["domino", "cassettiera"], "rovere_chiaro", "inox", 2),
  cucina("isola_preparazione", "Isola da preparazione aperta", "Banco bifacciale con piano in acciaio, cassettiera centrale e ripiani alle estremità.", 210, 96,
    ["vani", "cassettiera", "vani"], "rovere_chiaro", "inox", 0, true),
  cucina("isola_snack_quarzo", "Isola snack in quarzo", "Lavello laterale e piano sporgente sul retro per accostare gli sgabelli.", 240, 108,
    ["lavello", "cassettiera", "anta", "vani"], "laccato", "quarzo", 0, true, true),
  cucina("isola_chef", "Isola di cottura in travertino", "Piano a quattro zone, forno e doppia cassettiera per pentole e utensili.", 280, 102,
    ["cassettiera", "forno", "induzione", "cassettiera"], "grafite", "piano_travertino", 0, true),
  lavabo("ospiti_compatto", "Lavamani ospiti sospeso", "Vasca arrotondata su mobile poco profondo, con miscelatore sulla fascia posteriore.", 46, 32,
    1, .40, 0, "sospesa", "laccato", "quarzo"),
  lavabo("ciotola_rovere", "Ciotola su mobile in rovere", "Bacino tondo da appoggio sopra due cassetti in rovere su piedini.", 78, 50,
    1, 1, 0, "piedini", "rovere_chiaro", "quarzo"),
  lavabo("asola_sinistra", "Mobile asimmetrico sinistro", "Lavabo rettangolare a sinistra e piano d’appoggio libero a destra.", 105, 48,
    1, .28, -.19, "sospesa", "rovere_chiaro", "piano_travertino"),
  lavabo("consolle_ottone", "Consolle a giorno con vasca ovale", "Lavabo ovale a destra, struttura aperta in ottone e ripiano inferiore.", 96, 52,
    1, .78, .17, "consolle", "rovere_chiaro", "piano_travertino"),
  lavabo("doppia_consolle", "Consolle con due catini", "Due catini tondi e rubinetti separati su una consolle lunga aperta.", 144, 52,
    2, 1, 0, "consolle", "grafite", "quarzo"),
  lavabo("doppio_cassettoni", "Mobile doppio a quattro cassetti", "Due vasche rettangolari su due coppie di cassetti sospesi.", 160, 54,
    2, .28, 0, "sospesa", "laccato", "quarzo"),
  vasca("ovale_piedistallo", "Ovale su piedistallo", "Guscio ovale rastremato su un piedistallo arretrato.", 170, 78, 58, 1, false, true, 0),
  vasca("compatta_seduta", "Vasca compatta con seduta", "Vasca corta e profonda con seduta rialzata sul fondo.", 120, 78, 66, .30, true, false, 0),
  vasca("bagno_ripiano", "Vasca con ripiano laterale", "Bordo rettangolare continuo con un ampio ripiano sul lato destro.", 184, 84, 55, .22, false, false, .14),
  vasca("suite_doppia", "Vasca suite per due", "Vasca ampia e simmetrica con spalle morbide e scarico centrale.", 190, 110, 59, .65, false, false, 0),
];
const perId = new Map(COMPOSIZIONI_CUCINA_BAGNO.map(m => [m.id, m]));
export function composizioneCucinaBagno(tipo: string, id?: string) {
  const scheda = id ? perId.get(id) : undefined;
  return scheda?.composizione.tipo === (tipo === "cucina_lineare" ? "cucina" : tipo) ? scheda.composizione : undefined;
}
export const modelliComposizioni = (tipo: Composizione["tipo"]) => COMPOSIZIONI_CUCINA_BAGNO.filter(m => m.composizione.tipo === tipo);
