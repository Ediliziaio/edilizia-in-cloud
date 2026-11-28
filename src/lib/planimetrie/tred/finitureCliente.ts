import { puntoNelPoligono } from "../../../../shared/planimetrie/geometria";
import { materialeBattiscopaPavimento, profiloBattiscopa } from "../../../../shared/planimetrie/battiscopa";
import { eAmbienteInterno, type Finiture } from "../../../../shared/planimetrie/modello";
import type { PiantaPer3D } from "./tipi";

const pavimentiPerAmbiente: Readonly<Partial<Record<string, string>>> = {
  soggiorno: "rovere", camera: "rovere", studio: "rovere", ingresso: "rovere",
  disimpegno: "rovere", corridoio: "rovere", cucina: "gres_grande",
  bagno: "travertino", lavanderia: "gres_grande", ripostiglio: "gres_grande",
  garage: "cemento", cantina: "cemento", terrazzo: "pietra", balcone: "pietra",
};

/** Completa solo i campi privi di una scelta. Un rivestimento esplicitamente rimosso resta tale. */
export function finitureSuggeriteAmbiente(destinazione: string, altezza: number, finiture?: Finiture,
  stile?: "organico" | "contemporaneo" | "classico", pavimentoComune?: string, includiBattiscopa = false): Finiture | undefined {
  const bagno = destinazione === "bagno" && stile;
  const organico = stile === "organico";
  const pavimento = pavimentoComune || (bagno && stile === "contemporaneo" ? "gres_grande" : pavimentiPerAmbiente[destinazione]);
  if (!pavimento) return finiture;
  const aggiunte: Finiture = {};
  if (!finiture?.pavimento?.trim()) aggiunte.pavimento = pavimento;
  if (bagno) {
    if (!finiture?.pareti?.trim()) aggiunte.pareti = organico ? "sabbia" : "bianco";
    if (finiture?.rivestimento === undefined) aggiunte.rivestimento = {
      materiale: organico ? "metro_salvia" : stile === "contemporaneo" ? "marmo_calacatta" : "metro_bianco", altezza: Math.min(210, altezza),
    };
  }
  if (includiBattiscopa && aggiunte.pavimento && eAmbienteInterno({ destinazione }) && finiture?.battiscopa === undefined && !finiture?.rivestimento && !aggiunte.rivestimento) {
    aggiunte.battiscopa = profiloBattiscopa(materialeBattiscopaPavimento(aggiunte.pavimento));
  }
  return Object.keys(aggiunte).length ? { ...finiture, ...aggiunte } : finiture;
}

/** Palette di presentazione applicata alla sola copia letta dal visore. */
export function conFinitureSuggeriteCliente(pianta: PiantaPer3D): PiantaPer3D {
  return { ...pianta, locali: pianta.locali.map(locale => {
    const arredi = locale.destinazione === "bagno" ?
      pianta.elementi.filter(e => e.localeId ? e.localeId === locale.id : puntoNelPoligono(e.centro, locale.contorno)) : [];
    const organico = arredi.some(e => e.modello === "ciotola_rovere" || e.modello === "spa" || e.modello === "ovale_piedistallo");
    const contemporaneo = arredi.some(e => e.modello === "walk_in" || e.modello === "sospeso_soft");
    const finiture = finitureSuggeriteAmbiente(locale.destinazione, locale.altezza, locale.finiture,
      organico ? "organico" : contemporaneo ? "contemporaneo" : undefined);
    return finiture === locale.finiture ? locale : { ...locale, finiture };
  }) };
}
