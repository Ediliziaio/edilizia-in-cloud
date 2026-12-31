import { FileText, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** La finestra che mostra un documento: testata bassa, e il visore da bordo a bordo. */
// eslint-disable-next-line react-refresh/only-export-components -- la classe e la testata vanno insieme
export const FINESTRA_DOCUMENTO = "flex h-[92dvh] max-h-[92dvh] max-w-6xl flex-col gap-0 overflow-hidden p-0 sm:rounded-xl";

export function TestataDocumento({ titolo, descrizione, icona: Icona = FileText }: { titolo: ReactNode; descrizione?: ReactNode; icona?: LucideIcon }) {
  const t = useT();
  return <DialogHeader className="shrink-0 flex-row items-center gap-3 space-y-0 border-b px-4 py-2.5 pr-14">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300"><Icona className="size-[18px]" aria-hidden="true" /></span>
    <div className="min-w-0 flex-1 space-y-0.5">
      <DialogTitle className="line-clamp-2 text-[15px] leading-snug tracking-normal text-[color:var(--blu)] [overflow-wrap:anywhere] dark:text-white">{titolo}</DialogTitle>
      <DialogDescription className={descrizione ? "truncate text-xs" : "sr-only"}>{descrizione ?? t("Documento")}</DialogDescription>
    </div>
  </DialogHeader>;
}
