import { OrizzonteCassa } from "./OrizzonteCassa";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, Landmark, Wallet } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useCassaOperazione } from "@/hooks/useCassaOperazione";
import { useMovimentiFonti } from "@/hooks/useGeneraleInvestitori";
import { cassaOperazione } from "@/lib/orders/generali/cassaOperazione";
import {
  asseEuro,
  nelPeriodoCassa,
  serieCassaEffettiva,
  sommaMesi,
  type BaseCassa,
  type PeriodoCassa,
} from "@/lib/orders/generali/cassaLettura";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { IndicatoreScheda } from "../design/ElementiScheda";
import { formatCurrency } from "@/lib/formatters";
import { euro, nomeMese } from "./formato";
import { dayKey } from "@/lib/finance/forecastLedger";
import "./cassa-andamento.css";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import { ordinaPer, prossimoOrdinamento, type Ordinamento } from "@/lib/tabelle/ordinamento";

interface ColonnaMese<T> {
  chiave: string;
  titolo: string;
  valore: (r: T) => number;
  /** Di serie si scrive l'importo; qui si cambia (il cumulato in rosso sotto zero). */
  cella?: (r: T) => ReactNode;
  spenta?: boolean;
}

/**
 * Una tabella mese per mese della cassa, con le colonne a scelta e l'ordinamento col clic sulla
 * testa (07/12/2026, richiesta di Florin: «fai lo stesso anche nelle scadenze di cassa», come nel
 * piano economico). «Mese» resta sempre; senza ordinamento i mesi vanno in fila come prima.
 */
function TabellaMesi<T>({ nome, etichetta, righe, mese, colonne }: {
  nome: string;
  etichetta: string;
  righe: T[];
  mese: (r: T) => string;
  colonne: ColonnaMese<T>[];
}) {
  const t = useT();
  const firma = colonne.map((c) => `${c.chiave}:${c.titolo}:${c.spenta ? 1 : 0}`).join("|");
  const forma = useMemo<ColonnaTabella[]>(() => [
    { chiave: "mese", etichetta: t("Mese"), fissa: true, ancorata: "inizio" },
    ...colonne.map((c) => ({ chiave: c.chiave, etichetta: c.titolo, spentaDiSerie: c.spenta })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [firma, t]);
  const scelta = useColonneTabella(`cassa_${nome}`, forma);
  const [ordinamento, setOrdinamento] = useState<Ordinamento | null>(null);
  const perChiave = new Map(colonne.map((c) => [c.chiave, c]));
  const visibili = scelta.colonne.filter((c) => c.chiave !== "mese").map((c) => perChiave.get(c.chiave)).filter((c): c is ColonnaMese<T> => !!c);
  const ordinate = ordinaPer(righe, ordinamento, (r, k) => (k === "mese" ? mese(r) : perChiave.get(k)?.valore(r)));
  const ordina = (k: string) => setOrdinamento((o) => prossimoOrdinamento(o, k));
  return (
    <>
      <div className="flex justify-end px-3 pb-1.5 max-sm:hidden">
        <SceltaColonne colonne={scelta} />
      </div>
      <div className="generale-cash-table">
        <table aria-label={etichetta}>
          <thead>
            <tr>
              <TestaOrdinabile chiave="mese" etichetta={t("Mese")} ordinamento={ordinamento} onOrdina={ordina} />
              {visibili.map((c) => (
                <TestaOrdinabile key={c.chiave} chiave={c.chiave} etichetta={c.titolo} destra ordinamento={ordinamento} onOrdina={ordina} />
              ))}
            </tr>
          </thead>
          <tbody>
            {ordinate.map((r) => (
              <tr key={mese(r)}>
                <th scope="row">{nomeMese(mese(r))}</th>
                {visibili.map((c) => (
                  <td key={c.chiave}>{c.cella ? c.cella(r) : formatCurrency(c.valore(r))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function CassaScadenze({
  riepilogo,
  onInvestitori,
  onPagamenti,
  onPriorita,
  baseIniziale = "registrati",
  periodoIniziale = "tutto",
}: {
  riepilogo: RiepilogoGenerale;
  onInvestitori?: () => void;
  onPagamenti?: () => void;
  onPriorita?: () => void;
  baseIniziale?: BaseCassa;
  periodoIniziale?: PeriodoCassa;
}) {
  const t = useT();
  const q = useCassaOperazione(riepilogo);
  const movimenti = useMovimentiFonti(
    riepilogo.generale.id,
    riepilogo.permessi.margini,
  );
  const [ritardo, setRitardo] = useState(0);
  const [base, setBase] = useState<BaseCassa>(baseIniziale);
  const [periodo, setPeriodo] = useState<PeriodoCassa>(periodoIniziale);
  if (q.isError || movimenti.isError)
    return (
      <div role="alert" className="generale-toolbar">
        {t("Scadenze effettive non disponibili.")}{" "}
        <Button
          variant="link"
          onClick={() => {
            void q.refetch();
            void movimenti.refetch();
          }}
        >
          {t("Riprova")}
        </Button>
      </div>
    );
  if (q.isLoading || movimenti.isLoading)
    return <Skeleton className="h-40 w-full" />;
  const oggi = dayKey(new Date());
  const c = cassaOperazione({
    oggi,
    registrati: q.registrati,
    previsti: q.previsti,
    movimenti: movimenti.data ?? [],
    ritardoMesi: ritardo,
  });
  const somma = (chiave: Parameters<typeof sommaMesi>[1]) =>
    sommaMesi(c.righe, chiave) / 100;
  const incompleta = !!(c.senzaData || c.daRiconciliare || q.avvisi.length);
  const fontiMosse = (["versato", "rimborsato", "capitaleAtteso", "oneriFinanziari"] as const).some((k) => Math.abs(somma(k)) > 0.005)
    || c.righe.some((m) => m.rimborsiAttesi || m.finanziariAttesi);
  const punti = serieCassaEffettiva(c.righe, base).filter((r) =>
    nelPeriodoCassa(r.mese, periodo, oggi),
  );
  return (
    <section
      aria-labelledby="cassa-scadenze"
      className="generale-cassa-effettiva space-y-4"
    >
      <header className="generale-sheet-header">
        <div className="generale-sheet-title">
          <span className="generale-section-icon">
            <Wallet aria-hidden="true" />
          </span>
          <div>
            <h2 id="cassa-scadenze">{t("Incassi, pagamenti e scadenze effettive")}</h2>
            <p>
              {t("I soldi entrati e usciti davvero, IVA compresa")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
        {onPriorita && <Button variant="ghost" size="sm" onClick={onPriorita}>
          {t("Priorità di cassa")} <ArrowUpRight className="size-4" aria-hidden="true" />
        </Button>}
        {onPagamenti && (
          <Button variant="outline" size="sm" onClick={onPagamenti}>
            {t("Apri i pagamenti")} <ArrowUpRight className="ml-2 h-4 w-4" />
          </Button>
        )}
        </div>
      </header>
      <div
        className="generale-indicators"
        aria-label={t("Cassa registrata dell’intera operazione")}
      >
        <IndicatoreScheda
          titolo={t("Incassato")}
          valore={euro(somma("incassato"))}
          tono="verde"
          nota={t("soldi entrati")}
        />
        <IndicatoreScheda
          titolo={t("Pagato")}
          valore={euro(somma("pagato"))}
          tono="ambra"
          nota={q.pagateSenzaMovimento > 0
            ? t(q.pagateSenzaMovimento === 1 ? "soldi usciti; 1 fattura segnata pagata non ha il movimento in prima nota" : "soldi usciti; {n} fatture segnate pagate non hanno il movimento in prima nota", { n: q.pagateSenzaMovimento })
            : t("soldi usciti")}
        />
        <IndicatoreScheda
          titolo={t("Saldo")}
          valore={euro(somma("incassato") - somma("pagato"))}
          tono={somma("incassato") < somma("pagato") ? "rosso" : "blu"}
          nota={t("incassato meno pagato")}
        />
        <IndicatoreScheda
          titolo={t("Da pagare alle scadenze")}
          // Senza le date il numero non c'è (07/12/2026): un trattino, e la nota dice perché. Prima
          // «Da completare» stava in grande al posto dell'importo. Senza centesimi, come il resto.
          valore={incompleta ? "—" : euro(somma("usciteAttese"))}
          nota={incompleta
            ? (c.senzaData ? t("mancano date dei movimenti") : "Verifica i movimenti da riconciliare")
            : `Fabbisogno operativo massimo al netto degli incassi attesi, su base mensile · ${euro(c.fabbisogno / 100)}`}
        />
      </div>
      {q.documenti && q.documenti.documenti > 0 && <details className="my-3 rounded-md border p-3 text-sm">
        <summary className="piano-apri cursor-pointer">Fatture collegate · {q.documenti.documenti} verificate per importo</summary>
        <p className="mt-2">{q.documenti.aperti} documenti segnati aperti · Netto a pagare ai fornitori {formatCurrency(q.documenti.daPagare)}</p>
        <p>IVA esposta su tutti i documenti verificati · {q.documenti.iva == null ? "Da verificare" : formatCurrency(q.documenti.iva)}</p>
        <p className="text-xs text-muted-foreground">Solo fatture abbinate singolarmente al costo. Il netto da documento può includere rate già versate. Verifica gli acconti prima di pagare. La detraibilità IVA va verificata in contabilità.</p>
      </details>}
      {q.pagateSenzaMovimento > 0 && <p className="generale-cash-notice">
        Il pagato include stime basate sulle fatture contrassegnate come pagate. Verifica gli addebiti in banca prima di confermare il saldo.
      </p>}
      {q.trattenute > 0 && <p className="generale-cash-notice">
        In {q.trattenute} documenti il netto a pagare è inferiore al totale. Verifica separatamente le ritenute e gli altri versamenti. Le rate esplicite mantengono gli importi registrati.
      </p>}
      {q.abbinamentiPresunti > 0 && <p role="status" className="generale-cash-notice">
        Abbinamenti da confermare in prima nota · {q.abbinamentiPresunti}. Coincidono commessa, data e importo. Controlla le fatture prima di considerare definitivo il pagato.
      </p>}
      <OrizzonteCassa key={riepilogo.generale.id} fonti={riepilogo.permessi.margini ? movimenti.data : undefined} oggi={oggi} previsti={q.previsti} ritardo={ritardo} avvisi={q.avvisi.length > 0} />
      {incompleta && (
        <p role="status" className="generale-cash-notice">
          {c.senzaData > 0 && <>{t(c.senzaData === 1 ? "1 movimento non ha la data: non è nel grafico." : "{n} movimenti non hanno la data: non sono nel grafico.", { n: c.senzaData })}{" "}</>}
          {c.daRiconciliare > 0 && <>{t(c.daRiconciliare === 1 ? "1 possibile doppione non è contato." : "{n} possibili doppioni non sono contati.", { n: c.daRiconciliare })}{" "}</>}
          {q.avvisi.join("; ")}
        </p>
      )}
      <div className="generale-panel">
        <header className="generale-panel-heading">
          <div className="generale-panel-title">
            <span className="generale-section-icon">
              <ArrowDownLeft aria-hidden="true" />
            </span>
            <div>
              <h3>{t("Movimenti nel tempo")}</h3>
            </div>
          </div>
          <div
            className="generale-segmented"
            role="group"
            aria-label={t("Base dei movimenti di cassa")}
          >
            <button
              type="button"
              aria-pressed={base === "registrati"}
              onClick={() => setBase("registrati")}
            >
              {t("Registrati")}
            </button>
            <button
              type="button"
              aria-pressed={base === "attesi"}
              onClick={() => setBase("attesi")}
            >
              {t("Ancora attesi")}
            </button>
          </div>
        </header>
        <div className="generale-cash-toolbar">
          <label>
            {t("Periodo")}
            <UniformSelect
              aria-label={t("Periodo cassa effettiva")}
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value as PeriodoCassa)}
            >
              <option value="tutto">{t("Intera operazione")}</option>
              <option value="passato">{t("Mesi precedenti")}</option>
              <option value="futuro">{t("Da questo mese")}</option>
            </UniformSelect>
          </label>
          <label>
            {t("Simula ritardo degli incassi attesi")}
            <UniformSelect
              aria-label={t("Ritardo incassi effettivi")}
              value={ritardo}
              onChange={(e) => {
                setRitardo(Number(e.target.value));
                setBase("attesi");
              }}
            >
              {[0, 1, 2, 3, 6, 12].map((m) => (
                <option key={m} value={m}>
                  {t("{n} mesi", { n: m })}
                </option>
              ))}
            </UniformSelect>
          </label>
          {ritardo > 0 && (
            <button
              type="button"
              className="generale-legend-link"
              onClick={() => setRitardo(0)}
            >
              {t("Azzera ritardo")}
            </button>
          )}
        </div>
        <div className="generale-cash-caption">
          <span className="generale-cash-in">
            {t("Entrate {importo}", { importo: formatCurrency(punti.reduce((s, p) => s + p.entrate, 0)) })}
          </span>
          <span className="generale-cash-out">
            {t("Uscite {importo}", { importo: formatCurrency(punti.reduce((s, p) => s + p.pagamenti, 0)) })}
          </span>
          <span>{t("Linea blu: saldo progressivo")}</span>
        </div>
        {punti.length ? (
          <div className="generale-cash-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={punti.map((p) => ({ ...p, etichetta: nomeMese(p.mese) }))}
                margin={{ top: 10, right: 16, bottom: 0, left: 0 }}
                stackOffset="sign"
              >
                <CartesianGrid
                  vertical={false}
                  stroke="hsl(var(--border))"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="etichetta"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tickFormatter={asseEuro}
                  fontSize={10}
                  width={64}
                  tickLine={false}
                  axisLine={false}
                />
                <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" />
                <Tooltip
                  contentStyle={{ borderRadius: 10, fontSize: 12 }}
                  formatter={(v, n) => [
                    formatCurrency(Number(v)),
                    {
                      entrate: t("Entrate"),
                      uscite: t("Uscite"),
                      cumulato: t("Flusso cumulato"),
                    }[String(n)] ?? String(n),
                  ]}
                />
                <Bar
                  isAnimationActive={false}
                  dataKey="entrate"
                  fill="#059669"
                  radius={[3, 3, 0, 0]}
                  stackId="mese"
                  maxBarSize={18}
                />
                <Bar
                  isAnimationActive={false}
                  dataKey="uscite"
                  fill="#f43f5e"
                  radius={[0, 0, 3, 3]}
                  stackId="mese"
                  maxBarSize={18}
                />
                <Line
                  isAnimationActive={false}
                  dataKey="cumulato"
                  stroke="rgb(var(--brand-primary, 37 99 235))"
                  strokeWidth={2}
                  type="stepAfter"
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="generale-chart-empty">
            {t("Nessun mese nel periodo selezionato.")}
          </p>
        )}
        <TabellaMesi
          nome="movimenti_mese"
          etichetta={t("Movimenti di cassa per mese")}
          righe={punti}
          mese={(p) => p.mese}
          colonne={[
            { chiave: "entrate", titolo: base === "registrati" ? t("Incassato") : t("Incassi attesi"), valore: (p) => p.entrate },
            { chiave: "uscite", titolo: base === "registrati" ? t("Pagato") : t("Uscite attese"), valore: (p) => p.pagamenti },
            { chiave: "netto", titolo: t("Flusso del mese"), valore: (p) => p.netto },
            { chiave: "cumulato", titolo: t("Flusso cumulato"), valore: (p) => p.cumulato,
              cella: (p) => <span className={p.cumulato < 0 ? "text-destructive" : undefined}>{formatCurrency(p.cumulato)}</span> },
          ]}
        />
        <footer className="generale-panel-footer">
          <span>
            {t("Importi con IVA: non si confrontano coi costi del piano, che sono senza.")}
          </span>
        </footer>
      </div>
      {/* Senza movimenti delle fonti: una riga sola, non quattro riquadri a zero (07/12/2026). */}
      {!fontiMosse ? (
        <section className="generale-panel flex flex-wrap items-center justify-between gap-2 px-4 py-3" aria-labelledby="cassa-fonti">
          <h3 id="cassa-fonti" className="flex items-center gap-2 text-sm font-semibold">
            <Landmark className="size-4 text-muted-foreground" aria-hidden="true" />
            {t("Capitale e investitori")}
            <span className="font-normal text-muted-foreground">· {t("nessun versamento registrato")}</span>
          </h3>
          {onInvestitori && (
            <Button variant="outline" size="sm" onClick={onInvestitori}>
              {t("Apri fonti e investitori")} <ArrowUpRight className="ml-2 h-4 w-4" />
            </Button>
          )}
        </section>
      ) : <section className="generale-panel" aria-labelledby="cassa-fonti">
        <header className="generale-panel-heading">
          <div className="generale-panel-title">
            <span className="generale-section-icon">
              <Landmark aria-hidden="true" />
            </span>
            <div>
              <h3 id="cassa-fonti">{t("Capitale e investitori")}</h3>
              <p>
                {t("Movimenti delle fonti, separati dai ricavi e dai costi dell’operazione")}
              </p>
            </div>
          </div>
          {onInvestitori && (
            <Button variant="outline" size="sm" onClick={onInvestitori}>
              {t("Apri fonti e investitori")} <ArrowUpRight className="ml-2 h-4 w-4" />
            </Button>
          )}
        </header>
        <div className="generale-cash-funding">
          <div>
            <span>{t("Capitale versato")}</span>
            <strong>{formatCurrency(somma("versato"))}</strong>
          </div>
          <div>
            <span>{t("Capitale rimborsato")}</span>
            <strong>{formatCurrency(somma("rimborsato"))}</strong>
          </div>
          <div>
            <span>{t("Versamenti ancora attesi")}</span>
            <strong>{formatCurrency(somma("capitaleAtteso"))}</strong>
          </div>
          <div>
            <span>{t("Interessi, spese e utili pagati")}</span>
            <strong>{formatCurrency(somma("oneriFinanziari"))}</strong>
          </div>
        </div>
        <details className="generale-cash-funding-detail">
          <summary className="piano-apri">{t("Calendario delle fonti")}</summary>
          <TabellaMesi
            nome="fonti_mese"
            etichetta={t("Movimenti delle fonti per mese")}
            righe={c.righe}
            mese={(m) => m.mese}
            colonne={[
              { chiave: "versato", titolo: t("Versato"), valore: (m) => m.versato / 100 },
              { chiave: "rimborsato", titolo: t("Rimborsato"), valore: (m) => m.rimborsato / 100 },
              { chiave: "oneri", titolo: t("Oneri e utili"), valore: (m) => m.oneriFinanziari / 100 },
              { chiave: "capitale_atteso", titolo: t("Capitale atteso"), valore: (m) => m.capitaleAtteso / 100 },
              { chiave: "rimborsi_attesi", titolo: t("Rimborsi attesi"), valore: (m) => m.rimborsiAttesi / 100 },
              { chiave: "oneri_attesi", titolo: t("Oneri e utili attesi"), valore: (m) => m.finanziariAttesi / 100 },
            ]}
          />
        </details>
        <footer className="generale-panel-footer">
          <span>
            {t("I versamenti delle fonti non si sommano una seconda volta al saldo.")}
          </span>
        </footer>
      </section>}
    </section>
  );
}
