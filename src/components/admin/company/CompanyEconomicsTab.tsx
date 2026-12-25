import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState } from "react";
import { ArrowDownToLine, ExternalLink, Search, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompanyEconomics } from "@/hooks/useCompanyEconomics";
import { companyEconomics, economicsCsv, euro, providerPeriodCost, type CostKind } from "@/lib/companyEconomics";
import { CompanyConsumptionRanking } from "./CompanyConsumptionRanking";
import { AvvisoScheda } from "./AvvisoScheda";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { ElencoDati, Riquadro, SchedaInAttesa, TabellaScheda, type ColonnaScheda } from "./Riquadro";
const labels: Record<CostKind, string> = {
  ai: "AI · registro principale",
  email: "Email",
  sms: "SMS",
  render: "Render · registro principale",
};
const brevi: Record<CostKind, string> = { ai: "AI", email: "Email", sms: "SMS", render: "Render" };
const date = (value: string) =>
  new Date(value).toLocaleDateString("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const usd = (value: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "USD" }).format(
    value,
  );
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
  const query = useCompanyEconomics();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("cost");
  const data = query.data;
  const selected = data ? companyEconomics(data, companyId) : null;
  const rows = useMemo(
    () =>
      data?.companies
        .map((c) => companyEconomics(data, c.id)!)
        .filter((r) =>
          r.company.name
            .toLocaleLowerCase()
            .includes(search.toLocaleLowerCase()),
        )
        .sort((a, b) =>
          sort === "name"
            ? a.company.name.localeCompare(b.company.name, "it")
            : sort === "margin"
              ? (a.margin ?? Infinity) - (b.margin ?? Infinity)
              : (b.knownCost ?? -Infinity) - (a.knownCost ?? -Infinity),
        ) ?? [],
    [data, search, sort],
  );
  const [adesso] = useState(() => Date.now());
  if (query.isLoading) return <SchedaInAttesa />;
  if (query.isError || !data)
    return (
      <AvvisoScheda tono="errore" azione={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void query.refetch()}>Riprova</Button>}>
        <strong>Dati economici non disponibili.</strong> La rilevazione non è stata caricata. Costi e margine restano non disponibili.{" "}
        {query.error instanceof Error ? query.error.message : "Riprova tra qualche istante."}
      </AvvisoScheda>
    );
  if (!selected)
    return (
      <AvvisoScheda tono="errore">
        <strong>Azienda non presente nella rilevazione.</strong> Potrebbe essere stata creata dopo la verifica dei costi. Aggiorna la
        rilevazione per includerla nel riparto.
      </AvvisoScheda>
    );
  const unassigned = data.costs.filter(
    (c) =>
      c.company_id === null ||
      !data.companies.some((row) => row.id === c.company_id),
  );
  const unassignedEvents = unassigned.reduce(
    (sum, c) => sum + Number(c.events),
    0,
  );
  const unassignedEur = unassigned.reduce(
    (sum, c) => sum + Number(c.recorded_eur),
    0,
  );
  const unassignedStorage = data.storage
    .filter(
      (s) =>
        s.company_id === null ||
        !data.companies.some((c) => c.id === s.company_id),
    )
    .reduce((sum, s) => sum + Number(s.bytes), 0);
  const stale = adesso - new Date(data.measured_at).getTime() > 86400000;
  const exportRows = () => {
    const url = URL.createObjectURL(
      new Blob([economicsCsv(data)], { type: "text/csv;charset=utf-8;" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `economia-aziende-${data.measured_at.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  type Fornitore = (typeof data.providers)[number];
  type Riga = (typeof rows)[number];
  const breve = (d: string) => new Date(d).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "2-digit" });
  const originale = (p: Fornitore) => (p.currency === "USD" ? usd(p.current_amount) : euro(p.current_amount));
  const cadenza = (p: Fornitore) => (p.kind === "annual" ? "Annuale" : p.kind === "free" ? "Piano gratuito verificato" : "Ciclo in corso");
  const periodo = (p: Fornitore) => (p.kind === "free" ? "—" : `${breve(p.period_start)} – ${breve(p.period_end)}`);
  const ultima = (p: Fornitore) =>
    p.last_invoice_amount === null ? "—" : `${usd(p.last_invoice_amount)}${p.last_invoice_date ? ` · ${breve(p.last_invoice_date)}` : ""}`;
  const cambio = (p: Fornitore) =>
    p.eur_per_unit == null ? "—" : `${p.eur_per_unit.toLocaleString("it-IT", { maximumFractionDigits: 6 })}${p.fx_date ? ` · ${date(p.fx_date)}` : ""}`;
  const fonte = (p: Fornitore) => (
    <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-orange-700 hover:underline dark:text-orange-300">Apri fonte<ExternalLink className="h-3 w-3" /></a>
  );
  const costo = (r: Riga, kind: CostKind) => r.rows.find((c) => c.kind === kind);
  const operazioni = (r: Riga, kind: CostKind) => {
    const c = costo(r, kind);
    return c ? `${c.events} operazioni${c.missing_events ? " · importi mancanti" : ""}` : "Nessuna attività nel registro";
  };
  const canone = (r: Riga) => (r.mrr === null ? "Canone non disponibile" : r.mrr === 0 ? "Non pagante" : euro(r.mrr));

  return (
    <div className="space-y-3">
      <NumeriPagina titolo="Costi e margine" icona={Wallet} numeri={[
        { nome: "Canone / mese", valore: euro(selected.mrr), spiega: selected.mrr === 0 ? "Accesso gratuito, prova o azienda non pagante" : (selected.company.plan_name ?? "Piano non disponibile") },
        { nome: "Costi registrati", valore: euro(selected.direct) },
        { nome: "Quota comune", valore: euro(selected.shared), spiega: `1/${selected.denominator} dei costi comuni osservati` },
        { nome: "Costi noti nel ciclo", valore: euro(selected.knownCost) },
        { nome: "Margine parziale", valore: euro(selected.margin), tono: (selected.margin ?? 0) < 0 ? "critico" : "neutro", spiega: "Costi futuri e non misurati esclusi" },
        { nome: "File e backup", valore: size(selected.storage?.bytes), spiega: selected.storage ? `${selected.storage.files.toLocaleString("it-IT")} file · backup ${size(selected.storage.exports_bytes)}` : "Nessuna misura disponibile" },
      ]} destra={
        <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => void query.refetch()} disabled={query.isFetching} title="Aggiorna dati" aria-label="Aggiorna dati">
          <RefreshCw className={cn("h-3.5 w-3.5", query.isFetching && "animate-spin")} />
        </Button>
      } />
      <AvvisoScheda className="text-xs">
        <strong>Il margine è provvisorio</strong>: canone mensile attuale meno costi registrati finora nel ciclo e quota comune. Non rappresenta incassi o
        utile consuntivo. Email a costo zero non verificato, WhatsApp, telefonia, firme, commissioni di pagamento e render verticali richiedono
        riconciliazione. Le ricariche dei wallet non vengono sommate ai ricavi.{" "}
        <span className="text-muted-foreground">
          Ciclo osservato {date(data.period_start)} – {date(data.period_end)} ·{" "}
          <span className={cn(stale && "font-medium text-orange-700 dark:text-orange-300")}>
            Rilevazione del {date(data.measured_at)}, {new Date(data.measured_at).toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" })}{stale && " · da aggiornare"}
          </span>
        </span>
      </AvvisoScheda>

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Riquadro titolo="Da cosa deriva il costo" nota={selected.company.name}>
          <ElencoDati className="px-3 py-1" dati={[
            ...(Object.keys(labels) as CostKind[]).map((kind) => {
              const row = selected.rows.find((r) => r.kind === kind);
              const missing = Number(row?.missing_events ?? 0);
              return [
                <span key="n">
                  {labels[kind]}{" "}
                  <span className="text-xs">
                    {row ? `${row.events} operazioni${row.estimated_events ? ` · ${row.estimated_events} con costo stimato` : ""}` : "nessuna attività"}
                    {missing ? ` · ${missing} non verificati` : ""}
                  </span>
                </span>,
                <span key="v" className="tabular-nums">
                  {!row || Number(row.recorded_eur) > 0 || !missing ? euro(Number(row?.recorded_eur ?? 0)) : <span>Non misurato</span>}
                  {missing > 0 && <span className="ml-1.5 text-xs font-normal text-orange-700 dark:text-orange-300">Da riconciliare</span>}
                  {!missing && !!row?.estimated_events && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Include stime</span>}
                </span>,
              ] as const;
            }),
            [
              <span key="q">Quota infrastruttura e domini <span className="text-xs"><span>1/{selected.denominator}</span> dei costi comuni</span></span>,
              <span key="v" className="tabular-nums">{euro(selected.shared)} <span className="text-xs font-normal text-muted-foreground">cambio indicativo</span></span>,
            ],
          ]} />
          <details className="border-t px-3 py-2 text-xs text-muted-foreground [&_p]:mt-1.5">
            <summary className="cursor-pointer font-medium text-foreground">Come vengono calcolati i valori</summary>
            <p>
              I costi comuni sono divisi uniformemente tra le {selected.denominator} aziende e ambienti presenti alla data della rilevazione, inclusi
              omaggi e sospesi. È un criterio di riparto, non una misura del carico del database.
            </p>
            <p>
              I domini annuali sono ripartiti sui giorni trascorsi nel ciclo. Il Pro Supabase include una quota anticipata: il costo osservato è
              quanto indicato dal pannello, non un rateo contabile.
            </p>
            <p>
              I costi AI provengono dal registro principale. Il registro secondario ({data.legacy_ai.events} eventi, {euro(data.legacy_ai.recorded_eur)})
              è escluso dalla somma per evitare duplicazioni. I render includono solo il costo API; il loro storage rientra già nell’infrastruttura.
            </p>
            <p>
              Le conversioni USD sono indicative, al cambio di riferimento riportato nelle fonti. Le previsioni non entrano nel costo attuale. Un
              margine positivo parziale non certifica la redditività.
            </p>
          </details>
        </Riquadro>

        <Riquadro titolo="Qualità e attribuzione" nota="Copertura parziale" destra={onNavigateToTab && (
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => onNavigateToTab("billing")}>Gestisci crediti e tariffe</Button>
        )}>
          <ul className="divide-y px-3 py-1 text-sm [&_li]:py-1.5 [&_p]:text-xs [&_p]:text-muted-foreground">
            <li>
              <span className={cn("font-medium", selected.missing > 0 && "text-orange-700 dark:text-orange-300")}>{selected.missing} costi da verificare nell’azienda</span>
              <p>Gli importi mancanti non sono trasformati in costi gratuiti.</p>
            </li>
            <li>
              <span className="font-medium">Consumi della piattaforma o non attribuiti</span>
              <p>
                {unassignedEvents} operazioni · {euro(unassignedEur)} registrati; {size(unassignedStorage)} di file. Restano separati dai costi diretti
                dei clienti.
              </p>
            </li>
            {data.database_bytes != null && (
              <li>
                <span className="font-medium">Database condiviso: {size(data.database_bytes)}</span>
                <p>
                  File totali della piattaforma: {size(data.storage_bytes)}. Misura del {date(data.storage_measured_at ?? data.measured_at)}. I GB del
                  database non sono attribuibili fisicamente a una singola azienda.
                </p>
              </li>
            )}
            <li>
              <span className="font-medium">Fornitori verificati nei pannelli</span>
              <p>Importi originali in USD, data e fonte consultabili qui sotto.</p>
            </li>
          </ul>
        </Riquadro>
      </div>

      <CompanyConsumptionRanking data={data} companyId={companyId} />

      <Riquadro titolo="Fatture e rilevazioni dei fornitori" nota="Verificate a mano, le fatture non si sincronizzano da sole. La previsione è una stima esclusa dai costi a oggi">
        <TabellaScheda
          nome="Costi reali verificati dei fornitori della piattaforma"
          righe={data.providers}
          chiave={(p) => p.id}
          colonne={[
            { nome: "Fornitore / servizio", cella: (p) => p.label, classe: "max-w-[14rem] truncate font-medium", title: (p) => p.label },
            { nome: "Cadenza", cella: cadenza, title: cadenza, classe: "max-w-[7rem] truncate", soloComputer: true },
            { nome: "Periodo", cella: periodo, soloComputer: true },
            { nome: "Importo originale", cella: originale, destra: true },
            { nome: "Nel ciclo a oggi", cella: (p) => euro(providerPeriodCost(p, data)), destra: true, classe: "font-medium", title: (p) => (p.kind === "annual" ? "Quota per giorni trascorsi" : "Cambio indicativo") },
            { nome: "Previsione ciclo", cella: (p) => euro(providerPeriodCost(p, data, true)), destra: true },
            { nome: "Ultima fattura", cella: ultima, destra: true, soloComputer: true },
            { nome: "EUR per USD", cella: (p) => p.eur_per_unit?.toLocaleString("it-IT", { maximumFractionDigits: 6 }) ?? "—", title: cambio, destra: true, soloComputer: true },
            { nome: "Nota", cella: (p) => p.note || "—", classe: "max-w-[6rem] truncate text-muted-foreground", title: (p) => p.note || undefined, soloComputer: true },
            { nome: "Fonte", cella: fonte },
          ]}
          telefono={(p) => (
            <>
              <p className="flex justify-between gap-2 font-medium"><span>{p.label}</span><span className="shrink-0 tabular-nums">{originale(p)}</span></p>
              <p className="text-xs text-muted-foreground">
                {cadenza(p)} {periodo(p)} · nel ciclo {euro(providerPeriodCost(p, data))} · previsione {euro(providerPeriodCost(p, data, true))} · ultima fattura {ultima(p)} · cambio {cambio(p)}
              </p>
              {p.note && <p className="text-xs text-muted-foreground">{p.note}</p>}
              <p className="text-xs">{fonte(p)}</p>
            </>
          )}
        />
      </Riquadro>

      <BarraElenco label="Filtri confronto" destra={
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={exportRows}><ArrowDownToLine />Esporta CSV</Button>
      }>
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca azienda nel confronto economico" placeholder="Cerca un’azienda…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <UniformSelect aria-label="Ordina confronto economico" value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 w-44 text-xs max-sm:w-36">
          <option value="cost">Costo più alto</option>
          <option value="margin">Margine più basso</option>
          <option value="name">Nome azienda</option>
        </UniformSelect>
        <span className="text-xs text-muted-foreground">{rows.length} di {data.companies.length} aziende</span>
      </BarraElenco>
      <Riquadro titolo="Confronta tutte le aziende" nota="Canone corrente, costi osservati nel ciclo e margine parziale: dati provvisori">
        {rows.length === 0 ? <p className="p-3 text-sm text-muted-foreground">Nessuna azienda corrisponde alla ricerca.</p> : (
          <TabellaScheda
            nome="Costi e margine per ogni azienda"
            righe={rows}
            chiave={(r) => r.company.id}
            evidenzia={(r) => r.company.id === companyId}
            colonne={[
              { nome: "Azienda", cella: (r) => r.company.name, classe: "max-w-[14rem] truncate font-medium", title: (r) => r.company.name },
              { nome: "Piano", cella: (r) => r.company.plan_name ?? "Ambiente interno", classe: "max-w-[9rem] truncate" },
              { nome: "Canone / mese", cella: canone, destra: true },
              ...(Object.keys(labels) as CostKind[]).map((kind): ColonnaScheda<Riga> => ({
                nome: brevi[kind], cella: (r) => euro(Number(costo(r, kind)?.recorded_eur ?? 0)), title: (r) => operazioni(r, kind), destra: true, soloComputer: true, classe: "text-muted-foreground",
              })),
              { nome: "Costi registrati", cella: (r) => euro(r.direct), destra: true },
              { nome: "Da verificare", cella: (r) => r.missing || "—", destra: true },
              { nome: "Quota comune", cella: (r) => euro(r.shared), destra: true },
              { nome: "Margine", cella: (r) => <span className={cn((r.margin ?? 0) < 0 && "text-destructive")}>{euro(r.margin)}</span>, destra: true, classe: "font-medium" },
              { nome: "File e backup", cella: (r) => size(r.storage?.bytes), destra: true, soloComputer: true },
            ]}
            telefono={(r) => (
              <>
                <p className="flex justify-between gap-2 font-medium"><span className="min-w-0 truncate">{r.company.name}</span><span className={cn("shrink-0 tabular-nums", (r.margin ?? 0) < 0 && "text-destructive")}>{euro(r.margin)}</span></p>
                <p className="text-xs text-muted-foreground">
                  {r.company.plan_name ?? "Ambiente interno"} · canone {canone(r)} · costi {euro(r.direct)} · quota {euro(r.shared)}{r.missing > 0 && ` · ${r.missing} costi da verificare`} · file {size(r.storage?.bytes)}
                </p>
                {r.rows.length > 0 && <p className="text-xs text-muted-foreground">{r.rows.map((c) => `${brevi[c.kind]} ${euro(Number(c.recorded_eur))} (${c.events})`).join(" · ")}</p>}
              </>
            )}
          />
        )}
      </Riquadro>
    </div>
  );
}
