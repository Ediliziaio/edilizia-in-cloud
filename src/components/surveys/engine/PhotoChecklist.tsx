/**
 * PhotoChecklist — riquadri "scatta foto" + thumbnail per ogni voce
 *
 * Per ogni checklist item:
 * - Se nessuna foto: riquadro tratteggiato con icona camera + label
 *   click apre file picker con capture="environment" (apre camera diretta su mobile)
 * - Se foto presente: thumbnail + bottone elimina; se multiple permesso, "+" per aggiungere
 *
 * Required marcati con "*" — UI mostra warning se mancano.
 */
import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { useState, useRef } from "react";
import type { PhotoChecklistItem, SurveyMediaRow } from "@/types/surveys";
import { Camera, Trash2, AlertCircle, Loader2, Plus, ImageIcon } from "lucide-react";
import { uploadMedia, deleteMedia, validateSurveyPhoto } from "@/lib/api/surveys";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useIsMobile } from "@/hooks/use-mobile";
import { fotoDelPosto, mettiAlSicuro, useFotoInAttesa } from "@/hooks/useFotoInAttesa";
import { FotoSulTelefono } from "./FotoSulTelefono";

export interface PhotoChecklistProps {
  items: PhotoChecklistItem[];
  surveyId: string;
  areaId?: string | null;
  elementId?: string | null;
  /** Solo telefono: all'invio si ricontrolla che l'azienda sia questa e che il rilievo non sia firmato. */
  companyId?: string;
  /** Solo media già caricati per questo scope (filtrali tu) */
  media: SurveyMediaRow[];
  onMediaAdded?: (media: SurveyMediaRow) => void;
  onMediaDeleted?: (mediaId: string) => void;
}

export function PhotoChecklist({
  items, surveyId, areaId, companyId,
  elementId, media, onMediaAdded, onMediaDeleted,
}: PhotoChecklistProps) {
  const [uploading, setUploading] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const confirm = useConfirm();
  const t = useT();

  const telefono = useIsMobile();
  const attesa = useFotoInAttesa(surveyId, telefono, onMediaAdded, { areaId, elementId });

  const photosByKey = items.reduce((acc, item) => {
    acc[item.key] = media.filter(
      (m) => m.type === "photo" && m.checklist_key === item.key,
    );
    return acc;
  }, {} as Record<string, SurveyMediaRow[]>);

  const handleUpload = async (item: PhotoChecklistItem, files: FileList | null) => {
    let list = Array.from(files ?? []);
    if (telefono) {
      const { scarti, fuori } = await mettiAlSicuro({ surveyId, areaId, elementId, companyId, checklistKey: item.key, checklistLabel: item.label }, list);
      if (scarti.length) toast.error(t("File non valido"), { description: scarti.map((s) => t(s)).join(" ") });
      list = fuori;
    }
    if (list.length === 0) return;
    setUploading(item.key);
    try {
      for (const file of list) {
        const invalid = validateSurveyPhoto(file);
        if (invalid) { toast.error(t("File non valido"), { description: invalid }); continue; }
        const m = await uploadMedia(surveyId, file, {
          type: "photo",
          areaId: areaId ?? null,
          elementId: elementId ?? null,
          checklistKey: item.key,
          checklistLabel: item.label,
        });
        onMediaAdded?.(m);
      }
    } catch (e) {
      toast.error(t("Upload foto fallito"), {
        description: messaggioErrore(e),
      });
    } finally {
      setUploading(null);
    }
  };

  const handleDelete = async (mediaId: string) => {
    if (
      !(await confirm({
        title: t("Eliminare la foto?"),
        description: t("La foto verrà rimossa definitivamente dal sopralluogo."),
        confirmLabel: t("Elimina"),
        variant: "destructive",
      }))
    ) {
      return;
    }
    try {
      await deleteMedia(mediaId);
      onMediaDeleted?.(mediaId);
    } catch (e) {
      toast.error(t("Eliminazione fallita"), {
        description: messaggioErrore(e),
      });
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground flex items-center gap-1">
        <Camera className="h-3 w-3" />
        {t("Foto consigliate")}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {items.map((item) => {
          const photos = photosByKey[item.key] ?? [];
          const inAttesa = fotoDelPosto(attesa.foto, { areaId, elementId, checklistKey: item.key }).filter((f) => !photos.some((p) => p.id === f.id));
          const hasPhoto = photos.length + inAttesa.length > 0;
          const isMissing = item.required && !hasPhoto;
          const allowMore = item.multiple || !hasPhoto;
          const isUploading = uploading === item.key;

          return (
            <div
              key={item.key}
              className={cn(
                "rounded-lg border-2 overflow-hidden",
                hasPhoto ? "border-emerald-300 bg-emerald-50/30" :
                isMissing ? "border-rose-300 bg-rose-50/30" : "border-dashed border-muted-foreground/30",
              )}
            >
              {!hasPhoto ? (
                <button
                  type="button"
                  onClick={() => fileInputRefs.current[item.key]?.click()}
                  disabled={isUploading}
                  className="w-full p-3 max-md:min-h-24 max-md:justify-center text-center hover:bg-muted/30 transition-colors flex flex-col items-center gap-1.5"
                >
                  {isUploading ? (
                    <Loader2 className="h-6 w-6 text-muted-foreground animate-spin" />
                  ) : (
                    <Camera className={cn("h-6 w-6", isMissing ? "text-rose-500" : "text-muted-foreground")} />
                  )}
                  <p className={cn("text-[10px] max-md:text-[13px] font-medium leading-tight", isMissing && "text-rose-700")}>
                    {t(item.label)} {item.required && <span>*</span>}
                  </p>
                  {item.hint && (
                    <p className="text-[9px] max-md:text-xs text-muted-foreground leading-tight line-clamp-2">{t(item.hint)}</p>
                  )}
                  {isMissing && (
                    <p className="text-[9px] max-md:text-xs text-rose-600 flex items-center gap-0.5">
                      <AlertCircle className="h-2.5 w-2.5" />
                      {t("Richiesta")}
                    </p>
                  )}
                </button>
              ) : (
                <div className="space-y-1 p-1">
                  <p className="text-[10px] max-md:text-[13px] font-medium px-1 line-clamp-1 flex items-center gap-1">
                    <ImageIcon className="h-2.5 w-2.5 text-emerald-600" />
                    {t(item.label)}
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {photos.map((p) => (
                      <div key={p.id} className="relative aspect-square">
                        <img loading="lazy"
                          src={p.url}
                          alt={p.checklist_label ? t(p.checklist_label) : t("Foto")}
                          className="w-full h-full object-cover rounded"
                        />
                        <button
                          type="button"
                          onClick={() => handleDelete(p.id)}
                          className="absolute top-0.5 right-0.5 bg-black/60 hover:bg-rose-600 text-white rounded-full p-1.5 max-md:after:absolute max-md:after:-inset-2.5 max-md:after:content-['']"
                          title={t("Elimina")}
                          aria-label={t("Elimina foto")}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {inAttesa.map((f) => <FotoSulTelefono key={f.id} foto={f} inInvio={attesa.inInvio === f.id} />)}
                    {allowMore && (
                      <button
                        type="button"
                        onClick={() => fileInputRefs.current[item.key]?.click()}
                        disabled={isUploading}
                        aria-label={telefono ? t("Aggiungi foto") : undefined}
                        className={casellaCaricamento("flex aspect-square items-center justify-center")}
                      >
                        {isUploading
                          ? <Loader2 className="h-4 w-4 animate-spin" />
                          : <Plus className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <input
                ref={(el) => { fileInputRefs.current[item.key] = el; }}
                type="file"
                accept="image/*"
                capture="environment"
                multiple={item.multiple}
                className="hidden"
                onChange={(e) => {
                  handleUpload(item, e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
