/**
 * FvSimulatoreInterattivo — il cliente muove i parametri (prezzo energia,
 * autoconsumo, inflazione) e vede risparmio/rientro/guadagno aggiornarsi in
 * tempo reale, con la curva di cassa cumulata. È la leva di conversione #1
 * (gap vs Reonic/Autarc: "il cliente capisce subito i numeri e firma prima").
 *
 * Ricalcolo 100% client-side riusando il motore finanziario già testato
 * (`applicaOverride` + `calcolaKpiVariante` + `calcolaCassaCumulata`). È una
 * simulazione LIVE indicativa: il preventivo definitivo resta quello del server.
 */
import { useMemo, useState } from "react";
import { RotateCcw, SlidersHorizontal, Sun, Clock, PiggyBank, TrendingUp } from "lucide-react";
import {
  applicaOverride,
  calcolaKpiVariante,
} from "@/lib/fotovoltaico/varianti";
import { calcolaCassaCumulata, type InputCassaCumulata } from "@/lib/fotovoltaico/finanziaria";
import { CassaCumulataChart } from "@/components/fotovoltaico/CassaCumulataChart";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const eur = (v: number) =>
  new Intl.NumberFormat(intlCampo(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0, useGrouping: "always" }).format(v);

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

// Range degli slider (devono restare allineati ai min/max degli <Slider/> sotto).
const COSTO_KWH_MIN = 0,
  COSTO_KWH_MAX = 0.5;
const AUTOCONSUMO_MIN = 0,
  AUTOCONSUMO_MAX = 1;
const INFLAZIONE_MIN = 0,
  INFLAZIONE_MAX = 0.06;


function Slider({
  label,
  display,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  display: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] text-slate-600">{label}</span>
        <span className="text-xs font-bold text-slate-900 tabular-nums">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-orange-500 cursor-pointer"
        aria-label={label}
      />
    </div>
  );
}

function KpiTile({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: typeof Sun;
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-3",
        accent ? "border-orange-200 bg-orange-50/50" : "border-slate-200 bg-white",
      )}
    >
      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mb-0.5">
        <Icon className="h-3 w-3" />
        {label}
      </div>
      <div className="text-base font-bold text-slate-900 tabular-nums">{value}</div>
    </div>
  );
}

export function FvSimulatoreInterattivo({
  base,
  potenzaKwp,
  conAccumulo,
  className,
}: {
  base: InputCassaCumulata;
  potenzaKwp: number;
  conAccumulo: boolean;
  className?: string;
}) {
  const t = useT();
  // Stato iniziale clampato nei range degli slider: un valore base fuori range
  // altrimenti renderebbe lo slider incoerente e "modificato" sempre true.
  const costoMassimo=Math.max(COSTO_KWH_MAX,base.costo_kwh_attuale);
  const initCostoKwh = clamp(base.costo_kwh_attuale, COSTO_KWH_MIN, costoMassimo);
  const initAutoconsumo = clamp(base.autoconsumo_pct, AUTOCONSUMO_MIN, AUTOCONSUMO_MAX);
  const initInflazione = clamp(base.inflazione_energia_pct, INFLAZIONE_MIN, INFLAZIONE_MAX);

  const [costoKwh, setCostoKwh] = useState(initCostoKwh);
  const [autoconsumo, setAutoconsumo] = useState(initAutoconsumo);
  const [inflazione, setInflazione] = useState(initInflazione);

  const { kpi, cassa } = useMemo(() => {
    const input = applicaOverride(base, {
      costo_kwh_attuale: costoKwh,
      autoconsumo_pct: autoconsumo,
      inflazione_energia_pct: inflazione,
    });
    return {
      kpi: calcolaKpiVariante({
        id: "sim",
        label: t("Simulazione"),
        potenza_kwp: potenzaKwp,
        con_accumulo: conAccumulo,
        cassa: input,
      }),
      cassa: calcolaCassaCumulata(input),
    };
  }, [base, costoKwh, autoconsumo, inflazione, potenzaKwp, conAccumulo]);

  // Confronto float con epsilon: '!==' resterebbe true per arrotondamenti.
  const EPS = 1e-9;
  const modificato =
    Math.abs(costoKwh - initCostoKwh) > EPS ||
    Math.abs(autoconsumo - initAutoconsumo) > EPS ||
    Math.abs(inflazione - initInflazione) > EPS;

  const reset = () => {
    setCostoKwh(initCostoKwh);
    setAutoconsumo(initAutoconsumo);
    setInflazione(initInflazione);
  };

  return (
    <section className={cn("rounded-2xl border border-slate-200 bg-white p-4 sm:p-5", className)}>
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-orange-500" />
            {t("Simula il tuo risparmio")}
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {t("Muovi i parametri e guarda come cambiano risparmio e rientro dell'investimento.")}
          </p>
        </div>
        {modificato && <span className="text-xs text-slate-600">{t("Prova temporanea. Il PDF usa i valori confermati nel preventivo.")}</span>}
        {modificato && (
          <button
            type="button"
            onClick={reset}
            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw className="h-3 w-3" /> {t("Ripristina")}
          </button>
        )}
      </div>

      <div className="grid sm:grid-cols-3 gap-4 mb-4">
        <Slider
          label={t("Prezzo energia oggi")}
          display={`${costoKwh.toLocaleString(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/kWh`}
          value={costoKwh}
          min={COSTO_KWH_MIN}
          max={costoMassimo}
          step={0.01}
          onChange={setCostoKwh}
        />
        <Slider
          label={t("Energia che usi quando produci")}
          display={`${Math.round(autoconsumo * 100)}%`}
          value={autoconsumo}
          min={AUTOCONSUMO_MIN}
          max={AUTOCONSUMO_MAX}
          step={0.05}
          onChange={setAutoconsumo}
        />
        <Slider
          label={t("Aumento prezzo energia / anno")}
          display={`${(inflazione * 100).toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}
          value={inflazione}
          min={INFLAZIONE_MIN}
          max={INFLAZIONE_MAX}
          step={0.005}
          onChange={setInflazione}
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-4">
        <KpiTile
          icon={PiggyBank}
          label={t("Beneficio 1° anno, incluse detrazioni")}
          value={`${eur(kpi.beneficio_lordo_anno_1_eur)}`}
          accent
        />
        <KpiTile icon={Clock} label={t("Rientro")} value={kpi.payback_anni == null ? t("oltre 25 anni") : t("{n} anni", { n: kpi.payback_anni.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })} accent />
        <KpiTile icon={TrendingUp} label={t("Guadagno netto 25 anni")} value={eur(kpi.beneficio_totale_eur)} />
        <KpiTile
          icon={Sun}
          label={t("Costo kWh prodotto")}
          value={`${kpi.lcoe_eur_kwh.toLocaleString(intlCampo(), { minimumFractionDigits: 3, maximumFractionDigits: 3 })} €/kWh`}
        />
      </div>

      <CassaCumulataChart cassa={cassa} payback={kpi.payback_anni} />

      <p className="text-[10px] text-slate-400 mt-3 leading-snug">
        {t("Simulazione live indicativa basata sulla configurazione scelta. Il preventivo definitivo è calcolato dal nostro sistema sui componenti e gli incentivi reali.")}
      </p>
    </section>
  );
}
