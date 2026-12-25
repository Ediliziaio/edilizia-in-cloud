import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function StatoSalvataggio({ modificato, inCorso, descrizione, avviso }: {
  modificato: boolean;
  inCorso: boolean;
  descrizione?: string;
  /** Con una modifica in corso, al posto di «Modifiche non salvate»: quante sono, o perché non si può salvare. */
  avviso?: string;
}) {
  const t = useT();
  return <div role="status" aria-live="polite" aria-atomic="true" className={cn("flex min-w-0 items-center gap-2 text-xs", modificato && !inCorso ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>
    {inCorso ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : !modificato ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />}
    <span className={cn(avviso && modificato && "!whitespace-normal")}>{inCorso ? t("Salvataggio…") : modificato ? avviso ?? t("Modifiche non salvate") : descrizione ?? t("Nessuna modifica da salvare")}</span>
  </div>;
}
