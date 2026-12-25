import { useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type VoceComando = {
  nome: string;
  nota?: string;
  icona?: ReactNode;
  /** Presente = comando che resta acceso (strumento o vista). */
  attivo?: boolean;
  disabilitato?: boolean;
  onScegli: () => void;
};

/** Un gruppo di comandi dell'editor: un bottone solo, le voci col loro nome per esteso. */
export function GruppoComandi({ nome, icona, voci, children, piatto, lato }: {
  nome: string;
  icona: ReactNode;
  voci: Array<VoceComando | false | null | undefined>;
  children?: ReactNode;
  /** Solo il nome, senza bordo né icona: per la riga in alto. */
  piatto?: boolean;
  lato?: "right" | "bottom";
}) {
  const [aperto, setAperto] = useState(false);
  const scelto = useRef(false);
  const visibili = voci.filter((v): v is VoceComando => !!v);
  if (!visibili.length && !children) return null;
  const acceso = visibili.some(v => v.attivo);
  return <Popover open={aperto} onOpenChange={v => { scelto.current = false; setAperto(v); }}>
    <PopoverTrigger asChild>
      <Button type="button" size="sm" variant={acceso ? "default" : piatto ? "ghost" : "outline"}>
        {!piatto && icona}<span>{nome}</span><ChevronDown className="opacity-60" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    {/* Scelto un comando il fuoco non torna al bottone: Invio e Spazio servono al disegno. */}
    <PopoverContent align="start" side={lato ?? "bottom"} aria-label={nome} className="max-h-[60dvh] w-72 max-w-[calc(100vw-1rem)] space-y-0.5 overflow-y-auto p-1.5"
      onCloseAutoFocus={e => { if (scelto.current) e.preventDefault(); }}>
      {visibili.map(v => <button key={v.nome} type="button" aria-label={v.nome} aria-pressed={v.attivo} disabled={v.disabilitato}
        onClick={() => { scelto.current = true; setAperto(false); v.onScegli(); }}
        className={cn("flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
          v.attivo && "bg-primary/10 text-primary")}>
        {v.icona}
        <span className="min-w-0"><span className="block font-medium">{v.nome}</span>
          {v.nota && <span className="block text-xs text-muted-foreground">{v.nota}</span>}</span>
      </button>)}
      {children && <div className={cn("flex flex-wrap items-center gap-1.5 px-1 py-1.5", !!visibili.length && "mt-1 border-t pt-2")}>{children}</div>}
    </PopoverContent>
  </Popover>;
}
