import type { ModelloArredo } from "./modelliArredo.ts";

type FormaPiano = "tondo" | "botte" | "triangolo" | "ottagono" | "semicerchio" | "capsula" | "quadrato" | "rettangolo";
type BaseTavolo = "tulipano" | "pannelli" | "treppiede" | "quattro" | "traversa" | "slitte";
type Schienale = "fusi" | "scala" | "y" | "imbottito" | "paglia" | "fasce" | "doghe" | "feritoia" | "pannello" | "croce";

export const FINITURE_PRANZO = {
  rovere_chiaro: "#D1B08A", legno: "#AC825B", grafite: "#353A39", inox: "#C7CED1", piano_travertino: "#E6D3B8",
  ceramica_satinata: "#F2ECE4", laccato: "#DBDAD4", tessuto: "#A0A7A2", tessuto_cuscino: "#829180", vetro: "#DCEAF0",
};
type Finitura = keyof typeof FINITURE_PRANZO;
interface Tavolo extends ModelloArredo { forma: FormaPiano; base: BaseTavolo; superficie: Finitura; struttura: Finitura }
interface Sedia extends ModelloArredo { schienale: Schienale; seduta: Finitura; struttura: Finitura; braccioli: boolean }

function tavolo(id: string, nome: string, descrizione: string, render: string, misure: [number, number, number],
  forma: FormaPiano, base: BaseTavolo, superficie: Finitura, struttura: Finitura): Tavolo {
  const [larghezza, profondita, altezza] = misure;
  return { id, nome, descrizione, render, misure: { larghezza, profondita, altezza }, forma, base, superficie, struttura };
}
function sedia(id: string, nome: string, descrizione: string, render: string, misure: [number, number, number],
  schienale: Schienale, seduta: Finitura, struttura: Finitura, braccioli = false): Sedia {
  const [larghezza, profondita, altezza] = misure;
  return { id, nome, descrizione, render, misure: { larghezza, profondita, altezza }, schienale, seduta, struttura, braccioli };
}

export const TAVOLI_PRANZO = [
  tavolo("disco_tulipano", "Rotondo a tulipano", "Piano rotondo in ceramica e piedistallo svasato.", "round ceramic dining table on a flared lacquered pedestal", [110,110,74], "tondo", "tulipano", "ceramica_satinata", "laccato"),
  tavolo("botte_pietra", "Tavolo a botte in travertino", "Fianchi convessi e doppio basamento a setto in pietra.", "barrel-shaped honed travertine table on twin slab bases", [215,105,75], "botte", "pannelli", "piano_travertino", "piano_travertino"),
  tavolo("triangolo_rovere", "Triangolare in rovere", "Tre vertici smussati e tre gambe divaricate.", "rounded triangular oak top on three splayed timber legs", [130,118,74], "triangolo", "treppiede", "rovere_chiaro", "rovere_chiaro"),
  tavolo("ottagono_bistrot", "Bistrot ottagonale", "Otto lati, bordo a vista e piede centrale in metallo.", "octagonal wood bistro table on a dark metal pedestal", [76,76,73], "ottagono", "tulipano", "legno", "grafite"),
  tavolo("mezzaluna_parete", "Tavolo a mezzaluna", "Retro diritto da accostare al muro e fronte semicircolare.", "half-round wall table on three tapered feet", [120,60,75], "semicerchio", "treppiede", "rovere_chiaro", "legno"),
  tavolo("allungabile_capsula", "Allungabile a capsula", "Testate curve e prolunga centrale a vista, in posizione aperta.", "racetrack dining table, open with a central extension leaf and four legs", [220,92,76], "capsula", "quattro", "rovere_chiaro", "grafite"),
  tavolo("fratino_traversa", "Fratino con traversa", "Piano rettangolare in massello su due cavalletti collegati.", "refectory table with solid timber top, trestles and stretcher", [238,88,77], "rettangolo", "traversa", "legno", "legno"),
  tavolo("quadrato_ceramica", "Quadrato in ceramica", "Piano quadrato dagli spigoli addolciti e due telai a slitta.", "square ceramic dining table on two slim steel sled frames", [102,102,75], "quadrato", "slitte", "ceramica_satinata", "grafite"),
  tavolo("doghe_loggia", "Tavolo a doghe", "Sei doghe longitudinali separate e piedi in acciaio.", "six separated timber planks on two steel sled frames", [180,90,75], "rettangolo", "slitte", "rovere_chiaro", "grafite"),
  tavolo("vetro_cavalletti", "Tavolo in vetro su cavalletti", "Piano trasparente con spigoli arrotondati e due cavalletti in legno.", "clear glass tabletop revealing twin timber trestles and their crossbar", [172,90,74], "capsula", "traversa", "vetro", "rovere_chiaro"),
];

export const SEDIE_PRANZO = [
  sedia("windsor_fusi", "Windsor a fusi", "Ventaglio di sette fusi in rovere e sedile sagomato.", "oak spindle chair with a fan back and sculpted seat", [48,51,91], "fusi", "rovere_chiaro", "rovere_chiaro"),
  sedia("scala_noce", "Sedia a schienale scalare", "Tre traverse in legno e sedile rivestito.", "ladder-back timber chair with three rails and a textile seat", [45,50,96], "scala", "tessuto", "legno"),
  sedia("forcella_corda", "Sedia a forcella", "Schienale a Y, braccioli avvolgenti e seduta intrecciata.", "wishbone armchair with a woven seat and curved oak crest rail", [57,53,77], "y", "tessuto", "rovere_chiaro", true),
  sedia("trapuntata_canali", "Sedia imbottita a canali", "Schienale alto con cinque canali imbottiti e piedi sottili.", "dining chair with a five-channel upholstered back and slim steel legs", [49,57,89], "imbottito", "tessuto_cuscino", "grafite"),
  sedia("cantilever_canna", "Cantilever in canna", "Seduta e schienale in canna tesa su telaio continuo a sbalzo.", "cantilever chair with woven cane inserts in a timber frame", [49,55,83], "paglia", "rovere_chiaro", "inox"),
  sedia("regista_tela", "Regista in tela", "Fianchi a X, braccioli in legno e schienale a fascia.", "director chair with crossed folding frames and canvas bands", [57,54,85], "fasce", "tessuto", "legno", true),
  sedia("lamelle_terrazza", "Sedia a lamelle", "Doghe distanziate sul sedile e sullo schienale.", "slatted dining chair with open gaps and a metal frame", [48,55,82], "doghe", "rovere_chiaro", "grafite"),
  sedia("scocca_asola", "Sedia con asola", "Scocca laccata con un’apertura orizzontale nello schienale.", "lacquered plywood dining chair with an open horizontal handle slot", [46,50,79], "feritoia", "laccato", "rovere_chiaro"),
  sedia("medaglione", "Sedia a medaglione", "Schienale ovale imbottito incorniciato in legno e sedile arrotondato.", "oval upholstered medallion back framed in timber with rounded seat", [50,54,95], "pannello", "tessuto", "legno"),
  sedia("osteria_croce", "Sedia da osteria a croce", "Due stecche incrociate sullo schienale e sedile rotondo.", "cross-back bistro chair with round seat and dark timber legs", [47,50,86], "croce", "rovere_chiaro", "legno"),
];

export const tavoloDaCatalogo = (id?: string) => TAVOLI_PRANZO.find(m => m.id === id);
export const sediaDaCatalogo = (id?: string) => SEDIE_PRANZO.find(m => m.id === id);
