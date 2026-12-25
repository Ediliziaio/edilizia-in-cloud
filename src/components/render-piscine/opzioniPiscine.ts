/** Le opzioni della piscina: le usano il modulo delle scelte e il riepilogo. */
import type { AccessorioPiscina, ColoreAcquaPiscina, FormaPiscina, RivestimentoInternoPiscina, SistemaAccessoPiscina, SuperficieRipristinoPiscina, TipoCopingPiscina, TipoOperazionePiscina, TipoPiscina, ZonaInserimentoPiscina } from "@/modules/render-piscine/lib/types";

export const OPERAZIONI: { value: TipoOperazionePiscina; label: string; desc: string }[] = [
  { value: "add_new_pool", label: "Aggiungi piscina", desc: "Nuova vasca integrata nello spazio." },
  { value: "replace_existing_pool", label: "Sostituisci piscina", desc: "Rimuove la vecchia e crea la nuova." },
  { value: "remove_existing_pool", label: "Rimuovi piscina", desc: "Ripristina prato, deck o pavimento." },
  { value: "recolor_waterlook_or_liner_only", label: "Solo acqua/rivestimento", desc: "Mantiene forma e bordo." },
  { value: "change_coping_only", label: "Solo bordo", desc: "Aggiorna coping e giunto piscina." },
  { value: "add_access_system", label: "Aggiungi accesso", desc: "Gradini, scala o spiaggetta." },
  { value: "add_pool_features", label: "Aggiungi accessori", desc: "Luci, lama d'acqua, spa, doccia." },
];

export const ZONE: { value: ZonaInserimentoPiscina; label: string; desc: string }[] = [
  { value: "giardino_centrale", label: "Giardino centrale", desc: "Vasca integrata nel prato." },
  { value: "laterale_casa", label: "Laterale casa", desc: "Vicino al fabbricato, accessi liberi." },
  { value: "vicino_patio", label: "Vicino patio", desc: "Raccordo con pavimentazione esistente." },
  { value: "bordo_terrazza", label: "Bordo terrazza", desc: "Dentro quote/parapetti visibili." },
  { value: "dietro_casa", label: "Dietro casa", desc: "Area backyard o cortile." },
  { value: "vista_panoramica", label: "Vista panoramica", desc: "Compatibile con sfioro/infinity." },
  { value: "plunge_compatta", label: "Plunge compatta", desc: "Spazio ridotto, look premium." },
  { value: "rooftop_terrazza", label: "Rooftop/terrazza", desc: "Solo se la foto lo consente." },
  { value: "custom", label: "Zona specifica", desc: "Descrivi punto e limiti." },
];

export const TIPI: { value: TipoPiscina; label: string }[] = [
  { value: "interrata_rettangolare", label: "Interrata rettangolare" },
  { value: "sfioro_rettangolare", label: "Interrata a sfioro" },
  { value: "infinity_pool", label: "Infinity edge" },
  { value: "interrata_organica", label: "Forma libera / organica" },
  { value: "lap_pool", label: "Lap pool" },
  { value: "plunge_pool", label: "Plunge pool" },
  { value: "semi_incassata", label: "Semi-incassata" },
  { value: "fuori_terra_premium", label: "Fuori terra premium" },
  { value: "minipiscina", label: "Minipiscina" },
  { value: "terrazzo_compatta", label: "Compatta da terrazzo" },
  { value: "biopiscina", label: "Biopiscina / naturale" },
];

export const FORME: { value: FormaPiscina; label: string }[] = [
  { value: "rettangolare", label: "Rettangolare" },
  { value: "organica", label: "Organica" },
  { value: "stretta_lunga", label: "Stretta e lunga" },
  { value: "compatta", label: "Compatta" },
  { value: "a_l", label: "A L" },
  { value: "su_misura", label: "Su misura" },
];

export const RIVESTIMENTI: { value: RivestimentoInternoPiscina; label: string }[] = [
  { value: "mosaico_bianco", label: "Mosaico bianco" },
  { value: "mosaico_azzurro", label: "Mosaico azzurro" },
  { value: "mosaico_grigio", label: "Mosaico grigio" },
  { value: "mosaico_antracite", label: "Mosaico antracite" },
  { value: "gres_effetto_pietra", label: "Gres effetto pietra" },
  { value: "gres_effetto_sabbia", label: "Gres effetto sabbia" },
  { value: "liner_chiaro", label: "Liner chiaro" },
  { value: "liner_scuro", label: "Liner scuro" },
  { value: "resina_premium", label: "Resina premium" },
  { value: "pietra_naturale_pool_finish", label: "Pietra naturale" },
];

export const COPING: { value: TipoCopingPiscina; label: string }[] = [
  { value: "pietra_chiara", label: "Pietra chiara" },
  { value: "pietra_grigia", label: "Pietra grigia" },
  { value: "gres_2cm", label: "Gres 2 cm" },
  { value: "travertino", label: "Travertino" },
  { value: "legno_wpc", label: "Legno/WPC" },
  { value: "cemento_spazzolato", label: "Cemento spazzolato" },
  { value: "bordo_sottile_moderno", label: "Bordo sottile moderno" },
  { value: "bordo_massivo_classico", label: "Bordo massivo classico" },
];

export const ACQUA: { value: ColoreAcquaPiscina; label: string }[] = [
  { value: "cristallina_chiara", label: "Cristallina chiara" },
  { value: "azzurra_classica", label: "Azzurra classica" },
  { value: "turchese", label: "Turchese" },
  { value: "grigio_verde_naturale", label: "Grigio-verde naturale" },
  { value: "blu_profondo", label: "Blu profondo" },
  { value: "sabbia_chiara", label: "Sabbia chiara" },
];

export const ACCESSI: { value: SistemaAccessoPiscina; label: string }[] = [
  { value: "nessuno", label: "Nessuno" },
  { value: "scala_inox", label: "Scala inox" },
  { value: "gradini_angolo", label: "Gradini angolo" },
  { value: "gradini_frontali", label: "Gradini frontali" },
  { value: "gradoni_lounge", label: "Gradoni lounge" },
  { value: "spiaggetta", label: "Spiaggetta / baja shelf" },
  { value: "beach_entry", label: "Beach entry" },
];

export const ACCESSORI: { value: AccessorioPiscina; label: string }[] = [
  { value: "illuminazione_subacquea", label: "Luci subacquee" },
  { value: "lama_dacqua", label: "Lama d'acqua" },
  { value: "cascata", label: "Cascata" },
  { value: "idromassaggio_integrato", label: "Idromassaggio" },
  { value: "copertura_isotermica", label: "Copertura isotermica" },
  { value: "copertura_rigida", label: "Copertura rigida" },
  { value: "doccia_esterna", label: "Doccia esterna" },
  { value: "zona_prendisole", label: "Zona prendisole" },
  { value: "recinzione_vetro", label: "Recinzione in vetro" },
];

/** Rimozione: cosa va al posto della piscina. */
export const RIPRISTINO_LABEL: Record<SuperficieRipristinoPiscina, string> = {
  prato_raccordato: "Prato",
  deck_wpc: "Deck WPC",
  solarium_gres: "Pavimento in gres",
  pietra_naturale: "Pietra naturale",
  ghiaia_drenante: "Ghiaia drenante",
};
