import { type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
/**
 * EsposizioneCommessa — "Chi finanzia il cantiere": la cassa CONSUNTIVA della
 * commessa nel tempo (la card "Cassa della commessa" resta la previsione).
 *
 * Entrate = rate incassate (lorde), uscite = costi pagati (lordi): il saldo
 * dice chi sta anticipando i soldi — se è sotto zero, il cantiere lo stai
 * finanziando tu. Il grafico è il family chart mensile (entrate smeraldo,
 * uscite rosso, linea = saldo cumulato); il picco di esposizione è calcolato
 * a fine giornata nell'hook, non sui mesi: senza orari non si inventa un picco infragiornaliero.
 *
 * Con l'avanzamento fasi disponibile aggiunge il confronto del manuale:
 * % eseguita vs % incassata → "lavoro fatto non ancora incassato".
 * Sparisce da sola (null) finché non c'è nessun movimento: sulle commesse
 * appena aperte parla la previsione, non il consuntivo.
 */
import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  Area, Bar, CartesianGrid, ComposedChart, ReferenceLine, ResponsiveContainer,
  Tooltip as RechartsTooltip, XAxis, YAxis,
} from "recharts";
import { Banknote, CalendarClock, ChevronDown, ChevronRight, HandCoins, TrendingDown } from "lucide-react";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { NumeriSezione, TestataSezione } from "./SezioneCommessa";
import { Skeleton } from "@/components/ui/skeleton";
import { NavyStatCard } from "@/components/costi/KpiCard";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { useEsposizioneCommessa, type RataEsposizione } from "@/hooks/useEsposizioneCommessa";
import type { VoceCassa } from "@/lib/orders/cashExposureTimeline";
import type { VarianteDatata } from "@/lib/commissions";
import { cassaLiberaCommessa } from "@/lib/orders/cassaLibera";
import { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

/** Da dove arriva ogni movimento: la chiave la mette il calcolo, la frase sta qui. */
const VOCE_CASSA: Record<VoceCassa, string> = {
  rata: "Rata incassata",
  incasso: "Incasso registrato",
  costo: "Fattura fornitore",
  manodopera: "Manodopera interna",
  ditta: "Ditta esterna",
  provvigione: "Provvigione",
};

/** "al 50%" ma "all'80%" / "all'8%" / "all'11%". */
const alPct = (n: number, t: (testo: string, valori?: Readonly<Record<string, string | number>>) => string) => {
  const r = Math.round(n);
  const apostrofo = r === 8 || r === 11 || (r >= 80 && r <= 89);
  return apostrofo ? t("all'{n}%", { n: r }) : t("al {n}%", { n: r });
};

const fmtData = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
};

/**
 * CassaVerdettoBand — la fascia navy in testa alla commessa: il verdetto di
 * cassa a colpo d'occhio, nello stesso linguaggio delle testate di Costi e
 * Finanza. Tre numeri, tutti cliccabili: Chi finanzia (→ card esposizione),
 * Incassato e Da incassare con la prossima rata (→ piano rate). Niente
 * margine qui: quello resta al Conto economico qui sotto — la fascia parla
 * solo di soldi veri, entrati e usciti.
 */
export function CassaVerdettoBand({
  orderId,
  totalAmount,
  vatRate,
  financingCost,
  financingCostMode,
  installments,
  collectedGross,
  cashTotalGross,
  canViewCosts,
  onVaiPagamenti,
  onVaiEsposizione,
}: {
  orderId: string;
  totalAmount: number;
  vatRate: number;
  financingCost: number;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  installments: RataEsposizione[];
  /** Incassato lordo del piano rate (stesso numero del Riepilogo). */
  collectedGross: number;
  cashTotalGross: number;
  /** Senza costi niente "Chi finanzia": restano incassato e da incassare. */
  canViewCosts: boolean;
  onVaiPagamenti: () => void;
  onVaiEsposizione: () => void;
}) {
  const t = useT();
  const { esposizione } = useEsposizioneCommessa({
    orderId,
    totalAmount,
    vatRate,
    financingCost,
  financingCostMode,
    installments,
    enabled: canViewCosts,
  });

  const daIncassare = Math.max(0, cashTotalGross - collectedGross);
  const incassataPct = cashTotalGross > 0 ? Math.round(Math.min(100, (collectedGross / cashTotalGross) * 100)) : 0;

  // Prossima rata non pagata (per data attesa): il "quando" del da incassare.
  const prossimaRata = useMemo(() => {
    const unpaid = installments.filter((i) => !i.is_paid && (Number(i.amount) || 0) > 0 && i.type !== "financing");
    if (unpaid.length === 0) return null;
    const next = [...unpaid].sort((a, b) => (a.expected_date ?? "9999").localeCompare(b.expected_date ?? "9999"))[0];
    if (!next?.expected_date) return null;
    return { date: next.expected_date, scaduta: next.expected_date < new Date().toLocaleDateString("en-CA") };
  }, [installments]);

  const saldo = esposizione.saldoOggi;
  const clienteFinanzia = saldo >= 0;

  // Commessa senza importi (totale 0): "0% su 0 €" non dice niente — meglio niente.
  if (cashTotalGross <= 0 && !esposizione.hasMovimenti) return null;

  return (
    <div className="eic-riepilogo dark:bg-card p-3 sm:p-4">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-300">
        {t("La cassa di questa commessa")}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        {canViewCosts && (
          <div className="col-span-2 sm:col-span-1">
            <NavyStatCard
              chiaro
              icon={HandCoins}
              tone={esposizione.hasMovimenti && !clienteFinanzia ? "text-orange-300" : undefined}
              onClick={onVaiEsposizione}
              value={
                esposizione.hasMovimenti
                  ? `${clienteFinanzia ? "+" : "−"}${formatCurrencyCompact(Math.abs(saldo))}`
                  : "—"
              }
              label={t("Chi finanzia il cantiere") + " · " + t("Movimenti con data")}
              sub={
                esposizione.hasMovimenti
                  ? clienteFinanzia
                    ? t("il cliente: incassato più che pagato")
                    : t("tu: pagato più che incassato")
                  : t("nessun movimento ancora")
              }
            />
          </div>
        )}
        <NavyStatCard
          chiaro
          icon={Banknote}
          onClick={onVaiPagamenti}
          value={formatCurrencyCompact(collectedGross)}
          label={t("Incassato")}
          sub={t("{percentuale}% su {totale}", { percentuale: incassataPct, totale: formatCurrencyCompact(cashTotalGross) })}
        />
        <NavyStatCard
          chiaro
          icon={CalendarClock}
          tone={prossimaRata?.scaduta && daIncassare > 0 ? "text-orange-300" : undefined}
          onClick={onVaiPagamenti}
          value={formatCurrencyCompact(daIncassare)}
          label={t("Da incassare")}
          sub={
            daIncassare <= 0
              ? t("tutto incassato")
              : prossimaRata
                ? prossimaRata.scaduta ? t("rata scaduta il {data}", { data: fmtData(prossimaRata.date) }) : t("prossima rata il {data}", { data: fmtData(prossimaRata.date) })
                : t("nessuna scadenza fissata")
          }
        />
      </div>
    </div>
  );
}

export function EsposizioneCommessa({
  debitiQuadro,
  orderId,
  totalAmount,
  vatRate,
  financingCost,
  financingCostMode,
  installments,
  varianti,
  cashTotalGross,
  avanzamentoPct,
  anchorId,
  scenarioMateriali,
}: {
  debitiQuadro?: number | null;
  orderId: string;
  totalAmount: number;
  vatRate: number;
  financingCost: number;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  installments: RataEsposizione[];
  /** Varianti approvate con la data (vedi useEsposizioneCommessa). */
  varianti?: ReadonlyArray<VarianteDatata>;
  /** Target incassi lordo (totale ivato − finanziaria): stesso "su X" del piano rate. */
  cashTotalGross: number;
  /** Media % delle fasi lavorazione; null se la commessa non ha fasi. */
  avanzamentoPct: number | null;
  /** id DOM per lo scroll dalla fascia verdetto (solo sul mount desktop:
   *  mobile e desktop sono entrambi nel DOM, un id doppio punterebbe al nodo nascosto). */
  anchorId?: string;
  /** Lo scenario «e se pago i materiali prima di incassare?»: sta qui dentro,
   *  chiuso, perché è un'ipotesi sugli stessi soldi di cui parla questa card.
   *  Era un secondo riquadro subito sotto, con un suo picco e un suo verdetto:
   *  due storie di cassa una sotto l'altra, e nessuna delle due si fidava. */
  scenarioMateriali?: ReactNode;
}) {
  const t = useT();
  const { esposizione, isLoading, isError, recorded } = useEsposizioneCommessa({
    orderId,
    totalAmount,
    vatRate,
    financingCost,
  financingCostMode,
    installments,
    varianti,
  });

  // Il costo previsto serve a dire quanto manca ancora da spendere: resta una
  // stima dichiarata, mai sottratta dalla cassa (lorda contro senza IVA).
  const previsto = useCostoPrevistoCommessa(orderId, true);
  const [meseAperto, setMeseAperto] = useState<string | null>(null);
  const incassataPct = cashTotalGross > 0 ? Math.min(100, (esposizione.incassato / cashTotalGross) * 100) : 0;
  type MeseCassa = (typeof esposizione.serieMensile)[number];
  const tab = useTabellaAScelta<MeseCassa>("commessa_cassa_mese", [
    { chiave: "mese", titolo: t("Mese"), prima: true, classe: "py-1.5 font-medium", valore: (m) => m.ym },
    { chiave: "incassi", titolo: t("Incassi"), destra: true, classe: "py-1.5 pl-3 font-medium", valore: (m) => m.entrate },
    { chiave: "uscite", titolo: t("Uscite"), destra: true, classe: "py-1.5 pl-3 font-medium", valore: (m) => m.uscite },
    { chiave: "saldo", titolo: t("Cassa a fine mese"), destra: true, classe: "py-1.5 pl-3 font-medium", valore: (m) => m.saldo },
  ]);

  if (isLoading) {
    return <Skeleton className="h-40 w-full rounded-xl" />;
  }
  if (isError) return <p role="alert" className="rounded-2xl border bg-card p-4 text-sm text-orange-800 dark:text-orange-300">{t("Non riesco a leggere i movimenti di cassa della commessa.")}</p>;
  // Senza movimenti il riquadro resta e dice perché è vuoto: sparendo sembrava tolto dalla pagina.
  if (!esposizione.hasMovimenti) return (
    <Card id={anchorId} className="scroll-mt-24 rounded-2xl shadow-none">
      <CardHeader className="p-3 sm:px-4">
        <TestataSezione livello="h3" icona={<HandCoins />} titolo={t("Chi finanzia il cantiere")} sotto={t("Nessun incasso o pagamento con la data su questa commessa. Appena ne registri uno, qui vedi chi sta anticipando i soldi.")} />
      </CardHeader>
    </Card>
  );

  const { incassato, uscite, saldoOggi, picco, serieMensile } = esposizione;
  const daPagare = debitiQuadro ?? esposizione.daPagare;
  const clienteFinanzia = saldoOggi >= 0;
  const cassa = cassaLiberaCommessa({ saldoOggi, daPagare, costoPrevisto: previsto.isError || previsto.isLoading || previsto.lavorazioniSenzaPrevisto || previsto.senzaFaseIncompleto ? null : previsto.costo, avanzamentoPct });

  return (
    <Card id={anchorId} className={`scroll-mt-24 rounded-2xl shadow-none ${clienteFinanzia ? "" : "border-red-300 dark:border-red-500/50"}`}>
      {/* Il verdetto in una riga, poi i numeri in una striscia sola (25/12/2026): entrati, usciti e cassa erano scritti
          nella testata, in una fascia colorata, nel grafico, nella tabella e in quattro riquadri arrotondati. */}
      <CardHeader className="space-y-3 p-3 sm:px-4">
        <TestataSezione livello="h3" icona={<HandCoins />} titolo={t("Chi finanzia il cantiere")}
          sotto={<>{t("Fin qui il cantiere lo")} <strong className={clienteFinanzia ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>{clienteFinanzia ? t("finanzia il cliente") : t("stai finanziando tu")}</strong> · {t("Movimenti con data")}</>} />
        <NumeriSezione etichetta={t("La cassa di questa commessa")} voci={[
          { nome: t("Incassato"), valore: formatCurrency(incassato) },
          { nome: t("Pagato"), valore: formatCurrency(uscite) },
          { nome: clienteFinanzia ? t("In cassa grazie al cliente") : t("Anticipati da te"), valore: formatCurrency(Math.abs(saldoOggi)), urgente: !clienteFinanzia },
          ...(daPagare > 0 ? [
            { nome: t("Ancora da pagare"), valore: formatCurrency(daPagare), daFare: true, spiega: t("costi registrati non pagati") },
            { nome: t("Cassa libera"), valore: `${cassa.libera < 0 ? "−" : ""}${formatCurrency(Math.abs(cassa.libera))}`, urgente: cassa.libera < 0, spiega: t("Incassato meno pagato, meno i costi già maturati e non ancora pagati, anche senza fattura.") },
          ] : []),
          { nome: t("Picco esposizione"), valore: picco && picco.value < 0 ? `−${formatCurrency(Math.abs(picco.value))}` : t("mai in rosso"), urgente: !!picco && picco.value < 0,
            nota: picco && picco.value < 0 ? t("a fine giornata {data}", { data: fmtData(picco.date) }) : undefined },
        ]} />
        {cassa.daSostenere != null && cassa.daSostenere > 0 && (
          <p className={`text-xs ${cassa.copre ? "text-muted-foreground" : "font-medium text-orange-800 dark:text-orange-300"}`}>
            {cassa.copre
              ? t("Dal preventivo mancano ancora {costi} di costi, e la cassa li copre.", { costi: formatCurrency(cassa.daSostenere) })
              : t("Dal preventivo mancano ancora {costi} di costi: la cassa non basta, la differenza la metti tu.", { costi: formatCurrency(cassa.daSostenere) })}
          </p>
        )}
      </CardHeader>
      {/* Al computer grafico e mesi fianco a fianco; da telefono solo i mesi. */}
      <CardContent className="space-y-3 p-3 pt-0 sm:px-4 sm:pb-4">
        <div className="grid items-start gap-3 empty:hidden lg:grid-cols-2">
        {/* Grafico mensile — solo se c'è una storia da raccontare (≥2 mesi) */}
        {serieMensile.length >= 2 && (
          <div className="max-sm:hidden">
            <div className="mb-1 flex flex-wrap items-center justify-end gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-emerald-500" /> {t("Incassi")}</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-rose-500" /> {t("Uscite")}</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-sky-600" /> {t("Cassa del cantiere")}</span>
            </div>
            <div className="h-[180px] rounded-xl border bg-card p-2">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={serieMensile} margin={{ top: 8, right: 2, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cassaCantiere" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0284c7" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#0284c7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf2f7" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    fontSize={10}
                    stroke="#94a3b8"
                    tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`}
                  />
                  <RechartsTooltip
                    cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid #e2e8f0",
                      boxShadow: "0 12px 30px rgba(15, 23, 42, 0.12)",
                    }}
                    formatter={(value, name) => [
                      Number(value).toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: true }),
                      name === "entrate" ? t("Incassi del mese") : name === "uscite" ? t("Uscite del mese") : t("Cassa del cantiere"),
                    ]}
                    labelFormatter={(label) => t("Mese: {mese}", { mese: String(label) })}
                  />
                  {/* Sotto la linea dello zero il cantiere lo stai finanziando tu. */}
                  <ReferenceLine y={0} stroke="#94a3b8" />
                  <Area type="monotone" dataKey="saldo" stroke="#0284c7" strokeWidth={2} fill="url(#cassaCantiere)" dot={{ r: 3, fill: "#0284c7", strokeWidth: 0 }} activeDot={{ r: 4 }} />
                  <Bar dataKey="entrate" fill="#10b981" radius={[4, 4, 0, 0]} barSize={16} />
                  <Bar dataKey="uscite" fill="#f43f5e" radius={[4, 4, 0, 0]} barSize={16} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Il grafico fa vedere l'andamento, la tabella fa leggere i numeri: chiusa
            di default, perché la cassa mese per mese si guarda quando serve. */}
        {serieMensile.length >= 2 && (
          <details className="rounded-lg border" open={serieMensile.length <= 12}>
            <summary className="cursor-pointer list-none px-3 py-2 text-[13px] font-medium marker:hidden">
              {t("Cash flow mese per mese")}
              <span className="ml-1.5 font-normal text-muted-foreground">{t("apri un mese per vedere i movimenti")}</span>
            </summary>
            <div className="overflow-x-auto border-t px-3 pb-2">
              <div className="flex justify-end pt-1.5"><SceltaColonne colonne={tab.scelta} compatto /></div>
              <table className="w-full min-w-[420px] text-[13px]" aria-label={t("Cash flow mese per mese")}>
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">{tab.teste()}</tr>
                </thead>
                <tbody>
                  {tab.ordina(serieMensile).map((m) => {
                    const apribile = m.movimenti.length > 0;
                    const aperto = meseAperto === m.ym;
                    return (
                      <Fragment key={m.ym}>
                        <tr className="border-t">{tab.celle({
                          mese: <th scope="row" className="py-1.5 text-left font-normal">
                            {apribile ? (
                              <button type="button" className="flex items-center gap-1" aria-expanded={aperto} onClick={() => setMeseAperto(aperto ? null : m.ym)}>
                                {aperto ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                                {m.label}
                              </button>
                            ) : m.label}
                          </th>,
                          incassi: <td className="py-1.5 pl-3 text-right tabular-nums">{m.entrate > 0 ? formatCurrency(m.entrate) : "—"}</td>,
                          uscite: <td className="py-1.5 pl-3 text-right tabular-nums">{m.uscite > 0 ? formatCurrency(m.uscite) : "—"}</td>,
                          saldo: <td className={`py-1.5 pl-3 text-right font-medium tabular-nums ${m.saldo < 0 ? "text-red-700 dark:text-red-400" : "text-foreground"}`}>
                            {m.saldo < 0 ? "−" : ""}{formatCurrency(Math.abs(m.saldo))}
                          </td>,
                        })}</tr>
                        {aperto && m.movimenti.map((mov, i) => (
                          <tr key={`${m.ym}-${i}`} className="border-t bg-slate-50/60 text-[12px] dark:bg-muted/20">{tab.celle({
                            mese: <th scope="row" className="py-1 pl-5 text-left font-normal text-muted-foreground">
                              {fmtData(mov.date)} · {t(VOCE_CASSA[mov.voce])}
                            </th>,
                            incassi: <td className="py-1 pl-3 text-right tabular-nums text-emerald-700">{mov.in > 0 ? formatCurrency(mov.in) : ""}</td>,
                            uscite: <td className="py-1 pl-3 text-right tabular-nums text-rose-700">{mov.out > 0 ? formatCurrency(mov.out) : ""}</td>,
                          })}</tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {t("Cassa a fine mese: il cumulato di quello che è entrato meno quello che è uscito, mese dopo mese. Sotto zero il cantiere lo stai finanziando tu.")}
              </p>
            </div>
          </details>
        )}

        </div>
        {scenarioMateriali && (
          <details className="rounded-lg border">
            <summary className="cursor-pointer list-none px-3 py-2 text-[13px] font-medium marker:hidden">
              {t("E se paghi i materiali prima di incassare?")}
              <span className="ml-1.5 font-normal text-muted-foreground">{t("scenario sui soli materiali")}</span>
            </summary>
            <div className="border-t px-3 py-2">{scenarioMateriali}</div>
          </details>
        )}

        {/* Eseguito vs incassato: il credito invisibile del manuale */}
        {avanzamentoPct != null && avanzamentoPct > 0 && cashTotalGross > 0 && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            {avanzamentoPct - incassataPct >= 10 ? (
              <TrendingDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-500" />
            ) : null}
            <span>
              {t("Lavori")} <strong className="text-foreground">{alPct(avanzamentoPct, t)}</strong>{t(", incassato il")}{" "}
              <strong className="text-foreground">{Math.round(incassataPct)}%</strong>
              {t(" · Avanzamento operativo e incassi possono seguire tempi diversi.")}
            </span>
          </p>
        )}
        <p className="text-[11px] text-muted-foreground max-sm:hidden">{recorded ? t("Movimenti di prima nota registrati. I costi della squadra non sono automaticamente pagamenti.") : t("Pagamenti manuali con data effettiva. Verifica i movimenti in prima nota.")}</p>
      </CardContent>
    </Card>
  );
}
