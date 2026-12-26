/**
 * ElementCard — UN elemento (es. UN infisso) con sezioni campi + foto + audio
 */
import { useMemo } from "react";
import type {
  ElementTypeDefinition,
  SurveyElementRow,
  SurveyMediaRow,
} from "@/types/surveys";
import { isVisible } from "./evalConditions";
import { PhotoChecklist } from "./PhotoChecklist";
import { FreePhotoUpload } from "./FreePhotoUpload";
import { AudioRecorder } from "./AudioRecorder";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Copy,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Pencil,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { portoncinoOpeningComplete } from "@/lib/surveys/windowSurvey";
import { misureImprobabili } from "@/lib/surveys/misureImprobabili";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ElementCardProps {
  element: SurveyElementRow;
  elementType: ElementTypeDefinition;
  index: number;
  surveyId: string;
  media: SurveyMediaRow[];
  /** Misure scritte su questo telefono e non ancora salvate nel gestionale. */
  daSalvare?: boolean;
  onOpen: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onMediaAdded?: (m: SurveyMediaRow) => void;
  onMediaDeleted?: (id: string) => void;
}

export function ElementCard({
  element,
  elementType,
  index,
  surveyId,
  media,
  daSalvare,
  onOpen,
  onDuplicate,
  onDelete,
  onMediaAdded,
  onMediaDeleted,
}: ElementCardProps) {
  const t = useT();
  const elementMedia = media.filter((m) => m.element_id === element.id);
  const audioMedia = elementMedia.find((m) => m.type === "audio") ?? null;

  // Obbligatori solo fra ciò che è DAVVERO a schermo: una sezione nascosta da
  // `show_if` (p.es. "Tapparella" su una finestra senza tapparella) non deve
  // pretendere i suoi campi. Contandoli tutti, un infisso semplice risultava
  // incompleto per 12 campi che l'operatore non poteva nemmeno vedere.
  const requiredFields = useMemo(() => {
    const valori = element.values ?? {};
    const out: string[] = [];
    elementType.sections.forEach((s) => {
      if (!isVisible(s.show_if, valori)) return;
      s.fields.forEach((f) => {
        if (f.required && isVisible(f.show_if, valori)) out.push(f.key);
      });
    });
    return out;
  }, [elementType, element.values]);

  const missingFields = useMemo(() => {
    return requiredFields.filter((k) => {
      if (
        elementType.key === "portoncino_blindato" &&
        k === "apertura" &&
        portoncinoOpeningComplete(element.values)
      )
        return false;
      const v = element.values?.[k];
      return v == null || v === "" || (Array.isArray(v) && v.length === 0);
    });
  }, [element.values, elementType.key, requiredFields]);

  const missingPhotos = useMemo(() => {
    return (elementType.required_photos ?? [])
      .filter((p) => p.required)
      .filter(
        (p) =>
          !elementMedia.some(
            (m) => m.checklist_key === p.key && m.type === "photo",
          ),
      );
  }, [elementType, elementMedia]);

  // Le foto consigliate non rendono incompleto l'elemento (foto mai obbligatorie, 24/11/2026).
  const isComplete = missingFields.length === 0;
  const improbabili = misureImprobabili(elementType, element.values ?? {});
  const misure = useMemo(() => {
    const campi = elementType.sections.flatMap((s) => s.fields);
    const lato = (nome: "larghezza" | "altezza") => {
      const f = campi.find((c) => c.key === `${nome}_foro`) ?? campi.find((c) => c.key === nome);
      const v = f ? element.values?.[f.key] : null;
      return f && typeof v === "number" ? { v, unita: f.unit ?? "" } : null;
    };
    const l = lato("larghezza"), h = lato("altezza");
    if (!l && !h) return "";
    const n = (m: typeof l) => (m ? m.v.toLocaleString("it-IT") : "—");
    return `${n(l)} × ${n(h)} ${(l ?? h)!.unita}`.trim();
  }, [elementType, element.values]);

  return (
    <Card
      className={cn(
        "border-0 border-t rounded-none shadow-none bg-transparent",
      )}
    >
      <CardHeader className="p-3 pb-2 flex-row items-center justify-between gap-2 space-y-0">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-[10px]">
            #{index + 1}
          </Badge>
          <p dir="auto" className="font-semibold text-sm">{element.element_label || t(elementType.label)}</p>
          {isComplete ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
          )}
        </div>
        <div className="flex gap-1">
          {onDuplicate && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onDuplicate}
              className="h-11 w-11 sm:h-8 sm:w-8" aria-label={t("Duplica")}
              title={t("Duplica")}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          )}
          {onDelete && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onDelete}
              className="h-11 w-11 text-destructive sm:h-8 sm:w-8" aria-label={t("Elimina")}
              title={t("Elimina")}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-3 pt-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p dir="auto" className="text-sm font-medium">
              {[misure, t("Quantità {n}", { n: element.quantity })].filter(Boolean).join(" · ")}
            </p>
            {daSalvare && <p role="status" className="text-[13px] font-semibold text-orange-800 dark:text-orange-300">{t("Misure da salvare: sono su questo telefono")}</p>}
            {missingFields.length > 0 && (
              <p className="text-xs font-medium text-orange-800 dark:text-orange-300">
                {t(missingFields.length === 1 ? "Manca {n} campo obbligatorio" : "Mancano {n} campi obbligatori", { n: missingFields.length })}
              </p>
            )}
            {missingPhotos.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("Foto consigliate: {n}", { n: missingPhotos.length })}
              </p>
            )}
            {improbabili.map((m) => (
              <p key={m.key} className="text-xs font-medium text-orange-800 dark:text-orange-300">{t(m.label)}: {t(m.frase, m.dati)}</p>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={onOpen}
            className="min-h-11 gap-2 rounded-xl max-sm:w-full"
          >
            <Pencil className="h-4 w-4" />
            {t(daSalvare ? "Riprendi e salva" : "Apri scheda elemento")}
          </Button>
        </div>

        {(elementType.required_photos?.length ?? 0) > 0 && (
          <PhotoChecklist
            items={elementType.required_photos}
            surveyId={surveyId}
            elementId={element.id}
            media={elementMedia}
            onMediaAdded={onMediaAdded}
            onMediaDeleted={onMediaDeleted}
          />
        )}

        <FreePhotoUpload
          surveyId={surveyId}
          elementId={element.id}
          media={elementMedia}
          onMediaAdded={onMediaAdded}
          onMediaDeleted={onMediaDeleted}
          label={t("Altre foto")}
        />

        <AudioRecorder
          surveyId={surveyId}
          elementId={element.id}
          existingAudio={audioMedia}
          onAudioAdded={onMediaAdded}
          onAudioDeleted={onMediaDeleted}
          autoTranscribe
        />
      </CardContent>
    </Card>
  );
}
