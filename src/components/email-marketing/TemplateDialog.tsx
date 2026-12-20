import { marketingTemplateCommand } from "@/lib/email-ai/marketingAuthorization";
import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { useEffect, useState } from "react";
import { Dialog, DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TemplateEditor } from "./TemplateEditor";
import { useAuth } from "@/contexts/AuthContext";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TemplateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template?: any;
  /** cartella corrente della lista: pre-selezionata per i nuovi template */
  defaultFolderId?: string | null;
}

import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogCancel, AlertDialogAction, AlertDialogFooter } from "@/components/ui/alert-dialog";

export function TemplateDialog(props: TemplateDialogProps) {
  const { effectiveCompany } = useAuth();
  return props.open ? <TemplateSession key={effectiveCompany?.id + ":" + props.template?.id} {...props} /> : null;
}

function TemplateSession({ open, onOpenChange, template, defaultFolderId }: TemplateDialogProps) {
  const t = useT();
  const access = useMarketingEmailAccess();
  const { user, effectiveCompany: company } = useAuth();
  const qc = useQueryClient();
  const isEdit = !!template;

  const [initial] = useState(() => ({
    name: String(template?.name ?? ""),
    subject: String(template?.subject ?? ""),
    html: String(template?.html_content ?? ""),
    folder: String(template?.folder_id || defaultFolderId || "none"),
    version: template?.updated_at,
  }));
  const [name, setName] = useState(initial.name);
  const [subject, setSubject] = useState(initial.subject);
  const [htmlContent, setHtmlContent] = useState(initial.html);
  const [folderId, setFolderId] = useState(initial.folder);
  const [confirmClose, setConfirmClose] = useState(false);
  const dirty = name !== initial.name || subject !== initial.subject ||
    htmlContent !== initial.html || folderId !== initial.folder;

  const { data: folders = [] } = useQuery({
    queryKey: ["email-folders", company?.id, "template", access.key],
    enabled: !!company?.id && open && access.list,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_folders")
        .select("id, name")
        .eq("company_id", company!.id)
        .eq("folder_type", "template");
      if (error) throw error;
      return data || [];
    },
  });

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!access.edit) throw new Error("Accesso negato");
      if (!company?.id || (!isEdit && !user?.id)) {
        throw new Error("Sessione non disponibile");
      }
      const base = {
        name,
        subject,
        html_content: htmlContent,
        folder_id: folderId === "none" ? null : folderId,
        type: "html" as const,
      };
      if (isEdit && initial.version && !access.positiveEdit) {
        const { data, error } = await supabase.from("email_templates").update(base)
          .eq("company_id", company.id).eq("id", template.id)
          .eq("updated_at", initial.version).select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw new Error(t("Il modello è cambiato. Ricaricalo prima di salvare."));
      } else {
        await marketingTemplateCommand(company.id,isEdit?"update":"create",isEdit?template.id:null,base);
      }
    },
    onSuccess: () => {
      toast.success(isEdit ? t("Template aggiornato") : t("Template creato"));
      qc.invalidateQueries({ queryKey: ["email-templates"] });
      onOpenChange(false);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const close = () => {
    if (mutation.isPending) return;
    if (dirty) setConfirmClose(true);
    else onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) close(); }}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("Modifica template") : t("Nuovo template")}</DialogTitle>
          <DialogDescription>
            {isEdit ? t("Modifica il contenuto del template email") : t("Crea un nuovo template email personalizzato")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>{t("Nome template")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Es. Welcome Email")} />
            </div>
            <div>
              <Label>{t("Cartella")}</Label>
              <Select value={folderId} onValueChange={setFolderId}>
                <SelectTrigger><SelectValue placeholder={t("Home")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("Home")}</SelectItem>
                  {folders.map((f: any) => (
                    <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label>{t("Oggetto")}</Label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={t("Oggetto dell'email")} />
          </div>
          <div>
            <Label>{t("Contenuto HTML")}</Label>
            <TemplateEditor value={htmlContent} onChange={setHtmlContent} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close}>{t("Annulla")}</Button>
          <Button onClick={() => mutation.mutate()} disabled={!name.trim() || mutation.isPending}>
            {mutation.isPending ? t("Salvataggio...") : isEdit ? t("Salva") : t("Crea template")}
          </Button>
        </DialogFooter>
        <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
          <AlertDialogContent aria-describedby={undefined}>
            <AlertDialogHeader><AlertDialogTitle>{t("Modifiche non salvate")}</AlertDialogTitle></AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Continua a modificare")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => onOpenChange(false)}>{t("Scarta modifiche")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
