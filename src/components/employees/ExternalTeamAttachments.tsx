import { useState, useRef } from "react";
import { riduciFoto } from "@/lib/commesse/riduciFoto";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { logger } from "@/utils/logger";
import {
  FileText,
  Image,
  Upload,
  Trash2,
  Download,
  Calendar,
  AlertCircle,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import {
  EXTERNAL_TEAM_DOCUMENT_TYPES,
  getDocumentTypeLabel,
} from "@/lib/documentTypes";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface ExternalTeamAttachment {
  id: string;
  external_team_id: string;
  file_name: string;
  file_url: string;
  file_type: string;
  file_size: number;
  document_type: string | null;
  expiry_date: string | null;
  notes: string | null;
  created_at: string;
}

interface ExternalTeamAttachmentsProps {
  team: {
    id: string;
    name: string;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/jpeg",
  "image/png",
  "image/webp",
];

export function ExternalTeamAttachments({
  team,
  open,
  onOpenChange,
}: ExternalTeamAttachmentsProps) {
  const t = useT();
  const { user } = useAuth();
  
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [documentType, setDocumentType] = useState<string>("altro");
  const [expiryDate, setExpiryDate] = useState<Date | undefined>();
  const [notes, setNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Fetch attachments
  const { data: attachments = [], isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["external-team-attachments", team.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("external_team_attachments")
        .select("*")
        .eq("external_team_id", team.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Missing attachment list");
      return data as ExternalTeamAttachment[];
    },
    enabled: open,
  });

  // Upload mutation
  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      if (!user) throw new Error("Non autenticato");

      const timestamp = Date.now();
      const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_");
      const filePath = `external-teams/${team.id}/${timestamp}-${sanitizedName}`;

      // Upload to storage
      const { error: uploadError } = await supabase.storage
        .from("personnel-attachments")
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      // Save relative path for signed URL access
      const { error: dbError } = await supabase
        .from("external_team_attachments")
        .insert({
          external_team_id: team.id,
          file_name: file.name,
          file_url: filePath,
          file_type: file.type,
          file_size: file.size,
          document_type: documentType,
          expiry_date: expiryDate ? format(expiryDate, "yyyy-MM-dd") : null,
          notes: notes || null,
          uploaded_by: user.id,
        });

      if (dbError) throw dbError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["external-team-attachments", team.id],
      });
      toast.success(t("Documento caricato"), { description: t("Il documento è stato caricato con successo.") });
      resetUploadForm();
    },
    onError: (error) => {
      logger.error("Upload error:", error);
      toast.error(t("Errore"), { description: t("Si è verificato un errore durante il caricamento.") });
    },
  });

  // Delete mutation
  const getStoragePath = (fileUrl: string) => {
    if (fileUrl.startsWith("http")) {
      const parts = fileUrl.split("/personnel-attachments/");
      if (parts.length > 1) return decodeURIComponent(parts[1]);
    }
    return fileUrl;
  };

  const getSignedUrl = async (fileUrl: string) => {
    const path = getStoragePath(fileUrl);
    const { data } = await supabase.storage.from("personnel-attachments").createSignedUrl(path, 3600);
    return data?.signedUrl || fileUrl;
  };

  const deleteMutation = useMutation({
    mutationFn: async (attachment: ExternalTeamAttachment) => {
      const filePath = getStoragePath(attachment.file_url);
      await supabase.storage.from("personnel-attachments").remove([filePath]);

      const { error } = await supabase
        .from("external_team_attachments")
        .delete()
        .eq("id", attachment.id);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["external-team-attachments", team.id],
      });
      toast.success(t("Documento eliminato"), { description: t("Il documento è stato eliminato.") });
    },
    onError: () => {
      toast.error(t("Errore"), { description: t("Si è verificato un errore durante l'eliminazione.") });
    },
  });

  const resetUploadForm = () => {
    setShowUploadForm(false);
    setSelectedFile(null);
    setDocumentType("altro");
    setExpiryDate(undefined);
    setNotes("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const originale = e.target.files?.[0];
    if (!originale) return;
    // Le foto del telefono pesano 3-8 MB: si alleggeriscono prima di controllare il peso.
    const { file } = await riduciFoto(originale);

    if (file.size > MAX_FILE_SIZE) {
      toast.error(t("File troppo grande"), { description: t("Il file non può superare i 10MB.") });
      return;
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      toast.error(t("Tipo file non supportato"), { description: t("Formati supportati: PDF, Word, Excel, immagini.") });
      return;
    }

    setSelectedFile(file);
    setShowUploadForm(true);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setIsUploading(true);
    try {
      await uploadMutation.mutateAsync(selectedFile);
    } finally {
      setIsUploading(false);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const isExpired = (date: string | null) => {
    if (!date) return false;
    return new Date(date) < new Date();
  };

  const isExpiringSoon = (date: string | null) => {
    if (!date) return false;
    const expiryDate = new Date(date);
    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);
    return expiryDate <= thirtyDaysFromNow && expiryDate >= new Date();
  };

  const getFileIcon = (fileType: string) => {
    if (fileType.startsWith("image/")) {
      return <Image className="h-5 w-5 text-blue-500" />;
    }
    return <FileText className="h-5 w-5 text-orange-500" />;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            {t("Documenti - {nome}", { nome: String(team.name ?? "") })}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Upload Button */}
          <div className="flex justify-end">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp"
              onChange={handleFileChange}
            />
            <Button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
            >
              <Upload className="h-4 w-4 mr-2" />
              {t("Carica Documento")}
            </Button>
          </div>

          {/* Upload Form */}
          {showUploadForm && selectedFile && (
            <div className="border rounded-lg p-4 space-y-4 bg-muted/50">
              <div className="flex items-center gap-2">
                {getFileIcon(selectedFile.type)}
                <span className="font-medium">{selectedFile.name}</span>
                <span className="text-muted-foreground text-sm">
                  ({formatFileSize(selectedFile.size)})
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>{t("Tipo Documento")}</Label>
                  <Select value={documentType} onValueChange={setDocumentType}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EXTERNAL_TEAM_DOCUMENT_TYPES.map((type) => (
                        <SelectItem key={type.value} value={type.value}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>{t("Data Scadenza (opzionale)")}</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className="w-full justify-start text-left font-normal"
                      >
                        <Calendar className="mr-2 h-4 w-4" />
                        {expiryDate
                          ? format(expiryDate, "dd/MM/yyyy", { locale: dateFnsCampo() })
                          : t("Seleziona data")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <CalendarComponent
                        mode="single"
                        selected={expiryDate}
                        onSelect={setExpiryDate}
                        autoFocus
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              <div className="space-y-2">
                <Label>{t("Note (opzionale)")}</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("Note aggiuntive...")}
                  rows={2}
                />
              </div>

              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={resetUploadForm}>
                  {t("Annulla")}
                </Button>
                <Button onClick={handleUpload} disabled={isUploading}>
                  {isUploading ? t("Caricamento...") : t("Carica")}
                </Button>
              </div>
            </div>
          )}

          {/* Attachments List */}
          <ScrollArea className="h-[400px]">
            {isError ? (
              <div role="alert" className="space-y-3 py-8 text-center">
                <p>{t("Impossibile caricare i documenti.")}</p>
                <Button type="button" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                  {isFetching ? t("Caricamento...") : t("Riprova")}
                </Button>
              </div>
            ) : isPending ? (
              <div className="text-center py-8 text-muted-foreground">
                {t("Caricamento...")}
              </div>
            ) : attachments.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                {t("Nessun documento caricato.")}
              </div>
            ) : (
              <div className="space-y-3">
                {attachments.map((attachment) => (
                  <div
                    key={attachment.id}
                    className="border rounded-lg p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        {getFileIcon(attachment.file_type)}
                        <div>
                          <p className="font-medium">{attachment.file_name}</p>
                          <p className="text-sm text-muted-foreground">
                            {formatFileSize(attachment.file_size)}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <Button aria-label={t("Scarica")}
                          variant="ghost"
                          size="icon"
                          onClick={async () => {
                            const url = await getSignedUrl(attachment.file_url);
                            window.open(url, "_blank");
                          }}
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button aria-label={t("Elimina")} variant="ghost" size="icon">
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                {t("Eliminare il documento?")}
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("Questa azione è irreversibile.")}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => deleteMutation.mutate(attachment)}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              >
                                {t("Elimina")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-sm">
                      {attachment.document_type && (
                        <Badge variant="secondary">
                          {getDocumentTypeLabel(
                            attachment.document_type,
                            EXTERNAL_TEAM_DOCUMENT_TYPES
                          )}
                        </Badge>
                      )}
                      {attachment.expiry_date && (
                        <Badge
                          variant={
                            isExpired(attachment.expiry_date)
                              ? "destructive"
                              : isExpiringSoon(attachment.expiry_date)
                              ? "default"
                              : "outline"
                          }
                          className="flex items-center gap-1"
                        >
                          {isExpired(attachment.expiry_date) && (
                            <AlertCircle className="h-3 w-3" />
                          )}
                          {t("Scadenza:")}{" "}
                          {format(new Date(attachment.expiry_date), "dd/MM/yyyy", {
                            locale: dateFnsCampo(),
                          })}
                        </Badge>
                      )}
                    </div>

                    {attachment.notes && (
                      <p className="text-sm text-muted-foreground">
                        {attachment.notes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}
