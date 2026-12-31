import { ProveCantiere } from "./ProveCantiere";
import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { TaskSearch, TaskFilters } from "./TaskFilter";
import { matchesTask } from "@/lib/attivita/workspace";
import { TaskPhoto } from "./TaskPhoto";
import { AudioNote, FilePreview } from "./AudioNote";
/**
 * Allegati di un'attività: foto di cantiere, bolle, DDT, verbali.
 * File nel bucket privato `task-attachments` (cartella azienda/task), riga in
 * `task_attachments`; ogni download verifica la sessione e i permessi correnti.
 */
import { useRef, useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  FileText,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MAX_BYTES = 20 * 1024 * 1024;
const TIPI_AMMESSI =
  /^(audio\/(ogg|webm|mp4|mpeg|wav)|image\/(png|jpe?g|webp|heic|gif)|application\/pdf|application\/(msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet))|application\/vnd\.ms-excel|text\/plain)$/i;

interface Allegato {
  id: string;
  file_name: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
}

interface Props {
  visible?: boolean;
  delegate?: (text: string) => void;
  taskId: string;
  companyId: string;
  readOnly?: boolean;
}

function formatoDimensione(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Nome file senza caratteri che lo storage rifiuta; l'originale resta in tabella. */
function nomeSicuro(nome: string): string {
  return (
    nome
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .slice(0, 120) || "allegato"
  );
}

function percorsoAllegato(companyId:string, taskId:string, file:File) {
  return `${companyId}/${taskId}/${Date.now()}-${nomeSicuro(file.name)}`;
}

export function TaskAllegati({ taskId, companyId, readOnly, delegate, visible }: Props) {
  const t = useT();
  const confirm = useConfirm();
  const { user } = useAuth();
  const solaLettura = usePermissions().solaLettura || readOnly;
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [caricamento, setCaricamento] = useState(false);
  const [search, change] = useState("");
  const [kind, select] = useState<"all" | "image" | "audio" | "docs">("all");
  const chiave = ["task-attachments", taskId, user?.id, companyId];

  const {
    data: allegati = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<Allegato[]>({
    queryKey: chiave,
    enabled: !!taskId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_attachments")
        .select(
          "id, file_name, storage_path, mime_type, size_bytes, created_at",
        )
        .eq("task_id", taskId)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Allegato[];
    },
  });

  const found = allegati.filter((a) => matchesTask(search, a.file_name));
  const groups = {
    all: found,
    image: found.filter((a) => a.mime_type?.startsWith("image/")),
    audio: found.filter((a) => a.mime_type?.startsWith("audio/")),
    docs: found.filter((a) => !a.mime_type?.match(/^(image|audio)\//)),
  };
  const carica = async (files: FileList | File[] | null) => {
    if (solaLettura || caricamento || !files || files.length === 0) return;
    setCaricamento(true);
    let caricati = 0;
    try {
      for (const file of Array.from(files)) {
        if (file.size > MAX_BYTES) {
          toast.error(t("{nome}: oltre 20 MB", { nome: file.name }));
          continue;
        }
        if (file.type && !TIPI_AMMESSI.test(file.type)) {
          toast.error(
            t("{nome}: tipo non ammesso (immagini, PDF, Word, Excel, testo)", {
              nome: file.name,
            }),
          );
          continue;
        }
        const path = percorsoAllegato(companyId, taskId, file);
        const { error: upErr } = await supabase.storage
          .from("task-attachments")
          .upload(path, file, {
            contentType: file.type || undefined,
            upsert: false,
          });
        if (upErr) {
          toast.error(
            t("{nome}: caricamento non riuscito", { nome: file.name }),
            { description: upErr.message },
          );
          continue;
        }
        const { error: insErr } = await supabase
          .from("task_attachments")
          .insert({
            task_id: taskId,
            company_id: companyId,
            file_name: file.name,
            storage_path: path,
            mime_type: file.type || null,
            size_bytes: file.size,
            uploaded_by: user?.id ?? null,
          });
        if (insErr) {
          await supabase.storage.from("task-attachments").remove([path]);
          toast.error(t("{nome}: non registrato", { nome: file.name }), {
            description: insErr.message,
          });
          continue;
        }
        caricati += 1;
      }
      if (caricati > 0) {
        toast.success(
          caricati === 1
            ? t("Allegato caricato")
            : t("{n} allegati caricati", { n: caricati }),
        );
        change("");
        select("all");
        queryClient.invalidateQueries({ queryKey: ["task-mail"] });
        queryClient.invalidateQueries({ queryKey: chiave });
        void queryClient.invalidateQueries({ queryKey: ["task-site",companyId,user?.id,taskId] });
        queryClient.invalidateQueries({ queryKey: ["registro-giornata"] });
      }
      return caricati > 0;
    } catch {
      toast.error(t("Caricamento interrotto"));
      return false;
    } finally {
      setCaricamento(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const apri = async (a: Allegato) => {
    // Authorize every download using the current session, without a reusable signed link.
    const { data, error } = await supabase.storage
      .from("task-attachments")
      .download(a.storage_path);
    if (error || !data) {
      toast.error(t("File non disponibile"), { description: error?.message });
      return;
    }
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = a.file_name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  const elimina = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (a: Allegato) => {
      const { error } = await supabase
        .from("task_attachments")
        .delete()
        .eq("id", a.id);
      if (error) throw error;
      await supabase.storage.from("task-attachments").remove([a.storage_path]);
    },
    onSuccess: () => {
      toast.success(t("Allegato eliminato"));
      queryClient.invalidateQueries({ queryKey: ["task-mail"] });
      queryClient.invalidateQueries({ queryKey: chiave });
      void queryClient.invalidateQueries({ queryKey: ["task-site",companyId,user?.id,taskId] });
      queryClient.invalidateQueries({ queryKey: ["registro-giornata"] });
    },
    onError: (e: Error) =>
      toast.error(t("Eliminazione non riuscita"), { description: e.message }),
  });

  if (isError)
    return (
      <Button type="button" variant="outline" onClick={() => void refetch()}>
        {t("Allegati non disponibili")} · {t("Riprova")}
      </Button>
    );
  return (
    <section className="space-y-3">
      {!solaLettura && user?.id && visible !== false && <ProveCantiere key={JSON.stringify(chiave)} ambito={JSON.stringify(chiave)}
        carica={carica} occupato={caricamento} nomi={allegati.map(a=>a.file_name)} delega={delegate}/>}
      {allegati.length > 0 && <div className="flex items-center gap-2">
        <span className="flex-1 text-sm text-muted-foreground">
          {t("Allegati ({n})", { n: allegati.length })}
        </span>
        <Button
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 text-xs"
          disabled={caricamento || solaLettura}
          onClick={() => inputRef.current?.click()}
        >
          {caricamento ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          {t("Carica")}
        </Button>
      </div>}
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        accept="audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
        onChange={(e) => {
          void carica(e.target.files);
        }}
        aria-label={t("Carica allegati")}
      />
      {!solaLettura && (
        <AudioNote
          delegate={delegate}
          key={taskId}
          upload={carica}
          busy={caricamento}
          visible={visible}
        />
      )}
      {!solaLettura && (
        <button
          type="button"
          data-primo=""
          className={areaCaricamento(false, "mb-3 flex w-full flex-col items-center gap-1.5 px-2 py-4 text-xs font-medium text-primary")}
          disabled={caricamento}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void carica(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
        >
          <FogliCaricamento piccoli occupato={caricamento} />
          {caricamento
            ? t("Caricamento…")
            : t("Trascina qui i file o selezionali")}
          <span className="text-xs font-normal text-muted-foreground">
            20 MB / {t("File")}
          </span>
        </button>
      )}
      {(allegati.length > 2 || search || kind !== "all") && (
        <div className="space-y-2">
          <TaskSearch
            label={t("Cerca") + " · " + t("Allegati")}
            value={search}
            change={change}
          />
          <TaskFilters<"all" | "image" | "audio" | "docs">
            active={kind}
            select={select}
            items={[
              ["all", "Tutti", groups.all.length],
              ["image", "Immagini", groups.image.length],
              ["docs", "Documenti", groups.docs.length],
              ["audio", "Audio", groups.audio.length],
            ]}
          />
          {allegati.length > 0 && !groups[kind].length && (
            <p className="text-sm text-muted-foreground">
              {t("Nessun risultato")}
            </p>
          )}
        </div>
      )}
      {isLoading ? (
        <p className="text-xs text-muted-foreground">{t("Caricamento…")}</p>
      ) : allegati.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("Nessun file")}
          <span className="hidden sm:inline">
            {t(
              ". Foto di cantiere, bolle e verbali si allegano qui (fino a 20 MB l'uno)",
            )}
          </span>
          .
        </p>
      ) : (
        <ul className="divide-y">
          {groups[kind].map((a) => {
            const Icona = a.mime_type?.startsWith("image/")
              ? ImageIcon
              : FileText;
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                <Icona className="h-4 w-4 shrink-0 text-orange-600" />
                <div className="order-last flex basis-full flex-wrap items-center gap-3 ps-6 empty:hidden">
                  {!solaLettura &&
                    /^image\/(jpeg|png|webp)$/i.test(a.mime_type ?? "") && (
                      <TaskPhoto origine={a.file_name} path={a.storage_path} upload={carica} />
                    )}
                  <FilePreview
                    delegate={delegate}
                    canTranscribe={!solaLettura}
                    key={a.storage_path}
                    path={a.storage_path}
                    mime={a.mime_type ?? ""}
                  />
                </div>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-start text-sm font-medium hover:underline [overflow-wrap:anywhere]"
                  onClick={() => {
                    void apri(a);
                  }}
                  title={a.file_name}
                >
                  {a.file_name}
                </button>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {formatoDimensione(a.size_bytes)}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label={t("Elimina {nome}", { nome: a.file_name })}
                  onClick={async () => {
                    if (await confirm({ title: t("Elimina {nome}", { nome: a.file_name }) + "?", confirmLabel: t("Elimina"), variant: "destructive" }))
                      elimina.mutate(a);
                  }}
                  disabled={elimina.isPending || solaLettura}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
