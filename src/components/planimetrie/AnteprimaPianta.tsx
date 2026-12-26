import { LayoutPanelTop, PenLine } from "lucide-react";
import type { AnteprimaPianta as Anteprima } from "@/lib/planimetrie/anteprime";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il fondo resta bianco anche col tema scuro: è un foglio, e i muri sono neri. */
export function AnteprimaPianta({ anteprima, titolo, caricando = false, compact = false, vuota = false, className }: { anteprima?: Anteprima; titolo: string; caricando?: boolean; compact?: boolean; vuota?: boolean; className?: string }) {
  const t = useT();
  const Icona = vuota ? PenLine : LayoutPanelTop;
  return <div className={cn("flex items-center justify-center overflow-hidden p-4", anteprima ? "bg-[#fff]" : "bg-muted/40", className)}>
    {anteprima ? <img src={anteprima.src} alt={t("Pianta di {titolo} · {piano}", { titolo: String(titolo ?? ""), piano: String(anteprima.piano ?? "") })} loading="lazy" decoding="async" className="h-full w-full object-contain" />
      : <div className="flex flex-col items-center gap-2 text-center text-muted-foreground"><Icona className={cn(compact ? "h-6 w-6" : "h-8 w-8", caricando && "animate-pulse")} strokeWidth={1.5} /><span className={compact ? "sr-only" : "text-xs"}>{caricando ? t("Preparo l'anteprima…") : vuota ? t("Ancora nessuna stanza disegnata") : t("Anteprima non disponibile: apri la pianta")}</span></div>}
  </div>;
}
