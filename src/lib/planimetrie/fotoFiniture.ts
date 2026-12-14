import rovere from "@/assets/planimetrie/finiture/rovere.webp";
import pietra from "@/assets/planimetrie/finiture/pietra.webp";
import { FOTO_FINITURE_AGGIUNTIVE } from "../../../shared/render-references/planFloorPhotos";
export { FOTO_FINITURE_AGGIUNTIVE,FOTO_CAMPIONI_GENERATI } from "../../../shared/render-references/planFloorPhotos";
import { CAMPIONI_PBR, urlMappaPbr } from "./tred/campioniPbr";

/** Import Vite: disponibili anche nelle anteprime locali e nei deploy con base diversa da '/'. */
export const FOTO_FINITURE: Readonly<Record<string, string>> = {
  rovere_gres: rovere, pietra,
  ...Object.fromEntries(Object.keys(CAMPIONI_PBR).map(id => [id, import.meta.env.BASE_URL + urlMappaPbr(id, "colore")])),
  ...Object.fromEntries([0, 1, 2, 3].map(i => [`highland-${i}`, `${import.meta.env.BASE_URL}planimetrie/modelli/highland-${i}.png`])),
  ...Object.fromEntries(Object.entries(FOTO_FINITURE_AGGIUNTIVE).map(([id, foto]) =>
    [id, `${import.meta.env.BASE_URL}render-references/${foto.folder}/${foto.filename}`])),
};
