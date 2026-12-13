import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  bilancio,
  scenarios,
  schemaFinOps,
  type Snapshot,
} from "@/lib/admin/finops";

const euros = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
const money = (c: number | null) =>
  c === null ? "N.d." : euros.format(c / 100);
const model = {
  periodi: [
    {
      mese: "2026-01",
      fonte: "Esempio da sostituire",
      natura: "stima",
      giorni: 31,
      budget: 100,
      utenti: 10,
      criterio: "Richieste del periodo",
      componenti: [
        { voce: "Compute", classe: "condiviso", euro: 20 },
        { voce: "Servizi", classe: "generale", euro: 4 },
      ],
      aziende: [{ id: "A", piano: "Base", ricavo: 50, diretto: 2, peso: 100 }],
    },
  ],
};
type Sort = "ms" | "chiamate" | "letture" | "temporanei" | "media";
export default function FinOpsPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot>({ periodi: [] });
  const [error, setError] = useState(false);
  const [index, setIndex] = useState(0);
  const [growth, setGrowth] = useState(0);
  const [target, setTarget] = useState(100);
  const [sort, setSort] = useState<Sort>("ms");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(20);
  const period = snapshot.periodi[index];
  const metrics = snapshot.misure;
  const report = useMemo(() => period && bilancio(period), [period]);
  const estimates =
    report &&
    scenarios(
      report.accounts.length,
      report.generale / 100,
      (report.totale - report.generale - report.residuo) / 100,
      growth,
      target,
    );
  const sorted = useMemo(
    () =>
      metrics?.query
        .map((q) => ({ ...q, media: q.ms / q.chiamate }))
        .sort((a, b) => b[sort] - a[sort]),
    [metrics, sort],
  );
  return (
    <section className="space-y-4 rounded-lg border bg-card p-4 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-semibold">Infrastruttura e margini</h2>
        <Link to="/admin/salute" className="underline">
          Stato dei servizi e processi programmati
        </Link>
      </div>
      <p>
        Importa un prospetto aggregato in euro oppure un campione tecnico. I
        file restano in memoria fino alla chiusura del pannello. Usa solo codici
        azienda anonimi. Escludi dai costi comuni gli importi già attribuiti.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a
          className="underline"
          download="modello-finops.json"
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(model, null, 2))
          }
        >
          Scarica il modello con dati di esempio
        </a>
        <label>
          Prospetto JSON (massimo 2 MB){" "}
          <input
            type="file"
            accept=".json"
            className="max-w-full"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              if (!file) return;
              e.currentTarget.value = "";
              try {
                if (file.size > 2_000_000) throw Error();
                const next = schemaFinOps.parse(JSON.parse(await file.text()));
                next.periodi
                  .sort((a, b) => b.mese.localeCompare(a.mese))
                  .forEach(bilancio);
                setSnapshot(next);
                setIndex(0);
                setError(false);
                setSearch("");
                setLimit(20);
              } catch {
                setError(true);
                setSnapshot({ periodi: [] });
              }
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert">
          File non valido. Controlla formato, dimensione, periodi e codici
          duplicati.
        </p>
      )}
      {metrics && (
        <div className="space-y-2">
          <h3 className="font-semibold">
            PostgreSQL · dal {new Date(metrics.dal).toLocaleString("it-IT")} al{" "}
            {new Date(metrics.al).toLocaleString("it-IT")}
          </h3>
          <p>
            Connessioni al rilevamento {metrics.connessioni}/{metrics.massimo} ·
            Attese per lock {metrics.attese} · CPU p95{" "}
            {metrics.cpuP95 === null ? "N.d." : metrics.cpuP95 + "%"} · RAM
            libera{" "}
            {metrics.ramLiberaMB === null
              ? "N.d."
              : metrics.ramLiberaMB + " MB"}
          </p>
          {(metrics.connessioni >= metrics.massimo * 0.8 ||
            metrics.attese > 0 ||
            (metrics.cpuP95 ?? 0) >= 80) && (
            <p role="status">
              Pressione elevata nel campione. Verifica i picchi prima di ridurre
              il piano.
            </p>
          )}
          <label>
            Ordina per{" "}
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="rounded border bg-background p-2"
            >
              <option value="ms">Tempo totale</option>
              <option value="media">Tempo medio</option>
              <option value="chiamate">Chiamate</option>
              <option value="letture">Blocchi letti</option>
              <option value="temporanei">Blocchi temporanei</option>
            </select>
          </label>
          <p>
            Tempi cumulativi delle query, incluse le attese. Non indicano la
            CPU. Per molte chiamate brevi controlla i refresh. Per medie alte
            verifica i piani in ambiente isolato.
          </p>
          <div className="overflow-auto max-h-80">
            <table className="w-full text-left tabular-nums">
              <thead>
                <tr>
                  {[
                    "Operazione",
                    "Chiamate",
                    "Totale s",
                    "Media ms",
                    "Letture",
                    "Temporanei",
                  ].map((x) => (
                    <th key={x} className="pr-3">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted?.map((q) => (
                  <tr key={q.id} className="border-t">
                    <td>
                      {q.modulo}
                      <small className="block text-muted-foreground">
                        {q.id}
                      </small>
                    </td>
                    <td>{q.chiamate}</td>
                    <td>{(q.ms / 1000).toFixed(1)}</td>
                    <td>{q.media.toFixed(2)}</td>
                    <td>{q.letture}</td>
                    <td>{q.temporanei}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {period && report && (
        <>
          <label>
            Periodo{" "}
            <select
              className="rounded border p-2 bg-background"
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {snapshot.periodi.map((p, i) => (
                <option key={p.mese} value={i}>
                  {p.mese}
                </option>
              ))}
            </select>
          </label>
          <p>
            {period.fonte} · {period.natura} · {period.giorni} giorni · Riparto
            per {period.criterio}
          </p>
          {report.avviso && (
            <p role="status" className="font-semibold">
              {report.avviso}
            </p>
          )}
          <dl className="grid gap-3 sm:grid-cols-3">
            {Object.entries({
              "Costo maturato": money(report.totale),
              Budget: money(
                period.budget === null ? null : period.budget * 100,
              ),
              "Proiezione lineare a fine mese": money(report.proiezione),
              "Proiezione annuale": money(report.proiezione * 12),
              "Costo medio per azienda": money(
                report.accounts.length
                  ? report.totale / report.accounts.length
                  : null,
              ),
              "Costo medio per utente": money(
                period.utenti ? report.totale / period.utenti : null,
              ),
              "Ricavi del periodo": money(report.ricavo),
              "Margine infrastrutturale": money(
                report.ricavo === null ? null : report.ricavo - report.totale,
              ),
              "Incidenza sui ricavi": report.ricavo
                ? ((100 * report.totale) / report.ricavo).toFixed(1) + "%"
                : "N.d.",
              "Spese generali": money(report.generale),
              "Non attribuito": money(report.residuo),
            }).map(([k, v]) => (
              <div key={k} className="rounded bg-muted p-3">
                <dt>{k}</dt>
                <dd className="text-lg font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          <p>
            {period.componenti
              .map((x) => x.voce + " (" + x.classe + ") " + money(x.euro * 100))
              .join(" · ")}
          </p>
          <h3 className="font-semibold">
            Margine per piano prima dei costi generali e non attribuiti
          </h3>
          {[...report.plans].map(([k, p]) => (
            <p key={k}>
              {k} · {p.aziende} aziende · costo {money(p.costo)} · margine{" "}
              {money(p.ricavo === null ? null : p.ricavo - p.costo)}
            </p>
          ))}
          <label>
            Cerca codice azienda{" "}
            <input
              className="rounded border bg-background p-2"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(20);
              }}
            />
          </label>
          <div className="overflow-auto">
            <table className="w-full text-left tabular-nums">
              <thead>
                <tr>
                  {[
                    "Azienda",
                    "Piano",
                    "Diretto",
                    "Allocato",
                    "Costo",
                    "Margine",
                  ].map((x) => (
                    <th key={x} className="pr-3">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.accounts
                  .filter((a) => a.id.includes(search))
                  .slice(0, limit)
                  .map((a) => (
                    <tr key={a.id} className="border-t">
                      <td>{a.id}</td>
                      <td>{a.piano}</td>
                      <td>{money(a.diretto * 100)}</td>
                      <td>{money(a.quota)}</td>
                      <td>{money(a.costo)}</td>
                      <td>{money(a.margine)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {report.accounts.filter((a) => a.id.includes(search)).length >
            limit && (
            <button className="underline" onClick={() => setLimit(limit + 20)}>
              Mostra altre 20 aziende
            </button>
          )}
          <details>
            <summary>Scenari di spesa nel periodo</summary>
            <p>
              Simulazione indicativa. Spese generali fisse e volume per azienda
              costante. Estremo alto con esponente 1,2 oltre il carico di
              partenza. Escluse le spese non attribuite. La capacità tecnica
              richiede prove di carico.
            </p>
            <label>
              Aziende{" "}
              <input
                className="border bg-background w-24"
                type="number"
                min={1}
                value={target}
                onChange={(e) => setTarget(Math.floor(Number(e.target.value)))}
              />
            </label>
            <label>
              {" "}
              Crescita del volume per azienda (%){" "}
              <input
                className="border bg-background w-20"
                type="number"
                min={0}
                max={1000}
                value={growth}
                onChange={(e) => setGrowth(Number(e.target.value))}
              />
            </label>
            {estimates.length === 0 ? (
              <p>Verifica il numero di aziende e la crescita.</p>
            ) : (
              estimates.map((x) => (
                <p key={x.n}>
                  {x.n} aziende · {euros.format(x.low)} – {euros.format(x.high)}
                </p>
              ))
            )}
          </details>
        </>
      )}
    </section>
  );
}
