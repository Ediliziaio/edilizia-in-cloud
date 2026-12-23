/** Sotto un prezzo scritto a mano: quanto farebbe il listino adesso, e un tocco per tornarci. */
import { RotateCcw } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export function TornaAlListino({ importo, onClick, className }: { importo: string; onClick: () => void; className?: string }) {
  const tr = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("mt-1 inline-flex items-center gap-1 text-left text-[11px] font-medium text-orange-800 underline-offset-2 hover:underline max-md:min-h-11", className)}
    >
      <RotateCcw aria-hidden="true" className="h-3 w-3 shrink-0" />
      {tr("Torna al prezzo di listino")} ({importo})
    </button>
  );
}
