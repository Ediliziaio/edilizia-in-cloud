import type { PhotoEntry } from "./referencePicker.ts";
import { PAVIMENTI_STANZA } from "../planimetrie/finiture.ts";
import { pavimentoDaCampione } from "../planimetrie/materialiProgetto.ts";
export const FOTO_FINITURE_AGGIUNTIVE: Readonly<Record<string, PhotoEntry>> = {
  gres_legno: {
    folder:"floors",
    filename:"Gres-Effetto-Rovere-Naturale.webp",
    text:"oak-effect porcelain in long rectangular tiles",
  },
  piastrelle: {
    folder:"floors",
    filename:"Piastrelle-Beige-In-Griglia-Perfetta-BN.webp",
    text:"matte ivory porcelain tiles with thin matching joints",
  },
  rovere_miele: {
    folder: "floors",
    filename: "Parquet-In-Rovere-Color-Miele.webp",
    text: "honey-toned oak in staggered planks",
  },
  rovere_spina: {
    folder: "floors",
    filename: "Pavimento-Parquet-Spina-di-Pesce.webp",
    text: "natural oak in a herringbone layout",
  },
  marmo_calacatta: {
    folder: "bathroom",
    filename: "Calacatta-Lucido-Venature-Grigie-E-Dorate.webp",
    text: "white Calacatta marble with grey and gold veins",
  },
  marmo_marquinia: {
    folder: "bathroom",
    filename: "Marmo-Marquinia-Nero-Con-Venature-Bianche.webp",
    text: "black Marquinia marble with thin white veins",
  },
  travertino: {
    folder: "bathroom",
    filename: "Travertino-Beige-Levigato-A-Bande-Naturali.webp",
    text: "beige travertine with naturally layered bands",
  },
};

/** Foto di riferimento dei campioni disegnati dal codice: servono all'editor e alle tavole del render, non al 3D. */
export const FOTO_CAMPIONI_GENERATI: Readonly<Record<string, PhotoEntry>> = {
  gres_grande: {
    folder: "floors",
    filename: "Pavimento-Gres-Grande-Formato-Lucido.webp",
    text: "large-format greige porcelain slabs with minimal joints",
  },
  gres_antracite: {
    folder: "bathroom",
    filename: "Piastrelle-In-Gres-Effetto-Cemento-Antracite.webp",
    text: "anthracite concrete-look porcelain tiles in a running bond",
  },
  resina: {
    folder: "floors",
    filename: "Pavimento-Continuo-In-Resina-Grigio-Caldo.webp",
    text: "seamless warm grey resin floor",
  },
  mosaico_bianco: {
    folder: "floors",
    filename: "Piastrelle-Grigio-Chiaro-A-Griglia-Regolare-BN.webp",
    text: "small glossy white ceramic mosaic with light grey joints",
  },
  metro_bianco: {
    folder: "facades",
    filename: "Parete-Di-Mattoni-Bianchi.webp",
    text: "glossy white subway wall tiles in a running bond",
  },
  metro_salvia: {
    folder: "facades",
    filename: "Parete-Di-Mattoni-Bianchi.webp",
    text: "glossy sage green subway wall tiles in a running bond",
  },
};

export function projectFloorPhoto(floor: Record<string, unknown>) {
  const c = PAVIMENTI_STANZA.find((c) => c.nome === floor.colore_nome);
  if (!c) return;
  const matched = pavimentoDaCampione(c.id);
  if (
    matched.tipo !== floor.tipo ||
    matched.colore_hex !== floor.colore_hex ||
    matched.effetto_visivo !== floor.effetto_visivo ||
    matched.essenza_legno !== floor.essenza_legno ||
    matched.pattern !== floor.pattern
  )
    return;
  return FOTO_FINITURE_AGGIUNTIVE[c.id] ?? FOTO_CAMPIONI_GENERATI[c.id];
}
