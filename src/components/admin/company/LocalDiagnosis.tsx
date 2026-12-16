import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CompanyTrend } from "./CompanyTrend";
import type { History } from "@/lib/admin/diagnosi/storico";
import { day } from "@/lib/admin/diagnosi/indicatori";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
export function LocalDiagnosis() {
  const [operations, setOperations] = useState(true);
  const [scenario, setScenario] = useState("real");
  const [days, setDays] = useState(365);
  const q = useQuery({
    queryKey: ["demo-diagnosi-postgres"],
    refetchInterval: 15000,
    retry: false,
    queryFn: async () => {
      const response = await fetch("/__diagnosi_demo", {
        headers: { "X-Diagnosi": "demo" },
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      const data = (await response.json()) as {
        today: string;
        checked: string;
        scenarios?: Record<string, Record<number, History>>;
        windows: Record<number, History>;
      };
      if (!data.windows || !data.today) throw Error();
      return data;
    },
  });
  const source = q.data;
  const history =
    scenario === "real"
      ? source?.windows[days]
      : source?.scenarios?.[scenario]?.[days];
  const last = Object.keys(history ?? {})
    .sort()
    .at(-1);
  const cash = (x: number | null | undefined) =>
    x == null ? "—" : formatCurrency(x / 100);
  const operational = operations && scenario !== "real";
  const metrics = operational
    ? [
        ["marketing", "Marketing · chiuse senza fonte"],
        ["staff", "Personale · giornate anomale"],
        ["phases", "Cantieri · fasi in ritardo"],
        ["orders", "Acquisti · consegne in ritardo"],
      ]
    : [
        ["conversion", "Vendite · opportunità vinte"],
        ["margin", "Margine provvisorio"],
        ["credit", "Incassi scaduti"],
      ];
  const fmt = (key: string, v: number | null | undefined) =>
    v == null
      ? "—"
      : key === "credit"
        ? cash(v)
        : v.toLocaleString("it-IT", { maximumFractionDigits: 1 }) +
          (operational && key !== "marketing" ? "" : "%");
  return (
    <section
      aria-label="Diagnosi locale"
      className="rounded-xl border bg-card text-card-foreground shadow-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="text-base font-semibold">
            Diagnosi aziendale · PostgreSQL locale
          </h2>
          <p className="text-xs text-muted-foreground">
            Demo Azienda 2 · Dati sintetici · Lettura ogni 15 secondi
          </p>
        </div>
        <div className="flex items-center gap-1">
          {[30, 90, 365].map((n) => (
            <Button
              key={n}
              size="sm"
              aria-pressed={days === n}
              variant={n === days ? "default" : "ghost"}
              onClick={() => setDays(n)}
            >
              {n} g
            </Button>
          ))}
          <Button
            variant="outline"
            size="sm"
            disabled={q.isFetching}
            onClick={() => void q.refetch()}
          >
            Aggiorna
          </Button>
        </div>
      </header>
      {source?.scenarios && (
        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-2 text-xs">
          <b>Sei settimane</b>
          {[
            ["real", "Storico locale"],
            ["bad", "Peggioramento"],
            ["better", "Recupero"],
          ].map(([id, title]) => (
            <Button
              key={id}
              size="sm"
              aria-pressed={scenario === id}
              variant={scenario === id ? "default" : "outline"}
              onClick={() => setScenario(id)}
            >
              {title}
            </Button>
          ))}
          {scenario !== "real" && (
            <span className="text-amber-900">
              Simulazione isolata · 20 opportunità e 10 commesse nuove a
              settimana
            </span>
          )}
        </div>
      )}
      {scenario !== "real" && (
        <div className="flex flex-wrap gap-2 px-4 pb-2">
          <Button
            size="sm"
            variant={operations ? "default" : "outline"}
            aria-pressed={operations}
            onClick={() => setOperations(true)}
          >
            Marketing, personale, cantieri e acquisti
          </Button>
          <Button
            size="sm"
            variant={!operations ? "default" : "outline"}
            aria-pressed={!operations}
            onClick={() => setOperations(false)}
          >
            Vendite, margini e incassi
          </Button>
        </div>
      )}
      {q.isError ? (
        <p role="alert" className="p-4">
          Database locale non raggiungibile. Verifica il contenitore e riprova.
        </p>
      ) : !source ? (
        <p className="p-4">Lettura in corso…</p>
      ) : !history || !last ? (
        <p className="p-4">Nessuna rilevazione nel periodo.</p>
      ) : (
        <>
          <div
            className={
              "grid gap-3 border-t bg-slate-50 p-4 text-xs text-slate-600 " +
              (operational ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3")
            }
          >
            {metrics.map(([key, title]) => {
              const cur = history[last]?.[key],
                prev = history[day(last, -7)]?.[key];
              const delta = cur != null && prev != null ? cur - prev : null;
              return (
                <div key={key}>
                  {title}
                  <strong className="block text-lg text-slate-900">
                    {fmt(key, cur)}
                  </strong>
                  {delta == null ? (
                    "Dati insufficienti"
                  ) : (
                    <span
                      className={
                        delta === 0
                          ? ""
                          : (
                                operational || key === "credit"
                                  ? delta > 0
                                  : delta < 0
                              )
                            ? "text-red-700"
                            : "text-emerald-700"
                      }
                    >
                      {delta > 0 ? "+" : ""}
                      {key === "credit"
                        ? cash(delta)
                        : delta.toLocaleString("it-IT", {
                            maximumFractionDigits: 1,
                          }) +
                          (operational && key !== "marketing"
                            ? ""
                            : " punti")}{" "}
                      in 7 giorni
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <p className="px-4 py-2 text-xs text-muted-foreground">
            {Object.keys(history).length} giornate registrate · Ultima lettura{" "}
            {new Date(source.checked).toLocaleTimeString("it-IT", {
              timeZone: "Europe/Rome",
            })}{" "}
            ·{" "}
            {last === source.today
              ? "Rilevazione di oggi presente"
              : "In attesa della rilevazione di oggi"}
          </p>
          <CompanyTrend
            key={scenario + days}
            focus={
              scenario === "real" ? undefined : metrics.map(([key]) => key)
            }
            storage="demo-pg"
            localHistory={history}
            companyId="d2000000-0000-4000-a000-000000000002"
            days={days}
            today={last}
            values={history[last]}
          />
        </>
      )}
    </section>
  );
}
