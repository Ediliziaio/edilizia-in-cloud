import { ChevronDown } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NON_SCELTA, PILLOLA, SCELTA } from "@/components/admin/vistePronteStile";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export interface VistaPronta<K extends string> {
  id: K;
  label: string;
  spiega?: string;
  /** Classi del numero; a zero diventa grigio da solo. */
  colore: string;
  /** Assente finché non è certo: mai uno zero inventato. */
  numero?: number | null;
}

function Conteggio({ numero, colore }: { numero?: number | null; colore: string }) {
  if (numero == null) return null;
  return <span className={cn("rounded-full px-1.5 text-[11px] font-semibold leading-5 tabular-nums", numero === 0 ? "bg-muted text-muted-foreground" : colore)}>{numero.toLocaleString("it-IT")}</span>;
}

/** Fila di viste pronte, ognuna col suo numero; quelle meno usate stanno in «Altre». Usata da Elenco clienti e Utenti. */
export function VistePronte<K extends string>({ nome, viste, altre = [], scelta, onScegli, onApriAltre, children }: {
  nome: string; viste: VistaPronta<K>[]; altre?: VistaPronta<K>[]; scelta: K | null; onScegli: (id: K) => void; onApriAltre?: () => void;
  /** In coda alla fila, per esempio le viste salvate. */
  children?: ReactNode;
}) {
  const dentro = altre.find((v) => v.id === scelta);
  return (
    <nav aria-label={nome} className="flex max-w-full items-center gap-1 overflow-x-auto [&::-webkit-scrollbar]:hidden">
      {viste.map(({ id, label, spiega, colore, numero }) => (
        <button key={id} type="button" title={spiega} aria-pressed={scelta === id} onClick={() => onScegli(id)}
          aria-label={numero == null ? label : `${label} ${numero.toLocaleString("it-IT")}`}
          className={cn(PILLOLA, scelta === id ? SCELTA : NON_SCELTA)}>
          {label}
          <Conteggio numero={numero} colore={colore} />
        </button>
      ))}
      {altre.length > 0 && (
        <DropdownMenu onOpenChange={(aperto) => { if (aperto) onApriAltre?.(); }}>
          <DropdownMenuTrigger asChild>
            <button type="button" className={cn(PILLOLA, dentro ? SCELTA : NON_SCELTA)} aria-label={dentro ? `Altre viste, scelta: ${dentro.label}` : "Altre viste"}>
              {dentro?.label ?? "Altre"}<Conteggio numero={dentro?.numero} colore={dentro?.colore ?? ""} />
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-[230px]">
            {altre.map(({ id, label, spiega, colore, numero }) => (
              <DropdownMenuCheckboxItem key={id} checked={scelta === id} title={spiega} onCheckedChange={() => onScegli(id)}>
                <span className="flex-1">{label}</span><span className="ml-4"><Conteggio numero={numero} colore={colore} /></span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {scelta === null && <span className="sr-only">Vista personalizzata</span>}
      {children}
    </nav>
  );
}
