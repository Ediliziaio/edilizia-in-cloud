/**
 * Lead, appuntamenti e contratti mese per mese (23/12/2026). Stanno su tre misure diverse (centinaia,
 * decine, unità): tre file di barre una sotto l'altra, ognuna con la sua, e i mesi in colonna. Prima
 * era un grafico solo con due assi, e tre contratti sembravano alti quanto trecento lead.
 */
import { useNavigate } from "react-router-dom";
import { TrendingUp } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { TESTO_ASSE } from "@/components/charts/grafici/comune";
import { TrendTooltip } from "@/components/charts/TrendTooltip";
import { DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { fmt } from "@/components/marketing/dashboard/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { coloreTinta, TINTA_DI } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

export interface MeseMarketing {
  /** «2026-12» */
  key: string;
  mese: string;
  lead: number;
  appuntamenti: number;
  contratti: number;
}

const SERIE = [
  { chiave: "lead", nome: "Lead nuovi", colore: coloreTinta(TINTA_DI.lead) },
  { chiave: "appuntamenti", nome: "Appuntamenti", colore: coloreTinta(TINTA_DI.appuntamenti) },
  { chiave: "contratti", nome: "Contratti", colore: coloreTinta(TINTA_DI.contratti) },
] as const;

export function AndamentoMarketing({ mesi, attesa, errore, onRiprova, apreIContatti }: {
  mesi: MeseMarketing[] | undefined;
  attesa: boolean;
  errore: boolean;
  /** Assente quando l'avviso in cima alla pagina lo offre già. */
  onRiprova?: () => void;
  /** Un clic sulla barra dei lead apre i contatti di quel mese: solo per chi li può vedere. */
  apreIContatti: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const fermo = usePreferisceMenoMovimento();
  const vuoto = !mesi?.some((m) => m.lead || m.appuntamenti || m.contratti);

  return (
    <Pannello icona={TrendingUp} tinta={TINTA_DI.contratti} titolo={t("Andamento")} nota={t("ultimi 12 mesi")}>
      {attesa ? (
        <Skeleton className="min-h-[230px] w-full flex-1 rounded-lg" />
      ) : errore ? (
        <DatoNonLetto testo={t("L'andamento degli ultimi 12 mesi non è stato letto: non vuol dire che sia a zero.")} onRiprova={onRiprova} giaDetto={!onRiprova} />
      ) : vuoto || !mesi ? (
        <p className="flex min-h-[160px] flex-1 items-center justify-center text-sm text-muted-foreground">{t("Ancora nessun movimento negli ultimi 12 mesi")}</p>
      ) : (
        <div className="relative flex flex-1 flex-col justify-between gap-2">
          {SERIE.map((s, i) => {
            const ultima = i === SERIE.length - 1;
            const conClic = s.chiave === "lead" && apreIContatti;
            return (
              // l'ultima ha sotto i nomi dei mesi: più alta, così le tre file di barre restano uguali
              <div key={s.chiave} aria-hidden="true" className={cn("flex items-stretch gap-3", ultima ? "min-h-[84px] flex-[1.32]" : "min-h-[64px] flex-1")}>
                <p className="w-[5.5rem] shrink-0 pt-1">
                  <span className="block text-xs text-muted-foreground">{t(s.nome)}</span>
                  <span className="block text-lg font-extrabold leading-tight tabular-nums text-foreground">{fmt(mesi.reduce((somma, m) => somma + m[s.chiave], 0))}</span>
                </p>
                <div className="min-w-0 flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={mesi} syncId="andamento-marketing" margin={{ top: 6, right: 0, left: 0, bottom: 0 }} barCategoryGap="22%"
                      className={conClic ? "cursor-pointer" : undefined}
                      onClick={!conClic ? undefined : (stato) => {
                        const indice = stato?.activeTooltipIndex;
                        const mese = indice == null ? undefined : mesi[Number(indice)]?.key;
                        if (mese) navigate(`/azienda/marketing/contatti?mese=${mese}`);
                      }}
                    >
                      <XAxis dataKey="mese" tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }} tick={ultima ? TESTO_ASSE : false} height={ultima ? 22 : 1} tickMargin={6} minTickGap={10} />
                      <Tooltip
                        cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.7 }}
                        content={<TrendTooltip data={mesi as unknown as Array<Record<string, unknown>>} xKey="mese" series={[{ key: s.chiave, label: t(s.nome), color: s.colore, formatter: fmt }]} />}
                      />
                      <Bar dataKey={s.chiave} name={t(s.nome)} fill={s.colore} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={!fermo} animationDuration={500}>
                        {/* Il mese in corso non è finito: più chiaro, così non sembra un crollo. */}
                        {mesi.map((m, n) => <Cell key={m.key} fillOpacity={n === mesi.length - 1 ? 0.45 : 1} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
          <table className="sr-only">
            <caption>{t("Andamento")}</caption>
            <thead><tr><th>{t("Mese")}</th>{SERIE.map((s) => <th key={s.chiave}>{t(s.nome)}</th>)}</tr></thead>
            <tbody>{mesi.map((m) => <tr key={m.key}><th>{m.mese}</th>{SERIE.map((s) => <td key={s.chiave}>{fmt(m[s.chiave])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </Pannello>
  );
}
