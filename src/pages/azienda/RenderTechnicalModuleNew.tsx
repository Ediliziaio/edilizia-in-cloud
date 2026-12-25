import { useMemo } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { QualitaRender } from "@/components/render/QualitaRender";
import { ReferenceThumb } from "@/components/render/ReferenceThumb";
import { CatalogReferencePicker } from "@/components/render-bagno/CatalogReferencePicker";
import { PaginaRender } from "@/components/render/guscio/PaginaRender";
import type { RigaRiepilogo, VoceSezione } from "@/components/render/guscio/GuscioRender";
import { nome, unisci } from "@/components/render/guscio/parole";
import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";
import { renderModuleHubConfigs } from "@/lib/render/renderModuleHubConfigs";
import {
  applicaSceltaTecnica,
  cambiaOpzioneTecnica,
  getTechnicalRenderModuleSpec,
  type TechnicalRenderConfig,
  type TechnicalRenderModuleId,
  type TechnicalRenderModuleSpec,
} from "@/lib/render/technicalRenderModules";
import type { RenderCatalogVerticale } from "@/lib/render/renderCatalog";
import { opzioniDelModulo, valoriApplicabili } from "../../../shared/render-technical/opzioni.ts";
import { fotoDelPreset, fotoDellOpzione } from "../../../shared/render-technical/referenceImages.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Verticale e categorie del catalogo render per ogni modulo tecnico. */
const CATALOGO_PER_MODULO: Partial<Record<TechnicalRenderModuleId, { verticale: RenderCatalogVerticale; categorie: string[] }>> = {
  "porte-interne": { verticale: "porte", categorie: ["porta_interna", "maniglia"] },
  "porte-blindate": { verticale: "porte", categorie: ["porta_blindata", "maniglia"] },
  giardini: { verticale: "esterni", categorie: ["giardino"] },
  "pavimenti-esterni": { verticale: "esterni", categorie: ["pavimento_esterno"] },
};

/** Valore del Select per «non specificato» (Radix non accetta la stringa vuota). */
const NON_SPECIFICATO = "__non_specificato__";

/**
 * Riga di una tendina con la miniatura della foto che il motore allega per quella scelta.
 * Il SelectValue del trigger riceve solo il testo (children espliciti): così l'immagine
 * resta nella lista e non finisce nel campo chiuso.
 */
function RigaConFoto({ foto, label }: { foto: { folder: string; filename: string } | null; label: string }) {
  const t = useT();
  if (!foto) return <>{label}</>;
  return (
    <span className="flex items-center gap-2">
      <span className="h-10 w-10 shrink-0 overflow-hidden rounded border bg-muted">
        <ReferenceThumb photo={foto} alt={t("Esempio: {label}", { label: String(label ?? "") })} />
      </span>
      <span>{label}</span>
    </span>
  );
}

/**
 * Le scelte strutturate del modulo che hanno senso per il preset corrente
 * (shared/render-technical/opzioni.ts). «Non specificato» lascia il prompt com'era.
 */
function OpzioniModuloTecnico({
  spec,
  config,
  onScelta,
}: {
  spec: TechnicalRenderModuleSpec;
  config: TechnicalRenderConfig;
  /** valore null = «non specificato» */
  onScelta: (chiave: string, valore: string | null) => void;
}) {
  const t = useT();
  const opzioni = opzioniDelModulo(spec.id)
    .map((opzione) => ({ opzione, valori: valoriApplicabili(opzione, config.interventionPreset) }))
    .filter(({ valori }) => valori.length > 0);
  if (opzioni.length === 0) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2 max-md:grid-cols-2 max-md:gap-2">
      {opzioni.map(({ opzione, valori }) => {
        const scelto = valori.find((v) => v.value === config.opzioni?.[opzione.chiave]);
        return (
          <div key={opzione.chiave} className="grid gap-2">
            <Label className="max-md:text-[11px]">{t(opzione.etichetta)}</Label>
            <Select
              value={scelto?.value ?? NON_SPECIFICATO}
              onValueChange={(value) => onScelta(opzione.chiave, value === NON_SPECIFICATO ? null : value)}
            >
              <SelectTrigger aria-label={t(opzione.etichetta)}>
                <SelectValue>{t(scelto?.label ?? opzione.nonSpecificato)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NON_SPECIFICATO}>{t(opzione.nonSpecificato)}</SelectItem>
                {valori.map((v) => (
                  <SelectItem key={v.value} value={v.value}>
                    <RigaConFoto foto={fotoDellOpzione(spec.id, config.interventionPreset, opzione.chiave, v.value)} label={t(v.label)} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      })}
    </div>
  );
}

/** Come si fotografa e com'è l'attesa: una riga per modulo, il resto lo dice la specifica. */
const PAROLE: Record<TechnicalRenderModuleId, { inizio: string; consiglio: string; resta: string }> = {
  ristrutturazioni: { inizio: "Stessa casa, lavori finiti", consiglio: "Tutto l'ambiente nell'inquadratura, di giorno o con le luci accese", resta: "Struttura, misure e punto di vista restano quelli della foto" },
  "pavimenti-esterni": { inizio: "Stesso esterno, nuovo pavimento", consiglio: "Dall'alto o in prospettiva, con il pavimento libero", resta: "Casa, passaggi e punto di vista restano quelli della foto" },
  giardini: { inizio: "Stesso giardino, nuovo verde", consiglio: "Di giorno, con tutta la zona da sistemare", resta: "Casa, passaggi e punto di vista restano quelli della foto" },
  "porte-blindate": { inizio: "Stesso ingresso, nuova porta", consiglio: "Frontale, con la porta intera e un po' di muro attorno", resta: "Muri, soglia e punto di vista restano quelli della foto" },
  "porte-interne": { inizio: "Stessa stanza, nuova porta", consiglio: "Frontale, con la porta intera e un po' di muro attorno", resta: "Pareti, pavimento e punto di vista restano quelli della foto" },
};

const INTENSITA = [
  { value: "leggera", label: "Leggera" },
  { value: "media", label: "Media" },
  { value: "completa", label: "Completa" },
] as const;

const SEZIONI: VoceSezione[] = [
  { id: "intervento", nome: "Intervento" },
  { id: "finiture", nome: "Finiture" },
  { id: "dettagli", nome: "Dettagli" },
  { id: "riepilogo", nome: "Riepilogo" },
];

/** Un modulo alla volta: passando da «porte interne» a «porte blindate» si riparte da capo. */
export default function RenderTechnicalModuleNew({ moduleId }: { moduleId: TechnicalRenderModuleId }) {
  return <ModuloTecnico key={moduleId} moduleId={moduleId} />;
}

function ModuloTecnico({ moduleId }: { moduleId: TechnicalRenderModuleId }) {
  const t = useT();
  const spec = getTechnicalRenderModuleSpec(moduleId);
  // La foto che il motore allega per ogni preset (la stessa che va al modello), per le miniature.
  const fotoPreset = useMemo(
    () => Object.fromEntries(spec.presets.map((p) => [p.value, fotoDelPreset(spec.id, p.value)])),
    [spec],
  );
  const modulo = useMemo<ModuloRender<TechnicalRenderConfig>>(() => ({
    tabella: "render_technical_sessions",
    bucket: "render-originals",
    percorso: (companyId, est) => `${companyId}/${moduleId}/${Date.now()}_${moduleId}_original.${est}`,
    funzione: "generate-technical-render",
    iniziale: spec.defaultConfig,
    colonne: { module_type: moduleId },
    note: "technicalDetails",
    pianta: moduleId === "giardini" || moduleId === "pavimenti-esterni" ? moduleId : undefined,
    attesaMax: 420,
    controllaSubito: true,
    chiavi: (companyId) => [["render-module-hub", companyId, moduleId], ["render-technical-gallery", companyId, moduleId]],
    corpo: (config) => ({ qualita_render: (config as TechnicalRenderConfig).qualita_render }),
  }), [moduleId, spec]);
  const flusso = useFlussoRender(modulo);
  const { config, setConfig } = flusso;
  const conFoto = spec.presets.some((p) => fotoPreset[p.value]);
  const catalogo = CATALOGO_PER_MODULO[moduleId];
  const parole = PAROLE[moduleId];
  const scriviIn = (campo: "targetArea" | "materialOrSystem" | "colorAndFinish" | "technicalDetails" | "preserveNotes") =>
    (e: { target: { value: string } }) => setConfig((prev) => ({ ...prev, [campo]: e.target.value }));

  const opzioniScelte = opzioniDelModulo(spec.id).map((o) => nome(valoriApplicabili(o, config.interventionPreset), config.opzioni?.[o.chiave], t));
  const riepilogo: RigaRiepilogo[] = [
    { sezione: "intervento", nome: t("Intervento"), valore: nome(spec.presets, config.interventionPreset, t) },
    { sezione: "intervento", nome: t("Area target"), valore: unisci(config.targetArea, nome(INTENSITA, config.intensity, t)) },
    { sezione: "finiture", nome: t("Finiture"), valore: unisci(config.materialOrSystem, config.colorAndFinish, ...opzioniScelte) || null },
    { sezione: "dettagli", nome: t("Dettagli tecnici"), valore: config.technicalDetails.trim() || t("Nessuno") },
    { sezione: "dettagli", nome: t("Elementi da preservare"), valore: config.preserveNotes.trim() || t("Nessuno") },
  ];

  return (
    <PaginaRender
      modulo={moduleId}
      icona={renderModuleHubConfigs[moduleId].icon}
      parole={{
        titolo: t("Render {tipo}", { tipo: t(spec.label) }),
        foto: t(spec.uploadTitle),
        inizio: t(parole.inizio),
        consigli: [t(parole.consiglio), t("Telefono dritto, senza zoom"), t(parole.resta)],
        attesa: t("L'AI sta elaborando il render: {label}", { label: t(spec.label) }),
      }}
      flusso={flusso}
      note="technicalDetails"
      sezioni={SEZIONI}
      riepilogo={riepilogo}
      segnapostoNote={t("Scrivi una variante precisa. Esempio: mantieni identici porta e pavimento, cambia solo la finitura del pannello, evita arredi nuovi.")}
    >
      {(sezione) => (
        <div className="space-y-4">
          {sezione === "intervento" && (
            <>
              <div className={cn("grid gap-2", conFoto ? "grid-cols-2 min-[520px]:grid-cols-3" : "sm:grid-cols-2")} role="group" aria-label={t("Tipo intervento")}>
                {spec.presets.map((preset) => (
                  <SchedaPreset
                    key={preset.value}
                    foto={fotoPreset[preset.value] ?? null}
                    icona={renderModuleHubConfigs[moduleId].icon}
                    conFoto={conFoto}
                    label={t(preset.label)}
                    descrizione={t(preset.description)}
                    scelto={config.interventionPreset === preset.value}
                    onScegli={() => setConfig((prev) => applicaSceltaTecnica(spec, prev, { interventionPreset: preset.value }))}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="tecnico-area" className="text-xs">{t("Area target")}</Label>
                  <Input id="tecnico-area" value={config.targetArea} onChange={scriviIn("targetArea")} />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{t("Intensità")}</Label>
                  <Select value={config.intensity} onValueChange={(value: TechnicalRenderConfig["intensity"]) => setConfig((prev) => ({ ...prev, intensity: value }))}>
                    <SelectTrigger aria-label={t("Intensità")}><SelectValue /></SelectTrigger>
                    <SelectContent>{INTENSITA.map((i) => <SelectItem key={i.value} value={i.value}>{t(i.label)}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}

          {sezione === "finiture" && (
            <>
              <OpzioniModuloTecnico
                spec={spec}
                config={config}
                onScelta={(chiave, valore) => setConfig((prev) => cambiaOpzioneTecnica(spec, prev, chiave, valore))}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="tecnico-materiale" className="text-xs">{t("Materiale / sistema")}</Label>
                  <Input id="tecnico-materiale" value={config.materialOrSystem} onChange={scriviIn("materialOrSystem")} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="tecnico-colore" className="text-xs">{t("Colore / finitura")}</Label>
                  <Input id="tecnico-colore" value={config.colorAndFinish} onChange={scriviIn("colorAndFinish")} />
                </div>
              </div>
              {catalogo && (
                <CatalogReferencePicker
                  companyId={flusso.companyId}
                  verticale={catalogo.verticale}
                  categorie={catalogo.categorie}
                  selectedIds={config.catalogo_reference_ids ?? []}
                  onChange={(ids) => setConfig((prev) => ({ ...prev, catalogo_reference_ids: ids }))}
                />
              )}
            </>
          )}

          {sezione === "dettagli" && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="tecnico-dettagli" className="text-xs">{t("Dettagli tecnici")}</Label>
                <Textarea id="tecnico-dettagli" rows={5} value={config.technicalDetails} onChange={scriviIn("technicalDetails")} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="tecnico-preserva" className="text-xs">{t("Elementi da preservare")}</Label>
                <Textarea id="tecnico-preserva" rows={4} value={config.preserveNotes} onChange={scriviIn("preserveNotes")} />
              </div>
            </>
          )}

          {sezione === "riepilogo" && (
            <QualitaRender value={config.qualita_render} onChange={(qualita_render) => setConfig((prev) => ({ ...prev, qualita_render }))} disabled={flusso.generando} />
          )}
        </div>
      )}
    </PaginaRender>
  );
}

/** Il tipo di intervento si sceglie guardando: la foto è quella che il motore allega per quella scelta. */
function SchedaPreset({ foto, icona: Icona, conFoto, label, descrizione, scelto, onScegli }: {
  foto: { folder: string; filename: string } | null;
  /** Al posto della foto, dove il motore non ne allega una. */
  icona: LucideIcon;
  conFoto: boolean;
  label: string;
  descrizione: string;
  scelto: boolean;
  onScegli: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      aria-pressed={scelto}
      onClick={onScegli}
      className={cn("flex flex-col overflow-hidden rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scelto ? "border-primary ring-2 ring-primary/25" : "hover:border-primary/60")}
    >
      {conFoto && (
        <span className="flex aspect-[4/3] w-full items-center justify-center bg-muted">
          {foto
            ? <ReferenceThumb photo={foto} alt={t("Esempio: {label}", { label: String(label ?? "") })} />
            : <Icona className="h-8 w-8 text-muted-foreground/50" aria-hidden />}
        </span>
      )}
      <span className="block space-y-0.5 p-2">
        <span className="block text-[13px] font-medium leading-tight">{label}</span>
        <span className="block text-xs leading-snug text-muted-foreground max-md:hidden">{descrizione}</span>
      </span>
    </button>
  );
}
