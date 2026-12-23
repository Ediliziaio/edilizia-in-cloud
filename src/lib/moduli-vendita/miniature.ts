import { settore, specializzazione } from "./settori";
import { sportPhoto } from "./sportCatalog";

/**
 * La miniatura di un intervento in «Nuovo preventivo» e nella libreria dei modelli: un file leggero in `public/quote-picker`,
 * mai la copertina intera. Gli interventi che hanno per copertina la foto del settore condividono quella del settore.
 * I file li scrive `scripts/build-quote-picker-thumbnails.mjs`.
 */
export const miniaturaIntervento = (area: string, intervento: string) =>
  specializzazione(intervento)?.cover.startsWith("/pdf-stock/settori/")
    ? `/quote-picker/area-${area}.webp`
    : `/quote-picker/${area}-${intervento}.webp`;

/** La miniatura di un'area: quella del settore, o quella del suo primo intervento. */
export const miniaturaArea = (area: { id: string; interventions: readonly { id: string }[] }) =>
  settore(area.id) ? `/quote-picker/area-${area.id}.webp`
    : area.id === "sport" ? sportPhoto(19)
    : miniaturaIntervento(area.id, area.interventions[0].id);
