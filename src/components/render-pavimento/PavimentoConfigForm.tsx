import {StudioPosa} from "./StudioPosa";
import {useState} from "react";
import {MAX_SHARED_REFERENCES} from "../../../shared/render-references/referencePicker.ts";
import {isManualTone,automaticTone,effectPalette,variableFloors} from "../../../shared/render-floor/effects.ts";
import {ConfrontoCampioni} from "@/components/render/ConfrontoCampioni";
import {ReferenceThumb} from "@/components/render/ReferenceThumb";
import { QualitaRender } from "@/components/render/QualitaRender";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import type {
  Bisellatura,
  ConfigurazionePavimento,
  DirezionePosa,
  EffettoVisivoPavimento,
  FasceBordo,
  FinituraPavimento,
  GiuntoPerimetrale,
  PatternPosa,
  ScalaPattern,
  SogliePorte,
  TipoPavimento,
  VariazioneTono,
} from "@/modules/render-pavimento/lib/types";
import { CatalogReferencePicker } from "@/components/render-bagno/CatalogReferencePicker";
import type { PhotoEntry } from "../../../shared/render-references/referencePicker.ts";
import { BATTISCOPA_TIPI, WOOD_ESSENCES } from "./opzioniPavimento";
import { AnteprimaFoto } from "./AnteprimaFoto";
import { normalizeFloorLegacyConfig } from "../../../shared/render-floor/floorRenderConfig.ts";
import {
  FLOOR_EFFECT_PHOTOS,
  FLOOR_ESSENCE_PHOTOS,
  FLOOR_LAYOUT_PHOTOS,
  floorReferenceCandidates,
  floorSurfacePhoto,
} from "../../../shared/render-references/floorReferences.ts";
import {
  allowsBond,
  floorUsesTileFormat,
  inferVisualEffect,
  woodEssenceApplies,
} from "../../../shared/render-floor/floorReplacementRules.ts";
import { DettagliTelefono } from "@/components/render/DettagliTelefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type BattiscopaTipo = NonNullable<ConfigurazionePavimento["battiscopa"]>["tipo"];

const FLOOR_TYPES: Array<{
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

/**
 * La foto di superficie che il render riceve scegliendo quella scheda (il tipo con i suoi
 * default: per il gres l'effetto cemento, per il legno l'essenza di partenza). La ceramica
 * a effetto neutro non ha foto e resta col campione disegnato.
 */
const FOTO_SCHEDA_TIPO: Partial<Record<TipoPavimento, PhotoEntry>> = Object.fromEntries(
  FLOOR_TYPES.map((ft) => [ft.value, floorSurfacePhoto(normalizeFloorLegacyConfig({ tipo: ft.value, ...ft.defaults }))?.entry]),
);

const PATTERNS: Array<{ value: PatternPosa; label: string; detail: string; preview: string }> = [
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

const FINITURE: Array<{ value: FinituraPavimento; label: string }> = [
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

const EFFECTS = Object.keys(effectPalette) as EffettoVisivoPavimento[];

const TONE_VARIATIONS: Array<{ value: VariazioneTono; label: string }> = [
  { value: "uniforme", label: "Uniforme" },
  { value: "leggera", label: "Leggera" },
  { value: "naturale", label: "Naturale" },
  { value: "marcata", label: "Marcata" },
];

const BEVELS: Array<{ value: Bisellatura; label: string }> = [
  { value: "nessuna", label: "Nessuna" },
  { value: "microbisello", label: "Microbisello" },
  { value: "bisello_v", label: "Bisello a V" },
  { value: "bordo_irregolare", label: "Bordo irregolare" },
];

const DIRECTIONS: Array<{ value: DirezionePosa; label: string }> = [
  { value: "segue_prospettiva", label: "Segue prospettiva foto" },
  { value: "parallela_parete_lunga", label: "Parallela parete lunga" },
  { value: "perpendicolare_parete_lunga", label: "Perpendicolare parete lunga" },
  { value: "verso_finestra", label: "Verso finestra/luce" },
  { value: "diagonale_45", label: "Diagonale 45 gradi" },
];

const SCALES: Array<{ value: ScalaPattern; label: string }> = [
  { value: "compatta", label: "Compatta" },
  { value: "standard", label: "Standard" },
  { value: "grande_formato", label: "Grande formato" },
  { value: "maxi_lastre", label: "Maxi lastre" },
];

const THRESHOLDS: Array<{ value: SogliePorte; label: string }> = [
  { value: "mantieni", label: "Mantieni soglie" },
  { value: "sostituisci_coerenti", label: "Soglie coordinate" },
  { value: "integra_senza_soglia", label: "Senza soglia visibile" },
];

const PERIMETER_JOINTS: Array<{ value: GiuntoPerimetrale; label: string }> = [
  { value: "standard_nascosto", label: "Nascosto" },
  { value: "ombra_sottile", label: "Ombra sottile" },
  { value: "sigillatura_elastica", label: "Sigillatura elastica" },
];

const BORDER_BANDS: Array<{ value: FasceBordo; label: string }> = [
  { value: "nessuna", label: "Nessuna" },
  { value: "cornice_perimetrale", label: "Cornice perimetrale" },
  { value: "fascia_stesso_materiale", label: "Fascia stesso materiale" },
];

const FORMATI = [
  "20x20", "30x30", "45x45", "60x60", "60x120", "80x80", "120x120", "120x240", "30x60",
  // Listoni in gres o ceramica effetto legno: prima si potevano scrivere solo le misure
  // del listello, che su un materiale a piastrelle il prompt ignora (vince il formato).
  "15x90", "20x120", "20x180", "26x160",
];

/** Le misure del listello (mm) le legge il prompt solo per legno, laminato e LVT. */
const TIPI_A_LISTELLI: TipoPavimento[] = ["parquet_massello", "parquet_prefinito", "laminato", "vinile_lvt"];

const FUGA_COLORI: Array<{ value: NonNullable<ConfigurazionePavimento["fuga_colore"]>; label: string }> = [
  { value: "bianco", label: "Bianco" },
  { value: "grigio_chiaro", label: "Grigio chiaro" },
  { value: "grigio_scuro", label: "Grigio scuro" },
  { value: "nero", label: "Nero" },
  { value: "beige", label: "Beige" },
  { value: "tono_su_tono", label: "Tono su tono" },
];

interface Props {
  value: ConfigurazionePavimento;
  onChange: (v: ConfigurazionePavimento) => void;
  disabled?: boolean;
  /** Se presente, mostra "Dal tuo catalogo" con le foto prodotto dell'azienda. */
  companyId?: string;
}

function isSeamless(type: TipoPavimento): boolean {
  return ["cemento_resina", "resina_continua", "microcemento", "moquette", "terrazzo_veneziano"].includes(type);
}

export function PavimentoConfigForm({ value, onChange, disabled, companyId }: Props) {
  const t = useT();
  const set = <K extends keyof ConfigurazionePavimento>(
    key: K,
    val: ConfigurazionePavimento[K],
  ) => onChange({ ...value, [key]: val });

  const update = (patch: Partial<ConfigurazionePavimento>) => onChange({ ...value, ...patch });
  const [manual,setManual]=useState(()=>isManualTone(value.colore_nome))
  const selectedEffect=inferVisualEffect(value.tipo,value.effetto_visivo)
  const selectedType = FLOOR_TYPES.find((item) => item.value === value.tipo) ?? FLOOR_TYPES[0];
  const seamless = isSeamless(value.tipo);
  // Formato e listello si accendono solo dove il prompt li legge: formato per le piastrelle,
  // listello per legno/laminato/LVT. Prima su un gres effetto legno il listello era scrivibile
  // e ignorato, sul parquet il formato piastrella restava acceso e finiva nel rewriter.
  const usaFormato = floorUsesTileFormat(value.tipo);
  const usaListelli = TIPI_A_LISTELLI.includes(value.tipo);
  // L'essenza si sceglie dove il prompt la usa (parquet, o un materiale effetto legno).
  const usaEssenza = woodEssenceApplies(value.tipo, inferVisualEffect(value.tipo, value.effetto_visivo));
  const isSostituisciBattiscopa = value.battiscopa?.azione === "sostituisci";
  // Le foto che il render riceverebbe con le scelte di adesso (stessa funzione del motore).
  const fotoDelRender = floorReferenceCandidates(normalizeFloorLegacyConfig(value));
  const availableSlots = Math.min(MAX_SHARED_REFERENCES, Math.max(0,4-(value.catalogo_reference_ids?.length ?? 0)))
  const referenceNames: Record<string,string> = {
    "LAYING PATTERN TARGET":"posa", "WOOD SPECIES TARGET":"essenza", "FLOOR MATERIAL TARGET":"superficie",
    "SKIRTING BOARD TARGET":"battiscopa", "EDGE BEVEL TARGET":"bordo", "SURFACE FINISH TARGET":"finitura",
  }
  const textOnly = [...fotoDelRender].sort((a,b)=>a.priority-b.priority).slice(availableSlots).map(c=>referenceNames[c.role]).join(", ")
  const fotoPer = (ruolo: string) => fotoDelRender.find((c) => c.role === ruolo)?.entry;
  const fotoSuperficie = floorSurfacePhoto(normalizeFloorLegacyConfig(value))?.entry;

  // Cambiando materiale cambia anche il colore: prima restava quello del materiale
  // precedente («Gres cemento grigio chiaro» su un parquet già in rovere naturale) e il
  // prompt riceveva due toni in conflitto. Il legno prende il colore della sua essenza.
  function applyEffect(id: EffettoVisivoPavimento) {
    if(id===selectedEffect) return
    update({
      ...automaticTone(id), colore_mode:"palette",
      ...(manual||value.colore_ral?{
        colore_nome:value.colore_nome,colore_hex:value.colore_hex,
        colore_ral:value.colore_ral,colore_mode:value.colore_mode,
      }:{}),
    })
  }
  const applyType = (type: TipoPavimento) => {
    const option = FLOOR_TYPES.find((item) => item.value === type);
    const essenza = WOOD_ESSENCES.find((wood) => wood.value === option?.defaults.essenza_legno);
    setManual(false)
    update({
      finitura:"opaco",scala_pattern:"standard",variazione_tono:"leggera",bisellatura:"nessuna",
      tipo: type,
      colore_mode: option?.effect === "legno" ? "legno" : "palette",
      colore_ral: undefined,
      larghezza_listello_mm: undefined,
      lunghezza_listello_mm: undefined,
      formato_piastrella: undefined,
      ...(option?.defaults ?? {}),
      ...(essenza ? { colore_nome: essenza.label, colore_hex: essenza.color } : {}),
    });
  };

  return (
    <div className="space-y-5 max-md:space-y-3">
      <QualitaRender value={value.qualita_render} onChange={(qualita_render) => onChange({ ...value, qualita_render })} />
      {/* Riepilogo della scelta — telefono: una riga compatta. */}
      <div className="rounded-lg border bg-muted/25 p-3 max-md:p-2">
        <div className="flex items-start gap-3 max-md:items-center max-md:gap-2.5">
          {fotoSuperficie ? (
            <AnteprimaFoto foto={fotoSuperficie} alt={t("Superficie: {label}", { label: t(selectedType.label) })} className="h-16 w-16 rounded-md max-md:h-11 max-md:w-11" />
          ) : (
            <div
              className="h-16 w-20 shrink-0 rounded-md border max-md:h-11 max-md:w-14"
              style={{ background: selectedType.preview, backgroundColor: value.colore_hex ?? "#b0b0b0" }}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 max-md:gap-1.5">
              <p className="text-sm font-semibold max-md:text-[13px]">{t(selectedType.label)}</p>
              {!seamless && <Badge variant="secondary" className="max-md:px-1.5 max-md:py-0 max-md:text-[11px]">{value.pattern_posa.replace(/_/g, " ")}</Badge>}
              {seamless && <Badge variant="outline" className="max-md:px-1.5 max-md:py-0 max-md:text-[11px]">{t("senza fughe")}</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted-foreground max-md:mt-0.5 max-md:truncate max-md:text-[11px]">
              {value.colore_nome || t("Colore selezionato")} · {value.finitura} · {value.scala_pattern || t("scala standard")}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <Label className="max-md:text-[13px] max-md:font-semibold">{t("Materiale *")}</Label>
        {/* Telefono: tre per riga, nome a 11px, senza la riga di dettaglio. */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 max-sm:grid-cols-3 max-sm:gap-1.5">
          {FLOOR_TYPES.map((ft) => (
            <button
              key={ft.value}
              type="button"
              disabled={disabled}
              onClick={() => applyType(ft.value)}
              className={`rounded-lg border p-2 text-left transition-all text-xs
                ${value.tipo === ft.value
                  ? "border-primary bg-primary/5 ring-2 ring-primary/25"
                  : "border-slate-300 bg-white shadow-sm hover:border-primary/60 hover:shadow"
                } ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
            >
              {FOTO_SCHEDA_TIPO[ft.value] ? (
                <AnteprimaFoto foto={FOTO_SCHEDA_TIPO[ft.value]} alt={t(ft.label)} className="mb-2 h-14 w-full" />
              ) : (
                <div className="mb-2 h-8 rounded border max-md:mb-1.5 max-md:h-6" style={{ background: ft.preview }} />
              )}
              <span className="block font-semibold leading-tight max-md:text-[11px]">{t(ft.label)}</span>
              <span className="block text-[11px] text-muted-foreground max-md:hidden">{t(ft.detail)}</span>
            </button>
          ))}
        </div>
      </div>
      <CatalogReferencePicker companyId={companyId} verticale="pavimento" categorie={["pavimento"]} selectedIds={value.catalogo_reference_ids ?? []} onChange={(ids) => update({ catalogo_reference_ids: ids })} />
      {textOnly && <p className="text-xs text-muted-foreground" role="status">
        Le foto del catalogo hanno la precedenza. Per {textOnly} è prevista solo la descrizione nel prompt.
      </p>}

      <div className="grid gap-4">
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Effetto visivo")}</Label>
          <div className="flex items-center justify-between gap-2">
            <strong className="text-sm">{effectPalette[selectedEffect].label}</strong>
            <ConfrontoCampioni title={selectedType.label} value={selectedEffect}
              options={(variableFloors.includes(value.tipo)?EFFECTS:[selectedEffect]).map(id=>({
                value:id, label:effectPalette[id].label, photo:id===selectedEffect?fotoSuperficie:FLOOR_EFFECT_PHOTOS[id],
              }))}
              onChange={disabled?undefined:id=>applyEffect(id as EffettoVisivoPavimento)} />
          </div>
          {variableFloors.includes(value.tipo)?<>
          <div role="group" aria-label="Effetto visivo" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
            {EFFECTS.map(id=>{
              const sample=effectPalette[id],active=id===selectedEffect
              return <button key={id} type="button" disabled={disabled} aria-pressed={active}
                onClick={()=>applyEffect(id)}
                className={"relative rounded-xl border p-1 text-left text-xs disabled:opacity-60 "+(active?"border-blue-600 bg-blue-50 text-blue-950 ring-1 ring-blue-600":"hover:border-blue-400")}>
                <span className="block h-16 overflow-hidden rounded-lg" style={{backgroundColor:sample.hex}}>{FLOOR_EFFECT_PHOTOS[id]&&<ReferenceThumb photo={FLOOR_EFFECT_PHOTOS[id]} alt={sample.label}/>}</span>
                {active&&<span aria-hidden className="absolute right-2 top-2 rounded-full bg-blue-700 px-1.5 py-0.5 text-white">✓</span>}
                <span className="block p-1 font-medium">{sample.label}</span>
              </button>
            })}
          </div>
          {(manual||value.colore_ral)&&<button type="button" className="text-xs underline" disabled={disabled} onClick={()=>{setManual(false);update({...automaticTone(selectedEffect),colore_mode:"palette"})}}>Usa il colore del campione</button>}
          </>:<p className="text-xs text-muted-foreground">Aspetto determinato dal materiale scelto.</p>}
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Finitura")}</Label>
          <div className="flex items-center gap-2">
            <AnteprimaFoto foto={fotoPer("SURFACE FINISH TARGET")} alt={t("Finitura {finitura}", { finitura: String(value.finitura ?? "") })} />
            <div className="min-w-0 flex-1">
              <Select
                value={value.finitura}
                onValueChange={(v) => set("finitura", v as FinituraPavimento)}
                disabled={disabled}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {FINITURE.map((f) => (
                    <SelectItem key={f.value} value={f.value}>{t(f.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>

      {usaEssenza && (
        <div className="space-y-2">
          <Label className="max-md:text-[13px] max-md:font-semibold">{t("Essenza legno")}</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 max-sm:grid-cols-3 max-sm:gap-1.5">
            {WOOD_ESSENCES.map((wood) => (
              <button
                key={wood.value}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setManual(false)
                  update({ essenza_legno: wood.value, colore_nome: wood.label, colore_hex: wood.color, colore_ral:undefined, colore_mode:"legno" })
                }}
                className={`rounded-lg border p-2 text-left text-xs transition-all
                  ${value.essenza_legno === wood.value
                    ? "border-primary bg-primary/5 ring-2 ring-primary/25"
                    : "border-slate-300 bg-white shadow-sm hover:border-primary/60 hover:shadow"
                  } ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
              >
                {FLOOR_ESSENCE_PHOTOS[wood.value] ? (
                  <AnteprimaFoto foto={FLOOR_ESSENCE_PHOTOS[wood.value]} alt={t(wood.label)} className="mb-1 h-12 w-12 max-md:h-10 max-md:w-10" />
                ) : (
                  <span className="mb-1 block h-6 rounded border" style={{ backgroundColor: wood.color }} />
                )}
                <span className="font-medium max-md:text-[11px] max-md:leading-tight">{t(wood.label)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-[1fr_88px] max-sm:grid-cols-[1fr_64px] max-sm:gap-2">
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Colore / nome commerciale")}</Label>
          <Input
            value={value.colore_nome ?? ""}
            onChange={(e) => {setManual(true);set("colore_nome", e.target.value)}}
            placeholder={t("Es. Rovere naturale, Calacatta oro, cemento caldo")}
            className="max-md:placeholder:text-[13px]"
            disabled={disabled}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Campione")}</Label>
          <Input
            type="color"
            value={value.colore_hex ?? "#b0b0b0"}
            onChange={(e) => {setManual(true);update({colore_hex:e.target.value,colore_nome:e.target.value,colore_ral:undefined})}}
            disabled={disabled}
            className="h-10 w-full p-1"
          />
        </div>
      </div>

      <StudioPosa key={companyId} companyId={companyId} disabled={disabled} value={value} boards={usaListelli} seamless={seamless} photo={fotoPer("LAYING PATTERN TARGET")} apply={patch=>{setManual(isManualTone(patch.colore_nome));update(patch)}}/>
      {!seamless && <div className="space-y-2">
        <Label className="max-md:text-[13px] max-md:font-semibold">{t("Schema di posa *")}</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 max-sm:grid-cols-3 max-sm:gap-1.5">
          {PATTERNS.filter(p=>allowsBond(value.tipo,p.value)).map((p) => (
            <button
              key={p.value}
              type="button"
              disabled={disabled}
              aria-pressed={value.pattern_posa===p.value} onClick={() => set("pattern_posa", p.value)}
              className={`rounded-lg border p-2 text-left text-xs transition-all
                ${value.pattern_posa === p.value
                  ? "border-primary bg-primary/5 ring-2 ring-primary/25"
                  : "border-slate-300 bg-white shadow-sm hover:border-primary/60 hover:shadow"
                } ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
            >
              {p.value==="a_correre"?<AnteprimaFoto foto={{folder:"floors",filename:"Piastrelle-Grigio-Chiaro-A-Posa-Sfalsata-BN.webp"}} alt="A correre · 50%" className="mb-2 h-14 w-full"/>:FLOOR_LAYOUT_PHOTOS[p.value] ? (
                <AnteprimaFoto foto={FLOOR_LAYOUT_PHOTOS[p.value]} alt={t("Posa {data}", { data: t(p.label) })} className="mb-2 h-14 w-full" />
              ) : (
                <span className="mb-2 block h-7 rounded bg-muted max-md:mb-1.5 max-md:h-6" style={{ backgroundImage: p.preview }} />
              )}
              <span className="block font-semibold max-md:text-[11px] max-md:leading-tight">{t(p.label)}</span>
              <span className="block text-[11px] text-muted-foreground max-md:hidden">{t(p.detail)}</span>
            </button>
          ))}
        </div>
      </div>}

      {/* Telefono: le scelte tecniche (hanno già valori sensati) stanno in
          «Dettagli di posa», chiusi; sul computer restano dove sono. */}
      <DettagliTelefono titolo={t("Dettagli di posa")}>
      <div className="grid gap-4 sm:grid-cols-3 max-sm:grid-cols-2 max-sm:gap-2">
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Direzione posa")}</Label>
          <Select
            value={value.direzione_posa ?? "segue_prospettiva"}
            onValueChange={(v) => set("direzione_posa", v as DirezionePosa)}
            disabled={disabled}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {DIRECTIONS.map((item) => (
                <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Scala pattern")}</Label>
          <Select
            value={value.scala_pattern ?? "standard"}
            onValueChange={(v) => set("scala_pattern", v as ScalaPattern)}
            disabled={disabled}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {SCALES.map((item) => (
                <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Variazione tono")}</Label>
          <Select
            value={value.variazione_tono ?? "naturale"}
            onValueChange={(v) => set("variazione_tono", v as VariazioneTono)}
            disabled={disabled}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {TONE_VARIATIONS.map((item) => (
                <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 max-sm:grid-cols-2 max-sm:gap-2">
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Formato piastrella")}</Label>
          {value.pattern_posa==="esagonale" ? <p className="text-sm">Modulo esagonale</p> : <Select
            value={value.formato_piastrella ?? "60x60"}
            onValueChange={(v) => set("formato_piastrella", v)}
            disabled={disabled || !usaFormato}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {FORMATI.map((f) => (
                <SelectItem key={f} value={f}>{f} cm</SelectItem>
              ))}
            </SelectContent>
          </Select>}
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Larghezza listello")}</Label>
          <Input
            type="number"
            min={50}
            max={400}
            value={value.larghezza_listello_mm ?? ""}
            onChange={(e) => set("larghezza_listello_mm", Number(e.target.value) || undefined)}
            disabled={disabled || !usaListelli}
            placeholder="mm"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Lunghezza listello")}</Label>
          <Input
            type="number"
            min={100}
            max={3000}
            value={value.lunghezza_listello_mm ?? ""}
            onChange={(e) => set("lunghezza_listello_mm", Number(e.target.value) || undefined)}
            disabled={disabled || !usaListelli}
            placeholder="mm"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 max-sm:grid-cols-2 max-sm:gap-2">
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Fuga / giunto (mm)")}</Label>
          <Input
            type="number"
            min={0}
            max={15}
            value={seamless ? 0 : value.fuga_larghezza_mm ?? 2}
            onChange={(e) => set("fuga_larghezza_mm", Number(e.target.value))}
            disabled={disabled || seamless}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Colore fuga")}</Label>
          <Select
            value={value.fuga_colore ?? "tono_su_tono"}
            onValueChange={(v) => set("fuga_colore", v as ConfigurazionePavimento["fuga_colore"])}
            disabled={disabled || seamless}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {FUGA_COLORI.map((f) => (
                <SelectItem key={f.value} value={f.value}>{t(f.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="max-md:text-[11px]">{t("Bisellatura")}</Label>
          <div className="flex items-center gap-2">
            <AnteprimaFoto foto={fotoPer("EDGE BEVEL TARGET")} alt={`Bisellatura ${value.bisellatura ?? "nessuna"}`} />
            <div className="min-w-0 flex-1">
              <Select
                value={value.bisellatura ?? "nessuna"}
                onValueChange={(v) => set("bisellatura", v as Bisellatura)}
                disabled={disabled}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BEVELS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-lg border p-3 max-md:border-0 max-md:p-0">
        <div className="grid gap-4 sm:grid-cols-3 max-sm:grid-cols-2 max-sm:gap-2">
          <div className="space-y-1.5">
            <Label className="max-md:text-[11px]">{t("Soglie porte")}</Label>
            <Select
              value={value.soglie_porte ?? "mantieni"}
              onValueChange={(v) => set("soglie_porte", v as SogliePorte)}
              disabled={disabled}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {THRESHOLDS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="max-md:text-[11px]">{t("Giunto perimetrale")}</Label>
            <Select
              value={value.giunto_perimetrale ?? "standard_nascosto"}
              onValueChange={(v) => set("giunto_perimetrale", v as GiuntoPerimetrale)}
              disabled={disabled}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {PERIMETER_JOINTS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="max-md:text-[11px]">{t("Fasce bordo")}</Label>
            <Select
              value={value.fasce_bordo ?? "nessuna"}
              onValueChange={(v) => set("fasce_bordo", v as FasceBordo)}
              disabled={disabled}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {BORDER_BANDS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>{t(item.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      </DettagliTelefono>

      <div className="space-y-3 rounded-lg border p-3">
        <CatalogReferencePicker companyId={companyId} verticale="pavimento" categorie={["battiscopa"]} selectedIds={value.catalogo_reference_ids ?? []} onChange={(ids) => update({ catalogo_reference_ids: ids })} />
        <div className="flex items-center justify-between gap-3">
          <Label className="text-sm font-semibold max-md:text-[13px]">{t("Battiscopa")}</Label>
          <Select
            value={value.battiscopa?.azione ?? "mantieni"}
            onValueChange={(v) =>
              set("battiscopa", {
                ...value.battiscopa,
                azione: v as "mantieni" | "sostituisci" | "rimuovi",
              })
            }
            disabled={disabled}
          >
            <SelectTrigger className="w-44 max-md:w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="mantieni">{t("Mantieni")}</SelectItem>
              <SelectItem value="sostituisci">{t("Sostituisci")}</SelectItem>
              <SelectItem value="rimuovi">{t("Rimuovi")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {isSostituisciBattiscopa && (
          <div className="grid grid-cols-2 gap-3 max-md:gap-2">
            <div className="space-y-1.5">
              <Label className="text-xs max-md:text-[11px]">{t("Tipo")}</Label>
              <div className="flex items-center gap-2">
                <AnteprimaFoto foto={fotoPer("SKIRTING BOARD TARGET")} alt={`Battiscopa ${value.battiscopa?.tipo ?? ""}`.trim()} />
                <div className="min-w-0 flex-1">
                  <Select
                    value={value.battiscopa?.tipo ?? "coordinato_pavimento"}
                    onValueChange={(v) =>
                      set("battiscopa", {
                        ...value.battiscopa!,
                        tipo: v as BattiscopaTipo,
                      })
                    }
                    disabled={disabled}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {BATTISCOPA_TIPI.map((b) => (
                        <SelectItem key={b.value} value={b.value}>{t(b.label)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs max-md:text-[11px]">{t("Altezza")}</Label>
              <Select
                value={String(value.battiscopa?.altezza_cm ?? 8)}
                onValueChange={(v) =>
                  set("battiscopa", {
                    ...value.battiscopa!,
                    altezza_cm: Number(v) as 6 | 8 | 10,
                  })
                }
                disabled={disabled}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="6">6 cm</SelectItem>
                  <SelectItem value="8">8 cm</SelectItem>
                  <SelectItem value="10">10 cm</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>

      {/* Tappeti: un tappeto copre proprio il pavimento che si vuole mostrare al cliente. */}
      <div className="flex items-center justify-between gap-3 rounded-lg border p-3 max-md:p-2.5">
        <div className="min-w-0">
          <Label className="text-sm font-semibold max-md:text-[13px]">{t("Tappeti sul pavimento")}</Label>
          <p className="text-[11px] text-muted-foreground max-md:hidden">{t("Togliendoli si vede il pavimento nuovo anche sotto; i mobili restano dove sono.")}</p>
        </div>
        <Select
          value={value.tappeti ?? "mantieni"}
          onValueChange={(v) => set("tappeti", v as NonNullable<ConfigurazionePavimento["tappeti"]>)}
          disabled={disabled}
        >
          <SelectTrigger className="w-44 max-md:w-36" aria-label={t("Tappeti sul pavimento")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="mantieni">{t("Lasciali dove sono")}</SelectItem>
            <SelectItem value="rimuovi">{t("Toglili")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label className="max-md:text-[13px] max-md:font-semibold">{t("Note aggiuntive")}</Label>
        <Textarea
          value={value.note_libere ?? ""}
          onChange={(e) => set("note_libere", e.target.value)}
          placeholder={t("Es. mantenere tappeto, non modificare porte, posa continua verso la cucina...")}
          rows={3}
          disabled={disabled}
          // Telefono: segnaposto a 13px come il resto del testo.
          className="max-md:placeholder:text-[13px]"
        />
      </div>
    </div>
  );
}
