import type { ModelloArredo } from "./modelliArredo.ts";

const revisione = "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea/Models/";
const opere = [
  {
    id: "poltrona-velluto-mango", tipo: "poltrona", nome: "Poltrona bassa in velluto mango",
    originale: "SheenChair", titolo: "Sheen Chair", parti: 3,
    licenza: "https://creativecommons.org/publicdomain/zero/1.0/",
    descrizione: "Poltrona senza braccioli con seduta trapuntata in velluto e struttura in legno.",
    misure: { larghezza: 82.7, profondita: 57, altezza: 68.6 },
  }, {
    id: "divano-velluto-glam", tipo: "divano", nome: "Divano Glam in velluto blu",
    originale: "GlamVelvetSofa", titolo: "Glam Velvet Sofa", parti: 1,
    licenza: "https://creativecommons.org/licenses/by/4.0/",
    descrizione: "Divano a tre posti in velluto blu con seduta curva, schienale avvolgente e gambe sottili con puntali metallici.",
    misure: { larghezza: 218.8, profondita: 102.3, altezza: 78.8 },
  },
] as const;

type Chiave = typeof opere[number]["id"];
export const ARREDI_KHRONOS = opere.map(m => ({
  id: m.id, tipo: m.tipo, nome: m.nome, misure: m.misure,
  schedaModello: revisione + m.originale, anteprima: "planimetrie/modelli/anteprime/" + m.id + ".webp",
  descrizione: m.descrizione + " Eric Chadwick per Wayfair, distribuito da Khronos.",
  render: m.descrizione,
} satisfies ModelloArredo & { tipo: string }));
export const CREDITI_KHRONOS = Object.fromEntries(opere.map(m => [m.id, {
  titolo: m.titolo, autore: "Eric Chadwick / Wayfair, LLC", fonte: revisione + m.originale,
  licenza: m.licenza, parti: m.parti, rotazione: 0,
  modifiche: "Variante principale, conversione delle mappe PBR e rimozione delle luci incorporate.",
}])) as Record<Chiave, { titolo: string; autore: string; fonte: string; licenza: string; parti: number; rotazione: number; modifiche: string }>;
