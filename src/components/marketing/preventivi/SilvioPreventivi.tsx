import { quoteChatReleaseFlag } from "@/lib/preventivi/quoteRollout";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function SilvioPreventivi({
  contesto,
  domande,
  children,
}: {
  contesto: string;
  domande: string[];
  children?: React.ReactNode;
}) {
  const t = useT(),
    navigate = useNavigate();
  const [testo, scrivi] = useState("");
  const [open, apri] = useState(false);
  const invia = () => {
    if (!testo.trim()) return;
    try {
      sessionStorage.setItem("silvio_prefill_message", contesto + "\n" + testo.trim());
      apri(false);
      navigate("/azienda/chat");
    } catch {
      toast.error(t("Impossibile aprire la chat"));
    }
  };
  if (quoteChatReleaseFlag() === "false") return null;
  return (
    <Dialog open={open} onOpenChange={apri}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5 border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 hover:text-teal-900 dark:bg-teal-950 dark:text-teal-100"
        >
          <Sparkles size={15} />
          {t("Chiedi a Silvio")}
        </Button>
      </DialogTrigger>
      <DialogContent className="p-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-teal-700" />
            Silvio
          </DialogTitle>
          <DialogDescription>{t("Preventivi")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="whitespace-pre-line rounded-xl bg-muted p-4 text-sm">{contesto}</p>
          {children && <div onClick={() => apri(false)}>{children}</div>}
          {domande.map((d) => (
            <button
              type="button"
              key={d}
              onClick={() => scrivi(t(d))}
              className="block w-full rounded-lg border p-3 text-left text-sm hover:border-teal-600"
            >
              {t(d)}
            </button>
          ))}
          <Textarea
            aria-label={t("Domanda")}
            value={testo}
            maxLength={1500}
            onChange={(e) => scrivi(e.target.value)}
          />
          <Button
            className="w-full bg-teal-800 text-white hover:bg-teal-900"
            type="button"
            disabled={!testo.trim()}
            onClick={invia}
          >
            {t("Invia nella chat di Silvio")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
