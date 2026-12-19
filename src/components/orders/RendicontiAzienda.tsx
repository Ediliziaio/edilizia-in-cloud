import { PdfMultiplo } from "@/components/orders/PdfMultiplo";
/**
 * Commesse → Rapportini → Rendiconti: i rendiconti giornalieri di TUTTE le commesse, senza entrare
 * nelle singole. Stessa riga della scheda della commessa, più cantiere e committente. Il popup è lo
 * stesso editor (`RendicontoGiornalieroEditor`). Il periodo vive nell'URL (rap_periodo, rap_mese,
 * rap_da, rap_a) come per i rapportini.
 */
import { lazy, Suspense, useMemo, useState } from "react";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, ChevronLeft, ChevronRight, FileText, Loader2, RefreshCcw, Search, Wand2, X } from "lucide-react";
import { SpostaRendiconto } from "./SpostaRendiconto";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { RendicontoGiornalieroEditor } from "@/components/orders/RendicontoGiornalieroEditor";
import { PulsantePdfRendiconto } from "@/components/orders/PulsantePdfRendiconto";
import { RiepilogoCommittentiRendiconti, type FiltroCommittente } from "@/components/orders/RiepilogoCommittentiRendiconti";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { TestataScheda, RICERCA_BARRA, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ScriviRendicontoScegliCommessa } from "@/components/orders/ScriviRendicontoScegliCommessa";
import { fmtSafeDate } from "@/components/orders/TesseraGiorno";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { campoWorkDay } from "@/lib/campo/workDay";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { meseValido, spostaMese } from "@/lib/orders/rapportiniMese";
import { intervalloRapportini, type PeriodoRapportini } from "@/lib/orders/periodoRapportini";
import { riassuntoTestata, type StatoRendiconto } from "@/lib/rendiconti/rendicontiGiornalieri";
import {
  chiaveCommittente, elencoRendicontiAzienda, filtraRendicontiAzienda, FILTRI_AZIENDA_VUOTI,
  type FiltriRendicontiAzienda, type RendicontoAzienda,
} from "@/lib/rendiconti/rendicontiAzienda";
import { situazioneFatturazione, type FiltroFatturazione, type Situazione } from "@/lib/rendiconti/riepilogoCommittenti";

const COLORE: Record<StatoRendiconto, string> = {
  bozza: "border-slate-300 bg-slate-100 text-slate-600",
  confermato: "border-green-600 bg-green-600 text-white",
  annullato: "border-red-300 bg-red-50 text-red-600",
};
const VUOTO: RendicontoAzienda[] = [];
const RendicontiPeriodoAzienda = lazy(() => import("@/components/orders/RendicontiPeriodoAzienda"));
const StoricoRendicontiPeriodo = lazy(() => import("@/components/orders/StoricoRendicontiPeriodo"));
type VistaRendiconti = "elenco" | "committenti" | "dafatturare" | "storico";

/**
 * «Per committente» risponde a «cosa ha già fatturato e cosa no», senza aprire le commesse: un clic su un
 * numero torna all'elenco con quel committente (o quella commessa) e quella situazione già filtrati.
 */
export default function RendicontiAzienda() {
  const tr = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { canViewOrderAmounts, canEditOrders } = usePermissions();
  const [params, setParams] = useSearchParams();
  const oggi = campoWorkDay();
  const meseCorrente = oggi.slice(0, 7);
  const richiesto = params.get("rap_mese");
  const mese = meseValido(richiesto) && richiesto <= meseCorrente ? richiesto : meseCorrente;
  const pr = params.get("rap_periodo");
  const periodo: PeriodoRapportini = ["tutti", "mese", "ultimi30", "anno", "personalizzato"].includes(pr ?? "") ? pr as PeriodoRapportini : "mese";
  const intervalloScelto = intervalloRapportini(periodo, oggi, mese, params.get("rap_da") ?? "", params.get("rap_a") ?? "");
  const imposta = (patch: Record<string, string | null>) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    return next;
  }, { replace: true });

  const [filtri, setFiltri] = useState<FiltriRendicontiAzienda>(FILTRI_AZIENDA_VUOTI);
  const rv = params.get("rap_rvista");
  const vista: VistaRendiconti = rv === "committenti" || rv === "dafatturare" || rv === "storico" ? rv : "elenco";
  const [daRapportini, setDaRapportini] = useState(false);
  // «Cosa è fatturato e cosa no» ha senso su tutto: alla prima apertura il riepilogo parte da «Tutti i periodi».
  const setVista = (v: VistaRendiconti) => imposta({ rap_rvista: v === "elenco" ? null : v });
  /** «Cosa è fatturato e cosa no» si guarda su tutto: il periodo filtra solo l'Elenco, e non si tocca
   *  `rap_periodo`, che è dei Rapportini. */
  const intervallo = vista === "elenco" ? intervalloScelto : { da: null, a: null };
  const [sposta, setSposta] = useState<RendicontoAzienda | null>(null);
  const [aperto, setAperto] = useState<{ id: string; orderId: string } | null>(null);

  const lettura = useQuery({
    queryKey: ["rendiconti-azienda", companyId, intervallo?.da ?? null, intervallo?.a ?? null],
    enabled: !!companyId && canViewOrderAmounts && !!intervallo,
    queryFn: () => elencoRendicontiAzienda(companyId!, intervallo?.da ?? null, intervallo?.a ?? null),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const righe = lettura.data ?? VUOTO;
  const filtrati = useMemo(() => filtraRendicontiAzienda(righe, filtri), [righe, filtri]);

  const opzioniCantieri = useMemo(() => {
    const m = new Map<string, string>();
    const n = new Map<string, number>();
    for (const r of righe) {
      if (filtri.committente && chiaveCommittente(r) !== filtri.committente) continue;
      n.set(r.order_id, (n.get(r.order_id) ?? 0) + 1);
      m.set(r.order_id, r.commessa_codice ? `${r.commessa_nome} · ${r.commessa_codice}` : r.commessa_nome);
    }
    return [{ value: "", label: tr("Cantieri") }, ...[...m].map(([value, label]) => ({ value, label: label + " (" + n.get(value) + ")" })).sort((a, b) => a.label.localeCompare(b.label, "it"))];
  }, [righe, tr, filtri.committente]);
  const opzioniCommittenti = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of righe) m.set(chiaveCommittente(r), r.committente_nome);
    return [{ value: "", label: tr("Committenti") }, ...[...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "it"))];
  }, [righe, tr]);

  const tot = useMemo(() => {
    let euro = 0, bozze = 0, senzaPrezzo = 0, vivi = 0;
    for (const r of filtrati) {
      if (r.stato !== "annullato") { euro += r.totale; vivi += 1; }
      if (r.stato === "bozza") bozze += 1;
      if (r.stato !== "annullato") senzaPrezzo += r.senza_prezzo;
    }
    return { euro, bozze, senzaPrezzo, vivi };
  }, [filtrati]);

  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  type Riga = (typeof filtrati)[number];
  const tab = useTabellaAScelta<Riga>("rendiconti_azienda", [
    { chiave: "giorno", titolo: tr("Giorno"), valore: (r) => r.data, prima: true, classe: "w-24" },
    { chiave: "numero", titolo: tr("N."), valore: (r) => r.numero, destra: true, classe: "w-10" },
    { chiave: "cantiere", titolo: tr("Cantiere"), valore: (r) => r.commessa_nome },
    { chiave: "committente", titolo: tr("Committente"), valore: (r) => r.committente_nome, classe: "w-36 max-md:hidden" },
    { chiave: "contenuto", titolo: tr("Contenuto"), classe: "w-36 max-lg:hidden" },
    { chiave: "righe", titolo: tr("Righe"), valore: (r) => r.righe, destra: true, classe: "w-12 max-xl:hidden" },
    { chiave: "fatturazione", titolo: tr("Fatturazione"), classe: "w-40 max-lg:hidden" },
    { chiave: "totale", titolo: tr("Totale"), valore: (r) => r.totale, destra: true, classe: "w-24" },
    { chiave: "stato", titolo: tr("Stato"), valore: (r) => r.stato, classe: "w-20" },
    { chiave: "pdf", titolo: tr("Azioni"), ultima: true, destra: true, classe: "w-32" },
  ]);

  if (!canViewOrderAmounts) {
    return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
      {tr("I rendiconti hanno i prezzi: per vederli serve il permesso «Venduto e importi». Chiedilo al titolare.")}
    </p>;
  }
  const nomeStato: Record<StatoRendiconto, string> = { bozza: tr("Bozza"), confermato: tr("Confermato"), annullato: tr("Annullato") };
  const filtriAttivi = !!(filtri.cantiere || filtri.committente || filtri.stato || filtri.fatturazione || filtri.tipo || filtri.cerca.trim());
  const nomeFatturazione: Record<FiltroFatturazione, string> = {
    validi: tr("Tutti tranne gli annullati"), da_fatturare: tr("Da fatturare"), bozza: tr("In bozza"),
    da_sal: tr("Da mettere nel rendiconto"), nel_sal: tr("Nel rendiconto, da fatturare"), fatturato: tr("Fatturato"),
  };
  const nomeSal: Record<string, string> = { bozza: tr("in bozza"), inviato: tr("inviato"), approvato: tr("approvato"), fatturato: tr("fatturato") };
  /** A che punto è col committente: la stessa parola della vista «Per committente», più lo stato del periodo. */
  const VESTE_SITUAZIONE: Record<Situazione, string> = {
    bozza: "border-slate-300 bg-slate-50 text-slate-600",
    da_sal: "border-amber-300 bg-amber-50 text-amber-800",
    nel_sal: "border-blue-300 bg-blue-50 text-blue-800",
    fatturato: "border-emerald-300 bg-emerald-50 text-emerald-800",
  };
  const nomeSituazione: Record<Situazione, string> = {
    bozza: tr("In bozza"), da_sal: tr("Da mettere nel rendiconto"), nel_sal: tr("Nel rendiconto"), fatturato: tr("Fatturato"),
  };
  const cellaFatturazione = (r: RendicontoAzienda) => {
    const s = situazioneFatturazione(r);
    if (!s) return <span className="text-slate-400">—</span>;
    return <span className={cn("rounded border px-1.5 py-0.5 text-[10px]", VESTE_SITUAZIONE[s])}>
      {nomeSituazione[s]}{s !== "bozza" && s !== "da_sal" && r.sal_stato ? ` · ${nomeSal[r.sal_stato] ?? r.sal_stato}` : ""}
    </span>;
  };
  const dalRiepilogo = (f: FiltroCommittente) => {
    setFiltri((prima) => ({ ...prima, committente: f.chiave ?? "", cantiere: f.orderId ?? "", fatturazione: f.situazione, stato: "", cerca: "" }));
    setVista("elenco");
  };
  const apri = (r: RendicontoAzienda) => setAperto({ id: r.id, orderId: r.order_id });

  const periodoEtichetta = vista !== "elenco" ? tr("Tutti i rendiconti") : periodo === "mese" ? tr("I rendiconti del mese") : periodo === "tutti" ? tr("Tutti i rendiconti") : periodo === "ultimi30" ? tr("Ultimi 30 giorni") : periodo === "anno" ? tr("Quest’anno") : `${intervallo?.da ?? ""} → ${intervallo?.a ?? ""}`;
  const caricato = !!intervallo && !lettura.isLoading && !lettura.isError;

  return (
    <div className="space-y-3">
      {companyId && sposta && canEditOrders && <SpostaRendiconto key={companyId + sposta.id} companyId={companyId} documento={sposta} chiudi={() => setSposta(null)} />}
      {/* Stessa testata dei rapportini: titolo, periodo e mese, «Scrivi rendiconto» e nel «⋯» «Crea dai rapportini». */}
      <TestataScheda
        titolo={tr("Rendiconti")}
        nuovo={canEditOrders ? <ScriviRendicontoScegliCommessa daRapportini={daRapportini} onDaRapportiniChange={setDaRapportini} /> : undefined}
        altre={canEditOrders ? [{ etichetta: tr("Crea dai rapportini"), icona: Wand2, onSelect: () => setDaRapportini(true) }] : undefined}
        azioni={<>
          {lettura.isFetching && !lettura.isLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={tr("Aggiornamento")} />}
          {/* Il periodo filtra l'Elenco; «Per committente» e «Da fatturare» guardano sempre tutto. */}
          {vista === "elenco" && <OfficeSelect label={tr("Periodo")} value={periodo} onValueChange={(v) => imposta({ rap_periodo: v, rap_giorno: null, rap_da: null, rap_a: null })}
            options={[{ value: "tutti", label: tr("Tutti i periodi") }, { value: "ultimi30", label: tr("Ultimi 30 giorni") }, { value: "mese", label: tr("Mese") }, { value: "anno", label: tr("Quest’anno") }, { value: "personalizzato", label: tr("Periodo personalizzato") }]}
            className="h-8 w-44 text-xs max-sm:w-auto max-sm:flex-1" />}
          {vista === "elenco" && periodo === "personalizzato" && <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label={tr("Dal giorno")} className="h-8 w-36 text-xs" value={params.get("rap_da") ?? ""} onChange={(e) => imposta({ rap_da: e.target.value })} />
            <span className="text-xs text-slate-500">{tr("al")}</span>
            <Input type="date" aria-label={tr("Al giorno")} className="h-8 w-36 text-xs" value={params.get("rap_a") ?? ""} onChange={(e) => imposta({ rap_a: e.target.value })} />
          </div>}
          {vista === "elenco" && periodo === "mese" && mese !== meseCorrente && (
            <Button variant="ghost" size="sm" className="h-8 px-2.5 text-xs" onClick={() => imposta({ rap_periodo: "mese", rap_mese: null })}>{tr("Questo mese")}</Button>
          )}
          {vista === "elenco" && periodo === "mese" && <div className="flex items-center rounded-lg border border-slate-200 bg-white max-sm:shrink-0">
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Mese precedente")} onClick={() => imposta({ rap_mese: spostaMese(mese, -1) })}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="min-w-[8rem] text-center text-xs font-semibold text-slate-900 max-sm:min-w-[7rem]" aria-live="polite">{fmtSafeDate(`${mese}-01`, "LLLL yyyy")}</span>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Mese successivo")} disabled={mese >= meseCorrente} onClick={() => imposta({ rap_mese: spostaMese(mese, 1) })}><ChevronRight className="h-4 w-4" /></Button>
          </div>}
        </>}
      />

      {vista === "dafatturare" || vista === "storico" ? null : !intervallo ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{tr("Scegli una data iniziale e una finale valide. La data finale deve essere uguale o successiva a quella iniziale.")}</p>
        : lettura.isLoading ? <Skeleton className="h-64 w-full rounded-xl" />
        : lettura.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {messaggioErrore(lettura.error, tr("Elenco non caricato"))}
            <Button variant="outline" size="sm" onClick={() => void lettura.refetch()}><RefreshCcw className="mr-1.5 h-3.5 w-3.5" />{tr("Riprova")}</Button>
          </div>
        ) : null}

      {caricato && vista !== "dafatturare" && vista !== "storico" && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <OperationalSummary embedded compatto fascia label={tr("Riepilogo rendiconti")} title={periodoEtichetta} icon={FileText}>
            <OperationalSummaryMetric label={tr("Rendiconti")} value={String(tot.vivi)} hint={tot.vivi !== filtrati.length ? tr("Gli annullati non si contano") : undefined} />
            <OperationalSummaryMetric label={tr("Totale")} value={formatCurrency(tot.euro)} />
            <OperationalSummaryMetric label={tr("Da confermare")} value={String(tot.bozze)} tone={tot.bozze > 0 ? "amber" : undefined} />
            {tot.senzaPrezzo > 0 && <OperationalSummaryMetric label={tr("Righe senza prezzo")} value={String(tot.senzaPrezzo)} tone="amber" />}
          </OperationalSummary>
        </section>
      )}

      {(caricato || vista === "dafatturare" || vista === "storico") && (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-2">
              {/* I filtri sono dell'elenco: il riepilogo per committente guarda sempre tutto il periodo. */}
              {vista === "elenco" && <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
              <div className={cn(RICERCA_BARRA, "max-sm:w-full")}>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input value={filtri.cerca} onChange={(e) => setFiltri((f) => ({ ...f, cerca: e.target.value }))} placeholder={tr("Cerca nei rendiconti")} aria-label={tr("Cerca nei rendiconti")} className="h-8 w-full pl-8 text-xs" />
              </div>
              <OfficeSelect label={tr("Cantiere")} value={filtri.cantiere} onValueChange={(v) => setFiltri((f) => ({ ...f, cantiere: v }))} options={opzioniCantieri} className="h-8 w-36 text-xs max-sm:flex-1" />
              <OfficeSelect label={tr("Committente")} value={filtri.committente} onValueChange={(v) => setFiltri((f) => ({ ...f, committente: v, cantiere: !v || righe.some(r => r.order_id === f.cantiere && chiaveCommittente(r) === v) ? f.cantiere : "" }))} options={opzioniCommittenti} className="h-8 w-40 text-xs max-sm:flex-1" />
              <OfficeSelect label={tr("Stato")} value={filtri.stato} onValueChange={(v) => setFiltri((f) => ({ ...f, stato: v as FiltriRendicontiAzienda["stato"] }))} className={cn(TENDINA_STATO_BARRA, "w-32 max-sm:flex-1")}
                options={[{ value: "", label: tr("Stati") }, { value: "bozza", label: tr("Bozza") }, { value: "confermato", label: tr("Confermato") }, { value: "annullato", label: tr("Annullato") }]} />
              <OfficeSelect label={tr("Tipo")} value={filtri.tipo} onValueChange={(v) => setFiltri((f) => ({ ...f, tipo: v as FiltriRendicontiAzienda["tipo"] }))} className="h-8 w-32 text-xs max-sm:flex-1"
                options={[{ value: "", label: tr("Tipo") }, { value: "lavori", label: tr("Solo lavori") }, { value: "trasporti", label: tr("Solo trasporti") }]} />
              <OfficeSelect label={tr("Fatturazione")} value={filtri.fatturazione} onValueChange={(v) => setFiltri((f) => ({ ...f, fatturazione: v as FiltriRendicontiAzienda["fatturazione"] }))} className="h-8 w-40 text-xs max-sm:flex-1"
                options={[{ value: "", label: tr("Fatturazione") }, ...(Object.entries(nomeFatturazione) as Array<[FiltroFatturazione, string]>).map(([value, label]) => ({ value, label }))]} />
              {filtriAttivi && <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setFiltri(FILTRI_AZIENDA_VUOTI)}><X className="mr-1 h-3.5 w-3.5" />{tr("Togli i filtri")}</Button>}
              <SceltaColonne colonne={tab.scelta} compatto />
              </div>}
              {vista === "elenco" && <PdfMultiplo key={companyId + JSON.stringify([filtri, intervallo])} tipo="rendiconti" righe={tab.ordina(filtrati).filter(r => r.stato !== "annullato" && r.righe > 0).map(r => ({
                id: r.id, rendiconto: r, label: [fmtSafeDate(r.data, "dd/MM/yyyy"), "N. " + r.numero, r.commessa_nome, r.committente_nome, r.stato].join(" · "),
              }))} />}
              <div role="group" aria-label={tr("Dividi i rendiconti")} className="ml-auto flex max-w-full gap-1 overflow-x-auto rounded-lg p-0.5 [scrollbar-width:none] max-sm:ml-0">
                {([["elenco", tr("Elenco")], ["committenti", tr("Per committente")], ["dafatturare", tr("Da fatturare")], ["storico", tr("Storico mensili")]] as const).map(([id, etichetta]) => (
                  <button key={id} type="button" aria-pressed={vista === id} onClick={() => setVista(id)}
                    className={cn("shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs transition-colors", vista === id ? "bg-orange-50 font-semibold text-slate-950 shadow-sm ring-1 ring-orange-100" : "text-slate-500 hover:text-slate-900")}>{etichetta}</button>
                ))}
              </div>
            </div>
            {vista === "dafatturare" ? <div className="p-2"><Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}><RendicontiPeriodoAzienda /></Suspense></div>
              : vista === "storico" ? <div className="p-2"><Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}><StoricoRendicontiPeriodo /></Suspense></div>
              : righe.length === 0 ? <p className="px-6 py-10 text-center text-sm text-slate-600">{tr("Nessun rendiconto in questo periodo.")}</p>
              : vista === "committenti" ? <div className="p-2">
              <p className="mb-2 text-xs text-slate-500">{tr("Conta tutti i rendiconti dell'azienda, non solo quelli del periodo: «da fatturare» deve comprendere anche gli arretrati.")}</p>
              <RiepilogoCommittentiRendiconti righe={righe} mostraImporti={canViewOrderAmounts} onFiltra={dalRiepilogo} />
            </div>
              : filtrati.length === 0 ? <p className="p-4 text-center text-sm text-muted-foreground">{tr("Nessun rendiconto con questi filtri.")}</p>
              : (
                <div className="overflow-x-auto">
                  <table className="w-full table-fixed border-collapse text-sm">
                    <caption className="sr-only">{tr("Rendiconti al committente")}</caption>
                    <thead>
                      <tr className="border-b bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                        {tab.teste("px-2 py-1.5 font-medium")}
                      </tr>
                    </thead>
                    <tbody>
                      {tab.ordina(filtrati).map((r) => (
                        <tr key={r.id} className={cn("border-b align-middle last:border-b-0 hover:bg-slate-50", r.stato === "annullato" && "opacity-60")}>
                          {tab.celle({
                            giorno: (
                          <td className="whitespace-nowrap px-3 py-1.5">
                            <button type="button" onClick={() => apri(r)} className="text-left font-medium tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{fmtSafeDate(r.data, "dd/MM/yyyy")}</button>
                          </td>
                            ),
                            numero: (
                          <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-xs text-muted-foreground">{r.numero}</td>
                            ),
                            cantiere: (
                          <td className="overflow-hidden px-2 py-1.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <button type="button" onClick={() => apri(r)} className="min-w-0 truncate text-left font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" title={r.descrizione_lavori ?? undefined}>
                                {r.commessa_nome}{r.commessa_codice ? <span className="font-normal text-muted-foreground"> · {r.commessa_codice}</span> : null}
                              </button>
                              <Link to={`/azienda/ordini/${r.order_id}`} aria-label={tr("Apri la commessa {nome}", { nome: r.commessa_nome })} className="shrink-0 text-slate-400 hover:text-slate-700"><ArrowUpRight className="h-3.5 w-3.5" /></Link>
                            </div>
                          </td>
                            ),
                            committente: (
                          <td className="truncate px-2 py-1.5 text-xs text-slate-600 max-md:hidden">{r.committente_nome}</td>
                            ),
                            contenuto: (
                          <td className="truncate whitespace-nowrap px-2 py-1.5 text-xs text-slate-600 max-lg:hidden">
                            {riassuntoTestata(r, tr)}
                            {r.senza_prezzo > 0 && <span className="ml-2 font-medium text-amber-700">{tr("{n} senza prezzo", { n: r.senza_prezzo })}</span>}
                          </td>
                            ),
                            righe: (
                          <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs tabular-nums text-slate-600 max-xl:hidden">{r.righe}</td>
                            ),
                            fatturazione: (
                          <td className="truncate whitespace-nowrap px-2 py-1.5 text-xs max-lg:hidden">{cellaFatturazione(r)}</td>
                            ),
                            totale: (
                          <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{formatCurrency(r.totale)}</td>
                            ),
                            stato: (
                          <td className="whitespace-nowrap px-2 py-1.5"><span className={cn("rounded border px-1.5 text-[10px]", COLORE[r.stato])}>{nomeStato[r.stato]}</span></td>
                            ),
                            pdf: (
                          <td className="whitespace-nowrap px-2 py-1.5 text-right">
                            {canEditOrders && r.stato !== "annullato" && <button type="button" className="mr-2 text-xs text-primary underline" onClick={e => { e.stopPropagation(); setSposta(r); }}>Sposta</button>}
                            {r.stato !== "annullato" && <PulsantePdfRendiconto rendicontoId={r.id} className="h-7 px-2 text-xs" />}</td>
                            ),
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </section>
      )}

      {aperto && (
        <RendicontoGiornalieroEditor key={aperto.id} orderId={aperto.orderId} rendicontoId={aperto.id} puoModificare={canEditOrders}
          onClose={() => { setAperto(null); void qc.invalidateQueries({ queryKey: ["rendiconti-azienda"] }); void qc.invalidateQueries({ queryKey: ["rendiconti-giornalieri"] }); }} />
      )}
    </div>
  );
}
