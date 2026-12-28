import type { ElementType, ReactNode } from "react";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface SummaryProps {
  label: string;
  title: ReactNode;
  icon: ElementType;
  children: ReactNode;
  note?: ReactNode;
  /** Attaccata a un riquadro sotto: senza angoli né bordo suoi. */
  embedded?: boolean;
  error?: boolean;
  /** In fondo a destra, il periodo a cui si riferiscono i numeri (23/12/2026). */
  destra?: ReactNode;
  /** Davanti ai numeri: una barra di avanzamento. */
  prima?: ReactNode;
}
/** I numeri di una pagina dell'area azienda: la fascia unica (`FasciaNumeri`). I calcoli restano in ogni pagina. */
export function OperationalSummary({ label, title, icon, children, note, embedded, error, destra, prima }: SummaryProps) {
  const t = useT();
  return <FasciaNumeri label={label} titolo={title} icona={icon} prima={prima} destra={destra} nota={note} className={cn(embedded && "rounded-none border-0")}
    errore={error ? <p role="alert" className="min-w-0 flex-1 text-sm font-medium text-red-800 dark:text-red-200">{t("Riepilogo non disponibile: verifica il caricamento dei dati e riprova.")}</p> : undefined}>
    {children}
  </FasciaNumeri>;
}
interface MetricProps {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  /** `red`, `amber` e `orange` chiedono attenzione; gli altri sono neutri. */
  tone?: string;
  icon?: ElementType;
  isLoading?: boolean;
  active?: boolean;
  onClick?: () => void;
  /** Una riga piccola sotto la cifra: non allarga la voce. */
  nota?: ReactNode;
  className?: string;
}
export function OperationalSummaryMetric({ label, value, hint, tone, icon, isLoading, active, onClick, nota, className }: MetricProps) {
  return <Dato nome={label} valore={value} spiega={hint} tono={["red", "amber", "orange"].includes(tone ?? "") ? "fare" : undefined} icona={icon}
    inAttesa={isLoading} attivo={onClick ? !!active : undefined} onClick={onClick} nota={nota} className={className} />;
}
