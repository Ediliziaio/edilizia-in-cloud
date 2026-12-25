/**
 * Una riga che si apre (25/12/2026): i dati che si possono aggiungere anche dopo restano in vista, col loro
 * riassunto, ma occupano una riga sola. La usano «Nuovo cliente» e la finestra che lo crea da un altro modulo.
 */
import { useId, useState, type ElementType, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export function SezioneFacoltativa({ icona: Icona, titolo, riassunto, compilata, errore, inizioAperta = false, children }: {
  icona: ElementType;
  titolo: string;
  /** Cosa c'è già dentro, o cosa ci va. */
  riassunto?: string;
  /** Vero se dentro c'è già qualcosa: il riassunto si legge in scuro. */
  compilata?: boolean;
  /** Un errore dentro si vede anche a riga chiusa. */
  errore?: string | null;
  inizioAperta?: boolean;
  children: ReactNode;
}) {
  const [aperta, setAperta] = useState(inizioAperta);
  const id = useId();
  return (
    <section className="border-b last:border-b-0">
      <h3>
        <button type="button" aria-expanded={aperta} aria-controls={id} onClick={() => setAperta((v) => !v)}
          className="flex min-h-11 w-full min-w-0 items-center gap-2.5 px-4 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <Icona aria-hidden="true" className="h-4 w-4 shrink-0 text-orange-600" />
          <span className="shrink-0 text-sm font-semibold">{titolo}</span>
          <span className={cn("min-w-0 flex-1 truncate text-right text-xs", errore ? "font-medium text-destructive" : compilata ? "text-foreground" : "text-muted-foreground")}>
            {errore || riassunto}
          </span>
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aperta && "rotate-180")} />
        </button>
      </h3>
      {aperta && <div id={id} className="px-4 pb-4 pt-1">{children}</div>}
    </section>
  );
}
