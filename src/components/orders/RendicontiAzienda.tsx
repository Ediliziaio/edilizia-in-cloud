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
import { ArrowUpRight, ChevronLeft, ChevronRight, Loader2, RefreshCcw, Search, Wand2, X } from "lucide-react";
import { SpostaRendiconto } from "./SpostaRendiconto";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { RendicontoGiornalieroEditor } from "@/components/orders/RendicontoGiornalieroEditor";
import { PulsantePdfRendiconto } from "@/components/orders/PulsantePdfRendiconto";
import { RiepilogoCommittentiRendiconti, type FiltroCommittente } from "@/components/orders/RiepilogoCommittentiRendiconti";
import { NumeriBarra, BARRA_VISTA, CERCA_VISTA } from "@/components/orders/NumeriBarra";
import { TestataScheda, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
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
  chiaveCommittente, elencoRendicontiAzienda, righeSciolteAzienda, filtraRendicontiAzienda, FILTRI_AZIENDA_VUOTI,
  type FiltriRendicontiAzienda, type RendicontoAzienda,
} from "@/lib/rendiconti/rendicontiAzienda";
import { situazioneFatturazione, type FiltroFatturazione, type Situazione } from "@/lib/rendiconti/riepilogoCommittenti";

// Stesse pastiglie tenui dello storico: il colore dice lo stato senza urlare (19/12/2026).
const COLORE: Record<StatoRendiconto, string> = {
  bozza: "bg-amber-50 text-amber-800",
  confermato: "bg-emerald-50 text-emerald-700",
  annullato: "bg-red-50 text-red-600",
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
  const [cercaCommittente, setCercaCommittente] = useState("");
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

  // Righe confermate scritte direttamente sulle commesse: questa vista conta i rendiconti del giorno, ma il
  // rendiconto di periodo prende anche quelle. Si dice quante sono, o i conti non tornano con «Da fatturare».
  const sciolte = useQuery({
    queryKey: ["appalto-rendiconto", "sciolte-azienda", companyId],
    enabled: !!companyId && canViewOrderAmounts && vista === "committenti",
    queryFn: () => righeSciolteAzienda(companyId!),
  });
  const lettura = useQuery({
    queryKey: ["rendiconti-azienda", companyId, intervallo?.da ?? null, intervallo?.a ?? null],
    enabled: !!companyId && canViewOrderAmounts && !!intervallo,
    queryFn: () => elencoRendicontiAzienda(companyId!, intervallo?.da ?? null, intervallo?.a ?? null),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const righe = lettura.data ?? VUOTO;
  const filtrati = useMemo(() => filtraRendicontiAzienda(righe, filtri), [righe, filtri]);
  // «Per committente»: la ricerca prende committente, cantiere e codice commessa.
  const perCommittente = useMemo(() => {
    const parole = cercaCommittente.toLocaleLowerCase("it").normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter(Boolean);
    if (parole.length === 0) return righe;
    return righe.filter((r) => {
      const t = `${r.committente_nome} ${r.commessa_nome} ${r.commessa_codice ?? ""}`.toLocaleLowerCase("it").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return parole.every((p) => t.includes(p));
    });
  }, [righe, cercaCommittente]);
  const totCommittenti = useMemo(() => {
    let euro = 0, daFatturare = 0;
    const chi = new Set<string>();
    for (const r of perCommittente) {
      const s = situazioneFatturazione(r);
      if (!s) continue;
      euro += r.totale; chi.add(chiaveCommittente(r));
      if (s !== "fatturato") daFatturare += r.totale;
    }
    return { euro, daFatturare, committenti: chi.size };
  }, [perCommittente]);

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
    // «Per committente» conta tutti i periodi: l'elenco che si apre deve contare le stesse righe,
    // non solo quelle del mese in corso (19/12/2026).
    imposta({ rap_rvista: null, rap_periodo: "tutti", rap_mese: null, rap_da: null, rap_a: null });
  };
  const apri = (r: RendicontoAzienda) => setAperto({ id: r.id, orderId: r.order_id });

  const caricato = !!intervallo && !lettura.isLoading && !lettura.isError;

  return (
    <div className="space-y-3">
      {companyId && sposta && canEditOrders && <SpostaRendiconto key={companyId + sposta.id} companyId={companyId} documento={sposta} chiudi={() => setSposta(null)} />}
      {/* Stessa testata dei rapportini: titolo, periodo e mese, «Scrivi rendiconto» e nel «⋯» «Crea dai rapportini». */}
      <TestataScheda
        titolo={tr("Rendiconti")}
        nuovo={canEditOrders ? <ScriviRendicontoScegliCommessa daRapportini={daRapportini} onDaRapportiniChange={setDaRapportini} /> : undefined}
        altre={canEditOrders ? [{ etichetta: tr("Crea dai rapportini"), icona: Wand2, onSelect: () => setDaRapportini(true) }] : undefined}
        azioni={lettura.isFetching && !lettura.isLoading ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={tr("Aggiornamento")} /> : undefined}
      />

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {/* Le quattro viste hanno la stessa forma (19/12/2026): linguette in cima, sotto la barra
                (ricerca e filtri a sinistra, numeri a destra), sotto la tabella. */}
            <div className="border-b border-slate-100 px-2 py-1.5">
              <div role="group" aria-label={tr("Dividi i rendiconti")} className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-slate-100 p-0.5 [scrollbar-width:none]">
                {([["elenco", tr("Elenco")], ["committenti", tr("Per committente")], ["dafatturare", tr("Da fatturare")], ["storico", tr("Storico mensili")]] as const).map(([id, etichetta]) => (
                  <button key={id} type="button" aria-pressed={vista === id} onClick={() => setVista(id)}
                    className={cn("shrink-0 whitespace-nowrap rounded-md px-3 py-1 text-xs transition-colors", vista === id ? "bg-white font-semibold text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-900")}>{etichetta}</button>
                ))}
              </div>
            </div>
            <div className="space-y-2 p-2">
            {vista === "elenco" || vista === "committenti" ? <>
              <div className={BARRA_VISTA}>
                {vista === "elenco" && <>
                  <div className={CERCA_VISTA}>
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <Input value={filtri.cerca} onChange={(e) => setFiltri((f) => ({ ...f, cerca: e.target.value }))} placeholder={tr("Cerca nei rendiconti")} aria-label={tr("Cerca nei rendiconti")} className="h-8 w-full pl-8 text-xs" />
                  </div>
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
                  <PdfMultiplo key={companyId + JSON.stringify([filtri, intervallo])} tipo="rendiconti" righe={tab.ordina(filtrati).filter(r => r.stato !== "annullato" && r.righe > 0).map(r => ({
                id: r.id, rendiconto: r, label: [fmtSafeDate(r.data, "dd/MM/yyyy"), "N. " + r.numero, r.commessa_nome, r.committente_nome, r.stato].join(" · "),
              }))} />
                </>}
                {vista === "committenti" && <>
                  <div className={CERCA_VISTA}>
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <Input value={cercaCommittente} onChange={(e) => setCercaCommittente(e.target.value)} placeholder={tr("Cerca committente o commessa")} aria-label={tr("Cerca committente o commessa")} className="h-8 w-full pl-8 text-xs" />
                  </div>
                  <span className="text-xs text-slate-500" title={tr("Conta tutti i rendiconti dell'azienda, non solo quelli del periodo: «da fatturare» deve comprendere anche gli arretrati.")}>{tr("Tutti i periodi")}</span>
                  {/* Le righe scritte direttamente sulle commesse: qui non si contano, ma finiscono nel rendiconto di
                      periodo. Una riga discreta, non un riquadro (19/12/2026). */}
                  {(sciolte.data?.length ?? 0) > 0 && (
                    <button type="button" onClick={() => imposta({ rap_rvista: "dafatturare" })}
                      title={tr("Righe confermate scritte direttamente sulle commesse, senza rendiconto del giorno: qui non si contano, ma entrano nel rendiconto di periodo. Si vedono in «Da fatturare».")}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-amber-800 hover:bg-amber-50">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                      {tr("+ {importo} scritti sulle commesse", { importo: formatCurrency(sciolte.data!.reduce((s, r) => s + r.totale, 0)) })}
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                  {caricato && <NumeriBarra numeri={[
                    { etichetta: tr("Committenti"), valore: totCommittenti.committenti },
                    { etichetta: tr("Totale"), valore: formatCurrency(totCommittenti.euro) },
                    totCommittenti.daFatturare > 0 && { etichetta: tr("Da fatturare"), valore: formatCurrency(totCommittenti.daFatturare), tono: "ambra" },
                  ]} />}
                </>}
                {caricato && vista === "elenco" && <NumeriBarra numeri={[
                  { etichetta: tr("Rendiconti"), valore: tot.vivi },
                  { etichetta: tr("Totale"), valore: formatCurrency(tot.euro) },
                  tot.bozze > 0 && { etichetta: tr("Da confermare"), valore: tot.bozze, tono: "ambra" },
                  tot.senzaPrezzo > 0 && { etichetta: tr("Righe senza prezzo"), valore: tot.senzaPrezzo, tono: "ambra" },
                ]} />}
              </div>
              {!intervallo ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{tr("Scegli una data iniziale e una finale valide. La data finale deve essere uguale o successiva a quella iniziale.")}</p>
                : lettura.isLoading ? <Skeleton className="h-64 w-full rounded-xl" />
                : lettura.isError ? (
                  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    {messaggioErrore(lettura.error, tr("Elenco non caricato"))}
                    <Button variant="outline" size="sm" onClick={() => void lettura.refetch()}><RefreshCcw className="mr-1.5 h-3.5 w-3.5" />{tr("Riprova")}</Button>
                  </div>
                ) : null}
            </> : null}
            {vista === "dafatturare" ? <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}><RendicontiPeriodoAzienda /></Suspense>
              : vista === "storico" ? <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}><StoricoRendicontiPeriodo /></Suspense>
              : !caricato ? null
              : righe.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{tr("Nessun rendiconto in questo periodo.")}</p>
              : vista === "committenti" ? perCommittente.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{tr("Nessun committente o commessa con questo nome.")}</p>
              : <RiepilogoCommittentiRendiconti righe={perCommittente} mostraImporti={canViewOrderAmounts} onFiltra={dalRiepilogo} />
              : filtrati.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{tr("Nessun rendiconto con questi filtri.")}</p>
              : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full table-fixed border-collapse text-xs">
                    <caption className="sr-only">{tr("Rendiconti al committente")}</caption>
                    <thead>
                      <tr className="border-b bg-slate-50 text-left text-[11px] text-slate-500">
                        {tab.teste("px-2 py-1.5 font-medium")}
                      </tr>
                    </thead>
                    <tbody>
                      {tab.ordina(filtrati).map((r) => (
                        <tr key={r.id} className={cn("border-b align-middle last:border-b-0 hover:bg-slate-50", r.stato === "annullato" && "opacity-60")}>
                          {tab.celle({
                            giorno: (
                          <td className="whitespace-nowrap px-3 py-1.5">
                            <button type="button" onClick={() => apri(r)} className="text-left tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{fmtSafeDate(r.data, "dd/MM/yyyy")}</button>
                          </td>
                            ),
                            numero: (
                          <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-500">{r.numero}</td>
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
                          <td className="whitespace-nowrap px-2 py-1.5"><span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", COLORE[r.stato])}>{nomeStato[r.stato]}</span></td>
                            ),
                            pdf: (
                          <td className="whitespace-nowrap px-2 py-1 text-right">
                            {canEditOrders && r.stato !== "annullato" && <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={e => { e.stopPropagation(); setSposta(r); }}>{tr("Sposta")}</Button>}
                            {r.stato !== "annullato" && <PulsantePdfRendiconto rendicontoId={r.id} className="h-6 gap-1 px-2 text-xs" />}</td>
                            ),
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
      </section>

      {aperto && (
        <RendicontoGiornalieroEditor key={aperto.id} orderId={aperto.orderId} rendicontoId={aperto.id} puoModificare={canEditOrders}
          onClose={() => { setAperto(null); void qc.invalidateQueries({ queryKey: ["rendiconti-azienda"] }); void qc.invalidateQueries({ queryKey: ["rendiconti-giornalieri"] }); }} />
      )}
    </div>
  );
}
