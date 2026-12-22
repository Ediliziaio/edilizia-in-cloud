import { lazy, Suspense, useState } from "react";
import { CalendarCheck } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { usePuoApprovareRapportini } from "@/hooks/usePuoApprovareRapportini";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export const RapportiniPerSettimana = lazy(() => import("@/components/orders/RapportiniPerSettimana").then((m) => ({ default: m.RapportiniPerSettimana })));

/** Il pulsante che apre i rapportini da approvare settimana per settimana: compare solo a chi può approvarli. */
export function ApprovaPerSettimana({ dal, ...pulsante }: { /** Da che giorno partire: di serie dalla settimana più vecchia. */ dal?: string } & Omit<ButtonProps, "onClick" | "children">) {
  const t = useT();
  const { canApprove } = usePuoApprovareRapportini();
  const [aperto, setAperto] = useState(false);
  if (!canApprove) return null;
  return (
    <>
      <Button type="button" {...pulsante} onClick={() => setAperto(true)}><CalendarCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{t("Approva per settimana")}</Button>
      {aperto && <Suspense fallback={null}><RapportiniPerSettimana dal={dal} onClose={() => setAperto(false)} /></Suspense>}
    </>
  );
}
