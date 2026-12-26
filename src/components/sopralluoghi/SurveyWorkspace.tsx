import { useSezioniSpente } from "@/hooks/useSezioni";
import { cn } from "@/lib/utils";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import {
  forwardRef,
  lazy,
  Suspense,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { PosizioniCommessaPanel } from "@/components/sopralluoghi/PosizioniCommessaPanel";
import { RigheDelRilievo } from "@/components/sopralluoghi/RigheDelRilievo";
import type { TemplateSchema } from "@/types/surveys";
import {
  ArrowLeft,
  Calendar,
  Camera,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  MapPin,
  Pencil,
  RefreshCw,
  Ruler,
  Search,
  ShieldCheck,
  Copy,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useRenderAiAuthorization } from "@/hooks/useRenderAiAuthorization";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useSurveyDetail, useSurveyReferences } from "@/hooks/useSurveyDetail";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { SurveyPdfTools } from "./SurveyPdfTools";
import { DocumentoDalRilievo, PreventivoInVista } from "./DocumentoDalRilievo";
import { StatoRilievoTelefono } from "./StatoRilievoTelefono";
import { chiaveModifiche, leggiModifiche } from "@/lib/surveys/modificheInAttesa";
import { TipoSopralluogoBadge } from "./TipoSopralluogoBadge";
import { TecnicoDalCommerciale } from "./TecnicoDalCommerciale";
import { RilievoSuCarta } from "./RilievoSuCarta";
// «Schizzo → pianta»: si porta dietro il disegno della pianta, quindi si carica solo quando la scheda lo mostra.
const PiantaDelSopralluogo = lazy(() => import("./PiantaDelSopralluogo"));
import { eSuCarta } from "@/lib/surveys/suCarta";
import { SurveyMediaGallery } from "./SurveyMediaGallery";
import { WindowSurveyVisual } from "./WindowSurveyVisual";
import { isWindowSurvey } from "@/lib/surveys/windowSurvey";
import { isEnergySurvey } from "@/lib/surveys/energySurvey";
import { EnergySurveyVisual } from "./EnergySurveyVisual";
import { energyQuoteHref } from "@/lib/surveys/energyQuote";
import {
  SurveyElementEditor,
  type SurveyEditState,
  type SurveyElementEditorHandle,
} from "./SurveyElementEditor";
import {
  buildSurveyReport,
  dateSurvey,
  surveyLastUpdated,
  surveyAddress,
  SURVEY_STATUS,
  surveyMediaUrl,
  type ReportField,
  type ReportSection,
} from "@/lib/surveys/report";
import {
  surveyElementQuality,
  surveyElementSummary,
  surveyTechnicalIssues,
  type SurveyReportElement,
  type SurveySelection,
} from "@/lib/surveys/workspace";
import type { SurveyElementRow, SurveyMediaRow } from "@/types/surveys";
import { nextSurveyElement } from "@/lib/surveys/elementWorkflow";
import { surveyPdfBrand } from "@/lib/surveys/pdfBrand";
import { SurveyDuplicateDialog } from "./SurveyCopyTools";
import { duplicateSurveyElement } from "@/lib/surveys/duplicateElement";
import { useSurveyAccess } from "@/contexts/SurveyAccessContext";
import { StatoMisure } from "./StatoMisure";
import { misureImprobabili } from "@/lib/surveys/misureImprobabili";
import { SurveyOfficeReview } from "./SurveyOfficeReview";
import { SurveyFieldHandoff } from "./SurveyFieldHandoff";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

function Fields({ fields }: { fields: ReportField[] }) {
  const t = useT();
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {fields.map((f) => (
        <div key={f.key} className="min-w-0">
          <dt className="text-xs text-muted-foreground">
            {f.label}
            {f.required && <span className="sr-only"> {t("(obbligatorio)")}</span>}
          </dt>
          <dd
            className={`mt-1 whitespace-pre-wrap break-words text-sm ${f.missing ? "text-muted-foreground" : "font-medium text-foreground"}`}
          >
            {f.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
function Sections({ sections }: { sections: ReportSection[] }) {
  return (
    <>
      {sections
        .filter((s) => s.fields.length)
        .map((s) => (
          <section key={s.key} className="rounded-xl border bg-card p-4">
            <h4 className="mb-4 text-sm font-semibold text-foreground">
              {s.label}
            </h4>
            <Fields fields={s.fields} />
          </section>
        ))}
    </>
  );
}
function AudioNote({
  url,
  transcription,
  label,
}: {
  url: string | null;
  transcription: string | null;
  label: string;
}) {
  const t = useT();
  return (
    <>
      {transcription && (
        <p dir="auto" className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">
          {t("Nota vocale: {testo}", { testo: transcription })}
        </p>
      )}
      {surveyMediaUrl(url) && (
        <audio
          controls
          preload="none"
          aria-label={label}
          src={surveyMediaUrl(url)!}
          className="mt-3 w-full"
        />
      )}
    </>
  );
}
export type SurveyWorkspaceHandle = {
  requestClose: (close: () => void) => void;
};
type Props = {
  surveyId: string;
  expectedOrderId?: string;
  embedded?: boolean;
  onEdit?: () => void;
};

function PreparaPlanimetria({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const t = useT();
  const { accessLevel } = useFeatureAccess("render_ai");
  const { spenta } = useSezioniSpente();
  if (accessLevel !== "enabled" || spenta("planimetrie")) return null;
  return <Button type="button" variant="outline" className="min-h-10 rounded-xl gap-2" disabled={disabled} onClick={onClick}>
    <Ruler className="h-4 w-4" /> {t("Prepara planimetria")}
  </Button>;
}

export const SurveyWorkspace = forwardRef<SurveyWorkspaceHandle, Props>(
  function SurveyWorkspace(
    { surveyId, expectedOrderId, embedded = false, onEdit },
    ref,
  ) {
    const query = useSurveyDetail(surveyId, expectedOrderId),
      references = useSurveyReferences(query.data?.survey);
    const qc = useQueryClient();
    const [copySource, setCopySource] = useState<SurveyElementRow | null>(null);
    const { effectiveCompany, user } = useAuth(), permissions = usePermissions(), azioniRender = useRenderAiAuthorization();
    const access = useSurveyAccess();
    const solaLettura = permissions.solaLettura || (access.field && !access.canEdit);
    const [tab, setTab] = useState("rilievo"),
      [selection, setSelection] = useState<SurveySelection>({
        kind: "overview",
      });
    const [search, setSearch] = useState(""),
      [showChecks, setShowChecks] = useState(false);
    const [editing, setEditing] = useState<SurveyElementRow | null>(null),
      [editState, setEditState] = useState<SurveyEditState>({
        dirty: false,
        saving: false,
      });
    const editorRef = useRef<SurveyElementEditorHandle>(null);
    const [keepFailed, setKeepFailed] = useState(false);
    const [discardAction, setDiscardAction] = useState<(() => void) | null>(
        null,
      ),
      [savedNotice, setSavedNotice] = useState(false);
    const content = useRef<HTMLDivElement>(null);
    const small = useSottoLarghezza(640);
    const telefono = useIsMobile();
    const [metadataOpen, setMetadataOpen] = useState(false);
    /** «Tutto in una pagina»: ogni elemento con i suoi dati e le sue foto, uno sotto l'altro. */
    const [tuttoAperto, setTuttoAperto] = useState(false);
    const revisione = useRef<HTMLDivElement>(null);
    const riquadro = useRef<HTMLDivElement>(null);
    // Da telefono scorre la pagina, non un riquadro dentro la pagina.
    const inCima = () => { content.current?.scrollTo?.({ top: 0 }); if (riquadro.current && riquadro.current.getBoundingClientRect().top < 0) riquadro.current.scrollIntoView?.({ block: "start" }); };
    const routeTo = useNavigate();
    const tr = useT();
    function navigate(action: () => void) {
      if (editState.saving) return;
      if (editState.dirty) {
        setKeepFailed(false);
        setDiscardAction(() => action);
        return;
      }
      setEditing(null);
      setEditState({ dirty: false, saving: false });
      action();
    }
    useImperativeHandle(ref, () => ({ requestClose: navigate }));
    function choose(next: SurveySelection) {
      navigate(() => {
        setSelection(next);
        setSavedNotice(false);
        setTab("rilievo");
        setSearch("");
        inCima();
      });
    }
    if (!query.allowed)
      return (
        <p role="alert" className="p-6 text-sm">
          {tr("Per consultare il sopralluogo serve il permesso «Sopralluoghi».")}
        </p>
      );
    if (query.isPending)
      return (
        <p role="status" className="p-6 text-sm text-muted-foreground">
          {tr("Carico il sopralluogo…")}
        </p>
      );
    if (query.isError || !query.data)
      return (
        <div
          role="alert"
          className="space-y-3 rounded-2xl border border-orange-200 bg-orange-50 p-6"
        >
          <h2 className="font-semibold">{tr("Sopralluogo non disponibile")}</h2>
          <p className="text-sm">
            {query.error?.message ||
              tr("Controlla l’azienda selezionata e i permessi, poi riprova.")}
          </p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            {tr("Riprova")}
          </Button>
        </div>
      );
    const detail = query.data,
      report = buildSurveyReport(detail),
      { survey } = report;
    // Leggere lo schizzo e confermare i dubbi: chi può modificare il rilievo, finché non è firmato.
    const puoLeggereSchizzo = !solaLettura && !survey.client_signature_at && (!access.field || ["draft", "in_progress"].includes(survey.status));
    const nextEditable = editing
      ? nextSurveyElement(detail, editing.id)
      : undefined;
    const all = report.areas
      .flatMap((a) => a.elements)
      .concat(report.unassigned);
    const selected =
      selection.kind === "element"
        ? all.find((e) => e.id === selection.id)
        : undefined;
    const area =
      selection.kind === "area"
        ? report.areas.find((a) => a.id === selection.id)
        : undefined;
    const groups = [
      ...report.areas.map((a) => ({
        id: a.id,
        name: a.name,
        elements: a.elements,
      })),
      ...(report.unassigned.length
        ? [
            {
              id: "unassigned",
              name: tr("Senza area riconosciuta"),
              elements: report.unassigned,
            },
          ]
        : []),
    ];
    const needle = search.trim().toLocaleLowerCase("it-IT");
    const filtered = groups
      .filter((a) => !area || a.id === area.id)
      .map((a) => ({
        ...a,
        elements: a.elements.filter(
          (e) =>
            !needle ||
            `${a.name} ${e.title} ${surveyElementSummary(e)}`
              .toLocaleLowerCase("it-IT")
              .includes(needle),
        ),
      }));
    const issues = surveyTechnicalIssues(report),
      Heading = embedded ? "h2" : "h1";
    const mediaContext = (m: SurveyMediaRow) =>
      [
        report.areas.find((a) => a.id === m.area_id)?.name,
        all.find((e) => e.id === m.element_id)?.title,
      ]
        .filter(Boolean)
        .join(" · ") || tr("Sopralluogo");
    const ordinal = (e: SurveyReportElement) =>
      String(all.findIndex((x) => x.id === e.id) + 1).padStart(2, "0");
    function startEdit(e: SurveyReportElement) {
      navigate(() => {
        setEditing(detail.elements.find((r) => r.id === e.id)!);
        setSavedNotice(false);
      });
    }
    const index = (
      <nav aria-label={tr("Indice del sopralluogo")} className="space-y-1 p-3">
        <button
          type="button"
          onClick={() => choose({ kind: "overview" })}
          aria-current={selection.kind === "overview" ? "page" : undefined}
          className={`mb-3 flex min-h-10 w-full items-center justify-between rounded-xl px-3 text-left text-sm font-semibold ${selection.kind === "overview" ? "bg-orange-50 text-primary dark:bg-orange-500/15" : "text-muted-foreground hover:bg-muted"}`}
        >
          <span>{tr("Riepilogo")}</span>
          <span className="text-xs">{all.length}</span>
        </button>
        {groups.map((a) => (
          <div key={a.id} className="pb-3">
            <button
              type="button"
              onClick={() =>
                a.id === "unassigned"
                  ? choose({ kind: "overview" })
                  : choose({ kind: "area", id: a.id })
              }
              aria-current={area?.id === a.id ? "page" : undefined}
              className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-xs font-semibold text-muted-foreground hover:bg-muted"
            >
              <span dir="auto">{a.name}</span>
              <span>{a.elements.length}</span>
            </button>
            {a.elements.map((e) => (
              <button
                type="button"
                key={e.id}
                aria-label={tr("Vai a {nome}", { nome: e.title })}
                aria-current={selected?.id === e.id ? "page" : undefined}
                onClick={() => choose({ kind: "element", id: e.id })}
                className={`flex min-h-10 w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${selected?.id === e.id ? "bg-orange-50 font-medium text-primary dark:bg-orange-500/15" : "text-muted-foreground hover:bg-muted"}`}
              >
                <span className="mt-0.5 shrink-0 text-[10px] text-muted-foreground">
                  {ordinal(e)}
                </span>
                <span className="min-w-0 break-words">{e.title}</span>
                {surveyElementQuality(detail, e).missing > 0 && (
                  <span
                    className="ml-auto mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500"
                    aria-label={tr("Dati mancanti")}
                  />
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
    );
    function row(e: SurveyReportElement) {
      const q = surveyElementQuality(detail, e);
      const foto = q.media.filter((m) => ["photo", "annotated_photo", "sketch"].includes(m.type));
      const strane = misureImprobabili(detail.template.schema.element_types.find((x) => x.key === e.element_type), e.values);
      return (
        <div key={e.id} className="border-b last:border-0">
        <button
          type="button"
          onClick={() => choose({ kind: "element", id: e.id })}
          aria-label={tr("Apri {nome}", { nome: e.title })}
          className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-xs font-semibold text-muted-foreground">
            {ordinal(e)}
          </span>
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block text-sm font-semibold text-foreground">
              {e.title}
              <span className="ms-2 font-normal text-muted-foreground">{tr("Qtà {n}", { n: e.quantity ?? "—" })}</span>
            </span>
            <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground">
              {surveyElementSummary(e)}
            </span>
            {q.missingFields.length > 0 && (
              <span className="mt-0.5 block text-xs font-medium text-orange-800 dark:text-orange-300">
                {tr("Manca: {cosa}", { cosa: q.missingFields.slice(0, 4).map((f) => f.label).join(", ") + (q.missingFields.length > 4 ? ` +${q.missingFields.length - 4}` : "") })}
              </span>
            )}
            {strane.map((m) => (
              <span key={m.key} className="mt-0.5 block text-xs font-medium text-orange-800 dark:text-orange-300">{tr(m.label)}: {tr(m.frase, m.dati)}</span>
            ))}
          </span>
          {!tuttoAperto && (
            <span className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground md:flex">
              <Camera className="h-3.5 w-3.5" />
              {foto.length}
            </span>
          )}
          <span
            className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-medium max-sm:hidden ${q.missing ? "bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-200" : "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200"}`}
          >
            {q.missing ? tr("{n} da completare", { n: q.missing }) : tr("Dati compilati")}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
        {tuttoAperto && (
          <div className="space-y-3 px-4 pb-4 sm:ps-16">
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-4">
              {e.sections.filter((x) => x.key !== "rv_summary").flatMap((x) => x.fields).filter((f) => !f.missing).map((f) => (
                <div key={f.key} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{f.label}</dt>
                  <dd className="break-words font-medium">{f.value}</dd>
                </div>
              ))}
            </dl>
            {e.notes && <p dir="auto" className="whitespace-pre-wrap text-sm text-muted-foreground">{e.notes}</p>}
            {foto.length > 0 && <SurveyMediaGallery media={foto} />}
          </div>
        )}
        </div>
      );
    }
    // Da telefono, nella pagina dell'ufficio: la testata di tutte le pagine e i comandi nel «⋯».
    const daPagina = telefono && !embedded && !access.field;
    const vaiA = (value: string) => navigate(() => {
      setTab(value as typeof tab);
      inCima();
    });
    const comandi = <>
              {access.field && !solaLettura && !embedded && onEdit && !eSuCarta(survey) && <Button variant="outline" className="min-h-11 rounded-xl" onClick={()=>navigate(onEdit)}>{tr("Compila")}</Button>}
              <SurveyPdfTools
                detail={detail}
                companyName={effectiveCompany?.name || "Azienda"}
                brand={surveyPdfBrand(effectiveCompany)}
                references={references.data}
                compact={access.field && small}
                disabled={
                  references.isPending || editState.dirty || editState.saving
                }
              />
              {!access.field && !solaLettura && permissions.canViewRenderAi && azioniRender.genera && survey.status !== "cancelled" && !survey.deleted_at &&
                <PreparaPlanimetria disabled={editState.dirty || editState.saving}
                  onClick={() => navigate(() => routeTo(percorsiPlanimetrie.dalSopralluogo(survey.id, survey.order_id)))} />}
              {access.field && access.canEdit && <SurveyFieldHandoff compact={small} detail={detail} disabled={editState.dirty || editState.saving}/>}
              {!access.field && !solaLettura && ["fotovoltaico", "climatizzazione"].includes(detail.template.category) && <Button variant="outline" className="min-h-11 rounded-xl" disabled={editState.dirty || editState.saving} onClick={()=>navigate(()=>routeTo(energyQuoteHref(detail)))}>{tr("Prepara preventivo dal rilievo")}</Button>}
              {!access.field && !solaLettura && <DocumentoDalRilievo detail={detail} disabled={editState.dirty || editState.saving} />}
              {!access.field && <TecnicoDalCommerciale survey={survey} disabled={editState.dirty || editState.saving} />}
              {!access.field && !survey.deleted_at && <NuovaAttivitaCollegata kind="surveys" id={survey.id} className="min-h-10 rounded-xl max-sm:w-10" />}
              {!daPagina && !access.field && !solaLettura && onEdit && !eSuCarta(survey) && (
                <Button
                  variant={["draft", "in_progress"].includes(survey.status) ? "default" : "outline"}
                  className="min-h-10 rounded-xl gap-2 sm:order-first"
                  onClick={() => navigate(onEdit)}
                >
                  <Pencil className="h-4 w-4" />
                  {tr("Modifica")}
                </Button>
              )}
              {embedded && (
                <Button
                  asChild
                  variant="ghost"
                  className="hidden min-h-10 rounded-xl gap-2 sm:inline-flex"
                  disabled={editState.dirty || editState.saving}
                >
                  <Link
                    to={`/azienda/sopralluoghi/${surveyId}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(() =>
                        routeTo(`/azienda/sopralluoghi/${surveyId}`),
                      );
                    }}
                  >
                    <ExternalLink className="h-4 w-4" />
                    {tr("Apri pagina")}
                  </Link>
                </Button>
              )}
    </>;
    // A rilievo finito il pulsante pieno è il preventivo: «Modifica» passa nel «⋯».
    const finito = ["completed", "reviewed", "signed"].includes(survey.status);
    const modifica = !solaLettura && onEdit && !eSuCarta(survey) ? { etichetta: tr("Modifica"), icona: Pencil, onClick: () => navigate(onEdit) } : undefined;
    const rimaste = telefono && !!user?.id && !survey.client_signature_at && !!leggiModifiche(chiaveModifiche(user.id, survey.id));
    return (
      <>
      {daPagina && <TestataScheda titolo={detail.template.name} icona={ClipboardList} azioni={comandi}
        indietro={{ etichetta: tr("Tutti i sopralluoghi"), onClick: () => navigate(() => routeTo("/azienda/sopralluoghi")) }}
        altre={finito && modifica ? [{ etichetta: modifica.etichetta, icona: Pencil, onSelect: modifica.onClick }] : []}
        nuovo={finito ? undefined : modifica} />}
      {telefono && <StatoRilievoTelefono surveyId={survey.id} soloSeSospeso daSalvare={rimaste} onRiprova={() => { if (onEdit) navigate(onEdit); }} />}
      {daPagina && <div className="mt-2 empty:hidden"><PreventivoInVista detail={detail} energia={() => navigate(() => routeTo(energyQuoteHref(detail)))} /></div>}
      {daPagina && <Tabs value={tab} onValueChange={vaiA} className="eic-workspace mb-3 mt-3"><div className="eic-barra-fissa">
        <WorkspaceTabs label={tr("Contenuti sopralluogo")} selected={tab} onCambia={vaiA} items={[
          { id: "rilievo", label: tr("Rilievo") }, { id: "allegati", label: `${tr("Foto")} (${report.media.length})` }, { id: "note", label: tr("Note e firma") },
        ]} /></div></Tabs>}
      <div
        ref={telefono ? riquadro : undefined}
        className={`flex min-h-0 flex-col overflow-clip bg-muted/20 ${embedded ? "h-full" : "mx-auto h-[calc(100dvh-7rem)] min-h-[28rem] max-w-7xl rounded-2xl border max-sm:min-h-0"} ${daPagina ? "!h-auto scroll-mt-32" : ""}`}
      >
        <header
          className={`shrink-0 border-b bg-card px-3 py-3 sm:px-5 sm:py-4 ${embedded ? "pr-12 sm:pr-14" : ""}`}
        >
          {!embedded && !daPagina && (
            <Link
              to={access.field ? "/campo/sopralluoghi" : "/azienda/sopralluoghi"}
              onClick={(e) => {
                e.preventDefault();
                navigate(() => routeTo(access.field ? "/campo/sopralluoghi" : "/azienda/sopralluoghi"));
              }}
              className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground"
            >
              <ArrowLeft className="h-3 w-3" />
              {tr("Tutti i sopralluoghi")}
            </Link>
          )}
          <div className="space-y-3">
            <div className="w-full min-w-0">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium tabular-nums text-muted-foreground">
                  {survey.code}
                </span>
                <TipoSopralluogoBadge tipo={survey.tipo} />
                <Badge
                  variant="outline"
                  title={tr("Stato amministrativo: non certifica misure o allegati")}
                  className="rounded-full text-[10px]"
                >
                  {survey.status === "completed" ? tr("Da revisionare") : SURVEY_STATUS[survey.status] ? tr(SURVEY_STATUS[survey.status]) : survey.status}
                </Badge>
              </div>
              {daPagina ? null : <Heading dir="auto" className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                {detail.template.name}
              </Heading>}
            </div>
            {!daPagina && <div className="flex flex-wrap items-center gap-2">{comandi}</div>}
          </div>
          <details
            open={!small || metadataOpen}
            onToggle={(e) => {
              if (small) setMetadataOpen(e.currentTarget.open);
            }}
          >
            <summary
              hidden={!small}
              className="mt-2 cursor-pointer py-1 text-xs text-muted-foreground"
            >
              {tr("Indirizzo e appuntamento")}
            </summary>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              <span dir="auto" className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-orange-500" />
                {surveyAddress(survey)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                {dateSurvey(survey.scheduled_at, true)}
              </span>
              {references.isPending ? (
                <span role="status">{tr("Carico contatto e incaricati…")}</span>
              ) : references.isError ? (
                <button
                  type="button"
                  role="alert"
                  className="segno-avviso text-orange-800 underline"
                  onClick={() => void references.refetch()}
                >
                  {tr("Riferimenti non disponibili · riprova")}
                </button>
              ) : (
                <>
                  <span dir="auto" className="font-medium text-foreground">
                    {references.data?.reference ||
                      tr("Nessun cliente o contatto collegato")}
                  </span>
                  <span dir="auto">
                    {references.data?.assignees.length
                      ? references.data.assignees.join(", ")
                      : tr("Nessun incaricato registrato")}
                  </span>
                </>
              )}
              {survey.order_id && !expectedOrderId && !access.field && (
                <Link
                  className="inline-flex items-center gap-1 text-primary"
                  to={`/azienda/ordini/${survey.order_id}?tab=cantiere&vista_cantiere=sopralluoghi`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(() =>
                      routeTo(
                        `/azienda/ordini/${survey.order_id}?tab=cantiere&vista_cantiere=sopralluoghi`,
                      ),
                    );
                  }}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  {tr("Vedi commessa")}
                </Link>
              )}
            </div>
          </details>
        </header>
        <Tabs
          value={tab}
          onValueChange={vaiA}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div
            data-testid="survey-fixed-navigation"
            className={cn("flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-3 py-2 sm:px-5", daPagina && "py-0")}
          >
            {!daPagina && <TabsList
              aria-label={tr("Contenuti sopralluogo")}
              className="h-auto flex-wrap justify-start gap-1 rounded-xl bg-muted p-1"
            >
              <TabsTrigger value="rilievo" className="min-h-9 rounded-lg">
                {small ? tr("Rilievo") : tr("Dati e rilievi")}
              </TabsTrigger>
              <TabsTrigger value="allegati" className="min-h-9 rounded-lg">
                {small ? tr("Foto") : tr("Foto e allegati")} ({report.media.length})
              </TabsTrigger>
              <TabsTrigger value="note" className="min-h-9 rounded-lg">
                {tr("Note e firma")}
              </TabsTrigger>
            </TabsList>}
            <button
              type="button"
              onClick={() =>
                navigate(() => {
                  setShowChecks((v) => !v);
                  inCima();
                })
              }
              aria-expanded={showChecks}
              aria-label={
                small
                  ? tr("Controllo dati · {n} verifiche", { n: issues.length })
                  : undefined
              }
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs ${issues.length ? "text-orange-800 hover:bg-orange-50" : "text-muted-foreground hover:bg-muted/50"}`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {(!small || daPagina) &&
                (issues.length
                  ? report.missingPhotos
                    ? tr("{campi} campi · {foto} foto richieste mancanti", { campi: report.missingFields, foto: report.missingPhotos })
                    : tr("{n} campi da completare", { n: report.missingFields })
                  : tr("Controllo dati"))}
              <ChevronRight
                className={`${small ? "hidden" : ""} h-3 w-3 transition-transform motion-reduce:transition-none ${showChecks ? "rotate-90" : ""}`}
              />
            </button>
          </div>
          <div className="flex min-h-0 flex-1">
            {tab === "rilievo" && (
              <aside className="hidden w-56 shrink-0 overflow-y-auto border-r bg-card/60 lg:block">
                {index}
              </aside>
            )}
            <div
              ref={content}
              data-testid="survey-scroll-content"
              className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5"
            >
              {showChecks && (
                <section className="mb-4 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-100">
                  <h3 className="font-semibold">
                    {tr("Stato dei dati, distinto dallo stato «{stato}»", { stato: SURVEY_STATUS[survey.status] ? tr(SURVEY_STATUS[survey.status]) : "" })}
                  </h3>
                  <p className="mt-1">
                    {tr("{campi} campi obbligatori da completare · {foto} foto richieste mancanti.", { campi: report.missingFields, foto: report.missingPhotos })}
                  </p>
                  {issues.length > 0 && (
                    <ul className="mt-2 list-inside list-disc space-y-1 text-xs">
                      {issues.map((issue, i) => (
                        <li key={`${i}:${issue}`}>{issue}</li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-xs">
                    {survey.client_signature_at
                      ? tr("Firma presente")
                      : tr("Firma non presente")}{" "}
                    · {tr("{n} allegati. La compilazione non equivale alla verifica tecnica; la firma non è obbligatoria per ogni tipo di sopralluogo.", { n: report.media.length })}
                  </p>
                </section>
              )}
              <TabsContent value="rilievo" className="mt-0 space-y-4">
                {access.field && <SurveyOfficeReview detail={detail}/>}
                {!selected && !area && !eSuCarta(survey) && <StatoMisure detail={detail} incaricati={access.field ? undefined : references.data?.assignees}
                  onRevisione={!access.field && !solaLettura && survey.status === "completed" ? () => revisione.current?.scrollIntoView({ behavior: "smooth", block: "start" }) : undefined} />}
                {/* Su carta (lotto 8): le foto e i PDF del foglio sono il rilievo. */}
                {eSuCarta(survey) && <RilievoSuCarta detail={detail} canEdit={!solaLettura && !survey.client_signature_at && (!access.field || ["draft", "in_progress"].includes(survey.status))} />}
                {eSuCarta(survey) && <Suspense fallback={null}><PiantaDelSopralluogo detail={detail} canEdit={puoLeggereSchizzo} ufficio={!access.field} /></Suspense>}
                {!access.field && <RigheDelRilievo surveyId={survey.id} orderId={survey.order_id} />}
                {survey.order_id && (
                  <PosizioniCommessaPanel
                    surveyId={survey.id}
                    schema={((survey as { template_schema_snapshot?: TemplateSchema | null }).template_schema_snapshot ?? detail.template.schema) as TemplateSchema}
                    canEdit={!solaLettura}
                  />
                )}
                {(!access.field || selected || area) && <details className="rounded-xl border bg-card lg:hidden">
                  <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
                    {tr("Vai a un ambiente o elemento")}
                  </summary>
                  {index}
                </details>}
                {selected ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => choose({ kind: "overview" })}
                        className="inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-primary"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        {tr("Tutti gli elementi")}
                      </button>
                      <span dir="auto" className="text-xs text-muted-foreground">
                        {report.areas.find((a) => a.id === selected.area_id)
                          ?.name || tr("Senza area riconosciuta")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 dir="auto" className="text-lg font-semibold text-foreground">
                          {selected.title}
                        </h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {surveyElementSummary(selected)} · {tr("Quantità {n}", { n: selected.quantity ?? "" })}
                        </p>
                      </div>
                      {!solaLettura &&
                        !survey.client_signature_at &&
                        survey.status !== "signed" &&
                        !editing &&
                        detail.template.schema.element_types.some(
                          (t) => t.key === selected.element_type,
                        ) && (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              className="gap-2 rounded-xl"
                              onClick={() =>
                                setCopySource(
                                  detail.elements.find(
                                    (e) => e.id === selected.id,
                                  ) ?? null,
                                )
                              }
                            >
                              <Copy className="h-4 w-4" />
                              {tr("Duplica")}
                            </Button>
                            <Button
                              variant="outline"
                              className="gap-2 rounded-xl"
                              onClick={() => startEdit(selected)}
                            >
                              <Pencil className="h-4 w-4" />
                              {tr("Modifica elemento")}
                            </Button>
                          </div>
                        )}
                    </div>
                    {savedNotice && (
                      <p
                        role="status"
                        className="rounded-xl bg-blue-50 p-3 text-sm text-blue-800"
                      >
                        {tr("Elemento salvato. Riepilogo e PDF useranno le misure aggiornate.")}
                      </p>
                    )}
                    {editing ? (
                      <SurveyElementEditor
                        ref={editorRef}
                        key={`${editing.id}:${editing.updated_at}`}
                        detail={detail}
                        element={editing}
                        onStateChange={setEditState}
                        onCancel={() => navigate(() => {})}
                        onSaved={() => {
                          setEditing(null);
                          setEditState({ dirty: false, saving: false });
                          setSavedNotice(true);
                        }}
                        nextLabel={
                          nextEditable?.element_label ||
                          detail.template.schema.element_types.find(
                            (t) => t.key === nextEditable?.element_type,
                          )?.label
                        }
                        onNext={
                          nextEditable
                            ? () => {
                                setSelection({
                                  kind: "element",
                                  id: nextEditable.id,
                                });
                                setEditing(nextEditable);
                                setEditState({ dirty: false, saving: false });
                                setSavedNotice(false);
                                inCima();
                              }
                            : undefined
                        }
                      />
                    ) : (
                      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
                        <div className="space-y-4">
                          {(() => {
                            const type =
                              detail.template.schema.element_types.find(
                                (t) => t.key === selected.element_type,
                              );
                            return type && isWindowSurvey(type) ? (
                              <WindowSurveyVisual
                                type={type}
                                headerValues={detail.survey.header_data}
                                values={selected.values}
                                quantity={selected.quantity}
                                media={detail.media.filter(
                                  (m) => m.element_id === selected.id,
                                )}
                              />
                            ) : type && isEnergySurvey(type) ? <EnergySurveyVisual type={type} values={selected.values}/> : null;
                          })()}
                          <Sections
                            sections={selected.sections.filter(
                              (s) => s.key !== "rv_summary",
                            )}
                          />
                          {selected.notes && (
                            <p dir="auto" className="whitespace-pre-wrap rounded-xl border bg-card p-4 text-sm text-muted-foreground">
                              {selected.notes}
                            </p>
                          )}
                          <AudioNote
                            url={selected.audio_url}
                            transcription={selected.audio_transcription}
                            label={tr("Nota vocale: {testo}", { testo: selected.title })}
                          />
                        </div>
                        <section className="space-y-3">
                          <h4 className="text-sm font-semibold text-foreground">
                            {tr("Foto e allegati dell’elemento")}
                          </h4>
                          <SurveyMediaGallery
                            media={detail.media.filter(
                              (m) => m.element_id === selected.id,
                            )}
                            emptyText={tr("Nessuna foto o allegato collegato a questo elemento.")}
                          />
                          {surveyElementQuality(
                            detail,
                            selected,
                          ).missingPhotos.map((p) => (
                            <p
                              key={p.key}
                              className="rounded-lg bg-orange-50 p-3 text-xs text-orange-900"
                            >
                              {tr("Foto richiesta da aggiungere: {nome}", { nome: p.label })}
                            </p>
                          ))}
                        </section>
                      </div>
                    )}
                    {(survey.client_signature_at ||
                      survey.status === "signed") && (
                      <p className="text-xs text-muted-foreground">
                        {tr("Rilievo sottoscritto: consultazione disponibile, modifica rapida disattivata per preservare l’originale.")}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 dir="auto" className="text-base font-semibold text-foreground">
                          {area?.name || tr("Il rilievo in sintesi")}
                        </h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {area
                            ? tr(area.elements.length === 1 ? "{n} elemento" : "{n} elementi", { n: area.elements.length })
                            : `${tr(report.areas.length === 1 ? "{n} ambiente" : "{n} ambienti", { n: report.areas.length })} · ${tr(all.length === 1 ? "{n} elemento" : "{n} elementi", { n: all.length })} · ${tr("{n} allegati", { n: report.media.length })}`}{" "}
                          {solaLettura
                            ? tr("· apri una voce per consultare misure e foto.")
                            : tr("· apri una voce per misure, foto e modifica.")}
                        </p>
                      </div>
                      {area && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => choose({ kind: "overview" })}
                        >
                          {tr("Tutti gli ambienti")}
                        </Button>
                      )}
                    </div>
                    {area ? (
                      <section className="rounded-xl border bg-card p-4">
                        <Fields fields={area.fields} />
                        {area.notes && (
                          <p dir="auto" className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                            {area.notes}
                          </p>
                        )}
                        <AudioNote
                          url={area.audio_url}
                          transcription={area.audio_transcription}
                          label={tr("Nota vocale: {testo}", { testo: area.name })}
                        />
                        <div className="mt-3">
                          <Suspense fallback={null}>
                            <PiantaDelSopralluogo detail={detail} area={detail.areas.find((a) => a.id === area.id)} canEdit={puoLeggereSchizzo} ufficio={!access.field} />
                          </Suspense>
                        </div>
                        {detail.media.some(
                          (m) => m.area_id === area.id && !m.element_id,
                        ) && (
                          <div className="mt-4">
                            <SurveyMediaGallery
                              media={detail.media.filter(
                                (m) => m.area_id === area.id && !m.element_id,
                              )}
                            />
                          </div>
                        )}
                      </section>
                    ) : (
                      <details className="rounded-xl border bg-card">
                        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-muted-foreground">
                          {tr("Immobile, colori e accesso · dettagli generali")}
                        </summary>
                        <div className="grid gap-3 border-t p-3 md:grid-cols-2">
                          <Sections sections={report.header} />
                        </div>
                      </details>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-0 flex-1 basis-56">
                      <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        aria-label={tr("Cerca nel sopralluogo")}
                        placeholder={tr("Cerca ambiente, elemento o materiale…")}
                        className="h-10 rounded-xl bg-card pl-9"
                      />
                    </div>
                    {all.length > 0 && (
                      <Button type="button" variant="outline" className="min-h-10 rounded-xl gap-2" aria-pressed={tuttoAperto} onClick={() => setTuttoAperto((v) => !v)}>
                        <ClipboardList className="h-4 w-4" />
                        {tuttoAperto ? tr("Mostra solo la sintesi") : tr("Tutto in una pagina")}
                      </Button>
                    )}
                    </div>
                    {!all.length && (
                      <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
                        {tr("Nessun elemento registrato.")}
                        {!report.areas.length && ` ${tr("Nessuna area registrata.")}`}
                      </p>
                    )}
                    {filtered
                      .filter((a) => a.elements.length > 0)
                      .map((a) => (
                        <section
                          key={a.id}
                          className="overflow-hidden rounded-xl border bg-card"
                        >
                          <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2.5">
                            <h4 dir="auto" className="text-sm font-semibold text-foreground">
                              {a.name}
                            </h4>
                            <span className="text-xs text-muted-foreground">
                              {tr(a.elements.length === 1
                                ? "{n} elemento"
                                : "{n} elementi", { n: a.elements.length })}
                            </span>
                          </div>
                          {a.elements.map(row)}
                        </section>
                      ))}
                    {!!needle && !filtered.some((a) => a.elements.length) && (
                      <p className="p-4 text-sm text-muted-foreground">
                        {tr("Nessun elemento corrisponde alla ricerca.")}{" "}
                        <button
                          className="text-primary underline"
                          onClick={() => setSearch("")}
                        >
                          {tr("Azzera ricerca")}
                        </button>
                      </p>
                    )}
                    {!access.field && !area && <div ref={revisione}><SurveyOfficeReview detail={detail}/></div>}
                    <p className="text-[11px] text-muted-foreground">
                      {tr("Aggiornato {data} · i dati mancanti restano evidenziati, non vengono stimati.", { data: dateSurvey(surveyLastUpdated(detail), true) })}
                    </p>
                  </>
                )}
              </TabsContent>
              <TabsContent value="allegati" className="mt-0">
                <SurveyMediaGallery
                  media={report.media}
                  context={mediaContext}
                  emptyText={tr("Nessuna foto o allegato registrato. Non vengono mostrate immagini dimostrative.")}
                />
              </TabsContent>
              <TabsContent value="note" className="mt-0 space-y-4">
                <section className="rounded-xl border bg-card p-5">
                  <h3 className="mb-3 font-semibold text-foreground">
                    {tr("Note generali")}
                  </h3>
                  <p dir="auto" className="whitespace-pre-wrap break-words text-sm text-foreground">
                    {survey.notes || tr("Nessuna nota registrata.")}
                  </p>
                  <AudioNote
                    url={survey.general_audio_url}
                    transcription={survey.general_audio_transcription}
                    label={tr("Audio generale")}
                  />
                </section>
                <section className="rounded-xl border bg-card p-5">
                  <h3 className="mb-3 font-semibold text-foreground">
                    {survey.client_signature_at ? tr("Firma registrata") : tr("Firma cliente")}
                  </h3>
                  {survey.client_signature_at ? (
                    <>
                      <p dir="auto" className="text-sm">
                        {survey.client_signature_name ||
                          tr("Firmatario non indicato")}{" "}
                        · {dateSurvey(survey.client_signature_at, true)}
                      </p>
                      {surveyMediaUrl(survey.client_signature_url) && (
                        <img
                          src={surveyMediaUrl(survey.client_signature_url)!}
                          alt={tr("Firma registrata del cliente")}
                          className="mt-3 max-h-24 max-w-full border bg-card p-2"
                        />
                      )}
                      <p className="mt-2 text-xs text-muted-foreground">
                        {tr("La consultazione non modifica né ricrea la firma.")}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {tr("Nessuna firma registrata.")}
                    </p>
                  )}
                </section>
              </TabsContent>
            </div>
          </div>
        </Tabs>
        {copySource &&
          !solaLettura &&
          !survey.client_signature_at &&
          survey.status !== "signed" &&
          !editing && (
            <SurveyDuplicateDialog
              detail={detail}
              source={copySource}
              onClose={() => setCopySource(null)}
              onConfirm={async (request) => {
                if (
                  !effectiveCompany?.id ||
                  editState.saving ||
                  editState.dirty
                )
                  throw new Error(tr("Chiudi prima le modifiche in corso."));
                const created = await duplicateSurveyElement(
                  detail,
                  copySource,
                  request,
                  effectiveCompany.id,
                );
                qc.setQueriesData(
                  { queryKey: ["sopralluogo", survey.id] },
                  (
                    old: import("@/lib/api/surveys").SurveyDetail | undefined,
                  ) =>
                    old?.survey.company_id === effectiveCompany.id
                      ? {
                          ...old,
                          elements: old.elements.some(
                            (e) => e.id === created.id,
                          )
                            ? old.elements
                            : [...old.elements, created],
                        }
                      : old,
                );
                void qc.invalidateQueries({
                  queryKey: ["sopralluogo", survey.id],
                });
                setCopySource(null);
                setSelection({ kind: "element", id: created.id });
                setEditing(created);
                setSavedNotice(false);
                inCima();
              }}
            />
          )}
        <AlertDialog
          open={!!discardAction}
          onOpenChange={(open) => {
            if (!open) setDiscardAction(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{tr("Hai modifiche non salvate")}</AlertDialogTitle>
              <AlertDialogDescription>
                {tr("Puoi continuare, conservare la bozza su questo browser o scartarla. I dati già salvati non cambiano.")}
              </AlertDialogDescription>
              {keepFailed && (
                <p role="alert" className="text-sm text-orange-900">
                  {tr("La bozza non può essere conservata completamente. Torna alla scheda: controlla le foto ancora da caricare e gli avvisi sul salvataggio locale.")}
                </p>
              )}
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tr("Continua a modificare")}</AlertDialogCancel>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (!editorRef.current?.keepDraft()) {
                    setKeepFailed(true);
                    return;
                  }
                  const action = discardAction;
                  setDiscardAction(null);
                  setEditing(null);
                  setEditState({ dirty: false, saving: false });
                  action?.();
                }}
              >
                {tr("Conserva bozza e chiudi")}
              </Button>
              <AlertDialogAction
                onClick={() => {
                  const action = discardAction;
                  editorRef.current?.discardDraft();
                  setDiscardAction(null);
                  setEditing(null);
                  setEditState({ dirty: false, saving: false });
                  action?.();
                }}
              >
                {tr("Scarta modifiche")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      </>
    );
  },
);
