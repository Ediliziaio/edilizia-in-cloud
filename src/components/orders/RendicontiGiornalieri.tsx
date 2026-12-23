import { useAuth } from "@/contexts/AuthContext";
/**
 * Cantiere → Rapportini → Rendiconti al committente: il foglio per il committente, più rendiconti anche nello stesso
 * giorno, coi prezzi. Nasce prendendo le voci di tutti i rapportini di quel giorno, o si scrive a mano;
 * i confermati entrano nel rendiconto del periodo (Finanza → Rendiconto).
 *
 * 28/11/2026: stessa veste dell'elenco dei rapportini — tessera del giorno, colpo d'occhio in testa,
 * filtri (stato, lavori o trasporti, mese, testo), un titolo per mese, una riga per rendiconto — perché
 * le due schede della commessa si usino allo stesso modo. In testa i due documenti nuovi («Rendiconto
 * lavori», «Rendiconto trasporti») e «Crea documento PDF» di tutti quelli che si stanno guardando.
 * Senza il permesso sugli importi la scheda dice perché non mostra l'elenco.
 */
import { refreshRendicontoQueries } from "@/lib/orders/refreshRendicontoQueries";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, Plus, Search, Truck, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { cn } from "@/lib/utils";
import {
  elencoRendiconti, salvaRendiconto, rendicontiDaRapportini, riassuntoTestata,
  type EsitoDaRapportini, type RendicontoGiornaliero, type StatoRendiconto,
} from "@/lib/rendiconti/rendicontiGiornalieri";
import {
  FILTRI_RENDICONTI_VUOTI, filtraRendiconti, filtriRendicontiAttivi,
  type FiltriRendiconti, type FiltroStatoRendiconto, type FiltroTipoRendiconto,
} from "@/lib/rendiconti/filtriRendiconti";
import { fmtSafeDate } from "@/components/orders/TesseraGiorno";
import { PulsantePdfRendiconto } from "@/components/orders/PulsantePdfRendiconto";
import { PulsantePdfRendicontiPeriodo } from "@/components/orders/PulsantePdfRendicontiPeriodo";
import { RendicontoGiornalieroEditor } from "@/components/orders/RendicontoGiornalieroEditor";

const oggi = () => new Date().toLocaleDateString("en-CA");

/** Il colore della tessera dice a che punto è il rendiconto, come per i rapportini. */
const TESSERA_STATO: Record<StatoRendiconto, string> = {
  confermato: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  bozza: "bg-slate-100 text-slate-700 ring-slate-200",
  annullato: "bg-red-50 text-red-800 ring-red-200",
};

export function RendicontiGiornalieri({ orderId, apriId, onApriConsumato }: {
  orderId: string;
  /** Un rendiconto da aprire subito (arriva da «Crea il rendiconto di questo giorno»). */
  apriId?: string | null;
  onApriConsumato?: () => void;
}) {
  const tr = useT();
  const qc = useQueryClient();
  const companyId = useAuth().effectiveCompany?.id;
  const { canViewOrderAmounts, canEditOrders } = usePermissions();
  const [aperto, setAperto] = useState<{ id: string | null; trasporti?: boolean } | null>(null);
  const [esito, setProva] = useState<(EsitoDaRapportini & {ordine:string; dal:string; al:string}) | null>(null);
  const [periodo, setPeriodo] = useState({dal:"", al:""});
  const prova = esito?.ordine === orderId ? esito : null;
  const aggiornato = prova && periodo.dal === prova.dal && periodo.al === prova.al;
  const invertito = !!periodo.dal && !!periodo.al && periodo.al < periodo.dal;
  // «Nuovo rendiconto» chiede prima il giorno: ogni apertura crea un documento distinto, anche nello stesso giorno.
  const [scegliGiorno, setScegliGiorno] = useState<{ data: string; trasporti: boolean; richiestaId: string } | null>(null);
  const [filtri, setFiltri] = useState<FiltriRendiconti>(FILTRI_RENDICONTI_VUOTI);
  const [quanti, setQuanti] = useState(10);
  const cambiaFiltri = (patch: Partial<FiltriRendiconti>) => { setFiltri((f) => ({ ...f, ...patch })); setQuanti(10); };

  const [apriVisto, setApriVisto] = useState<string | null>(null);
  if ((apriId ?? null) !== apriVisto) {
    setApriVisto(apriId ?? null);
    if (apriId) setAperto({ id: apriId });
  }
  useEffect(() => { if (apriId) onApriConsumato?.(); }, [apriId, onApriConsumato]);

  const elenco = useQuery({
    queryKey: ["rendiconti-giornalieri", orderId],
    enabled: canViewOrderAmounts,
    queryFn: () => elencoRendiconti(orderId),
  });
  const righe = useMemo(() => elenco.data ?? [], [elenco.data]);

  const calcola = useMutation({
    mutationFn: async (date: typeof periodo) => ({
      ...await rendicontiDaRapportini(orderId, true, date.dal || null, date.al || null), ...date, ordine:orderId,
    }),
    onSuccess: risultato => {
      setPeriodo({dal:risultato.dal, al:risultato.al});
      setProva(risultato);
    },
    onError: (e) => toast.error(messaggioErrore(e, tr("Controllo non riuscito"))),
  });
  const apriGiorno = useMutation({
    mutationFn: (s: { data: string; trasporti: boolean; richiestaId: string }) => salvaRendiconto({ order_id: orderId, data: s.data, descrizione_lavori: "", note: "", righe: [], richiesta_id: s.richiestaId }).then((id) => ({ r: { id, aggiunti: 0, rapportini: 0 }, trasporti: s.trasporti })),
    onSuccess: ({ r, trasporti }) => {
      setScegliGiorno(null);
      if (r.aggiunti > 0) toast.success(tr("Prese le voci di {n} rapportini", { n: r.rapportini }));
      refreshRendicontoQueries(qc, orderId, companyId);
      setAperto({ id: r.id, trasporti });
    },
    onError: (e) => toast.error(messaggioErrore(e, tr("Rendiconto non aperto"))),
  });
  const crea = useMutation({
    mutationFn: () => {
      if (!prova || !aggiornato || invertito || !canEditOrders || !canViewOrderAmounts) throw new Error(tr("Controllo non riuscito"));
      return rendicontiDaRapportini(orderId, false, prova.dal || null, prova.al || null);
    },
    onSuccess: (r) => {
      setProva(null);
      if (r.creati.length) toast.success(r.creati.length === 1 ? tr("1 rendiconto creato in bozza") : tr("{n} rendiconti creati in bozza", { n: r.creati.length }));
      else if (!r.errori?.length) toast.info(tr("Già fatti: {n}", { n: r.gia_fatti }));
      // Un rapportino difettoso non ferma gli altri: chi non è passato va detto, col motivo.
      if (r.errori?.length) toast.error(tr("{n} giorni non trasformati: {motivo}", { n: r.errori.length, motivo: r.errori[0].errore }));
      refreshRendicontoQueries(qc, orderId, companyId);
    },
    onError: (e) => toast.error(messaggioErrore(e, tr("Rendiconti non creati"))),
  });

  const conteggi = useMemo(() => {
    const c = { bozza: 0, confermato: 0, annullato: 0, trasporti: 0, totale: 0, confermatoEuro: 0 };
    for (const r of righe) {
      c[r.stato] += 1;
      if (r.n_trasporti > 0) c.trasporti += 1;
      if (r.stato !== "annullato") c.totale += r.totale;
      if (r.stato === "confermato") c.confermatoEuro += r.totale;
    }
    return c;
  }, [righe]);
  const mesi = useMemo(() => [...new Set(righe.map((r) => r.data.slice(0, 7)).filter(Boolean))], [righe]);
  const filtrati = useMemo(() => filtraRendiconti(righe, filtri), [righe, filtri]);

  // Un titolo per mese, col totale del mese: con molti giorni si trova il periodo senza leggerli tutti.
  const gruppi = useMemo(() => {
    const perMese = new Map<string, { totale: number; euro: number }>();
    for (const r of filtrati) {
      const m = r.data.slice(0, 7);
      const corrente = perMese.get(m) ?? { totale: 0, euro: 0 };
      corrente.totale += 1;
      if (r.stato !== "annullato") corrente.euro += r.totale;
      perMese.set(m, corrente);
    }
    const out: Array<{ mese: string; etichetta: string; totale: number; euro: number; righe: RendicontoGiornaliero[] }> = [];
    for (const r of filtrati.slice(0, quanti)) {
      const m = r.data.slice(0, 7);
      let gruppo = out[out.length - 1];
      if (!gruppo || gruppo.mese !== m) {
        gruppo = { mese: m, etichetta: fmtSafeDate(`${m}-01`, "LLLL yyyy"), ...(perMese.get(m) ?? { totale: 0, euro: 0 }), righe: [] };
        out.push(gruppo);
      }
      gruppo.righe.push(r);
    }
    return out;
  }, [filtrati, quanti]);

  // Ordinando col clic sulla testa i giorni si riordinano dentro il loro mese: i titoli dei mesi restano.
  const ORDINE_STATO: Record<StatoRendiconto, number> = { bozza: 0, confermato: 1, annullato: 2 };
  const tab = useTabellaAScelta<RendicontoGiornaliero>("commessa_rendiconti_giornalieri", [
    { chiave: "giorno", titolo: tr("Giorno"), prima: true, classe: "w-28 px-3", valore: (r) => r.data },
    { chiave: "numero", titolo: tr("N."), destra: true, classe: "w-12", valore: (r) => r.numero },
    { chiave: "lavori", titolo: tr("Lavori"), valore: (r) => r.descrizione_lavori?.trim() || null },
    { chiave: "contenuto", titolo: tr("Contenuto"), classe: "w-40 max-md:hidden", valore: (r) => r.righe },
    { chiave: "origine", titolo: tr("Origine"), classe: "w-44 max-lg:hidden", valore: (r) => r.rapportini },
    { chiave: "totale", titolo: tr("Totale"), destra: true, classe: "w-28", valore: (r) => r.totale },
    { chiave: "stato", titolo: tr("Stato"), classe: "w-24", valore: (r) => ORDINE_STATO[r.stato] },
    { chiave: "pdf", titolo: tr("PDF"), ultima: true, destra: true, classe: "w-16" },
  ]);

  if (!canViewOrderAmounts) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        {tr("I rendiconti hanno i prezzi: per vederli serve il permesso «Venduto e importi». Chiedilo al titolare.")}
      </p>
    );
  }

  const nomeStato: Record<StatoRendiconto, string> = { bozza: tr("Bozza"), confermato: tr("Confermato"), annullato: tr("Annullato") };
  const colore: Record<StatoRendiconto, string> = {
    bozza: "border-slate-300 bg-slate-100 text-slate-600",
    confermato: "border-green-600 bg-green-600 text-white",
    annullato: "border-red-300 bg-red-50 text-red-600",
  };

  return (
    <Card>
      <CardHeader className="gap-4 pb-3 max-sm:p-3 max-sm:pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4" />
          {tr("Rendiconti al committente")} ({elenco.isLoading ? "…" : elenco.isError ? "—" : righe.length})
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {canEditOrders && (
            <>
              <Button size="sm" className="h-9" onClick={() => setScegliGiorno({ richiestaId: crypto.randomUUID(), data: oggi(), trasporti: false })}>
                <Plus className="mr-1.5 h-4 w-4" />{tr("Rendiconto lavori")}
              </Button>
              <Button size="sm" variant="outline" className="h-9" onClick={() => setScegliGiorno({ richiestaId: crypto.randomUUID(), data: oggi(), trasporti: true })}>
                <Truck className="mr-1.5 h-4 w-4" />{tr("Rendiconto trasporti")}
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5" disabled={calcola.isPending} onClick={() => {
                const mese = filtri.mese;
                calcola.mutate(mese ? {dal:mese+"-01", al:new Date(Date.UTC(Number(mese.slice(0,4)), Number(mese.slice(5)), 0)).toISOString().slice(0,10)} : {dal:"", al:""});
              }}>
                {calcola.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}{tr("Crea dai rapportini")}
              </Button>
            </>
          )}
          {!elenco.isLoading && !elenco.isError && righe.length > 0 && (
            <PulsantePdfRendicontiPeriodo orderId={orderId} rendiconti={filtrati} />
          )}
        </div>
        {/* Colpo d'occhio: quanto è stato rendicontato, cosa aspetta la conferma, l'ultimo giorno. */}
        {!elenco.isLoading && !elenco.isError && righe.length > 0 && (
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            <div>
              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{tr("Rendicontato")}</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">{formatCurrency(conteggi.totale)}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{tr("Confermato")}</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-emerald-700">{formatCurrency(conteggi.confermatoEuro)}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{tr("Da confermare")}</dt>
              <dd className={cn("mt-0.5 text-lg font-bold tabular-nums", conteggi.bozza > 0 ? "text-amber-700" : "text-emerald-700")}>
                {conteggi.bozza > 0 ? conteggi.bozza : tr("Nessuno")}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{tr("Ultimo rendiconto")}</dt>
              <dd className="mt-0.5 text-lg font-bold text-slate-900">{fmtSafeDate(righe[0]?.data, "d MMM yyyy")}</dd>
            </div>
          </dl>
        )}
      </CardHeader>
      <CardContent className="max-sm:p-3 max-sm:pt-0">
        {elenco.isLoading ? (
          <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : elenco.isError ? (
          <div role="alert" className="space-y-2 text-sm">
            <p>{messaggioErrore(elenco.error, tr("Elenco non caricato"))}</p>
            <Button variant="outline" onClick={() => void elenco.refetch()}>{tr("Riprova")}</Button>
          </div>
        ) : righe.length === 0 ? (
          <p className="-mt-2 text-xs text-muted-foreground">{tr("Nessun rendiconto. Aprine uno per il giorno, o crealo dai rapportini già scritti.")}</p>
        ) : (
          <div className="space-y-4">
            <div role="search" aria-label={tr("Filtra i rendiconti")} className="space-y-2 rounded-lg border bg-slate-50/60 p-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ["tutti", tr("Tutti"), righe.length],
                  ["bozza", tr("Bozze"), conteggi.bozza],
                  ["confermato", tr("Confermati"), conteggi.confermato],
                  ["annullato", tr("Annullati"), conteggi.annullato],
                ] as Array<[FiltroStatoRendiconto, string, number]>).filter(([v, , n]) => v === "tutti" || n > 0 || filtri.stato === v).map(([v, etichetta, n]) => (
                  <button key={v} type="button" aria-pressed={filtri.stato === v} onClick={() => cambiaFiltri({ stato: v })}
                    className={cn("rounded-full border px-2.5 py-1 text-xs font-medium",
                      filtri.stato === v ? "border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40" : "border-border bg-white text-slate-700 hover:bg-slate-100")}>
                    {etichetta} <span className="tabular-nums opacity-70">{n}</span>
                  </button>
                ))}
                <span className="mx-1 h-5 w-px bg-border" aria-hidden />
                {([
                  ["tutti", tr("Tutti i tipi")],
                  ["lavori", tr("Lavori")],
                  ["trasporti", tr("Trasporti")],
                ] as Array<[FiltroTipoRendiconto, string]>).map(([v, etichetta]) => (
                  <button key={v} type="button" aria-pressed={filtri.tipo === v} onClick={() => cambiaFiltri({ tipo: v })}
                    className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium",
                      filtri.tipo === v ? "border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40" : "border-border bg-white text-slate-700 hover:bg-slate-100")}>
                    {v === "trasporti" && <Truck className="h-3 w-3" />}{etichetta}
                    {v === "trasporti" && <span className="tabular-nums opacity-70">{conteggi.trasporti}</span>}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[12rem] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input value={filtri.cerca} onChange={(e) => cambiaFiltri({ cerca: e.target.value })} placeholder={tr("Cerca nei lavori, nelle note o per numero…")}
                    aria-label={tr("Cerca nei rendiconti")} className="h-8 pl-8 text-sm" />
                </div>
                {mesi.length > 1 && (
                  <select value={filtri.mese} onChange={(e) => cambiaFiltri({ mese: e.target.value })} aria-label={tr("Mese dei rendiconti")}
                    className="h-8 rounded-md border bg-white px-2 text-sm">
                    <option value="">{tr("Tutti i mesi")}</option>
                    {mesi.map((m) => <option key={m} value={m}>{fmtSafeDate(`${m}-01`, "LLLL yyyy")}</option>)}
                  </select>
                )}
                {filtriRendicontiAttivi(filtri) && (
                  <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setFiltri(FILTRI_RENDICONTI_VUOTI); setQuanti(10); }}>
                    <X className="mr-1 h-3.5 w-3.5" />{tr("Togli i filtri")}
                  </Button>
                )}
              </div>
              {filtriRendicontiAttivi(filtri) && (
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {tr("{n} di {totale} rendiconti con questi filtri", { n: filtrati.length, totale: righe.length })}
                </p>
              )}
            </div>
            {filtrati.length === 0 && (
              <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">{tr("Nessun rendiconto con questi filtri.")}</p>
            )}
            {filtrati.length > 0 && (
              /* Una tabella vera: una riga per rendiconto, le stesse colonne per tutti, allineate.
                 I mesi sono righe di separazione dentro la stessa tabella, così le colonne non si
                 spostano passando da un mese all'altro. Sul telefono restano le colonne che contano. */
              <div className="overflow-x-auto rounded-lg border bg-card">
                <div className="flex justify-end border-b px-2 py-1"><SceltaColonne colonne={tab.scelta} compatto /></div>
                <table className="w-full table-fixed border-collapse text-sm">
                  <caption className="sr-only">{tr("Rendiconti al committente")}</caption>
                  <thead>
                    <tr className="border-b bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">{tab.teste("px-2 py-1.5 font-medium")}</tr>
                  </thead>
                  {gruppi.map((gruppo) => (
                    <tbody key={gruppo.mese}>
                      <tr className="border-y bg-slate-50/70">
                        <th scope="colgroup" colSpan={tab.quante} className="px-3 py-1 text-left">
                          <span className="flex items-center justify-between gap-3">
                            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">{gruppo.etichetta}</span>
                            <span className="text-xs font-normal text-slate-500">
                              <span className="tabular-nums">{formatCurrency(gruppo.euro)}</span>
                              <span className="ml-3">{tr(gruppo.totale === 1 ? "{n} rendiconto" : "{n} rendiconti", { n: gruppo.totale })}</span>
                            </span>
                          </span>
                        </th>
                      </tr>
                      {tab.ordina(gruppo.righe).map((r) => (
                        <tr key={r.id}
                          className={cn("cursor-pointer border-b last:border-b-0 align-middle hover:bg-slate-50 focus-within:bg-slate-50",
                            r.stato === "annullato" && "opacity-60")}>{tab.celle({
                          giorno: <td className="whitespace-nowrap px-3 py-1.5">
                            <button type="button" onClick={() => setAperto({ id: r.id })}
                              className="text-left tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                              <span className={cn("inline-block rounded px-1.5 py-0.5 font-medium ring-1", TESSERA_STATO[r.stato])}>
                                {fmtSafeDate(r.data, "dd/MM/yyyy")}
                              </span>
                            </button>
                          </td>,
                          numero: <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-xs text-muted-foreground">{r.numero}</td>,
                          lavori: <td className="overflow-hidden px-2 py-1.5">
                            <button type="button" onClick={() => setAperto({ id: r.id })}
                              className="flex w-full min-w-0 items-center gap-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                              <span dir="auto" className="truncate font-medium">{r.descrizione_lavori?.trim() || riassuntoTestata(r, tr)}</span>
                              {/* Da md in su lo dice la colonna «Contenuto»: qui il bollino ruberebbe
                                  spazio al titolo dei lavori. */}
                              {r.n_trasporti > 0 && (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1 text-[10px] text-blue-800 md:hidden">
                                  <Truck className="h-2.5 w-2.5" />{tr("Trasporti")}
                                </span>
                              )}
                            </button>
                          </td>,
                          contenuto: <td className="truncate whitespace-nowrap px-2 py-1.5 text-xs text-slate-600 max-md:hidden">
                            <span>{riassuntoTestata(r, tr)}</span>
                            <span className="ml-2 text-muted-foreground">{r.righe === 1 ? tr("1 riga") : tr("{n} righe", { n: r.righe })}</span>
                          </td>,
                          // Gli avvisi su una riga sola, corti: per esteso nel titolo, così la colonna
                          // dei lavori non si stringe per far posto a una frase.
                          origine: <td className="truncate whitespace-nowrap px-2 py-1.5 text-xs text-slate-600 max-lg:hidden">
                            {r.rapportini > 0 && <span className="mr-2">{r.rapportini === 1 ? tr("da 1 rapp.") : tr("da {n} rapp.", { n: r.rapportini })}</span>}
                            {r.rapportini_nuovi > 0 && (
                              <span className="mr-2 font-medium text-amber-700" title={tr("Rapportini di questo giorno non ancora dentro: aprilo e prendi le loro voci")}>
                                {r.rapportini_nuovi === 1 ? tr("1 nuovo") : tr("{n} nuovi", { n: r.rapportini_nuovi })}
                              </span>
                            )}
                            {r.rapportini_ritirati > 0 && (
                              <span className="mr-2 font-medium text-red-700" title={tr("Rapportini rifiutati o annullati dopo: aprilo e controlla le righe")}>
                                {r.rapportini_ritirati === 1 ? tr("1 rifiutato dentro") : tr("{n} rifiutati dentro", { n: r.rapportini_ritirati })}
                              </span>
                            )}
                            {r.senza_prezzo > 0 && <span className="mr-2 font-medium text-amber-700">{tr("{n} senza prezzo", { n: r.senza_prezzo })}</span>}
                            {r.sal_id && <span className="text-blue-800" title={tr("Il giorno è dentro il rendiconto del periodo: non si modifica più")}>{tr("nel periodo")}</span>}
                          </td>,
                          totale: <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{formatCurrency(r.totale)}</td>,
                          stato: <td className="whitespace-nowrap px-2 py-1.5">
                            <span className={cn("rounded border px-1.5 text-[10px]", colore[r.stato])}>{nomeStato[r.stato]}</span>
                          </td>,
                          pdf: <td className="whitespace-nowrap px-2 py-1.5 text-right">
                            {r.stato !== "annullato" && <PulsantePdfRendiconto rendicontoId={r.id} className="h-7 px-2 text-xs" />}
                          </td>,
                        })}</tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
            )}
            {filtrati.length > 10 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {tr("Mostrati {visibili} di {totale} rendiconti", { visibili: Math.min(quanti, filtrati.length), totale: filtrati.length })}
                </p>
                {quanti < filtrati.length && <Button variant="outline" size="sm" onClick={() => setQuanti((n) => n + 10)}>{tr("Mostra altri 10")}</Button>}
              </div>
            )}
          </div>
        )}
      </CardContent>

      {aperto && (
        <RendicontoGiornalieroEditor key={aperto.id ?? "nuovo"} orderId={orderId} rendicontoId={aperto.id} puoModificare={canEditOrders}
          partiDaTrasporti={aperto.trasporti}
          onClose={() => { setAperto(null); void qc.invalidateQueries({ queryKey: ["rendiconti-giornalieri", orderId] });
      void qc.invalidateQueries({ queryKey: ["hr-commessa-ore", orderId] }); }} />
      )}

      <Dialog open={scegliGiorno !== null} onOpenChange={(o) => { if (!o) setScegliGiorno(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{scegliGiorno?.trasporti ? tr("Nuovo rendiconto trasporti") : tr("Nuovo rendiconto del giorno")}</DialogTitle>
            <DialogDescription>
              {scegliGiorno?.trasporti
                ? tr("Un viaggio per riga: carico, scarico, mezzo e km. Se quel giorno ci sono rapportini, il rendiconto prende le loro voci.")
                : tr("Se quel giorno ci sono rapportini, il rendiconto prende le loro voci.")}
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-1 text-xs text-muted-foreground">{tr("Giorno")}
            <Input type="date" aria-label={tr("Giorno")} className="h-9 w-40" value={scegliGiorno?.data ?? ""}
              onChange={(e) => setScegliGiorno((s) => (s ? { ...s, data: e.target.value } : s))} />
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setScegliGiorno(null)}>{tr("Annulla")}</Button>
            <Button type="button" size="sm" disabled={!scegliGiorno?.data || apriGiorno.isPending} onClick={() => scegliGiorno && apriGiorno.mutate(scegliGiorno)}>
              {apriGiorno.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{tr("Apri")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!prova} onOpenChange={(o) => { if (!o && !crea.isPending && !calcola.isPending) setProva(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Crea dai rapportini")}</DialogTitle>
            <DialogDescription>
              {!aggiornato ? tr("Ricalcola") : prova && (prova.da_creare > 0 || prova.da_aggiornare > 0)
                ? [
                    prova.da_creare === 1 ? tr("Creo 1 rendiconto") : tr("Creo {n} rendiconti, uno per giorno", { n: prova.da_creare }),
                    prova.da_aggiornare === 1 ? tr("aggiorno 1 bozza.") : tr("aggiorno {m} bozze.", { m: prova.da_aggiornare }),
                  ].join("; ")
                : tr("Non c'è niente da creare.")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {(["dal","al"] as const).map(k => <label key={k} className="min-w-0 text-sm">
              {k === "dal" ? tr("Dal") : tr("Al")}
              <Input type="date" disabled={calcola.isPending || crea.isPending} value={periodo[k]} aria-invalid={invertito}
                onChange={e => setPeriodo({...periodo,[k]:e.target.value})} />
            </label>)}
          </div>
          {invertito && <p role="alert" className="text-sm text-destructive">{tr("Verifica i dati prima di salvare.")}</p>}
          {prova && aggiornato && (
            <ul className="space-y-0.5 text-sm text-muted-foreground">
              <li>{tr("Giorni con rapportini: {n}", { n: prova.giorni })}</li>
              <li>{tr("Da creare: {n}", { n: prova.da_creare })}</li>
              <li>{tr("Da aggiornare: {n}", { n: prova.da_aggiornare })}</li>
              <li>{tr("Già fatti: {n}", { n: prova.gia_fatti })}</li>
            </ul>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" disabled={calcola.isPending || crea.isPending} onClick={() => setProva(null)}>{tr("Chiudi")}</Button>
            {!aggiornato ? <Button type="button" size="sm" disabled={calcola.isPending || invertito} onClick={() => calcola.mutate(periodo)}>{tr("Ricalcola")}</Button> :
            <Button type="button" size="sm" disabled={!prova || (prova.da_creare === 0 && prova.da_aggiornare === 0) || crea.isPending} onClick={() => crea.mutate()}>
              {crea.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{tr("Crea")}
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
