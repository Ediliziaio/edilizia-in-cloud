import { forwardRef, type ButtonHTMLAttributes } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  icona: LucideIcon;
  titolo: string;
  /** Cosa c'è impostato adesso: si legge senza aprire. */
  stato?: string;
  aperta: boolean;
  /** Un numero scritto dentro non si legge: da chiusa lo dice la riga. */
  daCorreggere?: boolean;
}

/** Riga di un'impostazione che si apre: nome a sinistra, valore in uso a destra. */
export const RigaImpostazione = forwardRef<HTMLButtonElement, Props>(function RigaImpostazione(
  { icona: Icona, titolo, stato, aperta, daCorreggere, className, ...resto }, ref,
) {
  const t = useT();
  return (
    <button ref={ref} type="button" {...resto}
      className={`flex min-h-11 w-full items-center gap-2.5 px-4 py-2 text-left transition-colors hover:bg-accent/40 ${className ?? ""}`}>
      <Icona className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="shrink-0 text-sm font-medium">{titolo}</span>
      <span className="ml-auto min-w-0 truncate text-right text-xs text-muted-foreground">
        {!aperta && (daCorreggere ? <span className="font-medium text-destructive">{t("Numero non valido")}</span> : stato)}
      </span>
      <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${aperta ? "rotate-180" : ""}`} aria-hidden />
    </button>
  );
});
