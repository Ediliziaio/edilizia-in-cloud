/** Le scelte del bagno: le leggono il modulo e il riepilogo, così dicono le stesse parole. */
import type { CSSProperties } from "react";
import type { TipoIntervento } from "@/modules/render-bagno/lib/types";
import type { PhotoEntry, PhotoTable } from "../../../shared/render-references/referencePicker.ts";
import {
  BATHTUB_TYPE_PHOTOS,
  FAUCET_FINISH_PHOTOS,
  SANITARY_COLOUR_PHOTOS,
  SHOWER_TYPE_PHOTOS,
  TILE_EFFECT_PHOTOS,
  TOILET_PHOTOS,
  VANITY_STYLE_PHOTOS,
  VANITY_TOP_PHOTOS,
} from "../../../shared/render-references/bathroomReferences.ts";

export type VisualOption = {
  value: string;
  label: string;
  hint?: string;
  /** Campione disegnato: resta per le tinte unite e per l'anteprima «look bagno». */
  previewStyle?: CSSProperties;
  /** Foto vera della libreria: la stessa che il motore allega al render quando l'elemento cambia. */
  photo?: Pick<PhotoEntry, "folder" | "filename">;
  /** Testo alternativo della foto, quando il nome da solo non basta («Box doccia angolare»). */
  alt?: string;
};

/** Aggiunge a ogni opzione la foto della tabella del motore (se c'è: le tinte unite restano campioni). */
export function conFoto(tabella: PhotoTable) {
  return (option: VisualOption): VisualOption => (tabella[option.value] ? { ...option, photo: tabella[option.value] } : option);
}

export function marbleStyle(base: string, vein: string, accent: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      "linear-gradient(135deg, rgba(255,255,255,0.82), rgba(255,255,255,0.2))",
      `repeating-linear-gradient(118deg, transparent 0 22px, ${vein} 22px 26px, transparent 26px 54px)`,
      `radial-gradient(circle at 24% 28%, ${accent} 0 10%, transparent 10% 100%)`,
      "radial-gradient(circle at 78% 62%, rgba(255,255,255,0.55) 0 8%, transparent 8% 100%)",
    ].join(", "),
    backgroundSize: "100% 100%, 180px 180px, 160px 160px, 180px 180px",
  };
}

export function cementStyle(base: string, grain: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `linear-gradient(145deg, rgba(255,255,255,0.18), ${grain})`,
      "radial-gradient(circle at 18% 26%, rgba(255,255,255,0.18) 0 3%, transparent 3% 100%)",
      "radial-gradient(circle at 70% 68%, rgba(0,0,0,0.1) 0 4%, transparent 4% 100%)",
      "repeating-linear-gradient(0deg, rgba(255,255,255,0.04) 0 2px, transparent 2px 26px)",
    ].join(", "),
    backgroundSize: "100% 100%, 72px 72px, 92px 92px, 100% 100%",
  };
}

export function woodStyle(base: string, grainLight: string, grainDark: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `linear-gradient(90deg, ${grainLight}, ${grainDark}, ${grainLight})`,
      "repeating-linear-gradient(90deg, rgba(255,255,255,0.08) 0 6px, transparent 6px 14px, rgba(0,0,0,0.08) 14px 16px, transparent 16px 28px)",
      "radial-gradient(circle at 18% 50%, rgba(80,50,25,0.18) 0 5%, transparent 5% 100%)",
    ].join(", "),
    backgroundSize: "100% 100%, 180px 100%, 120px 120px",
  };
}

export function solidStyle(base: string, sheen = "rgba(255,255,255,0.18)"): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: `linear-gradient(145deg, ${sheen}, rgba(255,255,255,0.02) 48%, rgba(0,0,0,0.08) 100%)`,
  };
}

export function stoneStyle(base: string, shadow: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `linear-gradient(135deg, rgba(255,255,255,0.18), ${shadow})`,
      "repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0 3px, transparent 3px 18px)",
      "repeating-linear-gradient(90deg, rgba(0,0,0,0.06) 0 2px, transparent 2px 16px)",
    ].join(", "),
  };
}

export function mosaicStyle(base: string, accent: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `radial-gradient(circle, ${accent} 0 46%, transparent 48%)`,
      "linear-gradient(0deg, rgba(255,255,255,0.85), rgba(255,255,255,0.85))",
    ].join(", "),
    backgroundSize: "18px 18px, 18px 18px",
    backgroundPosition: "0 0, 0 0",
  };
}

export function zelligeStyle(base: string, edge: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `linear-gradient(135deg, rgba(255,255,255,0.4), ${edge})`,
      "repeating-linear-gradient(0deg, rgba(255,255,255,0.8) 0 2px, transparent 2px 22px)",
      "repeating-linear-gradient(90deg, rgba(255,255,255,0.8) 0 2px, transparent 2px 22px)",
      "radial-gradient(circle at 30% 28%, rgba(255,255,255,0.3) 0 12%, transparent 12% 100%)",
    ].join(", "),
    backgroundSize: "100% 100%, 24px 24px, 24px 24px, 100% 100%",
  };
}

export function resinStyle(base: string, accent: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `linear-gradient(135deg, rgba(255,255,255,0.16), ${accent})`,
      "radial-gradient(circle at 24% 30%, rgba(255,255,255,0.18) 0 6%, transparent 6% 100%)",
      "repeating-linear-gradient(135deg, rgba(255,255,255,0.04) 0 14px, rgba(0,0,0,0.03) 14px 28px)",
    ].join(", "),
  };
}

export function finishStyle(base: string, highlight: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: `linear-gradient(135deg, ${highlight}, rgba(255,255,255,0.08) 40%, rgba(0,0,0,0.22) 100%)`,
  };
}

export const TILE_EFFECTS: VisualOption[] = [
  { value: "marmo_carrara", label: "Marmo Carrara", hint: "Bianco elegante con venature grigie", previewStyle: marbleStyle("#e9edf1", "rgba(127,140,151,0.34)", "rgba(190,198,207,0.3)") },
  { value: "marmo_calacatta", label: "Marmo Calacatta", hint: "Bianco caldo con venature decise", previewStyle: marbleStyle("#f2efe8", "rgba(140,122,80,0.28)", "rgba(222,207,168,0.32)") },
  { value: "marmo_sahara_noir", label: "Sahara Noir", hint: "Nero lucido con venature oro", previewStyle: marbleStyle("#151515", "rgba(193,148,70,0.36)", "rgba(255,224,150,0.18)") },
  { value: "marmo_marquinia", label: "Marmo Marquinia", hint: "Nero con venature bianche", previewStyle: marbleStyle("#17191d", "rgba(233,236,241,0.34)", "rgba(255,255,255,0.18)") },
  { value: "marmo_verde_guatemala", label: "Verde Guatemala", hint: "Verde profondo effetto luxury", previewStyle: marbleStyle("#1d4338", "rgba(215,235,225,0.32)", "rgba(92,149,130,0.24)") },
  { value: "marmo_statuario", label: "Marmo Statuario", hint: "Bianco luminoso e scenografico", previewStyle: marbleStyle("#f8f8f6", "rgba(137,145,154,0.38)", "rgba(240,221,188,0.22)") },
  { value: "marmo_emperador", label: "Marmo Emperador", hint: "Marrone caldo con venature crema", previewStyle: marbleStyle("#5a4338", "rgba(229,210,191,0.28)", "rgba(139,89,58,0.18)") },
  { value: "cemento_grigio", label: "Cemento grigio", hint: "Minimal e contemporaneo", previewStyle: cementStyle("#989c9f", "rgba(91,95,99,0.38)") },
  { value: "cemento_bianco", label: "Cemento bianco", hint: "Pulito, morbido, luminoso", previewStyle: cementStyle("#e6e3db", "rgba(175,171,160,0.3)") },
  { value: "cemento_antracite", label: "Cemento antracite", hint: "Scuro e deciso", previewStyle: cementStyle("#383d43", "rgba(21,24,28,0.4)") },
  { value: "legno_rovere_chiaro", label: "Rovere chiaro", hint: "Caldo e naturale", previewStyle: woodStyle("#cda36f", "rgba(242,210,164,0.24)", "rgba(120,74,34,0.28)") },
  { value: "legno_rovere_scuro", label: "Rovere scuro", hint: "Materico e caldo", previewStyle: woodStyle("#8d623f", "rgba(184,137,96,0.28)", "rgba(84,50,28,0.34)") },
  { value: "legno_wenge", label: "Legno wenge", hint: "Profondo e sofisticato", previewStyle: woodStyle("#3b2b22", "rgba(91,68,51,0.2)", "rgba(17,10,7,0.34)") },
  { value: "ardesia", label: "Ardesia", hint: "Pietra scura molto moderna", previewStyle: stoneStyle("#3a4148", "rgba(18,22,27,0.34)") },
  { value: "travertino", label: "Travertino", hint: "Beige classico e accogliente", previewStyle: stoneStyle("#d8c6aa", "rgba(164,141,112,0.28)") },
  { value: "basalto", label: "Basalto", hint: "Pietra vulcanica compatta", previewStyle: stoneStyle("#2f3439", "rgba(10,13,16,0.3)") },
  { value: "mono_bianco", label: "Bianco monocromo", hint: "Pulito e senza tempo", previewStyle: solidStyle("#fcfcfb") },
  { value: "mono_nero", label: "Nero monocromo", hint: "Molto deciso", previewStyle: solidStyle("#121315", "rgba(255,255,255,0.12)") },
  { value: "mono_grigio", label: "Grigio monocromo", hint: "Neutro e versatile", previewStyle: solidStyle("#aeb3b7") },
  { value: "mono_verde_salvia", label: "Verde salvia", hint: "Rilassante e premium", previewStyle: solidStyle("#9faf9a") },
  { value: "mono_blu_navy", label: "Blu navy", hint: "Elegante con forte carattere", previewStyle: solidStyle("#23344d") },
  { value: "mono_terracotta", label: "Terracotta", hint: "Caldo e mediterraneo", previewStyle: solidStyle("#c96f45") },
  { value: "mono_greige", label: "Greige", hint: "Neutro caldo molto attuale", previewStyle: solidStyle("#c7bdb2") },
  { value: "mosaico_esagoni", label: "Mosaico esagoni", hint: "Geometrico e decorativo", previewStyle: mosaicStyle("#f8f7f3", "#9fa6ae") },
  { value: "mosaico_penny", label: "Mosaico penny", hint: "Retro ma curato", previewStyle: mosaicStyle("#fbfaf8", "#b5a18d") },
  { value: "zellige", label: "Zellige", hint: "Artigianale e luminoso", previewStyle: zelligeStyle("#c7d6d8", "rgba(110,127,130,0.28)") },
  { value: "cotto_toscano", label: "Cotto toscano", hint: "Molto caldo e autentico", previewStyle: zelligeStyle("#bc6f46", "rgba(126,66,33,0.32)") },
  { value: "resina_spatolata", label: "Resina spatolata", hint: "Continua, senza fughe", previewStyle: resinStyle("#c8c2b8", "rgba(100,90,78,0.2)") },
  { value: "pietra_ardesia", label: "Pietra ardesia", hint: "Materica con rilievo", previewStyle: stoneStyle("#252a30", "rgba(6,8,10,0.44)") },
].map(conFoto(TILE_EFFECT_PHOTOS));

export const VANITY_TOP_OPTIONS: VisualOption[] = [
  { value: "marmo_bianco", label: "Marmo bianco", hint: "Chiaro e premium", previewStyle: marbleStyle("#eef1f4", "rgba(142,151,161,0.3)", "rgba(201,208,215,0.2)") },
  { value: "marmo_nero", label: "Marmo nero", hint: "Scuro scenografico", previewStyle: marbleStyle("#16171a", "rgba(238,241,245,0.28)", "rgba(160,160,160,0.15)") },
  { value: "quarzo", label: "Quarzo", hint: "Compatto e uniforme", previewStyle: stoneStyle("#d6d6d3", "rgba(115,115,110,0.18)") },
  { value: "legno", label: "Legno", hint: "Naturale e accogliente", previewStyle: woodStyle("#b57f54", "rgba(220,175,130,0.24)", "rgba(98,62,31,0.3)") },
  { value: "ceramica", label: "Ceramica", hint: "Pulita e pratica", previewStyle: solidStyle("#f4f4f2") },
].map(conFoto(VANITY_TOP_PHOTOS));

export const FAUCET_FINISH_OPTIONS: VisualOption[] = [
  { value: "cromo", label: "Cromo", hint: "Lucido a specchio", previewStyle: finishStyle("#bdc7d0", "rgba(255,255,255,0.72)") },
  { value: "nero_opaco", label: "Nero opaco", hint: "Grafico e contemporaneo", previewStyle: finishStyle("#1f2227", "rgba(255,255,255,0.18)") },
  { value: "oro_spazzolato", label: "Oro spazzolato", hint: "Caldo e luxury", previewStyle: finishStyle("#caa35b", "rgba(255,255,255,0.45)") },
  { value: "oro_rosa", label: "Oro rosa", hint: "Morbido e ricercato", previewStyle: finishStyle("#c88c7f", "rgba(255,255,255,0.42)") },
  { value: "acciaio_spazzolato", label: "Acciaio spazzolato", hint: "Tecnico e sobrio", previewStyle: finishStyle("#91989f", "rgba(255,255,255,0.38)") },
].map((o) => conFoto(FAUCET_FINISH_PHOTOS)({ ...o, alt: `Rubinetto ${o.label.toLowerCase()}` }));

export const SANITARY_COLOR_OPTIONS: VisualOption[] = [
  { value: "bianco", label: "Bianco", hint: "Classico", previewStyle: solidStyle("#fbfbfa") },
  { value: "grigio_chiaro", label: "Grigio chiaro", hint: "Soft", previewStyle: solidStyle("#d7dade") },
  { value: "nero_opaco", label: "Nero opaco", hint: "Strong look", previewStyle: solidStyle("#17181c", "rgba(255,255,255,0.1)") },
].map((o) => conFoto(SANITARY_COLOUR_PHOTOS)({ ...o, alt: `Sanitario ${o.label.toLowerCase()}` }));

// Tipi che si scelgono guardando: prima erano tendine col solo nome.
export const SHOWER_TYPE_OPTIONS: VisualOption[] = [
  { value: "walk_in", label: "Walk-in", alt: "Doccia walk-in" },
  { value: "nicchia_box", label: "Box nicchia", alt: "Box doccia in nicchia" },
  { value: "frontale_box", label: "Box frontale", alt: "Box doccia frontale" },
  { value: "angolare", label: "Angolare", alt: "Box doccia angolare" },
  { value: "semicircolare", label: "Semicircolare", alt: "Box doccia semicircolare" },
].map(conFoto(SHOWER_TYPE_PHOTOS));

export const BATHTUB_TYPE_OPTIONS: VisualOption[] = [
  { value: "freestanding_ovale", label: "Freestanding ovale", alt: "Vasca freestanding ovale" },
  { value: "freestanding_rettangolare", label: "Freestanding rettangolare", alt: "Vasca freestanding rettangolare" },
  { value: "back_to_wall", label: "Back-to-wall", alt: "Vasca back-to-wall" },
  { value: "incassata", label: "Incassata", alt: "Vasca incassata" },
  { value: "angolare", label: "Angolare", alt: "Vasca angolare" },
].map(conFoto(BATHTUB_TYPE_PHOTOS));

export const VANITY_STYLE_OPTIONS: VisualOption[] = [
  { value: "sospeso_moderno", label: "Sospeso moderno", alt: "Mobile bagno sospeso moderno" },
  { value: "sospeso_minimal", label: "Sospeso minimal", alt: "Mobile bagno sospeso minimal" },
  { value: "a_terra_classico", label: "A terra classico", alt: "Mobile bagno a terra classico" },
  { value: "a_terra_industrial", label: "A terra industrial", alt: "Mobile bagno a terra industrial" },
].map(conFoto(VANITY_STYLE_PHOTOS));

export const TOILET_TYPE_OPTIONS: VisualOption[] = [
  { value: "sospeso", label: "Sospeso", alt: "WC sospeso" },
  { value: "a_terra", label: "A terra", alt: "WC a terra" },
  { value: "rimless_sospeso", label: "Rimless sospeso", alt: "WC sospeso rimless" },
].map(conFoto(TOILET_PHOTOS));

export const MIRROR_OPTIONS = [
  { value: "retroilluminato", label: "Retroilluminato" },
  { value: "specchiera_contenitore", label: "Specchiera contenitore" },
  { value: "tondo", label: "Tondo" },
  { value: "verticale", label: "Verticale" },
];

export const FLUSH_PLATE_OPTIONS = [
  { value: "rettangolare_sottile", label: "Rettangolare sottile" },
  { value: "vetro_minimal", label: "Vetro minimal" },
  { value: "tonda_soft", label: "Tonda soft" },
];

export const FLUSH_PLATE_COLOR_OPTIONS: VisualOption[] = [
  { value: "bianco", label: "Bianco", hint: "Tono su tono", previewStyle: solidStyle("#f7f7f4") },
  { value: "nero_opaco", label: "Nero opaco", hint: "Contrasto moderno", previewStyle: finishStyle("#17191d", "rgba(255,255,255,0.16)") },
  { value: "cromo", label: "Cromo", hint: "Lucido", previewStyle: finishStyle("#c7d0d8", "rgba(255,255,255,0.75)") },
  { value: "acciaio_spazzolato", label: "Acciaio satinato", hint: "Satinato tecnico", previewStyle: finishStyle("#91989f", "rgba(255,255,255,0.38)") },
  { value: "oro_rosa", label: "Oro rosa", hint: "Coordinabile rubinetti", previewStyle: finishStyle("#c88c7f", "rgba(255,255,255,0.42)") },
  { value: "ottone_spazzolato", label: "Ottone", hint: "Champagne caldo", previewStyle: finishStyle("#caa35b", "rgba(255,255,255,0.45)") },
];

/**
 * Scelte facoltative (dal 04/10/2026): «non indicata» lascia il campo assente e il prompt
 * resta quello di prima. Radix Select non accetta il valore vuoto: si usa questa sentinella.
 */
export const NON_INDICATA = "non_indicata";

export const SHOWER_NICHE_OPTIONS = [
  { value: NON_INDICATA, label: "Non indicata" },
  { value: "nessuna", label: "Nessuna nicchia" },
  { value: "verticale", label: "Verticale (30×60 cm circa)" },
  { value: "orizzontale", label: "Orizzontale lunga (60-90 cm)" },
];

export const SHOWER_DRAIN_OPTIONS = [
  { value: NON_INDICATA, label: "Non indicato" },
  { value: "canalina", label: "Canalina lineare" },
  { value: "piletta", label: "Piletta" },
];

export const BATH_SCREEN_OPTIONS = [
  { value: NON_INDICATA, label: "Non indicata" },
  { value: "nessuna", label: "Nessuna parete" },
  { value: "fissa", label: "Parete fissa in vetro" },
  { value: "girevole", label: "Parete girevole in vetro" },
];

export const TOWEL_WARMER_ACTION_OPTIONS = [
  { value: "sostituisci", label: "Sostituisci l'attuale" },
  { value: "aggiungi", label: "Aggiungi (non c'è)" },
  { value: "rimuovi", label: "Rimuovi" },
];

export const TOWEL_WARMER_TYPE_OPTIONS = [
  { value: "scaletta", label: "A scaletta" },
  { value: "piastra_design", label: "A piastra (design)" },
  { value: "tubi_verticali", label: "A tubi verticali" },
];

export const TOWEL_WARMER_FINISH_OPTIONS: VisualOption[] = [
  { value: "bianco", label: "Bianco", hint: "Classico", previewStyle: solidStyle("#f7f7f4") },
  { value: "nero_opaco", label: "Nero opaco", hint: "Grafico", previewStyle: finishStyle("#17191d", "rgba(255,255,255,0.16)") },
  { value: "antracite", label: "Antracite", hint: "Scuro morbido", previewStyle: solidStyle("#3d4146", "rgba(255,255,255,0.12)") },
  { value: "cromo", label: "Cromo", hint: "Lucido", previewStyle: finishStyle("#c7d0d8", "rgba(255,255,255,0.75)") },
  { value: "acciaio_spazzolato", label: "Acciaio satinato", hint: "Tecnico", previewStyle: finishStyle("#91989f", "rgba(255,255,255,0.38)") },
];

export const LIGHTING_OPTIONS = [
  { value: "faretti_incasso", label: "Faretti a incasso" },
  { value: "led_lineare", label: "LED lineare a soffitto" },
  { value: "applique_specchio", label: "Applique allo specchio" },
  { value: "plafoniera", label: "Plafoniera" },
];

export const FREESTANDING = ["freestanding_ovale", "freestanding_rettangolare"];

/** Copia di `obj` con `key` = scelta, o senza `key` se la scelta è «non indicata». */
export function conScelta<T extends object>(obj: T, key: keyof T, scelta: string): T {
  const copia = { ...obj } as Record<string, unknown>;
  if (scelta === NON_INDICATA) delete copia[key as string];
  else copia[key as string] = scelta;
  return copia as T;
}

export const QUICK_PAINT_PRESETS = [
  { label: "Bianco caldo", value: "#F5F5F0" },
  { label: "Greige", value: "#D7CFC3" },
  { label: "Sabbia", value: "#D9C6A5" },
  { label: "Salvia", value: "#AAB8A1" },
  { label: "Blu polvere", value: "#9FAFC4" },
  { label: "Antracite", value: "#4A4E55" },
];

export const INTERVENTO_OPTIONS: { value: TipoIntervento; label: string; desc: string }[] = [
  { value: "restyling_piastrelle", label: "Restyling piastrelle", desc: "Cambia superfici mantenendo il resto quasi invariato" },
  { value: "restyling_completo", label: "Restyling completo", desc: "Stesso bagno, look completamente rinnovato" },
  { value: "demolizione_parziale", label: "Demolizione parziale", desc: "Modifiche piu profonde solo in alcune zone" },
  { value: "demolizione_completa", label: "Demolizione completa", desc: "Rifacimento totale con layout rivisto" },
];

export const TILE_FORMATS = [
  { value: "30x30", label: "30x30 cm" },
  { value: "30x60", label: "30x60 cm" },
  { value: "60x60", label: "60x60 cm" },
  { value: "60x120", label: "60x120 cm" },
  { value: "80x80", label: "80x80 cm" },
  { value: "120x120", label: "120x120 cm" },
  { value: "120x240", label: "120x240 cm (lastra)" },
  { value: "15x90", label: "15x90 cm (listoncino)" },
  { value: "20x120", label: "20x120 cm (listoncino)" },
];

export const POSA_OPTIONS = [
  { value: "dritta", label: "Dritta (griglia)" },
  { value: "sfalsata", label: "Sfalsata (mattone)" },
  { value: "diagonale", label: "Diagonale 45°" },
  { value: "spina_pesce", label: "Spina di pesce" },
  { value: "spina_ungherese", label: "Spina ungherese" },
  { value: "chevron", label: "Chevron" },
  { value: "casuale", label: "Casuale / mista" },
];
