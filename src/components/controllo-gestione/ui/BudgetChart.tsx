/**
 * Obiettivo e previsione di fine anno, voce per voce (25/12/2026): dove l'anno si allontana dal budget.
 * Una voce senza obiettivo mostra solo la previsione, mai una barra a zero.
 */
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useId } from "react";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { COLORI_GRAFICO, TESTO_ASSE, TooltipScheda, euroAsse, idSvg, defsGrafico, testoLegenda } from "@/components/charts/grafici/comune";
import type { RigaBudget } from "@/lib/controlloGestione/budgetCE";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Nomi corti: sull'asse ci stanno senza accavallarsi. */
const VOCI: [codice: string, nome: string][] = [
  ["01", "Ricavi"], ["B", "Materie"], ["05", "Produzione"], ["06", "Personale"], ["07", "Commerciali"],
  ["08", "Amministrativi"], ["08b", "Da classificare"], ["E", "EBITDA"], ["L", "Utile netto"],
];

export function BudgetChart({ righe }: { righe: RigaBudget[] }) {
  const t = useT();
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  const dati = VOCI.flatMap(([codice, nome]) => {
    const r = righe.find((x) => x.codice === codice);
    if (!r || (!r.budgetDefinito && !r.previsione)) return [];
    // Un totale con voci senza obiettivo non è un obiettivo: la barra ingannerebbe.
    return [{ nome: t(nome), budget: r.budgetDefinito && !r.budgetIncompleto ? r.budget : null, previsione: r.previsione }];
  });
  if (!dati.length) return null;
  const conBudget = dati.some((d) => d.budget !== null);
  return (
    <div className="h-[280px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dati} margin={{ top: 12, right: 12, bottom: 4, left: 0 }} barGap={2} barCategoryGap="24%">
          {defsGrafico(id, { budget: COLORI_GRAFICO.arancio, previsione: COLORI_GRAFICO.blu })}
          <CartesianGrid fill={`url(#${id}-punti)`} vertical={false} stroke="hsl(var(--border))" strokeDasharray="4 6" />
          <XAxis dataKey="nome" tick={TESTO_ASSE} axisLine={false} tickLine={false} tickMargin={8} />
          <YAxis tick={TESTO_ASSE} axisLine={false} tickLine={false} width={64} tickFormatter={euroAsse} />
          <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeOpacity={0.5} />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }}
            content={(p) => <TooltipScheda active={p.active} payload={p.payload as never} label={p.label} />}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} formatter={testoLegenda} />
          {conBudget && <Bar dataKey="budget" name={t("Obiettivo")} fill={`url(#${id}-barra-budget)`} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={!fermo} />}
          <Bar dataKey="previsione" name={t("Previsione fine anno")} fill={`url(#${id}-barra-previsione)`} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={!fermo} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
