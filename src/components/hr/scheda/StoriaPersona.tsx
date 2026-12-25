/** «Storia» nella pagina della persona: che cosa è successo e quando, dal più recente. */
import { useState } from "react";
import { History } from "lucide-react";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { Riquadro } from "@/components/manodopera/RiquadriOperaio";
import { Skeleton } from "@/components/ui/skeleton";
import { useHrDocumenti } from "@/hooks/useHrDocumenti";
import { oggiRoma, type SchedaOperaio } from "@/hooks/useOperai";
import { useStoriaPersona } from "@/hooks/useStoriaPersona";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { storiaPersona, type TipoFatto } from "@/lib/personale/storiaPersona";
import type { HrProfilo } from "@/types/hr";
import { categoriaLabel } from "@/types/hrDocumenti";

const PRIMI = 6;
const PUNTO: Record<TipoFatto, string> = { contratto: "bg-blue-600", costo: "bg-emerald-600", documento: "bg-slate-400", dpi: "bg-sky-500", cantiere: "bg-orange-500", squadra: "bg-orange-300" };

export function StoriaPersona({ p, cantieri, squadra, vede }: { p: HrProfilo; cantieri?: SchedaOperaio["cantieri"]; squadra?: string; vede: { costi: boolean; dpi: boolean; squadra: boolean } }) {
  const t = useT();
  const [tutta, setTutta] = useState(false);
  const documenti = useHrDocumenti(p.id), altro = useStoriaPersona(p, vede);
  if (documenti.isError || altro.isError) return <HrQueryError label={t("Storia non disponibile")} onRetry={() => { void documenti.refetch(); void altro.refetch(); }} />;
  if (documenti.isLoading || altro.isLoading) return <Skeleton className="h-40 w-full rounded-xl" />;
  const fatti = storiaPersona({
    persona: p, oggi: oggiRoma(), documenti: documenti.data, costi: altro.data?.costi, dpi: altro.data?.dpi,
    squadra: squadra && altro.data?.inSquadraDal ? { nome: squadra, dal: altro.data.inSquadraDal } : null,
    cantieri: cantieri?.map((c) => ({ id: c.order_id, nome: [c.codice, c.cliente].filter(Boolean).join(" · "), dal: c.dal })),
  }, formatCurrency, (c) => t(categoriaLabel(c)));
  if (!fatti.length) return null;
  return (
    <Riquadro titolo={t("Storia")} icona={History} destra={fatti.length > PRIMI && (
      <button type="button" className="text-xs font-medium text-orange-700 hover:underline" aria-expanded={tutta} onClick={() => setTutta(!tutta)}>
        {tutta ? t("Mostra meno") : t("Vedi tutta ({n})", { n: String(fatti.length) })}</button>)}>
      <ol className="divide-y">{(tutta ? fatti : fatti.slice(0, PRIMI)).map((f) => (
        <li key={f.id} className="flex items-baseline gap-2.5 py-1.5 text-sm">
          <span className={`h-2 w-2 shrink-0 rounded-full ${PUNTO[f.tipo]}`} aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words text-slate-900">{t(f.testo, f.valori)}</span>
          <time dateTime={f.data} className="shrink-0 text-xs tabular-nums text-slate-500">{formatDateIt(f.data)}</time>
        </li>))}</ol>
    </Riquadro>
  );
}
