/**
 * AdMediaUploader — drag&drop / picker per upload immagini in ad_media.
 *
 * Limiti:
 *   • PNG / JPG / WebP, max 10 MB
 *   • Validazione dimensioni minime (Meta richiede min 600px lato corto)
 */
import { useRef, useState } from "react";
import { Upload, Image as ImageIcon, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const STORAGE_BUCKET = "ad-media";
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];

interface Props {
  companyId: string | undefined;
  onUploaded?: (media: { id: string; public_url: string }) => void;
  /** Riga sotto il riquadro: chi pubblica sui social mostra i formati che vanno bene lì. */
  hint?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fromTable = (n: string) => (supabase as any).from(n);

export function AdMediaUploader({ companyId, onUploaded, hint }: Props) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [name, setName] = useState("");
  const qc = useQueryClient();

  const resetUploadState = () => {
    setPreview(null);
    setName("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleFile = async (file: File) => {
    if (!companyId) {
      toast.error(t("Azienda non identificata"));
      return;
    }
    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast.error(t("Formato non supportato"), {
        description: t("Solo PNG, JPG, WebP"),
      });
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error(t("File troppo grande"), {
        description: t("Max {valore} MB", { valore: (MAX_BYTES / 1024 / 1024).toFixed(0) }),
      });
      return;
    }

    // Preview locale
    const reader = new FileReader();
    reader.onload = (e) => setPreview(e.target?.result as string);
    reader.readAsDataURL(file);

    setIsUploading(true);
    try {
      // 1. Upload su Storage
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const fileName = `${companyId}/${Date.now()}-${crypto.randomUUID()}.${ext}`;

      let uploadResult = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(fileName, file, {
          contentType: file.type,
          upsert: false,
        });

      // Se bucket non esiste prova a crearlo
      if (uploadResult.error && String(uploadResult.error.message).includes("not found")) {
        await supabase.storage.createBucket(STORAGE_BUCKET, {
          public: true,
          fileSizeLimit: MAX_BYTES,
        });
        uploadResult = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(fileName, file, { contentType: file.type });
      }

      if (uploadResult.error) {
        toast.error(t("Upload fallito"), { description: uploadResult.error.message });
        return;
      }

      const { data: pub } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(fileName);
      const publicUrl = pub.publicUrl;
      const fallbackMediaId = `storage-${Date.now()}`;

      // 2. Leggi dimensioni immagine
      let widthPx = 0;
      let heightPx = 0;
      let aspectRatio = "";
      try {
        const dim = await getImageDimensions(file);
        widthPx = dim.width;
        heightPx = dim.height;
        if (widthPx > 0 && heightPx > 0) {
          const ratio = widthPx / heightPx;
          aspectRatio =
            Math.abs(ratio - 1) < 0.05
              ? "1:1"
              : Math.abs(ratio - 4 / 5) < 0.05
              ? "4:5"
              : Math.abs(ratio - 9 / 16) < 0.05
              ? "9:16"
              : Math.abs(ratio - 16 / 9) < 0.05
              ? "16:9"
              : `${widthPx}:${heightPx}`;
        }
      } catch {
        // dimensioni opzionali
      }

      // Warning se troppo piccola per Meta
      if (widthPx > 0 && (widthPx < 600 || heightPx < 600)) {
        toast.warning(t("Immagine piccola"), {
          description: t("{widthPx}×{heightPx}px — Meta consiglia almeno 600px lato corto", { widthPx: String(widthPx ?? ""), heightPx: String(heightPx ?? "") }),
        });
      }

      // 3. Insert in ad_media
      try {
        const { data: media, error: insertErr } = await fromTable("ad_media")
          .insert({
            company_id: companyId,
            name: name.trim() || file.name,
            kind: "image",
            source: "upload",
            storage_bucket: STORAGE_BUCKET,
            storage_path: fileName,
            public_url: publicUrl,
            width_px: widthPx || null,
            height_px: heightPx || null,
            file_size_bytes: file.size,
            mime_type: file.type,
            aspect_ratio: aspectRatio || null,
            tags: ["upload"],
          })
          .select("id, public_url")
          .single();

        if (insertErr) {
          const msg = String(insertErr.message ?? "");
          if (msg.includes("does not exist") || msg.includes("schema cache")) {
            toast.warning(t("Migration ad_media non applicata"), {
              description: t("L'immagine è stata caricata in Storage ma non indicizzata nel DB."),
            });
            onUploaded?.({ id: fallbackMediaId, public_url: publicUrl });
            resetUploadState();
            return;
          }
          throw insertErr;
        }

        toast.success(t("Immagine caricata"), {
          description: t("{widthPx}×{heightPx}px · {valore} KB", { widthPx: String(widthPx ?? ""), heightPx: String(heightPx ?? ""), valore: (file.size / 1024).toFixed(0) }),
        });

        qc.invalidateQueries({ queryKey: ["ad-media-library"] });
        onUploaded?.(media as { id: string; public_url: string });
        resetUploadState();
      } catch (e) {
        // Cleanup best-effort: senza riga DB il file in storage resterebbe
        // orfano (pubblico e non tracciato) per sempre.
        await supabase.storage.from(STORAGE_BUCKET).remove([fileName]).catch(() => {});
        toast.error(t("Errore inserimento DB"), {
          description: String((e as Error).message ?? e),
        });
      }
    } finally {
      setIsUploading(false);
    }
  };

  // Telefono: una riga (icona, «Aggiungi una foto», Scegli file); niente
  // «trascina qui», che col dito non si fa, né il nome facoltativo.
  return (
    <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
      <CardContent className="space-y-3 p-4 max-sm:p-0">
        <div className="max-sm:hidden">
          <Label className="mb-1 block text-xs">{t("Nome immagine (opzionale)")}</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("Es. Bagno via Roma — prima/dopo")}
          />
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files[0];
            if (file) void handleFile(file);
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition max-sm:flex-row max-sm:justify-start max-sm:gap-2.5 max-sm:rounded-lg max-sm:p-2.5 max-sm:text-left ${
            dragOver ? "border-orange-400 bg-orange-50" : "border-slate-300 bg-slate-50 dark:border-white/20 dark:bg-white/5"
          }`}
        >
          {preview ? (
            <div className="relative">
              <img loading="lazy"
                src={preview}
                alt={t("Preview")}
                className="max-h-48 rounded-lg object-contain"
              />
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow dark:bg-white/5"
                aria-label={t("Rimuovi")}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <>
              <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-200 text-slate-500 max-sm:mb-0 max-sm:h-9 max-sm:w-9 max-sm:shrink-0 max-sm:rounded-lg dark:text-slate-400">
                <ImageIcon className="h-6 w-6 max-sm:h-4 max-sm:w-4" />
              </div>
              <div className="max-sm:min-w-0 max-sm:flex-1">
                <p className="text-sm font-semibold text-slate-700 max-sm:text-[13px] dark:text-slate-200">
                  <span className="max-sm:hidden">{t("Trascina un'immagine qui o clicca per scegliere")}</span>
                  <span className="sm:hidden">{t("Aggiungi una foto")}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500 max-sm:mt-0 max-sm:truncate max-sm:text-[11px] dark:text-slate-400">
                  {hint ?? t("PNG, JPG, WebP · max 10 MB · consigliato min 600px lato corto")}
                </p>
              </div>
            </>
          )}

          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_TYPES.join(",")}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3 max-sm:mt-0 max-sm:shrink-0"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
          >
            {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {isUploading ? t("Upload in corso...") : t("Scegli file")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function getImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.width, height: img.height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Impossibile leggere dimensioni"));
    };
    img.src = url;
  });
}
