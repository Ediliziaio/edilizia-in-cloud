import { useState } from "react";
import { TrendingUp } from "lucide-react";
import { TESTO_ASSE } from "@/components/charts/grafici/comune";
import { Attesa, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { Button } from "@/components/ui/button";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { coloreTinta } from "@/lib/cruscotto/tinte";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DailyPoint } from "@/lib/metaInsightsNormalizer";
import { format, parseISO } from "date-fns";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  dailySeries: DailyPoint[];
  isLoading: boolean;
  /** Come si chiamano le conversioni: "Lead" su Meta, "Conversioni" su Google. */
  nomeConversioni?: string;
  sottotitolo?: string;
}

type Vista = "spesa" | "traffico";

const eur = (v: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
const num = (v: number) => new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 0 }).format(v);

const NOMI_BASE: Record<string, string> = {
  spend: "Spesa",
  conversions: "Lead",
  cpl: "Costo per lead",
  impressions: "Visualizzazioni",
  clicks: "Clic sul link",
};

const TrendChart = ({ dailySeries, isLoading, nomeConversioni, sottotitolo }: Props) => {
  const t = useT();
  const fermo = usePreferisceMenoMovimento();
  const [vista, setVista] = useState<Vista>("spesa");
  // Nomi delle serie in italiano (chiavi di traduzione): si traducono dove si mostrano.
  const NOMI: Record<string, string> = nomeConversioni
    ? { ...NOMI_BASE, conversions: nomeConversioni, cpl: nomeConversioni === "Conversioni" ? "Costo per conversione" : `Costo per ${nomeConversioni.toLowerCase().replace(/i$/, "e")}`, clicks: "Clic" }
    : NOMI_BASE;

  const titolo = t("Giorno per giorno");
  if (isLoading || dailySeries.length === 0) return (
    <Pannello icona={TrendingUp} titolo={titolo}>{isLoading ? <Attesa righe={5} /> : <Vuoto>{t("Nessun dato nel periodo selezionato")}</Vuoto>}</Pannello>
  );

  const formatted = dailySeries.map((d) => ({
    ...d,
    cpl: d.conversions > 0 ? d.spend / d.conversions : null,
    label: format(parseISO(d.date), "d MMM", { locale: dateFnsCampo() }),
  }));
  const VISTE: [Vista, string][] = [["spesa", nomeConversioni ? t("Spesa e {nome}", { nome: t(nomeConversioni).toLowerCase() }) : t("Spesa e lead")], ["traffico", t("Visualizzazioni e clic")]];
  const asse = { tick: TESTO_ASSE, axisLine: false, tickLine: false };
  const linea = { type: "monotone" as const, isAnimationActive: !fermo };

  return (
    <Pannello icona={TrendingUp} titolo={titolo} nota={sottotitolo ?? t("tutto l'account")} azione={(
      <div className="flex gap-1">{VISTE.map(([id, nome]) => <Button key={id} size="sm" className="h-7 text-xs" variant={vista === id ? "scelta" : "outline"} aria-pressed={vista === id} onClick={() => setVista(id)}>{nome}</Button>)}</div>
    )}>
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={formatted}>
          <CartesianGrid strokeDasharray="4 6" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="label" {...asse} />
          <YAxis yAxisId="sx" {...asse} tickFormatter={vista === "spesa" ? eur : num} width={60} />
          <YAxis yAxisId="dx" orientation="right" {...asse} allowDecimals={false} width={40} />
          {vista === "spesa" && <Bar yAxisId="sx" dataKey="spend" fill={coloreTinta("blu")} fillOpacity={0.45} radius={[4, 4, 0, 0]} isAnimationActive={!fermo} />}
          {vista === "spesa" && <Line yAxisId="dx" dataKey="conversions" stroke={coloreTinta("arancio")} strokeWidth={2.5} dot={{ r: 2 }} {...linea} />}
          {vista === "spesa" && <Line yAxisId="sx" dataKey="cpl" stroke="hsl(var(--muted-foreground))" strokeWidth={1.5} strokeDasharray="4 4" dot={false} connectNulls {...linea} />}
          {vista === "traffico" && <Bar yAxisId="sx" dataKey="impressions" fill={coloreTinta("cielo")} fillOpacity={0.45} radius={[4, 4, 0, 0]} isAnimationActive={!fermo} />}
          {vista === "traffico" && <Line yAxisId="dx" dataKey="clicks" stroke={coloreTinta("arancio")} strokeWidth={2.5} dot={{ r: 2 }} {...linea} />}
          <Tooltip
            contentStyle={{ borderRadius: 8, fontSize: 12, background: "hsl(var(--popover))", borderColor: "hsl(var(--border))" }}
            formatter={(value: number, name: string) => [name === "spend" || name === "cpl" ? eur(value) : num(value), t(NOMI[name] ?? name)]}
          />
          <Legend formatter={(name: string) => t(NOMI[name] ?? name)} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </Pannello>
  );
};

export default TrendChart;
