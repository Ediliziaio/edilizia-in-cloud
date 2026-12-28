import { useSediAnalytics } from '@/hooks/useSediAnalytics'
import { useSedeFilter } from '@/store/sedeFilterStore'
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { tonoMargine } from '@/lib/cruscottoMargine'
import { PillolaVariazione } from '@/components/charts/grafici/comune'

function formatCurrency(v: number) {
  return new Intl.NumberFormat(intlCampo(), { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v)
}
function formatPercent(v: number) {
  return `${v.toFixed(1)}%`
}

/** `periodo`: quello scelto nella pagina; senza, quello del filtro sedi. */
export function SedeIncidenzaTable({ periodo: scelto }: { periodo?: { da: string; a: string } } = {}) {
  const t = useT();
  const { sediSelezionate, periodo: delFiltro } = useSedeFilter()
  const { da, a } = scelto ?? delFiltro
  const { data, isLoading } = useSediAnalytics({ da, a })

  const sedi = (data?.sedi ?? [])
    .filter((s) => sediSelezionate.length === 0 || sediSelezionate.includes(s.sede_id))
    .sort((a, b) => b.delta_incidenza - a.delta_incidenza)

  if (isLoading) return <div className="h-48 animate-pulse bg-muted rounded-lg" />

  if (sedi.length === 0) {
    return (
      <div className="text-center py-10 text-muted-foreground text-sm">
        {t("Nessun dato disponibile. Assegna le sedi ai preventivi per visualizzare le analytics.")}
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b text-xs text-muted-foreground">
          <tr>
            <th className="px-2 py-2 text-left font-semibold">{t("Sede")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("Ricavi")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("Margine")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("Marg. %")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("Inc. Ricavi")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("Inc. Margine")}</th>
            <th className="px-2 py-2 text-right font-semibold">{t("Delta")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {sedi.map((s) => (
            <tr key={s.sede_id}>
              <td className="px-2 py-2">
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.colore }} />
                  <span className="font-semibold">{s.nome}</span>
                  <span className="text-xs capitalize text-muted-foreground">{s.tipo}</span>
                </span>
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{s.ricavi > 0 ? formatCurrency(s.ricavi) : "—"}</td>
              <td className="px-2 py-2 text-right tabular-nums">{s.ricavi > 0 ? formatCurrency(s.margine) : "—"}</td>
              {/* Le fasce uniche del margine (0, 10, 25): qui erano 35 e 20. */}
              <td className={`px-2 py-2 text-right font-bold tabular-nums ${tonoMargine(s.margine_pct).testo}`}>{s.ricavi > 0 ? formatPercent(s.margine_pct) : "—"}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatPercent(s.incidenza_ricavi)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatPercent(s.incidenza_margine)}</td>
              <td className="px-2 py-2 text-right"><PillolaVariazione pct={s.delta_incidenza} unita=" pt" neutra={Math.abs(s.delta_incidenza) <= 2} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
