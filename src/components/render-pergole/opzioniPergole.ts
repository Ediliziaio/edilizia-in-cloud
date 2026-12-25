/** Le opzioni della pergola: le usano il modulo delle scelte e il riepilogo. */
import type { MaterialeStrutturaPergola, TipoChiusuraLaterale, TipoCoperturaPergola, TipoIlluminazionePergola, TipoOperazionePergola, TipoPergola, ZonaInstallazionePergola } from "@/modules/render-pergole/lib/types";

export const OPERAZIONI: { value: TipoOperazionePergola; label: string; desc: string }[] = [
  { value: "add_new_pergola", label: "Aggiungi pergola", desc: "Inserisce una nuova struttura nel punto scelto." },
  { value: "replace_existing_awning_with_pergola", label: "Sostituisci tenda", desc: "Rimuove tenda/bracci/cassonetto e installa pergola." },
  { value: "replace_existing_pergola", label: "Sostituisci pergola", desc: "Elimina la struttura vecchia e installa quella nuova." },
  { value: "recolor_only", label: "Solo colore", desc: "Cambia solo finitura, senza geometria nuova." },
  { value: "change_cover_only", label: "Solo copertura", desc: "Mantiene struttura e cambia telo/vetro/lamelle." },
  { value: "add_side_closures", label: "Aggiungi chiusure", desc: "Aggiunge vetrate, ZIP o pannelli laterali." },
  { value: "remove_side_closures", label: "Rimuovi chiusure", desc: "Toglie vetrate, ZIP o tende laterali e le loro guide." },
  { value: "change_open_state", label: "Stato apertura", desc: "Cambia solo lamelle/telo/screen." },
];

export const ZONE: { value: ZonaInstallazionePergola; label: string; desc: string }[] = [
  { value: "addossata_facciata", label: "Addossata facciata", desc: "Davanti a porte-finestre o parete esterna." },
  { value: "patio_centrale", label: "Patio", desc: "Area pavimentata centrale." },
  { value: "terrazzo", label: "Terrazzo", desc: "Dentro parapetti e ringhiere." },
  { value: "bordo_piscina", label: "Bordo piscina", desc: "Zona relax vicino alla piscina." },
  { value: "giardino_relax", label: "Giardino", desc: "Area verde con appoggi credibili." },
  { value: "dining_outdoor", label: "Pranzo outdoor", desc: "Sopra tavolo o zona conviviale." },
  { value: "custom", label: "Zona specifica", desc: "Descrivi tu il punto preciso." },
];

export const TIPI: { value: TipoPergola; label: string }[] = [
  { value: "bioclimatica_addossata", label: "Bioclimatica addossata" },
  { value: "bioclimatica_autoportante", label: "Bioclimatica autoportante" },
  { value: "telo_addossata", label: "Telo retraibile addossata" },
  { value: "telo_autoportante", label: "Telo retraibile autoportante" },
  { value: "vetro_addossata", label: "Vetro addossata" },
  { value: "vetro_autoportante", label: "Vetro autoportante" },
  { value: "legno_addossata", label: "Legno addossata" },
  { value: "legno_autoportante", label: "Legno autoportante" },
  { value: "addossata", label: "Pergola addossata" },
  { value: "autoportante", label: "Pergola autoportante" },
];

export const MATERIALI: { value: MaterialeStrutturaPergola; label: string }[] = [
  { value: "alluminio", label: "Alluminio" },
  { value: "alluminio_effetto_legno", label: "Alluminio effetto legno" },
  { value: "legno_lamellare", label: "Legno lamellare" },
  { value: "acciaio", label: "Acciaio" },
  { value: "misto", label: "Misto" },
];

export const COPERTURE: { value: TipoCoperturaPergola; label: string }[] = [
  { value: "lamelle_orientabili", label: "Lamelle orientabili" },
  { value: "telo_retraibile", label: "Telo retraibile" },
  { value: "vetro", label: "Vetro" },
  { value: "policarbonato", label: "Policarbonato" },
  { value: "listelli_legno", label: "Listelli frangisole" },
  { value: "copertura_opaca_tecnica", label: "Copertura opaca tecnica" },
];

export const CHIUSURE: { value: TipoChiusuraLaterale; label: string }[] = [
  { value: "nessuna", label: "Nessuna" },
  { value: "vetrata_slide", label: "Vetrate scorrevoli" },
  { value: "screen_zip", label: "Screen ZIP" },
  { value: "tenda_tecnica", label: "Tenda tecnica" },
  { value: "frangivento", label: "Frangivento" },
  { value: "pannelli_fissi", label: "Pannelli fissi" },
  { value: "brise_soleil", label: "Brise-soleil" },
];

export const LUCI: { value: TipoIlluminazionePergola; label: string }[] = [
  { value: "nessuna", label: "Nessuna" },
  { value: "strip_led_perimetrale", label: "Strip LED perimetrale" },
  { value: "spot_integrati", label: "Spot integrati" },
  { value: "downlight_lineari", label: "Downlight lineari" },
  { value: "applique_coordinate", label: "Applique coordinate" },
];
