/** Le scelte della facciata: le leggono il modulo e il riepilogo, così dicono le stesse parole. */
import type {
  ConfigurazioneFacciata,
  MaterialeDavanzale,
  MaterialeGronde,
  MaterialeZoccolatura,
  TipoInterventoFacciata,
} from "@/modules/render-facciata/lib/types";

export const INTERVENTION_OPTIONS: { value: TipoInterventoFacciata; label: string; desc: string }[] = [
  { value: "tinteggiatura", label: "Solo tinteggiatura", desc: "Cambiamo colore e finitura superficiale senza inventare nuovi rilievi." },
  { value: "cappotto", label: "Cappotto termico", desc: "Aggiorniamo spessore facciata, imbotti, davanzali e raccordi." },
  { value: "rivestimento", label: "Rivestimento", desc: "Introduciamo materiali di facciata su zone mirate con transizioni pulite." },
  { value: "misto", label: "Intervento misto", desc: "Coordiniamo più strati: intonaco, rivestimento e dettagli." },
  { value: "rifacimento_totale", label: "Rifacimento totale", desc: "Intervento architettonico completo ma fedele all’edificio esistente." },
];

export const FINISH_OPTIONS: Array<{ value: ConfigurazioneFacciata["intonaco"]["finitura"]; label: string; desc: string }> = [
  { value: "liscio", label: "Liscio", desc: "Piano e pulito" },
  { value: "graffiato_fine", label: "Graffiato fine", desc: "Texture sottile" },
  { value: "graffiato_medio", label: "Graffiato medio", desc: "Texture più leggibile" },
  { value: "rasato", label: "Rasato", desc: "Extra smooth contemporaneo" },
  { value: "bucciato", label: "Bucciato", desc: "Pelle d’arancia uniforme" },
  { value: "strutturato_grosso", label: "Strutturato grosso", desc: "Granulometria marcata" },
  { value: "rustico", label: "Rustico", desc: "Materico tradizionale" },
  { value: "veneziana", label: "Veneziana", desc: "Lucidata e profonda" },
  { value: "bugnato", label: "Bugnato", desc: "Rilievo geometrico" },
];

export const PAINT_ZONES = [
  { value: "tutta", label: "Tutta la facciata" },
  { value: "piano_terra", label: "Solo piano terra" },
  { value: "piani_superiori", label: "Solo piani superiori" },
  { value: "zoccolatura", label: "Solo zoccolatura" },
  { value: "fasce_orizzontali", label: "Fasce orizzontali" },
] satisfies Array<{ value: ConfigurazioneFacciata["intonaco"]["zona"]; label: string }>;

export const CLADDING_OPTIONS: Array<{ value: ConfigurazioneFacciata["rivestimento"]["tipo"]; label: string; desc: string }> = [
  { value: "pietra_serena", label: "Pietra Serena", desc: "Grey stone classico" },
  { value: "travertino", label: "Travertino", desc: "Caldo, nobile" },
  { value: "arenaria_beige", label: "Arenaria beige", desc: "Beige naturale" },
  { value: "luserna", label: "Luserna", desc: "Gneiss materico" },
  { value: "marmo_bianco", label: "Marmo bianco", desc: "Pietra chiara premium" },
  { value: "porfido", label: "Porfido", desc: "Texture vulcanica" },
  { value: "splitface_grigio", label: "Splitface grigio", desc: "Rilievo forte" },
  { value: "pietra_rustica", label: "Pietra rustica", desc: "Taglio irregolare" },
  { value: "cotto_rosso", label: "Cotto rosso", desc: "Caldo mediterraneo" },
  { value: "clinker_rosso", label: "Clinker rosso", desc: "Masonry precisa" },
  { value: "clinker_grigio", label: "Clinker grigio", desc: "Look contemporaneo" },
  { value: "clinker_beige", label: "Clinker beige", desc: "Neutro elegante" },
  { value: "cotto_mattone", label: "Cotto mattone", desc: "Mattone caldo" },
  { value: "laterizio_bianco", label: "Laterizio bianco", desc: "Chiaro architettonico" },
];

export const CLADDING_ZONES = [
  { value: "tutta", label: "Tutta la facciata" },
  { value: "piano_terra", label: "Solo piano terra" },
  { value: "piani_superiori", label: "Solo piani superiori" },
  { value: "zoccolatura", label: "Solo zoccolatura" },
  { value: "cantonali", label: "Cantonali" },
  { value: "marcapiano", label: "Fasce marcapiano" },
] satisfies Array<{ value: ConfigurazioneFacciata["rivestimento"]["zona"]; label: string }>;

export const CLADDING_PATTERNS = [
  { value: "corsi_regolari", label: "Corsi regolari" },
  { value: "corsi_sfalsati", label: "Corsi sfalsati" },
  { value: "listelli_orizzontali", label: "Listelli orizzontali" },
  { value: "opus_incertum", label: "Opus incertum" },
] satisfies Array<{ value: NonNullable<ConfigurazioneFacciata["rivestimento"]["posa"]>; label: string }>;

// Stesse chiavi di GUTTER_MATERIAL_DESCRIPTIONS (prompt) e delle foto di gronde del tetto.
export const GUTTER_MATERIALS: Array<{ value: MaterialeGronde; label: string }> = [
  { value: "alluminio", label: "Alluminio preverniciato" },
  { value: "rame", label: "Rame" },
  { value: "zinco_titanio", label: "Zinco-titanio" },
  { value: "acciaio_zincato", label: "Acciaio zincato" },
  { value: "pvc", label: "PVC" },
];

export const SILL_MATERIALS: Array<{ value: MaterialeDavanzale; label: string }> = [
  { value: "pietra", label: "Pietra" },
  { value: "marmo", label: "Marmo" },
  { value: "alluminio", label: "Alluminio" },
];

export const BASE_COURSE_MATERIALS: Array<{ value: MaterialeZoccolatura; label: string }> = [
  { value: "intonaco", label: "Intonaco" },
  { value: "pietra", label: "Lastre di pietra" },
  { value: "ceramica", label: "Gres / ceramica" },
];

export const INSULATION_ZONES = [
  { value: "tutta", label: "Tutta la facciata" },
  { value: "piano_terra", label: "Solo piano terra" },
  { value: "piani_superiori", label: "Solo piani superiori" },
] satisfies Array<{ value: NonNullable<ConfigurazioneFacciata["cappotto"]["zona"]>; label: string }>;
