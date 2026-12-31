import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import {
  allegatoTicket,
  TICKET_ATTACHMENTS_BUCKET,
} from "@/lib/tickets/allegato";
import { alleggerisciFoto } from "@/lib/commesse/riduciFoto";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";
import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LinkAllegatoTicket } from "./LinkAllegatoTicket";
import {
  completaAllegato,
  preparaAllegato,
  type AllegatoDaCaricare,
} from "@/lib/tickets/caricaAllegato";
import { Upload, Loader2, RefreshCw, AlertCircle } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TicketAttachmentsProps {
  ticketId: string;
  canUpload?: boolean;
}

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

export function TicketAttachments(props: TicketAttachmentsProps) {
  return <AllegatiPerTicket key={props.ticketId} {...props} />;
}

function AllegatiPerTicket({
  ticketId,
  canUpload = true,
}: TicketAttachmentsProps) {
  const t = useT();
  const [momento, impostaMomento] = useState("");
  const [filtro, filtra] = useState("");
  const momenti = ["Prima", "Durante", "Dopo"];
  const camera = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [isDragging, setIsDragging] = useState(false);
  const [mancanti, setMancanti] = useState<AllegatoDaCaricare[]>([]);
  const daCompletare = useRef<AllegatoDaCaricare[]>([]);
  const inCorso = useRef(false);
  useEffect(() => {
    const primaDiUscire = (event: BeforeUnloadEvent) => {
      if (daCompletare.current.length === 0) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", primaDiUscire);
    return () => {
      window.removeEventListener("beforeunload", primaDiUscire);
      if (daCompletare.current.length > 0) {
        toast({
          title: t("Allegati ancora da completare"),
          description: t(
            "I file già collegati restano nel ticket. Per quelli mancanti torna a selezionare i file.",
          ),
        });
      }
    };
  }, []);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.types.includes("Files")) setIsDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) setIsDragging(false);
  };
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;
    const files = Array.from(e.dataTransfer.files);
    aggiungi(files);
  };

  const {
    data: attachments = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.ticketAttachments.byTicket(ticketId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ticket_messages")
        .select("id, attachment_url, created_at")
        .eq("ticket_id", ticketId)
        .not("attachment_url", "is", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []).filter((m) => m.attachment_url);
    },
    staleTime: 30_000,
  });

  const visibili = attachments.filter(
    (a) =>
      !filtro ||
      allegatoTicket(a.attachment_url!, ticketId).nome.startsWith(filtro + "-"),
  );
  const scaricaZip = useMutation({
    mutationFn: async () => {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      let bytes = 0;
      for (const [index, a] of visibili.entries()) {
        const { path, nome } = allegatoTicket(a.attachment_url!, ticketId);
        if (!path) throw new Error(t("Allegato non disponibile"));
        const { data, error } = await supabase.storage
          .from(TICKET_ATTACHMENTS_BUCKET)
          .download(path);
        if (error || !data)
          throw new Error(t("Scaricamento non riuscito. Riprova."));
        bytes += data.size;
        if (bytes > 100 * 1024 * 1024)
          throw new Error(t("Oltre 100 MB scarica i file singolarmente."));
        zip.file(String(index + 1) + "-" + nome.replace(/[\\/]/g, "_"), data);
      }
      await salvaDocumento(
        await zip.generateAsync({ type: "blob" }),
        "allegati-" + ticketId + ".zip",
      );
    },
    onError: (e: Error) =>
      toast({
        title: t("Archivio non creato"),
        description: e.message,
        variant: "destructive",
      }),
  });

  const uploadMutation = useMutation({
    mutationFn: async (fileDaInviare: AllegatoDaCaricare[]) => {
      if (!user?.id)
        throw new Error(
          t("Sessione non valida. Ricarica la pagina e riprova."),
        );
      const falliti: AllegatoDaCaricare[] = [];
      for (const allegato of fileDaInviare) {
        try {
          await completaAllegato(allegato, ticketId, user.id);
        } catch {
          falliti.push(allegato);
        }
      }
      return falliti;
    },
    onSuccess: (falliti, inviati) => {
      daCompletare.current = falliti;
      setMancanti(falliti);
      if (falliti.length > 0) {
        toast({
          title: t("{n} allegati da completare", { n: falliti.length }),
          description: t("Riprova mancanti per completare i file in elenco."),
        });
      } else {
        toast({
          title:
            inviati.length === 1
              ? t("Allegato caricato")
              : t("Allegati caricati"),
        });
      }
      queryClient.invalidateQueries({
        queryKey: queryKeys.ticketAttachments.byTicket(ticketId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.adminTicketMessages.byTicket(ticketId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.customerTickets.messages(ticketId),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.companyTickets.all });
    },
    onError: (err: Error) => {
      toast({
        title: t("Caricamento non completato"),
        description: err.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      inCorso.current = false;
    },
  });

  const invia = (files: AllegatoDaCaricare[]) => {
    if (inCorso.current || files.length === 0) return;
    inCorso.current = true;
    daCompletare.current = files;
    setMancanti(files);
    uploadMutation.mutate(files);
  };
  const aggiungi = async (scelti: File[]) => {
    if (!canUpload) return;
    if (inCorso.current || daCompletare.current.length > 0) return;
    // Le foto del telefono si alleggeriscono prima di controllare il peso.
    const files = await alleggerisciFoto(scelti);
    if (inCorso.current || daCompletare.current.length > 0) return;
    const validi = files.filter((file) => {
      const errore =
        file.size > MAX_FILE_SIZE
          ? "Supera il limite di 10 MB"
          : !ALLOWED_TYPES.includes(file.type)
            ? "Tipo file non supportato"
            : null;
      if (errore)
        toast({
          title: errore,
          description: file.name,
          variant: "destructive",
        });
      return !errore;
    });
    if (validi.length) filtra("");
    invia(
      validi.map((file) =>
        preparaAllegato(
          ticketId,
          momento && file.type.startsWith("image/")
            ? new File([file], momento + "-" + file.name, {
                type: file.type,
                lastModified: file.lastModified,
              })
            : file,
        ),
      ),
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    aggiungi(files);
    e.target.value = "";
  };

  return (
    <Card
      className="relative"
      onDragEnter={canUpload ? handleDragEnter : undefined}
      onDragLeave={canUpload ? handleDragLeave : undefined}
      onDragOver={canUpload ? handleDragOver : undefined}
      onDrop={canUpload ? handleDrop : undefined}
    >
      {isDragging && (
        <div className="area-caricamento-sopra pointer-events-none absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-primary bg-background/90 backdrop-blur-sm">
          <FogliCaricamento />
          <p className="text-sm font-medium text-primary">
            {t("Rilascia per caricare")}
          </p>
        </div>
      )}
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="mr-auto text-sm font-medium">
            {t("Allegati")} ({attachments.length})
          </CardTitle>
          {visibili.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={scaricaZip.isPending}
              onClick={() => scaricaZip.mutate()}
            >
              {scaricaZip.isPending ? t("Preparazione…") : t("Scarica ZIP")}
            </Button>
          )}
          {canUpload && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={uploadMutation.isPending || mancanti.length > 0}
                onClick={() => camera.current?.click()}
              >
                {t("Scatta foto")}
              </Button>
              <input
                ref={camera}
                type="file"
                capture="environment"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={handleFileChange}
              />
            </>
          )}
          <Button
            aria-label={t("Carica allegati")}
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={
              !canUpload || uploadMutation.isPending || mancanti.length > 0
            }
            onClick={() => fileInputRef.current?.click()}
          >
            {uploadMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
        {canUpload && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            {t("Prefisso nuove foto")}
            <select
              className="rounded-md border bg-background p-2"
              value={momento}
              onChange={(e) => impostaMomento(e.target.value)}
            >
              <option value="">{t("Nessuno")}</option>
              {momenti.map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
            </select>
          </label>
        )}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {["", ...momenti].map((v) => (
              <Button
                type="button"
                size="sm"
                key={v}
                variant={filtro === v ? "scelta" : "outline"}
                aria-pressed={filtro === v}
                onClick={() => filtra(v)}
              >
                {t(v || "Tutti")}
              </Button>
            ))}
          </div>
        )}
      </CardHeader>
      <CardContent>
        {mancanti.length > 0 && !uploadMutation.isPending && (
          <div
            className="mb-3 rounded-md border border-allerta-200 bg-allerta-50 p-3 text-sm text-allerta-900"
            role="status"
          >
            <p className="font-medium">{t("Allegati da completare")}</p>
            <ul className="my-2 space-y-1">
              {mancanti.map((a) => (
                <li key={a.id} className="break-all">
                  {a.file.name}
                </li>
              ))}
            </ul>
            <Button variant="outline" size="sm" onClick={() => invia(mancanti)}>
              {t("Riprova mancanti")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                daCompletare.current = [];
                setMancanti([]);
              }}
            >
              {t("Rimuovi dalla coda")}
            </Button>
          </div>
        )}
        {isLoading ? (
          <p className="text-xs text-muted-foreground">{t("Caricamento...")}</p>
        ) : isError ? (
          <div className="flex flex-col items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-center">
            <AlertCircle className="h-4 w-4 text-red-600" />
            <p className="text-xs text-red-700">
              {t("Impossibile caricare gli allegati.")}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() => refetch()}
            >
              <RefreshCw className="mr-1.5 h-3 w-3" />
              {t("Riprova")}
            </Button>
          </div>
        ) : attachments.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-2">
            {t("Nessun allegato")}
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {!visibili.length && (
              <p className="text-sm text-muted-foreground">
                {t("Nessun allegato con questo prefisso.")}
              </p>
            )}
            {visibili.map((a) => (
              <LinkAllegatoTicket
                key={a.id}
                ticketId={ticketId}
                riferimento={a.attachment_url!}
                className="min-w-0 w-full rounded-lg border p-2 transition-colors hover:bg-muted/50 [&_img]:h-16 [&_img]:w-16"
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
