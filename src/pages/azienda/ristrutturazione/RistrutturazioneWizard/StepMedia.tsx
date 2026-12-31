/**
 * StepMedia — foto, render e allegati del progetto Ristrutturazione (Task 18).
 *
 * Upload su Supabase Storage + riga in `rst_progetti_media` (via
 * `useUpsertMedia`/`useDeleteMedia`). Griglia premium con:
 *  - tipo media (situazione / render / cantiere_simile / allegato)
 *  - caption editabile (salvataggio on-blur)
 *  - riordino su/giù (persistito ricompattando `ordine`)
 *  - elimina con conferma
 *
 * Bucket Storage: `progetti-media`, PRIVATO. Sono foto della casa del cliente,
 *   render e allegati del suo preventivo: in company-photo-library (pubblico)
 *   chiunque avesse l'indirizzo li avrebbe aperti, e il bucket si poteva elencare.
 *   Il path resta `{company_id}/ristrutturazione/{progetto_id}/{uuid}.{ext}`: le
 *   policy guardano la prima cartella, l'azienda su cui si lavora. In
 *   `rst_progetti_media.url` va il riferimento "progetti-media/<path>",
 *   non un link: si firma quando serve (anteprima qui sotto, PDF in
 *   useRistrutturazionePDF), quindi non scade. Vedi src/lib/storage/fileRiservati.ts.
 *
 * Niente setState-in-effect: lo stato locale di editing caption deriva dai
 * dati server tramite `key` sulla riga; gli importi/ordini si ricavano con
 * `useMemo`. Niente `Date.now()`/`Math.random()` in render (gli id file usano
 * `crypto.randomUUID()` solo dentro l'handler di upload).
 */
import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { riduciFoto } from "@/lib/commesse/riduciFoto";
import {
  Image as ImageIcon,
  Upload,
  Loader2,
  Trash2,
  ArrowUp,
  ArrowDown,
  FileText,
  Sparkles,
  Camera,
  Building2,
  Map,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useFileRiservato } from "@/hooks/useFileRiservati";
import { BUCKET_MEDIA_PROGETTI, riconosciFile, riferimentoFile } from "@/lib/storage/fileRiservati";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import {
  useUpsertMedia,
  useDeleteMedia,
  useEffectiveCompanyId,
} from "@/hooks/useRistrutturazioneProgetto";
import type { RstProgettoMedia } from "@/types/ristrutturazione";
import type { RilievoDellaRistrutturazione } from "@/lib/ristrutturazione/collegamentoSopralluogo";
import type { RilievoDelBagno } from "@/lib/bagni/collegamentoBagno";
import MediaDalRilievo from "@/pages/azienda/bagni/BagniWizard/MediaDalRilievo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  progettoId: string;
  media: RstProgettoMedia[];
  /** Il sopralluogo da cui nasce il preventivo: le sue foto si aggiungono con un tocco. */
  rilievo?: RilievoDellaRistrutturazione;
}

const BUCKET = BUCKET_MEDIA_PROGETTI;
const SENZA_PIANTA: RilievoDelBagno["collegamento"] = { survey_id: null, survey_area_id: null, planimetria_id: null, planimetria_locale_id: null };
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif", "application/pdf"]);
// Safari/iOS spesso non valorizza file.type per HEIC/HEIF: si ricava dall'estensione.
const ESTENSIONE_MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  heic: "image/heic", heif: "image/heif", pdf: "application/pdf",
};
const mimeDiFile = (file: File): string | null => {
  if (ALLOWED_MIMES.has(file.type)) return file.type;
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  return ESTENSIONE_MIME[ext] ?? null;
};

/** Tipi di media + metadati UI (label, icona, classe badge). */
const TIPI_MEDIA = [
  { value: "situazione", label: "Stato attuale", icon: Camera, badge: "border-slate-300 bg-slate-50 text-slate-700" },
  { value: "render", label: "Render / progetto", icon: Sparkles, badge: "border-violet-300 bg-violet-50 text-violet-700" },
  { value: "cantiere_simile", label: "Lavoro simile", icon: Building2, badge: "border-blue-300 bg-blue-50 text-blue-700" },
  { value: "allegato", label: "Allegato", icon: FileText, badge: "border-orange-300 bg-orange-50 text-orange-700" },
  { value: "planimetria", label: "Planimetria", icon: Map, badge: "border-emerald-300 bg-emerald-50 text-emerald-700" },
] as const;

const tipoMeta = (tipo: string) =>
  TIPI_MEDIA.find((t) => t.value === tipo) ?? TIPI_MEDIA[0];

const isPdf = (url: string) => /\.pdf($|\?)/i.test(url);

export default function StepMedia({ progettoId, media, rilievo }: Props) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const confirm = useConfirm();
  const upsertMut = useUpsertMedia(progettoId);
  const deleteMut = useDeleteMedia(progettoId);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  // Categoria scelta PRIMA di caricare: il sistema non indovina più dal tipo di
  // file, la dice chi carica (stato attuale, render, planimetria…).
  const [categoriaDaCaricare, setCategoriaDaCaricare] = useState<string>("situazione");

  // Drag & drop: si può trascinare i file ovunque nel riquadro, non solo
  // aprire il selettore di sistema col pulsante.
  const [trascinando, setTrascinando] = useState(false);
  const dragCounter = useRef(0);
  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!e.dataTransfer.types.includes("Files")) return;
    dragCounter.current += 1;
    setTrascinando(true);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounter.current = Math.max(0, dragCounter.current - 1);
    if (dragCounter.current === 0) setTrascinando(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounter.current = 0;
    setTrascinando(false);
    void handleFiles(e.dataTransfer.files);
  };

  // Ordina i media per `ordine` (poi created_at implicito dalla query): la
  // lista renderizzata è derivata, mai duplicata in stato (no setState-in-effect).
  const ordered = useMemo(
    () => [...media].sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0)),
    [media],
  );

  // ─── Upload (uno o più file) ───────────────────────────────────────────────
  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (!companyId) {
      toast.error(t("Azienda non disponibile"));
      return;
    }
    setUploading(true);
    let okCount = 0;
    // Base ordine = dopo l'ultimo esistente, così i nuovi si accodano.
    let nextOrdine = ordered.reduce((max, m) => Math.max(max, m.ordine ?? 0), -1) + 1;
    try {
      for (const scelto of Array.from(files)) {
        // HEIC (iPhone) diventa JPEG, visibile in ogni browser e nel PDF; le foto pesanti si riducono.
        const { file } = await riduciFoto(scelto);
        const mime = mimeDiFile(file);
        if (!mime) {
          toast.error(t("\"{name}\" non supportato", { name: file.name }), {
            description: t("Usa PNG, JPG, WEBP, HEIC o PDF."),
          });
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          toast.error(t("\"{name}\" troppo grande", { name: file.name }), { description: t("Massimo 20 MB per file.") });
          continue;
        }
        const ext = file.name.includes(".")
          ? file.name.split(".").pop()!.toLowerCase()
          : "bin";
        // folder[1] DEVE essere company_id (policy storage company-scoped).
        const storagePath = `${companyId}/ristrutturazione/${progettoId}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from(BUCKET)
          .upload(storagePath, file, { contentType: mime, upsert: false });
        if (upErr) {
          toast.error(t("Upload di \"{name}\" fallito", { name: file.name }), { description: upErr.message });
          continue;
        }
        // Nel progetto il riferimento, non un link: il bucket è privato.
        const url = riferimentoFile(BUCKET, storagePath);
        try {
          await upsertMut.mutateAsync({ url, tipo: categoriaDaCaricare, caption: null, ordine: nextOrdine });
          nextOrdine += 1;
          okCount += 1;
        } catch (e) {
          // Rollback del file caricato se la riga DB non viene creata.
          void supabase.storage.from(BUCKET).remove([storagePath]);
          toast.error(t("Registrazione di \"{name}\" fallita", { name: file.name }), {
            description: e instanceof Error ? e.message : t("Errore sconosciuto"),
          });
        }
      }
      if (okCount > 0) {
        toast.success(okCount === 1 ? t("File caricato") : t("{n} file caricati", { n: okCount }));
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // ─── Update riga (tipo / caption) ──────────────────────────────────────────
  const updateMedia = async (
    m: RstProgettoMedia,
    patch: Partial<Pick<RstProgettoMedia, "tipo" | "caption">>,
  ) => {
    try {
      await upsertMut.mutateAsync({
        id: m.id,
        url: m.url,
        tipo: patch.tipo ?? m.tipo,
        caption: patch.caption !== undefined ? patch.caption : m.caption,
        ordine: m.ordine,
      });
    } catch (e) {
      toast.error(t("Salvataggio non riuscito"), {
        description: e instanceof Error ? e.message : t("Errore sconosciuto"),
      });
    }
  };

  // ─── Riordino (swap di `ordine` con il vicino) ─────────────────────────────
  const move = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= ordered.length) return;
    const a = ordered[index];
    const b = ordered[target];
    const aOrd = a.ordine ?? index;
    const bOrd = b.ordine ?? target;
    try {
      await Promise.all([
        upsertMut.mutateAsync({ id: a.id, url: a.url, tipo: a.tipo, caption: a.caption, ordine: bOrd }),
        upsertMut.mutateAsync({ id: b.id, url: b.url, tipo: b.tipo, caption: b.caption, ordine: aOrd }),
      ]);
    } catch (e) {
      toast.error(t("Riordino non riuscito"), {
        description: e instanceof Error ? e.message : t("Errore sconosciuto"),
      });
    }
  };

  // ─── Elimina ───────────────────────────────────────────────────────────────
  const remove = async (m: RstProgettoMedia) => {
    const ok = await confirm({
      title: t("Eliminare questo file?"),
      description: t("Verrà rimosso dal progetto. L'operazione non può essere annullata."),
      confirmLabel: "Elimina",
      variant: "destructive",
    });
    if (!ok) return;
    try {
      await deleteMut.mutateAsync(m.id);
      // Best-effort: rimuovi anche il file dallo Storage.
      const file = riconosciFile(m.url);
      if (file?.bucket === BUCKET) void supabase.storage.from(BUCKET).remove([file.path]);
      toast.success(t("File eliminato"));
    } catch (e) {
      toast.error(t("Eliminazione non riuscita"), {
        description: e instanceof Error ? e.message : t("Errore sconosciuto"),
      });
    }
  };

  const busy = uploading || upsertMut.isPending;

  return (
    // Telefono: colonna con spazi fissi, così il titolo nascosto non lascia un buco in cima.
    // Si può trascinare un file ovunque in questo riquadro (non solo col pulsante).
    <div
      className={cn(
        "space-y-3 rounded-xl max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:space-y-0",
        trascinando && "outline outline-2 outline-dashed outline-primary outline-offset-4 bg-primary/5",
      )}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {rilievo && companyId && <MediaDalRilievo modulo="rst" progettoId={progettoId} companyId={companyId} media={media} rilievo={{ codice: rilievo.codice, foto: rilievo.foto, misure: null, collegamento: SENZA_PIANTA }} />}
      {/* Header + azione upload */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Telefono: il titolo lo dice già il passo in alto. */}
        <div className="max-sm:hidden">
          <h2 className="text-sm font-semibold text-slate-900">{t("Foto e allegati")}</h2>
          <p className="text-[11px] text-muted-foreground max-sm:hidden">
            {t("Stato attuale, render di progetto, lavori simili e documenti. Compaiono nel preventivo PDF.")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {busy && (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> {t("Caricamento…")}
            </span>
          )}
          <Select value={categoriaDaCaricare} onValueChange={setCategoriaDaCaricare} disabled={uploading}>
            <SelectTrigger
              className={cn("h-8 w-[168px] text-xs", ordered.length === 0 && "max-sm:hidden")}
              title={t("Carica come…")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIPI_MEDIA.map((tm) => (
                <SelectItem key={tm.value} value={tm.value} className="text-xs">{t(tm.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/heic,image/heif,application/pdf,.heic,.heif"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <Button variant="outline"
            type="button"
            size="sm"
            className={cn("gap-1.5 border-orange-300 text-orange-700 hover:bg-orange-50 hover:text-orange-800 dark:border-orange-500/40 dark:text-orange-300", ordered.length === 0 && "max-sm:hidden")}
            disabled={uploading || !companyId}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {t("Carica file")}
          </Button>
        </div>
      </div>

      {/* Telefono: al posto del riquadro vuoto un'area grande da toccare, che apre
          fotocamera o galleria (il bottone in alto sparisce finché non c'è nulla). */}
      {ordered.length === 0 && (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || !companyId}
          className={areaCaricamento(false, "flex h-36 w-full flex-col items-center justify-center gap-2 text-foreground disabled:opacity-60 sm:hidden")}
        >
          <FogliCaricamento occupato={uploading} />
          <span className="text-[13px] font-medium">{t("Scatta o carica foto")}</span>
        </button>
      )}
      {ordered.length === 0 ? (
        <Card className="max-sm:hidden">
          <CardContent className="p-0">
            <EmptyState
              icon={ImageIcon}
              title={t("Nessuna foto o allegato")}
              description={t("Aggiungi foto dello stato attuale, render del progetto o lavori simili: renderanno il preventivo molto più convincente. Puoi anche trascinarle qui.")}
              action={{
                label: t("Carica il primo file"),
                icon: Upload,
                onClick: () => fileInputRef.current?.click(),
                primary: true,
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 max-sm:grid-cols-2 max-sm:gap-2">
          {/* Telefono: due per riga, foto e didascalia; il cestino sta sulla foto. */}
          {ordered.map((m, index) => (
            <MediaCard
              key={m.id}
              media={m}
              index={index}
              total={ordered.length}
              disabled={busy}
              onChangeTipo={(tipo) => void updateMedia(m, { tipo })}
              onChangeCaption={(caption) => void updateMedia(m, { caption })}
              onMoveUp={() => void move(index, -1)}
              onMoveDown={() => void move(index, 1)}
              onDelete={() => void remove(m)}
            />
          ))}
        </div>
      )}

      {ordered.length > 0 && (
        <p className="text-center text-[11px] text-muted-foreground max-sm:hidden">
          {t("{n} file · PNG, JPG, WEBP, HEIC o PDF · max 20 MB", { n: ordered.length })}
        </p>
      )}
    </div>
  );
}

// ─── Card singolo media ───────────────────────────────────────────────────────
interface MediaCardProps {
  media: RstProgettoMedia;
  index: number;
  total: number;
  disabled: boolean;
  onChangeTipo: (tipo: string) => void;
  onChangeCaption: (caption: string) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

function MediaCard({
  media, index, total, disabled,
  onChangeTipo, onChangeCaption, onMoveUp, onMoveDown, onDelete,
}: MediaCardProps) {
  const tr = useT();
  const meta = tipoMeta(media.tipo);
  const TipoIcon = meta.icon;
  const pdf = isPdf(media.url);
  // Il file è nel bucket privato: si mostra col link firmato ("" finché non arriva).
  const link = useFileRiservato(media.url);

  // Caption: stato locale seedato dal valore server tramite `key` sulla riga
  // (vedi sotto). Salvataggio on-blur per non spammare update a ogni tasto.
  const [caption, setCaption] = useState(media.caption ?? "");

  return (
    <Card className="overflow-hidden">
      <CardContent className="space-y-2.5 p-2.5 max-sm:space-y-1.5 max-sm:p-1.5">
        {/* Anteprima */}
        <div className="relative aspect-[4/3] overflow-hidden rounded-lg border bg-muted/40">
          {pdf ? (
            <a
              href={link || undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground transition-colors hover:bg-muted/60"
            >
              <FileText className="h-9 w-9 text-orange-500" />
              <span className="text-[11px] font-medium">{tr("Apri PDF")}</span>
            </a>
          ) : link ? (
            <img
              src={link}
              alt={media.caption ?? meta.label}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : null}
          <Badge
            variant="outline"
            className={cn("absolute left-1.5 top-1.5 gap-1 text-[10px] backdrop-blur max-sm:hidden", meta.badge)}
          >
            <TipoIcon className="h-3 w-3" />
            {meta.label}
          </Badge>
          {/* Telefono: il tipo lo dice la tendina sotto (via l'etichetta sulla foto)
              e il cestino sta qui, al posto della riga di azioni con le frecce. */}
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="tap-compact absolute right-1 top-1 h-7 w-7 bg-white/90 text-rose-600 shadow-sm hover:bg-white sm:hidden"
            disabled={disabled}
            onClick={onDelete}
            aria-label={tr("Elimina")}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Tipo */}
        <Select value={media.tipo} onValueChange={onChangeTipo} disabled={disabled}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIPI_MEDIA.map((t) => (
              <SelectItem key={t.value} value={t.value} className="text-xs">
                {tr(t.label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Caption */}
        <Input
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          onBlur={() => {
            if ((media.caption ?? "") !== caption) onChangeCaption(caption);
          }}
          placeholder={tr("Didascalia (opzionale)…")}
          className="h-8 text-xs"
          disabled={disabled}
        />

        {/* Azioni */}
        <div className="flex items-center justify-between max-sm:hidden">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              disabled={disabled || index === 0}
              onClick={onMoveUp}
              title={tr("Sposta su")}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              disabled={disabled || index === total - 1}
              onClick={onMoveDown}
              title={tr("Sposta giù")}
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7 text-rose-500 hover:bg-rose-50 hover:text-rose-600"
            disabled={disabled}
            onClick={onDelete}
            title={tr("Elimina")}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
