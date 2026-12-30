import "./rendicontiAzienda.css";
import { usePreferenzeDocumentiCantiere } from "@/hooks/usePreferenzeDocumentiCantiere";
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
import { ArrowUpRight, FileSpreadsheet, FileText, Loader2, RefreshCcw, Search, Wand2, X } from "lucide-react";
import { SpostaRendiconto } from "./SpostaRendiconto";
import { IconaStato } from "@/components/orders/IconaStato";
import { AvvisoArretrati, FiltriRapidi, type FiltroRapido } from "@/components/orders/FiltriControllo";
import { CentroArretrati, TestataSmaltimento } from "@/components/orders/CentroArretrati";
import { EtichettaRitardo } from "@/components/orders/EtichettaRitardo";
import { RiepilogoMensile } from "@/components/orders/RiepilogoMensile";
import { BarraControlloMultiplo } from "@/components/orders/BarraControlloMultiplo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { RendicontoGiornalieroEditor } from "@/components/orders/RendicontoGiornalieroEditor";
import { PulsantePdfRendiconto } from "@/components/orders/PulsantePdfRendiconto";
import { RiepilogoCommittentiRendiconti, type FiltroCommittente } from "@/components/orders/RiepilogoCommittentiRendiconti";
import { RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { BarraAvanzamento, ControlloFinito } from "@/components/orders/ControlloPeriodo";
import { CorniceRendiconti } from "@/components/orders/CorniceRendiconti";
import { OperationalExtraFilters } from "@/components/orders/OperationalExtraFilters";
import { DocumentiVuoti } from "@/components/orders/DocumentiVuoti";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { ScriviRendicontoScegliCommessa } from "@/components/orders/ScriviRendicontoScegliCommessa";
import { fmtSafeDate } from "@/components/orders/TesseraGiorno";
import { useAuth } from "@/contexts/AuthContext";
import { usePeriodoDocumenti } from "@/hooks/usePeriodoDocumenti";
import { useCentroArretrati, useSmaltimento } from "@/hooks/useCentroArretrati";
import { useAmbitoControllo } from "@/hooks/useAmbitoControllo";
import { ordinaArretrati, ritardoInserimento } from "@/lib/orders/centroArretrati";
import { usePermissions } from "@/hooks/usePermissions";
import { useControlloInDiretta } from "@/hooks/useControlloInDiretta";
import { refreshRendicontoQueries } from "@/lib/orders/refreshRendicontoQueries";
import { confermaScelto } from "@/lib/rendiconti/confermaMolti";
import { selezioneValida } from "@/lib/orders/approvazioneMultipla";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { avanzamentoControllo, opzioniControllo, prossimoDaControllare, type VoceControllo } from "@/lib/orders/avanzamentoControllo";
import { SENZA_COMMITTENTE } from "@/lib/orders/rapportiniMese";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { riassuntoTestata, type StatoRendiconto } from "@/lib/rendiconti/rendicontiGiornalieri";
import {
  chiaveCommittente, elencoRendicontiAzienda, righeSciolteAzienda, filtraRendicontiAzienda, FILTRI_AZIENDA_VUOTI,
  type FiltriRendicontiAzienda, type RendicontoAzienda, rendicontoDaControllare,
} from "@/lib/rendiconti/rendicontiAzienda";
import { situazioneFatturazione, type FiltroFatturazione, type Situazione } from "@/lib/rendiconti/riepilogoCommittenti";

// Stesse pastiglie tenui dello storico: il colore dice lo stato senza urlare (19/12/2026).
const COLORE: Record<StatoRendiconto, string> = {
  bozza: "bg-amber-50 text-amber-800",
  confermato: "bg-emerald-50 text-emerald-700",
  annullato: "bg-red-50 text-red-600",
};
const VUOTO: RendicontoAzienda[] = [];
/** I filtri stanno nell'indirizzo, come nei Rapportini, e li ricorda la pagina (28/12/2026): prima si perdevano cambiando
 *  scheda. Hanno nomi loro: il controllo dei rendiconti è indipendente da quello dei rapportini. */
const FILTRI_URL: Record<keyof FiltriRendicontiAzienda, string> = {
  cantiere: "rap_r_cantiere", committente: "rap_r_committente", stato: "rap_r_stato", tipo: "rap_r_tipo", fatturazione: "rap_r_fatturazione", cerca: "rap_r_q",
};
const nomeUrl = Object.entries(FILTRI_URL) as Array<[keyof FiltriRendicontiAzienda, string]>;
const AMMESSI: Partial<Record<keyof FiltriRendicontiAzienda, readonly string[]>> = {
  stato: ["bozza", "ricontrollo", "confermato", "annullato"], tipo: ["lavori", "trasporti"], fatturazione: ["validi", "da_fatturare", "bozza", "da_sal", "nel_sal", "fatturato"],
};
const STATO_RAPIDO: Record<Exclude<FiltroRapido, "arretrati">, FiltriRendicontiAzienda["stato"]> = { tutti: "", attesa: "bozza", ricontrollo: "ricontrollo", fatti: "confermato" };
/** Come entra un rendiconto nel controllo del periodo: gli annullati non contano. */
const voceControllo = (r: RendicontoAzienda): VoceControllo => ({
  cantiere: r.order_id, nomeCantiere: r.commessa_codice ? `${r.commessa_nome} · ${r.commessa_codice}` : r.commessa_nome,
  committente: chiaveCommittente(r), nomeCommittente: r.committente_nome,
  esito: rendicontoDaControllare(r) ? "attesa" : r.stato === "confermato" ? "fatto" : null,
});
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
  const preferenze = usePreferenzeDocumentiCantiere(companyId);
  const { canViewOrderAmounts, canEditOrders } = usePermissions();
  const [params] = useSearchParams();
  const { intervallo: intervalloScelto, imposta, comando: comandoPeriodo, mesePrima, tuttiIPeriodi } = usePeriodoDocumenti();

  const filtri = useMemo(() => {
    const f = { ...FILTRI_AZIENDA_VUOTI } as Record<keyof FiltriRendicontiAzienda, string>;
    // Un valore scritto male nell'indirizzo non deve svuotare l'elenco senza dirlo.
    for (const [k, nome] of nomeUrl) { const v = params.get(nome) ?? ""; f[k] = !v || !AMMESSI[k] || AMMESSI[k]!.includes(v) ? v : ""; }
    return f as FiltriRendicontiAzienda;
  }, [params]);
  const patchFiltri = (f: Partial<FiltriRendicontiAzienda>) => Object.fromEntries(nomeUrl.filter(([k]) => k in f).map(([k, nome]) => [nome, f[k] || null]));
  const setFiltri = (f: Partial<FiltriRendicontiAzienda>) => imposta(patchFiltri(f));
  const [cercaCommittente, setCercaCommittente] = useState("");
  const rv = params.get("rap_rvista");
  const vista: VistaRendiconti = rv === "committenti" || rv === "dafatturare" || rv === "storico" ? rv : "elenco";
  const [daRapportini, setDaRapportini] = useState(false);
  const [pdfAperto, setPdfAperto] = useState(false);
  // «Cosa è fatturato e cosa no» ha senso su tutto: alla prima apertura il riepilogo parte da «Tutti i periodi».
  const setVista = (v: VistaRendiconti) => imposta({ rap_rvista: v === "elenco" ? null : v });
  /** «Cosa è fatturato e cosa no» si guarda su tutto: il periodo filtra solo l'Elenco, e non si tocca
   *  `rap_periodo`, che è dei Rapportini. */
  const intervallo = vista === "elenco" ? intervalloScelto : { da: null, a: null };
  const [sposta, setSposta] = useState<RendicontoAzienda | null>(null);
  const [aperto, setAperto] = useState<{ id: string; orderId: string } | null>(null);
  const [lottoInCorso, setLottoInCorso] = useState(false);
  const [scelta, setScelta] = useState<{ chiave: string; ids: Set<string> }>({ chiave: "", ids: new Set() });
  useControlloInDiretta(canViewOrderAmounts ? companyId : null, lottoInCorso);
  // Gli arretrati di tutti i mesi prima, il riepilogo dei mesi e il giro guidato: gli stessi pezzi dei Rapportini.
  const centro = useAmbitoControllo("rendiconti");
  const arretrati = useCentroArretrati("rendiconti", canViewOrderAmounts ? companyId : null);
  const giro = useSmaltimento(arretrati.voci, () => toast.info(tr("Questo documento l'ha già controllato un collega: passo al prossimo.")));
  // Col pulsante «Arretrati» cantiere e committente scelti restano (prima si perdevano). L'avviso in alto li mostra tutti.
  const sceltiInElenco = { cantiere: filtri.cantiere, committente: filtri.committente };
  const apriArretrati = () => centro.vai("arretrati", sceltiInElenco);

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
  // Si scelgono solo le bozze che si vedono; cambiando filtri o periodo la scelta si svuota da sola.
  const chiaveScelta = JSON.stringify([filtri, intervallo]);
  const confermabili = useMemo(() => canEditOrders ? filtrati.filter((r) => r.stato === "bozza" && !r.sciolte) : [], [canEditOrders, filtrati]);
  const sceltiIds = useMemo(() => selezioneValida(scelta.chiave === chiaveScelta ? scelta.ids : new Set<string>(), confermabili), [scelta, chiaveScelta, confermabili]);
  const scegli = (ids: Iterable<string>) => setScelta({ chiave: chiaveScelta, ids: new Set(ids) });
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

  const soloAttesa = filtri.stato === "bozza";
  // Tutto tranne lo stato: con «Solo da confermare» il totale non deve ridursi a chi resta.
  const senzaStato = useMemo(() => filtraRendicontiAzienda(righe, { ...filtri, stato: "" }), [righe, filtri]);
  const avanzamento = useMemo(() => avanzamentoControllo(senzaStato.map(voceControllo)), [senzaStato]);
  // Le tendine propongono tutto il periodo. Con «Solo da confermare» resta chi ha ancora bozze, col numero, e i
  // numeri seguono gli altri filtri: sono quelli dell'elenco sotto.
  const vociMenu = useMemo(() => (soloAttesa ? filtraRendicontiAzienda(righe, { ...filtri, stato: "", cantiere: "", committente: "" }) : righe).map(voceControllo), [righe, soloAttesa, filtri]);
  const cantieriMenu = useMemo(() => opzioniControllo(filtri.committente ? vociMenu.filter((v) => v.committente === filtri.committente) : vociMenu, "cantiere", soloAttesa, filtri.cantiere),
    [vociMenu, soloAttesa, filtri.committente, filtri.cantiere]);
  const opzioniCantieri = useMemo(() => {
    // Senza interruttore il numero è quello dei rendiconti del periodo, com'era.
    const n = new Map<string, number>();
    for (const v of vociMenu) n.set(v.cantiere, (n.get(v.cantiere) ?? 0) + 1);
    const voci = cantieriMenu.map((o) => (soloAttesa ? o : { ...o, label: `${o.nome} (${n.get(o.value) ?? 0})` }));
    const scelto = filtri.cantiere && !voci.some((v) => v.value === filtri.cantiere) ? [{ value: filtri.cantiere, label: tr("Cantiere scelto") }] : [];
    return [{ value: "", label: tr("Cantieri") }, ...scelto, ...voci];
  }, [cantieriMenu, vociMenu, soloAttesa, filtri.cantiere, tr]);
  const opzioniCommittenti = useMemo(() => {
    const voci = opzioniControllo(vociMenu, "committente", soloAttesa, filtri.committente)
      .map((v) => (v.nome === SENZA_COMMITTENTE ? { ...v, label: v.label.replace(SENZA_COMMITTENTE, tr(SENZA_COMMITTENTE)) } : v))
      .map((v) => ({ ...v, nota: soloAttesa && v.attesa > 0 ? tr("Cantieri: {cantieri} · Da confermare: {n}", { cantieri: v.cantieriAperti, n: v.attesa }) : undefined }));
    const scelto = filtri.committente && !voci.some((v) => v.value === filtri.committente) ? [{ value: filtri.committente, label: tr("Committente scelto") }] : [];
    return [{ value: "", label: tr("Committenti") }, ...scelto, ...voci];
  }, [vociMenu, soloAttesa, filtri.committente, tr]);
  const prossimoCantiere = useMemo(() => soloAttesa && filtri.cantiere ? prossimoDaControllare(opzioniControllo(vociMenu, "cantiere", true, filtri.cantiere), filtri.cantiere) : null, [vociMenu, soloAttesa, filtri.cantiere]);
  // Finito un committente senza passare dai cantieri: si propone il committente dopo.
  const prossimoCommittente = useMemo(() => soloAttesa && filtri.committente && !filtri.cantiere ? prossimoDaControllare(opzioniControllo(vociMenu, "committente", true, filtri.committente), filtri.committente) : null, [vociMenu, soloAttesa, filtri.committente, filtri.cantiere]);

  const tot = useMemo(() => {
    let confermati = 0, verifica = 0, daFatturare = 0, euro = 0, bozze = 0, senzaPrezzo = 0, vivi = 0;
    for (const r of filtrati) {
      if (r.stato !== "annullato") { euro += r.totale; vivi += 1; }
      if (r.stato === "annullato") continue;
      if (rendicontoDaControllare(r)) { bozze += 1; verifica += r.totale; }
      else {
        confermati += r.totale;
        if (situazioneFatturazione(r) === "da_sal") daFatturare += r.totale;
      }
      senzaPrezzo += r.senza_prezzo;
    }
    return { euro, bozze, senzaPrezzo, vivi, confermati, verifica, daFatturare };
  }, [filtrati]);

  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  type Riga = (typeof filtrati)[number];
  const tab = useTabellaAScelta<Riga>("rendiconti_azienda", [
    { chiave: "giorno", titolo: tr("Giorno"), valore: (r) => r.data, prima: true, classe: "w-24" },
    { chiave: "numero", titolo: tr("N."), valore: (r) => r.numero, destra: true, classe: "w-10" },
    { chiave: "cantiere", titolo: tr("Cantiere"), valore: (r) => r.commessa_nome },
    { chiave: "committente", titolo: tr("Committente"), valore: (r) => r.committente_nome, classe: "w-36 max-md:hidden" },
    { chiave: "contenuto", titolo: tr("Contenuto"), classe: "w-36" },
    { chiave: "righe", titolo: tr("Righe"), valore: (r) => r.righe, destra: true, classe: "w-12 max-xl:hidden" },
    { chiave: "fatturazione", titolo: tr("Fatturazione"), classe: "w-40 max-lg:hidden" },
    { chiave: "totale", titolo: tr("Totale"), valore: (r) => r.totale, destra: true, classe: "w-24" },
    { chiave: "stato", titolo: tr("Stato"), valore: (r) => r.stato, classe: "w-32" },
    { chiave: "pdf", titolo: tr("Azioni"), ultima: true, destra: true, classe: "w-44" },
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
    // «Per committente» conta tutti i periodi: l'elenco che si apre deve contare le stesse righe,
    // non solo quelle del mese in corso (19/12/2026).
    imposta({ ...patchFiltri({ committente: f.chiave ?? "", cantiere: f.orderId ?? "", fatturazione: f.situazione, stato: "", cerca: "" }),
      rap_rvista: null, rap_periodo: "tutti", rap_mese: null, rap_da: null, rap_a: null });
  };
  const apri = (r: RendicontoAzienda) => setAperto({ id: r.id, orderId: r.order_id });

  const caricato = !!intervallo && !lettura.isLoading && !lettura.isError;
  const perPdf = caricato && vista === "elenco" ? tab.ordina(filtrati).filter((r) => r.stato !== "annullato" && r.righe > 0) : [];

  const scelti = tab.ordina(confermabili).filter((r) => sceltiIds.has(r.id)).map((r) => ({ id: r.id, orderId: r.order_id, etichetta: `${r.commessa_nome} · ${fmtSafeDate(r.data, "dd/MM/yyyy")}`, r }));
  const n = (v: number) => v.toLocaleString(intlCampo());
  type Scelto = { id: string; orderId: string; etichetta: string; r: { id: string; totale: number; righe: number } };
  // Sta fuori dalla tabella: confermati tutti, l'elenco resta vuoto ma il riepilogo si deve leggere.
  const barraDi = (chiave: string, scelti: Scelto[], svuota: () => void, risolto: (id: string) => boolean, tutti?: { quanti: number; onScegli: () => void }) =>
    <BarraControlloMultiplo key={chiave} scelti={scelti} onSvuota={svuota} onApri={(x) => setAperto({ id: x.id, orderId: x.orderId })} onInCorso={setLottoInCorso} risolto={risolto} tutti={tutti}
    esegui={(x) => confermaScelto(x.r, tr)}
    onFinito={(lotto, fatti) => { for (const o of new Set(lotto.map((x) => x.orderId))) refreshRendicontoQueries(qc, o, companyId); arretrati.togli(fatti); }}
    testi={{
      azione: scelti.length === 1 ? tr("Conferma 1 rendiconto") : tr("Conferma {n} rendiconti", { n: n(scelti.length) }),
      domanda: tr("Rendiconti da confermare: {n} · Cantieri: {cantieri} · Totale: {totale}", { n: n(scelti.length), cantieri: n(new Set(scelti.map((x) => x.orderId)).size), totale: formatCurrency(scelti.reduce((s, x) => s + x.r.totale, 0)) }),
      conferma: tr("Sì, conferma"),
      fatti: (x) => tr("{n} confermati", { n: x }),
      saltati: tr("Questi restano in bozza: aprili, sistemali e confermali tu."),
      elencoSaltati: tr("Rendiconti lasciati in bozza"),
      fermato: tr("Conferma fermata"),
    }} />;
  const barraConferma = canEditOrders && caricato && <div className="overflow-hidden rounded-xl border border-b-0 border-slate-200 empty:hidden">{barraDi(chiaveScelta, scelti, () => scegli([]), (id) => { const x = righe.find((q) => q.id === id); return !!x && !rendicontoDaControllare(x); })}</div>;
  // Facendo il controllo, dal rendiconto appena confermato si passa al prossimo senza tornare all'elenco.
  const daFare = soloAttesa && aperto ? tab.ordina(filtrati).filter((r) => r.id !== aperto.id && rendicontoDaControllare(r)) : [];
  const cliente = righe.find((r) => r.id === aperto?.id);
  const dopoAperto = daFare.find((r) => r.order_id === aperto?.orderId)
    ?? daFare.find((r) => cliente && chiaveCommittente(r) === chiaveCommittente(cliente)) ?? daFare[0];

  const voceGiro = giro.voce;

  const viste = <VisteElenco className="max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:[&_button]:h-9 max-sm:[&_button]:whitespace-normal max-sm:[&_button]:px-1" valore={vista} onCambia={setVista} label={tr("Dividi i rendiconti")}
    viste={[{ id: "elenco", nome: tr("Elenco") }, { id: "committenti", nome: tr("Per committente") }, { id: "dafatturare", nome: tr("Da fatturare") }, { id: "storico", nome: tr("Storico mensili") }]} />;
  const elencoRendiconti = !intervallo ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{tr("Scegli una data iniziale e una finale valide. La data finale deve essere uguale o successiva a quella iniziale.")}</p>
                : lettura.isLoading ? <Skeleton className="h-64 w-full rounded-xl" />
                : lettura.isError ? (
                  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    {messaggioErrore(lettura.error, tr("Elenco non caricato"))}
                    <Button variant="outline" size="sm" onClick={() => void lettura.refetch()}><RefreshCcw className="mr-1.5 h-3.5 w-3.5" />{tr("Riprova")}</Button>
                  </div>
                )
              : righe.length === 0 ? <DocumentiVuoti icona={FileSpreadsheet} mesePrima={vista === "elenco" ? mesePrima : null} tuttiIPeriodi={vista === "elenco" ? tuttiIPeriodi : null}>{tr("Nessun rendiconto in questo periodo.")}</DocumentiVuoti>
              : vista === "committenti" ? perCommittente.length === 0 ? <DocumentiVuoti icona={FileSpreadsheet}>{tr("Nessun committente o commessa con questo nome.")}</DocumentiVuoti>
              : <RiepilogoCommittentiRendiconti righe={perCommittente} mostraImporti={canViewOrderAmounts} onFiltra={dalRiepilogo} />
              : filtrati.length === 0 && soloAttesa && avanzamento && !filtri.cerca.trim() && !filtri.tipo && !filtri.fatturazione ? (
                <div className="rounded-xl border border-slate-200 bg-white">
                  <ControlloFinito prossimo={prossimoCantiere ?? prossimoCommittente} onProssimo={(p) => setFiltri(prossimoCommittente ? { committente: p.value } : { cantiere: p.value, ...(filtri.committente ? { committente: p.committente } : {}) })} onMostraTutti={() => setFiltri({ stato: "" })}
                    arretrati={arretrati.voci?.length ? { etichetta: `${tr("Arretrati")} (${n(arretrati.voci.length)})`, apri: () => apriArretrati() } : null}
                    frase={filtri.cantiere ? tr("Cantiere completato. Confermati: {fatti} di {totale}.", { fatti: avanzamento.fatti, totale: avanzamento.totale }) : filtri.committente ? tr("Committente completato. Confermati: {fatti} di {totale}.", { fatti: avanzamento.fatti, totale: avanzamento.totale }) : tr("Niente da confermare in questo periodo.")} />
                </div>
              )
              : filtrati.length === 0 ? <DocumentiVuoti icona={FileSpreadsheet}>{tr("Nessun rendiconto con questi filtri.")}</DocumentiVuoti>
              : (
                <div className="rendiconti-elenco overflow-x-auto rounded-xl border border-slate-200 bg-card">
                  <table className="w-full table-fixed border-collapse text-xs">
                    <caption className="sr-only">{tr("Rendiconti al committente")}</caption>
                    <thead>
                      <tr className="border-b bg-slate-50 text-left text-[11px] text-slate-500">
                        {canEditOrders && <th scope="col" className="w-9 px-2 py-1.5"><Checkbox aria-label={tr("Seleziona tutti i rendiconti da confermare")} disabled={confermabili.length === 0 || lottoInCorso}
                          checked={confermabili.length > 0 && sceltiIds.size === confermabili.length ? true : sceltiIds.size > 0 ? "indeterminate" : false}
                          onCheckedChange={() => scegli(sceltiIds.size === confermabili.length ? [] : confermabili.map((r) => r.id))} /></th>}
                        {tab.teste("px-2 py-1.5 font-medium")}
                      </tr>
                    </thead>
                    <tbody>
                      {tab.ordina(filtrati).map((r) => (
                        <tr key={r.id} className={cn("border-b align-middle last:border-b-0 hover:bg-slate-50", r.stato === "annullato" && "opacity-60")}>
                          {canEditOrders && <td className="px-2 py-1.5">{r.stato === "bozza" && !r.sciolte && <Checkbox disabled={lottoInCorso} checked={sceltiIds.has(r.id)}
                            aria-label={tr("Seleziona il rendiconto: {cantiere}, {data}", { cantiere: r.commessa_nome, data: fmtSafeDate(r.data, "dd/MM/yyyy") })}
                            onCheckedChange={() => scegli(sceltiIds.has(r.id) ? [...sceltiIds].filter((x) => x !== r.id) : [...sceltiIds, r.id])} />}</td>}
                          {tab.celle({
                            giorno: (
                          <td data-voce="giorno" className="whitespace-nowrap px-3 py-1.5">
                            <button type="button" onClick={() => apri(r)} className="text-left tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{fmtSafeDate(r.data, "dd/MM/yyyy")}</button>
                          </td>
                            ),
                            numero: (
                          <td data-voce="numero" className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-500"><span className="numero-prefisso">{tr("N.")} </span>{r.numero}</td>
                            ),
                            cantiere: (
                          <td data-voce="cantiere" className="overflow-hidden px-2 py-1.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <button type="button" onClick={() => apri(r)} className="min-w-0 truncate text-left font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" title={r.descrizione_lavori ?? undefined}>
                                {r.commessa_nome}{r.commessa_codice ? <span className="font-normal text-muted-foreground"> · {r.commessa_codice}</span> : null}
                              </button>
                              <Link to={`/azienda/ordini/${r.order_id}`} aria-label={tr("Apri la commessa {nome}", { nome: r.commessa_nome })} className="shrink-0 text-slate-400 hover:text-slate-700"><ArrowUpRight className="h-3.5 w-3.5" /></Link>
                            </div>
                          </td>
                            ),
                            committente: (
                          <td data-voce="committente" className="truncate px-2 py-1.5 text-xs text-slate-600 max-md:hidden">{r.committente_nome}</td>
                            ),
                            contenuto: (
                          <td data-voce="contenuto" className="truncate whitespace-nowrap px-2 py-1.5 text-xs text-slate-600">
                            {canEditOrders && !r.sciolte && rendicontoDaControllare(r) ?
                              <button type="button" className="font-medium text-primary hover:underline" onClick={()=>apri(r)}>
                                {tr(r.da_ricontrollare ? "Ricontrolla" : !r.righe ? "Aggiungi voci" : r.senza_prezzo ? "Completa prezzi" : "Verifica e conferma")}
                              </button> : riassuntoTestata(r, tr)}
                            {!!ritardoInserimento(r.data, r.created_at) && <span className="ml-2"><EtichettaRitardo giorni={ritardoInserimento(r.data, r.created_at)!} /></span>}
                            {r.senza_prezzo > 0 && <span className="ml-2 font-medium text-amber-700">{tr("{n} senza prezzo", { n: r.senza_prezzo })}</span>}
                          </td>
                            ),
                            righe: (
                          <td data-voce="righe" className="whitespace-nowrap px-2 py-1.5 text-right text-xs tabular-nums text-slate-600 max-xl:hidden">{r.righe}</td>
                            ),
                            fatturazione: (
                          <td data-voce="fatturazione" className="truncate whitespace-nowrap px-2 py-1.5 text-xs max-lg:hidden">{cellaFatturazione(r)}</td>
                            ),
                            totale: (
                          <td data-voce="totale" className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{formatCurrency(r.totale)}</td>
                            ),
                            stato: (
                          <td data-voce="stato" className="whitespace-nowrap px-2 py-1.5"><span className={cn("inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium", r.da_ricontrollare ? "bg-orange-100 text-orange-900" : COLORE[r.stato])}
                            title={r.da_ricontrollare?.da ? tr("Corretto da {nome} dopo la conferma, il {data}: riguardalo.", { nome: r.da_ricontrollare.da, data: fmtSafeDate(r.da_ricontrollare.il, "dd/MM/yyyy HH:mm") }) : undefined}>
                            <IconaStato stato={r.da_ricontrollare ? "ricontrollo" : r.stato === "bozza" ? "attesa" : r.stato} />{r.da_ricontrollare ? tr("Da ricontrollare") : nomeStato[r.stato]}</span></td>
                            ),
                            pdf: (
                          <td data-voce="pdf" className="whitespace-nowrap px-2 py-1 text-right">
                            {canEditOrders && r.stato !== "annullato" && <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={e => { e.stopPropagation(); setSposta(r); }}>{tr("Sposta")}</Button>}
                            {r.stato !== "annullato" && <PulsantePdfRendiconto rendicontoId={r.id} className="h-6 gap-1 px-2 text-xs" />}</td>
                            ),
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );

  return (
    <div className="space-y-3">
      {companyId && sposta && canEditOrders && <SpostaRendiconto key={companyId + sposta.id} companyId={companyId} documento={sposta} chiudi={() => setSposta(null)} />}
      {/* Titolo, sezione e origine li disegna la pagina (`TestataConSezioni`): qui solo i comandi. */}
      <TestataScheda
        titolo={tr("Rendiconti")}
        nuovo={canEditOrders ? <ScriviRendicontoScegliCommessa daRapportini={daRapportini} onDaRapportiniChange={setDaRapportini} /> : undefined}
        altre={[
          ...(canEditOrders ? [{ etichetta: tr("Crea dai rapportini"), icona: Wand2, onSelect: () => setDaRapportini(true) }] : []),
          ...(perPdf.length ? [{ gruppo: tr("Esporta"), etichetta: `${tr("Rendiconti")} · PDF (${perPdf.length})`, icona: FileText, onSelect: () => setPdfAperto(true) }] : []),
        ]}
        azioni={<>
          {lettura.isFetching && !lettura.isLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={tr("Aggiornamento")} />}
          {caricato && vista === "elenco" && <PdfMultiplo key={companyId + JSON.stringify([filtri, intervallo])} tipo="rendiconti" aperto={pdfAperto} onAperto={setPdfAperto} righe={perPdf.map(r => ({
                  id: r.id, rendiconto: r, label: [fmtSafeDate(r.data, "dd/MM/yyyy"), "N. " + r.numero, r.commessa_nome, r.committente_nome, r.stato].join(" · "),
                }))} />}
        </>}
      />

      {/* Le altre viste contano la fatturazione, non il controllo: lì i filtri rapidi non dicono niente. */}
      {(vista === "elenco" || centro.ambito !== "periodo") && <FiltriRapidi ambito={centro.ambito} arretrati={arretrati.voci?.length}
        scelto={!filtri.stato ? "tutti" : filtri.stato === "bozza" ? "attesa" : filtri.stato === "confermato" ? "fatti" : filtri.stato === "ricontrollo" ? "ricontrollo" : null}
        conteggi={caricato && vista === "elenco" ? { tutti: avanzamento?.totale ?? 0, attesa: avanzamento?.attesa ?? 0, fatti: avanzamento?.fatti ?? 0, ricontrollo: senzaStato.filter((r) => r.da_ricontrollare).length } : {}}
        onMesi={() => centro.vai(centro.ambito === "mesi" ? "periodo" : "mesi")}
        onScegli={(f) => (f === "arretrati" ? centro.vai(centro.ambito === "arretrati" ? "periodo" : "arretrati", centro.ambito === "arretrati" ? {} : sceltiInElenco) : centro.vai("periodo", {}, { ...patchFiltri({ stato: STATO_RAPIDO[f] }), rap_rvista: null }))} />}
      {vista === "elenco" && centro.ambito === "periodo" && <AvvisoArretrati tipo="rendiconti" companyId={companyId} voci={arretrati.voci} onVedi={() => centro.vai("arretrati")} onMese={(m) => centro.vai("arretrati", { periodo: `m:${m}` })}
        onInizia={canEditOrders ? () => { centro.vai("arretrati"); giro.avvia(ordinaArretrati(arretrati.voci ?? [], "").map((v) => v.id)); } : undefined} />}

      {centro.ambito === "arretrati" ? <CentroArretrati tipo="rendiconti" voci={arretrati.voci} oggi={arretrati.oggi} isError={arretrati.isError} onRiprova={() => void arretrati.refetch()} filtri={centro.filtri} imposta={centro.imposta}
          puoControllare={() => canEditOrders} giro={giro} onApri={(v) => setAperto({ id: v.id, orderId: v.orderId })}
          barra={(scelti, svuota, tutti) => canEditOrders && barraDi("arretrati", scelti.map((v) => ({ id: v.id, orderId: v.orderId, etichetta: `${v.cantiere} · ${fmtSafeDate(v.data, "dd/MM/yyyy")}`, r: { id: v.id, totale: v.importi?.totale ?? 0, righe: v.righe ?? 0 } })), svuota,
            (id) => !!arretrati.voci && !arretrati.voci.some((v) => v.id === id), tutti)} />
        : centro.ambito === "mesi" ? <RiepilogoMensile tipo="rendiconti" companyId={companyId} oggi={arretrati.oggi} onMese={(m, x) => (x.resta && x.passato
          ? centro.vai("arretrati", { periodo: `m:${m}`, cantiere: x.cantiere, committente: x.committente })
          : centro.vai("periodo", {}, { ...patchFiltri({ ...FILTRI_AZIENDA_VUOTI, stato: x.resta ? "bozza" : "", cantiere: x.cantiere ?? "", committente: x.committente ?? "" }), rap_rvista: null, rap_periodo: null, rap_mese: m, rap_da: null, rap_a: null }))} />
        : vista === "dafatturare" ? <Suspense fallback={<CorniceRendiconti viste={viste}><Skeleton className="h-40 w-full rounded-xl" /></CorniceRendiconti>}><RendicontiPeriodoAzienda viste={viste} /></Suspense>
        : vista === "storico" ? <Suspense fallback={<CorniceRendiconti viste={viste}><Skeleton className="h-40 w-full rounded-xl" /></CorniceRendiconti>}><StoricoRendicontiPeriodo viste={viste} /></Suspense>
        : vista === "committenti" ? (
          <CorniceRendiconti viste={viste}
            periodo={<span className="text-xs text-slate-500" title={tr("Conta tutti i rendiconti dell'azienda, non solo quelli del periodo: «da fatturare» deve comprendere anche gli arretrati.")}>{tr("Tutti i periodi")}</span>}
            numeri={caricato ? [
              { etichetta: tr("Committenti"), valore: totCommittenti.committenti },
              { etichetta: tr("Totale"), valore: formatCurrency(totCommittenti.euro) },
              totCommittenti.daFatturare > 0 && { etichetta: tr("Da fatturare"), valore: formatCurrency(totCommittenti.daFatturare), tono: "ambra" },
            ] : undefined}
            filtri={<>
              <div className={cn(RICERCA_ELENCO, "max-sm:basis-full min-[1440px]:basis-32")}>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input value={cercaCommittente} onChange={(e) => setCercaCommittente(e.target.value)} placeholder={tr("Cerca committente o commessa")} aria-label={tr("Cerca committente o commessa")} className="h-8 w-full pl-8 text-xs" />
              </div>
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
            </>}>
            {elencoRendiconti}
          </CorniceRendiconti>
        ) : (
          <CorniceRendiconti
            viste={<div className="flex max-w-full flex-wrap items-center justify-end gap-2 max-sm:w-full"><SceltaColonne colonne={tab.scelta} />{viste}</div>}
            periodo={comandoPeriodo}
            avanzamento={caricato && avanzamento ? <BarraAvanzamento a={avanzamento} frase={tr("{fatti} di {totale} confermati", { fatti: avanzamento.fatti.toLocaleString(intlCampo()), totale: avanzamento.totale.toLocaleString(intlCampo()) })}
              attivo={filtri.stato === "confermato"} onClick={() => setFiltri({ stato: filtri.stato === "confermato" ? "" : "confermato" })} /> : undefined}
            numeri={caricato ? [
              { etichetta: tr("Rendiconti"), valore: tot.vivi, attivo: false, onClick: filtri.stato ? () => setFiltri({ stato: "" }) : undefined },
              { etichetta: tr("Totale"), valore: formatCurrency(tot.euro), nota: tot.senzaPrezzo > 0 ? tr("{n} senza prezzo", { n: tot.senzaPrezzo.toLocaleString(intlCampo()) }) : undefined },
              preferenze.data?.rendiconto_indicatori !== false && { etichetta: tr("Confermati"), valore: formatCurrency(tot.confermati) },
              preferenze.data?.rendiconto_indicatori !== false && { etichetta: tr("In verifica"), valore: formatCurrency(tot.verifica) },
              preferenze.data?.rendiconto_indicatori !== false && { etichetta: tr("Da inserire in SAL"), valore: formatCurrency(tot.daFatturare) },
              (tot.bozze > 0 || soloAttesa) && { etichetta: tr("Da confermare"), valore: tot.bozze, tono: "ambra", attivo: soloAttesa, onClick: () => setFiltri({ stato: soloAttesa ? "" : "bozza" }) },
            ] : undefined}
            filtri={<>
              <div className={cn(RICERCA_ELENCO, "max-sm:basis-full min-[1440px]:basis-32")}>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input value={filtri.cerca} onChange={(e) => setFiltri({ cerca: e.target.value })} placeholder={tr("Cerca nei rendiconti")} aria-label={tr("Cerca nei rendiconti")} className="h-8 w-full pl-8 text-xs" />
              </div>
              <OfficeSelect label={tr("Cantiere")} value={filtri.cantiere} onValueChange={(v) => setFiltri({ cantiere: v })} options={opzioniCantieri} className="h-8 w-32 text-xs max-sm:min-w-0 max-sm:flex-[1_1_40%]" />
              <OfficeSelect label={tr("Committente")} value={filtri.committente} onValueChange={(v) => setFiltri({ committente: v, cantiere: !v || righe.some(r => r.order_id === filtri.cantiere && chiaveCommittente(r) === v) ? filtri.cantiere : "" })} options={opzioniCommittenti} className="h-8 w-32 text-xs max-sm:min-w-0 max-sm:flex-[1_1_40%]" />
              <OfficeSelect label={tr("Stato")} value={filtri.stato} onValueChange={(v) => setFiltri({ stato: v as FiltriRendicontiAzienda["stato"] })} className="h-8 w-28 text-xs max-sm:min-w-0 max-sm:flex-[1_1_28%]"
                options={[{ value: "", label: tr("Stati") }, { value: "bozza", label: tr("Da confermare") }, { value: "ricontrollo", label: tr("Da ricontrollare") }, { value: "confermato", label: tr("Confermati senza modifiche") }, { value: "annullato", label: tr("Annullato") }]} />
              <OperationalExtraFilters count={(filtri.tipo ? 1 : 0) + (filtri.fatturazione ? 1 : 0)}>
              <OfficeSelect label={tr("Tipo")} value={filtri.tipo} onValueChange={(v) => setFiltri({ tipo: v as FiltriRendicontiAzienda["tipo"] })} className="h-8 w-32 text-xs max-sm:flex-1"
                options={[{ value: "", label: tr("Tipo") }, { value: "lavori", label: tr("Solo lavori") }, { value: "trasporti", label: tr("Solo trasporti") }]} />
              <OfficeSelect label={tr("Fatturazione")} value={filtri.fatturazione} onValueChange={(v) => setFiltri({ fatturazione: v as FiltriRendicontiAzienda["fatturazione"] })} className="h-8 w-40 text-xs max-sm:flex-1"
                options={[{ value: "", label: tr("Fatturazione") }, ...(Object.entries(nomeFatturazione) as Array<[FiltroFatturazione, string]>).map(([value, label]) => ({ value, label }))]} />
              </OperationalExtraFilters>
              {filtriAttivi && <Button variant="ghost" size="sm" className="h-8 text-xs sm:w-8 sm:px-0" title={tr("Togli i filtri")} aria-label={tr("Togli i filtri")} onClick={() => setFiltri(FILTRI_AZIENDA_VUOTI)}><X className="h-3.5 w-3.5 max-sm:mr-1" /><span className="sm:hidden">{tr("Togli i filtri")}</span></Button>}
            </>}>
            {barraConferma}
            {elencoRendiconti}
          </CorniceRendiconti>
        )}

      {voceGiro && (
        <RendicontoGiornalieroEditor key={voceGiro.id} orderId={voceGiro.orderId} rendicontoId={voceGiro.id} puoModificare={canEditOrders} onClose={giro.interrompi}
          giro={{ testata: <TestataSmaltimento giro={giro} titolo={`${voceGiro.cantiere} · ${voceGiro.committente.nome} · ${fmtSafeDate(voceGiro.data, "dd/MM/yyyy")}`} />, onFatto: () => giro.fatto(voceGiro.id) }} />
      )}
      {aperto && !voceGiro && (
        <RendicontoGiornalieroEditor key={aperto.id} orderId={aperto.orderId} rendicontoId={aperto.id} puoModificare={canEditOrders}
          prossimo={dopoAperto ? { etichetta: `${dopoAperto.commessa_nome} · ${fmtSafeDate(dopoAperto.data, "dd/MM/yyyy")}`, vai: () => apri(dopoAperto) } : null}
          onClose={() => { setAperto(null); void qc.invalidateQueries({ queryKey: ["rendiconti-azienda"] }); void qc.invalidateQueries({ queryKey: ["rendiconti-giornalieri"] }); }} />
      )}
    </div>
  );
}
