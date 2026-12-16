import { useLedgerTime } from "./companyLedgerTime";

import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Building2,
  Info,
  Database,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompanyEconomics } from "@/hooks/useCompanyEconomics";
import {
  companyEconomics,
  economicsCsv,
  euro,
  type CostKind,
} from "@/lib/companyEconomics";
import "./company-economics.css";
const labels: Record<CostKind, string> = {
  ai: "AI",
  email: "Email",
  sms: "SMS",
  render: "Render",
};
const date = (value: string) =>
  new Date(value).toLocaleDateString("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const size = (value: number | undefined) => {
  if (value == null) return "Non disponibile";
  if (value === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    units.length - 1,
    Math.max(0, Math.floor(Math.log10(value) / 3)),
  );
  return `${(value / 1000 ** index).toLocaleString("it-IT", { maximumFractionDigits: 2 })} ${units[index]}`;
};
export function CompanyEconomicsTab({
  companyId,
  onNavigateToTab,
}: {
  companyId: string;
  onNavigateToTab?: (tab: string) => void;
}) {
  const now = useLedgerTime();
  const query = useCompanyEconomics();
  const data = query.data;
  const selected = data ? companyEconomics(data, companyId) : null;
  if (query.isLoading)
    return (
      <section className="company-economics">
        <p role="status">Caricamento dei dati economici…</p>
      </section>
    );
  if (query.isError || !data)
    return (
      <section className="company-economics economics-error" role="alert">
        <AlertCircle />
        <h2>Dati economici non disponibili</h2>
        <p>
          La rilevazione non è stata caricata. Costi e margine restano non
          disponibili.
        </p>
        <p>
          {query.error instanceof Error
            ? query.error.message
            : "Riprova tra qualche istante."}
        </p>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Riprova
        </Button>
      </section>
    );
  if (!selected)
    return (
      <section className="company-economics economics-error" role="alert">
        <h2>Azienda non presente nella rilevazione</h2>
        <p>
          Potrebbe essere stata creata dopo la verifica dei costi. Aggiorna la
          rilevazione per includerla nel riparto.
        </p>
      </section>
    );
  const stale = now - new Date(data.measured_at).getTime() > 86400000;
  const exportRows = () => {
    const url = URL.createObjectURL(
      new Blob([economicsCsv(data, companyId)], {
        type: "text/csv;charset=utf-8;",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `economia-${companyId}-${data.measured_at.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="company-economics">
      <header className="economics-heading">
        <div>
          <div className="economics-eyebrow">
            <ShieldCheck size={14} /> Controllo economico interno
          </div>
          <h2>Costi e margine</h2>
          <p>{selected.company.name}</p>
        </div>
        <Button
          variant="outline"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          <RefreshCw
            size={15}
            className={query.isFetching ? "animate-spin" : ""}
          />{" "}
          Aggiorna dati
        </Button>
      </header>
      <div className="economics-period">
        <span>
          <strong>Ciclo osservato</strong> {date(data.period_start)}{" "}
          <ArrowRight size={12} /> {date(data.period_end)}
        </span>
        <span className={stale ? "economics-stale" : ""}>
          Rilevazione del {date(data.measured_at)} ·{" "}
          {new Date(data.measured_at).toLocaleTimeString("it-IT", {
            timeZone: "Europe/Rome",
            hour: "2-digit",
            minute: "2-digit",
          })}
          {stale ? " · da aggiornare" : ""}
        </span>
      </div>
      <div className="economics-kpis">
        <article>
          <span className="economics-kpi-label">
            Canone effettivo attuale <Building2 size={17} />
          </span>
          <strong>
            {euro(selected.mrr)}
            <small>/mese</small>
          </strong>
          <p>
            {selected.mrr === 0
              ? "Accesso gratuito, prova o azienda non pagante"
              : (selected.company.plan_name ?? "Piano non disponibile")}
          </p>
        </article>
        <article>
          <span className="economics-kpi-label">
            Costi noti nel ciclo <Wallet size={17} />
          </span>
          <strong>{euro(selected.knownCost)}</strong>
          <p>
            Registrati {euro(selected.direct)} · ripartiti{" "}
            {euro(selected.shared)}
          </p>
        </article>
        <article className="economics-margin">
          <span className="economics-kpi-label">
            Margine provvisorio <Info size={17} />
          </span>
          <strong>{euro(selected.margin)}</strong>
          <p>
            <span className="economics-pill">Parziale</span> Costi futuri e non
            misurati esclusi
          </p>
        </article>
        <article>
          <span className="economics-kpi-label">
            File e backup attribuiti <Database size={17} />
          </span>
          <strong>{size(selected.storage?.bytes)}</strong>
          <p>
            {selected.storage
              ? `${selected.storage.files.toLocaleString("it-IT")} file · backup ${size(selected.storage.exports_bytes)}`
              : "Nessuna misura disponibile"}
          </p>
        </article>
      </div>
      <section className="economics-card">
        <header>
          <h3>Dettaglio dei costi</h3>
          <Button size="sm" variant="outline" onClick={exportRows}>
            <ArrowDownToLine size={14} /> Esporta CSV
          </Button>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left whitespace-nowrap tabular-nums">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {[
                  "Servizio",
                  "Operazioni",
                  "Stimate",
                  "Da verificare",
                  "Costo nel ciclo",
                ].map((h, i) => (
                  <th key={h} className={i ? "p-3 text-right" : "p-3"}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(Object.keys(labels) as CostKind[]).map((kind) => {
                const row = selected.rows.find((r) => r.kind === kind);
                const missing = Number(row?.missing_events ?? 0);
                const cost = Number(row?.recorded_eur ?? 0);
                return (
                  <tr key={kind} className="border-b">
                    <th className="p-3 font-medium">{labels[kind]}</th>
                    <td className="p-3 text-right">{row?.events ?? 0}</td>
                    <td className="p-3 text-right">
                      {row?.estimated_events ?? 0}
                    </td>
                    <td
                      className={
                        missing
                          ? "p-3 text-right text-amber-700 font-semibold"
                          : "p-3 text-right"
                      }
                    >
                      {missing}
                    </td>
                    <td className="p-3 text-right">
                      {missing && !cost ? "Non misurato" : euro(cost)}
                    </td>
                  </tr>
                );
              })}
              <tr>
                <th className="p-3 font-medium">Infrastruttura e domini</th>
                <td
                  colSpan={3}
                  className="p-3 text-right text-muted-foreground"
                >
                  1/{selected.denominator} dei costi comuni
                </td>
                <td className="p-3 text-right">{euro(selected.shared)}</td>
              </tr>
            </tbody>
            <tfoot className="bg-muted font-semibold">
              <tr>
                <td className="p-3" colSpan={4}>
                  Totale costi noti
                </td>
                <td className="p-3 text-right">{euro(selected.knownCost)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <details className="economics-method">
          <summary>Il margine è provvisorio</summary>
          <p>
            Dal canone mensile attuale sottraiamo i costi registrati finora e la
            quota comune. Il risultato esclude costi futuri e importi mancanti.
            Le ricariche dei wallet sono escluse dai ricavi.
          </p>
          <p>
            Infrastruttura e domini sono ripartiti in parti uguali fra tutti gli
            ambienti della rilevazione, inclusi quelli gratuiti e sospesi. Il
            cambio in euro è indicativo.
          </p>
        </details>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">
          {selected.missing} costi da verificare nell’azienda
        </span>
        {onNavigateToTab && (
          <Button variant="outline" onClick={() => onNavigateToTab("billing")}>
            Gestisci crediti e tariffe <ArrowRight size={15} />
          </Button>
        )}
      </div>
    </div>
  );
}
