import type { ConfigurazionePavimento, EffettoVisivoPavimento, EssenzaLegno, FinituraPavimento, PatternPosa, TipoPavimento } from "@/modules/render-pavimento/lib/types";

type TipoBattiscopa = NonNullable<NonNullable<ConfigurazionePavimento["battiscopa"]>["tipo"]>;

/**
 * Scelte del pavimento usate da due form: il render pavimento e il pavimento del render
 * stanza. Stesse chiavi, stessi nomi, stessi colori: le stesse foto nel motore.
 */
export const WOOD_ESSENCES: Array<{ value: EssenzaLegno; label: string; color: string }> = [
  { value: "rovere_naturale", label: "Rovere naturale", color: "#c49a63" },
  { value: "rovere_sbiancato", label: "Rovere sbiancato", color: "#d8cdbb" },
  { value: "rovere_miele", label: "Rovere miele", color: "#c88f45" },
  { value: "noce", label: "Noce", color: "#6d442b" },
  { value: "teak", label: "Teak", color: "#a66b34" },
  { value: "wenghe", label: "Wenge", color: "#2d2119" },
  { value: "frassino_bianco", label: "Frassino bianco", color: "#eadfc9" },
];

export const BATTISCOPA_TIPI: Array<{ value: TipoBattiscopa; label: string }> = [
  { value: "coordinato_pavimento", label: "Coordinato al pavimento" },
  { value: "bianco", label: "Bianco" },
  { value: "legno", label: "Legno" },
  { value: "alluminio", label: "Alluminio" },
];


export const FLOOR_TYPES: Array<{
  value: TipoPavimento;
  label: string;
  detail: string;
  effect: EffettoVisivoPavimento;
  preview: string;
  defaults: Partial<ConfigurazionePavimento>;
}> = [
  {
    value: "parquet_massello",
    label: "Parquet massello",
    detail: "legno vero",
    effect: "legno",
    preview: "linear-gradient(90deg,#8c6239 0 22%,#a87543 22% 45%,#7b512f 45% 70%,#b27a48 70%)",
    defaults: { effetto_visivo: "legno", essenza_legno: "rovere_naturale", pattern_posa: "spina_di_pesce", larghezza_listello_mm: 90, lunghezza_listello_mm: 600, fuga_larghezza_mm: 0, bisellatura: "microbisello" },
  },
  {
    value: "parquet_prefinito",
    label: "Parquet prefinito",
    detail: "engineered",
    effect: "legno",
    preview: "linear-gradient(90deg,#c89d65 0 25%,#b98750 25% 50%,#d6ae77 50% 75%,#a97345 75%)",
    defaults: { effetto_visivo: "legno", essenza_legno: "rovere_miele", pattern_posa: "a_correre", larghezza_listello_mm: 160, lunghezza_listello_mm: 1400, fuga_larghezza_mm: 0, bisellatura: "microbisello" },
  },
  {
    value: "laminato",
    label: "Laminato",
    detail: "decorativo",
    effect: "legno",
    preview: "repeating-linear-gradient(90deg,#c7ad82 0 44px,#bda06f 44px 88px)",
    defaults: { effetto_visivo: "legno", essenza_legno: "rovere_sbiancato", pattern_posa: "a_correre", larghezza_listello_mm: 190, lunghezza_listello_mm: 1285, fuga_larghezza_mm: 0, bisellatura: "bisello_v" },
  },
  {
    value: "gres_porcellanato",
    label: "Gres",
    detail: "rettificato",
    effect: "cemento",
    preview: "linear-gradient(135deg,#b9b8b2,#858780)",
    defaults: { effetto_visivo: "cemento", essenza_legno: undefined, colore_nome: "Gres cemento grigio chiaro", colore_hex: "#b0b0b0", pattern_posa: "rettilineo_dritto", formato_piastrella: "120x120", fuga_larghezza_mm: 2, fuga_colore: "tono_su_tono", scala_pattern: "grande_formato", bisellatura: "nessuna" },
  },
  {
    value: "ceramica",
    label: "Ceramica",
    detail: "smaltata",
    effect: "neutro",
    preview: "repeating-linear-gradient(90deg,#d8d0bf 0 42px,#f4f0e6 42px 45px)",
    defaults: { effetto_visivo: "neutro", essenza_legno: undefined, colore_nome: "Ceramica avorio", colore_hex: "#e8e0cf", pattern_posa: "rettilineo_dritto", formato_piastrella: "30x60", fuga_larghezza_mm: 3, fuga_colore: "grigio_chiaro", scala_pattern: "standard" },
  },
  {
    value: "marmo",
    label: "Marmo",
    detail: "venatura naturale",
    effect: "marmo",
    preview: "linear-gradient(135deg,#f4f0e7,#cbc4b8 42%,#ffffff 43%,#aaa295 47%,#ebe5dc)",
    defaults: { effetto_visivo: "marmo", essenza_legno: undefined, colore_nome: "Marmo bianco venato", colore_hex: "#ece8e1", pattern_posa: "rettilineo_dritto", formato_piastrella: "120x120", fuga_larghezza_mm: 1, fuga_colore: "tono_su_tono", scala_pattern: "maxi_lastre", finitura: "lucido" },
  },
  {
    value: "pietra_naturale",
    label: "Pietra",
    detail: "minerale",
    effect: "pietra",
    preview: "linear-gradient(135deg,#8b8172,#b4aa98,#736d62)",
    defaults: { effetto_visivo: "pietra", essenza_legno: undefined, colore_nome: "Pietra grigio beige", colore_hex: "#a39a8a", pattern_posa: "opus_romanum", formato_piastrella: "60x60", fuga_larghezza_mm: 4, fuga_colore: "beige", bisellatura: "bordo_irregolare" },
  },
  {
    value: "vinile_lvt",
    label: "LVT/SPC",
    detail: "sottile",
    effect: "legno",
    preview: "repeating-linear-gradient(90deg,#9a7b5a 0 60px,#ad8b66 60px 120px)",
    defaults: { effetto_visivo: "legno", essenza_legno: "noce", pattern_posa: "a_correre", larghezza_listello_mm: 180, lunghezza_listello_mm: 1220, fuga_larghezza_mm: 0, bisellatura: "microbisello" },
  },
  {
    value: "cotto",
    label: "Cotto",
    detail: "artigianale",
    effect: "cotto",
    preview: "repeating-linear-gradient(90deg,#b85a35 0 38px,#cf7347 38px 76px,#9c472d 76px 114px)",
    defaults: { effetto_visivo: "cotto", essenza_legno: undefined, colore_nome: "Cotto naturale", colore_hex: "#b85a35", pattern_posa: "a_correre", formato_piastrella: "20x20", fuga_larghezza_mm: 6, fuga_colore: "beige", bisellatura: "bordo_irregolare", variazione_tono: "marcata" },
  },
  {
    value: "cemento_resina",
    label: "Cemento / resina",
    detail: "continuo",
    effect: "resina",
    preview: "radial-gradient(circle at 30% 20%,#aaa 0,#8e8e8a 30%,#747772 70%)",
    defaults: { effetto_visivo: "resina", essenza_legno: undefined, colore_nome: "Grigio cemento", colore_hex: "#8e8e8a", pattern_posa: "rettilineo_dritto", fuga_larghezza_mm: 0, scala_pattern: "standard", bisellatura: "nessuna", variazione_tono: "leggera" },
  },
  {
    value: "resina_continua",
    label: "Resina continua",
    detail: "senza fughe",
    effect: "resina",
    preview: "linear-gradient(135deg,#c5c0b4,#a9a397,#d2ccc0)",
    defaults: { effetto_visivo: "resina", essenza_legno: undefined, colore_nome: "Resina grigio caldo", colore_hex: "#c5c0b4", pattern_posa: "rettilineo_dritto", fuga_larghezza_mm: 0, bisellatura: "nessuna", variazione_tono: "uniforme" },
  },
  {
    value: "microcemento",
    label: "Microcemento",
    detail: "spatolato",
    effect: "cemento",
    preview: "radial-gradient(circle at 70% 30%,#bbb7ad,#8d8b83 48%,#ada89e)",
    defaults: { effetto_visivo: "cemento", essenza_legno: undefined, colore_nome: "Microcemento grigio caldo", colore_hex: "#ada89e", pattern_posa: "rettilineo_dritto", fuga_larghezza_mm: 0, bisellatura: "nessuna", variazione_tono: "leggera" },
  },
  {
    value: "moquette",
    label: "Moquette",
    detail: "tessile",
    effect: "tessile",
    preview: "repeating-linear-gradient(90deg,#6f6256 0 2px,#76695c 2px 4px)",
    defaults: { effetto_visivo: "tessile", essenza_legno: undefined, colore_nome: "Moquette grigio talpa", colore_hex: "#6f6256", pattern_posa: "rettilineo_dritto", fuga_larghezza_mm: 0, bisellatura: "nessuna", variazione_tono: "uniforme" },
  },
  {
    value: "terrazzo_veneziano",
    label: "Terrazzo",
    detail: "graniglia",
    effect: "terrazzo",
    preview: "radial-gradient(circle at 10% 20%,#fff 0 2px,transparent 3px),radial-gradient(circle at 70% 45%,#8c8c8c 0 3px,transparent 4px),linear-gradient(135deg,#d6d0c5,#bfb5a8)",
    defaults: { effetto_visivo: "terrazzo", essenza_legno: undefined, colore_nome: "Terrazzo veneziano chiaro", colore_hex: "#d6d0c5", pattern_posa: "rettilineo_dritto", fuga_larghezza_mm: 0, bisellatura: "nessuna", variazione_tono: "naturale" },
  },
];

export const PATTERNS: Array<{ value: PatternPosa; label: string; detail: string; preview: string }> = [
  { value: "rettilineo_dritto", label: "Rettilineo", detail: "griglia pulita", preview: "linear-gradient(90deg,transparent 0 46%,#d5d5d5 47% 49%,transparent 50%),linear-gradient(0deg,transparent 0 46%,#d5d5d5 47% 49%,transparent 50%)" },
  { value: "a_correre", label: "A correre", detail: "sfalsato 50%", preview: "repeating-linear-gradient(0deg,#d5d5d5 0 2px,transparent 2px 18px),repeating-linear-gradient(90deg,#d5d5d5 0 2px,transparent 2px 42px)" },
  { value: "sfalsato_33", label: "Sfalsato 1/3", detail: "taglio tecnico", preview: "repeating-linear-gradient(0deg,#d5d5d5 0 2px,transparent 2px 18px),repeating-linear-gradient(90deg,#d5d5d5 0 2px,transparent 2px 56px)" },
  { value: "spina_di_pesce", label: "Spina pesce", detail: "90 gradi", preview: "repeating-linear-gradient(45deg,#d5d5d5 0 2px,transparent 2px 14px),repeating-linear-gradient(-45deg,#d5d5d5 0 2px,transparent 2px 14px)" },
  { value: "spina_ungherese", label: "Ungherese", detail: "chevron", preview: "repeating-linear-gradient(55deg,#d5d5d5 0 2px,transparent 2px 18px),repeating-linear-gradient(-55deg,#d5d5d5 0 2px,transparent 2px 18px)" },
  { value: "diagonale_45", label: "Diagonale", detail: "45 gradi", preview: "repeating-linear-gradient(45deg,#d5d5d5 0 2px,transparent 2px 22px)" },
  { value: "cassero_irregolare", label: "Cassero", detail: "naturale", preview: "repeating-linear-gradient(0deg,#d5d5d5 0 2px,transparent 2px 14px),repeating-linear-gradient(90deg,#d5d5d5 0 2px,transparent 2px 31px)" },
  { value: "opus_romanum", label: "Opus", detail: "modulare", preview: "linear-gradient(90deg,#d5d5d5 0 2px,transparent 2px),linear-gradient(0deg,#d5d5d5 0 2px,transparent 2px)" },
  { value: "doppia_fila", label: "Doppia fila", detail: "listelli doppi", preview: "repeating-linear-gradient(90deg,#d5d5d5 0 2px,transparent 2px 16px)" },
  { value: "modulare", label: "Modulare", detail: "geometrico", preview: "radial-gradient(circle at 40% 40%,#d5d5d5 0 3px,transparent 4px),linear-gradient(90deg,#d5d5d5 0 2px,transparent 2px)" },
  { value: "esagonale", label: "Esagonale", detail: "honeycomb", preview: "repeating-linear-gradient(60deg,#d5d5d5 0 2px,transparent 2px 18px),repeating-linear-gradient(-60deg,#d5d5d5 0 2px,transparent 2px 18px)" },
];

export const FINITURE: Array<{ value: FinituraPavimento; label: string }> = [
  { value: "lucido", label: "Lucido" },
  { value: "opaco", label: "Opaco" },
  { value: "satinato", label: "Satinato" },
  { value: "spazzolato", label: "Spazzolato" },
  { value: "boccardato", label: "Boccardato" },
  { value: "anticato", label: "Anticato" },
  { value: "levigato", label: "Levigato" },
  { value: "naturale", label: "Naturale" },
  { value: "cerato", label: "Cerato" },
];
