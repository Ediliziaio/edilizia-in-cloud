import { useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowUpLeft } from "lucide-react";
import type { SilvioPageContext } from "@/hooks/useSilvioPageContext";
import { silvioContextSuggestions } from "@/lib/silvio/contextSuggestions";
import { DOMANDE_PER_AREA, areaSilvio, type AreaSilvio } from "@/lib/silvio/domandeRapide";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "@/components/orders/fasi-griglia.css";

const LINGUETTE: ReadonlyArray<{ area: AreaSilvio; nome: string }> = [
  { area: "home", nome: "Oggi" },
  { area: "commesse", nome: "Commesse" },
  { area: "fatturazione", nome: "Cassa" },
  { area: "preventivi", nome: "Preventivi" },
  { area: "acquisti", nome: "Acquisti" },
  { area: "marketing", nome: "Clienti" },
  { area: "personale", nome: "Personale" },
];

/**
 * Cosa si può chiedere, diviso per area. Con una commessa, un cliente o un preventivo aperto la
 * prima linguetta è «Questa pagina». Il clic mette la domanda nel campo: la manda chi scrive.
 */
export function SilvioEsempi({ mode = "azienda", context = null, onScegli, className }: {
  mode?: "azienda" | "admin";
  context?: SilvioPageContext | null;
  onScegli: (domanda: string) => void;
  className?: string;
}) {
  const t = useT();
  const { pathname } = useLocation();
  const area = areaSilvio(pathname, context?.route_label, mode);
  const suScheda = !!context && ["order", "quote", "customer", "warehouse_overview", "scadenzario_overview", "cantiere_overview"].includes(String(context.entity_type));
  const iniziale = suScheda ? "pagina" : LINGUETTE.some(l => l.area === area) ? area : "home";
  const [scelta, setScelta] = useState<string | null>(null);
  const attiva = scelta === "pagina" && !suScheda ? iniziale : scelta ?? iniziale;
  const domande = mode === "admin" ? DOMANDE_PER_AREA.admin.map(d => d.domanda)
    : attiva === "pagina" ? silvioContextSuggestions(context)
    : DOMANDE_PER_AREA[attiva as AreaSilvio].slice(0, 3).map(d => d.domanda);
  const linguette = [...(suScheda ? [{ area: "pagina", nome: "Questa pagina" }] : []), ...LINGUETTE];

  return <div className={cn("w-full text-left", className)}>
    {mode === "azienda" && <div className="mb-2">
      <div role="group" aria-label={t("Esempi per area")} className="sal-viste w-fit max-w-full flex-wrap">
        {linguette.map(l => <button key={l.area} type="button" className="tap-compact" aria-pressed={attiva === l.area} onClick={() => setScelta(l.area)}>{t(l.nome)}</button>)}
      </div>
    </div>}
    <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {domande.map(domanda => <li key={domanda}>
        <button type="button" onClick={() => onScegli(t(domanda))}
          className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm leading-5 text-slate-800 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none">
          <span className="min-w-0 flex-1">{t(domanda)}</span>
          <ArrowUpLeft aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </li>)}
    </ul>
  </div>;
}
