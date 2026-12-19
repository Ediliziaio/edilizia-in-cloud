import {collectBathroomReferenceImages} from "../../../shared/render-references/bathroomReferences.ts";
import {ConfrontoCampioni} from "@/components/render/ConfrontoCampioni";
import { QualitaRender } from "@/components/render/QualitaRender";
import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import type {
  ConfigurazioneBagno,
  TipoIntervento,
} from "@/modules/render-bagno/lib/types";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { CatalogReferencePicker } from "@/components/render-bagno/CatalogReferencePicker";
import { ReferenceThumb } from "@/components/render/ReferenceThumb";
import type { PhotoEntry, PhotoTable } from "../../../shared/render-references/referencePicker.ts";
import {
  BASIN_PHOTOS,
  BATHTUB_FAUCET_PHOTOS,
  BATHTUB_MATERIAL_PHOTOS,
  BATHTUB_TYPE_PHOTOS,
  BIDET_PHOTOS,
  FAUCET_FINISH_PHOTOS,
  FAUCET_STYLE_PHOTOS,
  FLUSH_PLATE_PHOTOS,
  MIRROR_PHOTOS,
  SANITARY_COLOUR_PHOTOS,
  SHOWER_GLASS_PHOTOS,
  SHOWER_HEAD_PHOTOS,
  SHOWER_PROFILE_PHOTOS,
  SHOWER_TRAY_PHOTOS,
  SHOWER_TYPE_PHOTOS,
  TILE_EFFECT_PHOTOS,
  TOILET_PHOTOS,
  VANITY_STYLE_PHOTOS,
  VANITY_TOP_PHOTOS,
} from "../../../shared/render-references/bathroomReferences.ts";
import { DEFAULT_ILLUMINAZIONE_TIPO, DEFAULT_TERMOARREDO } from "@/components/render-bagno/defaultBathroomConfig";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type BathroomConfig = ConfigurazioneBagno;

type VisualOption = {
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
function conFoto(tabella: PhotoTable) {
  return (option: VisualOption): VisualOption => (tabella[option.value] ? { ...option, photo: tabella[option.value] } : option);
}

function marbleStyle(base: string, vein: string, accent: string): CSSProperties {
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

function cementStyle(base: string, grain: string): CSSProperties {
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

function woodStyle(base: string, grainLight: string, grainDark: string): CSSProperties {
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

function solidStyle(base: string, sheen = "rgba(255,255,255,0.18)"): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: `linear-gradient(145deg, ${sheen}, rgba(255,255,255,0.02) 48%, rgba(0,0,0,0.08) 100%)`,
  };
}

function stoneStyle(base: string, shadow: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `linear-gradient(135deg, rgba(255,255,255,0.18), ${shadow})`,
      "repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0 3px, transparent 3px 18px)",
      "repeating-linear-gradient(90deg, rgba(0,0,0,0.06) 0 2px, transparent 2px 16px)",
    ].join(", "),
  };
}

function mosaicStyle(base: string, accent: string): CSSProperties {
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

function zelligeStyle(base: string, edge: string): CSSProperties {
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

function resinStyle(base: string, accent: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: [
      `linear-gradient(135deg, rgba(255,255,255,0.16), ${accent})`,
      "radial-gradient(circle at 24% 30%, rgba(255,255,255,0.18) 0 6%, transparent 6% 100%)",
      "repeating-linear-gradient(135deg, rgba(255,255,255,0.04) 0 14px, rgba(0,0,0,0.03) 14px 28px)",
    ].join(", "),
  };
}

function finishStyle(base: string, highlight: string): CSSProperties {
  return {
    backgroundColor: base,
    backgroundImage: `linear-gradient(135deg, ${highlight}, rgba(255,255,255,0.08) 40%, rgba(0,0,0,0.22) 100%)`,
  };
}

const TILE_EFFECTS: VisualOption[] = [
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

const VANITY_TOP_OPTIONS: VisualOption[] = [
  { value: "marmo_bianco", label: "Marmo bianco", hint: "Chiaro e premium", previewStyle: marbleStyle("#eef1f4", "rgba(142,151,161,0.3)", "rgba(201,208,215,0.2)") },
  { value: "marmo_nero", label: "Marmo nero", hint: "Scuro scenografico", previewStyle: marbleStyle("#16171a", "rgba(238,241,245,0.28)", "rgba(160,160,160,0.15)") },
  { value: "quarzo", label: "Quarzo", hint: "Compatto e uniforme", previewStyle: stoneStyle("#d6d6d3", "rgba(115,115,110,0.18)") },
  { value: "legno", label: "Legno", hint: "Naturale e accogliente", previewStyle: woodStyle("#b57f54", "rgba(220,175,130,0.24)", "rgba(98,62,31,0.3)") },
  { value: "ceramica", label: "Ceramica", hint: "Pulita e pratica", previewStyle: solidStyle("#f4f4f2") },
].map(conFoto(VANITY_TOP_PHOTOS));

const FAUCET_FINISH_OPTIONS: VisualOption[] = [
  { value: "cromo", label: "Cromo", hint: "Lucido a specchio", previewStyle: finishStyle("#bdc7d0", "rgba(255,255,255,0.72)") },
  { value: "nero_opaco", label: "Nero opaco", hint: "Grafico e contemporaneo", previewStyle: finishStyle("#1f2227", "rgba(255,255,255,0.18)") },
  { value: "oro_spazzolato", label: "Oro spazzolato", hint: "Caldo e luxury", previewStyle: finishStyle("#caa35b", "rgba(255,255,255,0.45)") },
  { value: "oro_rosa", label: "Oro rosa", hint: "Morbido e ricercato", previewStyle: finishStyle("#c88c7f", "rgba(255,255,255,0.42)") },
  { value: "acciaio_spazzolato", label: "Acciaio spazzolato", hint: "Tecnico e sobrio", previewStyle: finishStyle("#91989f", "rgba(255,255,255,0.38)") },
].map((o) => conFoto(FAUCET_FINISH_PHOTOS)({ ...o, alt: `Rubinetto ${o.label.toLowerCase()}` }));

const SANITARY_COLOR_OPTIONS: VisualOption[] = [
  { value: "bianco", label: "Bianco", hint: "Classico", previewStyle: solidStyle("#fbfbfa") },
  { value: "grigio_chiaro", label: "Grigio chiaro", hint: "Soft", previewStyle: solidStyle("#d7dade") },
  { value: "nero_opaco", label: "Nero opaco", hint: "Strong look", previewStyle: solidStyle("#17181c", "rgba(255,255,255,0.1)") },
].map((o) => conFoto(SANITARY_COLOUR_PHOTOS)({ ...o, alt: `Sanitario ${o.label.toLowerCase()}` }));

// Tipi che si scelgono guardando: prima erano tendine col solo nome.
const SHOWER_TYPE_OPTIONS: VisualOption[] = [
  { value: "walk_in", label: "Walk-in", alt: "Doccia walk-in" },
  { value: "nicchia_box", label: "Box nicchia", alt: "Box doccia in nicchia" },
  { value: "frontale_box", label: "Box frontale", alt: "Box doccia frontale" },
  { value: "angolare", label: "Angolare", alt: "Box doccia angolare" },
  { value: "semicircolare", label: "Semicircolare", alt: "Box doccia semicircolare" },
].map(conFoto(SHOWER_TYPE_PHOTOS));

const BATHTUB_TYPE_OPTIONS: VisualOption[] = [
  { value: "freestanding_ovale", label: "Freestanding ovale", alt: "Vasca freestanding ovale" },
  { value: "freestanding_rettangolare", label: "Freestanding rettangolare", alt: "Vasca freestanding rettangolare" },
  { value: "back_to_wall", label: "Back-to-wall", alt: "Vasca back-to-wall" },
  { value: "incassata", label: "Incassata", alt: "Vasca incassata" },
  { value: "angolare", label: "Angolare", alt: "Vasca angolare" },
].map(conFoto(BATHTUB_TYPE_PHOTOS));

const VANITY_STYLE_OPTIONS: VisualOption[] = [
  { value: "sospeso_moderno", label: "Sospeso moderno", alt: "Mobile bagno sospeso moderno" },
  { value: "sospeso_minimal", label: "Sospeso minimal", alt: "Mobile bagno sospeso minimal" },
  { value: "a_terra_classico", label: "A terra classico", alt: "Mobile bagno a terra classico" },
  { value: "a_terra_industrial", label: "A terra industrial", alt: "Mobile bagno a terra industrial" },
].map(conFoto(VANITY_STYLE_PHOTOS));

const TOILET_TYPE_OPTIONS: VisualOption[] = [
  { value: "sospeso", label: "Sospeso", alt: "WC sospeso" },
  { value: "a_terra", label: "A terra", alt: "WC a terra" },
  { value: "rimless_sospeso", label: "Rimless sospeso", alt: "WC sospeso rimless" },
].map(conFoto(TOILET_PHOTOS));

const MIRROR_OPTIONS = [
  { value: "retroilluminato", label: "Retroilluminato" },
  { value: "specchiera_contenitore", label: "Specchiera contenitore" },
  { value: "tondo", label: "Tondo" },
  { value: "verticale", label: "Verticale" },
];

const FLUSH_PLATE_OPTIONS = [
  { value: "rettangolare_sottile", label: "Rettangolare sottile" },
  { value: "vetro_minimal", label: "Vetro minimal" },
  { value: "tonda_soft", label: "Tonda soft" },
];

const FLUSH_PLATE_COLOR_OPTIONS: VisualOption[] = [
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
const NON_INDICATA = "non_indicata";

const SHOWER_NICHE_OPTIONS = [
  { value: NON_INDICATA, label: "Non indicata" },
  { value: "nessuna", label: "Nessuna nicchia" },
  { value: "verticale", label: "Verticale (30×60 cm circa)" },
  { value: "orizzontale", label: "Orizzontale lunga (60-90 cm)" },
];

const SHOWER_DRAIN_OPTIONS = [
  { value: NON_INDICATA, label: "Non indicato" },
  { value: "canalina", label: "Canalina lineare" },
  { value: "piletta", label: "Piletta" },
];

const BATH_SCREEN_OPTIONS = [
  { value: NON_INDICATA, label: "Non indicata" },
  { value: "nessuna", label: "Nessuna parete" },
  { value: "fissa", label: "Parete fissa in vetro" },
  { value: "girevole", label: "Parete girevole in vetro" },
];

const TOWEL_WARMER_ACTION_OPTIONS = [
  { value: "sostituisci", label: "Sostituisci l'attuale" },
  { value: "aggiungi", label: "Aggiungi (non c'è)" },
  { value: "rimuovi", label: "Rimuovi" },
];

const TOWEL_WARMER_TYPE_OPTIONS = [
  { value: "scaletta", label: "A scaletta" },
  { value: "piastra_design", label: "A piastra (design)" },
  { value: "tubi_verticali", label: "A tubi verticali" },
];

const TOWEL_WARMER_FINISH_OPTIONS: VisualOption[] = [
  { value: "bianco", label: "Bianco", hint: "Classico", previewStyle: solidStyle("#f7f7f4") },
  { value: "nero_opaco", label: "Nero opaco", hint: "Grafico", previewStyle: finishStyle("#17191d", "rgba(255,255,255,0.16)") },
  { value: "antracite", label: "Antracite", hint: "Scuro morbido", previewStyle: solidStyle("#3d4146", "rgba(255,255,255,0.12)") },
  { value: "cromo", label: "Cromo", hint: "Lucido", previewStyle: finishStyle("#c7d0d8", "rgba(255,255,255,0.75)") },
  { value: "acciaio_spazzolato", label: "Acciaio satinato", hint: "Tecnico", previewStyle: finishStyle("#91989f", "rgba(255,255,255,0.38)") },
];

const LIGHTING_OPTIONS = [
  { value: "faretti_incasso", label: "Faretti a incasso" },
  { value: "led_lineare", label: "LED lineare a soffitto" },
  { value: "applique_specchio", label: "Applique allo specchio" },
  { value: "plafoniera", label: "Plafoniera" },
];

const FREESTANDING = ["freestanding_ovale", "freestanding_rettangolare"];

/** Copia di `obj` con `key` = scelta, o senza `key` se la scelta è «non indicata». */
function conScelta<T extends object>(obj: T, key: keyof T, scelta: string): T {
  const copia = { ...obj } as Record<string, unknown>;
  if (scelta === NON_INDICATA) delete copia[key as string];
  else copia[key as string] = scelta;
  return copia as T;
}

const QUICK_PAINT_PRESETS = [
  { label: "Bianco caldo", value: "#F5F5F0" },
  { label: "Greige", value: "#D7CFC3" },
  { label: "Sabbia", value: "#D9C6A5" },
  { label: "Salvia", value: "#AAB8A1" },
  { label: "Blu polvere", value: "#9FAFC4" },
  { label: "Antracite", value: "#4A4E55" },
];

const INTERVENTO_OPTIONS: { value: TipoIntervento; label: string; desc: string }[] = [
  { value: "restyling_piastrelle", label: "Restyling piastrelle", desc: "Cambia superfici mantenendo il resto quasi invariato" },
  { value: "restyling_completo", label: "Restyling completo", desc: "Stesso bagno, look completamente rinnovato" },
  { value: "demolizione_parziale", label: "Demolizione parziale", desc: "Modifiche piu profonde solo in alcune zone" },
  { value: "demolizione_completa", label: "Demolizione completa", desc: "Rifacimento totale con layout rivisto" },
];

const TILE_FORMATS = [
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

const POSA_OPTIONS = [
  { value: "dritta", label: "Dritta (griglia)" },
  { value: "sfalsata", label: "Sfalsata (mattone)" },
  { value: "diagonale", label: "Diagonale 45°" },
  { value: "spina_pesce", label: "Spina di pesce" },
  { value: "spina_ungherese", label: "Spina ungherese" },
  { value: "chevron", label: "Chevron" },
  { value: "casuale", label: "Casuale / mista" },
];

interface Props {
  value: BathroomConfig;
  onChange: (config: BathroomConfig) => void;
  /** Se presente, ogni sezione mostra "Dal tuo catalogo" con le foto prodotto dell'azienda. */
  companyId?: string;
}

function findVisualOption(options: VisualOption[], current: string): VisualOption {
  return options.find((option) => option.value === current) ?? {
    value: current,
    label: current.replace(/_/g, " "),
    hint: "Anteprima materiale selezionato",
    previewStyle: solidStyle("#d7d7d7"),
  };
}

/**
 * Miniatura quadrata (40 px) della scelta corrente accanto a una tendina: la stessa foto
 * che il render riceve per quell'elemento. Senza foto (o se non si carica) non occupa spazio.
 */
function FotoDellaScelta({ photo, alt }: { photo?: Pick<PhotoEntry, "folder" | "filename">; alt: string }) {
  if (!photo) return null;
  return (
    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-slate-300 bg-white" data-foto-scelta="">
      <ReferenceThumb photo={photo} alt={alt} className="object-contain" />
    </span>
  );
}

function VisualOptionGrid(props: {
  label: string;
  helper?: string;
  options: VisualOption[];
  value: string;
  onChange: (value: string) => void;
  /** Foto di un prodotto intero (doccia, WC, rubinetto): si mostra tutta, non ritagliata come una texture. */
  fotoIntera?: boolean;
}) {
  const { label, helper, options, value, onChange, fotoIntera } = props;
  const t = useT();

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <Label className="text-xs max-md:text-[11px]">{label}</Label>
        <ConfrontoCampioni title={label} options={options} value={value} onChange={onChange} />
        {helper ? <span className="text-[11px] text-muted-foreground max-md:hidden">{helper}</span> : null}
      </div>
      {/* Telefono: tre per riga con campione basso e nome a 11px (prima due per
          riga con descrizione a 10px: 29 materiali = 15 righe per sezione). */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 max-sm:grid-cols-3 max-sm:gap-1.5">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                "group relative overflow-hidden rounded-xl border text-left transition-all active:scale-[0.99]",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                selected
                  ? "border-primary bg-primary/5 shadow-sm"
                  : "border-slate-300 bg-white shadow-sm hover:border-primary/60 hover:shadow",
              )}
            >
              {option.photo ? (
                // Il campione disegnato resta sotto la foto: se la foto non si carica si vede lui.
                <div
                  className={cn("h-16 w-full overflow-hidden border-b border-black/5 max-md:h-11", fotoIntera && "bg-white p-0.5")}
                  style={fotoIntera ? undefined : option.previewStyle}
                >
                  <ReferenceThumb photo={option.photo} alt={t(option.alt ?? option.label)} className={fotoIntera ? "object-contain" : undefined} />
                </div>
              ) : (
                <div
                  className="h-16 w-full border-b border-black/5 max-md:h-11"
                  style={option.previewStyle}
                  aria-hidden="true"
                />
              )}
              <div className="space-y-1 px-2.5 py-2 max-md:px-2 max-md:py-1.5">
                <div className="flex items-start justify-between gap-2 max-md:gap-1">
                  <span className="text-xs font-medium leading-tight max-md:line-clamp-2 max-md:text-[11px]">{t(option.label)}</span>
                  {selected ? <Check className="mt-0.5 h-3.5 w-3.5 text-primary max-md:h-3 max-md:w-3 max-md:shrink-0" /> : null}
                </div>
                {option.hint ? (
                  <p className="line-clamp-2 text-[10px] leading-tight text-muted-foreground max-md:hidden">
                    {t(option.hint)}
                  </p>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BathroomMoodPreview({ value }: { value: BathroomConfig }) {
  const t = useT();
  const wallOption = findVisualOption(TILE_EFFECTS, value.piastrelle_parete.effetto);
  const floorOption = findVisualOption(TILE_EFFECTS, value.pavimento.effetto);
  const vanityTop = findVisualOption(VANITY_TOP_OPTIONS, value.vanity.piano);
  const faucetFinish = findVisualOption(FAUCET_FINISH_OPTIONS, value.rubinetteria.finitura);
  const sanitaryColor = findVisualOption(SANITARY_COLOR_OPTIONS, value.sanitari.colore);
  const wallPaint = value.parete.colore_hex || "#F5F5F0";

  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-background">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 bg-muted/30 px-4 py-3">
        <div>
          <p className="text-sm font-semibold">{t("Anteprima look bagno")}</p>
          <p className="text-xs text-muted-foreground">
            {t("Visuale rapida dei materiali scelti. Il render finale manterra stanza, taglio foto e proporzioni originali.")}
          </p>
        </div>
        <div className="rounded-full bg-cyan-500/10 px-3 py-1 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
          {t("Stesso bagno, look nuovo")}
        </div>
      </div>

      <div className="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-white shadow-sm">
          <div className="relative aspect-[16/10]">
            <div className="absolute inset-x-0 top-0 h-[64%]" style={value.sostituzione.piastrelle_parete ? wallOption.previewStyle : solidStyle(wallPaint)} />
            <div className="absolute inset-x-0 bottom-0 h-[36%]" style={value.sostituzione.pavimento ? floorOption.previewStyle : cementStyle("#b6b6b3", "rgba(100,100,96,0.16)")} />
            <div className="absolute left-1/2 top-[15%] h-[49%] w-px bg-black/10" />
            <div className="absolute left-[9%] top-[20%] h-[17%] w-[16%] rounded-lg border border-white/70 bg-white/75 shadow-sm" />
            <div className="absolute left-[11%] top-[23%] h-[11%] w-[12%] rounded-sm bg-white/90 shadow-inner" />

            <div className="absolute bottom-[17%] left-[11%] h-[24%] w-[30%] rounded-t-2xl border border-black/5 shadow-lg" style={value.sostituzione.mobile_bagno ? solidStyle(value.vanity.colore || "#ffffff") : solidStyle("#ede7df")}>
              <div className="absolute inset-x-[8%] top-0 h-[26%] rounded-t-[14px]" style={value.sostituzione.mobile_bagno ? vanityTop.previewStyle : marbleStyle("#efefef", "rgba(130,130,130,0.18)", "rgba(190,190,190,0.15)")} />
              <div className="absolute left-[30%] top-[8%] h-[18%] w-[40%] rounded-[999px] border border-black/10 bg-white/90" />
              <div className="absolute left-[17%] top-[44%] h-[4%] w-[66%] rounded-full bg-black/8" />
            </div>

            <div className="absolute bottom-[22%] right-[14%] h-[30%] w-[18%] rounded-t-[32px] border border-black/8 shadow-md" style={value.sostituzione.sanitari ? sanitaryColor.previewStyle : solidStyle("#fbfbfa")} />
            <div className="absolute bottom-[22%] right-[34%] h-[26%] w-[14%] rounded-t-[18px] border border-black/8 shadow-sm" style={value.sostituzione.sanitari ? sanitaryColor.previewStyle : solidStyle("#fbfbfa")} />
            {value.sostituzione.sanitari && value.sanitari.azione_wc === "sostituisci" && (value.sanitari.tipo_wc === "sospeso" || value.sanitari.tipo_wc === "rimless_sospeso") ? (
              <div className="absolute bottom-[56%] right-[17%] h-[3.5%] w-[9%] rounded-[6px] border border-black/10 bg-white/90 shadow-sm" />
            ) : null}

            <div className="absolute right-[6%] top-[14%] h-[48%] w-[28%] rounded-[22px] border border-white/70 bg-white/10 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] backdrop-blur-[1px]" />
            <div className="absolute right-[31%] top-[16%] h-[44%] w-1 rounded-full" style={value.sostituzione.rubinetteria ? faucetFinish.previewStyle : finishStyle("#cfd5dc", "rgba(255,255,255,0.72)")} />
            <div className="absolute right-[32.5%] top-[15%] h-[4%] w-[7%] rounded-full" style={value.sostituzione.rubinetteria ? faucetFinish.previewStyle : finishStyle("#cfd5dc", "rgba(255,255,255,0.72)")} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Parete")}</p>
            <p className="text-sm font-semibold">{t(wallOption.label)}</p>
            <p className="text-[11px] text-muted-foreground">{wallOption.hint ? t(wallOption.hint) : null}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Pavimento")}</p>
            <p className="text-sm font-semibold">{t(floorOption.label)}</p>
            <p className="text-[11px] text-muted-foreground">{floorOption.hint ? t(floorOption.hint) : null}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Punti forti")}</p>
            <ul className="space-y-1 text-[11px] text-muted-foreground">
              <li>{t("- Il render deve mantenere lo stesso bagno e la stessa inquadratura.")}</li>
              <li>{t("- Le modifiche riguardano solo gli elementi che attivi qui sotto.")}</li>
              <li>{t("- Anche una foto verticale deve restare verticale nel risultato.")}</li>
              <li>{t("- Se scegli 120x240, il render deve leggere poche fughe e lastre davvero grandi.")}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BathroomConfigForm({ value, onChange, companyId }: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  const catalogCount=value.catalogo_reference_ids?.length??0
  const samples=collectBathroomReferenceImages(value as unknown as Record<string,unknown>).slice(0,Math.max(0,4-catalogCount))
  const update = (partial: Partial<BathroomConfig>) => onChange({ ...value, ...partial });
  /**
   * "Dal tuo catalogo" per una sezione. Scegliere un prodotto dal catalogo
   * accende da solo la sezione (se era spenta): chi sceglie il proprio
   * mobile vuole che il render lo sostituisca.
   */
  const catalogo = (categorie: string[], attiva?: () => Partial<BathroomConfig>) => (
    <CatalogReferencePicker
      companyId={companyId}
      verticale="bagno"
      categorie={categorie}
      selectedIds={value.catalogo_reference_ids ?? []}
      onChange={(ids) => {
        const aggiunta = ids.length > (value.catalogo_reference_ids ?? []).length;
        update({ catalogo_reference_ids: ids, ...(aggiunta && attiva ? attiva() : {}) });
      }}
    />
  );

  return (
    <div className="space-y-5 max-md:space-y-3">
      <QualitaRender value={value.qualita_render} onChange={(qualita_render) => onChange({ ...value, qualita_render })} />
      {/* Telefono: l'anteprima disegnata (e le sue note) resta al computer: la
          foto vera è sopra e il render arriva tra poco. */}
      {!isMobile && <BathroomMoodPreview value={value} />}
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer">Riferimenti previsti · {catalogCount} dal catalogo e fino a {samples.length} campioni</summary>
        <div className="mt-2 flex gap-2">{samples.map(x=><div key={x.filename} className="h-20 w-20 overflow-hidden rounded"><ReferenceThumb photo={x} alt={x.filename.replace(/-BN.webp$|.webp$/,"").replaceAll("-"," ")} /></div>)}</div>
        <p className="mt-2 text-xs text-muted-foreground">Le foto aziendali hanno la precedenza e possono sostituire i campioni della stessa categoria. Gli altri dettagli seguono la descrizione.</p>
      </details>

      <div>
        <Label className="mb-2 block text-sm font-semibold max-md:text-[13px]">{t("Tipo intervento")}</Label>
        <div className="grid gap-2 sm:grid-cols-2 max-sm:grid-cols-2">
          {INTERVENTO_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={cn(
                "rounded-xl border px-3 py-3 text-left transition-all max-md:px-2.5 max-md:py-2.5",
                value.tipo_intervento === opt.value
                  ? "border-primary bg-primary/5 shadow-sm"
                  : "border-slate-300 bg-white shadow-sm hover:border-primary/60 hover:shadow",
              )}
              onClick={() => update({ tipo_intervento: opt.value })}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold max-md:text-[13px] max-md:leading-tight">{t(opt.label)}</p>
                  <p className="mt-1 text-xs text-muted-foreground max-md:hidden">{t(opt.desc)}</p>
                </div>
                {value.tipo_intervento === opt.value ? (
                  <span className="rounded-full bg-primary/10 p-1 text-primary">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Telefono: sezioni chiuse, un elenco con gli interruttori; si apre quella che serve. */}
      <Accordion
        type="multiple"
        defaultValue={isMobile ? [] : ["piastrelle_parete", "pavimento"]}
        // Telefono: un elenco unico a righe (come le impostazioni del telefono)
        // invece di otto schede staccate.
        className="space-y-2 max-md:space-y-0 max-md:divide-y max-md:overflow-hidden max-md:rounded-xl max-md:border max-md:bg-card"
      >
        <AccordionItem value="piastrelle_parete" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.piastrelle_parete}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, piastrelle_parete: checked },
                  piastrelle_parete: { ...value.piastrelle_parete, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Piastrelle parete")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            {catalogo(["piastrella_parete"], () => ({ sostituzione: { ...value.sostituzione, piastrelle_parete: true }, piastrelle_parete: { ...value.piastrelle_parete, attivo: true } }))}
            <VisualOptionGrid
              label={t("Effetto")}
              helper={t("Tocca il materiale per vedere subito il mood")}
              options={TILE_EFFECTS}
              value={value.piastrelle_parete.effetto}
              onChange={(effect) =>
                update({ piastrelle_parete: { ...value.piastrelle_parete, effetto: effect } })
              }
            />
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Formato")}</Label>
              <Select
                value={value.piastrelle_parete.formato}
                onValueChange={(format) =>
                  update({ piastrelle_parete: { ...value.piastrelle_parete, formato: format } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TILE_FORMATS.map((format) => (
                    <SelectItem key={format.value} value={format.value}>{t(format.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[11px] text-muted-foreground max-md:hidden">
                {t("120x240 significa lastra reale alta circa 2,4 m: poche fughe, niente griglia 60x60 o piastrelle piccole.")}
              </p>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Posa")}</Label>
              <Select
                value={value.piastrelle_parete.posa}
                onValueChange={(posa) =>
                  update({ piastrelle_parete: { ...value.piastrelle_parete, posa } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {POSA_OPTIONS.map((posa) => (
                    <SelectItem key={posa.value} value={posa.value}>{t(posa.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Colore fuga")}</Label>
              <Input
                value={value.piastrelle_parete.fuga_colore}
                onChange={(event) =>
                  update({ piastrelle_parete: { ...value.piastrelle_parete, fuga_colore: event.target.value } })
                }
                placeholder={t("es. grigio chiaro")}
              />
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Altezza rivestimento")}</Label>
              <Select
                value={value.piastrelle_parete.altezza_rivestimento || "fino al soffitto"}
                onValueChange={(height) =>
                  update({ piastrelle_parete: { ...value.piastrelle_parete, altezza_rivestimento: height } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="120cm">120 cm</SelectItem>
                  <SelectItem value="150cm">150 cm</SelectItem>
                  <SelectItem value="200cm">200 cm</SelectItem>
                  <SelectItem value="fino al soffitto">{t("Fino al soffitto")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="pavimento" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.pavimento}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, pavimento: checked },
                  pavimento: { ...value.pavimento, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Pavimento")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            {catalogo(["pavimento"], () => ({ sostituzione: { ...value.sostituzione, pavimento: true }, pavimento: { ...value.pavimento, attivo: true } }))}
            <VisualOptionGrid
              label={t("Effetto")}
              helper={t("Così capisci subito il carattere del nuovo pavimento")}
              options={TILE_EFFECTS}
              value={value.pavimento.effetto}
              onChange={(effect) =>
                update({ pavimento: { ...value.pavimento, effetto: effect } })
              }
            />
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Formato")}</Label>
              <Select
                value={value.pavimento.formato}
                onValueChange={(format) =>
                  update({ pavimento: { ...value.pavimento, formato: format } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TILE_FORMATS.map((format) => (
                    <SelectItem key={format.value} value={format.value}>{t(format.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[11px] text-muted-foreground max-md:hidden">
                {t("Su pavimento il formato scelto deve restare leggibile: grande formato = giunti radi, campi ampi e scala coerente.")}
              </p>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Posa")}</Label>
              <Select
                value={value.pavimento.posa}
                onValueChange={(posa) =>
                  update({ pavimento: { ...value.pavimento, posa } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {POSA_OPTIONS.map((posa) => (
                    <SelectItem key={posa.value} value={posa.value}>{t(posa.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Colore fuga")}</Label>
              <Input
                value={value.pavimento.fuga_colore}
                onChange={(event) =>
                  update({ pavimento: { ...value.pavimento, fuga_colore: event.target.value } })
                }
                placeholder={t("es. grigio")}
              />
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="doccia" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.doccia}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, doccia: checked },
                  doccia: { ...value.doccia, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Doccia")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            {catalogo(["box_doccia", "piatto_doccia", "soffione"], () => ({ sostituzione: { ...value.sostituzione, doccia: true }, doccia: { ...value.doccia, attivo: true } }))}
            <VisualOptionGrid
              label={t("Tipo")}
              options={SHOWER_TYPE_OPTIONS}
              value={value.doccia.tipo}
              fotoIntera
              onChange={(type) =>
                update({ doccia: { ...value.doccia, tipo: type as BathroomConfig["doccia"]["tipo"] } })
              }
            />
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Vetro box")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={SHOWER_GLASS_PHOTOS[value.doccia.box_vetro]} alt={t("Vetro del box doccia")} />
                <Select
                  value={value.doccia.box_vetro}
                  onValueChange={(glass) =>
                    update({ doccia: { ...value.doccia, box_vetro: glass as BathroomConfig["doccia"]["box_vetro"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="trasparente">{t("Trasparente")}</SelectItem>
                    <SelectItem value="satinato">{t("Satinato")}</SelectItem>
                    <SelectItem value="fume">{t("Fume")}</SelectItem>
                    <SelectItem value="serigrafato">{t("Serigrafato")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Piatto doccia")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={SHOWER_TRAY_PHOTOS[value.doccia.piatto]} alt={t("Piatto doccia")} />
                <Select
                  value={value.doccia.piatto}
                  onValueChange={(tray) =>
                    update({ doccia: { ...value.doccia, piatto: tray as BathroomConfig["doccia"]["piatto"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="filo_pavimento">{t("Filo pavimento")}</SelectItem>
                    <SelectItem value="rialzato_3cm">{t("Rialzato 3 cm")}</SelectItem>
                    <SelectItem value="rialzato_5cm">{t("Rialzato 5 cm")}</SelectItem>
                    <SelectItem value="pietra">{t("Pietra")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Profilo")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={SHOWER_PROFILE_PHOTOS[value.doccia.profilo]} alt={t("Profilo del box doccia")} />
                <Select
                  value={value.doccia.profilo}
                  onValueChange={(profile) =>
                    update({ doccia: { ...value.doccia, profilo: profile as BathroomConfig["doccia"]["profilo"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cromato">{t("Cromato")}</SelectItem>
                    <SelectItem value="nero_opaco">{t("Nero opaco")}</SelectItem>
                    <SelectItem value="oro_spazzolato">{t("Oro spazzolato")}</SelectItem>
                    <SelectItem value="senza_profilo">{t("Senza profilo")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Soffione")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={SHOWER_HEAD_PHOTOS[value.doccia.soffione]} alt={t("Soffione della doccia")} />
                <Select
                  value={value.doccia.soffione}
                  onValueChange={(showerhead) =>
                    update({ doccia: { ...value.doccia, soffione: showerhead as BathroomConfig["doccia"]["soffione"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="a_parete">{t("A parete")}</SelectItem>
                    <SelectItem value="pioggia_soffitto">{t("Pioggia soffitto")}</SelectItem>
                    <SelectItem value="colonna_completa">{t("Colonna completa")}</SelectItem>
                    <SelectItem value="combinato">{t("Combinato")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 max-md:gap-2">
              <div>
                <Label className="text-xs max-md:text-[11px]">{t("Nicchia nella parete")}</Label>
                <Select
                  value={value.doccia.nicchia ?? NON_INDICATA}
                  onValueChange={(niche) => update({ doccia: conScelta(value.doccia, "nicchia", niche) })}
                >
                  <SelectTrigger aria-label={t("Nicchia nella parete della doccia")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SHOWER_NICHE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs max-md:text-[11px]">{t("Scarico")}</Label>
                <Select
                  value={value.doccia.scarico ?? NON_INDICATA}
                  onValueChange={(drain) => update({ doccia: conScelta(value.doccia, "scarico", drain) })}
                >
                  <SelectTrigger aria-label={t("Scarico della doccia")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SHOWER_DRAIN_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="vasca" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.vasca}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, vasca: checked },
                  vasca: { ...value.vasca, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Vasca")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            {catalogo(["vasca"], () => ({ sostituzione: { ...value.sostituzione, vasca: true }, vasca: { ...value.vasca, attivo: true } }))}
            <VisualOptionGrid
              label={t("Tipo")}
              options={BATHTUB_TYPE_OPTIONS}
              value={value.vasca.tipo}
              fotoIntera
              onChange={(type) =>
                update({ vasca: { ...value.vasca, tipo: type as BathroomConfig["vasca"]["tipo"] } })
              }
            />
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Materiale")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={BATHTUB_MATERIAL_PHOTOS[value.vasca.materiale]} alt={t("Materiale della vasca")} />
                <Select
                  value={value.vasca.materiale}
                  onValueChange={(material) =>
                    update({ vasca: { ...value.vasca, materiale: material as BathroomConfig["vasca"]["materiale"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="acrilico_bianco">{t("Acrilico bianco")}</SelectItem>
                    <SelectItem value="solid_surface">{t("Solid surface")}</SelectItem>
                    <SelectItem value="ghisa_smaltata">{t("Ghisa smaltata")}</SelectItem>
                    <SelectItem value="pietra">{t("Pietra")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Rubinetteria vasca")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={BATHTUB_FAUCET_PHOTOS[value.vasca.rubinetteria_vasca]} alt={t("Rubinetteria della vasca")} />
                <Select
                  value={value.vasca.rubinetteria_vasca}
                  onValueChange={(tap) =>
                    update({ vasca: { ...value.vasca, rubinetteria_vasca: tap as BathroomConfig["vasca"]["rubinetteria_vasca"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="a_parete">{t("A parete")}</SelectItem>
                    <SelectItem value="a_pavimento">{t("A pavimento")}</SelectItem>
                    <SelectItem value="bordo_vasca">{t("Bordo vasca")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Dimensione vasca")}</Label>
              <Select
                value={value.vasca.dimensione_cm || "170x75"}
                onValueChange={(size) =>
                  update({ vasca: { ...value.vasca, dimensione_cm: size as BathroomConfig["vasca"]["dimensione_cm"] } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="150x70">150x70 cm - compatta reale</SelectItem>
                  <SelectItem value="160x75">160x75 cm - piccola ma adulta</SelectItem>
                  <SelectItem value="170x75">170x75 cm - standard</SelectItem>
                  <SelectItem value="180x80">180x80 cm - comfort</SelectItem>
                  <SelectItem value="190x90">190x90 cm - scenografica</SelectItem>
                </SelectContent>
              </Select>
              <p className="mt-1 text-[11px] text-muted-foreground max-md:hidden">
                {t("Questa scala viene forzata nel prompt: la vasca non deve diventare una vaschetta piccola o decorativa.")}
              </p>
            </div>
            {/* La parete sopravasca si monta solo su una vasca contro parete. */}
            {!FREESTANDING.includes(value.vasca.tipo) ? (
              <div>
                <Label className="text-xs max-md:text-[11px]">{t("Parete doccia sulla vasca")}</Label>
                <Select
                  value={value.vasca.parete_doccia ?? NON_INDICATA}
                  onValueChange={(screen) => update({ vasca: conScelta(value.vasca, "parete_doccia", screen) })}
                >
                  <SelectTrigger aria-label={t("Parete doccia sulla vasca")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BATH_SCREEN_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="mobile_bagno" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.mobile_bagno}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, mobile_bagno: checked },
                  vanity: { ...value.vanity, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Mobile bagno")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            {catalogo(["mobile_bagno", "lavabo", "specchio"], () => ({ sostituzione: { ...value.sostituzione, mobile_bagno: true }, vanity: { ...value.vanity, attivo: true } }))}
            <VisualOptionGrid
              label={t("Stile")}
              options={VANITY_STYLE_OPTIONS}
              value={value.vanity.stile}
              fotoIntera
              onChange={(style) =>
                update({ vanity: { ...value.vanity, stile: style as BathroomConfig["vanity"]["stile"] } })
              }
            />
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Colore mobile")}</Label>
              <Input
                value={value.vanity.colore}
                onChange={(event) =>
                  update({ vanity: { ...value.vanity, colore: event.target.value } })
                }
                placeholder={t("es. bianco opaco, rovere naturale")}
              />
            </div>
            <VisualOptionGrid
              label={t("Piano")}
              helper={t("Anteprima rapida del top del mobile bagno")}
              options={VANITY_TOP_OPTIONS}
              value={value.vanity.piano}
              onChange={(top) =>
                update({ vanity: { ...value.vanity, piano: top as BathroomConfig["vanity"]["piano"] } })
              }
            />
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Lavabo")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={BASIN_PHOTOS[value.vanity.lavabo]} alt={t("Lavabo")} />
                <Select
                  value={value.vanity.lavabo}
                  onValueChange={(basin) =>
                    update({ vanity: { ...value.vanity, lavabo: basin as BathroomConfig["vanity"]["lavabo"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="integrato">{t("Integrato")}</SelectItem>
                    <SelectItem value="appoggio_ovale">{t("Appoggio ovale")}</SelectItem>
                    <SelectItem value="appoggio_rettangolare">{t("Appoggio rettangolare")}</SelectItem>
                    <SelectItem value="semincasso">{t("Semincasso")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Larghezza (cm)")}</Label>
              <Select
                value={String(value.vanity.larghezza_cm)}
                onValueChange={(width) =>
                  update({ vanity: { ...value.vanity, larghezza_cm: Number(width) as BathroomConfig["vanity"]["larghezza_cm"] } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="60">60 cm</SelectItem>
                  <SelectItem value="80">80 cm</SelectItem>
                  <SelectItem value="100">100 cm</SelectItem>
                  <SelectItem value="120">120 cm</SelectItem>
                  <SelectItem value="140">140 cm</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Numero lavabi")}</Label>
              <Select
                value={String(value.vanity.numero_lavabi || 1)}
                onValueChange={(count) =>
                  update({ vanity: { ...value.vanity, numero_lavabi: Number(count) as 1 | 2 } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">{t("Singolo lavabo")}</SelectItem>
                  <SelectItem value="2">{t("Doppio lavabo")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Specchio")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={MIRROR_PHOTOS[value.vanity.specchio || "retroilluminato"]} alt={t("Specchio")} />
                <Select
                  value={value.vanity.specchio || "retroilluminato"}
                  onValueChange={(mirror) =>
                    update({ vanity: { ...value.vanity, specchio: mirror as NonNullable<BathroomConfig["vanity"]["specchio"]> } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MIRROR_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="sanitari" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.sanitari}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, sanitari: checked },
                  sanitari: { ...value.sanitari, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Sanitari")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            {catalogo(["wc", "bidet"], () => ({ sostituzione: { ...value.sostituzione, sanitari: true }, sanitari: { ...value.sanitari, attivo: true } }))}
            <div>
              <Label className="text-xs max-md:text-[11px]">WC</Label>
              <Select
                value={value.sanitari.azione_wc}
                onValueChange={(action) =>
                  update({ sanitari: { ...value.sanitari, azione_wc: action as BathroomConfig["sanitari"]["azione_wc"] } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mantieni">{t("Mantieni attuale")}</SelectItem>
                  <SelectItem value="sostituisci">{t("Sostituisci")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {value.sanitari.azione_wc === "sostituisci" ? (
              <>
                <VisualOptionGrid
                  label={t("Tipo WC")}
                  options={TOILET_TYPE_OPTIONS}
                  value={value.sanitari.tipo_wc}
                  fotoIntera
                  onChange={(type) =>
                    update({ sanitari: { ...value.sanitari, tipo_wc: type as BathroomConfig["sanitari"]["tipo_wc"] } })
                  }
                />
                {value.sanitari.tipo_wc === "sospeso" || value.sanitari.tipo_wc === "rimless_sospeso" ? (
                  <div className="space-y-3 rounded-xl border bg-muted/20 p-3">
                    <div>
                      <Label className="text-xs max-md:text-[11px]">{t("Piastra WC a parete")}</Label>
                      <div className="flex items-center gap-2">
                        <FotoDellaScelta photo={FLUSH_PLATE_PHOTOS[value.sanitari.piastra_wc || "rettangolare_sottile"]} alt={t("Placca del WC")} />
                        <Select
                          value={value.sanitari.piastra_wc || "rettangolare_sottile"}
                          onValueChange={(plate) =>
                            update({ sanitari: { ...value.sanitari, piastra_wc: plate as NonNullable<BathroomConfig["sanitari"]["piastra_wc"]> } })
                          }
                        >
                          <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {FLUSH_PLATE_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <VisualOptionGrid
                      label={t("Colore piastra")}
                      helper={t("La piastra deve comparire sulla parete sopra il WC sospeso")}
                      options={FLUSH_PLATE_COLOR_OPTIONS}
                      value={value.sanitari.piastra_wc_colore || "nero_opaco"}
                      onChange={(color) =>
                        update({ sanitari: { ...value.sanitari, piastra_wc_colore: color as NonNullable<BathroomConfig["sanitari"]["piastra_wc_colore"]> } })
                      }
                    />
                    <p className="text-[11px] text-muted-foreground max-md:hidden">
                      {t("Nei WC sospesi forziamo vaso sospeso senza piede a pavimento, cassetta da incasso invisibile e piastra a parete visibile.")}
                    </p>
                  </div>
                ) : null}
              </>
            ) : null}
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Bidet")}</Label>
              <Select
                value={value.sanitari.azione_bidet}
                onValueChange={(action) =>
                  update({ sanitari: { ...value.sanitari, azione_bidet: action as BathroomConfig["sanitari"]["azione_bidet"] } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mantieni">{t("Mantieni attuale")}</SelectItem>
                  <SelectItem value="sostituisci">{t("Sostituisci")}</SelectItem>
                  <SelectItem value="aggiungi">{t("Aggiungi (non c'è)")}</SelectItem>
                  <SelectItem value="rimuovi">{t("Rimuovi")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {value.sanitari.azione_bidet === "sostituisci" || value.sanitari.azione_bidet === "aggiungi" ? (
              <div>
                <Label className="text-xs max-md:text-[11px]">{t("Tipo bidet")}</Label>
                <div className="flex items-center gap-2">
                  <FotoDellaScelta photo={BIDET_PHOTOS[value.sanitari.tipo_bidet || "sospeso"]} alt={t("Bidet")} />
                  <Select
                    value={value.sanitari.tipo_bidet || "sospeso"}
                    onValueChange={(type) =>
                      update({ sanitari: { ...value.sanitari, tipo_bidet: type as "sospeso" | "a_terra" } })
                    }
                  >
                    <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sospeso">{t("Sospeso")}</SelectItem>
                      <SelectItem value="a_terra">{t("A terra")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : null}
            <VisualOptionGrid
              label={t("Colore sanitari")}
              options={SANITARY_COLOR_OPTIONS}
              value={value.sanitari.colore}
              fotoIntera
              onChange={(color) =>
                update({ sanitari: { ...value.sanitari, colore: color as BathroomConfig["sanitari"]["colore"] } })
              }
            />
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="rubinetteria" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.rubinetteria}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, rubinetteria: checked },
                  rubinetteria: { ...value.rubinetteria, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Rubinetteria")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            {catalogo(["rubinetteria"], () => ({ sostituzione: { ...value.sostituzione, rubinetteria: true }, rubinetteria: { ...value.rubinetteria, attivo: true } }))}
            <VisualOptionGrid
              label={t("Finitura")}
              helper={t("Così la rubinetteria resta coerente in tutto il bagno")}
              options={FAUCET_FINISH_OPTIONS}
              value={value.rubinetteria.finitura}
              fotoIntera
              onChange={(finish) =>
                update({ rubinetteria: { ...value.rubinetteria, finitura: finish as BathroomConfig["rubinetteria"]["finitura"] } })
              }
            />
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Stile")}</Label>
              <div className="flex items-center gap-2">
                <FotoDellaScelta photo={FAUCET_STYLE_PHOTOS[value.rubinetteria.stile]} alt={t("Stile dei rubinetti")} />
                <Select
                  value={value.rubinetteria.stile}
                  onValueChange={(style) =>
                    update({ rubinetteria: { ...value.rubinetteria, stile: style as BathroomConfig["rubinetteria"]["stile"] } })
                  }
                >
                  <SelectTrigger className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="quadro_moderno">{t("Quadro moderno")}</SelectItem>
                    <SelectItem value="tondo_classico">{t("Tondo classico")}</SelectItem>
                    <SelectItem value="industrial">{t("Industrial")}</SelectItem>
                    <SelectItem value="vintage_crosshead">{t("Vintage crosshead")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="termoarredo" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              aria-label={t("Cambia il termoarredo")}
              checked={value.sostituzione.termoarredo === true}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, termoarredo: checked },
                  termoarredo: { ...(value.termoarredo ?? DEFAULT_TERMOARREDO), attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Termoarredo")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Cosa fare")}</Label>
              <Select
                value={(value.termoarredo ?? DEFAULT_TERMOARREDO).azione}
                onValueChange={(action) =>
                  update({ termoarredo: { ...(value.termoarredo ?? { ...DEFAULT_TERMOARREDO, attivo: false }), azione: action as NonNullable<BathroomConfig["termoarredo"]>["azione"] } })
                }
              >
                <SelectTrigger aria-label={t("Cosa fare col termoarredo")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TOWEL_WARMER_ACTION_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(value.termoarredo ?? DEFAULT_TERMOARREDO).azione !== "rimuovi" ? (
              <>
                <div>
                  <Label className="text-xs max-md:text-[11px]">{t("Modello")}</Label>
                  <Select
                    value={(value.termoarredo ?? DEFAULT_TERMOARREDO).tipo}
                    onValueChange={(type) =>
                      update({ termoarredo: { ...(value.termoarredo ?? { ...DEFAULT_TERMOARREDO, attivo: false }), tipo: type as NonNullable<BathroomConfig["termoarredo"]>["tipo"] } })
                    }
                  >
                    <SelectTrigger aria-label={t("Modello del termoarredo")}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TOWEL_WARMER_TYPE_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <VisualOptionGrid
                  label={t("Finitura")}
                  options={TOWEL_WARMER_FINISH_OPTIONS}
                  value={(value.termoarredo ?? DEFAULT_TERMOARREDO).finitura}
                  onChange={(finish) =>
                    update({ termoarredo: { ...(value.termoarredo ?? { ...DEFAULT_TERMOARREDO, attivo: false }), finitura: finish as NonNullable<BathroomConfig["termoarredo"]>["finitura"] } })
                  }
                />
              </>
            ) : null}
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="illuminazione" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              aria-label={t("Cambia l'illuminazione")}
              checked={value.sostituzione.illuminazione}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, illuminazione: checked },
                  ...(checked && !value.illuminazione_tipo?.trim() ? { illuminazione_tipo: DEFAULT_ILLUMINAZIONE_TIPO } : {}),
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Illuminazione")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Luci nuove")}</Label>
              <Select
                value={LIGHTING_OPTIONS.some((option) => option.value === value.illuminazione_tipo) ? value.illuminazione_tipo : ""}
                onValueChange={(lighting) => update({ illuminazione_tipo: lighting })}
              >
                <SelectTrigger aria-label={t("Tipo di luci nuove")}><SelectValue placeholder={t("Scegli il tipo di luci")} /></SelectTrigger>
                <SelectContent>
                  {LIGHTING_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{t(option.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[11px] text-muted-foreground max-md:hidden">
                {t("Il soffitto resta com'è: si aggiungono solo le luci scelte. Lo specchio retroilluminato si sceglie nel mobile.")}
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="parete_colore" className="rounded-xl border px-3 max-md:rounded-none max-md:border-0">
          <div className="flex items-center gap-2 py-2.5 max-md:gap-3 max-md:py-1.5 max-md:[&>h3]:flex-1">
            <Switch
              checked={value.sostituzione.parete_colore}
              onCheckedChange={(checked) =>
                update({
                  sostituzione: { ...value.sostituzione, parete_colore: checked },
                  parete: { ...value.parete, attivo: checked },
                })
              }
            />
            <AccordionTrigger className="flex-1 py-0 text-sm max-md:text-[13px]">
              <span>{t("Pareti non piastrellate")}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="space-y-3 pb-4">
            <div>
              <Label className="text-xs max-md:text-[11px]">{t("Azione")}</Label>
              <Select
                value={value.parete.azione}
                onValueChange={(action) =>
                  update({ parete: { ...value.parete, azione: action as BathroomConfig["parete"]["azione"] } })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mantieni">{t("Mantieni")}</SelectItem>
                  <SelectItem value="tinta_unita">{t("Tinta unita")}</SelectItem>
                  <SelectItem value="lastra_decorativa">{t("Lastra decorativa")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {value.parete.azione === "tinta_unita" || value.parete.azione === "lastra_decorativa" ? (
              <>
                <div>
                  <Label className="text-xs max-md:text-[11px]">{t("Preset colore rapidi")}</Label>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 max-sm:grid-cols-3 max-sm:gap-1.5">
                    {QUICK_PAINT_PRESETS.map((preset) => {
                      const selected = (value.parete.colore_hex || "#F5F5F0").toLowerCase() === preset.value.toLowerCase();
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          className={cn(
                            "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-all",
                            selected ? "border-primary bg-primary/5" : "border-slate-300 bg-white shadow-sm hover:border-primary/60 hover:shadow",
                          )}
                          onClick={() => update({ parete: { ...value.parete, colore_hex: preset.value } })}
                        >
                          <span className="h-6 w-6 rounded-full border border-black/10 max-md:h-5 max-md:w-5 max-md:shrink-0" style={{ backgroundColor: preset.value }} />
                          <span className="text-xs font-medium max-md:text-[11px] max-md:leading-tight">{t(preset.label)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <Label className="text-xs max-md:text-[11px]">{t("Colore")}</Label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={value.parete.colore_hex || "#F5F5F0"}
                      onChange={(event) =>
                        update({ parete: { ...value.parete, colore_hex: event.target.value } })
                      }
                      className="h-10 w-10 cursor-pointer rounded border"
                    />
                    <Input
                      value={value.parete.colore_hex || "#F5F5F0"}
                      onChange={(event) =>
                        update({ parete: { ...value.parete, colore_hex: event.target.value } })
                      }
                      className="flex-1"
                      placeholder="#F5F5F0"
                    />
                  </div>
                </div>
              </>
            ) : null}
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <div>
        <Label className="text-xs font-semibold max-md:text-[13px]">{t("Note libere")}</Label>
        <Textarea
          value={value.note_libere || ""}
          onChange={(event) => update({ note_libere: event.target.value })}
          placeholder={isMobile
            ? t("Es. molto luminoso, stile hotel, niente decorazioni…")
            : t("Indicazioni aggiuntive per l'AI, ad esempio: 'mantieni il bagno molto luminoso', 'stile hotel di lusso ma realistico', 'niente elementi decorativi extra'.")}
          rows={4}
          // Telefono: segnaposto a 13px come il resto del testo.
          className="mt-1 max-md:min-h-[88px] max-md:placeholder:text-[13px]"
        />
      </div>

      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-100 max-md:hidden">
        <p className="font-semibold">{t("Come ragiona il render")}</p>
        <p className="mt-1 text-emerald-900/80 dark:text-emerald-100/80">
          {t("Se scegli una doccia walk-in, il sistema forza una vera walk-in aperta. Se selezioni una vasca al posto della doccia, la doccia esistente viene rimossa. Se cambi solo una superficie, il resto deve rimanere coerente con il bagno originale.")}
        </p>
      </div>
    </div>
  );
}
