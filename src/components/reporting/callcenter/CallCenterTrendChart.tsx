/** Giorno per giorno: chiamate, risposte e appuntamenti; poi in quali giorni della settimana si risponde di più. */
import { useId, useMemo, useState } from "react";
import { CalendarDays, List, TrendingUp } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { StatGrafico, TESTO_ASSE, TooltipScheda, defsGrafico, idSvg, testoLegenda } from "@/components/charts/grafici/comune";
import { Attesa, BarreConfronto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { TABELLA_REPORT, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { TrendGiornaliero } from "@/hooks/useCallCenterReport";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI, coloreTinta } from "@/lib/cruscotto/tinte";
import { tassoSuiTotali } from "@/lib/kpi/definizioniComuni";
import { arrotonda, percentuale } from "@/lib/reporting/callCenterNumeri";

/** Il database dà il giorno in inglese abbreviato. */
const GIORNI: ReadonlyArray<readonly [string, string, string]> = [
  ["Mon", "Lun", "Lunedì"], ["Tue", "Mar", "Martedì"], ["Wed", "Mer", "Mercoledì"], ["Thu", "Gio", "Giovedì"], ["Fri", "Ven", "Venerdì"], ["Sat", "Sab", "Sabato"], ["Sun", "Dom", "Domenica"],
];
const breve = (inglese: string) => GIORNI.find((g) => g[0] === inglese)?.[1] ?? inglese;

const COLORI = { chiamate: coloreTinta(TINTA_DI.chiamate), risposte: coloreTinta("blu"), appuntamenti: coloreTinta(TINTA_DI.appuntamenti) };

export function CallCenterTrendChart({ data, isLoading }: { data: TrendGiornaliero[]; isLoading: boolean }) {
  const t = useT();
  const [vista, setVista] = useState<"volumi" | "tassi">("volumi");
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  const attivi = useMemo(() => data.filter((d) => d.nr_chiamate > 0), [data]);
  const titolo = t("Giorno per giorno");

  if (isLoading) return <Pannello icona={TrendingUp} titolo={titolo}><Attesa righe={7} /></Pannello>;
  if (!attivi.length) return <Pannello icona={TrendingUp} titolo={titolo}><Vuoto>{t("Nessuna chiamata nel periodo. Si registrano dalla scheda del contatto o della trattativa.")}</Vuoto></Pannello>;

  const chiamate = attivi.reduce((s, d) => s + d.nr_chiamate, 0);
  const migliore = attivi.reduce((a, b) => (b.nr_chiamate > a.nr_chiamate ? b : a));
  // Sui totali del giorno della settimana, non la media dei tassi giornalieri: un lunedì con 2 chiamate non pesa quanto uno con 80.
  const settimana = GIORNI.map(([codice, , nome]) => {
    const righe = data.filter((d) => d.giorno_settimana === codice);
    const totale = righe.reduce((s, r) => s + r.nr_chiamate, 0);
    return { id: codice, nome: t(nome), media: righe.length ? totale / righe.length : 0, tasso: arrotonda(tassoSuiTotali(righe, (r) => r.nr_contatti, (r) => r.nr_chiamate), 1) };
  });
  const barra = { radius: [4, 4, 0, 0] as [number, number, number, number], maxBarSize: 18, isAnimationActive: !fermo, animationDuration: 700 };
  const linea = { type: "monotone" as const, strokeWidth: 2.5, dot: false, isAnimationActive: !fermo, animationDuration: 900 };

  return (
    <div className="space-y-4">
      <Pannello icona={TrendingUp} titolo={titolo} azione={(
        <div className="flex gap-1">
          {(["volumi", "tassi"] as const).map((v) => (
            <Button key={v} variant={vista === v ? "scelta" : "outline"} size="sm" className="h-7 text-xs" aria-pressed={vista === v} onClick={() => setVista(v)}>
              {v === "volumi" ? t("Quantità") : t("Percentuali")}
            </Button>
          ))}
        </div>
      )}>
        <FasciaNumeri className="mb-3">
          <StatGrafico etichetta={t("Chiamate al giorno")} valore={numeroReport(chiamate / attivi.length)} nota={t("media su {attivi} giorni con chiamate", { attivi: attivi.length })} />
          <StatGrafico etichetta={t("Giorno con più chiamate")} valore={numeroReport(migliore.nr_chiamate)} nota={`${t(breve(migliore.giorno_settimana))} ${migliore.giorno_label}`} />
          <StatGrafico etichetta={t("Risposte ogni 100 chiamate")} valore={percentoReport(percentuale(attivi.reduce((s, d) => s + d.nr_contatti, 0), chiamate))} />
        </FasciaNumeri>
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={data}>
            {defsGrafico(id, COLORI)}
            <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="giorno_label" tick={TESTO_ASSE} axisLine={false} tickLine={false} />
            <YAxis tick={TESTO_ASSE} axisLine={false} tickLine={false} width={40} allowDecimals={false} domain={vista === "tassi" ? [0, 100] : undefined} tickFormatter={(v: number) => vista === "tassi" ? percentoReport(v) : numeroReport(v)} />
            <Tooltip cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }} content={<TooltipScheda formato={(v) => vista === "tassi" ? percentoReport(v) : numeroReport(v)} />} />
            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={testoLegenda} />
            {vista === "volumi" && <Bar dataKey="nr_chiamate" name={t("Chiamate")} fill={COLORI.chiamate} {...barra} />}
            {vista === "volumi" && <Bar dataKey="nr_contatti" name={t("Risposte")} fill={COLORI.risposte} {...barra} />}
            {vista === "volumi" && <Bar dataKey="nr_appuntamenti" name={t("Appuntamenti")} fill={COLORI.appuntamenti} {...barra} />}
            {vista === "tassi" && <Line dataKey="tasso_contatto" name={t("Risposte ogni 100 chiamate")} stroke={COLORI.risposte} {...linea} />}
            {vista === "tassi" && <Line dataKey="tasso_appuntamento" name={t("Appuntamenti ogni 100 risposte")} stroke={COLORI.appuntamenti} {...linea} />}
          </ComposedChart>
        </ResponsiveContainer>
      </Pannello>

      <Pannello icona={CalendarDays} titolo={t("In quali giorni si chiama")} nota={t("chiamate in media al giorno")} tinta="arancio">
        <BarreConfronto righe={settimana.map((g) => ({ id: g.id, nome: g.nome, valore: g.media, testo: numeroReport(g.media), nota: g.tasso == null ? undefined : t("risponde il {percentuale}", { percentuale: percentoReport(g.tasso) }) }))} />
      </Pannello>

      <Pannello icona={List} titolo={t("Tutti i giorni")}>
        <div className={`${TABELLA_REPORT} max-h-[400px] overflow-y-auto`}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Data")}</TableHead>
                <TableHead>{t("Giorno")}</TableHead>
                <TableHead className="text-right">{t("Chiamate")}</TableHead>
                <TableHead className="text-right">{t("Risposte")}</TableHead>
                <TableHead className="text-right">{t("Appuntamenti")}</TableHead>
                <TableHead className="text-right">{t("Risposte su chiamate")}</TableHead>
                <TableHead className="text-right">{t("Appuntamenti su risposte")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {attivi.map((d) => (
                <TableRow key={d.giorno} className="[&_td:nth-child(n+3)]:text-right [&_td]:tabular-nums">
                  <TableCell className="font-medium">{d.giorno_label}</TableCell>
                  <TableCell className="text-muted-foreground">{t(breve(d.giorno_settimana))}</TableCell>
                  <TableCell>{numeroReport(d.nr_chiamate)}</TableCell>
                  <TableCell>{numeroReport(d.nr_contatti)}</TableCell>
                  <TableCell>{numeroReport(d.nr_appuntamenti)}</TableCell>
                  <TableCell>{percentoReport(d.tasso_contatto)}</TableCell>
                  <TableCell>{percentoReport(d.tasso_appuntamento)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Pannello>
    </div>
  );
}
