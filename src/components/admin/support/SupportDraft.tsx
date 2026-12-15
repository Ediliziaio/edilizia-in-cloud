import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";

export function SupportDraft({
  companyId,
  question,
  onUse,
  summary = false,
}: {
  companyId: string;
  question: string;
  summary?: boolean;
  onUse?: (reply: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function generate() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      const { data, error } = await supabase.functions.invoke("support-ai-chat", {
        body: {
          action: "admin_draft",
          company_id: companyId,
          question: text.trim(),
          ...(summary ? { summary: true } : {}),
        },
      });
      if (error || typeof data?.reply !== "string" || !data.reply.trim()) throw new Error();
      setReply(data.reply);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value) {
          setText(summary ? question.slice(-2000) : question.slice(0, 2000));
          setReply("");
          setFailed(false);
        }
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          disabled={busy}
          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        >
          <Sparkles className="h-4 w-4" /> {summary ? "Riassumi" : "Suggerisci risposta"}
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{summary ? "Riepilogo interno · ultimi 2000 caratteri" : "Bozza con Silvio"}</DialogTitle>
          <DialogDescription>
            Rimuovi dati personali e riservati. Solo il testo qui sotto sarà inviato all’AI quando premi Genera.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="Testo per Silvio"
          rows={5}
          value={text}
          maxLength={2000}
          disabled={busy}
          onChange={(event) => {
            setText(event.target.value);
            setReply("");
          }}
        />
        <Button type="button" variant="outline" disabled={!text.trim() || busy} onClick={generate}>
          {busy ? "Generazione…" : "Genera"}
        </Button>
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            Bozza non disponibile. Riprova o rispondi manualmente.
          </p>
        )}
        {reply && (
          <>
            <p className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">{reply}</p>
            {!summary && onUse && (
              <Button
                type="button"
                onClick={() => {
                  onUse(reply);
                  setOpen(false);
                }}
              >
                Aggiungi alla bozza
              </Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
