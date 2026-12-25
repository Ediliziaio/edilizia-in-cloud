/**
 * In cima ai dati del passo 2: niente è obbligatorio e si va avanti anche lasciando tutto vuoto.
 * Regola di Florin (22/12/2026): il passo 2 aiuta chi vuole compilarlo, non ferma mai il preventivo.
 */
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function PassoFacoltativo() {
  const t = useT();
  return (
    <p className="rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
      {t("Tutto facoltativo: compila solo ciò che ti serve, puoi andare avanti anche così.")}
    </p>
  );
}
