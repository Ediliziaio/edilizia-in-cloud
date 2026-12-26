import { isEnergySurvey } from "@/lib/surveys/energySurvey";
import { surveyPhotoPlacement } from "@/lib/surveys/photoPlacement";
import { EnergySurveyVisual } from "./EnergySurveyVisual";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useSurveyAccess } from "@/contexts/SurveyAccessContext";
import type { SurveyDetail } from "@/lib/api/surveys";
import type { SurveyElementRow, SurveyMediaRow } from "@/types/surveys";
import { SectionRenderer } from "@/components/surveys/engine/SectionRenderer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Save,
  Loader2,
  ArrowRight,
  Camera,
  ClipboardCheck,
  ChevronDown,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { saveSurveyElement } from "@/lib/surveys/saveElement";
import type { SurveyElementDraft } from "@/lib/surveys/workspace";
import {
  isWindowSurvey,
  windowSurveyDraftValues,
  windowSurveySections,
} from "@/lib/surveys/windowSurvey";
import { WindowSurveyVisual } from "./WindowSurveyVisual";
import { DoorConfigurationPicker } from "./DoorConfigurationPicker";
import { SurveyCommonCopy } from "./SurveyCopyTools";
import { applyCommonSurveyValues } from "@/lib/surveys/copyElement";
import { flattenWindowFields } from "@/lib/surveys/windowSurvey";
import {
  surveySchemaKey,
  type PendingSurveyAnnotation,
} from "@/lib/surveys/elementDraft";
import { useSurveyElementDraft } from "@/hooks/useSurveyElementDraft";
import { SurveyDraftRecovery } from "./SurveyDraftRecovery";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import {
  SurveyElementPhotos,
  type SurveyPhotoState,
} from "./SurveyElementPhotos";
import {
  SURVEY_ELEMENT_STEPS as MOBILE_STEPS,
  sectionsForSurveyStep,
  surveyProductGuide,
  surveyElementReview,
  visibleSurveySections,
} from "@/lib/surveys/elementWorkflow";
import { misureImprobabili } from "@/lib/surveys/misureImprobabili";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { AvanzamentoElementi } from "./AvanzamentoElementi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type SurveyEditState = { dirty: boolean; saving: boolean };
export type SurveyElementEditorHandle = {
  discardDraft: () => void;
  keepDraft: () => boolean;
};
export const SurveyElementEditor = forwardRef<
  SurveyElementEditorHandle,
  {
    detail: SurveyDetail;
    element: SurveyElementRow;
    onStateChange: (state: SurveyEditState) => void;
    onCancel: () => void;
    onSaved: () => void;
    onNext?: (saved: SurveyElementRow) => void;
    nextLabel?: string;
  }
>(function SurveyElementEditor(
  { detail, element, onStateChange, onCancel, onSaved, onNext, nextLabel },
  ref,
) {
  const t = useT();
  const [initial] = useState<SurveyElementDraft>(() => ({
    values: structuredClone(element.values ?? {}),
    quantity: element.quantity,
    notes: element.notes,
    element_label: element.element_label,
  }));
  const [draft, setDraft] = useState(initial),
    [saving, setSaving] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [pendingNote, setPendingNote] = useState(false);
  const [photoState, setPhotoState] = useState<SurveyPhotoState>({
    pending: 0,
    busy: false,
  });
  const [uploadedMedia, setUploadedMedia] = useState<SurveyMediaRow[]>([]);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [annotation, setAnnotation] = useState<PendingSurveyAnnotation | null>(
      null,
    ),
    [resumeAnnotation, setResumeAnnotation] =
      useState<PendingSurveyAnnotation | null>(null),
    [visualEpoch, setVisualEpoch] = useState(0);
  const compact = useSottoLarghezza(1024);
  const telefono = useIsMobile();
  const inLinea = useOnlineStatus();
  const [mobileStep, setMobileStep] = useState(0),
    [previewOpen, setPreviewOpen] = useState(false);

  const modified =
    JSON.stringify(draft) !== JSON.stringify(initial) || pendingNote;
  const needsSave = modified || uploadedMedia.length > 0;
  const { effectiveCompany, user } = useAuth(), permissions = usePermissions(), access = useSurveyAccess();
  // Campo access is granted to this assigned survey, never via an office-wide permission.
  const solaLettura = access.field ? !access.canEdit : permissions.solaLettura;
  const canViewSopralluoghi = access.field || permissions.canViewSopralluoghi;
  const qc = useQueryClient();
  const inFlight = useRef(false);
  const type = detail.template.schema.element_types.find(
    (et) => et.key === element.element_type,
  );
  const locked =
    !!detail.survey.client_signature_at || detail.survey.status === "signed";
  const schema = surveySchemaKey(detail.template.schema);
  const local = useSurveyElementDraft({
    scope:
      user?.id && effectiveCompany?.id
        ? {
            userId: user.id,
            companyId: effectiveCompany.id,
            surveyId: detail.survey.id,
            elementId: element.id,
          }
        : null,
    base: initial,
    baseUpdatedAt: element.updated_at,
    schema,
    draft,
    annotation,
    dirty: modified,
    enabled:
      !solaLettura &&
      canViewSopralluoghi &&
      !locked &&
      effectiveCompany?.id === detail.survey.company_id,
  });
  const dirty = modified || !!local.recovery || photoState.pending > 0;
  const discardLocal = local.discard,
    persistLocal = local.persistNow;
  const busy = saving || photoState.busy;
  const media = [
    ...detail.media,
    ...uploadedMedia.filter(
      (m) => !detail.media.some((old) => old.id === m.id),
    ),
  ];
  useImperativeHandle(
    ref,
    () => ({
      discardDraft: discardLocal,
      keepDraft: () => {
        if (photoState.pending || photoState.busy) {
          setError(
            t(
              "Le foto da caricare non sono incluse nella bozza: caricale o rimuovile prima di conservare e chiudere.",
            ),
          );
          return false;
        }
        return persistLocal();
      },
    }),
    [discardLocal, persistLocal, photoState.pending, photoState.busy, t],
  );
  const allSections = (type ? windowSurveySections(type) : []).map((s) =>
    type?.key === "portoncino_blindato"
      ? {
          ...s,
          fields: s.fields.filter(
            (f) => !["apertura", "tipologia"].includes(f.key),
          ),
        }
      : type?.key === "zanzariera_standalone" && draft.values.rv_zan_direction
        ? { ...s, fields: s.fields.filter((f) => f.key !== "tipo") }
        : s,
  );
  allSections.sort(
    (a, b) => Number(b.key === "rv_door") - Number(a.key === "rv_door"),
  );
  const activeSections =
    compact && (isWindowSurvey(type) || isEnergySurvey(type))
      ? visibleSurveySections(
          sectionsForSurveyStep(allSections, mobileStep),
          draft.values,
        )
      : allSections;
  const review = type
    ? surveyElementReview(
        type,
        draft.values,
        new Set(
          media
            .filter(
              (m) =>
                m.element_id === element.id &&
                ["photo", "annotated_photo", "sketch"].includes(m.type),
            )
            .map((m) => m.checklist_key ?? ""),
        ),
      )
    : null;
  const improbabili = misureImprobabili(type, draft.values);
  const avvisi = Object.fromEntries(improbabili.map((m) => [m.key, t(m.frase, m.dati)]));
  useEffect(() => {
    onStateChange({ dirty, saving: busy });
  }, [dirty, busy, onStateChange]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  async function save(goNext = false) {
    if (
      inFlight.current ||
      busy ||
      photoState.pending > 0 ||
      pendingNote ||
      local.recovery ||
      !local.contextValid ||
      locked ||
      solaLettura ||
      !canViewSopralluoghi ||
      !effectiveCompany?.id
    )
      return;
    if (!needsSave) {
      if (goNext) onNext?.(element);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      const saved = await saveSurveyElement(
        { ...detail, media },
        element,
        draft,
        effectiveCompany.id,
      );
      local.discard();
      qc.setQueriesData<SurveyDetail>(
        { queryKey: ["sopralluogo", detail.survey.id] },
        (old) =>
          old?.survey.company_id === effectiveCompany.id
            ? {
                ...old,
                elements: old.elements.map((e) =>
                  e.id === saved.id ? saved : e,
                ),
              }
            : old,
      );
      void qc.invalidateQueries({
        queryKey: ["sopralluogo", detail.survey.id],
      });
      if (goNext && onNext) onNext(saved);
      else onSaved();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t("Salvataggio non riuscito."),
      );
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  const aPassi = compact && (isWindowSurvey(type) || isEnergySurvey(type));
  const altroPasso = aPassi && mobileStep < 3;
  const nonSalvabile = busy || photoState.pending > 0 || pendingNote || !!local.recovery || !local.contextValid || locked || solaLettura || !canViewSopralluoghi;
  if (!local.contextValid)
    return (
      <p
        role="alert"
        className="rounded-xl bg-orange-50 p-4 text-sm text-orange-900"
      >
        {t(
          "Azienda o utente cambiati. Chiudi questa scheda e riapri il rilievo nel contesto corretto.",
        )}
      </p>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-4 max-lg:[&_input:not([type=radio]):not([type=checkbox]):not([type=hidden])]:min-h-11 max-lg:[&_input]:text-base max-lg:[&_textarea]:text-base max-lg:[&_button:not([role=radio]):not([role=checkbox]):not([role=switch])]:min-h-11"
      aria-label={t("Modifica elemento del sopralluogo")}
    >
      <AvanzamentoElementi detail={detail} elementId={element.id} />
      {!inLinea && !solaLettura && !locked && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-orange-50 p-3 text-sm text-orange-900 dark:bg-orange-500/15 dark:text-orange-200">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{telefono
            ? t("Sei senza linea. Misure e foto restano su questo telefono: le foto partono da sole, le misure le salvi quando torna la linea.")
            : t("Sei senza linea. Le misure che scrivi restano su questo dispositivo: salvale quando la linea torna. Le foto invece non sono protette, tienile anche nella galleria.")}</span>
        </p>
      )}
      <div
        className={`rounded-2xl bg-muted/40 px-4 py-3 ${compact ? "hidden" : ""}`}
      >
        <p className="text-sm font-semibold text-foreground">
          {type?.label ? t(type.label) : t("Scheda elemento")}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {type
            ? t(surveyProductGuide(type))
            : t("Verifica i dati prima di salvare.")}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("Misure in bozza fino a Salva · nessun ordine automatico")}
        </p>
      </div>
      {type && !solaLettura && !locked && (
        <SurveyCommonCopy
          detail={detail}
          element={element}
          type={type}
          disabled={
            busy ||
            pendingNote ||
            !!local.recovery ||
            !local.contextValid ||
            photoState.pending > 0
          }
          onApply={(source, productDimensions) => {
            if (
              busy ||
              pendingNote ||
              local.recovery ||
              !local.contextValid ||
              locked ||
              solaLettura ||
              photoState.pending
            )
              return;
            setDraft((current) =>
              applyCommonSurveyValues(type, source, current, productDimensions),
            );
            setResumeAnnotation(null);
            setAnnotation(null);
            setPendingNote(false);
            setVisualEpoch((v) => v + 1);
            setRecoveryNotice(
              t(
                "Dati comuni applicati alla bozza. Misure del vano e apertura conservate; verifica compatibilità e salva quando pronto.",
              ),
            );
          }}
        />
      )}
      {local.recovery && (
        <SurveyDraftRecovery
          entry={local.recovery}
          current={initial}
          schema={schema}
          version={element.updated_at}
          labels={{
            quantity: t("Quantità"),
            notes: t("Note"),
            element_label: t("Nome elemento"),
            ...Object.fromEntries(
              (type ? windowSurveySections(type) : [])
                .flatMap((s) => flattenWindowFields(s.fields))
                .map((f) => [`values.${f.key}`, t(f.label)]),
            ),
          }}
          onForget={local.forgetRecovery}
          onRecover={(next) => {
            const changed =
              local.recovery!.baseUpdatedAt !== element.updated_at;
            const pending = local.recovery!.annotation;
            const compatible =
              !pending ||
              pending.component === "primary" ||
              (element.element_type === "infisso" &&
                Array.isArray(next.values.complementi) &&
                next.values.complementi.includes(pending.component));
            const photoExists =
              !pending ||
              pending.photoId === "none" ||
              media.some(
                (m) => m.id === pending.photoId && m.element_id === element.id,
              );
            const resumed =
              pending && compatible
                ? {
                    ...pending,
                    photoId: photoExists ? pending.photoId : "none",
                  }
                : null;
            if (pending && !compatible) {
              next = {
                ...next,
                notes: [
                  next.notes,
                  `Nota grafica recuperata (${pending.component}, posizione da rivedere): ${pending.note}`,
                ]
                  .filter(Boolean)
                  .join("\n"),
              };
              setRecoveryNotice(
                t(
                  "Il componente della nota non è più presente: ho conservato il testo nelle note, senza posizionarlo su un altro disegno.",
                ),
              );
            } else if (!photoExists)
              setRecoveryNotice(
                t(
                  "La foto collegata non è più disponibile. La nota è recuperata senza collegamento: scegli la foto corretta prima di aggiungerla.",
                ),
              );
            setDraft(
              changed
                ? {
                    ...next,
                    values: { ...next.values, rv_order_checked: false },
                  }
                : next,
            );
            setResumeAnnotation(resumed);
            setAnnotation(resumed);
            setPendingNote(!!resumed);
            setVisualEpoch((v) => v + 1);
            setPreviewOpen(!!resumed);
            local.acceptRecovery();
          }}
        />
      )}
      {recoveryNotice && (
        <p
          role="status"
          className="rounded-xl bg-orange-50 p-3 text-sm text-orange-900"
        >
          {recoveryNotice}
        </p>
      )}
      {(local.error || !local.contextValid) && (
        <p
          role="alert"
          className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900"
        >
          {!local.contextValid
            ? t(
                "Azienda o utente cambiati. Chiudi questa scheda e riapri il rilievo nel contesto corretto.",
              )
            : local.error && t(local.error)}
        </p>
      )}
      {locked && (
        <p role="alert" className="text-sm text-orange-900">
          {t("Il rilievo contiene una firma: la modifica non è disponibile.")}
        </p>
      )}
      {compact && (isWindowSurvey(type) || isEnergySurvey(type)) && (
        <nav
          aria-label={t("Passi della scheda rilievo")}
          className="sticky top-0 z-20 grid grid-cols-4 content-center gap-1 rounded-xl border bg-background/95 p-1 shadow-sm backdrop-blur"
        >
          {MOBILE_STEPS.map((label, i) => (
            <Button
              key={label}
              type="button"
              variant={mobileStep === i ? "secondary" : "ghost"}
              className="min-h-11 rounded-lg px-1 text-xs"
              aria-current={mobileStep === i ? "step" : undefined}
              disabled={pendingNote || busy}
              onClick={() => setMobileStep(i)}
            >
              {i + 1}. {t(label)}
            </Button>
          ))}
        </nav>
      )}
      <fieldset
        disabled={
          busy ||
          solaLettura ||
          !canViewSopralluoghi ||
          locked ||
          !!local.recovery ||
          !local.contextValid
        }
        className="space-y-4"
      >
        <div
          className={`grid ${isEnergySurvey(type) ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_5rem] sm:grid-cols-[1fr_8rem]"} gap-3 ${compact && (isWindowSurvey(type) || isEnergySurvey(type)) && mobileStep !== 0 ? "hidden" : ""}`}
        >
          <div className="space-y-1">
            <Label htmlFor="survey-element-label">{t("Nome elemento")}</Label>
            <Input
              id="survey-element-label"
              value={draft.element_label ?? ""}
              onChange={(e) =>
                setDraft({ ...draft, element_label: e.target.value })
              }
              placeholder={type?.label ? t(type.label) : undefined}
            />
          </div>
          <div className={`space-y-1 ${isEnergySurvey(type) ? "hidden" : ""}`}>
            <Label htmlFor="survey-element-quantity">{t("Quantità")}</Label>
            <Input
              id="survey-element-quantity"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={Number.isNaN(draft.quantity) ? "" : draft.quantity}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  quantity:
                    e.target.value === "" ? NaN : Number(e.target.value),
                })
              }
            />
          </div>
        </div>
        <div
          className={
            isWindowSurvey(type)
              ? type.key === "infisso"
                ? "grid items-start gap-5 lg:grid-cols-[minmax(19rem,0.9fr)_minmax(0,1.1fr)]"
                : "grid items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]"
              : ""
          }
        >
          {type && isEnergySurvey(type) && (!compact || mobileStep === 0) && <EnergySurveyVisual type={type} values={draft.values} disabled={busy} onChange={values=>setDraft(d=>({...d,values}))}/>}
          {type && isWindowSurvey(type) && (
            <details
              open={!compact || previewOpen}
              onToggle={(e) => {
                if (compact) setPreviewOpen(e.currentTarget.open);
              }}
              className="rounded-xl lg:sticky lg:top-0"
            >
              <summary
                hidden={!compact}
                className="mb-3 cursor-pointer rounded-xl border bg-muted/40 px-4 py-3 text-sm font-medium"
              >
                {previewOpen
                  ? t("Disegno, aperture e note · riduci")
                  : t("Disegno, aperture e note · tocca per aprire")}
              </summary>
              <WindowSurveyVisual
                key={visualEpoch}
                resumeAnnotation={resumeAnnotation}
                onAnnotationDraftChange={setAnnotation}
                type={type}
                headerValues={detail.survey.header_data}
                values={draft.values}
                quantity={draft.quantity || 1}
                media={media.filter((m) => m.element_id === element.id)}
                onPendingChange={setPendingNote}
                onChange={(values) =>
                  setDraft((d) => ({
                    ...d,
                    values: windowSurveyDraftValues(d.values, values, type),
                  }))
                }
              />
            </details>
          )}
          <div className="min-w-0 space-y-3">
            {type?.key === "portoncino_blindato" &&
              (!compact || mobileStep === 0) && (
                <DoorConfigurationPicker
                  values={draft.values}
                  disabled={pendingNote || busy}
                  onChange={(values) =>
                    setDraft((d) => ({
                      ...d,
                      values: windowSurveyDraftValues(d.values, values, type),
                    }))
                  }
                />
              )}
            {activeSections.map((section) => (
              <SectionRenderer
                key={section.key}
                section={{
                  ...section,
                  default_open: compact
                    ? !["rv_posa", "rv_finiture", "rv_misure"].includes(
                        section.key,
                      )
                    : isWindowSurvey(type)
                      ? /dati_chiave|identificazione|misure_foro|specifiche_nuovo|rv_door/.test(
                          section.key,
                        ) ||
                        (!section.key.startsWith("rv_") &&
                          section.fields.some((f) =>
                            /larghezza|width/.test(f.key),
                          ))
                      : true,
                }}
                values={draft.values}
                avvisi={avvisi}
                onChange={(key, value) =>
                  setDraft((d) => ({
                    ...d,
                    values: windowSurveyDraftValues(
                      d.values,
                      {
                        ...d.values,
                        [key]: value,
                      },
                      type,
                    ),
                  }))
                }
              />
            ))}
            {compact &&
              type &&
              isWindowSurvey(type) &&
              activeSections.length === 0 && (
                <p className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground">
                  {t(
                    "Nessun dettaglio aggiuntivo per questo tipo di elemento. Puoi proseguire al passo successivo.",
                  )}
                </p>
              )}
          </div>
        </div>
        <div
          className={`space-y-1 ${compact && (isWindowSurvey(type) || isEnergySurvey(type)) && mobileStep !== 3 ? "hidden" : ""}`}
        >
          <Label htmlFor="survey-element-notes">
            {t("Note sull’elemento")}
          </Label>
          <Textarea
            id="survey-element-notes"
            value={draft.notes ?? ""}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          />
        </div>
      </fieldset>
      <div
        hidden={compact && (isWindowSurvey(type) || isEnergySurvey(type)) && mobileStep !== 3}
        className="space-y-4"
      >
        <details
          className="rounded-2xl border bg-card"
          open={compact ? true : undefined}
        >
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium">
            <Camera className="h-4 w-4" />
            {t("Foto e particolari · {n} caricate", {
              n: media.filter(
                (m) =>
                  m.element_id === element.id &&
                  ["photo", "annotated_photo", "sketch"].includes(m.type),
              ).length,
            })}
            {photoState.pending
              ? ` · ${t("{n} da caricare", { n: photoState.pending })}`
              : ""}
            <ChevronDown className="ml-auto h-4 w-4" />
          </summary>
          <SurveyElementPhotos
            surveyId={detail.survey.id}
            companyId={effectiveCompany?.id ?? ""}
            element={element}
            checklist={type?.required_photos ?? []}
            allowPlacement={surveyPhotoPlacement(detail.template.category, type?.key).enabled}
            placementKind={surveyPhotoPlacement(detail.template.category, type?.key).kind}
            media={media}
            disabled={
              saving ||
              solaLettura ||
              !canViewSopralluoghi ||
              locked ||
              !!local.recovery ||
              !local.contextValid ||
              effectiveCompany?.id !== detail.survey.company_id
            }
            onStateChange={setPhotoState}
            onDeleted={(tolta) => {
              setUploadedMedia((old) => old.filter((m) => m.id !== tolta));
              qc.setQueriesData<SurveyDetail>({ queryKey: ["sopralluogo", detail.survey.id] }, (old) => old && { ...old, media: old.media.filter((m) => m.id !== tolta) });
              void qc.invalidateQueries({ queryKey: ["sopralluogo", detail.survey.id] });
            }}
            onAdded={(added) => {
              setUploadedMedia((old) => [...old, added]);
              qc.setQueriesData<SurveyDetail>(
                { queryKey: ["sopralluogo", detail.survey.id] },
                (old) =>
                  old?.survey.company_id === effectiveCompany?.id
                    ? {
                        ...old,
                        media: [
                          ...old.media.filter((m) => m.id !== added.id),
                          added,
                        ],
                      }
                    : old,
              );
              void qc.invalidateQueries({
                queryKey: ["sopralluogo", detail.survey.id],
              });
            }}
          />
        </details>
        {review && (
          <div
            className="space-y-2 rounded-2xl border bg-muted/40 p-4"
            aria-label={t("Verifica dell’elemento")}
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <ClipboardCheck className="h-4 w-4" />
              {t("Prima di proseguire")}
            </h3>
            {review.missing.length +
              review.photos.length +
              review.checks.length +
              improbabili.length >
            0 ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {t("Puoi salvare la bozza. Questi dati restano da completare:")}
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-orange-900">
                  {review.missing.map((f) => (
                    <li key={f.key}>{t(f.label)}</li>
                  ))}
                  {review.photos.map((p) => (
                    <li key={`photo:${p.key}`}>
                      {t("Foto · {nome}", { nome: t(p.label) })}
                    </li>
                  ))}
                  {improbabili.map((m) => (
                    <li key={`misura:${m.key}`}>{t(m.label)}: {avvisi[m.key]}</li>
                  ))}
                  {review.checks.map((message) => (
                    <li key={message}>{t(message)}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-emerald-800">
                {t(
                  "Dati e foto obbligatori presenti. Verifica comunque misure, aperture e dettagli sul posto.",
                )}
              </p>
            )}
            {isWindowSurvey(type) && (
              <p className="text-xs text-muted-foreground">
                {t(
                  "La completezza del rilievo non certifica le misure per la produzione. La verifica d’ordine è separata.",
                )}
              </p>
            )}
          </div>
        )}
      </div>
      {!telefono && aPassi && mobileStep < 3 && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full rounded-xl"
          disabled={pendingNote || busy}
          onClick={() => setMobileStep((s) => s + 1)}
        >
          {t("Continua: {passo} →", {
            passo: t(MOBILE_STEPS[mobileStep + 1]),
          })}
        </Button>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {t(error)}
        </p>
      )}
      {pendingNote && (
        <p role="status" className="text-xs text-orange-800">
          {t(
            "Aggiungi la nota alla bozza oppure annulla il posizionamento prima di salvare.",
          )}
        </p>
      )}
      {solaLettura && (
        <p role="alert" className="text-sm text-orange-900">
          {t("Il profilo è in sola lettura. Nessuna modifica verrà salvata.")}
        </p>
      )}
      {telefono ? (
        <div className="sticky -bottom-4 z-10 -mx-4 space-y-1 border-t bg-background px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1">
          <div className="flex min-h-11 items-center gap-2 text-[13px]">
            <span role="status" className={cn("inline-flex min-w-0 flex-1 items-center gap-1.5", modified && !busy ? "font-medium text-orange-800 dark:text-orange-200" : "text-muted-foreground")}>
              {modified && !busy && local.savedAt && !local.error && <ShieldCheck className="h-4 w-4 shrink-0" />}
              {busy ? t("Salvataggio in corso…") : modified ? (local.savedAt && !local.error ? t("Al sicuro su questo telefono, da salvare") : t("Modifiche non salvate")) : t("Misure salvate")}
            </span>
            {/* Il pulsante pieno porta avanti; salvare e chiudere prima della fine resta a un tocco. */}
            {needsSave && (altroPasso || onNext) && (
              <button type="submit" disabled={nonSalvabile} className="shrink-0 px-2 font-semibold underline underline-offset-4 disabled:opacity-50">{t("Salva e chiudi")}</button>
            )}
          </div>
          <Button
            type={altroPasso || onNext ? "button" : "submit"}
            className="min-h-12 w-full gap-2 rounded-xl text-base"
            disabled={altroPasso ? pendingNote || busy : onNext ? nonSalvabile : nonSalvabile || !needsSave}
            onClick={altroPasso
              ? (e) => { setMobileStep((s) => s + 1); e.currentTarget.closest("form")?.scrollIntoView({ block: "start" }); }
              : onNext ? () => void save(true) : undefined}
          >
            {saving && <Loader2 className="h-5 w-5 animate-spin" />}
            {altroPasso ? t("Avanti: {passo}", { passo: t(MOBILE_STEPS[mobileStep + 1]) }) : onNext ? (needsSave ? t("Salva e prossimo") : t("Prossimo elemento")) : t("Salva")}
            {(altroPasso || onNext) && <ArrowRight className="h-5 w-5" />}
          </Button>
        </div>
      ) : <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t bg-background py-3 after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-background">
        <span
          className="mr-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground max-lg:w-full"
          role="status"
        >
          {!busy && dirty && local.savedAt && !local.error && <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />}
          {busy
            ? photoState.busy
              ? t("Caricamento foto in corso…")
              : t("Salvataggio in corso…")
            : dirty
              ? local.savedAt && !local.error
                ? t("Al sicuro su questo dispositivo · manca «Salva»")
                : t("Modifiche non salvate")
              : uploadedMedia.length
                ? t("Foto caricate · conferma la verifica con Salva")
                : t("Nessuna modifica")}
        </span>
        <Button
          type="button"
          variant="outline"
          className="max-lg:flex-1"
          onClick={onCancel}
          disabled={busy}
        >
          {t("Annulla")}
        </Button>
        <Button
          type="submit"
          variant={onNext ? "outline" : "default"}
          disabled={
            busy ||
            (!dirty && !needsSave) ||
            photoState.pending > 0 ||
            pendingNote ||
            !!local.recovery ||
            !local.contextValid ||
            locked ||
            solaLettura ||
            !canViewSopralluoghi
          }
          className="gap-2 rounded-xl max-lg:flex-1"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          {t("Salva elemento")}
        </Button>
        {onNext && (
          <Button
            type="button"
            className="gap-2 rounded-xl max-lg:w-full"
            disabled={
              busy ||
              pendingNote ||
              photoState.pending > 0 ||
              !!local.recovery ||
              !local.contextValid ||
              locked ||
              solaLettura ||
              !canViewSopralluoghi
            }
            title={nextLabel ? t("Prossimo: {nome}", { nome: nextLabel }) : undefined}
            onClick={() => void save(true)}
          >
            {needsSave ? t("Salva e prossimo") : t("Prossimo elemento")}
            <ArrowRight className="h-4 w-4" />
          </Button>
        )}
      </div>}
    </form>
  );
});
