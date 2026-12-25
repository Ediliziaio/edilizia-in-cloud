/** Le opzioni del tetto: le usano il modulo delle scelte e il riepilogo. */
import type { FinituraMantoTetto, MaterialeGrondaia, MaterialeLattoneria, TargetFaldeTetto, TipoInterventoTetto, TipoManto } from "@/modules/render-tetto/lib/types";

interface MantoOption {
  value: TipoManto;
  label: string;
  desc: string;
  defaultColor: string;
}

export const MANTI: MantoOption[] = [
  { value: "tegole_coppi", label: "Coppi", desc: "Tegole tradizionali a coppo", defaultColor: "#b5651d" },
  { value: "tegole_marsigliesi", label: "Marsigliesi", desc: "Tegole con nervatura centrale", defaultColor: "#a0522d" },
  { value: "tegole_portoghesi", label: "Portoghesi", desc: "Profilo a S ondulato", defaultColor: "#8b4513" },
  { value: "tegole_piane", label: "Piane", desc: "Tegole piatte moderne", defaultColor: "#696969" },
  { value: "ardesia_naturale", label: "Ardesia naturale", desc: "Lastre di pietra naturale", defaultColor: "#2f4f4f" },
  { value: "ardesia_sintetica", label: "Ardesia sintetica", desc: "Fibrocemento effetto ardesia", defaultColor: "#3c3c3c" },
  { value: "lamiera_grecata", label: "Lamiera grecata", desc: "Profilo trapezoidale in metallo", defaultColor: "#708090" },
  { value: "lamiera_aggraffata", label: "Aggraffatura", desc: "Giunti verticali a standing seam", defaultColor: "#505050" },
  { value: "lamiera_zinco_titanio", label: "Zinco-titanio", desc: "Lega zinco con patina naturale", defaultColor: "#7a8b8b" },
  { value: "guaina_bituminosa", label: "Guaina bituminosa", desc: "Membrana impermeabile granigliata", defaultColor: "#3b3b3b" },
  { value: "guaina_tpo", label: "Guaina TPO", desc: "Membrana termoplastica bianca", defaultColor: "#e8e8e8" },
  { value: "tegole_fotovoltaiche", label: "Tegole solari", desc: "Tegole con celle fotovoltaiche", defaultColor: "#1a1a2e" },
];

export const FINITURE: { value: FinituraMantoTetto; label: string }[] = [
  { value: "opaco", label: "Opaco" },
  { value: "semi_lucido", label: "Semi-lucido" },
  { value: "lucido", label: "Lucido" },
];

export const MATERIALI_GRONDAIA: { value: MaterialeGrondaia; label: string }[] = [
  { value: "alluminio", label: "Alluminio" },
  { value: "rame", label: "Rame" },
  { value: "acciaio_zincato", label: "Acciaio zincato" },
  { value: "pvc", label: "PVC" },
  { value: "zinco_titanio", label: "Zinco-titanio" },
];

export const MATERIALI_LATTONERIA: { value: MaterialeLattoneria; label: string }[] = [
  { value: "alluminio", label: "Alluminio preverniciato" },
  { value: "rame", label: "Rame" },
  { value: "zinco_titanio", label: "Zinco-titanio" },
  { value: "acciaio_zincato", label: "Acciaio zincato" },
];

export const INTERVENTI_TETTO: { value: TipoInterventoTetto; label: string; desc: string }[] = [
  { value: "sostituzione_manto", label: "Sostituzione manto", desc: "Cambia tegole, coppi, lamiera o membrana mantenendo la geometria del tetto" },
  { value: "solo_colore", label: "Solo colore", desc: "Mantiene moduli, colmi e accessori: cambia solo finitura e colore" },
  { value: "lattonerie_accessori", label: "Solo accessori", desc: "Interviene su gronde, pluviali, lucernari o fotovoltaico senza rifare il manto" },
  { value: "sovracopertura_coibentata", label: "Sovracopertura", desc: "Aggiunge pacchetto isolato con spessori, bordi e lattonerie coerenti" },
  { value: "rifacimento_completo", label: "Rifacimento completo", desc: "Coordina manto, isolamento, lattonerie e accessori come unico intervento" },
];

export const TARGET_FALDE: { value: TargetFaldeTetto; label: string; desc: string }[] = [
  { value: "tutto_tetto", label: "Tutto il tetto", desc: "Applica l'intervento a tutte le falde visibili" },
  { value: "falda_principale", label: "Falda principale", desc: "Modifica solo la falda piu evidente nella foto" },
  { value: "falda_frontale", label: "Falda frontale", desc: "Interviene sulla falda rivolta verso la camera" },
  { value: "falda_laterale", label: "Falda laterale", desc: "Mantiene intatte le altre falde visibili" },
  { value: "zona_specifica", label: "Zona specifica", desc: "Usa le note per indicare esattamente la porzione" },
];
