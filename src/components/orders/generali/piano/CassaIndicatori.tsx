import { Finanziamenti } from "./Finanziamenti";
import { UniformSelect } from "@/components/ui/uniform-select";
// src/components/orders/generali/piano/CassaIndicatori.tsx
// Flusso di cassa mese per mese, capitale impegnato e indicatori (margine, ROI, TIR, durata,
// valori al m²), affiancati: previsto · stima finale · scenario. Lo scenario è un «e se…»
// (prezzi più bassi, incassi in ritardo, costi più alti) e non cambia il piano.
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  euro,
  nomeMese,
  percento,
} from "@/components/orders/generali/piano/formato";
import type {
  Indicatori,
  PianoCalcolato,
  Scenario,
} from "@/lib/orders/generali/pianoConti";
import { cn } from "@/lib/utils";
import { asseEuro } from "@/lib/orders/generali/cassaLettura";
import "./cassa-andamento.css";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import { ordinaPer, prossimoOrdinamento, type Ordinamento } from "@/lib/tabelle/ordinamento";

const PARTITE_NOMI: Record<string, string> = {
  previsto: "previsto",
  reale: "reale",
  a_finire: "a finire",
  da_incassare: "da incassare",
};

function CampoScenario({
  id,
  etichetta,
  valore,
  onCambia,
  unita,
  max,
}: {
  id: string;
  etichetta: string;
  valore: number;
  onCambia: (v: number) => void;
  unita: string;
  max: number;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {etichetta}
      </Label>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          value={valore === 0 ? "" : String(valore)}
          placeholder="0"
          onChange={(e) => {
            const n = Number(e.target.value.replace(",", "."));
            onCambia(Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0);
          }}
          className="h-9 w-20 text-right tabular-nums"
        />
        <span className="text-sm text-muted-foreground">{unita}</span>
      </div>
    </div>
  );
}

type Riga = {
  etichetta: string;
  valore: (i: Indicatori) => string;
  aiuto?: string;
  tono?: (i: Indicatori) => string | undefined;
};

const rosso = (n: number | null) =>
  n !== null && n < 0 ? "text-destructive" : undefined;

export function CassaIndicatori({
  piano,
  scenario,
  onScenario,
  conUnita,
}: {
  piano: PianoCalcolato;
  scenario: Scenario;
  onScenario: (s: Scenario) => void;
  /** Il modulo Unità c'è: i m² mancanti sono un passo da fare, non un limite. */
  conUnita: boolean;
}) {
  const t = useT();
  const [capitale, setCapitale] = useState("");
  const [tabella, setTabella] = useState(false);
  const [meseSelezionato, setMese] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<"tutto" | "futuro" | "passato">(
    "tutto",
  );
  // «Mese per mese» con colonne a scelta e ordinamento col clic sulla testa (07/12/2026,
  // richiesta di Florin: «fai lo stesso anche nella previsione completa e indicatori»). Gli
  // indicatori restano come sono: ogni riga ha la sua unità (euro, %, mesi), ordinarle non dice nulla.
  const formaMesi = useMemo<ColonnaTabella[]>(() => [
    { chiave: "mese", etichetta: t("Mese"), fissa: true, ancorata: "inizio" },
    { chiave: "entrate", etichetta: t("Entrate") },
    { chiave: "uscite", etichetta: t("Uscite") },
    { chiave: "netto", etichetta: t("Netto") },
    { chiave: "cumulato", etichetta: t("Cassa cumulata") },
  ], [t]);
  const colonneMesi = useColonneTabella("piano_cassa_mese", formaMesi);
  const [ordineMesi, setOrdineMesi] = useState<Ordinamento | null>(null);
  const ordinaMesi = (k: string) => setOrdineMesi((o) => prossimoOrdinamento(o, k));
  const scollegate = conUnita ? piano.confronto.ricavi.filter(r => r.voce && r.categoria === "vendite" && !r.voce.figliaId && r.aFinire > 0) : [];
  const prove = <>
    {scollegate.length > 0 && <details className="my-2 rounded border border-orange-300 p-2 text-sm">
      <summary className="cursor-pointer">Vendite senza unità collegata ({scollegate.length})</summary>
      <p>In Voci collega ogni vendita alla sua unità. Altrimenti la simulazione può scontare anche i prezzi già concordati e ignorare il mese del rogito.</p>
      <ul>{scollegate.map(r => <li key={r.chiave}>{r.etichetta} · {euro(r.aFinire)}</li>)}</ul>
    </details>}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-xs text-muted-foreground">{t("Prove rapide senza modificare il piano")}</span>
          {[
            { prezzoPct: 5, costiPct: 0, ritardoMesi: 0, nome: "Prezzi −5%" },
            { prezzoPct: 0, costiPct: 10, ritardoMesi: 0, nome: "Costi residui +10%" },
            { prezzoPct: 0, costiPct: 0, ritardoMesi: 3, nome: "Incassi +3 mesi" },
            { prezzoPct: 5, costiPct: 10, ritardoMesi: 3, nome: "Tutte e tre le ipotesi" },
          ].map(({nome, ...prova}) => (
            <Button key={nome} type="button" size="sm" variant="outline"
              aria-pressed={scenario.prezzoPct === prova.prezzoPct && scenario.costiPct === prova.costiPct && scenario.ritardoMesi === prova.ritardoMesi}
              className="aria-pressed:bg-secondary" onClick={() => onScenario(prova)}>{t(nome)}</Button>
          ))}
        </div>
  </>;
  const senzaDate = [...piano.confronto.costi, ...piano.confronto.ricavi].some(r => r.voce && r.voce.importo > 0 && !r.voce.mese);
  const ipotesi = piano.indicatori.scenario;
  if (piano.calendarioCompleto === false)
    return (
      <div
        role="status"
        className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950 dark:border-orange-800 dark:bg-orange-950/20 dark:text-orange-100"
      >
        {piano.budgetCompleto === false && <p>{t("In Voci apri le righe senza importo contrassegnate come «Da stimare». Inserisci il previsto oppure conferma esplicitamente zero.")}</p>}
        {senzaDate &&
          <p>{t("Completa il mese delle voci con importo nella scheda Voci.")}</p>}
        {conUnita && !senzaDate && !piano.chiusa && piano.indicatori.stima.ricavi > 0 ? <div className="mt-2 text-sm">
          <strong>Simulazione provvisoria · IVA esclusa</strong>
          <p>Le cifre cambieranno quando completi il budget. Le prove non salvano modifiche.</p>
          {prove}
          <div className="mt-3 overflow-x-auto"><table className="w-full text-right tabular-nums">
            <thead><tr><th className="text-left">Indicatore</th><th>Stima</th>{ipotesi && <th>Scenario</th>}</tr></thead>
            <tbody>{([["Ricavi","ricavi"],["Costi","costi"],["Margine","margine"],["Picco di cassa","capitaleMassimo"]] as const).map(([nome,k]) =>
              <tr key={k}><th className="text-left">{nome}</th><td>{euro(piano.indicatori.stima[k])}</td>{ipotesi && <td>{euro(ipotesi[k])}</td>}</tr>)}
              <tr><th className="text-left">Mese del picco</th><td>{piano.indicatori.stima.meseCapitaleMassimo ? nomeMese(piano.indicatori.stima.meseCapitaleMassimo) : "—"}</td>
                {ipotesi && <td>{ipotesi.meseCapitaleMassimo ? nomeMese(ipotesi.meseCapitaleMassimo) : "—"}</td>}</tr>
            </tbody></table></div>
          {ipotesi && <Button type="button" variant="outline" size="sm" onClick={() => onScenario({ prezzoPct: 0, ritardoMesi: 0, costiPct: 0 })}>{t("Azzera")}</Button>}
        </div> : <p>{t("Fabbisogno di capitale e rendimenti nel tempo saranno disponibili quando stime e calendario saranno completi.")}</p>}
      </div>
    );
  const ind = piano.indicatori;
  const conScenario = ind.scenario !== null;
  const colonne: { nome: string; i: Indicatori }[] = [
    { nome: "Previsto", i: ind.previsto },
    { nome: "Stima finale", i: ind.stima },
    ...(ind.scenario ? [{ nome: "Scenario", i: ind.scenario }] : []),
  ];
  const conMq = ind.stima.mq !== null;

  const righe: Riga[] = [
    { etichetta: t("Ricavi"), valore: (i) => euro(i.ricavi) },
    { etichetta: t("Costi"), valore: (i) => euro(i.costi) },
    {
      etichetta: t("Margine"),
      valore: (i) => euro(i.margine),
      tono: (i) => rosso(i.margine),
    },
    {
      etichetta: t("Margine sui ricavi"),
      valore: (i) => percento(i.marginePct),
      tono: (i) => rosso(i.marginePct),
    },
    {
      etichetta: t("ROI (margine sui costi)"),
      valore: (i) => percento(i.roi),
      aiuto: t("Quanto rende ogni euro speso."),
      tono: (i) => rosso(i.roi),
    },
    {
      etichetta: t("Rendimento annuo (TIR)"),
      valore: (i) => percento(i.tir),
      aiuto:
        t("Il tasso annuo che rende i soldi messi pari a quelli che tornano, tenendo conto di quando."),
      tono: (i) => rosso(i.tir),
    },
    {
      etichetta: t("Durata"),
      valore: (i) =>
        i.durataMesi === null
          ? "—"
          : t("{n} mesi · {inizio} → {fine}", { n: i.durataMesi, inizio: nomeMese(i.inizio), fine: nomeMese(i.fine) }),
    },
    {
      etichetta: t("Capitale massimo impegnato"),
      valore: (i) =>
        i.capitaleMassimo > 0
          ? `${euro(i.capitaleMassimo)} · ${nomeMese(i.meseCapitaleMassimo)}`
          : euro(0),
      aiuto:
        t("Il punto più basso della cassa: quanto serve tra mezzi propri, soci, investitori e banca."),
    },
    ...(conMq
      ? [
          {
            etichetta: t("Costo di costruzione al m²"),
            valore: (i: Indicatori) => euro(i.costoMq),
          },
          {
            etichetta: t("Prezzo medio al m²"),
            valore: (i: Indicatori) => euro(i.prezzoMq),
          },
          {
            etichetta: t("Prezzo di pareggio al m²"),
            valore: (i: Indicatori) => euro(i.pareggioMq),
            aiuto:
              t("Il prezzo medio di vendita al m² sotto il quale l'operazione perde."),
          },
        ]
      : []),
  ];

  const serie = piano.cassa.scenario ?? piano.cassa.stima;
  const mese = serie.find(m => m.mese === meseSelezionato);
  const previsti = new Map(
    piano.cassa.previsto.map((m) => [m.mese, m.cumulato]),
  );
  const datiGrafico = (() => {
    const mesi = [
      ...new Set([
        ...serie.map((m) => m.mese),
        ...piano.cassa.previsto.map((m) => m.mese),
      ]),
    ].sort();
    const perMese = new Map(serie.map((m) => [m.mese, m]));
    // Il cumulato resta quello dell'ultimo mese noto: le due serie possono finire in mesi diversi.
    const punti: {
      mese: string;
      etichetta: string;
      entrate: number;
      uscite: number;
      cumulato: number;
      previsto: number | null;
    }[] = [];
    for (const m of mesi) {
      const s = perMese.get(m);
      const prima = punti[punti.length - 1];
      punti.push({
        mese: m,
        etichetta: nomeMese(m),
        entrate: s?.entrate ?? 0,
        uscite: -(s?.uscite ?? 0),
        cumulato: s ? s.cumulato : (prima?.cumulato ?? 0),
        previsto: previsti.has(m)
          ? previsti.get(m)!
          : (prima?.previsto ?? null),
      });
    }
    return punti;
  })();
  const nelPeriodo = (m: string) =>
    periodo === "tutto" ||
    (periodo === "futuro" ? m >= piano.oggi : m < piano.oggi);
  const datiInVista = datiGrafico.filter((m) => nelPeriodo(m.mese));
  const serieInVista = serie.filter((m) => nelPeriodo(m.mese));
  const picco = ind.scenario ?? ind.stima;
  const valido = capitale === "" || /^\d+([.,]\d{1,2})?$/.test(capitale) && Number.isSafeInteger(Math.round(Number(capitale.replace(",", "."))*100));
  const disponibile = Number(capitale.replace(",", "."));
  const primo = (piano.cassa.scenario ?? piano.cassa.stima).find(m => m.cumulato < -disponibile);
  const residuo = Math.max(0, picco.capitaleMassimo - disponibile);

  return (
    <div className="generale-cassa-piano space-y-4">
      <section
        aria-labelledby="scenari-titolo"
        className="rounded-lg border bg-card px-4 py-3"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="scenari-titolo" className="text-sm font-semibold">
              {t("Simula il piano")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t("Modifica importi e tempi degli incassi residui.")}
              {conUnita && ` ${t("I prezzi delle unità a compromesso o già vendute sono protetti.")}`}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <CampoScenario
              id="sc-prezzo"
              etichetta={t("Prezzi più bassi del")}
              unita="%"
              max={90}
              valore={scenario.prezzoPct}
              onCambia={(prezzoPct) => onScenario({ ...scenario, prezzoPct })}
            />
            <CampoScenario
              id="sc-ritardo"
              etichetta={t("Incassi in ritardo di")}
              unita={t("mesi")}
              max={60}
              valore={scenario.ritardoMesi}
              onCambia={(ritardoMesi) =>
                onScenario({
                  ...scenario,
                  ritardoMesi: Math.round(ritardoMesi),
                })
              }
            />
            <CampoScenario
              id="sc-costi"
              etichetta={t("Costi più alti del")}
              unita="%"
              max={200}
              valore={scenario.costiPct}
              onCambia={(costiPct) => onScenario({ ...scenario, costiPct })}
            />
            {conScenario && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onScenario({ prezzoPct: 0, ritardoMesi: 0, costiPct: 0 })
                }
              >
                {t("Azzera")}
              </Button>
            )}
          </div>
        </div>
        {prove}
      </section>
      <section className="uv-direzione">
        <header><h3>{t("Copertura finanziaria")} · {conScenario ? t("Scenario") : t("Stima finale")}</h3>
          <label>{t("Capitale iniziale disponibile (€)")}<input type="text" inputMode="decimal" placeholder="0" value={capitale} aria-invalid={!valido} onChange={e=>setCapitale(e.target.value)}/></label>
        </header>
        {valido ? <div className="uv-valori" aria-live="polite">
          <div><small>{t("Fabbisogno massimo")}</small><strong>{euro(picco.capitaleMassimo)}</strong><small>{picco.meseCapitaleMassimo && nomeMese(picco.meseCapitaleMassimo)}</small></div>
          <div><small>{t("Primo mese scoperto")}</small><strong>{primo ? nomeMese(primo.mese) : t("Coperto")}</strong></div>
          <div><small>{t("Ancora da finanziare")}</small><strong>{euro(residuo)}</strong><small>{t("Stima di base")} · {euro(Math.max(0,ind.stima.capitaleMassimo-disponibile))}</small></div>
        </div> : <p role="alert">{t("Inserisci un importo positivo o zero con al massimo due decimali.")}</p>}
        <small>{t("Saldi di fine mese senza IVA. Inserisci solo capitale disponibile fin dall’inizio e non già incluso nei flussi. La simulazione non modifica il piano.")}</small>
      </section>

      <Finanziamenti flussi={piano.cassa.scenario ?? piano.cassa.stima} capitale={valido ? disponibile : NaN}/>
      <section
        aria-labelledby="indicatori-titolo"
        className="generale-panel overflow-x-auto"
      >
        <header className="generale-panel-heading">
          <div className="generale-panel-title">
            <div>
              <h3 id="indicatori-titolo">
                {t("Indicatori economici · importi netti")}
              </h3>
              <p>
                {t("Budget, stima finale ed eventuale scenario. Il capitale versato dagli investitori si consulta nelle fonti.")}
              </p>
            </div>
          </div>
        </header>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">{t("Indicatore")}</th>
              {colonne.map((c) => (
                <th key={c.nome} className="px-3 py-2 text-right font-medium">
                  {t(c.nome)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {righe.map((r) => (
              <tr key={r.etichetta}>
                <th scope="row" className="px-4 py-1.5 text-left font-normal">
                  {r.etichetta}
                  {r.aiuto && (
                    <span className="block text-[11px] text-muted-foreground">
                      {r.aiuto}
                    </span>
                  )}
                </th>
                {colonne.map((c) => (
                  <td
                    key={c.nome}
                    className={cn(
                      "whitespace-nowrap px-3 py-1.5 text-right tabular-nums",
                      c.nome === "Stima finale" && "font-medium",
                      r.tono?.(c.i),
                    )}
                  >
                    {r.valore(c.i)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className="px-4 py-1.5 text-left font-normal">
                {t("Capitale investito a oggi")}
                <span className="block text-[11px] text-muted-foreground">
                  {t("Costi registrati meno incassi.")}
                </span>
              </th>
              <td className="px-3 py-1.5 text-right text-muted-foreground">
                —
              </td>
              <td className="px-3 py-1.5 text-right font-medium tabular-nums">
                {euro(piano.capitale.investitoOggi)}
              </td>
              {conScenario && (
                <td className="px-3 py-1.5 text-right tabular-nums">
                  {euro(piano.capitale.investitoOggi)}
                </td>
              )}
            </tr>
          </tbody>
        </table>
        {!conMq && (
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">
            {conUnita
              ? t("Scrivi i m² commerciali delle unità per vedere costo al m² e prezzo di pareggio al m².")
              : t("Costo al m² e prezzo di pareggio al m² compaiono quando le unità hanno i m² commerciali (modulo Unità e vendite).")}
          </p>
        )}
      </section>

      <section
        aria-labelledby="cassa-titolo"
        className="rounded-lg border bg-card px-4 py-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="cassa-titolo" className="text-sm font-semibold">
            {conScenario ? t("Flusso di cassa del piano (scenario)") : t("Flusso di cassa del piano (stima)")}
          </h3>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-emerald-600" /> {t("Entrate")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-rose-500" /> {t("Uscite")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-3 bg-sky-700" /> {t("Cassa cumulata")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-0 w-3 border-t-2 border-dashed border-slate-400" />{" "}
              {t("Cumulata prevista")}
            </span>
          </div>
        </div>
        <div className="generale-table-toolbar">
          <label>
            {t("Periodo")}
            <UniformSelect
              aria-label={t("Periodo del flusso di cassa")}
              value={periodo}
              onChange={(e) => {
                setPeriodo(e.target.value as typeof periodo);
                setMese(null);
              }}
            >
              <option value="tutto">{t("Intera operazione")}</option>
              <option value="passato">{t("Mesi precedenti · reale")}</option>
              <option value="futuro">{t("Da questo mese · reale e previsto")}</option>
            </UniformSelect>
          </label>
          <span className="text-xs text-muted-foreground">
            {picco.meseCapitaleMassimo
              ? t("Picco {importo} a {mese}", { importo: euro(picco.capitaleMassimo), mese: nomeMese(picco.meseCapitaleMassimo) })
              : t("Nessun picco di capitale previsto")}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("La stima usa i rogiti collegati alle singole vendite e le scadenze delle fatture. Il dettaglio del mese distingue incassi registrati, fatture da incassare e voci a finire.")}
        </p>
        {datiInVista.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {datiGrafico.length === 0
              ? t("Dai un mese alle voci per vedere il flusso di cassa.")
              : t("Nessun mese nel periodo selezionato.")}
          </p>
        ) : (
          <div className="mt-3 h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={datiInVista}
                margin={{ top: 20, right: 8, left: 0, bottom: 0 }}
                stackOffset="sign"
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#e2e8f0"
                />
                <XAxis
                  dataKey="etichetta"
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  stroke="#64748b"
                  minTickGap={12}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={10}
                  stroke="#94a3b8"
                  width={56}
                  tickFormatter={asseEuro}
                />
                <ReferenceLine y={0} stroke="#94a3b8" />
                {datiInVista.some((m) => m.mese === piano.oggi) && (
                  <ReferenceLine
                    x={nomeMese(piano.oggi)}
                    stroke="hsl(var(--muted-foreground))"
                    strokeDasharray="3 3"
                    label={{
                      value: t("Questo mese"),
                      position: "insideTopRight",
                      fontSize: 10,
                      fill: "hsl(var(--muted-foreground))",
                    }}
                  />
                )}
                {picco.meseCapitaleMassimo &&
                  datiInVista.some(
                    (m) => m.mese === picco.meseCapitaleMassimo,
                  ) && (
                    <ReferenceLine
                      x={nomeMese(picco.meseCapitaleMassimo)}
                      stroke="rgb(var(--brand-accent, 249 115 22))"
                      strokeDasharray="4 4"
                      label={{
                        value: t("Picco"),
                        position: "insideBottomRight",
                        fontSize: 10,
                        fill: "rgb(var(--brand-accent-dark, 217 94 11))",
                      }}
                    />
                  )}
                <RechartsTooltip
                  formatter={(value, name) => [
                    euro(Number(value)),
                    {
                      entrate: t("Entrate"),
                      uscite: t("Uscite"),
                      cumulato: t("Cassa cumulata"),
                      previsto: t("Cumulata prevista"),
                    }[String(name)] ?? String(name),
                  ]}
                  contentStyle={{ borderRadius: 10, fontSize: 12 }}
                />
                <Bar
                  dataKey="entrate"
                  stackId="m"
                  fill="#059669"
                  maxBarSize={18}
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="uscite"
                  stackId="m"
                  fill="#f43f5e"
                  maxBarSize={18}
                  radius={[0, 0, 3, 3]}
                />
                <Line
                  dataKey="cumulato"
                  type="stepAfter"
                  stroke="#0369a1"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="previsto"
                  type="stepAfter"
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
        <div className="mt-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setTabella((v) => !v)}
            aria-expanded={tabella}
          >
            {tabella ? (
              <ChevronDown className="mr-1 h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="mr-1 h-3.5 w-3.5" />
            )}
            {t("Mese per mese")}
          </Button>
          {tabella && (
            <span className="float-right max-sm:hidden">
              <SceltaColonne colonne={colonneMesi} />
            </span>
          )}
          {tabella && (
            <div className="mt-2 max-h-[50vh] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    {colonneMesi.colonne.map((c) => (
                      <TestaOrdinabile
                        key={c.chiave}
                        chiave={c.chiave}
                        etichetta={c.etichetta}
                        destra={c.chiave !== "mese"}
                        ordinamento={ordineMesi}
                        onOrdina={ordinaMesi}
                        className={cn("py-2 font-medium", c.chiave === "mese" || c.chiave === "cumulato" ? "px-3" : "px-2")}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {ordinaPer(serieInVista, ordineMesi, (m, k) =>
                    k === "mese" ? m.mese : k === "entrate" ? m.entrate : k === "uscite" ? m.uscite
                      : k === "netto" ? m.netto : k === "cumulato" ? m.cumulato : null,
                  ).map((m) => (
                    <tr
                      key={m.mese}
                      className={cn(
                        "cursor-pointer hover:bg-muted/40",
                        m.mese === piano.oggi &&
                          "bg-sky-50/60 dark:bg-sky-500/10",
                      )}
                      onClick={() => setMese(m.mese)}
                    >
                      {colonneMesi.colonne.map((c) => (
                        <Fragment key={c.chiave}>
                          {{
                            mese: (
                              <td className="px-3 py-1.5">
                                <button
                                  type="button"
                                  className="generale-legend-link"
                                  onClick={() => setMese(m.mese)}
                                  aria-label={t("Apri dettaglio cassa di {mese}", { mese: nomeMese(m.mese) })}
                                >
                                  {nomeMese(m.mese)}
                                </button>
                                {m.passato && (
                                  <span className="ml-1.5 text-[11px] text-muted-foreground">
                                    {t("reale")}
                                  </span>
                                )}
                                {m.mese === piano.oggi && (
                                  <span className="ml-1.5 text-[11px] text-sky-700 dark:text-sky-300">
                                    {t("questo mese")}
                                  </span>
                                )}
                              </td>
                            ),
                            entrate: (
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {m.entrate ? euro(m.entrate) : ""}
                              </td>
                            ),
                            uscite: (
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {m.uscite ? euro(m.uscite) : ""}
                              </td>
                            ),
                            netto: (
                              <td className={cn("px-2 py-1.5 text-right tabular-nums", m.netto < 0 && "text-destructive")}>
                                {euro(m.netto)}
                              </td>
                            ),
                            cumulato: (
                              <td className={cn("px-3 py-1.5 text-right tabular-nums font-medium", m.cumulato < 0 && "text-destructive")}>
                                {euro(m.cumulato)}
                              </td>
                            ),
                          }[c.chiave]}
                        </Fragment>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {mese && (
            <div className="mt-2 rounded-md border bg-muted/20 p-3 text-sm">
              <div className="flex items-baseline justify-between">
                <p className="font-medium">
                  {t("{mese}: da dove vengono i numeri", { mese: nomeMese(mese.mese) })}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => setMese(null)}
                >
                  {t("Chiudi")}
                </Button>
              </div>
              <ul className="mt-1 max-h-60 divide-y overflow-auto">
                {mese.partite.map((p, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between gap-3 py-1"
                  >
                    <span className="min-w-0 truncate" dir="auto">
                      {p.etichetta}{" "}
                      <span className="text-xs text-muted-foreground">
                        · {t(PARTITE_NOMI[p.origine])}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 tabular-nums",
                        p.tipo === "ricavo"
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-destructive",
                      )}
                    >
                      {p.tipo === "ricavo" ? "+" : "−"}
                      {euro(p.importo)}
                    </span>
                  </li>
                ))}
                {mese.partite.length === 0 && (
                  <li className="py-1 text-muted-foreground">
                    {t("Nessun movimento.")}
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
