/**
 * Gli allegati interni di un preventivo, dentro il popup (28/12/2026): foto, PDF, Word, Excel. Si caricano anche su un
 * preventivo già vinto, perché non toccano il documento firmato: non entrano nel PDF e il cliente non li riceve.
 */
import { useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileImage, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatDateShort } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";
import { openAttachmentInTab } from "@/components/orders/filePreviewUtils";
import { dimensioneLeggibile, nomeFileSicuro } from "@/components/fatturazione/AllegatiFattura";
import type { TipoCopiaPreventivo } from "@/lib/quotes/copiaPreventivoAtomica";

const BUCKET = "preventivi-allegati";
const MAX_BYTES = 20 * 1024 * 1024;
const FORMATI = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip";
/** Alcuni computer non dicono il tipo del file: si ricava dal nome, che il contenitore accetta solo se in elenco. */
const TIPO_DA_NOME: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", gif: "image/gif",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv", txt: "text/plain", zip: "application/zip",
};
const db = supabase as unknown as SupabaseClient;

interface Allegato { id: string; file_name: string; storage_path: string; mime_type: string | null; size_bytes: number | null; created_at: string }

export function AllegatiInterni({ company, tipo, id, modifica }: { company: string; tipo: TipoCopiaPreventivo; id: string; modifica: boolean }) {
  const t = useT();
  const client = useQueryClient();
  const conferma = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [carico, setCarico] = useState(false);
  const [sopra, setSopra] = useState(false);
  const chiave = ["preventivo-allegati", company, id];
  const { data: allegati = [], isLoading, isError, refetch } = useQuery({
    queryKey: chiave,
    queryFn: async () => {
      const { data, error } = await db.from("preventivi_allegati").select("id,file_name,storage_path,mime_type,size_bytes,created_at")
        .eq("company_id", company).eq("documento_id", id).order("created_at");
      if (error) throw error;
      return (data ?? []) as Allegato[];
    },
  });

  const carica = async (files: File[]) => {
    if (!files.length || carico || !modifica) return;
    setCarico(true);
    let fatti = 0;
    for (const file of files) {
      try {
        const mime = TIPO_DA_NOME[file.name.split(".").pop()?.toLowerCase() ?? ""];
        if (!mime) throw new Error(t("Formato non accettato: vanno bene PDF, foto, Word, Excel e ZIP."));
        if (file.size > MAX_BYTES) throw new Error(t("Il file supera i 20 MB."));
        const percorso = `${company}/${tipo}/${id}/${crypto.randomUUID()}-${nomeFileSicuro(file.name)}`;
        const su = await supabase.storage.from(BUCKET).upload(percorso, file, { contentType: mime, upsert: false });
        if (su.error) throw su.error;
        const { error } = await db.from("preventivi_allegati").insert({
          company_id: company, tipo, documento_id: id, file_name: file.name.slice(0, 200), storage_path: percorso, mime_type: mime, size_bytes: file.size,
        });
        if (error) {
          // Senza la riga il file resterebbe nel contenitore senza che nessuno lo veda.
          await supabase.storage.from(BUCKET).remove([percorso]);
          throw error;
        }
        fatti += 1;
      } catch (e) {
        toast.error(t("«{nome}» non caricato", { nome: file.name }), { description: messaggioErrore(e) });
      }
    }
    if (fatti) {
      toast.success(fatti === 1 ? t("Allegato caricato") : t("{n} allegati caricati", { n: fatti }));
      await client.invalidateQueries({ queryKey: chiave });
    }
    setCarico(false);
  };

  const scarica = async (a: Allegato) => {
    const { data, error } = await supabase.storage.from(BUCKET).download(a.storage_path);
    if (error || !data) { toast.error(t("Impossibile aprire il file")); return; }
    await salvaDocumento(data, a.file_name);
  };

  const elimina = async (a: Allegato) => {
    if (!(await conferma({ title: t("Eliminare «{nome}»?", { nome: a.file_name }), description: t("Il file viene cancellato e non si può recuperare."), confirmLabel: t("Elimina"), variant: "destructive" }))) return;
    // Prima la riga: se il file non si toglie resta nascosto, mai un allegato in elenco che non si apre.
    const { data, error } = await db.from("preventivi_allegati").delete().eq("id", a.id).eq("company_id", company).select("id");
    if (error || !data?.length) { toast.error(t("Allegato non eliminato"), { description: error ? messaggioErrore(error) : t("Non hai i permessi per questa operazione") }); return; }
    const tolto = await supabase.storage.from(BUCKET).remove([a.storage_path]);
    if (tolto.error) console.error("File dell'allegato non rimosso", tolto.error);
    toast.success(t("Allegato eliminato"));
    await client.invalidateQueries({ queryKey: chiave });
  };

  return (
    <section
      aria-label={t("Allegati")}
      className={`space-y-2 rounded-lg ${sopra ? "outline-dashed outline-2 outline-offset-4 outline-primary" : ""}`}
      onDragOver={(e) => { if (modifica && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setSopra(true); } }}
      onDragLeave={() => setSopra(false)}
      onDrop={(e) => { if (!modifica) return; e.preventDefault(); setSopra(false); void carica(Array.from(e.dataTransfer.files)); }}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Allegati")}{allegati.length ? ` (${allegati.length})` : ""}</h3>
        {modifica && (
          <Button size="sm" variant="outline" className="max-sm:min-h-11" disabled={carico} onClick={() => input.current?.click()}>
            {carico ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Upload className="mr-1.5 size-4" />}{carico ? t("Caricamento…") : t("Aggiungi file")}
          </Button>
        )}
        <input ref={input} type="file" multiple hidden accept={FORMATI} aria-label={t("Aggiungi file")}
          onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void carica(files); }} />
      </div>
      {isError ? (
        <p role="alert" className="text-destructive">{t("Allegati non disponibili.")} <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button></p>
      ) : isLoading ? (
        <p className="text-muted-foreground">{t("Caricamento…")}</p>
      ) : !allegati.length ? (
        <p className="text-muted-foreground">{modifica ? t("Nessun allegato. Trascina qui foto, PDF, Word o Excel: li vede solo l'ufficio.") : t("Nessun allegato.")}</p>
      ) : (
        <>
          <ul className="divide-y rounded-lg border">
            {allegati.map((a) => {
              const Icona = a.mime_type?.startsWith("image/") ? FileImage : FileText;
              return (
                <li key={a.id} className="flex items-center gap-2 px-3 py-1.5">
                  <Icona className="size-4 shrink-0 text-muted-foreground" />
                  <button type="button" className="min-w-0 flex-1 truncate py-1 text-left font-medium hover:underline" title={a.file_name}
                    onClick={() => void openAttachmentInTab(a.storage_path, BUCKET, a.file_name)}>{a.file_name}</button>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground max-sm:hidden">{dimensioneLeggibile(a.size_bytes)} · {formatDateShort(a.created_at)}</span>
                  <Button size="icon" variant="ghost" className="size-8 max-sm:size-11" aria-label={t("Scarica {nome}", { nome: a.file_name })} onClick={() => void scarica(a)}><Download className="size-4" /></Button>
                  {modifica && <Button size="icon" variant="ghost" className="size-8 text-destructive max-sm:size-11" aria-label={t("Elimina {nome}", { nome: a.file_name })} onClick={() => void elimina(a)}><Trash2 className="size-4" /></Button>}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">{t("Li vede solo l'ufficio: non entrano nel PDF e il cliente non li riceve.")}</p>
        </>
      )}
    </section>
  );
}
