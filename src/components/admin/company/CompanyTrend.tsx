import { useQuery } from "@tanstack/react-query";

import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useState } from "react";
import {
  record,
  trend,
  type History,
  type Series,
} from "@/lib/admin/diagnosi/storico";
import { day, sales, type Deal } from "@/lib/admin/diagnosi/indicatori";
import { formatCurrency } from "@/lib/formatters";

const recovery: Record<string, string> = {
  marketing:
    "Controlla la fonte dei nuovi contatti e completa le opportunità ancora senza provenienza.",
  staff:
    "Verifica le giornate ancora anomale e conferma le rettifiche con chi gestisce le presenze.",
  phases:
    "Conferma con il capocantiere le fasi concluse e verifica le prossime dipendenze.",
  orders:
    "Verifica le quantità ricevute e conferma le date delle consegne ancora aperte.",
  margin:
    "Controlla che ore e fatture siano registrate prima di confermare il recupero.",
  conversion:
    "Confronta le fonti delle trattative vinte e verifica se il miglioramento si mantiene.",
};
const rules = [
  [
    "marketing",
    "Marketing · senza fonte",
    5,
    "%",
    false,
    "Controlla i moduli e i parametri delle campagne. Ricostruisci la fonte delle opportunità chiuse prima di confrontare i canali.",
  ],
  [
    "margin",
    "Margine provvisorio",
    3,
    "%",
    true,
    "Confronta ore e materiali con il preventivo delle commesse sotto margine. Verifica gli extra da fatturare.",
  ],
  [
    "conversion",
    "Conversione CRM",
    5,
    "%",
    true,
    "Raggruppa le trattative perse per fonte e motivo. Richiama i preventivi ancora aperti senza risposta.",
  ],
  [
    "loss",
    "Commesse oltre budget",
    3,
    "%",
    false,
    "Controlla varianti, ore e materiali sulle commesse oltre il valore previsto.",
  ],
  [
    "coverage",
    "Copertura costi",
    5,
    "%",
    true,
    "Abbina i costi alle commesse prima di confrontare i margini.",
  ],
  [
    "credit",
    "Incassi scaduti",
    10000,
    "€",
    false,
    "Riconcilia i bonifici e verifica prima le rate scadute di importo maggiore.",
  ],
  [
    "debt",
    "Pagamenti scaduti",
    10000,
    "€",
    false,
    "Verifica i pagamenti già eseguiti e rivedi le date con i fornitori.",
  ],
  [
    "phases",
    "Cantieri · fasi in ritardo",
    1,
    "",
    false,
    "Individua le fasi che bloccano le successive. Concorda con il capocantiere una data di recupero.",
  ],
  [
    "orders",
    "Acquisti · consegne in ritardo",
    1,
    "",
    false,
    "Controlla i DDT e le quantità mancanti. Chiedi ai fornitori una data per i materiali che bloccano i lavori.",
  ],
  [
    "staff",
    "Personale · giornate anomale",
    1,
    "",
    false,
    "Confronta le timbrature con turni e permessi. Verifica le rettifiche prima di chiudere le presenze.",
  ],
  [
    "claims",
    "Reclami aperti",
    1,
    "",
    false,
    "Assegna i reclami senza risposta e verifica le scadenze.",
  ],
  [
    "costs",
    "Costi senza commessa",
    1,
    "",
    false,
    "Separa le spese generali dalle registrazioni da attribuire.",
  ],
] as const;
const fmt = (x: number | null, u: string) =>
  x == null
    ? "—"
    : u === "€"
      ? formatCurrency(x / 100)
      : x.toLocaleString("it-IT", { maximumFractionDigits: 1 }) + u;
const short = (d: string) => d.split("-").reverse().join("/");
export function CompanyTrend({
  storage,
  localHistory,
  focus,
  companyId,
  today,
  days,
  values,
  deals,
  stress,
}: {
  storage: string;
  localHistory?: History;
  focus?: string[];
  companyId: string;
  today: string;
  days: number;
  values: Series;
  deals?: Deal[];
  stress?: string;
}) {
  const [scenario, setScenario] = useState("real");
  const simulated = scenario !== "real";
  const enabled =
    !localHistory && import.meta.env.VITE_DIAGNOSI_BATCH === "true";
  const remote = useQuery({
    enabled,
    queryKey: ["diagnosi-batch", storage, today],
    retry: false,
    queryFn: async () => {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await (
        supabase.rpc as unknown as (
          name: string,
          p: Record<string, unknown>,
        ) => Promise<{ data: History; error: unknown }>
      )("admin_diagnosi_storico", { azienda_id: companyId, finestra: days });
      if (error || !data) throw Error("Storico non disponibile");
      return data;
    },
  });
  const serialized = JSON.stringify(values);
  const [history, setHistory] = useState<History>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (localHistory) return;
    const timer = window.setTimeout(() => {
      let next = record({}, today, JSON.parse(serialized));
      try {
        next = record(
          JSON.parse(localStorage.getItem(storage) || "{}"),
          today,
          JSON.parse(serialized),
        );
        localStorage.setItem(storage, JSON.stringify(next));
        setFailed(false);
      } catch {
        setFailed(true);
      }
      setHistory(next);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storage, today, serialized, localHistory]);
  const dates = Array.from({ length: 6 }, (_, i) => day(today, (i - 5) * 7));
  const sample: History = Object.fromEntries(
    dates.map((date, i) => {
      const k = scenario === "better" ? 5 - i : i;
      return [
        date,
        scenario === "gap" && i === 4
          ? {}
          : {
              margin: 40 - 5 * k,
              conversion: 70 - 6 * k,
              credit: 1000000 + 250000 * k,
              coverage: 90,
              loss: 4 + 4 * k,
            },
      ];
    }),
  );
  const visible = simulated
    ? sample
    : (localHistory ?? {
        ...history,
        ...remote.data,
        [today]: { ...remote.data?.[today], ...values },
      });
  const list = rules
    .filter(
      ([key]) =>
        (!focus || focus.includes(key)) && key in (visible[today] || {}),
    )
    .map(([key, name, threshold, unit, lower, action]) => {
      const points = dates
        .map((d) => visible[d]?.[key])
        .map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null));
      return {
        key,
        name,
        unit,
        action,
        points,
        ...trend(
          points,
          threshold,
          lower,
          unit === "%",
          key === "margin" ? -Infinity : 0,
        ),
      };
    })
    .sort((a, b) => (b.direction ?? -2) - (a.direction ?? -2));
  const periods =
    deals && !simulated
      ? Array.from({ length: 6 }, (_, i) => {
          const end = day(today, (i - 5) * days);
          const s = sales(deals, end, days);
          return { end, ...s.now, rate: s.rate };
        })
      : [];
  const worse = list.filter((r) => r.direction === 1);
  return (
    <details
      open={localHistory ? true : undefined}
      className="border-t text-xs"
    >
      <summary className="cursor-pointer px-3 py-3 font-semibold text-primary">
        Storico e previsioni ·{" "}
        {simulated
          ? scenario === "gap"
            ? "Simulazione · confronto sospeso"
            : "Simulazione · " + worse.length + " peggioramenti"
          : failed
            ? "Memoria locale non disponibile"
            : worse.length
              ? worse.length === 1
                ? "1 segnale in peggioramento"
                : worse.length + " segnali in peggioramento"
              : list.some((r) => r.direction !== null)
                ? "Nessun peggioramento rilevato sui dati confrontabili"
                : "In attesa del confronto settimanale"}
      </summary>
      <div className="space-y-3 px-3 pb-3">
        {!localHistory &&
          import.meta.env.DEV &&
          companyId === "d2000000-0000-4000-a000-000000000002" && (
            <label className="flex items-center gap-2">
              Sei settimane
              <UniformSelect
                aria-label="Scenario settimanale"
                className="h-8 rounded-md border px-2"
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
              >
                <option value="real">
                  {localHistory ? "Rilevazioni PostgreSQL" : "Dati aziendali"}
                </option>
                <option value="bad">Simula peggioramento</option>
                <option value="better">Simula recupero</option>
                <option value="gap">Simula settimana mancante</option>
              </UniformSelect>
            </label>
          )}
        {simulated && (
          <p className="bg-amber-50 p-2 text-amber-950">
            Dati sintetici · nessun salvataggio nello storico.{" "}
            {scenario === "gap"
              ? "Confronto e stima sospesi per la settimana mancante."
              : ""}
          </p>
        )}
        {stress && !simulated && (
          <p className="rounded-md bg-amber-50 p-2 text-amber-950">{stress}</p>
        )}
        {localHistory &&
          list
            .filter((r) => r.direction === -1 && r.key in recovery)
            .map((r) => (
              <p
                key={r.key}
                className="rounded-md bg-emerald-50 p-2 text-emerald-900"
              >
                <b>
                  {r.name} in recupero · {fmt(r.points[4], r.unit)} →{" "}
                  {fmt(r.points[5], r.unit)}.{" "}
                </b>
                {recovery[r.key]}
              </p>
            ))}
        {worse.map((r) => (
          <p key={r.key} className="rounded-md bg-amber-50 p-2 text-amber-950">
            <b>
              {r.name} · {fmt(r.points[4], r.unit)} → {fmt(r.points[5], r.unit)}
              .{" "}
            </b>
            {r.action}
          </p>
        ))}
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left tabular-nums [&_td]:p-2 [&_th]:p-2">
            <thead className="bg-muted">
              <tr>
                <th>Indicatore</th>
                {dates.map((d) => (
                  <th key={d}>{short(d)}</th>
                ))}
                <th>Tendenza</th>
                <th>Stima a 7 giorni</th>
                <th>Errore medio / invariato</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.map((r) => (
                <tr key={r.key}>
                  <th>{r.name}</th>
                  {r.points.map((v, i) => (
                    <td key={dates[i]}>{fmt(v, r.unit)}</td>
                  ))}
                  <td
                    className={
                      r.direction === 1
                        ? "text-red-700"
                        : r.direction === -1
                          ? "text-emerald-700"
                          : ""
                    }
                  >
                    {r.direction == null
                      ? "—"
                      : r.direction === 1
                        ? "Peggiora"
                        : r.direction === -1
                          ? "Migliora"
                          : "Stabile"}
                  </td>
                  <td>{fmt(r.estimate, r.unit)}</td>
                  <td>
                    {fmt(r.error, r.unit)} / {fmt(r.baseline, r.unit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="leading-5 text-muted-foreground">
          {!simulated &&
            (localHistory
              ? "Storico PostgreSQL locale · dati sintetici. "
              : enabled
                ? remote.isError
                  ? "Storico automatico non disponibile. "
                  : remote.data?.[today]
                    ? "Rilevazione giornaliera presente. "
                    : "In attesa della rilevazione giornaliera. "
                : "Raccolta automatica non attivata su questo database. Rilevazioni locali all’apertura. ")}{" "}
          Soglie settimanali di prova · 5 punti per conversione, marketing e
          copertura, 3 per margine e commesse oltre budget, 100 € per arretrati,
          1 per conteggi. Stima sperimentale basata sulle ultime tre settimane,
          visibile solo con sei letture consecutive e un errore medio inferiore
          al valore invariato nelle ultime tre verifiche. Il trattino indica
          dati insufficienti o stima sospesa.
        </p>
        {periods.length > 0 && (
          <>
            <h4 className="font-semibold">
              Storico CRM ricostruito · periodi di {days} giorni per data di
              chiusura
            </h4>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
              {periods.map((p) => (
                <div key={p.end} className="rounded-md border p-2">
                  <div className="text-muted-foreground">
                    Fino al {short(p.end)}
                  </div>
                  <strong>{fmt(p.rate, "%")}</strong> · {p.won}/{p.total} vinte
                </div>
              ))}
            </div>
            <p>
              Con meno di 20 chiusure per periodo la tendenza commerciale resta
              sospesa.
            </p>
          </>
        )}
      </div>
    </details>
  );
}
