import { RisorseRapportini } from "@/components/orders/RisorseRapportini";
import { ElencoTelefono, RigaElenco, StatoRiga, note } from "@/components/shared/ElencoTelefono";
import { PdfMultiplo } from "@/components/orders/PdfMultiplo";
import { documentSearchErrors, prepareDocumentSearchFields } from "@/lib/search/documentTextSearch";
import { AzioniRapportino } from "@/components/orders/AzioniRapportino";
import { BarraApprovazioneMultipla } from "@/components/orders/BarraApprovazioneMultipla";
import { contaArretrato, GIORNI_ARRETRATO, inArretrato, selezionabile, selezioneValida } from "@/lib/orders/approvazioneMultipla";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
/**
 * Commesse → Rapportini: i documenti operativi del cantiere.
 *
 * Fino al 30/11/2026 qui dentro finivano anche le pagine del giornale dei lavori, con una
 * tendina «Tipo documento» per separarle. Ora il giornale ha la sua pillola accanto a
 * Rendiconti, e questo elenco torna a essere una cosa sola: i rapportini.
 */
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { BarraElenco, ColonneInBarra, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { BarraAvanzamento, ControlloFinito } from "@/components/orders/ControlloPeriodo";
import { IconaStato } from "@/components/orders/IconaStato";
import { AvvisoArretrati, FiltriRapidi, type FiltroRapido } from "@/components/orders/FiltriControllo";
import { CentroArretrati, TestataSmaltimento } from "@/components/orders/CentroArretrati";
import { RiepilogoMensile } from "@/components/orders/RiepilogoMensile";
import { ChiHaApprovato } from "@/components/orders/ChiHaApprovato";
import { useCentroArretrati, useSmaltimento } from "@/hooks/useCentroArretrati";
import { PARAMETRI_AMBITO, useAmbitoControllo } from "@/hooks/useAmbitoControllo";
import { ordinaArretrati, type Arretrato } from "@/lib/orders/centroArretrati";
import { useControlloInDiretta } from "@/hooks/useControlloInDiretta";
import { avanzamentoControllo, opzioniControllo, prossimoDaControllare, type VoceControllo } from "@/lib/orders/avanzamentoControllo";
import { PeriodoDocumenti } from "@/components/orders/PeriodoDocumenti";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowUpRight, BarChart3, ChevronLeft, ChevronRight, Download, FileDown, FileText, Image as ImageIcon, Loader2, NotebookPen, RefreshCcw, Search, X } from "lucide-react";
import { RapportiPeriodoDialog } from "@/components/documentiOperativi/RapportiPeriodoDialog";
import { TestataConSezioni, TestataScheda } from "@/components/orders/TestataScheda";
import { ScriviRapportiniScegliCommessa } from "@/components/orders/ScriviRapportiniScegliCommessa";
import { useAuth } from "@/contexts/AuthContext";
import { costiOreIndividuali } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkReportAuthorization } from "@/hooks/useWorkReportAuthorization";
import { canEnterWorkDiary } from "@/lib/authorization/workReportAccess";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { TabellaDocumentiCantiere } from "@/components/orders/TabellaDocumentiCantiere";
import { documentiCantiere } from "@/lib/orders/documentiCantiere";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNomiFasiCommessa, useNomiVociCommessa, useRapportino, useRapportiniMese, type RapportinoCompleto } from "@/hooks/useRapportiniMese";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { RapportinoBlocchi } from "@/components/campo/RapportinoBlocchi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AttesaDocumenti, DocumentiVuoti } from "@/components/orders/DocumentiVuoti";
import { ApprovaPerSettimana } from "@/components/orders/ApprovaPerSettimana";
import { ApprovaRapportinoPopup, useDecisioneRapportino } from "@/components/orders/DecisioneRapportino";
import { PulsantePdfRapportino } from "@/components/orders/PulsantePdfRapportino";
import { StoricoRapportino } from "@/components/orders/CorreggiRapportino";
import { GiornatePersonaPopup, SegnaGiornataPersona } from "@/components/orders/GiornataPersona";
import { QuadroEconomicoRapportino } from "@/components/orders/QuadroEconomicoRapportino";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency } from "@/lib/formatters";
import { campoWorkDay } from "@/lib/campo/workDay";
import { exportToCSV } from "@/lib/csvExport";
import { openRapportinoPdf } from "@/lib/campo/rapportinoPdf";
import { linkFileRiservato } from "@/lib/storage/fileRiservati";
import { toast } from "sonner";
import { METEO } from "@/lib/campo/rapportiniUfficio";
import { cn } from "@/lib/utils";
import {
  andamentoMese, campiRicercaRapportino, cantiereSuDueRighe, codiceAccanto, COLONNE_CSV, committenteDi, daControllare, feriali, filtraRapportini, giorniDelMese, giornoFeriale, intensita, mappaMese, meseValido, nomeCantiere,
  oreDi, orePerEsito, perCantiere, perGiorno, perPersona, personeDi, righeCsv, SENZA_COMMITTENTE, spostaMese, statoDi, totaliRapportini,
  type RapportinoRiga, type VistaRapportini,
} from "@/lib/orders/rapportiniMese";
import { etichettaPeriodoRapportini, intervalloRapportini, type PeriodoRapportini } from "@/lib/orders/periodoRapportini";
import type { StatoRapportino } from "@/lib/campo/rapportinoStato";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { supabase } from "@/integrations/supabase/client";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const RendicontiAzienda = lazy(() => import("@/components/orders/RendicontiAzienda"));
const DiarioAssistenzeAzienda = lazy(() => import("@/components/orders/DiarioAssistenzeAzienda").then((m) => ({ default: m.DiarioAssistenzeAzienda })));
/* Il giornale dei lavori era una pagina a sé nel menu: le tre cose dello stesso cantiere
   (documenti, rendiconti, giornale) stanno ora nella stessa scheda, una pillola per una. */
const GiornaleLavoriContenuto = lazy(() => import("@/pages/azienda/GiornaleLavori").then((m) => ({ default: m.GiornaleLavoriContenuto })));

const VISTE: { id: VistaRapportini; label: string; soloScrivania?: boolean }[] = [
  { id: "elenco", label: "Elenco" },
  { id: "giorni", label: "Per giorno" },
  { id: "cantieri", label: "Per cantiere" },
  { id: "persone", label: "Per persona" },
  { id: "mappa", label: "Mappa del mese", soloScrivania: true },
];

const STATI: Record<StatoRapportino, { label: string; classe: string }> = {
  inviato: { label: "Da approvare", classe: "border-amber-300 bg-amber-50 text-amber-700" },
  approvato: { label: "Approvato", classe: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  rifiutato: { label: "Rifiutato", classe: "border-red-200 bg-red-50 text-red-700" },
  bozza: { label: "Bozza", classe: "border-slate-200 bg-slate-50 text-slate-600" },
};

/** Come entra un rapportino nel controllo del periodo: rifiutati e bozze non sono né controllati né da controllare. */
const voceControllo = (r: RapportinoRiga): VoceControllo => {
  const codice = codiceAccanto(r.order), nome = nomeCantiere(r), committente = committenteDi(r), stato = statoDi(r);
  return { cantiere: r.order_id, nomeCantiere: codice ? `${nome} · ${codice}` : nome, committente: committente.chiave, nomeCommittente: committente.nome,
    esito: daControllare(r) ? "attesa" : stato === "approvato" ? "fatto" : null };
};
/** Un mese dal riepilogo si apre senza altri filtri addosso: se no il numero dell'elenco non sarebbe quello cliccato. */
const SENZA_FILTRI: Record<string, string | null> = { rap_stato: null, rap_arretrato: null, rap_giorno: null, rap_cantiere: null, rap_committente: null, rap_persona: null, rap_q: null, rap_vista: null, rap_periodo: null, rap_da: null, rap_a: null };
const STATO_RAPIDO: Record<Exclude<FiltroRapido, "arretrati">, string | null> = { tutti: null, attesa: "inviato", ricontrollo: "ricontrollo", fatti: "approvato" };
const RAPPORTINI_VUOTI: RapportinoCompleto[] = [];
const ORE_CELLA = ["", "bg-blue-100 text-blue-900", "bg-blue-200 text-blue-950", "bg-blue-500 text-white", "bg-blue-700 text-white"];

const numeroOre = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
const ore = (n: number) => `${numeroOre(n)} h`;
const inizialeMaiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const giornoLungo = (d: string) => inizialeMaiuscola(format(parseISO(d), "EEEE d MMMM", { locale: dateFnsCampo() }));
const giornoBreve = (d: string) => format(parseISO(d), "d MMM", { locale: dateFnsCampo() });
/** In italiano davanti ad aprile e agosto si dice «ad». */
const meseConAd = (m: string) => /-(04|08)$/.test(m);
const etichettaMese = (m: string) => inizialeMaiuscola(format(parseISO(`${m}-01`), "MMMM yyyy", { locale: dateFnsCampo() }));

function StatoBadge({ stato, ricontrollo }: { stato: StatoRapportino; ricontrollo?: boolean }) {
  const t = useT();
  if (ricontrollo) return <Badge variant="outline" className="whitespace-nowrap border-orange-300 bg-orange-50 py-0 text-[11px] font-medium text-orange-800"><IconaStato stato="ricontrollo" />{t("Da ricontrollare")}</Badge>;
  return <Badge variant="outline" className={cn("whitespace-nowrap py-0 text-[11px] font-medium", STATI[stato].classe)}><IconaStato stato={stato} />{t(STATI[stato].label)}</Badge>;
}

const meseScelto = (richiesto: string | null, corrente: string): string =>
  meseValido(richiesto) && richiesto <= corrente ? richiesto : corrente;

/** Chi c'era, in poco spazio: due nomi e quanti altri. */
function nomiBrevi(r: RapportinoRiga) {
  const nomi = personeDi(r).map((p) => p.nome);
  return nomi.length <= 2 ? nomi.join(", ") : `${nomi.slice(0, 2).join(", ")} +${nomi.length - 2}`;
}

/** Il PDF del rapportino: quello già pronto, altrimenti si genera (come nella commessa). */
function useScaricaPdf() {
  const t = useT();
  const qc = useQueryClient();
  const scarica = useMutation({
    mutationFn: (r: RapportinoCompleto) => openRapportinoPdf(r, r.order_id, qc),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["commesse-rapportini"] }); },
    onError: (e) => { toast.error(e instanceof Error ? e.message : t("PDF non disponibile, riprova.")); },
  });
  return { scarica: scarica.mutate, inCorso: scarica.isPending ? scarica.variables?.id ?? null : null };
}

type Sezione = "rapportini" | "rendiconti" | "giornale";

export default function RapportiniCommesse() {
  const { effectiveCompany } = useAuth();
  const t = useT();
  const permissions = usePermissions();
  const { canViewOrderAmounts, canViewTickets, canViewCosts, canViewManutenzione } = permissions;
  const canViewGiornaleLavori = canEnterWorkDiary(permissions);
  const [params, setParams] = useSearchParams();
  const accessoGiornale = useFeatureAccess("cantieri_avanzati");
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  // I filtri di questa scheda stavano già tutti nell'indirizzo (`rap_*`), quindi il tasto
  // indietro li ritrovava; mancava il ritorno dal menu, che va all'indirizzo nudo
  // (01/12/2026). «Rap_id» non si ricorda: è il rapportino aperto, non un filtro, e
  // tornando all'elenco riaprirebbe la scheda di uno di tre settimane fa. «Rap_arretrato»
  // si ricorda ma non si rimette: ci si arriva da un avviso, e chi ci entra ci resterebbe
  // dentro — l'elenco si riaprirebbe sempre sui soli arretrati (come il Cestino).
  useOperationalViewMemory(
    "rapportini",
    [
      "rap_sezione", "rap_vista", "rap_periodo", "rap_mese", "rap_da", "rap_a",
      "rap_giorno", "rap_cantiere", "rap_committente", "rap_persona", "rap_stato", "rap_q", "rap_arretrato", "rap_origine",
      "rap_r_cantiere", "rap_r_committente", "rap_r_stato", "rap_r_tipo", "rap_r_fatturazione", "rap_r_q",
      ...PARAMETRI_AMBITO,
    ],
    { nonRipristinare: { rap_arretrato: ["1"] }, nonRicordare: PARAMETRI_AMBITO },
  );
  const puoVedereGiornale = !!canViewGiornaleLavori && !isScopriPlan && (accessoGiornale.isEnabled || accessoGiornale.isPreview);
  // «Rapportini | Rendiconti | Giornale»: tre sezioni della stessa scheda, scelta nell'URL
  // (rap_sezione). I rendiconti hanno i prezzi: senza «Venduto e importi» non si offrono; il
  // giornale vuole il suo permesso e i cantieri avanzati.
  const chiesta = params.get("rap_sezione");
  const sezione = chiesta === "rendiconti" && canViewOrderAmounts ? "rendiconti"
    : chiesta === "giornale" && puoVedereGiornale ? "giornale"
    : "rapportini";
  const scegli = (v: Sezione) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (v !== sezione) next.delete("rap_id");
    if (v === "rapportini") next.delete("rap_sezione"); else next.set("rap_sezione", v);
    return next;
  }, { replace: true });
  const sezioni: [Sezione, string][] = [["rapportini", t("Rapportini")]];
  if (canViewOrderAmounts) sezioni.push(["rendiconti", t("Rendiconti")]);
  if (puoVedereGiornale) sezioni.push(["giornale", t("Giornale")]);
  const selettore = sezioni.length > 1
    ? <VisteElenco valore={sezione} onCambia={scegli} label={t("Sezione")} viste={sezioni.map(([id, nome]) => ({ id, nome }))} />
    : null;
  // Cambiando azienda non resta niente della precedente.
  const chiave = effectiveCompany?.id ?? "nessuna-azienda";
  const puoAssistenze = canViewTickets && sezione !== "giornale" && (sezione !== "rendiconti" || canViewCosts);
  const origine = puoAssistenze && params.get("rap_origine") === "assistenze" ? "assistenze"
    : puoAssistenze && canViewManutenzione && params.get("rap_origine") === "manutenzioni" ? "manutenzioni" : "commesse";
  // Il titolo segue la sezione aperta, anche da un collegamento diretto.
  return (
    <div className="documenti-cantiere space-y-3">
      <TestataConSezioni titolo={t(sezione === "rendiconti" ? "Rendiconti" : sezione === "giornale" ? "Giornale lavori" : "Rapportini")} icona={NotebookPen} sezioni={<>
        {selettore}
        {puoAssistenze && (
          <OfficeSelect label={t("Origine dei documenti")} value={origine} className="h-8 w-32 text-xs sm:max-[819px]:w-[7.5rem] max-sm:w-auto max-sm:min-w-[7rem] max-sm:flex-1"
            options={[{ value: "commesse", label: t("Commesse") }, { value: "assistenze", label: t("Assistenze") }, ...(canViewManutenzione ? [{ value: "manutenzioni", label: t("Manutenzioni") }] : [])]}
            onValueChange={(v) => setParams((prev) => {
              const next = new URLSearchParams(prev);
              if (v !== "commesse") next.set("rap_origine", v);
              else next.delete("rap_origine");
              next.delete("rap_id");
              return next;
            }, { replace: true })} />
        )}
      </>}>
      {origine !== "commesse" ? <Suspense fallback={<AttesaDocumenti />}><DiarioAssistenzeAzienda key={`${chiave}:${sezione}:${origine}`} rendiconti={sezione === "rendiconti"} manutenzioni={origine === "manutenzioni"} /></Suspense>
      : sezione === "rendiconti" ? (
        <Suspense fallback={<AttesaDocumenti />}><RendicontiAzienda key={chiave} /></Suspense>
      ) : sezione === "giornale" ? (
        <Suspense fallback={<AttesaDocumenti />}><GiornaleLavoriContenuto key={chiave} incorporata /></Suspense>
      ) : (
        <Pagina key={chiave} companyId={effectiveCompany?.id} />
      )}
      </TestataConSezioni>
    </div>
  );
}

function Pagina({ companyId }: { companyId?: string }) {
  const t = useT();
  const { user, viewAsUserId, viewAsRole } = useAuth();
  const reportAuthorization = useWorkReportAuthorization();
  const { canViewCosts, canEditOrders, actionPermissionsRevision } = costiOreIndividuali(usePermissions());
  const accessoDocumenti = JSON.stringify([companyId, user?.id, viewAsUserId, viewAsRole, actionPermissionsRevision]);
  const [personaAperta, setPersonaAperta] = useState<string | null>(null);
  const [filtriAperti,setFiltriAperti] = useState(false);
  const [statisticheAperte, setStatisticheAperte] = useState(false);
  const [pdfAperto, setPdfAperto] = useState(false);
  const [postoColonne, setPostoColonne] = useState<HTMLElement | null>(null);
  const [segna, setSegna] = useState<{ employeeId?: string } | null>(null);
  const isMobile = useIsMobile();
  const pdf = useScaricaPdf();
  const [params, setParams] = useSearchParams();
  const oggi = campoWorkDay();
  const meseCorrente = oggi.slice(0, 7);
  const mese = meseScelto(params.get("rap_mese"), meseCorrente);
  const vistaRichiesta = params.get("rap_vista") as VistaRapportini | null;
  const periodoRichiesto = params.get("rap_periodo");
  const periodo: PeriodoRapportini = ["tutti", "mese", "ultimi30", "anno", "personalizzato"].includes(periodoRichiesto ?? "")
    ? periodoRichiesto as PeriodoRapportini
    : "mese";
  const intervallo = intervalloRapportini(periodo, oggi, mese, params.get("rap_da") ?? "", params.get("rap_a") ?? "");
  const periodoLabel = intervallo ? etichettaPeriodoRapportini(intervallo) : t("Periodo da completare");
  const visteDisponibili = VISTE.filter((v) => !(v.soloScrivania && (isMobile || periodo !== "mese")));
  const vista = visteDisponibili.some((v) => v.id === vistaRichiesta) ? vistaRichiesta! : "elenco";
  const giorno = params.get("rap_giorno") || "";
  const cantiere = params.get("rap_cantiere") || "";
  const committente = params.get("rap_committente") || "";
  const persona = params.get("rap_persona") || "";
  const stato = params.get("rap_stato") || "";
  const testo = params.get("rap_q") || "";
  const erroriRicerca = useMemo(() => documentSearchErrors(testo), [testo]);
  const aperto = params.get("rap_id");
  const arretrato = params.get("rap_arretrato") === "1" && (!stato || stato === "inviato");
  const { canApprove, puoDecidereSu } = useDecisioneRapportino("");
  const [lottoInCorso, setLottoInCorso] = useState(false);
  // Gli arretrati di tutti i mesi prima, il riepilogo dei mesi e il giro guidato.
  const soloDi = reportAuthorization.others ? null : user?.id ?? null;
  const centro = useAmbitoControllo("rapportini");
  const arretrati = useCentroArretrati("rapportini", companyId, soloDi);
  const giro = useSmaltimento(arretrati.voci, () => toast.info(t("Questo documento l'ha già controllato un collega: passo al prossimo.")));
  // Col pulsante «Arretrati» cantiere e committente scelti restano (prima si perdevano). L'avviso in alto li mostra tutti.
  const sceltiInElenco = { cantiere, committente };
  const apriArretrati = () => centro.vai("arretrati", sceltiInElenco);
  const puoControllare = (v: Arretrato) => canApprove && puoDecidereSu(v.userId);
  useControlloInDiretta(companyId, lottoInCorso);
  const [scelta, setScelta] = useState<{ chiave: string; ids: Set<string> }>({ chiave: "", ids: new Set() });

  const imposta = (patch: Record<string, string | null>, replace = true) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      // Lo stato scelto manualmente sostituisce il sottoinsieme degli arretrati.
      if ("rap_stato" in patch && !("rap_arretrato" in patch)) next.delete("rap_arretrato");
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      return next;
    }, { replace });

  const letturaRapportini = useRapportiniMese(companyId, periodo === "mese" ? mese : intervallo, canViewCosts);
  const righeNative = letturaRapportini.data ?? RAPPORTINI_VUOTI;
  const righe = useMemo(()=>reportAuthorization.others ? righeNative : righeNative.filter(r=>r.user_id===user?.id),[righeNative,reportAuthorization.others,user?.id]);
  // Un mese vuoto non è un'azienda che non ne ha mai avuti: solo a lei si spiega a cosa serve la pagina.
  const { data: maiUno = false } = useQuery({
    queryKey: ["rapportini-mai-uno", companyId],
    enabled: Boolean(companyId) && letturaRapportini.isSuccess && righeNative.length === 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("campo_rapportini").select("id").eq("company_id", companyId!).limit(1);
      if (error) throw error;
      return data.length === 0;
    },
  });
  const isLoading = letturaRapportini.isLoading;
  // Rilettura fallita con i rapportini del periodo già letti: si resta su quelli. Prima l'avviso prendeva il
  // posto dell'elenco e del riepilogo del periodo, e chiudeva il pop-up aperto (18/12/2026).
  const isError = letturaRapportini.isError && !letturaRapportini.data;
  const isFetching = letturaRapportini.isFetching;
  const refetch = () => letturaRapportini.refetch();
  const cercaNeiRapportini = !!testo.trim();
  const testiRicerca = useMemo(() => cercaNeiRapportini
    ? new Map(righe.map(r => [r.id, prepareDocumentSearchFields(campiRicercaRapportino(r))])) : undefined,
  [righe, cercaNeiRapportini]);

  const senzaGiorno = useMemo(() => {
    const base = cantiere || committente || persona || stato || testo ? filtraRapportini(righe, { cantiere, committente, persona, stato, testo }, testiRicerca) : righe;
    return arretrato ? base.filter((r) => inArretrato(r, oggi)) : base;
  }, [righe, cantiere, committente, persona, stato, testo, arretrato, oggi, testiRicerca]);
  // L'arretrato si conta a prescindere dal suo stesso filtro, così il numero resta e il clic lo toglie.
  const senzaStato = useMemo(() => cantiere || committente || persona || testo || giorno ? filtraRapportini(righe, { cantiere, committente, persona, testo, giorno }, testiRicerca) : righe, [righe, cantiere, committente, persona, testo, giorno, testiRicerca]);
  const nArretrato = useMemo(() => contaArretrato(senzaStato, oggi), [senzaStato, oggi]);
  // L'avanzamento conta sempre anche gli approvati: con «Solo da approvare» il totale non deve ridursi a chi resta.
  const soloAttesa = stato === "inviato";
  const avanzamento = useMemo(() => avanzamentoControllo(senzaStato.map(voceControllo)), [senzaStato]);
  const filtrate = useMemo(() => giorno ? filtraRapportini(senzaGiorno, { giorno }) : senzaGiorno, [senzaGiorno, giorno]);
  const documenti = useMemo(() => vista === "elenco" ? documentiCantiere(filtrate, [], "rapportino") : [], [filtrate, vista]);
  const totali = useMemo(() => totaliRapportini(filtrate), [filtrate]);
  const oreEsito = useMemo(() => orePerEsito(filtrate), [filtrate]);
  const mostraAndamento = statisticheAperte && !isMobile && periodo === "mese";
  const andamento = useMemo(() => mostraAndamento ? andamentoMese(senzaGiorno, mese) : [], [mostraAndamento, senzaGiorno, mese]);
  // Senza filtri le tendine e il riepilogo usano gli stessi gruppi.
  const filtriAttivi = !!(arretrato || giorno || cantiere || committente || persona || stato || testo);
  const tuttiCantieri = useMemo(() => perCantiere(righe), [righe]);
  const tuttePersone = useMemo(() => perPersona(righe), [righe]);
  const cantieri = useMemo(() => filtriAttivi ? perCantiere(filtrate) : tuttiCantieri, [filtrate, filtriAttivi, tuttiCantieri]);
  const persone = useMemo(() => filtriAttivi ? perPersona(filtrate) : tuttePersone, [filtrate, filtriAttivi, tuttePersone]);
  const dettaglioAperto = !!aperto;
  const servonoGiorni = vista === "giorni" || dettaglioAperto;
  const giorni = useMemo(() => servonoGiorni ? perGiorno(filtrate) : [], [filtrate, servonoGiorni]);

  // Le tendine propongono tutto il mese, non solo quello che i filtri lasciano. Con «Solo da approvare» invece resta
  // chi ha ancora qualcosa in attesa, col numero, e i numeri seguono gli altri filtri: sono quelli dell'elenco sotto.
  const vociMenu = useMemo(() => (soloAttesa && (persona || testo || giorno) ? filtraRapportini(righe, { persona, testo, giorno }, testiRicerca) : righe).map(voceControllo),
    [righe, soloAttesa, persona, testo, giorno, testiRicerca]);
  const cantieriMenu = useMemo(() => opzioniControllo(committente ? vociMenu.filter((v) => v.committente === committente) : vociMenu, "cantiere", soloAttesa, cantiere), [vociMenu, committente, soloAttesa, cantiere]);
  const committentiMenu = useMemo(() => opzioniControllo(vociMenu, "committente", soloAttesa, committente), [vociMenu, soloAttesa, committente]);
  const opzioniCantieri = useMemo(() => {
    const scelto = cantiere && !cantieriMenu.some((v) => v.value === cantiere) ? [{ value: cantiere, label: t("Cantiere scelto") }] : [];
    return [{ value: "", label: t("Cantieri") }, ...scelto, ...cantieriMenu];
  }, [cantieriMenu, cantiere, t]);
  const opzioniCommittenti = useMemo(() => {
    const scelto = committente && !committentiMenu.some((v) => v.value === committente) ? [{ value: committente, label: t("Committente scelto") }] : [];
    const voci = committentiMenu.map((v) => (v.nome === SENZA_COMMITTENTE ? { ...v, label: v.label.replace(SENZA_COMMITTENTE, t(SENZA_COMMITTENTE)) } : v))
      .map((v) => ({ ...v, nota: soloAttesa && v.attesa > 0 ? t("Cantieri: {cantieri} · Da approvare: {n}", { cantieri: v.cantieriAperti, n: v.attesa }) : undefined }));
    return [{ value: "", label: t("Committenti") }, ...scelto, ...voci];
  }, [committentiMenu, committente, soloAttesa, t]);
  // Finito un cantiere: prima gli altri dello stesso committente, poi il committente dopo (il filtro lo segue).
  const prossimoCantiere = useMemo(() => soloAttesa && cantiere ? prossimoDaControllare(opzioniControllo(vociMenu, "cantiere", true, cantiere), cantiere) : null, [vociMenu, soloAttesa, cantiere]);
  const prossimoCommittente = useMemo(() => soloAttesa && committente && !cantiere ? prossimoDaControllare(committentiMenu, committente) : null, [committentiMenu, soloAttesa, committente, cantiere]);
  const opzioniPersone = useMemo(() => {
    const voci = tuttePersone.map((p) => ({ value: p.chiave, label: p.ditta ? t("{nome} (ditta)", { nome: String(p.nome ?? "") }) : p.nome }))
      .sort((a, b) => a.label.localeCompare(b.label, "it"));
    const scelta = persona && !voci.some((v) => v.value === persona) ? [{ value: persona, label: t("Persona scelta") }] : [];
    return [{ value: "", label: t("Persone") }, ...scelta, ...voci];
  }, [tuttePersone, persona, t]);

  const mesePrima = periodo === "mese" ? { etichetta: t(meseConAd(spostaMese(mese, -1)) ? "Vai ad {mese}" : "Vai a {mese}", { mese: etichettaMese(spostaMese(mese, -1)).toLowerCase() }), vai: () => imposta({ rap_mese: spostaMese(mese, -1), rap_giorno: null }) } : null;
  const schedaPersona = persone.find((p) => p.chiave === personaAperta) ?? null;
  const elencoNavigabile = useMemo(() => dettaglioAperto ? giorni.flatMap((g) => g.righe) : [], [giorni, dettaglioAperto]);
  const indiceAperto = aperto ? elencoNavigabile.findIndex((r) => r.id === aperto) : -1;
  // Nel giro degli arretrati, e per un documento di un altro mese, si legge solo quello aperto (e il prossimo, già pronto).
  const apertoId = giro.corrente ?? aperto;
  const nelPeriodo = apertoId ? righe.find((r) => r.id === apertoId) ?? null : null;
  const letturaUno = useRapportino(companyId, nelPeriodo || (!giro.corrente && isLoading) ? null : apertoId, canViewCosts);
  useRapportino(companyId, giro.corrente ? giro.successivo : null, canViewCosts);
  const uno = letturaUno.data && (reportAuthorization.others || letturaUno.data.user_id === user?.id) ? letturaUno.data : null;
  const selezionato = nelPeriodo ?? uno;
  // La selezione vive finché non cambiano filtri o periodo; poi si svuota da sola.
  const chiaveFiltri = [periodo, periodoLabel, giorno, cantiere, committente, persona, stato, testo, arretrato].join("|");
  const selezionabili = useMemo(() => canApprove ? filtrate.filter((r) => selezionabile(r, puoDecidereSu)) : [], [canApprove, filtrate, puoDecidereSu]);
  const idSelezionabili = useMemo(() => new Set(selezionabili.map((r) => r.id)), [selezionabili]);
  const sceltiIds = useMemo(() => selezioneValida(scelta.chiave === chiaveFiltri ? scelta.ids : new Set<string>(), selezionabili), [scelta, chiaveFiltri, selezionabili]);
  const sceltiRighe = selezionabili.filter((r) => sceltiIds.has(r.id)).map((r) => ({ id: r.id, orderId: r.order_id, etichetta: `${nomeCantiere(r)} · ${giornoBreve(r.data_lavoro)}` }));
  const alternaUno = (id: string) => setScelta({ chiave: chiaveFiltri, ids: new Set(sceltiIds.has(id) ? [...sceltiIds].filter((x) => x !== id) : [...sceltiIds, id]) });
  const pulisci = () => imposta({ rap_giorno: null, rap_cantiere: null, rap_committente: null, rap_persona: null, rap_stato: null, rap_q: null, rap_vista: null, rap_arretrato: null });
  const vaiA = (patch: Record<string, string | null>) => imposta({ rap_vista: null, ...patch });

  const numeri: { label: string; valore: string; nota?: string; onClick?: () => void; evidenza?: boolean; attivo?: boolean; soloScrivania?: boolean }[] = [
    { label: t("Rapportini"), valore: totali.rapportini.toLocaleString(intlCampo()), attivo: false, onClick: stato ? () => imposta({ rap_stato: null }) : undefined },
    {
      label: t("Ore lavorate"), valore: ore(totali.ore),
      nota: [t("Ore approvate") + " " + ore(oreEsito.approvate), t("Ore in attesa") + " " + ore(oreEsito.attesa)].join(" · "),
    },
    { label: t("Cantieri"), valore: totali.cantieri.toLocaleString(intlCampo()) },
    { label: t("Persone"), valore: totali.persone.toLocaleString(intlCampo()), soloScrivania: true },
    {
      label: t("Giorni lavorati"),
      soloScrivania: true,
      valore: totali.giorni.toLocaleString(intlCampo()),
      nota: giorno || periodo !== "mese" ? undefined : t("{n} feriali", { n: String(feriali(mese, oggi) ?? "") }),
    },
    { label: t("Media al giorno"), soloScrivania: true, valore: totali.giorni ? ore(totali.ore / totali.giorni) : "—" },
    {
      label: t("Da approvare"),
      valore: totali.daApprovare.toLocaleString(intlCampo()),
      evidenza: totali.daApprovare > 0,
      onClick: () => imposta({ rap_stato: stato === "inviato" && !arretrato ? null : "inviato" }),
    },
    ...(nArretrato > 0 || arretrato ? [{
      label: t(isMobile ? "Oltre {n} gg" : "Fermi da oltre {n} giorni", { n: GIORNI_ARRETRATO }),
      valore: nArretrato.toLocaleString(intlCampo()),
      evidenza: nArretrato > 0,
      attivo: arretrato,
      onClick: () => imposta(arretrato ? { rap_arretrato: null, rap_stato: null } : { rap_arretrato: "1", rap_stato: "inviato" }),
    }] : []),
    ...(canViewCosts ? [{
      label: t("Manodopera"),
      soloScrivania: true,
      valore: totali.costo.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }),
      nota: totali.conCosto < totali.rapportini ? t("su {n} approvati", { n: String(totali.conCosto ?? "") }) : undefined,
    }] : []),
  ];

  const esportaCsv = () => {
    const suffisso = giorno || (periodo === "mese" ? mese : intervallo?.da ? `${intervallo.da}_${intervallo.a}` : "tutti");
    exportToCSV(righeCsv(filtrate, canViewCosts), COLONNE_CSV.filter((c) => canViewCosts || c.key !== "costo"), `rapportini-${suffisso}.csv`);
  };

  const conNumeri = !!intervallo && !isError && !isLoading;
  const perPdf = useMemo(() => isMobile ? [] : filtrate.filter((r) => ["inviato", "approvato"].includes(statoDi(r))), [filtrate, isMobile]);

  return (
    <div className="space-y-3">
      {/* Schema comune (23/12/2026): nella testata i comandi, nella riga dei numeri il periodo, nella barra
          ricerca e filtri a sinistra, viste e colonne a destra. */}
      <TestataScheda
        titolo={t("Rapportini")}
        nuovo={canEditOrders ? <ScriviRapportiniScegliCommessa /> : undefined}
        altre={!isMobile && !isLoading && !isError && filtrate.length > 0 ? [
          ...(perPdf.length ? [{ gruppo: t("Esporta"), etichetta: `${t("Rapportini")} · PDF (${perPdf.length})`, icona: FileText, onSelect: () => setPdfAperto(true) }] : []),
          { gruppo: t("Esporta"), soloComputer: true, etichetta: "CSV (Excel)", icona: FileDown, onSelect: esportaCsv },
        ] : undefined}
        azioni={<>
          {isFetching && !isLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={t("Aggiornamento")} />}
          {(totali.daApprovare > 0 || nArretrato > 0) && <ApprovaPerSettimana variant="outline" size="sm" breve className="h-8 px-2.5 text-xs max-sm:shrink-0" />}
          {/* Da telefono un comando solo per i PDF, quello del periodo. Da computer i PDF scelti stanno nel menu «⋯»: in
              fila mandavano a capo la testata e tutta la scheda partiva 42px più in basso delle altre (24/12/2026). */}
          {!isError && !isLoading && !isMobile && <PdfMultiplo key={companyId + chiaveFiltri} tipo="rapportini" aperto={pdfAperto} onAperto={setPdfAperto} righe={pdfAperto ? perPdf.map(r => ({
            id: r.id, label: [giornoBreve(r.data_lavoro), nomeCantiere(r), personeDi(r).map(p => p.nome).join(", "), statoDi(r)].filter(Boolean).join(" · "),
            pdf_url: (r as RapportinoCompleto).pdf_url,
          })) : []} />}
          {intervallo && !isError && !isLoading && <RapportiPeriodoDialog compatto key={accessoDocumenti} companyId={companyId} mese={periodo === "mese" ? mese : periodoLabel} righe={filtrate as RapportinoCompleto[]} conDatiEconomici={canViewCosts} />}
        </>}
      />

      <FiltriRapidi ambito={centro.ambito} arretrati={arretrati.voci?.length}
        scelto={!stato ? "tutti" : stato === "inviato" ? "attesa" : stato === "approvato" ? "fatti" : stato === "ricontrollo" ? "ricontrollo" : null}
        conteggi={conNumeri ? { tutti: avanzamento?.totale ?? 0, attesa: avanzamento?.attesa ?? 0, fatti: avanzamento?.fatti ?? 0, ricontrollo: senzaStato.filter((r) => r.da_ricontrollare).length } : {}}
        onMesi={() => centro.vai(centro.ambito === "mesi" ? "periodo" : "mesi")}
        onScegli={(f) => (f === "arretrati" ? centro.vai(centro.ambito === "arretrati" ? "periodo" : "arretrati", centro.ambito === "arretrati" ? {} : sceltiInElenco) : centro.vai("periodo", {}, { rap_stato: STATO_RAPIDO[f], rap_arretrato: null }))} />
      {centro.ambito === "periodo" && <AvvisoArretrati tipo="rapportini" companyId={companyId} voci={arretrati.voci} soloDi={soloDi} onVedi={() => centro.vai("arretrati")} onMese={(m) => centro.vai("arretrati", { periodo: `m:${m}` })}
        onInizia={arretrati.voci?.some(puoControllare) ? () => { centro.vai("arretrati"); giro.avvia(ordinaArretrati(arretrati.voci!, "").filter(puoControllare).map((v) => v.id)); } : undefined} />}
      {centro.ambito === "arretrati" && <CentroArretrati tipo="rapportini" voci={arretrati.voci} oggi={arretrati.oggi} isError={arretrati.isError} onRiprova={() => void arretrati.refetch()} filtri={centro.filtri} imposta={centro.imposta}
        puoControllare={puoControllare} giro={giro} conCosti={canViewCosts} onApri={(v) => imposta({ rap_id: v.id }, false)}
        barra={(scelti, svuota, tutti) => canApprove && <BarraApprovazioneMultipla scelti={scelti.map((v) => ({ id: v.id, orderId: v.orderId, etichetta: `${v.cantiere} · ${format(parseISO(v.data), "dd/MM/yyyy")}` }))} onSvuota={svuota} tutti={tutti}
          onApri={(id) => imposta({ rap_id: id }, false)} onFinito={(fatti) => { arretrati.togli(fatti); void arretrati.refetch(); }} onInCorso={setLottoInCorso} risolto={(id) => !!arretrati.voci && !arretrati.voci.some((v) => v.id === id)} />} />}
      {centro.ambito === "mesi" && <RiepilogoMensile tipo="rapportini" companyId={companyId} oggi={oggi} soloDi={soloDi} onMese={(m, x) => (x.resta && x.passato
        ? centro.vai("arretrati", { periodo: `m:${m}`, cantiere: x.cantiere, committente: x.committente })
        : centro.vai("periodo", {}, { ...SENZA_FILTRI, rap_mese: m, rap_cantiere: x.cantiere ?? null, rap_committente: x.committente ?? null, rap_stato: x.resta ? "inviato" : null }))} />}

      {centro.ambito === "periodo" && <>
      <section className={cn(statisticheAperte && conNumeri && "overflow-hidden rounded-xl border border-slate-200 bg-white")}>
        <OperationalSummary embedded={statisticheAperte && conNumeri} label={t("Riepilogo rapportini")} icon={NotebookPen}
          prima={conNumeri && avanzamento ? <BarraAvanzamento a={avanzamento} frase={t("{fatti} di {totale} approvati", { fatti: avanzamento.fatti.toLocaleString(intlCampo()), totale: avanzamento.totale.toLocaleString(intlCampo()) })}
            attivo={stato === "approvato"} onClick={() => imposta({ rap_stato: stato === "approvato" ? null : "approvato" })} /> : undefined}
          title={giorno ? giornoLungo(giorno) : periodo === "mese" ? t("Il lavoro del mese") : periodo === "tutti" ? t("Tutti i rapportini") : periodoLabel}
          destra={<>
            {conNumeri && (
              <Button type="button" variant="outline" size="sm" aria-expanded={statisticheAperte} aria-label={periodo === "mese" ? t("Statistiche del mese") : t("Statistiche del periodo")} title={periodo === "mese" ? t("Statistiche del mese") : t("Statistiche del periodo")}
                className={cn("h-8 gap-1.5 px-2.5 text-xs shadow-none max-sm:order-last max-sm:flex-auto [&_svg]:size-3.5", statisticheAperte && "border-orange-200 bg-orange-50 text-[color:var(--blu)] dark:text-white")}
                onClick={() => setStatisticheAperte((v) => !v)}><BarChart3 aria-hidden="true" /><span>{t("Statistiche")}</span></Button>
            )}
            <PeriodoDocumenti periodo={periodo} mese={mese} nomeMese={etichettaMese(mese)} meseCorrente={meseCorrente} spostaMese={spostaMese}
              da={params.get("rap_da") ?? ""} a={params.get("rap_a") ?? ""} imposta={imposta} />
          </>}>
          {conNumeri ? numeri.filter(n => !n.soloScrivania && (!isMobile || n.onClick || n.label === t("Ore lavorate"))).map(n => <OperationalSummaryMetric key={n.label} label={n.label} value={n.valore} hint={n.nota} tone={n.evidenza ? "amber" : undefined} onClick={n.onClick} active={n.attivo ?? (!!n.onClick && stato === "inviato")} />) : null}
        </OperationalSummary>
        {conNumeri && <div hidden={!statisticheAperte}>
          <div className="grid grid-cols-2 gap-3 border-t border-slate-200 px-3 py-2 sm:grid-cols-4">
            {numeri.filter((n) => n.soloScrivania).map((n) => <div key={n.label}>
              <span className="block text-xs font-semibold uppercase text-slate-500">{n.label}</span>
              <span className="block text-base font-semibold tabular-nums text-slate-900">{n.valore}</span>
              {n.nota && <span className="text-xs text-slate-500">{n.nota}</span>}
            </div>)}
          </div>
              {/* Le statistiche: l'andamento del mese e dove sono andate le ore */}
              {mostraAndamento && (
                <aside className="grid min-w-0 gap-3 border-t border-slate-200 p-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:border-l xl:border-t-0">
                  <div aria-label={t("Ore per giorno")} className="min-w-0">
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-semibold text-slate-900">{t("Ore per giorno")}</h2>
                      <span className="truncate text-xs text-slate-400">{t("Clicca un giorno")}</span>
                    </div>
                    <div className="h-36 min-w-0">
                      <ResponsiveContainer width="100%" height={144} minWidth={0}>
                        <BarChart data={andamento} margin={{ top: 4, right: 0, bottom: 0, left: -22 }}>
                          <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                          <XAxis dataKey="giorno" tickLine={false} axisLine={false} interval={1} tick={{ fontSize: 10, fill: "#64748b" }} />
                          <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={44} tick={{ fontSize: 10, fill: "#64748b" }} />
                          <Tooltip cursor={{ fill: "#f1f5f9", fillOpacity: 0.6 }} content={<SuggerimentoGiorno />} />
                          <Bar dataKey="ore" radius={[3, 3, 0, 0]} maxBarSize={22} cursor="pointer" isAnimationActive={false}
                            onClick={(d: { payload?: { data?: string } }) => {
                              const g = d?.payload?.data;
                              if (g) imposta({ rap_giorno: giorno === g ? null : g });
                            }}>
                            {andamento.map((p) => (
                              <Cell key={p.data} fill={p.data === giorno ? "#f97316" : giorno ? "#bfdbfe" : p.feriale ? "#2563eb" : "#94a3b8"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div aria-label={t("Cantieri con più ore")} className="min-w-0">
                    <h2 className="mb-2 text-sm font-semibold text-slate-900">{t("Dove sono andate le ore")}</h2>
                    {cantieri.length === 0 ? <p className="text-xs text-slate-500">{t("Nessun cantiere con questi filtri.")}</p> : (
                      <ul className="space-y-1.5">
                        {cantieri.slice(0, 5).map((c) => (
                          <li key={c.orderId}>
                            <button type="button" className="group block w-full text-left" onClick={() => imposta({ rap_cantiere: cantiere === c.orderId ? null : c.orderId })}>
                              <span className="flex items-baseline justify-between gap-2 text-xs">
                                <span className="truncate text-slate-700 group-hover:text-slate-950">{c.nome}</span>
                                <span className="shrink-0 font-semibold tabular-nums text-slate-900">{ore(c.ore)}</span>
                              </span>
                              <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                                <span className="block h-full rounded-full bg-blue-600" style={{ width: `${cantieri[0].ore > 0 ? Math.max(3, (c.ore / cantieri[0].ore) * 100) : 0}%` }} />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </aside>
              )}
        </div>}
      </section>

      {intervallo && !isError && (
        <BarraElenco label={t("Filtri")} classeFiltri="max-sm:flex-wrap"
          destra={<>
            <span ref={setPostoColonne} className="shrink-0 empty:hidden max-sm:hidden" />
            <VisteElenco comeSchede className="max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:[&_button]:h-9" valore={vista} onCambia={(v) => imposta({ rap_vista: v === "elenco" ? null : v })} label={t("Dividi i rapportini")} viste={visteDisponibili.map((v) => ({ id: v.id, nome: t(v.label) }))} />
          </>}
          sotto={<>
            {erroriRicerca.length > 0 && <p role="status" className="pt-2 text-xs text-amber-700">{erroriRicerca.map(e => t(e)).join(" ")}</p>}
            {filtriAttivi && (
              <div className="flex flex-wrap items-center gap-2 pt-2 text-xs text-slate-600">
                {giorno && (
                  <button type="button" className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 font-medium text-blue-800" onClick={() => imposta({ rap_giorno: null })}>
                    {giornoLungo(giorno)} <X className="h-3 w-3" aria-label={t("Togli il giorno")} />
                  </button>
                )}
                {[
                  { key: "rap_cantiere", value: cantiere, label: opzioniCantieri.find((v) => v.value === cantiere)?.label },
                  { key: "rap_committente", value: committente, label: opzioniCommittenti.find((v) => v.value === committente)?.label },
                  { key: "rap_persona", value: persona, label: opzioniPersone.find((v) => v.value === persona)?.label },
                  { key: "rap_stato", value: stato, label: stato === "ricontrollo" ? t("Da ricontrollare") : t(STATI[stato as StatoRapportino]?.label ?? "") },
                  { key: "rap_q", value: testo, label: t("Ricerca: {testo}", { testo }) },
                  { key: "rap_arretrato", value: arretrato ? "1" : "", label: t("Fermi da oltre {n} giorni", { n: GIORNI_ARRETRATO }) },
                ].filter((f) => f.value).map((f) => <button key={f.key} type="button" aria-label={t("Togli filtro: {filtro}", { filtro: String(f.label ?? "") })} onClick={() => imposta({ [f.key]: null })}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-slate-100">
                  {f.label}<X className="h-3 w-3" aria-hidden="true" />
                </button>)}
                <span>{t(filtrate.length === 1 ? "{n} rapportino su {totale}" : "{n} rapportini su {totale}", { n: filtrate.length.toLocaleString(intlCampo()), totale: righe.length.toLocaleString(intlCampo()) })}</span>
                <button type="button" className="ml-auto font-medium text-slate-700 underline-offset-2 hover:underline" onClick={pulisci}>{t("Togli i filtri")}</button>
              </div>
            )}

          </>}>
          <div className={cn(RICERCA_ELENCO, "max-sm:basis-full min-[1440px]:basis-32")}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input value={testo} onChange={(e) => imposta({ rap_q: e.target.value || null })} placeholder={t("Cerca nei rapportini")}
              aria-label={t("Cerca nei rapportini")} className="h-10 w-full pl-8 text-base sm:h-8 sm:text-xs" />
          </div>
          <button type="button" aria-expanded={filtriAperti} className="flex min-h-10 w-full items-center justify-between rounded-lg border px-3 text-sm font-medium sm:hidden" onClick={()=>setFiltriAperti(!filtriAperti)}>
            {t("Filtri")} · {[cantiere,committente,persona,stato].filter(Boolean).length}<span aria-hidden>{filtriAperti ? "−" : "+"}</span>
          </button>
          <div className={filtriAperti ? "contents" : "hidden sm:contents"}>
          <OfficeSelect label={t("Cantiere")} value={cantiere} onValueChange={(v) => imposta({ rap_cantiere: v || null })} options={opzioniCantieri} className="h-8 w-28 text-xs max-sm:h-10 max-sm:min-w-0 max-sm:flex-[1_1_28%] max-sm:px-2" />
          <OfficeSelect label={t("Committente")} value={committente} onValueChange={(v) => imposta({ rap_committente: v || null, rap_cantiere: !v || righe.some((r) => r.order_id === cantiere && committenteDi(r).chiave === v) ? cantiere || null : null })} options={opzioniCommittenti} className="h-8 w-28 text-xs max-sm:h-10 max-sm:min-w-0 max-sm:flex-[1_1_28%] max-sm:px-2" />
          <OfficeSelect label={t("Persona")} value={persona} onValueChange={(v) => imposta({ rap_persona: v || null })} options={opzioniPersone} className="h-8 w-24 text-xs max-sm:h-10 max-sm:min-w-0 max-sm:flex-[1_1_28%] max-sm:px-2" />
          <OfficeSelect label={t("Stato")} value={stato} onValueChange={(v) => imposta({ rap_stato: v || null })} className="h-8 w-32 text-xs max-sm:h-10 max-sm:min-w-0 max-sm:flex-[1_1_28%] max-sm:px-2"
            options={[{ value: "", label: t("Stati") }, ...(["inviato", "approvato", "rifiutato"] as const).map((s) => ({ value: s, label: t(STATI[s].label) })), { value: "ricontrollo", label: t("Da ricontrollare") }, { value: "bozza", label: t("Bozza") }]} />
          </div>
        </BarraElenco>
      )}

      {companyId && !isError && intervallo && filtrate.length>0 && <RisorseRapportini righe={filtrate} azienda={companyId} apri={id=>imposta({rap_id:id},false)}/>}
      {!intervallo ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{t("Scegli una data iniziale e una finale valide. La data finale deve essere uguale o successiva a quella iniziale.")}</p> : isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {t("Non riesco a leggere tutti i documenti: i numeri non sarebbero affidabili.")}
          <Button variant="outline" size="sm" onClick={() => refetch()}><RefreshCcw className="mr-1.5 h-3.5 w-3.5" />{t("Riprova")}</Button>
        </div>
      ) : isLoading ? (
        <div aria-label={t("Caricamento rapportini")}><Skeleton className="h-64 w-full rounded-xl" /></div>
      ) : righe.length === 0 && maiUno ? (
        <PaginaVuota icona={NotebookPen} azione={canEditOrders && <ScriviRapportiniScegliCommessa contorno />}>
          {t("Qui arrivano le giornate di cantiere: chi c'era, quante ore e cosa è stato fatto. Li scrivono gli operai dal telefono, oppure tu.")}
        </PaginaVuota>
      ) : righe.length === 0 ? (
        <DocumentiVuoti icona={NotebookPen} tuttiIPeriodi={periodo === "tutti" ? null : () => imposta({ rap_periodo: "tutti", rap_mese: null, rap_da: null, rap_a: null, rap_giorno: null })}
          mesePrima={mesePrima}>
          {periodo === "mese"
            ? t(meseConAd(mese) ? "Nessun rapportino ad {mese}" : "Nessun rapportino a {mese}", { mese: etichettaMese(mese).toLowerCase() })
            : periodo === "tutti"
              ? t("Nessun rapportino registrato")
              : t("Nessun rapportino dal {periodo}", { periodo: periodoLabel })}
        </DocumentiVuoti>
      ) : (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {canApprove && vista === "elenco" && <BarraApprovazioneMultipla scelti={sceltiRighe} onSvuota={() => setScelta({ chiave: chiaveFiltri, ids: new Set() })}
              onApri={(id) => imposta({ rap_id: id }, false)} onFinito={() => void refetch()} onInCorso={setLottoInCorso}
              risolto={(id) => { const x = righe.find((r) => r.id === id); return !!x && voceControllo(x).esito !== "attesa"; }}
              tutti={{ quanti: selezionabili.length, onScegli: () => setScelta({ chiave: chiaveFiltri, ids: new Set(idSelezionabili) }) }} />}
            {filtrate.length === 0 && soloAttesa && avanzamento && !arretrato && !testo && !persona && !giorno ? (
              <ControlloFinito prossimo={prossimoCantiere ?? prossimoCommittente} onProssimo={(p) => imposta(prossimoCommittente ? { rap_committente: p.value } : { rap_cantiere: p.value, ...(committente ? { rap_committente: p.committente } : {}) })} onMostraTutti={() => imposta({ rap_stato: null })}
                arretrati={arretrati.voci?.length ? { etichetta: `${t("Arretrati")} (${arretrati.voci.length.toLocaleString(intlCampo())})`, apri: () => apriArretrati() } : null}
                frase={cantiere ? t("Cantiere completato. Approvati: {fatti} di {totale}.", { fatti: avanzamento.fatti, totale: avanzamento.totale }) : committente ? t("Committente completato. Approvati: {fatti} di {totale}.", { fatti: avanzamento.fatti, totale: avanzamento.totale }) : t("Niente da approvare in questo periodo.")} />
            ) : filtrate.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">{t("Nessun rapportino con questi filtri.")}</p>
            ) : vista === "elenco" ? (
              <TabellaDocumentiCantiere postoColonne={postoColonne} key={chiaveFiltri} righe={documenti} onApri={(id) => imposta({ rap_id: id }, false)} onPdf={(r) => pdf.scarica(r as RapportinoCompleto)} pdfInCorso={pdf.inCorso} giornoLungo={giornoLungo}
                  selezione={canApprove ? {
                    scelti: sceltiIds, selezionabile: (r) => idSelezionabili.has(r.id), onAlterna: alternaUno, quanti: selezionabili.length,
                    onPagina: (ids) => setScelta({ chiave: chiaveFiltri, ids: ids.every((id) => sceltiIds.has(id)) ? new Set([...sceltiIds].filter((id) => !ids.includes(id))) : new Set([...sceltiIds, ...ids]) }),
                  } : undefined}
                  azioniRiga={canApprove ? (r) => <AzioniRapportino compatto report={r} orderId={r.order_id} /> : undefined} />
            ) : vista === "giorni" ? (
              isMobile ? <div>
                {giorni.map((g) => (
                  <div key={g.data}>
                    <div className="sticky top-0 z-[1] flex flex-wrap items-baseline justify-between gap-x-3 border-b border-slate-100 bg-slate-50 px-3 py-1.5">
                      <h3 className="text-sm font-semibold text-slate-900">{giornoLungo(g.data)}</h3>
                      <span className="text-xs tabular-nums text-slate-500">{t(g.contati === 1 ? "{n} rapportino" : "{n} rapportini", { n: g.contati.toLocaleString(intlCampo()) })} · {ore(g.ore)} · {t(g.cantieri === 1 ? "{n} cantiere" : "{n} cantieri", { n: g.cantieri.toLocaleString(intlCampo()) })}</span>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {g.righe.map((r) => (
                        <li key={r.id} className="flex items-stretch">
                          <div className="min-w-0 flex-1"><RigaRapportino r={r} onApri={() => imposta({ rap_id: r.id }, false)} /></div>
                          <button type="button" onClick={() => pdf.scarica(r as RapportinoCompleto)} disabled={pdf.inCorso === r.id}
                            aria-label={t("Scarica il PDF: {cantiere}, {giorno}", { cantiere: String(nomeCantiere(r) ?? ""), giorno: giornoLungo(r.data_lavoro) })} title={t("Scarica PDF")}
                            className="flex w-10 shrink-0 items-center justify-center text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-60 max-md:hidden">
                            {pdf.inCorso === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div> : (
                <TabellaGiorni giorni={giorni} onApri={(id) => imposta({ rap_id: id }, false)} onPdf={(r) => pdf.scarica(r as RapportinoCompleto)} pdfInCorso={pdf.inCorso} />
              )
            ) : vista === "cantieri" ? (
              <TabellaCantieri postoColonne={postoColonne} righe={cantieri} conCosti={canViewCosts} onScegli={(id) => vaiA({ rap_cantiere: id })} />
            ) : vista === "persone" ? (
              <>
                {canEditOrders && (
                  <div className="flex justify-end border-b border-slate-100 px-3 py-2">
                    <Button size="sm" variant="outline" onClick={() => setSegna({})}>{t("Segna la giornata di una persona")}</Button>
                  </div>
                )}
                <TabellaPersone postoColonne={postoColonne} righe={persone} onScegli={setPersonaAperta} />
              </>
            ) : (
              <MappaDelMese righe={filtrate} mese={mese} oggi={oggi} onCella={(id, g) => vaiA({ rap_cantiere: id, rap_giorno: g })} />
            )}
        </section>
      )}

      </>}

      <DettaglioRapportino r={selezionato as RapportinoCompleto | null} conCosti={canViewCosts}
        attesa={apertoId && !selezionato && (giro.corrente || !isLoading) ? { errore: letturaUno.isError, riprova: () => void letturaUno.refetch(), carica: letturaUno.isLoading } : null}
        azione={giro.corrente ? t("Controlla e continua") : undefined}
        navigazione={giro.corrente ? <TestataSmaltimento giro={giro} /> : indiceAperto >= 0 && centro.ambito === "periodo" ? <div className="mb-1 flex items-center justify-between gap-2 border-b border-slate-100 pb-3 pr-8">
        <Button variant="outline" size="sm" disabled={indiceAperto === 0} onClick={() => imposta({ rap_id: elencoNavigabile[indiceAperto - 1].id })}><ChevronLeft className="mr-1 h-4 w-4" />{t("Precedente")}</Button>
        <span className="text-xs tabular-nums text-slate-500">{t("{n} di {totale}", { n: indiceAperto + 1, totale: elencoNavigabile.length })}</span>
        <Button variant="outline" size="sm" disabled={indiceAperto === elencoNavigabile.length - 1} onClick={() => imposta({ rap_id: elencoNavigabile[indiceAperto + 1].id })}>{t("Successivo")}<ChevronRight className="ml-1 h-4 w-4" /></Button>
      </div> : null} onChiudi={() => (giro.corrente ? giro.interrompi() : imposta({ rap_id: null }, false))} onDeciso={() => {
        if (giro.corrente) { giro.fatto(giro.corrente); return; }
        // Approvato o rifiutato: si passa al prossimo da approvare, senza riaprire l'elenco. Dagli arretrati si torna lì.
        const prossimo = centro.ambito === "periodo" ? [...elencoNavigabile.slice(indiceAperto + 1), ...elencoNavigabile.slice(0, Math.max(0, indiceAperto))].find((x) => daControllare(x)) : null;
        imposta({ rap_id: prossimo?.id ?? null }, false);
      }} />
      {schedaPersona && (
        <GiornatePersonaPopup persona={schedaPersona} righe={righe} puoScrivere={canEditOrders} onChiudi={() => setPersonaAperta(null)}
          onApriRapportino={(id) => { setPersonaAperta(null); imposta({ rap_id: id }, false); }}
          onVediRapportini={() => { const chiave = schedaPersona.chiave; setPersonaAperta(null); vaiA({ rap_persona: chiave }); }}
          onSegna={(employeeId) => { setPersonaAperta(null); setSegna({ employeeId }); }} />
      )}
      {segna && <SegnaGiornataPersona employeeId={segna.employeeId} onChiudi={() => setSegna(null)} />}
    </div>
  );
}

function SuggerimentoGiorno({ active, payload }: { active?: boolean; payload?: Array<{ payload: { data: string; ore: number; rapportini: number } }> }) {
  const t = useT();
  const p = active ? payload?.[0]?.payload : undefined;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-md">
      <p className="font-semibold text-slate-900">{giornoLungo(p.data)}</p>
      <p className="tabular-nums text-slate-600">{ore(p.ore)} · {t(p.rapportini === 1 ? "{n} rapportino" : "{n} rapportini", { n: p.rapportini.toLocaleString(intlCampo()) })}</p>
    </div>
  );
}

function RigaRapportino({ r, onApri }: { r: RapportinoRiga; onApri: () => void }) {
  const t = useT();
  const stato = statoDi(r);
  const foto = r.foto_urls?.length ?? 0;
  const cantiere = cantiereSuDueRighe(r.order);
  return (
    <button type="button" onClick={onApri}
      className={cn("grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-3 py-2 text-left transition-colors hover:bg-slate-50",
        stato === "rifiutato" && "opacity-70")}>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-slate-900">{cantiere.titolo}</span>
        {cantiere.dettaglio && <span className="block truncate text-xs text-slate-400">{cantiere.dettaglio}</span>}
      </span>
      <span className="col-start-1 row-start-2 min-w-0 truncate text-sm text-slate-700">{r.descrizione_lavori?.trim() || <span className="text-slate-400">{t("Nessuna descrizione")}</span>}</span>
      <span className="col-start-1 row-start-3 truncate text-xs text-slate-500">{t("Presenti")} · {nomiBrevi(r)}</span>
      {r.compilatore && <span className="col-start-1 row-start-4 truncate text-xs text-slate-500">{t("Compilato da")} · {r.compilatore}</span>}
      <span className="col-start-2 row-start-2 text-right text-sm font-semibold tabular-nums text-slate-900">{ore(oreDi(r))}</span>
      <span className="col-start-2 row-start-3 inline-flex items-center justify-end gap-1 text-xs tabular-nums text-slate-400" title={foto ? t("{n} foto", { n: foto.toLocaleString(intlCampo()) }) : undefined}>
        {foto > 0 && <><ImageIcon className="h-3 w-3" aria-label={t("Foto")} />{foto}</>}
      </span>
      <span className="col-start-2 row-start-1 text-right"><StatoBadge stato={stato} ricontrollo={!!r.da_ricontrollare} /></span>
    </button>
  );
}

type GruppoGiorno = { data: string; righe: RapportinoRiga[]; contati: number; ore: number; cantieri: number };

/** Per giorno, da schermo largo: una colonna per dato e ogni rapportino su una riga sola (24/12/2026). */
function TabellaGiorni({ giorni, onApri, onPdf, pdfInCorso }: { giorni: GruppoGiorno[]; onApri: (id: string) => void; onPdf: (r: RapportinoRiga) => void; pdfInCorso: string | null }) {
  const t = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b border-slate-100 bg-slate-50/70">
          <tr>
            {[t("Cantiere"), t("Commessa"), t("Lavori eseguiti"), t("Persone")].map((nome) => <th key={nome} scope="col" className={cn(TESTA, "text-left")}>{nome}</th>)}
            <th scope="col" className={cn(TESTA, "text-right")}>{t("Ore")}</th>
            <th scope="col" className={cn(TESTA, "text-right")}>{t("Foto")}</th>
            <th scope="col" className={cn(TESTA, "text-left")}>{t("Stato")}</th>
            <th scope="col" className="w-10"><span className="sr-only">PDF</span></th>
          </tr>
        </thead>
        {giorni.map((g) => (
          <tbody key={g.data} className="divide-y divide-slate-100 border-b border-slate-100">
            <tr className="bg-slate-50/70">
              <th scope="rowgroup" colSpan={8} className="px-3 py-1.5 text-left">
                <span className="flex items-baseline gap-x-3">
                  <h3 className="text-sm font-semibold text-slate-900">{giornoLungo(g.data)}</h3>
                  <span className="text-xs font-normal tabular-nums text-slate-500">{t(g.contati === 1 ? "{n} rapportino" : "{n} rapportini", { n: g.contati.toLocaleString(intlCampo()) })} · {ore(g.ore)} · {t(g.cantieri === 1 ? "{n} cantiere" : "{n} cantieri", { n: g.cantieri.toLocaleString(intlCampo()) })}</span>
                </span>
              </th>
            </tr>
            {g.righe.map((r) => {
              const cantiere = cantiereSuDueRighe(r.order);
              const foto = r.foto_urls?.length ?? 0;
              const lavori = r.descrizione_lavori?.trim();
              return (
                <tr key={r.id} className={cn("cursor-pointer transition-colors hover:bg-slate-50", statoDi(r) === "rifiutato" && "opacity-70")} onClick={() => onApri(r.id)}>
                  <td className="max-w-[16rem] px-3 py-2">
                    <button type="button" className="block max-w-full truncate text-left text-sm font-semibold text-slate-900 hover:underline" title={cantiere.titolo}
                      onClick={(e) => { e.stopPropagation(); onApri(r.id); }}>{cantiere.titolo}</button>
                  </td>
                  <td className={cn(TD, "max-w-[18rem] truncate text-slate-500")} title={cantiere.dettaglio || undefined}>{cantiere.dettaglio || "—"}</td>
                  <td className={cn(TD, "max-w-[24rem] truncate")} title={lavori || undefined}>{lavori || <span className="text-slate-400">{t("Nessuna descrizione")}</span>}</td>
                  <td className={cn(TD, "max-w-[14rem] truncate")} title={personeDi(r).map((p) => p.nome).join(", ") || undefined}>{nomiBrevi(r) || "—"}</td>
                  <td className={cn(TD, "text-right font-semibold text-slate-900")}>{ore(oreDi(r))}</td>
                  <td className={cn(TD, "text-right")}>{foto || "—"}</td>
                  <td className={TD}><StatoBadge stato={statoDi(r)} ricontrollo={!!r.da_ricontrollare} /></td>
                  <td className="px-1">
                    <button type="button" onClick={(e) => { e.stopPropagation(); onPdf(r); }} disabled={pdfInCorso === r.id}
                      aria-label={t("Scarica il PDF: {cantiere}, {giorno}", { cantiere: String(nomeCantiere(r) ?? ""), giorno: giornoLungo(r.data_lavoro) })} title={t("Scarica PDF")}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-60">
                      {pdfInCorso === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

const TESTA = "px-3 py-2 text-xs font-medium text-slate-500";
const TD = "px-3 py-2 tabular-nums text-sm text-slate-700";

function TabellaCantieri({ righe, conCosti, onScegli, postoColonne }: { postoColonne: HTMLElement | null; righe: ReturnType<typeof perCantiere>; conCosti: boolean; onScegli: (orderId: string) => void }) {
  const t = useT();
  const telefono = useIsMobile();
  const massimo = righe.reduce((m, c) => Math.max(m, c.ore), 0);
  type Riga = ReturnType<typeof perCantiere>[number];
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const tab = useTabellaAScelta<Riga>("rapportini_per_cantiere", [
    { chiave: "cantiere", titolo: t("Cantiere"), valore: (c) => c.nome, prima: true },
    { chiave: "codice", titolo: t("Codice"), valore: (c) => c.codice },
    { chiave: "ore", titolo: t("Ore"), valore: (c) => c.ore, classe: "w-56" },
    { chiave: "rapportini", titolo: t("Rapportini"), valore: (c) => c.rapportini, destra: true },
    { chiave: "giorni", titolo: t("Giorni"), valore: (c) => c.giorni, destra: true },
    { chiave: "persone", titolo: t("Persone"), valore: (c) => c.persone, destra: true },
    ...(conCosti ? [{ chiave: "costo", titolo: t("Costo"), valore: (c: Riga) => c.costo ?? 0, destra: true }] : []),
    { chiave: "daApprovare", titolo: t("Da approvare"), valore: (c) => c.daApprovare, destra: true },
    { chiave: "ultimo", titolo: t("Ultimo"), valore: (c) => c.ultimo, destra: true },
    { chiave: "apri", titolo: t("Apri commessa"), ultima: true, nascosta: true, classe: "w-9" },
  ]);
  if (telefono) return (
    <ElencoTelefono etichetta={t("Cantieri")}>
      {righe.map((c) => (
        <RigaElenco key={c.orderId} titolo={c.nome} onApri={() => onScegli(c.orderId)}
          nota={note(c.codice, t(c.rapportini === 1 ? "{n} rapportino" : "{n} rapportini", { n: c.rapportini }), t(c.giorni === 1 ? "{n} giorno" : "{n} giorni", { n: c.giorni }), t(c.persone === 1 ? "{n} persona" : "{n} persone", { n: c.persone }))}
          valore={ore(c.ore)}
          stato={c.daApprovare > 0 ? <StatoRiga tono="arancio">{t("{n} da approvare", { n: c.daApprovare })}</StatoRiga> : conCosti && c.costo ? formatCurrency(c.costo) : c.ultimo ? giornoBreve(c.ultimo) : null}
          azioni={<Link to={`/azienda/ordini/${c.orderId}`} aria-label={t("Apri la commessa {nome}", { nome: String(c.nome ?? "") })} className="flex size-10 items-center justify-center text-muted-foreground"><ArrowUpRight className="h-4 w-4" /></Link>} />
      ))}
    </ElencoTelefono>
  );
  return (
    <div className="overflow-x-auto">
      <ColonneInBarra conEtichetta colonne={tab.scelta} posto={postoColonne} />
      <table className="w-full min-w-[46rem]">
        <thead className="border-b border-slate-100 bg-slate-50/70">
          <tr>
            {tab.teste(TESTA)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {tab.ordina(righe).map((c) => (
            <tr key={c.orderId} className="transition-colors hover:bg-slate-50">
              {tab.celle({
                cantiere: (
              <td className="max-w-[18rem] px-3 py-2">
                <button type="button" className="block w-full text-left" onClick={() => onScegli(c.orderId)}>
                  <span className="block truncate text-sm font-semibold text-slate-900 hover:underline" title={c.nome}>{c.nome}</span>
                </button>
              </td>
                ),
                codice: (
              <td className={cn(TD, "text-slate-500")}>{c.codice || "—"}</td>
                ),
                ore: (
              <td className={TD}>
                <span className="flex items-center gap-2">
                  <span className="w-14 shrink-0 font-semibold text-slate-900">{ore(c.ore)}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className="block h-full rounded-full bg-blue-600" style={{ width: `${massimo > 0 ? (c.ore / massimo) * 100 : 0}%` }} />
                  </span>
                </span>
              </td>
                ),
                rapportini: (
              <td className={cn(TD, "text-right")}>{c.rapportini}</td>
                ),
                giorni: (
              <td className={cn(TD, "text-right")}>{c.giorni}</td>
                ),
                persone: (
              <td className={cn(TD, "text-right")}>{c.persone}</td>
                ),
                costo: (
              <td className={cn(TD, "whitespace-nowrap text-right")}>{c.costo ? formatCurrency(c.costo) : "—"}</td>
                ),
                daApprovare: (
              <td className={cn(TD, "text-right", c.daApprovare > 0 && "font-semibold text-amber-600")}>{c.daApprovare || "—"}</td>
                ),
                ultimo: (
              <td className={cn(TD, "whitespace-nowrap text-right")}>{c.ultimo ? giornoBreve(c.ultimo) : "—"}</td>
                ),
                apri: (
              <td className="pr-2 text-right">
                <Link to={`/azienda/ordini/${c.orderId}`} aria-label={t("Apri la commessa {nome}", { nome: String(c.nome ?? "") })} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </td>
                ),
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TabellaPersone({ righe, onScegli, postoColonne }: { postoColonne: HTMLElement | null; righe: ReturnType<typeof perPersona>; onScegli: (chiave: string) => void }) {
  const t = useT();
  const telefono = useIsMobile();
  const massimo = righe.reduce((m, p) => Math.max(m, p.ore), 0);
  type Riga = ReturnType<typeof perPersona>[number];
  const mediaDi = (p: Riga) => (!p.giorni || p.ore === 0 ? 0 : p.ore / p.giorni);
  const tab = useTabellaAScelta<Riga>("rapportini_per_persona", [
    { chiave: "persona", titolo: t("Persona"), valore: (p) => p.nome, prima: true },
    { chiave: "ore", titolo: t("Ore"), valore: (p) => p.ore, classe: "w-56" },
    { chiave: "giorni", titolo: t("Giorni"), valore: (p) => p.giorni, destra: true },
    { chiave: "cantieri", titolo: t("Cantieri"), valore: (p) => p.cantieri, destra: true },
    { chiave: "media", titolo: t("Ore per giorno"), valore: mediaDi, destra: true },
    { chiave: "ultimo", titolo: t("Ultimo"), valore: (p) => p.ultimo, destra: true },
  ]);
  if (telefono) return (
    <ElencoTelefono etichetta={t("Persone")}>
      {righe.map((p) => (
        <RigaElenco key={p.chiave} titolo={p.nome} onApri={() => onScegli(p.chiave)}
          nota={note(p.ditta && t("Ditta"), t(p.giorni === 1 ? "{n} giorno" : "{n} giorni", { n: p.giorni }), t(p.cantieri === 1 ? "{n} cantiere" : "{n} cantieri", { n: p.cantieri }), p.giorni && p.ore > 0 && `${t("Ore per giorno")} ${numeroOre(mediaDi(p))}`)}
          valore={p.ore === 0 && p.ditta ? t("Solo presenza") : ore(p.ore)}
          stato={p.ultimo ? giornoBreve(p.ultimo) : null} />
      ))}
    </ElencoTelefono>
  );
  return (
    <div className="overflow-x-auto">
      <ColonneInBarra conEtichetta colonne={tab.scelta} posto={postoColonne} />
      <table className="w-full min-w-[36rem]">
        <thead className="border-b border-slate-100 bg-slate-50/70">
          <tr>
            {tab.teste(TESTA)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {tab.ordina(righe).map((p) => (
            <tr key={p.chiave} className="transition-colors hover:bg-slate-50">
              {tab.celle({
                persona: (
              <td className="max-w-[18rem] px-3 py-2">
                <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => onScegli(p.chiave)}>
                  <span className="truncate text-sm font-semibold text-slate-900 hover:underline">{p.nome}</span>
                  {p.ditta && <Badge variant="outline" className="py-0 text-[10px] text-slate-500">{t("Ditta")}</Badge>}
                </button>
              </td>
                ),
                ore: (
              <td className={TD}>
                {/* Anche le ditte hanno le loro ore (29/11/2026): prima qui c'era «Solo presenza». */}
                {p.ore === 0 && p.ditta ? <span className="text-xs text-slate-400">{t("Solo presenza")}</span> : (
                  <span className="flex items-center gap-2">
                    <span className="w-14 shrink-0 font-semibold text-slate-900">{ore(p.ore)}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <span className={cn("block h-full rounded-full", p.ditta ? "bg-slate-400" : "bg-blue-600")} style={{ width: `${massimo > 0 ? (p.ore / massimo) * 100 : 0}%` }} />
                    </span>
                  </span>
                )}
              </td>
                ),
                giorni: (
              <td className={cn(TD, "text-right")}>{p.giorni}</td>
                ),
                cantieri: (
              <td className={cn(TD, "text-right")}>{p.cantieri}</td>
                ),
                media: (
              <td className={cn(TD, "text-right")}>{!p.giorni || p.ore === 0 ? "—" : numeroOre(p.ore / p.giorni)}</td>
                ),
                ultimo: (
              <td className={cn(TD, "whitespace-nowrap text-right")}>{p.ultimo ? giornoBreve(p.ultimo) : "—"}</td>
                ),
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LETTERA_GIORNO = ["D", "L", "M", "M", "G", "V", "S"];

function MappaDelMese({ righe, mese, oggi, onCella }: { righe: RapportinoRiga[]; mese: string; oggi: string; onCella: (orderId: string, giorno: string) => void }) {
  const t = useT();
  const { righe: cantieri, massimo } = useMemo(() => mappaMese(righe), [righe]);
  const giorni = giorniDelMese(mese);
  const perGiornoTotale = (g: string) => cantieri.reduce((s, c) => s + (c.celle[g]?.ore ?? 0), 0);
  const fondoGiorno = (g: string) => (giornoFeriale(g) ? "" : "bg-slate-50");
  if (cantieri.length === 0) return <p className="px-4 py-10 text-center text-sm text-slate-500">{t("Nessun rapportino da contare con questi filtri.")}</p>;
  return (
    <div role="region" aria-label={t("Mappa del mese")} tabIndex={0}
      className="max-h-[65dvh] overflow-auto scroll-pl-[14rem] scroll-pt-12 scroll-pr-24 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
      <table className="border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-white">
          <tr>
            <th scope="col" className="sticky left-0 z-[2] min-w-[14rem] max-w-[14rem] border-b border-r border-slate-100 bg-white px-3 py-1.5 text-left font-medium text-slate-500">{t("Cantiere")}</th>
            {giorni.map((g) => (
              <th key={g} scope="col" className={cn("min-w-[1.9rem] border-b border-slate-100 px-0 py-1 text-center font-medium", g === oggi ? "text-orange-600" : "text-slate-500", fondoGiorno(g))}>
                <span className="block text-[9px] font-normal leading-none opacity-70">{LETTERA_GIORNO[new Date(`${g}T12:00:00Z`).getUTCDay()]}</span>
                {Number(g.slice(8))}
              </th>
            ))}
            <th scope="col" className="sticky right-0 bg-white min-w-[4.75rem] border-b border-l border-slate-100 px-2 py-1.5 text-right font-medium text-slate-500">{t("Ore")}</th>
          </tr>
        </thead>
        <tbody>
          {cantieri.map((c) => (
            <tr key={c.orderId}>
              <th scope="row" className="sticky left-0 z-[1] max-w-[14rem] truncate border-b border-r border-slate-100 bg-white px-3 py-1 text-left text-sm font-medium text-slate-800" title={c.codice ? `${c.nome} · ${c.codice}` : c.nome}>
                {c.codice && <span className="mr-2 font-semibold tabular-nums text-slate-950">{c.codice}</span>}
                {c.nome}
              </th>
              {giorni.map((g) => {
                const cella = c.celle[g];
                return (
                  <td key={g} className={cn("border-b border-slate-100 p-0.5 text-center", fondoGiorno(g))}>
                    {cella && (
                      <button type="button" onClick={() => onCella(c.orderId, g)} title={`${c.nome} · ${giornoLungo(g)} · ${ore(cella.ore)} · ${t(cella.rapportini === 1 ? "{n} rapportino" : "{n} rapportini", { n: cella.rapportini.toLocaleString(intlCampo()) })}`}
                        aria-label={`${c.codice ? c.codice + " · " : ""}${c.nome}, ${giornoLungo(g)}: ${ore(cella.ore)}`}
                        className={cn("flex h-6 w-full min-w-[1.6rem] items-center justify-center rounded text-xs font-semibold tabular-nums [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-950", cella.ore > 0 ? ORE_CELLA[intensita(cella.ore, massimo)] : "bg-slate-200 text-slate-600")}>
                        {numeroOre(cella.ore)}
                      </button>
                    )}
                  </td>
                );
              })}
              <td className="sticky right-0 whitespace-nowrap bg-white border-b border-l border-slate-100 px-2 text-right text-sm font-semibold tabular-nums text-slate-900">{ore(c.ore)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="sticky left-0 z-[1] border-r border-slate-100 bg-white px-3 py-1.5 text-left text-xs font-semibold text-slate-600">{t("Totale giorno")}</th>
            {giorni.map((g) => {
              const t = perGiornoTotale(g);
              return <td key={g} className={cn("py-1.5 text-center text-[10px] font-semibold tabular-nums text-slate-600", fondoGiorno(g))}>{t > 0 ? numeroOre(t) : ""}</td>;
            })}
            <td className="sticky right-0 whitespace-nowrap bg-white border-l border-slate-100 px-2 text-right text-sm font-bold tabular-nums text-slate-900">{ore(cantieri.reduce((s, c) => s + c.ore, 0))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function DettaglioRapportino({ r, conCosti, navigazione, azione, attesa, onChiudi, onDeciso }: { navigazione?: ReactNode; azione?: string; attesa?: { errore: boolean; carica: boolean; riprova: () => void } | null; r: RapportinoCompleto | null; conCosti: boolean; onChiudi: () => void; onDeciso: () => void }) {
  const t = useT();
  const { data: nomiFasi } = useNomiFasiCommessa(r?.order_id);
  const { data: nomiVoci } = useNomiVociCommessa(r?.order_id);
  const [foto, setFoto] = useState<string | null>(null);
  const stato = r ? statoDi(r) : null;
  const mezzi = r && Array.isArray(r.mezzi_usati) ? (r.mezzi_usati as Array<{ nome?: string; ore?: number }>).filter((m) => m?.nome) : [];
  const meteo = r?.meteo ? METEO.find((m) => m.value === r.meteo)?.label ?? r.meteo : null;
  const { puoDecidereSu, nativeCanApprove: puoModificare } = useDecisioneRapportino(r?.order_id ?? "");
  // Da approvare: un popup solo, con i dettagli e la decisione.
  if (r && stato === "inviato" && puoDecidereSu(r.user_id)) {
    return <ApprovaRapportinoPopup key={r.id} orderId={r.order_id} reportId={r.id} originale={r} testata={navigazione} azione={azione} onClose={onChiudi} onDeciso={onDeciso} />;
  }
  if (!r && attesa) return (
    <Dialog open onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-6xl">
        {navigazione}
        <DialogHeader><DialogTitle className="text-base">{t("Rapportino")}</DialogTitle></DialogHeader>
        {attesa.carica ? <div aria-label={t("Caricamento…")}><Skeleton className="h-64 w-full rounded-xl" /></div>
          : <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">{attesa.errore ? t("Non riesco ad aprire questo rapportino.") : t("Questo rapportino non c'è più.")}
            {attesa.errore && <Button variant="outline" size="sm" onClick={attesa.riprova}>{t("Riprova")}</Button>}</div>}
      </DialogContent>
    </Dialog>
  );
  return (
    <>
      <Dialog open={!!r} onOpenChange={(o) => { if (!o) onChiudi(); }}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl">
          {r && stato && (
            <>
              {navigazione}
              <DialogHeader className="space-y-1 pr-6 text-left">
                <DialogTitle className="text-lg leading-tight">{nomeCantiere(r)}</DialogTitle>
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <span>{giornoLungo(r.data_lavoro)}</span>
                  <StatoBadge stato={stato} ricontrollo={!!r.da_ricontrollare} />
                </div>
                {(codiceAccanto(r.order) || r.order?.work_address) && (
                  <p className="text-xs text-slate-500">{[codiceAccanto(r.order), r.order?.work_address].filter(Boolean).join(" · ")}</p>
                )}
              </DialogHeader>

              <div className="mt-4 space-y-4 text-sm">
                <ChiHaApprovato r={r} onFatto={onDeciso} />
                {stato === "rifiutato" && (
                  <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                    {r.motivo_rifiuto?.trim() || t("Respinto senza un motivo scritto.")}
                  </p>
                )}
                <section>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Cosa si è fatto")}</h3>
                  <p className="whitespace-pre-wrap text-slate-900">{r.descrizione_lavori?.trim() || t("Nessuna descrizione.")}</p>
                </section>
                {/* Con i costi le stesse persone stanno nel riquadro qui sotto. */}
                <section className={conCosti ? "hidden" : undefined}>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Chi ha lavorato · {ore}", { ore: ore(oreDi(r)) })}</h3>
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {personeDi(r).map((p, i) => (
                      <li key={`${p.chiave}-${i}`} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
                        <span className="min-w-0 truncate text-slate-900">{p.nome}</span>
                        <span className="shrink-0 tabular-nums text-slate-600">{p.ditta ? t("Ditta, presente") : ore(p.ore)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
                {mezzi.length > 0 && (
                  <section>
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Mezzi")}</h3>
                    <p className="text-slate-800">{mezzi.map((m) => (m.ore ? `${m.nome} (${ore(m.ore)})` : m.nome)).join(", ")}</p>
                  </section>
                )}
                <RapportinoBlocchi report={r} nomiFasi={nomiFasi} nomiSottofasi={nomiVoci} onFoto={(url) => { void linkFileRiservato(url).then((u) => setFoto(u)); }} />
                {(meteo || r.note?.trim() || (conCosti && r.costo_manodopera != null)) && (
                  <dl className="space-y-1 text-slate-700">
                    {meteo && <div className="flex gap-2"><dt className="text-slate-500">{t("Meteo")}</dt><dd>{t(meteo)}</dd></div>}
                    {r.note?.trim() && <div className="flex gap-2"><dt className="text-slate-500">{t("Note")}</dt><dd className="whitespace-pre-wrap">{r.note}</dd></div>}
                    {conCosti && r.costo_manodopera != null && <div className="flex gap-2"><dt className="text-slate-500">{t("Costo manodopera")}</dt><dd className="tabular-nums">{formatCurrency(Number(r.costo_manodopera))}</dd></div>}
                  </dl>
                )}
                {conCosti && <QuadroEconomicoRapportino rapportinoId={r.id} puoModificare={puoModificare} />}
                <StoricoRapportino rapportinoId={r.id} />
                <div className="flex flex-wrap gap-2"><AzioniRapportino report={r} orderId={r.order_id} onFatto={onChiudi} /></div>
                <PulsantePdfRapportino report={r} orderId={r.order_id} className="w-full" />
                <Button asChild variant="outline" className="w-full">
                  <Link to={`/azienda/ordini/${r.order_id}?tab=cantiere&vista_cantiere=diario`}>
                    {t("Apri la commessa")}
                    <ArrowUpRight className="ml-1.5 h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={!!foto} onOpenChange={(o) => { if (!o) setFoto(null); }}>
        <DialogContent className="max-w-3xl p-2">
          <DialogTitle className="sr-only">{t("Foto del rapportino")}</DialogTitle>
          {foto && <img src={foto} alt={t("Foto del rapportino")} className="max-h-[80vh] w-full rounded object-contain" />}
        </DialogContent>
      </Dialog>
    </>
  );
}
