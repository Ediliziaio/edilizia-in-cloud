import { useMemo, useState } from "react";
import { ArrowDownToLine, RefreshCw, Search } from "lucide-react";
import { AvvisoScheda } from "./AvvisoScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda, type ColonnaScheda } from "./Riquadro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompanyDatabaseFootprint } from "@/hooks/useCompanyDatabaseFootprint";
import { bytesLabel, consumptionCsv, consumptionRanking, consumptionShareLabel, footprintCoverage, type ConsumptionMetric } from "@/lib/companyConsumption";
import { BarraElenco, VisteElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { euro, type EconomicsReport } from "@/lib/companyEconomics";
const metrics: { id: ConsumptionMetric; nome: string; quality: string; titolo: string; spiega: string }[] = [
  {
    id: "cost", nome: "Costi registrati", quality: "Dei costi registrati in elenco",
    titolo: "Costi diretti, con stime segnalate",
    spiega: "Ordine per importi nei registri, incluse le stime segnalate. Quota comune mostrata a parte: non è consumo misurato. Costi non rilevati esclusi, non considerati gratuiti.",
  },
  {
    id: "files", nome: "File e backup", quality: "Dei file attribuiti in elenco. Traffico download non misurato",
    titolo: "Spazio file misurato, backup inclusi",
    spiega: "Somma delle dimensioni nei metadati dei file attribuiti all’azienda. È spazio occupato, non traffico di download né costo di Storage fatturato.",
  },
  {
    id: "database", nome: "Spazio DB stimato", quality: "Nelle tabelle rilevate, aziende in elenco",
    titolo: "Spazio database attribuito per proporzione",
    spiega: "Per ogni tabella: dimensione fisica, inclusi indici, moltiplicata per la quota di record dell’azienda. È una stima: le righe possono avere dimensioni diverse. Non modifica la ripartizione dei costi.",
  },
  {
    id: "records", nome: "Record DB", quality: "Nelle tabelle rilevate, aziende in elenco",
    titolo: "Record contati nelle tabelle analizzate",
    spiega: "Numero reale di righe con company_id nelle tabelle rilevate, alla data indicata. Non è il numero di query né una misura di CPU.",
  },
];
const number = (v: number | null) =>
  v === null ? "Non disponibile" : v.toLocaleString("it-IT");
const timestamp = (v: string) =>
  new Date(v).toLocaleString("it-IT", {
    timeZone: "Europe/Rome",
    dateStyle: "short",
    timeStyle: "short",
  });
export function CompanyConsumptionRanking({
  data,
  companyId,
}: {
  data: EconomicsReport;
  companyId: string;
}) {
  const [metric, setMetric] = useState<ConsumptionMetric>("cost");
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const dbMode = metric === "database" || metric === "records";
  const database = useCompanyDatabaseFootprint(dbMode);
  const ranked = useMemo(
    () => consumptionRanking(data, database.data, metric),
    [data, database.data, metric],
  );
  const filtered = ranked.filter((r) =>
    r.company.name
      .toLocaleLowerCase("it")
      .includes(search.trim().toLocaleLowerCase("it")),
  );
  const visible = showAll || search.trim() ? filtered : filtered.slice(0, 8);
  const descriptor = metrics.find((m) => m.id === metric)!;
  const coverage = database.data
    ? footprintCoverage(
        database.data,
        data.companies.map((c) => c.id),
      )
    : null;
  const unassignedFiles = data.storage
    .filter(
      (s) =>
        !s.company_id || !data.companies.some((c) => c.id === s.company_id),
    )
    .reduce((s, r) => s + r.bytes, 0);
  const formatValue = (value: number | null) =>
    metric === "cost"
      ? euro(value)
      : metric === "records"
        ? number(value)
        : bytesLabel(value);
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([consumptionCsv(data, database.data, metric)], {
        type: "text/csv;charset=utf-8;",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `classifica-consumi-${metric}-${data.measured_at.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  type Riga = (typeof ranked)[number];
  const canone = (r: Riga) =>
    !r.company.plan_name ? "Ambiente interno / piano assente" : r.mrr === null ? "Canone non disponibile" : r.mrr === 0 ? "Non pagante" : "Canone attivo";
  const qualita = (r: Riga) =>
    metric === "cost"
      ? r.value === null ? "Costi non misurati" : r.estimated ? `Include stime per ${r.estimated} ${r.estimated === 1 ? "operazione" : "operazioni"}` : "Nessuna stima segnalata"
      : r.value === null ? "Nessuna misura" : metric === "database" ? "Stimato" : "Misurato";
  const mancanti = (r: Riga) => (r.missing ? `${r.missing} ${r.missing === 1 ? "costo non misurato" : "costi non misurati"}` : "—");
  /** Da dove viene il numero: le tabelle, i file o i registri dell'azienda. */
  const origine = (r: Riga) => {
    if (dbMode)
      return r.tables.filter((t) => t.records > 0).sort((a, b) => b.records - a.records)
        .map((t) => `${t.name}: ${number(t.records)} record, ${bytesLabel(t.estimatedBytes)} stimati`).join(" · ") || "—";
    if (metric === "files")
      return r.storage ? `${number(r.storage.files)} file, di cui backup ${bytesLabel(r.storage.exports_bytes)}` : "Nessuna misura attribuita";
    return r.rows.map((c) =>
      `${c.kind.toUpperCase()} ${euro(c.recorded_eur)} (${c.events} operazioni${c.estimated_events ? `, ${c.estimated_events} con costo stimato` : ""}${c.missing_events ? `, ${c.missing_events} costi mancanti` : ""})`,
    ).join(" · ") || "Nessuna attività nei registri collegati";
  };
  const colonne: ColonnaScheda<Riga>[] = [
    { nome: "Pos.", cella: (r) => r.rank ?? "—", destra: true },
    { nome: "Azienda", cella: (r) => r.company.name, classe: "max-w-[14rem] truncate font-medium", title: (r) => r.company.name },
    { nome: "Canone", cella: canone, title: canone, soloComputer: true, classe: "max-w-[7rem] truncate text-muted-foreground" },
    { nome: descriptor.nome, cella: (r) => formatValue(r.value), destra: true, classe: "font-medium" },
    { nome: "Quota", cella: (r) => consumptionShareLabel(r.share), destra: true, title: () => descriptor.quality },
    { nome: "Qualità", cella: qualita, title: qualita, classe: "max-w-[9rem] truncate text-muted-foreground 2xl:max-w-none" },
    ...(metric === "cost" ? [
      { nome: "Da verificare", cella: mancanti, title: mancanti, classe: "max-w-[8rem] truncate xl:max-w-none" } satisfies ColonnaScheda<Riga>,
      { nome: "Quota comune", cella: (r) => euro(r.shared), destra: true, soloComputer: true, title: (r) => `Riparto uniforme 1/${r.denominator}, stimato ed escluso dalla quota` } satisfies ColonnaScheda<Riga>,
      { nome: "Totale con quota", cella: (r) => euro(r.knownCost), destra: true, soloComputer: true } satisfies ColonnaScheda<Riga>,
    ] : []),
    { nome: "Da dove", cella: origine, title: origine, soloComputer: true, classe: "max-w-[7rem] truncate text-muted-foreground" },
  ];

  return (
    <section id="classifica-consumi" aria-label="Classifica dei consumi" className="space-y-3">
      <BarraElenco label="Filtri classifica" destra={<>
        <VisteElenco label="Indicatore della classifica" valore={metric} onCambia={(m) => { setMetric(m); setShowAll(false); }} viste={metrics} className="max-sm:w-full max-sm:overflow-x-auto" />
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={download}><ArrowDownToLine />Esporta</Button>
      </>}>
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca azienda nella classifica consumi" placeholder="Cerca nella classifica…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <span className="text-xs text-muted-foreground" title="Posizioni e quote sull’elenco completo">{filtered.length} di {data.companies.length} aziende</span>
      </BarraElenco>

      <Riquadro
        titolo="Classifica dei consumi"
        nota={dbMode
          ? `Database: ${database.data ? timestamp(database.data.measured_at) : "rilevazione non disponibile"}`
          : metric === "files"
            ? `File: ${timestamp(data.storage_measured_at ?? data.measured_at)}`
            : `Costi: ${timestamp(data.measured_at)} · dal ${timestamp(data.period_start)}`}
        destra={dbMode && (
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={database.isFetching} onClick={() => void database.refetch()}>
            <RefreshCw className={cn(database.isFetching && "animate-spin")} />{database.isFetching ? "Rilevazione…" : "Rileva database"}
          </Button>
        )}
      >
        <div className="space-y-0.5 border-b px-3 py-1.5 text-xs text-muted-foreground">
          <p><strong>{descriptor.titolo}</strong> — {descriptor.spiega}</p>
          <p><strong>Tempi SQL e CPU per azienda: non disponibili.</strong> Con questi dati non si può stabilire chi rallenta il database.</p>
          {dbMode && coverage && database.data && <>
            <p>
              <strong>Copertura: {database.data.tables.length} di {database.data.eligible_tables} tabelle con azienda</strong>
              {" — "}{bytesLabel(coverage.coveredBytes)} di tabelle analizzate · {coverage.databasePercent?.toLocaleString("it-IT", { maximumFractionDigits: 1 }) ?? "—"}% del database complessivo. Fuori dal confronto: altre tabelle, dati condivisi e spazio di sistema.
            </p>
            <p>
              Non attribuiti o fuori elenco: {number(coverage.unassignedRecords)} record · {bytesLabel(coverage.unassignedBytes)} stimati. Non vengono distribuiti ai clienti.
            </p>
          </>}
          {metric === "files" && <p>Non attribuiti o fuori elenco: {bytesLabel(unassignedFiles)} di file, esclusi dalle quote della classifica.</p>}
        </div>

        {dbMode && database.isLoading ? <SchedaInAttesa /> : dbMode && (database.isError || !database.data || !database.data.tables.length) ? (
          <AvvisoScheda tono="errore" className="m-3">
            <strong>Classifica database non disponibile.</strong>{" "}
            {database.error instanceof Error ? database.error.message : "Manca una rilevazione valida delle tabelle. Nessun valore viene sostituito con zero."}
          </AvvisoScheda>
        ) : !visible.length ? (
          <p className="p-3 text-sm text-muted-foreground">Nessuna azienda corrisponde alla ricerca.</p>
        ) : (
          <>
            <TabellaScheda
              nome={`Classifica consumi: ${descriptor.nome}`}
              righe={visible}
              chiave={(r) => r.company.id}
              evidenzia={(r) => r.company.id === companyId}
              colonne={colonne}
              telefono={(r) => (
                <>
                  <p className="flex justify-between gap-2 font-medium"><span className="min-w-0 truncate">{r.rank ?? "—"}. {r.company.name}</span><span className="shrink-0 tabular-nums">{formatValue(r.value)} · {consumptionShareLabel(r.share)}</span></p>
                  <p className="text-xs text-muted-foreground">{[canone(r), qualita(r), metric === "cost" && r.missing && mancanti(r), metric === "cost" && `quota comune ${euro(r.shared)}`, metric === "cost" && `totale ${euro(r.knownCost)}`].filter(Boolean).join(" · ")}</p>
                  <p className="text-xs text-muted-foreground">{origine(r)}</p>
                </>
              )}
            />
            {!search.trim() && filtered.length > 8 && (
              <div className="border-t p-2 text-center">
                <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "Mostra le prime 8" : `Mostra tutte le ${filtered.length} aziende`}
                </Button>
              </div>
            )}
          </>
        )}

        <details className="border-t px-3 py-2 text-xs text-muted-foreground [&_p]:mt-1.5">
          <summary className="cursor-pointer font-medium text-foreground">Fonti, copertura e significato della classifica</summary>
          <p>
            Le quote e le posizioni sono calcolate sulle {data.companies.length} aziende e ambienti della rilevazione economica, inclusi gratuiti e
            sospesi; la ricerca non cambia il denominatore. Valori uguali hanno la stessa posizione. L’esportazione include tutte le aziende, anche se
            l’elenco è filtrato.
          </p>
          <p>
            Costi riferiti al ciclo; file e record sono fotografie dello spazio e dei dati esistenti, non consumi del solo ciclo. I tre orari di
            rilevazione possono differire. Le stime di spazio database non vengono convertite in addebiti né sommate ai costi.
          </p>
          {database.data && (
            <>
              <p>
                Tabelle con company_id UUID analizzate, selezionate tra le 12 più grandi per dimensione fisica. Misura database:{" "}
                {timestamp(database.data.measured_at)}. I conteggi includono tutte le righe presenti, anche archiviate.
              </p>
              {database.data.tables.map((t) => (
                <p key={t.name}>{t.name} · {bytesLabel(t.total_bytes)} misurati · {number(t.companies.reduce((s, c) => s + c.records, 0))} record contati</p>
              ))}
            </>
          )}
          <p>
            Per attribuire rallentamenti servono tempi delle richieste correlati all’azienda e una misura sul database. La sola durata di una chiamata
            AI o di una pagina non misura il tempo SQL.
          </p>
        </details>
      </Riquadro>
    </section>
  );
}
