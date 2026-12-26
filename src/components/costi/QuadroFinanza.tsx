import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Landmark,
  Sparkles,
} from "lucide-react";
import {
  avvisiCassa,
  cent,
  controlloCosto,
  copertura,
  residuiPerCosto,
  type CostoVerifica,
  type MeseCE,
} from "@/lib/finance/verificaCosti";
import {
  projectForecast,
  type ForecastMovement,
  type OpeningBalance,
} from "@/lib/finance/forecastLedger";
import "./quadroFinanza.css";

const eur = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  useGrouping: "always" as unknown as boolean,
});
const money = (n: number | null | undefined) =>
  n == null ? "—" : eur.format(n / 100);
const data = (d?: string | null) =>
  d?.slice(0, 10).split("-").reverse().join("/") || "—";
type Props = {
  sezione?: "spese" | "banca" | "margine";
  costi: CostoVerifica[];
  oggi: string;
  mese: string;
  cambiaMese: (m: string) => void;
  cassa?: {
    opening: OpeningBalance;
    movements: ForecastMovement[];
    warnings: string[];
  };
  rateParziali?: ForecastMovement[];
  ce?: MeseCE;
  problemi?: string[];
  dettaglio?: (id: string) => ReactNode;
  banca?: { uscite: number; liberi: number; controllare: number };
  locale?: boolean;
};
function Kpi({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return <Dato nome={label} valore={value} nota={note} spiega={note} />;
}
export function QuadroFinanza({
  costi,
  rateParziali,
  oggi,
  mese,
  cambiaMese,
  cassa,
  ce,
  problemi = [],
  dettaglio,
  banca,
  locale,
  sezione,
}: Props) {
  const [vista, setVista] = useState("Scadenza"),
    [solo, setSolo] = useState(false),
    [testo, cerca] = useState("");
  const [aperto, apri] = useState(""),
    [limite, mostra] = useState(15),
    [orizzonte, giorni] = useState(30),
    [ritardo, ritarda] = useState(0);
  const [standard, cambiaStandard] = useState(20),
    [escludiScaduti, escludi] = useState(false);
  const righe = useMemo(
    () =>
      costi.filter((c) => !c.annullato_il).map((c) => controlloCosto(c, oggi)),
    [costi, oggi],
  );
  const movimenti = cassa?.movements ?? rateParziali;
  const residui = useMemo(() => residuiPerCosto(movimenti ?? []), [movimenti]);
  const proiezione = useMemo(
    () =>
      cassa &&
      projectForecast(
        cassa.movements,
        cassa.opening.cents,
        oggi,
        orizzonte,
        0,
        {
          delayDays: ritardo,
          includeOverdueIncome: false,
          includeOverdueExpense: !escludiScaduti,
          includeEstimates: true,
          includeVatEstimates: false,
        },
      ),
    [cassa, oggi, orizzonte, ritardo, escludiScaduti],
  );
  const giorno = (r: (typeof righe)[number]) =>
    vista === "Competenza"
      ? r.data
      : vista === "Saldo"
        ? r.c.paid_date
        : r.c.due_date;
  const periodo = righe.filter((r) => giorno(r)?.startsWith(mese));
  const visibili = periodo.filter(
    (r) =>
      (!solo || r.avvisi.length) &&
      [
        r.c.name,
        r.c.category,
        r.c.order?.order_code,
        ...r.parti.map((p) => p.categoria),
      ]
        .join(" ")
        .toLowerCase()
        .includes(testo.trim().toLowerCase()),
  );
  const selezione = visibili.reduce(
    (a, r) => {
      const saldo = residui.get(r.c.id);
      a.netto += r.netto;
      if (r.iva == null) a.ivaMancante = true;
      else a.iva += r.iva;
      if (r.ivaDocumento == null && r.iva != null) a.ivaStimata = true;
      if (saldo?.rate) {
        a.residuo += saldo.cents;
        if (saldo.stima) a.stimato = true;
      } else if (!r.c.is_paid || saldo) a.incerto = true;
      return a;
    },
    {
      netto: 0,
      iva: 0,
      ivaMancante: false,
      ivaStimata: false,
      residuo: 0,
      stimato: false,
      incerto: !cassa,
    },
  );
  const somma = (
    k:
      | "netto"
      | "iva"
      | "diretto"
      | "magazzino"
      | "struttura"
      | "altre"
      | "daAttribuire",
  ) => periodo.reduce((s, r) => s + (r[k] ?? 0), 0);
  const daVerificare = periodo.filter((r) => r.avvisi.length).length;
  const fuoriPeriodo = righe.filter(
    (r) =>
      r.avvisi.includes("Scadenza assente") ||
      r.avvisi.includes("Anno scadenza da verificare"),
  );
  const pagamenti = movimenti?.filter(
    (m) =>
      m.costId &&
      m.direction === "out" &&
      !m.possibleDuplicate &&
      m.date?.startsWith(mese),
  );
  const aperti = pagamenti?.reduce((s, m) => s + m.cents, 0);
  const economico = ce && copertura(ce, standard);
  const daClassificare = cent(ce?.da_classificare ?? 0);
  const spese = !sezione || sezione === "spese";
  const indicazioni =
    (!sezione || sezione === "banca") && proiezione && cassa
      ? avvisiCassa(
          cassa.opening.cents,
          proiezione.minimum,
          proiezione.minimumDate,
          cassa.movements.filter(
            (m) =>
              m.direction === "out" &&
              m.date &&
              m.date < oggi &&
              !m.possibleDuplicate,
          ).length,
          proiezione.undated.length,
        )
      : [];
  const linkCosto = (c: CostoVerifica) =>
    locale ? null : (
      <a
        href={
          "/azienda/costi?tab=" +
          (c.cost_type === "fixed" ? "spese-fisse" : "spese-variabili") +
          "&costo=" +
          encodeURIComponent(c.id)
        }
      >
        Apri costo <ArrowUpRight size={14} />
      </a>
    );
  return (
    <section className="qfin" aria-label="Verifica finanziaria">
      {spese && (
        <div className="qf-band">
          <div className="qf-head">
            <h2>{sezione ? "Spese del mese" : "Costi e liquidità"}</h2>
            <div className="qf-tools">
              {!sezione && (
                <input
                  aria-label="Mese di analisi"
                  type="month"
                  value={mese}
                  onChange={(e) => {
                    if (e.target.value) {
                      cambiaMese(e.target.value);
                      apri("");
                    }
                  }}
                />
              )}
              <div className="qf-tabs">
                {["Competenza", "Scadenza", "Saldo"].map((v) => (
                  <button
                    type="button"
                    key={v}
                    aria-pressed={vista === v}
                    onClick={() => {
                      setVista(v);
                      apri("");
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <FasciaNumeri>
            <Kpi
              label="Imponibile"
              value={money(somma("netto"))}
              note={periodo.length + " spese registrate"}
            />
            <Kpi
              label="IVA documenti e stime"
              value={money(somma("iva"))}
              note={
                periodo.filter((r) => r.ivaDocumento != null).length +
                " documenti · " +
                periodo.filter((r) => r.ivaDocumento == null && r.iva != null)
                  .length +
                " stime · " +
                periodo.filter((r) => r.iva == null).length +
                " assenti"
              }
            />
            <Kpi
              label={rateParziali ? "Rate aperte rilevate" : "Residuo del mese"}
              value={money(aperti)}
              note={
                pagamenti
                  ? pagamenti.length +
                    " scadenze di costo · " +
                    pagamenti.filter((m) => m.estimated).length +
                    " stimate"
                  : "Previsionale non disponibile"
              }
            />
            <Kpi
              label={
                daVerificare ? "Spese da verificare" : "Spese senza anomalie"
              }
              value={String(daVerificare || periodo.length)}
              note={
                !daVerificare
                  ? "Controllo delle sole spese in elenco prima dei filtri"
                  : money(
                      periodo
                        .filter((r) => r.avvisi.length)
                        .reduce((s, r) => s + r.netto, 0),
                    ) + " di imponibile"
              }
            />
          </FasciaNumeri>
          <p>
            {vista === "Competenza"
              ? "Mese di competenza, poi documento o scadenza in mancanza di dati."
              : vista === "Saldo"
                ? "Spese saldate nel mese per data di saldo. I pagamenti parziali sono nel dettaglio."
                : "Spese per scadenza del costo."}{" "}
            Il residuo segue sempre le singole scadenze di Tesoreria.
          </p>
        </div>
      )}
      {problemi.map((p) => (
        <div className="qf-alert" role="status" key={p}>
          {p}
        </div>
      ))}
      {spese && (
        <details className="qf-box">
          <summary>Come sono ripartiti i costi?</summary>
          <div className="qf-head">
            <span>Riparto gestionale · IVA esclusa</span>
          </div>
          <div className="qf-parts">
            {(
              [
                ["Commesse", "diretto"],
                ["Magazzino", "magazzino"],
                ["Struttura stimata", "struttura"],
                ["Altre fonti", "altre"],
                ["Da attribuire", "daAttribuire"],
              ] as const
            ).map(([nome, k]) => (
              <div key={k}>
                <small>{nome}</small>
                <b>{money(somma(k))}</b>
              </div>
            ))}
          </div>
          <details>
            <summary>Come leggere il riparto</summary>
            <p>
              Le quote registrate prevalgono sulla destinazione dedotta. La
              struttura stimata comprende il residuo dei fissi generali. Le
              altre fonti includono costi già trattati per ordine o personale.
              Competenze plurimensili, note di credito e IVA non recuperabile
              richiedono riscontro sul documento. Le simulazioni non modificano
              le registrazioni.
            </p>
          </details>
        </details>
      )}
      {(!sezione || sezione === "banca") && cassa && proiezione && (
        <div className="qf-box">
          <div className="qf-head">
            <h3>
              <Landmark size={17} /> Cassa dal {data(oggi)}
            </h3>
            <div className="qf-tools">
              <select
                value={orizzonte}
                aria-label="Orizzonte"
                onChange={(e) => giorni(+e.target.value)}
              >
                {[30, 60, 90, 180].map((d) => (
                  <option key={d} value={d}>
                    {d} giorni
                  </option>
                ))}
              </select>
              <select
                value={ritardo}
                aria-label="Ritardo incassi"
                onChange={(e) => ritarda(+e.target.value)}
              >
                {[0, 15, 30, 60].map((d) => (
                  <option key={d} value={d}>
                    {d ? "Incassi +" + d + " giorni" : "Incassi puntuali"}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="qf-parts">
            {[
              ["Saldo iniziale", cassa.opening.cents],
              ["Entrate", proiezione.income],
              ["Uscite", proiezione.expense],
              ["Minimo · " + data(proiezione.minimumDate), proiezione.minimum],
              ["Saldo finale", proiezione.finalBalance],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b className={Number(v) < 0 ? "qf-red" : ""}>
                  {money(v as number | null)}
                </b>
              </div>
            ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={escludiScaduti}
              onChange={(e) => escludi(e.target.checked)}
            />{" "}
            Escludi uscite scadute
          </label>{" "}
          · Incassi scaduti esclusi · Stime incluse, salvo IVA previsionale ·
          Fonte {cassa.opening.source} del {data(cassa.opening.updatedAt)}
          {cassa.opening.source === "banca" &&
            cassa.opening.contabileCents != null &&
            cassa.opening.cents != null &&
            cassa.opening.contabileCents !== cassa.opening.cents && (
              <div className="my-2 rounded-md border p-3 text-sm">
                <strong>
                  Saldo contabile {money(cassa.opening.contabileCents)} ·
                  Differenza rispetto al contabile{" "}
                  {money(cassa.opening.cents - cassa.opening.contabileCents)}
                </strong>
                <p>
                  La previsione usa il saldo disponibile di ogni conto attivo.
                  Dove manca usa il contabile. Un disponibile pari a zero viene
                  rispettato.
                </p>
              </div>
            )}
          <details>
            <summary>
              Movimenti in previsione ({proiezione.included.length})
            </summary>
            {proiezione.included.map((m) => (
              <p key={m.id}>
                {data(m.date)} · {m.description} ·{" "}
                {m.direction === "out" ? "−" : "+"}
                {money(m.cents)} {m.estimated ? "· stima" : ""}
              </p>
            ))}
          </details>
          {banca && (
            <p>
              Addebiti del mese {banca.uscite} · Senza riconciliazione{" "}
              {banca.liberi} · Importo EUR da verificare{" "}
              {money(banca.controllare)}
            </p>
          )}
          <AvvisiTesoreria warnings={cassa.warnings} />
        </div>
      )}
      {economico && (
        <div className="qf-box">
          <div className="qf-head">
            <h3>Copertura della struttura</h3>
            <label>
              Simula quota standard{" "}
              <input
                type="number"
                min={0}
                max={100}
                value={standard}
                onChange={(e) =>
                  cambiaStandard(Math.min(100, Math.max(0, +e.target.value)))
                }
              />{" "}
              %
            </label>
          </div>
          <div className="qf-parts">
            {[
              ["Margine di contribuzione", economico.margine],
              ["Costi fissi", economico.fissi - daClassificare],
              ...(daClassificare
                ? ([["Costi da classificare", daClassificare]] as const)
                : []),
              ["Quota standard", economico.assorbito],
              [
                economico.differenza < 0 ? "Eccedenza" : "Non assorbito",
                Math.abs(economico.differenza),
              ],
              ["Risultato semplificato", economico.risultato],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{money(Number(v))}</b>
              </div>
            ))}
          </div>
          <p>
            Copertura dei costi fissi{" "}
            {economico.percentuale == null
              ? "n.d."
              : economico.percentuale.toLocaleString("it-IT", {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }) + "%"}{" "}
            · Dopo standard {money(economico.dopoStandard)} · La simulazione non
            cambia il risultato del mese.
          </p>
          {daClassificare !== 0 && (
            <p>
              È una stima: {money(daClassificare)} di costi non hanno ancora una
              voce e contano come fissi.{" "}
              {!locale && (
                <a href="/azienda/controllo-gestione/configurazione">
                  Assegnali a una voce <ArrowUpRight size={14} />
                </a>
              )}
            </p>
          )}
        </div>
      )}
      {(indicazioni.length > 0 ||
        (spese && daVerificare > 0) ||
        (spese && vista !== "Saldo" && fuoriPeriodo.length > 0) ||
        (!!economico && economico.risultato < 0)) && (
        <div className="qf-alert">
          <h3>
            <Sparkles size={16} /> Silvio · Controlli automatici
          </h3>
          {indicazioni.map((a) => (
            <p key={a}>{a}</p>
          ))}
          {economico && economico.risultato < 0 && (
            <p>
              Mancano {money(-economico.risultato)} di margine per coprire i
              fissi del mese.
            </p>
          )}
          {spese && daVerificare > 0 && (
            <button
              type="button"
              onClick={() => {
                setSolo(true);
                cerca("");
              }}
            >
              Filtra le {daVerificare} spese da verificare
            </button>
          )}
          {spese && vista !== "Saldo" && fuoriPeriodo.length > 0 && (
            <details>
              <summary>
                Controlla date assenti o anomale in archivio (
                {fuoriPeriodo.length})
              </summary>
              {fuoriPeriodo.map(({ c }) => (
                <p key={c.id}>
                  {c.name} · {data(c.due_date)} {linkCosto(c)}
                </p>
              ))}
            </details>
          )}
        </div>
      )}
      {spese && (
        <div className="qf-box">
          <div className="qf-head">
            <h3>Dettaglio spese · {visibili.length}</h3>
            <div className="qf-tools">
              <input
                type="search"
                aria-label="Cerca una spesa"
                placeholder="Cerca spesa o conto"
                value={testo}
                onChange={(e) => cerca(e.target.value)}
              />
              <label>
                <input
                  type="checkbox"
                  checked={solo}
                  onChange={(e) => setSolo(e.target.checked)}
                />{" "}
                Da verificare
              </label>
            </div>
          </div>
          {visibili.length > 0 && (solo || testo.trim()) && (
            <p role="status" className="my-2 text-sm">
              Selezione · Imponibile {money(selezione.netto)} · IVA{" "}
              {selezione.ivaMancante
                ? "da verificare"
                : (selezione.ivaStimata ? "≈ " : "") +
                  money(selezione.iva)}{" "}
              ·{" "}
              <strong>
                Residuo{" "}
                {selezione.incerto
                  ? "da verificare"
                  : (selezione.stimato ? "≈ " : "") + money(selezione.residuo)}
              </strong>
            </p>
          )}
          <div className="qf-row qf-cols">
            <span>Spesa e conto</span>
            <span>{vista}</span>
            <span>Imponibile</span>
            <span>IVA</span>
            <span>Residuo totale</span>
          </div>
          {visibili.slice(0, limite).map((r) => {
            const c = r.c,
              s = residui.get(c.id),
              on = aperto === c.id;
            return (
              <div key={c.id}>
                <button
                  className="qf-row"
                  type="button"
                  aria-expanded={on}
                  onClick={() => apri(on ? "" : c.id)}
                >
                  <span>
                    {on ? (
                      <ChevronDown size={16} />
                    ) : (
                      <ChevronRight size={16} />
                    )}
                    <span>
                      {c.name}
                      <small>{c.category || "Senza conto"}</small>
                    </span>
                    {r.avvisi.length > 0 && (
                      <CircleAlert size={15} color="#bb530f" />
                    )}
                  </span>
                  <span>
                    {data(giorno(r))}
                    {vista === "Competenza" && r.dataStimata ? " *" : ""}
                  </span>
                  <span>{money(r.netto)}</span>
                  <span>
                    {r.ivaDocumento == null && r.iva != null ? "≈ " : ""}
                    {money(r.iva)}
                  </span>
                  <b>
                    {s
                      ? (s.stima ? "≈ " : "") + money(s.cents)
                      : c.is_paid
                        ? "Segnata pagata"
                        : rateParziali
                          ? "Senza rata"
                          : !cassa
                            ? "Non disponibile"
                            : "Da verificare"}
                  </b>
                </button>
                {on && (
                  <div className="qf-detail">
                    <p>
                      {r.parti
                        .map(
                          (p) =>
                            (p.codice_conto ?? p.categoria ?? "Senza conto") +
                            " " +
                            money(Math.round(p.importo * 100)),
                        )
                        .join(" · ")}
                    </p>
                    <p>
                      Quota diretta {money(r.diretto)} · Magazzino{" "}
                      {money(r.magazzino)} · Struttura stimata{" "}
                      {money(r.struttura)} · Da attribuire{" "}
                      {money(r.daAttribuire)}
                    </p>
                    {c.fattura && (
                      <p>
                        Fattura {data(c.fattura.data_fattura)} · IVA documento{" "}
                        {money(r.ivaDocumento)} · Quota non recuperabile{" "}
                        {money(r.nonRecuperabile)}
                      </p>
                    )}
                    <p>
                      Documento {data(c.documento_data)} · Scadenza{" "}
                      {data(c.due_date)} · Data saldo {data(c.paid_date)}
                    </p>
                    {movimenti
                      ?.filter(
                        (m) => m.costId === c.id && m.direction === "out",
                      )
                      .map((m) => (
                        <p key={m.id}>
                          {m.source} · {data(m.date)} · {money(m.cents)}{" "}
                          {m.possibleDuplicate
                            ? "· possibile duplicato"
                            : m.estimated
                              ? "· stima"
                              : ""}
                        </p>
                      ))}
                    {r.avvisi.length > 0 && (
                      <p className="qf-red">{r.avvisi.join(" · ")}</p>
                    )}
                    {dettaglio?.(c.id)}
                    {linkCosto(c)}
                  </div>
                )}
              </div>
            );
          })}
          {!visibili.length && <p>Nessuna spesa per questa selezione.</p>}
          {limite < visibili.length && (
            <button type="button" onClick={() => mostra(limite + 30)}>
              Mostra altre spese
            </button>
          )}
          <p>
            Il filtro agisce solo sull’elenco. * Competenza stimata dalla
            scadenza. Il residuo totale include tutte le rate aperte della
            singola spesa.
          </p>
        </div>
      )}
    </section>
  );
}

function AvvisiTesoreria({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  const codici: string[] = [],
    altri: string[] = [];
  for (const messaggio of warnings) {
    const match =
      /^Ordine (.+): il residuo non è verificabile dai documenti disponibili\. Controlla se manca una quota nella previsione\.$/.exec(
        messaggio,
      );
    if (match) codici.push(match[1]);
    else altri.push(messaggio);
  }
  return (
    <details>
      <summary>
        Avvertenze di Tesoreria · {altri.length + (codici.length ? 1 : 0)} voci
      </summary>
      {codici.length > 0 && (
        <details className="my-2 rounded-md border p-2">
          <summary>
            Residuo da verificare · {codici.length}{" "}
            {codici.length === 1 ? "ordine" : "ordini"}
          </summary>
          <p>
            I documenti disponibili non bastano per calcolare il residuo.
            Controlla se manca una quota nella previsione.
          </p>
          <ul className="grid max-h-48 gap-1 overflow-y-auto break-all text-xs sm:grid-cols-2 lg:grid-cols-3">
            {codici.map((codice, i) => (
              <li key={i}>{codice}</li>
            ))}
          </ul>
        </details>
      )}
      {altri.map((w, i) => (
        <p key={i}>{w}</p>
      ))}
    </details>
  );
}
