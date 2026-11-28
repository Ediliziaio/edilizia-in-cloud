import type { ModelloArredo } from "./modelliArredo.ts";

interface Opera {
  tipo: string;
  nome: string;
  titolo: string;
  autore: string;
  risorsa: string;
  parti: number;
  misure: { larghezza: number; profondita: number; altezza: number };
}

// Dimensioni in cm ricavate dalle mesh nella posa di catalogo, arrotondate al millimetro.
const opere = {
  "poltrona-lounge": {
    tipo: "poltrona", nome: "Poltrona lounge anni Cinquanta", titolo: "Mid Century Lounge Chair",
    autore: "Kuutti Siitonen", risorsa: "mid_century_lounge_chair", parti: 1,
    misure: { larghezza: 100.9, profondita: 119, altezza: 116.9 },
  },
  "divano-salotto": {
    tipo: "divano", nome: "Divano imbottito con frange", titolo: "Sofa 03",
    autore: "Fran Calvente", risorsa: "sofa_03", parti: 2,
    misure: { larghezza: 273.1, profondita: 92.5, altezza: 111.8 },
  },
  "tavolino-spalla": {
    tipo: "comodino", nome: "Tavolino da fianco", titolo: "Side Table 01",
    autore: "James Ray Cock", risorsa: "side_table_01", parti: 1,
    misure: { larghezza: 55, profondita: 45, altezza: 55.1 },
  },
  "credenza-moderna": {
    tipo: "cassettiera", nome: "Credenza moderna in legno", titolo: "Modern Wooden Cabinet",
    autore: "Patrik Pangerl", risorsa: "modern_wooden_cabinet", parti: 1,
    misure: { larghezza: 244, profondita: 52, altezza: 68 },
  },
  "tavolino-circolare": {
    tipo: "tavolino", nome: "Tavolino circolare da soggiorno", titolo: "Coffee Table Round 01",
    autore: "Ulan Cabanilla", risorsa: "coffee_table_round_01", parti: 1,
    misure: { larghezza: 130.1, profondita: 130.1, altezza: 49.1 },
  },
  "tavolo-tondo-legno": {
    tipo: "tavolo_rotondo", nome: "Tavolo tondo in legno", titolo: "Round Wooden Table 02",
    autore: "Ulan Cabanilla", risorsa: "round_wooden_table_02", parti: 1,
    misure: { larghezza: 79.6, profondita: 79.6, altezza: 74.6 },
  },
  "scrivania-ufficio": {
    tipo: "scrivania", nome: "Scrivania da ufficio con cassettiere", titolo: "Metal Office Desk",
    autore: "Ulan Cabanilla", risorsa: "metal_office_desk", parti: 1,
    misure: { larghezza: 200, profondita: 94.7, altezza: 78.8 },
  },
  "sgabello-pieghevole": {
    tipo: "sedia", nome: "Sgabello pieghevole in legno", titolo: "Folding Wooden Stool",
    autore: "Ulan Cabanilla", risorsa: "folding_wooden_stool", parti: 1,
    misure: { larghezza: 52.8, profondita: 54.7, altezza: 44.2 },
  },
  "comodino-classico": {
    tipo: "comodino", nome: "Comodino classico intagliato", titolo: "Classic Nightstand 01",
    autore: "Kirill Sannikov", risorsa: "ClassicNightstand_01", parti: 1,
    misure: { larghezza: 56.8, profondita: 42.4, altezza: 70 },
  },
  "pouf-ottomana": {
    tipo: "pouf", nome: "Ottomana imbottita", titolo: "Ottoman 01",
    autore: "Caspian Fortune", risorsa: "Ottoman_01", parti: 1,
    misure: { larghezza: 88.5, profondita: 62.1, altezza: 62.4 },
  },
} satisfies Record<string, Opera>;

type ModelloPolyHaven = keyof typeof opere;
const voci = Object.entries(opere) as [ModelloPolyHaven, Opera][];
export const ARREDI_POLY_HAVEN = voci.map(([id, opera]) => ({
  id, tipo: opera.tipo, nome: opera.nome,
  schedaModello: "https://polyhaven.com/a/" + opera.risorsa,
  anteprima: "planimetrie/modelli/anteprime/" + id + ".webp",
  descrizione: opera.nome + " · Poly Haven · " + opera.autore,
  render: "the original mesh and PBR surface maps of " + opera.titolo + " by " + opera.autore, misure: opera.misure,
} satisfies ModelloArredo & { tipo: string }));
export const CREDITI_POLY_HAVEN = Object.fromEntries(voci.map(([id, opera]) => [
  id, { titolo: opera.titolo, autore: opera.autore, fonte: "https://polyhaven.com/a/" + opera.risorsa, parti: opera.parti, rotazione: 0 },
])) as Record<ModelloPolyHaven, { titolo: string; autore: string; fonte: string; parti: number; rotazione: number }>;
