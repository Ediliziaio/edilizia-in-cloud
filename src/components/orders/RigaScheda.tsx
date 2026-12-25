import type { ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Una riga di «Dati della commessa» (Panoramica): il nome a sinistra in una colonna fissa, il dato in mezzo,
 * l'azione a destra. Prima ogni dato era un riquadro con la sua testata: cinque titoli per cinque righe di testo.
 * Da telefono il dato va sotto il nome.
 */
export function RigaScheda({ icona, nome, azione, children, className }: {
  icona: ReactNode;
  nome: string;
  azione?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start gap-x-3 px-4 py-2.5 sm:flex-nowrap", className)}>
      <h3 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold leading-5 text-foreground sm:w-36 sm:flex-none">
        <span aria-hidden="true" className="shrink-0 text-orange-500 [&>svg]:h-4 [&>svg]:w-4">{icona}</span>{nome}
      </h3>
      <div className="order-last min-w-0 basis-full text-sm leading-5 text-slate-600 max-sm:mt-1 max-sm:pl-6 sm:order-none sm:flex-1 sm:basis-0">{children}</div>
      {azione}
    </div>
  );
}

/** L'azione di una riga: scritta blu con la sua icona, senza bordo. Alta quanto il testo, non allarga la riga. */
export function AzioneRiga({ className, ...props }: ButtonProps) {
  return <Button type="button" variant="ghost" className={cn("tap-compact -my-1 -mr-2 h-7 min-h-0 shrink-0 gap-1.5 px-2 text-xs font-semibold text-[color:var(--blu)] [&_svg]:size-3.5", className)} {...props} />;
}
