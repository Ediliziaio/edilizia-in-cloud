/** Le opzioni delle persiane: le usano il modulo delle scelte e il riepilogo. */
import { ArrowDownUp, Blinds, BookOpen, DoorClosed, Frame, Grid3X3, Paintbrush, PanelLeftClose, PlusCircle, Replace, ShieldCheck, SunDim, Trash2 } from "lucide-react";
import type { MaterialePersiana, StatoApertura, TipoOperazione, TipoPersiana } from "@/modules/render-persiane/lib/types";

export const OPERAZIONI: { value: TipoOperazione; label: string; desc: string; icon: typeof Replace }[] = [
  { value: "sostituisci", label: "Sostituisci", desc: "Cambia il sistema oscurante mantenendo la stessa facciata", icon: Replace },
  { value: "cambia_colore", label: "Cambia colore", desc: "Mantieni geometria e ferramenta, cambia solo finitura", icon: Paintbrush },
  { value: "aggiungi", label: "Aggiungi", desc: "Installa nuove persiane dove oggi non ci sono", icon: PlusCircle },
  { value: "rimuovi", label: "Rimuovi", desc: "Elimina persiane e accessori con ripristino credibile", icon: Trash2 },
];

export const TIPI_PERSIANA: { value: TipoPersiana; label: string; icon: typeof PanelLeftClose; desc: string }[] = [
  { value: "veneziana_classica", label: "Veneziana classica", icon: PanelLeftClose, desc: "Lamelle tradizionali e look residenziale classico" },
  { value: "veneziana_esterna", label: "Veneziana esterna", icon: Blinds, desc: "Sistema più tecnico con guide e linguaggio contemporaneo" },
  { value: "scuro_pieno", label: "Scuro pieno", icon: DoorClosed, desc: "Pannello pieno senza lamelle" },
  { value: "scuro_cornice", label: "Scuro a cornice", icon: Frame, desc: "Pannellatura più classica e decorativa" },
  { value: "gelosia", label: "Gelosia", icon: Grid3X3, desc: "Lamelle fisse per privacy e ventilazione" },
  { value: "avvolgibile_esterno", label: "Avvolgibile", icon: ArrowDownUp, desc: "Tapparella con guide e logica da avvolgibile reale" },
  { value: "a_libro", label: "A libro", icon: BookOpen, desc: "Pannelli pieghevoli con impacchettamento visibile" },
  { value: "griglia_sicurezza", label: "Griglia sicurezza", icon: ShieldCheck, desc: "Sistema metallico protettivo vero, non decorativo" },
  { value: "brise_soleil", label: "Brise-soleil", icon: SunDim, desc: "Schermatura architettonica contemporanea" },
];

export const MATERIALI: { value: MaterialePersiana; label: string; desc: string }[] = [
  { value: "legno_naturale", label: "Legno naturale", desc: "Più caldo e materico" },
  { value: "legno_composito", label: "Legno composito", desc: "Aspetto regolare e meno manutenzione" },
  { value: "alluminio", label: "Alluminio", desc: "Profili netti e resa tecnica" },
  { value: "pvc", label: "PVC", desc: "Superficie uniforme e pulita" },
  { value: "acciaio", label: "Acciaio", desc: "Più robusto e strutturale" },
  { value: "fibra_vetro", label: "Fibra di vetro", desc: "Tecnico e stabile all'esterno" },
];

export const EFFETTI_LEGNO = [
  { value: "rovere_chiaro", label: "Rovere chiaro", swatch: "linear-gradient(135deg, #d6bc95, #b08c62)" },
  { value: "rovere_scuro", label: "Rovere scuro", swatch: "linear-gradient(135deg, #7e6043, #4b3524)" },
  { value: "noce_nazionale", label: "Noce nazionale", swatch: "linear-gradient(135deg, #9f7652, #65422d)" },
  { value: "castagno", label: "Castagno", swatch: "linear-gradient(135deg, #a07249, #6b492f)" },
  { value: "douglas", label: "Douglas", swatch: "linear-gradient(135deg, #b88756, #7b5536)" },
];

export const STATI_APERTURA: { value: StatoApertura; label: string; desc: string }[] = [
  { value: "chiuso", label: "Chiuso", desc: "Sistema raccolto in posizione chiusa" },
  { value: "socchiuso", label: "Socchiuso", desc: "Piccolo angolo di apertura" },
  { value: "aperto_45", label: "Aperto 45°", desc: "Apertura intermedia leggibile" },
  { value: "aperto_90", label: "Aperto 90°", desc: "Aperto completamente verso la parete" },
  { value: "anta_singola_aperta", label: "Anta singola aperta", desc: "Configurazione asimmetrica" },
];

// Tapparella e veneziana esterna non hanno ante: le stesse chiavi, lette dal
// motore come posizione del telo (vedi describeOpeningState).
export const STATI_TELO: { value: StatoApertura; label: string; desc: string }[] = [
  { value: "chiuso", label: "Abbassata", desc: "Telo giù fino al davanzale" },
  { value: "socchiuso", label: "Socchiusa", desc: "Giù, con le stecche appena aperte" },
  { value: "aperto_45", label: "A metà", desc: "Telo alzato a metà finestra" },
  { value: "aperto_90", label: "Alzata", desc: "Telo tutto nel cassonetto" },
];
