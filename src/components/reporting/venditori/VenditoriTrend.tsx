import { useState } from "react";
import { List, TrendingUp } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { StatGrafico, TESTO_ASSE, TooltipScheda, euroAsse, testoLegenda } from "@/components/charts/grafici/comune";
import { Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { TABELLA_REPORT, importoReport, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import type { VendorTrend } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { coloreTinta } from "@/lib/cruscotto/tinte";

/** Il tasso del mese, o `null` quando la base del mese è zero (nessun dato, non 0%). */
export function tassoMese(tasso: number | null | undefined, base: number): number | null {
  if (tasso == null || !Number.isFinite(tasso)) return null;
  return base > 0 ? tasso : null;
}

type Vista = "venduto" | "tassi" | "chiuse" | "appuntamenti";
const VISTE: { id: Vista; nome: string }[] = [
  { id: "venduto", nome: "Venduto" }, { id: "chiuse", nome: "Vinte e perse" }, { id: "appuntamenti", nome: "Contatti e appuntamenti" }, { id: "tassi", nome: "Percentuali" },
];
const C = { blu: coloreTinta("blu"), arancio: coloreTinta("arancio"), acqua: coloreTinta("acqua"), cielo: coloreTinta("cielo"), grigio: "hsl(var(--muted-foreground) / 0.5)" };
const euro = (v: number) => importoReport(Math.round(v) * 100);

/** L'anno mese per mese. */
export function VenditoriTrend({ trend, agentId }: { trend: VendorTrend[]; agentId: string }) {
  const t = useT();
  const [vista, setVista] = useState<Vista>("venduto");
  const fermo = usePreferisceMenoMovimento();
  const anno = new Date().getFullYear(), meseCorrente = new Date().getMonth() + 1;
  // I mesi futuri non sono mesi a zero; un tasso senza base nel mese non esiste.
  const mesi = trend.filter((m) => Number(m.mese) <= meseCorrente).map((m) => ({
    ...m,
    chiusura: tassoMese(m.tasso_chiusura, Number(m.opp_vinte) + Number(m.opp_perse)),
    fatti: tassoMese(m.tasso_show_up, Number(m.appuntamenti_fissati)),
  }));
  const titolo = agentId === "tutti" ? t("Il team nel {anno}", { anno }) : t("Il venditore nel {anno}", { anno });
  if (!mesi.length) return <Pannello icona={TrendingUp} titolo={titolo}><Vuoto>{t("Ancora nessun numero per quest'anno.")}</Vuoto></Pannello>;

  const conVendite = mesi.filter((m) => Number(m.fatturato) > 0);
  const migliore = conVendite.reduce<(typeof mesi)[number] | null>((a, b) => (!a || Number(b.fatturato) > Number(a.fatturato) ? b : a), null);
  const scorso = mesi.find((m) => Number(m.mese) === meseCorrente - 1);
  const formato = (v: number) => vista === "venduto" ? euro(v) : vista === "tassi" ? percentoReport(v) : numeroReport(v);
  const barra = { radius: [5, 5, 0, 0] as [number, number, number, number], maxBarSize: 28, isAnimationActive: !fermo, animationDuration: 700 };
  const linea = { type: "monotone" as const, strokeWidth: 2.5, dot: { r: 3, strokeWidth: 0 }, isAnimationActive: !fermo, animationDuration: 900 };

  return (
    <div className="space-y-4">
      <Pannello icona={TrendingUp} titolo={titolo} azione={(
        <div className="flex flex-wrap gap-1">{VISTE.map((v) => <Button key={v.id} variant={vista === v.id ? "scelta" : "outline"} size="sm" className="h-7 text-xs" aria-pressed={vista === v.id} onClick={() => setVista(v.id)}>{t(v.nome)}</Button>)}</div>
      )}>
        {migliore && (
          <FasciaNumeri className="mb-3">
            <StatGrafico etichetta={t("Mese migliore")} valore={euro(Number(migliore.fatturato))} nota={migliore.mese_label} />
            <StatGrafico etichetta={t("Media al mese")} valore={euro(conVendite.reduce((s, m) => s + Number(m.fatturato), 0) / conVendite.length)} nota={t("nei mesi con una vendita")} />
            {scorso && <StatGrafico etichetta={t("Mese scorso")} valore={euro(Number(scorso.fatturato) || 0)} nota={scorso.mese_label} />}
          </FasciaNumeri>
        )}
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={mesi}>
            <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="mese_label" tick={TESTO_ASSE} axisLine={false} tickLine={false} />
            <YAxis tick={TESTO_ASSE} axisLine={false} tickLine={false} width={60} allowDecimals={false} tickFormatter={vista === "venduto" ? euroAsse : formato} />
            <Tooltip cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }} content={<TooltipScheda formato={formato} />} />
            {vista !== "venduto" && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={testoLegenda} />}
            {vista === "venduto" && <Bar dataKey="fatturato" name={t("Venduto")} fill={C.blu} {...barra} />}
            {vista === "chiuse" && <Bar dataKey="opp_vinte" name={t("Vinte")} fill={C.blu} {...barra} />}
            {vista === "chiuse" && <Bar dataKey="opp_perse" name={t("Perse")} fill={C.grigio} {...barra} />}
            {vista === "appuntamenti" && <Bar dataKey="nuovi_contatti" name={t("Nuovi contatti")} fill={C.cielo} {...barra} />}
            {vista === "appuntamenti" && <Bar dataKey="appuntamenti_fissati" name={t("Appuntamenti fissati")} fill={C.arancio} {...barra} />}
            {vista === "appuntamenti" && <Bar dataKey="appuntamenti_effettuati" name={t("Appuntamenti fatti")} fill={C.acqua} {...barra} />}
            {vista === "tassi" && <Line dataKey="chiusura" name={t("Vinte su chiuse")} stroke={C.blu} fill={C.blu} connectNulls={false} {...linea} />}
            {vista === "tassi" && <Line dataKey="fatti" name={t("Appuntamenti fatti sui fissati")} stroke={C.acqua} fill={C.acqua} connectNulls={false} {...linea} />}
          </ComposedChart>
        </ResponsiveContainer>
      </Pannello>

      <Pannello icona={List} titolo={t("Mese per mese")}>
        <div className={TABELLA_REPORT}>
          <Table>
            <TableHeader>
              <TableRow className="[&_th:not(:first-child)]:text-right">
                {["Mese", "Venduto", "Vinte", "Perse", "Vinte su chiuse", "Appuntamenti", "Fatti", "Nuovi contatti"].map((x) => <TableHead key={x}>{t(x)}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {mesi.map((m) => (
                <TableRow key={m.mese} className="[&_td:not(:first-child)]:text-right [&_td]:tabular-nums">
                  <TableCell className="font-medium">{m.mese_label}{Number(m.mese) === meseCorrente && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{t("in corso")}</span>}</TableCell>
                  <TableCell className="font-semibold">{euro(Number(m.fatturato) || 0)}</TableCell>
                  <TableCell>{numeroReport(m.opp_vinte)}</TableCell>
                  <TableCell>{numeroReport(m.opp_perse)}</TableCell>
                  <TableCell>{percentoReport(m.chiusura)}</TableCell>
                  <TableCell>{numeroReport(m.appuntamenti_fissati)}</TableCell>
                  <TableCell>{percentoReport(m.fatti)}</TableCell>
                  <TableCell>{numeroReport(m.nuovi_contatti)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Pannello>
    </div>
  );
}
