import type { ModelloArredo } from "./modelliArredo.ts";

type SchedaAuto = ModelloArredo & Required<Pick<ModelloArredo, "misure" | "schedaCostruttore">> & {
  carrozzeria: "familiare" | "suv";
  corpo: number;
  passo: number;
  /** Proporzioni illustrative in pianta, dal muso (0) al portellone (100). */
  vetri: readonly [parabrezza: number, inizioTetto: number, fineTetto: number, lunotto: number];
  asseAnteriore: number;
  barre: boolean;
};

const articoloVolvo = "0ed816eed33d98cac0a8cc377bc12bc7-e6a7973b2bf222b2c0a8b09757c97ec8-8664b2fa77a7e089c0a8296870d1a409/";
export const AUTO_FAMILIARI = {
  passat_variant: {
    id: "passat_variant", nome: "Volkswagen Passat Variant · station wagon",
    descrizione: "Familiare 1.5 eTSI, anno modello 2026. Ingombro a specchi aperti.",
    render: "long Volkswagen Passat estate with slim horizontal lamps, extended cargo roof and roof rails",
    schedaCostruttore: "https://www.volkswagen.it/idhub/content/dam/onehub_pkw/importers/it/download/listini/Listino-prezzi-Gamma-Volkswagen.pdf",
    misure: { larghezza: 209, profondita: 491.7, altezza: 152.1 }, corpo: 184.9, passo: 283.7,
    carrozzeria: "familiare", vetri: [23, 38, 81, 92], asseAnteriore: .20, barre: true,
  },
  volvo_v60: {
    id: "volvo_v60", nome: "Volvo V60 · station wagon",
    descrizione: "Familiare a cinque porte con fari a martello. Ingombro a specchi aperti.",
    render: "low Volvo V60 estate with Thor's hammer headlamps, raised rear lamp shoulders and long cargo roof",
    schedaCostruttore: "https://www.volvocars.com/uk/support/car/v60/article/" + articoloVolvo,
    misure: { larghezza: 204, profondita: 477.8, altezza: 143.2 }, corpo: 185, passo: 287.2,
    carrozzeria: "familiare", vetri: [26, 40, 78, 91], asseAnteriore: .19, barre: true,
  },
  volvo_v90: {
    id: "volvo_v90", nome: "Volvo V90 · station wagon",
    descrizione: "Familiare modello 2021, cofano lungo e lunotto inclinato. Ingombro a specchi aperti.",
    render: "Volvo V90 estate with long bonnet, tapered tailgate and upright rear lights",
    schedaCostruttore: "https://www.volvocars.com/sg/support/car/v90/article/766ee075f0e03896c0a8015109ee0749/",
    misure: { larghezza: 201.9, profondita: 494.5, altezza: 147.8 }, corpo: 187.9, passo: 294.1,
    carrozzeria: "familiare", vetri: [27, 41, 76, 92], asseAnteriore: .18, barre: true,
  },
  volvo_ex30: {
    id: "volvo_ex30", nome: "Volvo EX30 · SUV compatto",
    descrizione: "SUV elettrico con sbalzi corti e tetto a contrasto. Ingombro a specchi aperti.",
    render: "compact Volvo EX30 electric SUV, short bonnet, contrasting roof and split rear lights",
    schedaCostruttore: "https://www.volvocars.com/us/support/car/ex30/article/" + articoloVolvo,
    misure: { larghezza: 203.2, profondita: 423.3, altezza: 155 }, corpo: 183.8, passo: 265,
    carrozzeria: "suv", vetri: [17, 33, 74, 89], asseAnteriore: .18, barre: false,
  },
  volvo_xc90: {
    id: "volvo_xc90", nome: "Volvo XC90 · SUV grande",
    descrizione: "SUV a tetto lungo e portellone verticale. Altezza di catalogo 176,7–177,1 cm, rappresentata al valore massimo. Specchi aperti.",
    render: "large upright Volvo XC90 SUV with a high beltline, substantial wheel arches, tall rear lamps and roof rails",
    schedaCostruttore: "https://www.volvocars.com/uk/support/car/xc90/24w46/article/" + articoloVolvo,
    misure: { larghezza: 214, profondita: 495.3, altezza: 177.1 }, corpo: 192.3, passo: 298.4,
    carrozzeria: "suv", vetri: [24, 39, 83, 94], asseAnteriore: .19, barre: true,
  },
} satisfies Record<string, SchedaAuto>;

export type AutoFamiliare = keyof typeof AUTO_FAMILIARI;
export function autoFamiliare(id?: string): id is AutoFamiliare {
  return !!id && Object.hasOwn(AUTO_FAMILIARI, id);
}
