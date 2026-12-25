/**
 * EmailPreviewActions — bottoni "Anteprima" e "Invia prova a me" per i nodi email
 * del builder. Chiama la edge function `automation-email-render` che usa lo stesso
 * wrapping brandizzato del send reale, ma con dati sintetici, non del destinatario.
 *
 * - Anteprima: apre un dialog con l'email finale renderizzata in un iframe isolato
 *   (così gli stili dell'email non si mescolano con quelli dell'app).
 * - Invia prova: manda l'email all'indirizzo dell'utente loggato (mai ad altri).
 */
import { useState } from "react";
import { Eye, Send, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { emailContentEmpty } from "../../../../supabase/functions/_shared/automationEmail";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface EmailPreviewActionsProps {
  oggetto?: string;
  corpo?: string;
  mittenteNome?: string;
  /** Valori d'esempio per le variabili (override dei default lato edge). */
  vars?: Record<string, string>;
  companyId?: string;
  disabled?: boolean;
}

export function EmailPreviewActions({ oggetto, corpo, mittenteNome, vars, companyId, disabled }: EmailPreviewActionsProps) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewSubject, setPreviewSubject] = useState("");
  const [missingVariables, setMissingVariables] = useState<string[]>([]);

  const body = { corpo: corpo || "", oggetto: oggetto || "", mittente_nome: mittenteNome || "", company_id: companyId ?? effectiveCompany?.id, vars };

  const handlePreview = async () => {
    if (emailContentEmpty(corpo) || !oggetto?.trim()) { toast.error(t("Compila prima oggetto e corpo dell'email")); return; }
    setPreviewing(true);
    try {
      const { data, error } = await supabase.functions.invoke("automation-email-render", {
        body: { ...body, mode: "preview" },
      });
      if (error) throw error;
      if (!data?.ok || !data.html) throw new Error(data?.error || "Anteprima non disponibile");
      setPreviewHtml(data.html);
      setPreviewSubject(data.subject || oggetto || "");
      setMissingVariables(Array.isArray(data.missingVariables) ? data.missingVariables : []);
      setOpen(true);
    } catch (e) {
      toast.error(`Anteprima fallita: ${messaggioErrore(e)}`);
    } finally {
      setPreviewing(false);
    }
  };

  const handleTest = async () => {
    if (emailContentEmpty(corpo) || !oggetto?.trim()) { toast.error(t("Compila prima oggetto e corpo dell'email")); return; }
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("automation-email-render", {
        body: { ...body, mode: "test" },
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || "Invio fallito");
      toast.success(t("Email di prova inviata a {sentTo}", { sentTo: String(data.sentTo ?? "") }));
    } catch (e) {
      toast.error(`Invio prova fallito: ${messaggioErrore(e)}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <div className="flex gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" className="h-8 flex-1 gap-1.5 text-xs"
          onClick={handlePreview} disabled={disabled || previewing || sending}>
          {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
          {t("Anteprima")}
        </Button>
        <Button type="button" variant="outline" size="sm" className="h-8 flex-1 gap-1.5 text-xs"
          onClick={handleTest} disabled={disabled || sending || previewing}>
          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          {t("Invia prova a me")}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-medium">
              {t("Anteprima email")}{previewSubject ? ` — ${previewSubject}` : ""}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("Esempio grafico con dati fittizi. Le variabili saranno sostituite con i dati dell'evento durante l'invio reale.")}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-white overflow-hidden">
            <iframe
              title={t("Anteprima email")}
              srcDoc={previewHtml}
              sandbox=""
              className="w-full h-[60vh] bg-white"
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("Dati di esempio, non dati del destinatario. La prova arriva solo a te e non avvia il flusso; non verifica mittente, CC, allegati o recapito al cliente.")}
          </p>
          {missingVariables.length > 0 && <p role="alert" className="text-xs text-orange-700">{t("Variabili senza esempio: {missingVariables}. Verifica che siano disponibili prima di attivare il flusso.", { missingVariables: missingVariables.join(", ") })}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
