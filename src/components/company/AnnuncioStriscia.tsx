import { AlertTriangle, Info, Sparkles, X } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const STILI: Record<string, { classe: string; Icona: React.ElementType }> = {
  banner: { classe: "bg-primary/10 border-primary/20 text-primary", Icona: Info },
  changelog: { classe: "bg-accent/50 border-accent text-accent-foreground", Icona: Sparkles },
  maintenance: {
    classe: "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-200",
    Icona: AlertTriangle,
  },
};

/** La striscia che vede l'azienda. La usa anche l'anteprima admin, così le due non si separano. */
export function AnnuncioStriscia({ title, content, type, onChiudi }: {
  title: string; content: string; type: string; onChiudi?: () => void;
}) {
  const t = useT();
  const { classe, Icona } = STILI[type] ?? STILI.banner;
  return (
    <div className={`flex items-start gap-3 border-b px-4 py-2.5 ${classe}`}>
      <Icona className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 whitespace-pre-line break-words text-sm">
        <span className="font-medium">{title}</span>
        {content && <span className="ml-2 opacity-90">{content}</span>}
      </p>
      {onChiudi && (
        <button type="button" onClick={onChiudi} aria-label={t("Chiudi avviso")} className="-m-2 shrink-0 p-2 hover:opacity-70">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
