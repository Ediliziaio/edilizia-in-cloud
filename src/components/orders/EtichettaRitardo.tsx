import { History } from "lucide-react";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const n = (v: number) => v.toLocaleString(intlCampo());
/** «Inserito in ritardo · 66 giorni»: è il ritardo dell'inserimento, non l'età dell'arretrato. */
export function EtichettaRitardo({ giorni }: { giorni: number }) {
  const t = useT();
  return <span title={t("Inserito a mese finito, {n} giorni dopo la giornata lavorata", { n: n(giorni) })} className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-blue-200 bg-blue-50 px-1.5 text-[11px] font-medium leading-4 text-blue-800">
    <History className="h-3 w-3" aria-hidden="true" />{t("Inserito in ritardo · {n} giorni", { n: n(giorni) })}</span>;
}
