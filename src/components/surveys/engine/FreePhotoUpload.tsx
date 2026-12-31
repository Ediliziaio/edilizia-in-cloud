/**
 * FreePhotoUpload — upload di foto LIBERE (non legate a una checklist del template).
 *
 * Pensato per il cantiere/mobile: due ingressi separati perché su mobile
 * l'attributo `capture="environment"` forza la fotocamera e impedisce di
 * scegliere dalla galleria. Quindi due bottoni:
 *   - "Scatta foto" → fotocamera diretta (capture)
 *   - "Galleria"    → file/immagini già esistenti (multipla)
 *
 * Le foto sono salvate con type='photo' e checklist_key=null, con scope
 * opzionale area/elemento (così confluiscono nel report nel punto giusto).
 *
 * Da telefono la foto si salva prima sul telefono e parte da sola: si continua a scattare anche senza linea.
 */
import "@/components/shared/caricamento/caricamento.css";
import { useState, useRef } from "react";
import type { SurveyMediaRow } from "@/types/surveys";
import { Camera, Images, Trash2, Loader2, ImageIcon } from "lucide-react";
import { uploadMedia, deleteMedia, validateSurveyPhoto } from "@/lib/api/surveys";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useIsMobile } from "@/hooks/use-mobile";
import { fotoDelPosto, mettiAlSicuro, useFotoInAttesa } from "@/hooks/useFotoInAttesa";
import { FotoSulTelefono } from "./FotoSulTelefono";

export interface FreePhotoUploadProps {
  surveyId: string;
  areaId?: string | null;
  elementId?: string | null;
  /** Solo telefono: all'invio si ricontrolla che l'azienda sia questa e che il rilievo non sia firmato. */
  companyId?: string;
  /** Media dello scope corrente — il componente filtra le foto libere (type photo && !checklist_key). */
  media: SurveyMediaRow[];
  onMediaAdded?: (m: SurveyMediaRow) => void;
  onMediaDeleted?: (id: string) => void;
  label?: string;
}

export function FreePhotoUpload({
  surveyId, areaId, companyId,
  elementId, media, onMediaAdded, onMediaDeleted,
  label,
}: FreePhotoUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [daRiprovare, setDaRiprovare] = useState<File[]>([]);
  const inCorso = useRef(false);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const confirm = useConfirm();
  const t = useT();
  const titolo = label ?? t("Foto libere");

  const telefono = useIsMobile();
  const attesa = useFotoInAttesa(surveyId, telefono, onMediaAdded, { areaId, elementId });
  const photos = media.filter((m) => m.type === "photo" && !m.checklist_key);
  const inAttesa = fotoDelPosto(attesa.foto, { areaId, elementId }).filter((f) => !photos.some((p) => p.id === f.id));

  const handleFiles = async (files: FileList | File[] | null) => {
    // Snapshot immediato: la FileList è "live" e viene azzerata da value="".
    let list = Array.from(files ?? []);
    if (telefono) {
      const { scarti, fuori } = await mettiAlSicuro({ surveyId, areaId, elementId, companyId }, list);
      if (scarti.length) toast.error(t("File non valido"), { description: scarti.map((s) => t(s)).join(" ") });
      list = fuori;
    }
    if (list.length === 0 || inCorso.current) return;
    inCorso.current = true;
    let indice = 0;
    setUploading(true);
    setDaRiprovare([]);
    try {
      for (; indice < list.length; indice++) {
        const file = list[indice];
        const invalid = validateSurveyPhoto(file);
        if (invalid) { toast.error(t("File non valido"), { description: invalid }); continue; }
        const m = await uploadMedia(surveyId, file, {
          type: "photo",
          areaId: areaId ?? null,
          elementId: elementId ?? null,
          checklistKey: null,
          checklistLabel: null,
        });
        onMediaAdded?.(m);
      }
    } catch (e) {
      setDaRiprovare(list.slice(indice));
      toast.error(t("Upload foto fallito"), {
        description: messaggioErrore(e),
      });
    } finally {
      inCorso.current = false;
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!(await confirm({
      title: t("Eliminare la foto?"),
      description: t("La foto verrà rimossa definitivamente dal sopralluogo."),
      confirmLabel: t("Elimina"),
      variant: "destructive",
    }))) return;
    try {
      await deleteMedia(id);
      onMediaDeleted?.(id);
    } catch (e) {
      toast.error(t("Eliminazione fallita"), {
        description: messaggioErrore(e),
      });
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground flex items-center gap-1">
        <ImageIcon className="h-3 w-3" />
        {titolo}{photos.length + inAttesa.length > 0 ? ` · ${photos.length + inAttesa.length}` : ""}
      </p>

      {photos.length + inAttesa.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {photos.map((p) => (
            <div key={p.id} className="relative aspect-square">
              <img
                loading="lazy"
                src={p.url}
                alt={p.filename ?? t("Foto")}
                className="w-full h-full object-cover rounded-lg border"
              />
              {/* Delete sempre visibile (su touch non c'è hover) */}
              <button
                type="button"
                onClick={() => handleDelete(p.id)}
                className="absolute top-1 right-1 bg-black/60 hover:bg-rose-600 text-white rounded-full p-1.5 max-md:after:absolute max-md:after:-inset-2.5 max-md:after:content-['']"
                title={t("Elimina")}
                aria-label={t("Elimina foto")}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {inAttesa.map((f) => <FotoSulTelefono key={f.id} foto={f} inInvio={attesa.inInvio === f.id} />)}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => cameraRef.current?.click()}
          disabled={uploading || daRiprovare.length > 0}
          className="casella-caricamento h-11 gap-2 border-2 border-dashed border-primary/30 bg-primary/[0.04] hover:border-primary/70 hover:bg-primary/[0.08]"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          {t("Scatta foto")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => galleryRef.current?.click()}
          disabled={uploading || daRiprovare.length > 0}
          className="casella-caricamento h-11 gap-2 border-2 border-dashed border-primary/30 bg-primary/[0.04] hover:border-primary/70 hover:bg-primary/[0.08]"
        >
          <Images className="h-4 w-4" />
          {t("Galleria")}
        </Button>
      </div>

      {daRiprovare.length > 0 && <div className="space-y-2 rounded-lg border border-orange-300 bg-orange-50 p-3">
        <p role="alert" className="text-xs text-orange-900">{t("Le foto rimaste sono ancora da inviare; puoi riprovare.")}</p>
        <p className="break-words text-xs">{daRiprovare.map(f => f.name).join(", ")}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={uploading} onClick={() => void handleFiles(daRiprovare)}>{t("Riprova caricamento foto")}</Button>
          <Button type="button" variant="ghost" className="min-h-11" disabled={uploading} onClick={() => setDaRiprovare([])}>{t("Rimuovi foto in attesa")}</Button>
        </div>
      </div>}

      {/* Fotocamera diretta (mobile) — un singolo scatto */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label={t("Scatta foto del sopralluogo")}
        disabled={uploading || daRiprovare.length > 0}
        className="hidden"
        onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }}
      />
      {/* Galleria / file esistenti — selezione multipla */}
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        aria-label={t("Scegli foto del sopralluogo")}
        disabled={uploading || daRiprovare.length > 0}
        className="hidden"
        onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }}
      />
    </div>
  );
}
