import { LocalDiagnosis } from "./LocalDiagnosis";
import { CompanyTrend } from "./CompanyTrend";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { UniformSelect } from "@/components/ui/uniform-select";
import { formatCurrency } from "@/lib/formatters";
import {
  cash,
  jobMargins,
  sales,
  margins,
  rome,
  day,
} from "@/lib/admin/diagnosi/indicatori";
import { sources } from "@/lib/admin/diagnosi/fonti";

const euro = (n: number) => formatCurrency(n / 100);
const pct = (n: number | null) =>
  n == null
    ? "—"
    : n.toLocaleString("it-IT", { maximumFractionDigits: 1 }) + "%";
const date = (s: string) => format(parseISO(s), "dd/MM/yyyy");
const labels = [
  "Verifica",
  "Attenzione",
  "Dati parziali",
  "Rilevato",
  "Senza dati",
];
const colors = [
  "bg-red-50 text-red-800",
  "bg-amber-50 text-amber-900",
  "bg-sky-50 text-sky-900",
  "bg-emerald-50 text-emerald-800",
  "bg-muted text-muted-foreground",
];
type Row = {
  name: string;
  level: number;
  value: string;
  note: string;
  action: string;
  detail: string;
};
const moreLabels = [
  [
    "Operatività",
    "Fasi oltre data fine, senza completamento",
    "Controlla proroghe e avanzamento",
  ],
  [
    "Acquisti",
    "Ordini aperti oltre la consegna prevista",
    "Verifica le consegne parziali",
  ],
  [
    "Personale",
    "Giornate con anomalie nel periodo",
    "Controlla le presenze aggregate",
  ],
  [
    "Qualità",
    "Reclami creati nel periodo senza data di soluzione",
    "Controlla le pratiche aperte",
  ],
  [
    "Controllo costi",
    "Costi creati nel periodo senza commessa diretta",
    "Distingui spese generali e ripartizioni",
  ],
];
export function CompanyDiagnosis(props: { companyId: string; viewer: string }) {
  const [local, setLocal] = useState(false);
  if (
    import.meta.env.DEV &&
    location.host === "127.0.0.1:8080" &&
    props.companyId === "d2000000-0000-4000-a000-000000000002"
  ) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          className="text-sm font-medium text-primary"
          onClick={() => setLocal(!local)}
        >
          {local
            ? "Torna alla diagnosi aziendale"
            : "Apri storico PostgreSQL locale · dati sintetici"}
        </button>
        {local ? <LocalDiagnosis /> : <CompanyDiagnosisLive {...props} />}
      </div>
    );
  }
  return <CompanyDiagnosisLive {...props} />;
}
function CompanyDiagnosisLive({
  companyId,
  viewer,
}: {
  companyId: string;
  viewer: string;
}) {
  const today = rome(new Date());
  const [days, setDays] = useState(365),
    [future, setFuture] = useState(30),
    [target, setTarget] = useState(20),
    [delay, setDelay] = useState(0),
    [expanded, setExpanded] = useState(false);
  const api = sources(companyId, today, days);
  const common = {
    staleTime: 180000,
    retry: false,
    refetchOnWindowFocus: false,
  };
  const key = ["admin-diagnosis", viewer, companyId, today];
  const selling = useQuery({
    ...common,
    queryKey: [...key, "sales"],
    queryFn: ({ signal }) => api.sales(signal),
  });
  const jobs = useQuery({
    ...common,
    queryKey: [...key, "jobs", days],
    queryFn: ({ signal }) => api.jobs(signal),
  });
  const j =
    jobs.data && !jobs.isError ? jobMargins(jobs.data.rows, target) : null;
  const quotes = useQuery({
    ...common,
    queryKey: [...key, "quotes"],
    queryFn: ({ signal }) => api.margins(signal),
  });
  const dues = useQuery({
    ...common,
    queryKey: [...key, "cash"],
    queryFn: ({ signal }) => api.cash(signal),
  });
  const more = useQuery({
    ...common,
    enabled: expanded,
    queryKey: [...key, "more", days],
    queryFn: ({ signal }) => api.more(signal),
  });
  const queries = [jobs, selling, quotes, dues, ...(expanded ? [more] : [])];
  const loading = queries.some((q) => q.isFetching);
  const s =
    selling.data && !selling.isError ? sales(selling.data, today, days) : null;
  const m =
    quotes.data && !quotes.isError
      ? margins(quotes.data, today, days, target)
      : null;
  const c = dues.data && !dues.isError ? cash(dues.data, today, future) : null;
  const sim = dues.data && c ? cash(dues.data, today, future, delay) : null;
  const [extra, setExtra] = useState(0);
  const values = {
    marketing:
      s && s.now.total >= 20 && !s.missing
        ? (100 * s.now.unknown) / s.now.total
        : null,
    conversion: s && s.now.total >= 20 && !s.missing ? s.rate : null,
    margin:
      j && jobs.data?.total && j.valid >= 10 && j.valid / jobs.data.total >= 0.5
        ? j.rate
        : null,
    coverage: j && jobs.data?.total ? (100 * j.valid) / jobs.data.total : null,
    loss:
      j && jobs.data?.total && j.valid >= 10 && j.valid / jobs.data.total >= 0.5
        ? (100 * j.loss) / j.valid
        : null,
    credit: c && !c.invalid && !c.undated ? c.lateIn : null,
    debt: c && !c.invalid && !c.undated ? c.lateOut : null,
    ...(expanded
      ? Object.fromEntries(
          ["phases", "orders", "staff", "claims", "costs"].map((k, i) => [
            k,
            more.isError ? null : (more.data?.[i] ?? null),
          ]),
        )
      : {}),
  };
  const rows: Row[] = [];
  function absent(name: string, pending: boolean) {
    rows.push({
      name,
      level: 4,
      value: "—",
      note: pending ? "Caricamento…" : "Fonte non disponibile",
      action: pending ? "Attendi" : "Riprova con Aggiorna",
      detail: "Nessun valore stimato in assenza della fonte.",
    });
  }
  if (s)
    rows.push({
      name: "Vendite",
      level: !s.now.total ? 4 : s.delta == null ? 2 : s.delta <= -10 ? 1 : 3,
      value: pct(s.rate),
      note: !s.now.total
        ? "Nessuna opportunità chiusa"
        : s.now.won + " vinte su " + s.now.total + " chiuse",
      action:
        s.delta == null
          ? "Verifica la copertura CRM"
          : s.delta <= -10
            ? "Analizza i motivi di perdita"
            : "Monitora la conversione",
      detail: `CRM · ${date(day(today, 1 - days))} – ${date(today)}. Periodo precedente ${s.before.won}/${s.before.total} (${pct(s.previous)}). ${s.delta == null ? "Confronto sospeso. Servono 20 esiti per periodo e date valide." : s.delta.toFixed(1) + " punti percentuali. Soglia di attenzione −10 punti."} Esiti esclusi per data assente o anomala nell’archivio: ${s.missing}.`,
    });
  else absent("Vendite", selling.isPending);
  if (j && jobs.data)
    rows.push({
      name: "Margine commesse",
      level: j.loss ? 0 : !j.valid ? 4 : j.below ? 1 : 2,
      value: pct(j.rate),
      note: j.valid
        ? `${j.valid}/${jobs.data.total} con costi · ${j.below} sotto il ${target}%`
        : "Nessuna commessa misurabile",
      action: j.loss
        ? j.loss + " oltre il valore previsto"
        : j.below
          ? "Controlla gli scostamenti"
          : "Verifica copertura costi",
      detail: `Commesse create negli ultimi ${days} giorni. ${j.valid ? "Valore previsto " + euro(j.revenue) + " meno costi registrati " + euro(j.cost) + " = " + euro(j.revenue - j.cost) + ". Margine ponderato provvisorio. I costi ancora da registrare possono ridurlo." : ""} Escluse ${jobs.data.total - j.valid} per dati mancanti, valori non positivi, movimenti senza costo o importi incoerenti.`,
    });
  else absent("Margine commesse", jobs.isPending);
  if (m)
    rows.push({
      name: "Margine preventivi",
      level: m.loss
        ? 0
        : !m.valid
          ? 4
          : m.below
            ? 1
            : m.valid < m.total || m.invalid
              ? 2
              : 3,
      value: pct(m.median),
      note: !m.valid
        ? `Costi e margine assenti o incompleti su ${m.total} accettati`
        : `${m.valid}/${m.total} preventivi misurabili · ${m.below} sotto obiettivo`,
      action: m.loss
        ? "Verifica prezzi e costi"
        : m.valid < m.total
          ? "Completa i costi"
          : m.below
            ? "Rivedi le offerte sotto soglia"
            : m.valid
              ? "Monitora il margine"
              : "Verifica i preventivi",
      detail: `Mediana dei margini preventivati, non consuntivi. Ultima revisione dei preventivi classici accettati, creati nei ${days} giorni, con costo interno positivo e percentuale salvata. ${m.valid ? m.loss + " in perdita." : ""} ${m.invalid} revisioni escluse per anomalie. Obiettivo di simulazione ${target}%.`,
    });
  else absent("Margine preventivi", quotes.isPending);
  if (c)
    rows.push({
      name: "Liquidità",
      level:
        c.invalid || c.undated
          ? 2
          : !c.open && !c.lateIn && !c.lateOut
            ? 4
            : c.net < 0
              ? 0
              : c.min < 0 || c.lateIn || c.lateOut
                ? 1
                : 3,
      value: c.open ? euro(c.net) : "—",
      note: c.open
        ? `Entrate ${euro(c.incoming)} · uscite ${euro(c.outgoing)}`
        : "Nessuna rata datata nel periodo",
      action:
        c.min < 0
          ? "Verifica copertura di cassa"
          : c.lateIn || c.lateOut
            ? "Riconcilia gli arretrati"
            : "Controlla lo scadenzario",
      detail: `Flusso netto dal ${date(today)} al ${date(day(today, future - 1))} su ${c.open} rate aperte, esclusi previsionali e arretrati. Scaduti da incassare ${euro(c.lateIn)}, da pagare ${euro(c.lateOut)}. ${c.minDate ? "Minimo cumulato " + euro(c.min) + " al " + date(c.minDate) + "." : ""} Escluse ${c.undated} senza data e ${c.invalid} incoerenti. Il saldo bancario iniziale non è incluso.`,
    });
  else absent("Liquidità", dues.isPending);
  if (expanded) {
    if (s)
      rows.push({
        name: "Marketing",
        level: !s.now.total ? 4 : s.now.unknown ? 2 : 3,
        value: s.now.total ? pct((100 * s.now.unknown) / s.now.total) : "—",
        note: "Opportunità chiuse senza fonte",
        action: "Verifica attribuzione",
        detail: `${s.now.unknown} su ${s.now.total} senza provenienza. Per calcolare il costo di acquisizione servono anche spesa e clienti attribuiti.`,
      });
    if (c)
      rows.push({
        name: "Fiscalità",
        level: c.tax ? 1 : 4,
        value: c.tax ? euro(c.tax) : "—",
        note: "Scadenze fiscali nel periodo futuro",
        action: "Verifica con il consulente",
        detail:
          "Importi già compresi nelle uscite. Nessuna valutazione del carico fiscale.",
      });
    moreLabels.forEach(([name, note, action], i) => {
      const count = more.isError ? null : more.data?.[i];
      if (count == null) absent(name, more.isPending);
      else
        rows.push({
          name,
          note,
          action,
          value: String(count),
          level: count && i !== 4 ? 1 : 3,
          detail:
            i < 2
              ? "Situazione aperta alla data odierna. Verificare anche eventuali proroghe."
              : "Conteggio aggregato degli ultimi " +
                days +
                " giorni. Uno zero indica nessun riscontro visibile nel periodo.",
        });
    });
  }
  const select = (
    label: string,
    value: number,
    options: number[],
    change: (v: number) => void,
    suffix = " g",
  ) => (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {label}
      <UniformSelect
        aria-label={label}
        className="h-8 rounded-md bg-background px-2 text-xs text-foreground"
        value={value}
        onChange={(e) => change(Number(e.target.value))}
      >
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
            {suffix}
          </option>
        ))}
      </UniformSelect>
    </label>
  );
  return (
    <section
      aria-label="Diagnosi aziendale"
      className="min-w-0 overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <h2 className="text-sm font-semibold">
          Diagnosi aziendale{" "}
          <span className="ml-1 text-xs font-normal text-muted-foreground">
            · {date(today)}
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {select("Storico", days, [30, 90, 365], setDays)}
          {select("Flussi futuri", future, [30, 60, 90], setFuture)}
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => queries.forEach((q) => void q.refetch())}
          >
            {loading ? "Verifica…" : "Aggiorna"}
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-left text-xs">
          <thead className="border-y bg-muted/50 text-muted-foreground">
            <tr>
              {[
                "Area",
                "Stato",
                "Indicatore",
                "Evidenza",
                "Prossimo controllo",
              ].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows
              .sort((a, b) => a.level - b.level)
              .map((r) => (
                <DiagnosisRow key={r.name} row={r} />
              ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
        <button
          className="text-xs font-medium text-primary hover:underline"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Solo aree principali" : "Mostra altre aree"}
        </button>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted-foreground">
            Simulazione locale
          </span>
          {select(
            "Margine obiettivo",
            target,
            [10, 15, 20, 25, 30, 35, 40],
            setTarget,
            "%",
          )}
          {select(
            "Aumento costi",
            extra,
            [0, 5, 10, 15, 20, 30],
            setExtra,
            "%",
          )}
          {select("Ritardo incassi", delay, [0, 15, 30], setDelay)}
        </div>
      </div>
      {c && sim && delay > 0 && (
        <div
          role="status"
          className="border-t bg-sky-50 px-3 py-2 text-xs text-sky-950"
        >
          Con {delay} giorni di ritardo il flusso netto passa da {euro(c.net)} a{" "}
          <strong>{euro(sim.net)}</strong>. Incassi spostati oltre il periodo{" "}
          {euro(c.incoming - sim.incoming)}. Minimo cumulato {euro(sim.min)}.
          Nessuna scadenza modificata.
        </div>
      )}
      {j && j.valid > 0 && extra > 0 && (
        <div className="border-t bg-sky-50 px-3 py-2 text-xs text-sky-950">
          Scenario costi +{extra}% a valore invariato · margine sulle {j.valid}{" "}
          commesse da {pct(j.rate)} a{" "}
          <strong>{pct(100 - ((100 + extra) * j.cost) / j.revenue)}</strong> ·{" "}
          {euro(Math.round((j.cost * extra) / 100))} di costi in più.
        </div>
      )}
      {!loading && (
        <CompanyTrend
          companyId={companyId}
          key={JSON.stringify([...key, days])}
          storage={JSON.stringify(["diagnosi-v1", viewer, companyId, days])}
          today={today}
          days={days}
          values={values}
          deals={selling.isError ? undefined : selling.data}
          stress={
            s?.delta != null && s.delta <= -10
              ? "Conversione in calo di " +
                pct(-s.delta).replace("%", " punti") +
                ". Raggruppa le opportunità perse per fonte e motivo prima di cambiare il budget."
              : undefined
          }
        />
      )}
    </section>
  );
}
function DiagnosisRow({ row: r }: { row: Row }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className="hover:bg-muted/40">
        <th className="px-3 py-2">
          <button
            type="button"
            aria-expanded={open}
            className="font-semibold hover:text-primary"
            onClick={() => setOpen(!open)}
          >
            {open ? "−" : "+"} {r.name}
          </button>
        </th>
        <td className="px-3 py-2">
          <span
            className={
              "rounded-full px-2 py-1 text-[11px] font-medium " +
              colors[r.level]
            }
          >
            {labels[r.level]}
          </span>
        </td>
        <td className="px-3 py-2 font-semibold tabular-nums">{r.value}</td>
        <td className="px-3 py-2">{r.note}</td>
        <td className="px-3 py-2 text-muted-foreground">{r.action}</td>
      </tr>
      {open && (
        <tr>
          <td
            colSpan={5}
            className="whitespace-normal bg-muted/30 px-4 py-3 leading-5"
          >
            {r.detail}
          </td>
        </tr>
      )}
    </>
  );
}
