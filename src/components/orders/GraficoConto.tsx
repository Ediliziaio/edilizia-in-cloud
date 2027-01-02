import "./graficoConto.css";
import { type CSSProperties, useState } from "react";
import {
  ChartNoAxesCombined,
  ChartPie,
  ChevronRight,
  RotateCcw,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { composizioneCosti, scenarioGrafico } from "@/lib/orders/graficoConto";
import type { PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import { AndamentoConto, type FontiAndamento } from "./AndamentoConto";

type Props = {
  p: PrevisioneAFinire;
  finale: boolean;
  fonti: FontiAndamento;
  apri: (k: string) => void;
  budget?: Record<string, number>;
};
const colori = [
  "#22558e",
  "#e9802e",
  "#148778",
  "#8174ca",
  "#c64f69",
  "#4995c8",
  "#b78916",
  "#366665",
];
const palette: Record<string, string> = {
  materiali: colori[0],
  manodopera: colori[1],
  provvigioni: colori[2],
  subappalti: colori[3],
  professionisti: colori[4],
  noleggi: colori[5],
  cantiere: colori[6],
  rimborsi: colori[7],
};
const euro = (n: number | null) => (n == null ? "—" : formatCurrency(n));
const pct = (n: number) =>
  n.toLocaleString(intlCampo(), { style: "percent", maximumFractionDigits: 1 });

function Torta({ p, finale, apri, budget }: Props) {
  const t = useT();
  const { voci, totale, torta, parziale } = composizioneCosti(p, finale);
  const [focus, seleziona] = useState<string>();
  const [tutte, espandi] = useState(false);
  const attiva = voci.find((v) => v.key === focus);
  const max = Math.max(1, ...voci.map((v) => Math.abs(v.importo)));
  const nome = finale ? t("Fine lavori") : t("Ad oggi");
  const titolo =
    attiva?.key === "materiali"
      ? t("Materiali")
      : attiva?.key === "manodopera"
        ? t("Manodopera")
        : attiva
          ? t(attiva.label)
          : nome;
  const percorsi = voci.map((v, i) => {
    const quota = torta ? (v.importo / totale) * 100 : 0;
    const start = voci.slice(0, i).reduce((s, r) => s + r.importo, 0);
    return {
      ...v,
      quota,
      offset: torta ? (-100 * start) / totale : 0,
      colore: palette[v.key] ?? colori[(i + 4) % colori.length],
    };
  });
  return (
    <div className="ce-composizione">
      <div className="ce-anello relative mx-auto grid aspect-square place-items-center">
        {torta && (
          <svg
            viewBox="0 0 120 120"
            className="absolute inset-0 w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="60"
              cy="60"
              r="49"
              fill="none"
              stroke="currentColor"
              className="text-muted"
              strokeWidth="14"
            />
            {percorsi
              .filter((v) => v.quota > 0)
              .map((v) => (
                <circle
                  key={v.key}
                  cx="60"
                  cy="60"
                  r="49"
                  pathLength="100"
                  fill="none"
                  stroke={v.colore}
                  strokeWidth={attiva?.key === v.key ? 18 : 14}
                  opacity={attiva && attiva.key !== v.key ? 0.48 : 1}
                  strokeDasharray={
                    Math.max(
                      v.quota * 0.92,
                      v.quota - (v.quota < 100 ? 0.45 : 0),
                    ) + " 100"
                  }
                  strokeDashoffset={v.offset}
                  className="ce-fetta cursor-pointer"
                  data-attiva={attiva?.key === v.key}
                  style={{ "--ce-accento": v.colore } as CSSProperties}
                  onPointerEnter={() => seleziona(v.key)}
                  onPointerLeave={() => seleziona(undefined)}
                  onClick={() => apri(v.key)}
                />
              ))}
          </svg>
        )}
        <div
          key={attiva?.key ?? nome}
          className="ce-centro pointer-events-none relative min-w-0 w-[63%] text-center text-xs"
        >
          <span className="block truncate text-muted-foreground">{titolo}</span>
          <strong className="my-1 block break-words text-[12px] tabular-nums sm:text-sm">
            {(attiva ? finale && attiva.libero == null : parziale) && "≥ "}
            {euro(attiva?.importo ?? totale)}
          </strong>
          <span className="text-muted-foreground">
            {attiva && torta
              ? pct(attiva.importo / totale)
              : parziale
                ? t("Stima parziale")
                : t("Costi diretti")}
          </span>
        </div>
      </div>
      <div className="ce-legenda min-w-0 text-xs tabular-nums">
        {!voci.length && <p>{t("Nessun costo registrato")}</p>}
        {percorsi.slice(0, tutte ? undefined : 4).map((v) => {
          const parz = budget?.[v.key];
          const piano = v.budget ?? (parz > 0 ? parz : null);
          const delta =
            v.budget == null
              ? null
              : Math.round((v.importo - v.budget) * 100) / 100;
          return (
            <button
              type="button"
              key={v.key}
              className="ce-voce rounded-lg text-left"
              style={{ "--ce-accento": v.colore } as CSSProperties}
              data-attiva={attiva?.key === v.key}
              onFocus={() => seleziona(v.key)}
              onBlur={() => seleziona(undefined)}
              onMouseEnter={() => seleziona(v.key)}
              onMouseLeave={() => seleziona(undefined)}
              onClick={() => apri(v.key)}
            >
              <span
                className="ce-punto size-2.5 rounded-full"
                style={{ background: v.colore }}
              />
              <span className="ce-nome min-w-0 font-semibold">
                {t(v.label)}
                {(piano != null ||
                  (finale && v.libero == null) ||
                  (delta ?? 0) > 0) && (
                  <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                    {piano != null
                      ? t("Budget") +
                        " " +
                        euro(piano) +
                        (v.budget == null ? " · " + t("Parziale") : "")
                      : t("Da stimare")}
                    {delta != null && delta > 0 && (
                      <span className="ml-1 font-semibold text-red-700 dark:text-red-300">
                        +{euro(delta)}
                      </span>
                    )}
                  </span>
                )}
              </span>
              <span
                aria-hidden="true"
                className="ce-peso overflow-hidden rounded-full bg-muted"
              >
                <span
                  className="block h-full rounded-full"
                  style={{
                    width:
                      (torta ? v.quota : (Math.abs(v.importo) / max) * 100) +
                      "%",
                    background: v.colore,
                  }}
                />
              </span>
              <span className="ce-importo text-right font-bold">
                {finale && v.libero == null && "≥ "}
                {euro(v.importo)}
              </span>
              {torta && (
                <span className="ce-percentuale text-right text-muted-foreground">
                  {pct(v.importo / totale)}
                </span>
              )}
              <ChevronRight
                className="ce-freccia size-3.5 text-muted-foreground"
                aria-hidden
              />
            </button>
          );
        })}
        {voci.length > 4 && (
          <button
            type="button"
            className="px-1 py-2 font-semibold text-primary"
            aria-expanded={tutte}
            onClick={() => espandi(!tutte)}
          >
            {tutte
              ? t("Mostra meno")
              : t("Vedi tutti") + " (" + voci.length + ")"}
          </button>
        )}
      </div>
    </div>
  );
}

function Margine({
  p,
  finale,
  apri,
  simula,
  extra,
}: Props & { simula: boolean; extra: number }) {
  const t = useT();
  const fine = simula || finale;
  const s = scenarioGrafico(p, simula ? extra : 0);
  const ricavo = fine ? s.ricavo : p.ricavi.consuntivo;
  const costo = fine ? s.costo : p.costiDiretti.consuntivo;
  const diretto = fine ? s.diretto : p.margineDiretto.consuntivo;
  const dopo = fine ? s.dopo : p.margineDopoStruttura.consuntivo;
  const parziale = fine && s.parziale;
  const scala = Math.max(1, ricavo ?? 0, costo ?? 0);
  const registrati = p.costiDiretti.consuntivo ?? 0;
  const impegni = fine
    ? p.voci.reduce((a, v) => a + Math.round(v.coperto * 100), 0) / 100
    : 0;
  const parti = [
    { label: t("Costi registrati"), n: registrati, col: colori[0] },
    { label: t("Impegni"), n: impegni, col: colori[1] },
    {
      label: t("Stima"),
      n: Math.round((p.costiFinaliNoti - registrati - impegni) * 100) / 100,
      col: colori[3],
    },
    { label: t("Altri costi"), n: extra, col: "#be557c" },
  ].filter((r, i) => i === 0 || (fine && r.n !== 0 && (i !== 3 || simula)));
  const risultato = (v: number | null) =>
    (v != null && parziale ? "≤ " : "") + euro(v);
  return (
    <div className="min-w-0 space-y-3 text-xs tabular-nums">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button
          type="button"
          className="text-left hover:underline"
          onClick={() => apri("totale-ricavi")}
        >
          {fine ? t("Contratto") : t("Maturato")}
          <strong className="block text-base">{euro(ricavo)}</strong>
        </button>
        <button
          type="button"
          className="text-right hover:underline"
          onClick={() => apri("totale-costi")}
        >
          {t("Costi diretti")}
          <strong className="block text-base">
            {parziale && "≥ "}
            {euro(costo)}
          </strong>
        </button>
      </div>
      {parti.every((r) => r.n >= 0) && (
        <div
          className="ce-segmenti relative flex h-4 rounded-md bg-muted"
          aria-hidden="true"
        >
          {parti.map((r) => (
            <span
              key={r.label}
              style={{ width: (r.n / scala) * 100 + "%", background: r.col }}
            />
          ))}
          {diretto != null && diretto > 0 && (
            <span
              className="bg-emerald-600"
              style={{ width: (diretto / scala) * 100 + "%" }}
            />
          )}
          {ricavo != null && ricavo >= 0 && (
            <span
              className="absolute -bottom-1 -top-1 border-l-2 border-foreground"
              style={{ left: "calc(" + (ricavo / scala) * 100 + "% - 1px)" }}
            />
          )}
          {diretto != null && diretto < 0 && (
            <span
              className="absolute bottom-0 right-0 h-full border-b-4 border-red-600 bg-red-500/25"
              style={{ width: Math.min(100, (-diretto / scala) * 100) + "%" }}
            />
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {parti.map((r) => (
          <span key={r.label} className="inline-flex items-center gap-1.5">
            <i className="size-2 rounded-full" style={{ background: r.col }} />
            {r.label} <b>{euro(r.n)}</b>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <span>
          {t("Margine diretto")}
          {parziale && " · " + t("Stima parziale")}
        </span>
        <strong
          className={
            diretto == null
              ? "text-muted-foreground"
              : diretto < 0
                ? "text-lg text-red-700 dark:text-red-300"
                : "text-lg text-emerald-700 dark:text-emerald-300"
          }
        >
          {diretto == null ? t("Da confermare") : risultato(diretto)}
          {diretto != null &&
            ricavo != null &&
            ricavo > 0 &&
            " · " + pct(diretto / ricavo)}
        </strong>
      </div>
      <button
        className="flex w-full flex-wrap justify-between gap-2 text-left hover:underline"
        type="button"
        onClick={() => apri("totale-struttura")}
      >
        <span>
          {t("Quota struttura")} ·{" "}
          {euro(fine ? p.struttura.finale : p.struttura.consuntivo)}
        </span>
        <span>
          {t("Margine dopo struttura")} · <b>{risultato(dopo)}</b>
        </span>
      </button>
    </div>
  );
}

export function GraficoConto(props: Props) {
  const t = useT();
  const [vista, cambia] = useState("costi");
  const [valore, scrivi] = useState("");
  const extra =
    valore === ""
      ? 0
      : /^\d{1,10}([.,]\d{0,2})?$/.test(valore)
        ? Number(valore.replace(",", "."))
        : NaN;
  const max = Math.max(
    1000,
    Math.ceil(Math.abs(props.p.ricavi.finale ?? 0) / 5000) * 1000,
  );
  const viste = [
    { id: "costi", nome: t("Costi"), Icon: ChartPie },
    { id: "margine", nome: t("Margine"), Icon: TrendingUp },
    { id: "andamento", nome: t("Andamento"), Icon: ChartNoAxesCombined },
    { id: "simula", nome: t("Simulazione"), Icon: SlidersHorizontal },
  ];
  return (
    <section
      aria-label={t("Grafico")}
      className="ce-grafici mt-2 min-w-0 rounded-xl border bg-background p-2 sm:px-4 sm:py-3"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={t("Grafico")}
          className="ce-viste rounded-xl bg-muted/60"
        >
          {viste.map(({ id, nome, Icon }) => (
            <button
              type="button"
              key={id}
              aria-pressed={vista === id}
              onClick={() => cambia(id)}
              className="inline-flex items-center justify-center rounded-lg border border-transparent font-semibold hover:bg-background aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-blue-950"
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              <span>{nome}</span>
            </button>
          ))}
        </div>
        <span className="hidden text-xs text-muted-foreground sm:inline">
          {vista === "andamento"
            ? t("Storico")
            : props.finale || vista === "simula"
              ? t("Fine lavori")
              : t("Ad oggi")}{" "}
          · {t("Senza IVA")}
        </span>
      </div>
      <div key={vista} className="ce-contenuto">
        {vista === "costi" && <Torta {...props} />}
        {vista === "margine" && <Margine {...props} simula={false} extra={0} />}
        {vista === "andamento" && (
          <AndamentoConto
            fonti={props.fonti}
            previsione={props.p.margineDiretto.finale}
          />
        )}
        {vista === "simula" && (
          <div className="space-y-2">
            <div className="ce-cursore flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-2">
                {t("Altri costi")} (€)
                <input
                  inputMode="decimal"
                  value={valore}
                  onChange={(e) => scrivi(e.target.value)}
                  aria-invalid={!Number.isFinite(extra)}
                  className="h-10 w-28 rounded-lg border bg-background px-2 text-right text-base sm:text-sm"
                />
              </label>
              <input
                type="range"
                min={0}
                max={max}
                step={max / 100}
                value={Number.isFinite(extra) ? Math.min(extra, max) : 0}
                onChange={(e) => scrivi(e.target.value)}
                aria-label={t("Altri costi")}
                className="min-w-28 flex-1 accent-blue-800 max-sm:order-last max-sm:basis-full"
              />
              <button
                type="button"
                className="flex items-center gap-1 py-2"
                onClick={() => scrivi("")}
              >
                <RotateCcw className="size-3" aria-hidden />
                {t("Azzera")}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Simulazione temporanea")} · {t("Fine lavori")} ·{" "}
              {t("Senza IVA")}
            </p>
            <div aria-live="polite">
              {Number.isFinite(extra) ? (
                <Margine {...props} simula extra={extra} />
              ) : (
                <p role="alert">{t("Importo non valido")}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
