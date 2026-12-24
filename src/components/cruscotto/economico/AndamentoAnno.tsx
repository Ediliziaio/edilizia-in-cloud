/**
 * Acquisito e incassato mese per mese (23/12/2026), con lo stesso disegno di «Andamento commesse».
 * Due linee sulla stessa scala, tutte e due IVA inclusa: prima l'acquisito era senza IVA accanto a
 * un incassato con l'IVA, più la barra della cassa e tre totali sopra: troppe cose in un riquadro.
 */
import { useId } from "react";
import { useNavigate } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { TrendingUp } from "lucide-react";
import { TESTO_ASSE, defsGrafico, euroAsse, idSvg } from "@/components/charts/grafici/comune";
import { TrendTooltip } from "@/components/charts/TrendTooltip";
import { DatoNonLetto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { Skeleton } from "@/components/ui/skeleton";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { sommaVisibile } from "@/lib/numberUtils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { coloreTinta, TINTA_DI } from "@/lib/cruscotto/tinte";

export interface MeseAndamento {
  /** «2026-12» */
  key: string;
  mese: string;
  acquisito: number;
  /** `null` = chi guarda non può vedere gli importi delle rate. */
  incassato: number | null;
}

const SERIE = [
  { key: "acquisito", nome: "Acquisito", colore: coloreTinta(TINTA_DI.acquisito) },
  { key: "incassato", nome: "Incassato", colore: coloreTinta(TINTA_DI.incassato) },
] as const;

export function AndamentoAnno({ mesi, conAcquisito, attesa, errore, onRiprova }: {
  mesi: readonly MeseAndamento[];
  /** Falso senza il permesso sugli importi delle commesse: resta l'incassato. */
  conAcquisito: boolean;
  attesa: boolean;
  errore: boolean;
  onRiprova: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  const serie = SERIE.filter((s) => conAcquisito || s.key !== "acquisito");
  const totale = (chiave: "acquisito" | "incassato") => sommaVisibile(mesi.map((m) => m[chiave]));
  const vuoto = mesi.every((m) => m.acquisito === 0 && m.incassato === 0);
  // Nessuna delle linee ha una cifra che chi guarda può vedere: una frase al posto di un grafico vuoto.
  const riservato = serie.every((s) => totale(s.key) === null);
  const leggibile = !attesa && !errore && !vuoto;

  return (
    <Pannello
      icona={TrendingUp}
      tinta={TINTA_DI.acquisito}
      titolo={t("Andamento")}
      nota={t("12 mesi, IVA inclusa")}
    >
      {leggibile && (
        <ul className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {serie.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: s.colore }} />
              {t(s.nome)} <strong className="font-bold tabular-nums text-foreground">{formatEuroRiquadro(totale(s.key))}</strong>
            </li>
          ))}
        </ul>
      )}
      {attesa ? (
        <Skeleton className="h-[200px] w-full flex-1 rounded-lg" />
      ) : errore ? (
        <DatoNonLetto testo={t("L'andamento degli ultimi 12 mesi non è stato letto: non vuol dire che sia a zero.")} onRiprova={onRiprova} />
      ) : vuoto ? (
        <p className="flex min-h-[160px] flex-1 items-center justify-center text-sm text-muted-foreground">{t("Ancora nessun movimento negli ultimi 12 mesi")}</p>
      ) : riservato ? (
        <Vuoto>{t("Importi non visibili con i tuoi permessi")}</Vuoto>
      ) : (
        <div className="relative min-h-[200px] flex-1">
          {/* Un posto suo: in una colonna che non si allunga il grafico si schiacciava a zero. */}
          <div className="absolute inset-0"><ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={mesi as MeseAndamento[]}
              margin={{ top: 8, right: 6, left: 0, bottom: 0 }}
              className="cursor-pointer"
              onClick={(stato) => {
                // Un clic sul mese apre le sue commesse.
                const indice = stato?.activeTooltipIndex;
                const chiave = indice == null ? undefined : mesi[Number(indice)]?.key;
                if (!chiave) return;
                const [anno, mese] = chiave.split("-");
                navigate(`/azienda/ordini?anno=${anno}&mese=${Number(mese) - 1}`);
              }}
            >
              {defsGrafico(id, Object.fromEntries(serie.map((s) => [s.key, s.colore])))}
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="mese" tickLine={false} axisLine={false} tick={TESTO_ASSE} tickMargin={8} minTickGap={12} />
              <YAxis tickLine={false} axisLine={false} tick={TESTO_ASSE} width={56} tickMargin={4} tickFormatter={euroAsse} />
              <Tooltip
                cursor={{ stroke: "hsl(var(--muted-foreground))", strokeOpacity: 0.4 }}
                content={<TrendTooltip data={mesi as unknown as Array<Record<string, unknown>>} xKey="mese" series={serie.map((s) => ({ key: s.key, label: t(s.nome), color: s.colore, formatter: formatEuroRiquadro }))} />}
              />
              {serie.map((s) => (
                <Area
                  key={s.key} type="monotone" dataKey={s.key} name={t(s.nome)} stroke={s.colore} strokeWidth={2}
                  fill={`url(#${id}-sfuma-${s.key})`} fillOpacity={0.5} dot={false}
                  activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))" }} isAnimationActive={!fermo} animationDuration={600}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer></div>
          <table className="sr-only">
            <caption>{t("Andamento")}</caption>
            <thead><tr><th>{t("Mese")}</th>{serie.map((s) => <th key={s.key}>{t(s.nome)}</th>)}</tr></thead>
            <tbody>{mesi.map((m) => <tr key={m.key}><th>{m.mese}</th>{serie.map((s) => <td key={s.key}>{formatEuroRiquadro(m[s.key])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </Pannello>
  );
}
