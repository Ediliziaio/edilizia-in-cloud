import {collectBathroomReferenceImages} from "../../../shared/render-references/bathroomReferences.ts";
import {ConfrontoCampioni} from "@/components/render/ConfrontoCampioni";
import { QualitaRender } from "@/components/render/QualitaRender";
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
} from "@/modules/render-bagno/lib/types";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { CatalogReferencePicker } from "@/components/render-bagno/CatalogReferencePicker";
import { ReferenceThumb } from "@/components/render/ReferenceThumb";
import type { PhotoEntry } from "../../../shared/render-references/referencePicker.ts";
import {
  BASIN_PHOTOS,
  BATHTUB_FAUCET_PHOTOS,
  BATHTUB_MATERIAL_PHOTOS,
  BIDET_PHOTOS,
  FAUCET_STYLE_PHOTOS,
  FLUSH_PLATE_PHOTOS,
  MIRROR_PHOTOS,
  SHOWER_GLASS_PHOTOS,
  SHOWER_HEAD_PHOTOS,
  SHOWER_PROFILE_PHOTOS,
  SHOWER_TRAY_PHOTOS,
} from "../../../shared/render-references/bathroomReferences.ts";
import { DEFAULT_ILLUMINAZIONE_TIPO, DEFAULT_TERMOARREDO } from "@/components/render-bagno/defaultBathroomConfig";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  type VisualOption,
  marbleStyle,
  cementStyle,
  solidStyle,
  finishStyle,
  TILE_EFFECTS,
  VANITY_TOP_OPTIONS,
  FAUCET_FINISH_OPTIONS,
  SANITARY_COLOR_OPTIONS,
  SHOWER_TYPE_OPTIONS,
  BATHTUB_TYPE_OPTIONS,
  VANITY_STYLE_OPTIONS,
  TOILET_TYPE_OPTIONS,
  MIRROR_OPTIONS,
  FLUSH_PLATE_OPTIONS,
  FLUSH_PLATE_COLOR_OPTIONS,
  NON_INDICATA,
  SHOWER_NICHE_OPTIONS,
  SHOWER_DRAIN_OPTIONS,
  BATH_SCREEN_OPTIONS,
  TOWEL_WARMER_ACTION_OPTIONS,
  TOWEL_WARMER_TYPE_OPTIONS,
  TOWEL_WARMER_FINISH_OPTIONS,
  LIGHTING_OPTIONS,
  FREESTANDING,
  conScelta,
  QUICK_PAINT_PRESETS,
  INTERVENTO_OPTIONS,
  TILE_FORMATS,
  POSA_OPTIONS,
} from "./opzioniBagno";

export type BathroomConfig = ConfigurazioneBagno;

interface Props {
  value: BathroomConfig;
  onChange: (config: BathroomConfig) => void;
  /** Se presente, ogni sezione mostra "Dal tuo catalogo" con le foto prodotto dell'azienda. */
  companyId?: string;
  /** Una sezione sola (`SEZIONI_BAGNO`), senza riquadri. Senza, il modulo intero come prima. */
  sezione?: string;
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
                "group relative flex flex-col justify-start overflow-hidden rounded-xl border text-left transition-all active:scale-[0.99]",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                selected
                  ? "border-orange-500 bg-orange-50 dark:bg-orange-500/15"
                  : "border-border bg-card hover:border-orange-300",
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

export function BathroomConfigForm({ value, onChange, companyId, sezione }: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  const mostra = (id: string) => !sezione || sezione === id;
  /** Della sezione aperta: accesa, spenta, o `null` se non è una voce con interruttore. */
  const accesa = sezione && sezione !== "tipo" && sezione !== "riepilogo"
    ? value.sostituzione[sezione as keyof BathroomConfig["sostituzione"]] === true
    : null;
  const voce = sezione ? "border-0" : "rounded-xl border px-3 max-md:rounded-none max-md:border-0";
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
      {mostra("riepilogo") && <QualitaRender value={value.qualita_render} onChange={(qualita_render) => onChange({ ...value, qualita_render })} />}
      {/* Telefono: l'anteprima disegnata (e le sue note) resta al computer: la
          foto vera è sopra e il render arriva tra poco. */}
      {!isMobile && !sezione && <BathroomMoodPreview value={value} />}
      {!sezione && <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer">Riferimenti previsti · {catalogCount} dal catalogo e fino a {samples.length} campioni</summary>
        <div className="mt-2 flex gap-2">{samples.map(x=><div key={x.filename} className="h-20 w-20 overflow-hidden rounded"><ReferenceThumb photo={x} alt={x.filename.replace(/-BN.webp$|.webp$/,"").replaceAll("-"," ")} /></div>)}</div>
        <p className="mt-2 text-xs text-muted-foreground">Le foto aziendali hanno la precedenza e possono sostituire i campioni della stessa categoria. Gli altri dettagli seguono la descrizione.</p>
      </details>}

      {mostra("tipo") && (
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
                  ? "border-orange-500 bg-orange-50 dark:bg-orange-500/15"
                  : "border-border bg-card hover:border-orange-300",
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
      )}

      {/* Telefono: sezioni chiuse, un elenco con gli interruttori; si apre quella che serve. */}
      {(!sezione || accesa !== null) && (
      <Accordion
        type="multiple"
        {...(sezione ? { value: accesa ? [sezione] : [] } : { defaultValue: isMobile ? [] : ["piastrelle_parete", "pavimento"] })}
        // Telefono: un elenco unico a righe (come le impostazioni del telefono)
        // invece di otto schede staccate.
        className={sezione ? "[&_h3_svg]:hidden [&_h3>button]:pointer-events-none [&_h3>button]:text-base [&_h3>button]:font-semibold [&_h3>button]:no-underline" : "space-y-2 max-md:space-y-0 max-md:divide-y max-md:overflow-hidden max-md:rounded-xl max-md:border max-md:bg-card"}
      >
        {mostra("piastrelle_parete") && (
        <AccordionItem value="piastrelle_parete" className={voce}>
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
        )}

        {mostra("pavimento") && (
        <AccordionItem value="pavimento" className={voce}>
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
        )}

        {mostra("doccia") && (
        <AccordionItem value="doccia" className={voce}>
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
        )}

        {mostra("vasca") && (
        <AccordionItem value="vasca" className={voce}>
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
        )}

        {mostra("mobile_bagno") && (
        <AccordionItem value="mobile_bagno" className={voce}>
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
        )}

        {mostra("sanitari") && (
        <AccordionItem value="sanitari" className={voce}>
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
        )}

        {mostra("rubinetteria") && (
        <AccordionItem value="rubinetteria" className={voce}>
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
        )}

        {mostra("termoarredo") && (
        <AccordionItem value="termoarredo" className={voce}>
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
        )}

        {mostra("illuminazione") && (
        <AccordionItem value="illuminazione" className={voce}>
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
        )}

        {mostra("parete_colore") && (
        <AccordionItem value="parete_colore" className={voce}>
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
                            selected ? "border-primary bg-primary/5" : "border-border bg-card hover:border-orange-300",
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
        )}
      </Accordion>
      )}
      {accesa === false && <p className="text-sm text-muted-foreground">{t("Resta com'è nella foto. Accendi l'interruttore per cambiarlo.")}</p>}

      {mostra("riepilogo") && (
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
      )}

      {!sezione && (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-100 max-md:hidden">
        <p className="font-semibold">{t("Come ragiona il render")}</p>
        <p className="mt-1 text-emerald-900/80 dark:text-emerald-100/80">
          {t("Se scegli una doccia walk-in, il sistema forza una vera walk-in aperta. Se selezioni una vasca al posto della doccia, la doccia esistente viene rimossa. Se cambi solo una superficie, il resto deve rimanere coerente con il bagno originale.")}
        </p>
      </div>
      )}
    </div>
  );
}
