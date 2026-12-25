import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useRitornoFuoco } from "./useRitornoFuoco";

/** Finestra grande: titolo e comandi restano fermi, scorre solo il contenuto. */
export function FinestraLavoro({ titolo, comandi, piede, alta, stretta, chiudi, children }: {
  titolo: string; comandi?: ReactNode; piede?: ReactNode;
  /** Altezza fissa: dove il numero di righe cambia filtrando, la finestra non salta. */
  alta?: boolean;
  stretta?: boolean;
  chiudi: () => void; children: ReactNode;
}) {
  const ritorno = useRitornoFuoco();
  return <Dialog open onOpenChange={aperta => { if (!aperta) chiudi(); }}>
    <DialogContent {...ritorno} aria-describedby={undefined} className={cn("flex max-w-6xl flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100%-3rem)] sm:rounded-xl", alta ? "sm:h-[85dvh]" : "sm:max-h-[85dvh]", stretta && "sm:max-w-3xl")}>
      <DialogHeader className="shrink-0 px-4 pb-2 pe-12 pt-3.5 text-start"><DialogTitle className="text-base">{titolo}</DialogTitle></DialogHeader>
      {comandi && <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-3">{comandi}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto border-t">{children}</div>
      {piede && <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-3">{piede}</div>}
    </DialogContent>
  </Dialog>;
}
