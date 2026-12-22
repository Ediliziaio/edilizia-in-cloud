import { AperturaFaseExtra } from "./aperturaFaseExtra";
import { TurniLavorazione } from "./TurniLavorazione";
import { spostaSottofasi } from "@/lib/orders/spostaSottofasi";
import { durataDaDate, fineDaDurata } from "@/lib/orders/durataGantt";
import { pianoIncarichi } from "@/lib/orders/pianoIncarichi";
import type { PropostaCommessaMappa } from "@/components/calendar/mappa/servizio";
import { PrevisioniRegistrate } from "./PrevisioniRegistrate";
import { usePrevisionaleCantiereLocale } from "@/hooks/usePrevisionaleCantiereLocale";
import { chiavePrevisto, destinazionePrevisto, riepilogaPrevisioni, type DestinazionePrevisto } from "@/lib/orders/previsionaleSalvato";
import { OrganizzaLavoroDialog, type AperturaLavoro, type SezioneLavoro } from "./OrganizzaLavoroDialog";
import { PianificaAssegnazione, type PassaggioPiano, type PianoAssegnazione } from "./PianificaAssegnazione";
import { SubappaltoLavorazioni, type AperturaSubappalto } from "./SubappaltoLavorazioni";
import { INTERA_COMMESSA, incarichiSottofasi, type AmbitoLavoro } from "@/lib/orders/previsionaleLavoro";
import { righeDistinta } from "@/lib/orders/distintaLavorazioni";
import { useDipendentiDeiProfili } from "@/hooks/useAssignmentHourlyCost";
import { useAssegnaAlleFasi } from "@/hooks/useAssegnaAlleFasi";
import { useChiSottofasi } from "@/hooks/useChiSottofasi";
import { chiusureProssime } from "../../../shared/silvio-commessa/chatFasi";
import { applicaProposte, caricaAllegatoFasi, chiediSilvioFasi, contestoFasiPerSilvio } from "@/lib/orders/silvioFasi";
import type { ConversazioneSilvio } from "@/components/silvio/SilvioConversazione";
import { formatCurrency } from "@/lib/formatters";
import { useAssegnaFaseCosti, useCostiDirettiFasi } from "@/hooks/useCostiDirettiFasi";
import { CostiSenzaFaseDialog } from "@/components/orders/CostiSenzaFase";
import { ripartisciCostiDiretti } from "@/lib/orders/costiDirettiFasi";
import { MezziPrevistiSintesi } from "@/components/mezzi/MezziPrevistiSintesi";
import { MezziFaseCantiere, PianoMezziCantiere } from "@/components/mezzi/PianoMezziCantiere";
import { PianoDalPreventivo } from "@/components/orders/PianoDalPreventivo";
import { NewPhaseMaterial } from "./NewPhaseMaterial";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  HardHat,
  Plus,
  Loader2,
  Pencil,
  Check,
  Trash2,
  Truck,
  AlertTriangle,
  X,
  ListPlus,
  ChevronDown,
  ChevronRight,
  Split,
  Search,
  CalendarDays,
  MessageSquare,
  MoreHorizontal,
  UsersRound,
  Building2,
  FileUp,
  ShieldCheck,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { percentualeDaQuantita } from "@/lib/orders/sottofasi";
import { messaggioErrore as messaggioLeggibile } from "@/lib/messaggioErrore";
import { EccezioneVenduto, useVendutoOltreContratto } from "@/components/orders/VendutoOltreContratto";
import { oltreContratto, salvaVoceConVenduto, VendutoNonConfermato, vendutoFaseConVoce, type CambioVenduto } from "@/lib/orders/limiteVenduto";
import { differenceInCalendarDays, format, isValid, parseISO } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { matchesWorkFilter, summarizeWork, parseWorkAmount, validWorkDates, wouldDuplicateAssignment, phasePlanningIssues, type PlanningSection, type WorkFilter } from "@/lib/orders/workPlanning";
import { ElencoAssegnazioni, WorkAssignmentRow as AssignmentRow, type AssignmentPatch } from "./WorkAssignmentRow";
import { economiaFasi, type EconomiaFase } from "@/lib/orders/economiaFasi";
import { useCostiMaterialiFasi } from "@/hooks/useCostiMaterialiFasi";
import { posaPerFaseDi } from "@/lib/distinta/consumiMateriali";
import { useVociPrevisteFasi } from "@/hooks/useVociPrevisteFasi";
import { EconomiaFaseRiga, costoSforato } from "./EconomiaFaseRiga";
import { HrOreFase } from "@/components/personale/HrOreFase";
import type { PianoOreFase } from "@/lib/personale/hrConfrontoOre";
import { RiepilogoEconomicoFasi } from "./RiepilogoEconomicoFasi";
import { AlertScostamentoSal } from "./AlertScostamentoSal";
import { useCronoprogramma } from "@/hooks/useCronoprogramma";
import { useSottofasi } from "@/hooks/useSottofasi";
import { DistintaCommessa } from "@/components/orders/DistintaCommessa";
import { BarraAndamento } from "@/components/orders/DistintaLavorazioni";
import { andamentoLavori } from "@/lib/orders/andamentoLavori";
import { useAvanzamentoCommessa } from "@/hooks/useAvanzamentoCommessa";
import { SottofasiFase, type PianoSottofase } from "./SottofasiFase";
import { DitteContrattiCommessa } from "./DitteContrattiCommessa";
import { StrumentiComputo } from "./materiali/StrumentiComputo";
import { SilvioAiuto } from "@/components/silvio/SilvioAiuto";
import { controlliFasi, type AzioneSilvio } from "@/lib/orders/silvioControlli";
import { DocumentiDelGestionale } from "@/components/computo/DocumentiDelGestionale";
import { avvisaEsitoImport, importaFasiNelDatabase } from "@/components/orders/ImportaFasiDaComputo";
import { ImportaVociDialog } from "@/components/computo/ImportaVociDialog";
import { fasiDaRighe, fasiPerIlDatabase, righeDaVociComputo } from "@/lib/orders/fasiDaComputo";
import { ModelliFasiPicker } from "./ModelliFasiPicker";
import { SalvaFasiComeModello } from "./SalvaFasiComeModello";
import { faseHaSottofasi, fineDaGiorni, vociDelleSottofasi, type Sottofase, type VoceSottofase } from "@/lib/orders/sottofasi";
import { useCalendarioCantiere, type CalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { avanzamentoFase, fasiCronoprogramma, giornoLocale, lavoroRealeFasi, type FaseCrono } from "@/lib/orders/cronoprogramma";
import { TempiFase, testoTempi, ritardoBreve } from "./TempiFase";
import { useIsMobile } from "@/hooks/use-mobile";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { CercaConFiltri, GruppoFiltri, PannelloFiltri, SceltaFiltro } from "@/components/mobile/FiltriMobile";

import {
  useOrderWorkPhases,
  type WorkPhase,
  type PhaseAssignment,
  type PhaseMaterial,
  type PhaseStatus,
  type ExecutorOption,
  type AssignmentSource,
  erroreDivisione,
} from "@/hooks/useOrderWorkPhases";
import { parseDecimalIT } from "@/lib/parseDecimalIT";
import {
  useOrderScheduleHealth,
  type SchedulePhaseHealth,
} from "@/hooks/useOrderScheduleHealth";
import { cn } from "@/lib/utils";
import { assignmentName, generalCrewsForPhase } from "@/lib/orders/teamWorkPlan";

import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { PeriodiInCommessa } from "@/components/manodopera/PeriodiOperaio";
import { OrderLaborCosts } from "@/components/orders/OrderLaborCosts";
import { AppCantiere } from "@/components/orders/AppCantiere";
import { CantiereLogistica } from "@/components/orders/CantiereLogistica";
import { useMezziLavoro, type MezzoDellaPersona } from "@/hooks/useCantiereLogistica";
import { AZIONE_TENUE } from "@/lib/manodopera/colori";
import { CreatePurchaseOrderButton } from "@/components/orders/CreatePurchaseOrderButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { InternalTeamShifts, internalTeamShiftsEnabled } from "./InternalTeamShifts";
import { AddAssignmentDialog } from "./AddAssignmentDialog";
import { SquadreCommessa, SquadreFase } from "@/components/manodopera/SquadreCommessa";
import { NoteCantiere } from "@/components/manodopera/NoteCantiere";
import { AggiornamentiFaseCampo } from "@/components/campo/AggiornamentiFaseCampo";
import { useNoteCantiere, useSquadraSuCommessa, useSquadre, useSquadreCommessa, type NotaCantiere, type SquadraInCommessa } from "@/hooks/useOperai";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const eur = { format: (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: true }).format(n) };

const STATUS_OPTIONS: { value: PhaseStatus; label: string; dot: string; badge: string }[] = [
  {
    value: "da_iniziare",
    label: "Da iniziare",
    dot: "bg-slate-400",
    badge: "border-slate-300 bg-slate-100 text-slate-700",
  },
  {
    value: "in_corso",
    label: "In corso",
    dot: "bg-amber-500",
    badge: "border-amber-300 bg-amber-100 text-amber-800",
  },
  {
    value: "completata",
    label: "Completata",
    dot: "bg-emerald-500",
    badge: "border-emerald-300 bg-emerald-100 text-emerald-800",
  },
];

function statusMeta(status: PhaseStatus) {
  return STATUS_OPTIONS.find((s) => s.value === status) ?? STATUS_OPTIONS[0];
}

interface OrderWorkPhasesProps {
  orderId: string;
  orderCode?: string | null;
  /** Non più usato: i rapportini stanno nella vista Rapportini (31/10/2026). */
  onOpenReports?: () => void;
  /** Silvio delle fasi: date e ritardi si sistemano nel cronoprogramma. */
  onApriCronoprogramma?: () => void;
  /** «Lavori extra e varianti», accanto ad «Assegna» (06/11/2026). */
  lavoriExtra?: React.ReactNode;
  view?: "lavorazioni";
  /** L'elenco delle schede al posto della tabella: serve solo a provare la scheda da sola. */
  modo?: "tabella" | "schede";
  /** Valore del contratto (imponibile, varianti approvate comprese): quanto resta da ripartire sulle lavorazioni. */
  importoContratto?: number | null;
  /** Le figure della commessa condividono l'organizzazione, senza duplicare anagrafiche o permessi. */
  organizationContent?: ReactNode;
  logisticaIntegrata?: boolean;
  propostaMappa?: PropostaCommessaMappa;
  faseIniziale?: string | null;
}

export function OrderWorkPhases({ orderId, orderCode, view, modo, importoContratto, organizationContent, onApriCronoprogramma, lavoriExtra, logisticaIntegrata, propostaMappa, faseIniziale }: OrderWorkPhasesProps) {
  const tr = useT();
  const paginaLavorazioni = view === "lavorazioni" && logisticaIntegrata;
  const showWork = true;
  const showTeam = showWork;
  const { canEditOrders, canViewCosts, canEditOperai, canViewOrderAmounts, canViewMargins, canEditSettingsOrders, canViewSubappaltatoriAmministrazione, canViewEmployees, canViewMezzi, isAdmin, solaLettura } = usePermissions();
  const { role, user, effectiveCompany } = useAuth();
  const puoModelli = role === "company_admin" || role === "super_admin" || !!canEditSettingsOrders;
  // Squadre: le mette sulla commessa chi modifica le commesse o gli operai.
  const puoSquadre = !solaLettura && (canEditOrders || canEditOperai);
  const [aggiungiSquadra, setAggiungiSquadra] = useState(false);
  const [proposta, setProposta] = useState(() => propostaMappa && propostaMappa.company === effectiveCompany?.id &&
    propostaMappa.orderId === orderId && !solaLettura &&
    (propostaMappa.tipo === "operai" ? canEditOrders : propostaMappa.tipo === "squadre" && puoSquadre)
    ? propostaMappa : undefined);
  const [organizza, setOrganizza] = useState<AperturaLavoro | null>(() => {
    if (proposta) return { attiva: INTERA_COMMESSA, ids: [INTERA_COMMESSA], sezione: "chi" };
    if (faseIniziale) return { attiva: faseIniziale, ids: [faseIniziale], sezione: "sottofasi" };
    if (!import.meta.env.DEV) return null;
    const parametri = new URLSearchParams(window.location.search);
    const subappalto = parametri.get("subappalto");
    if (subappalto) return { attiva: subappalto, ids: [subappalto], sezione: "subappalto" };
    const fase = parametri.get("previsionale");
    return fase ? { attiva: fase, ids: [fase], sezione: "previsionale" } : null;
  });
  const [occupato, setOccupato] = useState(false);
  const [aziendaPopup, setAziendaPopup] = useState(effectiveCompany?.id);
  const [avanzate, setAvanzate] = useState(false);
  const [tipoAssegnazione, setTipoAssegnazione] = useState<"interni" | "ditte">("interni");
  const assegnaSquadre = useAssegnaAlleFasi(orderId);
  const squadraSuCommessa = useSquadraSuCommessa();
  const squadreDisponibili = useSquadre(!!organizza && puoSquadre);
  const previsionale = usePrevisionaleCantiereLocale(orderId, canViewCosts && canViewEmployees);
  // Silvio delle fasi apre «Ditte e contratti», «Assegna» o il cronoprogramma (31/10/2026).
  const [ditteAperto, setDitteAperto] = useState(false);
  const [organizzazioneOrdine, setOrganizzazioneOrdine] = useState<string | null>(null);
  const organizzazioneAperta = organizzazioneOrdine === orderId;
  const [turniOrdine, setTurniOrdine] = useState<string | null>(null);
  const organizationRef = useRef<HTMLElement>(null);
  const squadreQuery = useSquadreCommessa(orderId);
  const { data: squadre = [] } = squadreQuery;
  const { data: note = [] } = useNoteCantiere(orderId);
  const squadreCoinvolte = [...new Map(squadre.map(x => [x.squadra_id, x])).values()];
  const squadreAttive = squadreCoinvolte.filter(x => x.attiva && !x.finita);
  const operaiInSquadra = new Set(squadreAttive.flatMap((x) => x.componenti.map((c) => c.id))).size;
  const squadreGenerali = squadre.filter((x) => !x.phase_id);
  const nomiSquadre = useMemo(() => new Map(squadre.map((x) => [x.squadra_id, x.nome])), [squadre]);
  // I mezzi di chi lavora su una fase stanno dentro la fase.
  const { data: mezziLavoro } = useMezziLavoro(orderId);
  const mezziPerFase = useMemo(() => {
    const m = new Map<string, MezzoDellaPersona[]>();
    for (const x of mezziLavoro?.con_le_persone ?? []) {
      for (const f of x.fasi ?? []) m.set(f, [...(m.get(f) ?? []), x]);
    }
    return m;
  }, [mezziLavoro]);
  // Per ogni fase: le sue squadre e le sue note (una lettura sola per tutte le fasi).
  const squadrePerFase = useMemo(() => {
    const m = new Map<string, SquadraInCommessa[]>();
    for (const x of squadre) if (x.phase_id) m.set(x.phase_id, [...(m.get(x.phase_id) ?? []), x]);
    return m;
  }, [squadre]);
  const notePerFase = useMemo(() => {
    const m = new Map<string, NotaCantiere[]>();
    for (const n of note) if (n.phase_id) m.set(n.phase_id, [...(m.get(n.phase_id) ?? []), n]);
    return m;
  }, [note]);
  const {
    phases,
    unassigned,
    isLoading,
    isError,
    refetch,
    employees, elencoOperai,
    externalTeams,
    addPhase,
    applyTemplate,
    updatePhase, scriviVenduto, spostaDate, piano:condiviso,
    riordinaFasi,
    deletePhase, deletePhases,
    addAssignment,
    salvaIncarichi,
    updateAssignment,
    deleteAssignment,
    materialsByPhase,
    unassignedMaterials,
    materials = [],
    allAssignments = [],
    setMaterialPhase,
    splitMaterial,
  } = useOrderWorkPhases(orderId,true,role === "company_admin" && !!canViewEmployees && !!canEditOrders && !solaLettura);
  const { perFase: sottofasiDi, segna: segnaSottofase, segnaTutte: segnaSottofasi, avanza: avanzaSottofase, avanzaTante: avanzaSottofasi, aggiungi: aggiungiSottofase, aggiungiTante: aggiungiSottofasi, salvaVoce, salvaScheda, rinomina: rinominaSottofase, pianifica: pianificaSottofase, pianificaTutte: pianificaSottofasi, riordina: riordinaSottofasi, parallelo: paralleloSottofase, risorse: risorseSottofase, dalleVoci: sottofasiDalleVoci, pesa: pesaSottofasi, elimina: eliminaSottofase } = useSottofasi(orderId);

  const indiceSottofasi=useMemo(()=>new Map(Array.from(sottofasiDi.values()).flat().map(s=>[s.id,s] as const)),[sottofasiDi]);
  // Economia delle lavorazioni (06/10/2026): venduto, costo previsto e costo
  // consuntivo per fase. I costi sostenuti dei materiali si leggono solo con
  // il permesso sui costi.
  // Anche per chi vede i margini ma non i costi: senza acquisti e magazzino il
  // margine sul consuntivo uscirebbe più alto del vero.
  const { data: costiMateriali } = useCostiMaterialiFasi(orderId, canViewCosts || canViewMargins);
  // Lo stesso articolo si usa su più fasi: il costo va a ognuna per quanto il cantiere ci ha posato.
  const posaPerFase = useMemo(() => posaPerFaseDi(costiMateriali?.rapportini, materials), [costiMateriali, materials]);
  // Le voci del preventivo da cui sono nate le fasi: il previsto dove nessuno l'ha scritto.
  const { data: vociPreviste } = useVociPrevisteFasi(orderId, canViewCosts);
  // Le voci del computo per sottofase (quantità, costo, venduto) e quelle ancora senza sottofase.
  const vociSottofasi = useMemo(() => vociDelleSottofasi(vociPreviste ?? []), [vociPreviste]);
  // Quanto valgono le voci di ogni fase: lo si propone alla ditta che non ha un costo previsto.
  const costoVociFase = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of vociPreviste ?? []) m.set(v.phase_id, (m.get(v.phase_id) ?? 0) + v.quantita * v.costo_manodopera);
    return m;
  }, [vociPreviste]);
  // Fatture e spese della commessa: le ditte hanno il consuntivo dalle loro fatture, non da un numero scritto a mano.
  const { data: costiDiretti } = useCostiDirettiFasi(orderId, canViewCosts || canViewMargins);
  const quoteCosti = useMemo(
    () => (costiDiretti?.costi ? ripartisciCostiDiretti({ costi: costiDiretti.costi, fasi: phases, ditte: costiDiretti.ditte, contratti: costiDiretti.contratti }) : []),
    [costiDiretti, phases],
  );
  const chiSottofasi = useChiSottofasi(orderId);
  const [responsabiliAperti, setResponsabiliAperti] = useState(false);
  const [costiAperti, setCostiAperti] = useState(false);
  const assegnaFaseCosti = useAssegnaFaseCosti();
  const costiDaSistemare = useMemo(() => {
    const senza = new Set(quoteCosti.filter((q) => q.phase_id === null).map((q) => q.costoId));
    return (costiDiretti?.costi ?? []).filter((c) => senza.has(c.id) && !c.ripartito).map((c) => ({ id: c.id, importo: c.importo, nome: c.nome ?? tr("Costo"), data: c.data ?? null, fornitore: c.fornitore ?? null }));
  }, [costiDiretti, quoteCosti, tr]);
  const albero = useMemo<AmbitoLavoro[]>(() => [
    { id: INTERA_COMMESSA, nome: tr("Intera commessa"), faseId: null },
    ...phases.map((p) => ({ id: p.id, nome: p.name, faseId: p.id, dal: p.start_date, al: p.end_date })),
    ...righeDistinta(phases, sottofasiDi, vociPreviste ?? []).map((r) => ({
      id: r.key, nome: r.descrizione, faseId: r.faseId, sottofaseId: r.sottofaseId, voceId: r.voceId, dal: r.inizio, al: r.fine,
    })),
  ], [phases, sottofasiDi, vociPreviste, tr]);

  const apriOrganizza = (ids: string[], assegna: boolean) => {
    if (ids.length > 1) {
      // Conserva voci di computo distinte anche se condividono la sottofase.
      const selezione = new Set(ids);
      const incluse = new Set(albero.filter(a => a.faseId && a.id !== a.faseId && selezione.has(a.faseId)).map(a => a.id));
      ids = selezione.has(INTERA_COMMESSA) ? [INTERA_COMMESSA] : [...selezione].filter(id => !incluse.has(id));
    }
    const attiva = ids[0] ?? INTERA_COMMESSA;
    setAziendaPopup(effectiveCompany?.id);
    setOccupato(false);
    setAvanzate(false);
    setTipoAssegnazione("interni");
    setOrganizza({ attiva, ids: ids.length ? ids : [attiva], sezione: assegna ? "chi" : "sottofasi" });
  };
  const chiudiOrganizza = () => { setOrganizza(null); setAvanzate(false); setProposta(undefined); };
  const setAssegnaPersona = () => apriOrganizza([], true);
  const setFaseAperta = (id: string | null) => id ? apriOrganizza([id], false) : chiudiOrganizza();

  const previsioneSalvata = useMemo(() => {
    const destinazioni = albero.flatMap((ambito) => {
      const d = destinazionePrevisto(ambito);
      return d ? [[chiavePrevisto(d), { nome: ambito.nome, faseId: d.faseId }] as const] : [];
    });
    const destinazioniValide = new Map(destinazioni);
    const piani = previsionale.archivio.piani.filter((p) => destinazioniValide.get(chiavePrevisto(p.ambito))?.faseId === p.ambito.faseId);
    return {
      ...riepilogaPrevisioni(piani),
      piani,
      nomi: new Map(destinazioni.map(([chiave, dati]) => [chiave, dati.nome])),
      coperte: new Set(piani.map((p) => chiavePrevisto(p.ambito))),
    };
  }, [albero, previsionale.archivio.piani]);

  const economia = useMemo(
    () => economiaFasi({
      fasi: phases,
      righe: materials,
      assegnazioni: allAssignments,
      acquisti: costiMateriali?.acquisti,
      registrazioniOda: costiMateriali?.registrazioniOda,
      movimenti: costiMateriali?.movimenti,
      posaPerFase,
      vociPreviste,
      costiDiretti: quoteCosti,
      pianiManodopera: previsioneSalvata.fasi,
      ambitiPianificati: previsioneSalvata.coperte,
    }),
    [phases, materials, allAssignments, costiMateriali, posaPerFase, vociPreviste, quoteCosti, previsioneSalvata],
  );

  // Avanzamento fisico medio della commessa, per l'alert di scostamento SAL: lo
  // confronta coi costi già consumati. Una fase chiusa conta 100 anche se la %
  // salvata è a 0 (stessa regola del Cronoprogramma e del trigger del database).
  const avanzamentoMedio = useMemo(() => {
    if (phases.length === 0) return null;
    const somma = phases.reduce((s, p) => s + avanzamentoFase(p), 0);
    return Math.round(somma / phases.length);
  }, [phases]);
  const { daMostrare: avanzamentoDellaCommessa } = useAvanzamentoCommessa(orderId);

  // Tempi previsti e reali di ogni fase (06/10/2026), per il paragone nella
  // riga «Quando»: date reali dai rapportini e dalla chiusura, come nel
  // Cronoprogramma. Se i rapportini non si leggono, restano le chiusure.
  const { rapportini } = useCronoprogramma(orderId, null);
  const oggi = giornoLocale(new Date().toISOString());
  const puntiFasi = useMemo(() => {
    const voci = new Map<string, number>();
    for (const v of vociPreviste ?? []) voci.set(v.phase_id, (voci.get(v.phase_id) ?? 0) + 1);
    return controlliFasi(phases, voci, oggi);
  }, [phases, vociPreviste, oggi]);
  // Silvio risponde nel suo popup e propone; si applica con le stesse funzioni della tabella (05/11/2026).
  const conversazioneFasi: ConversazioneSilvio = {
    carica: (file) => caricaAllegatoFasi(orderId, file),
    chiedi: (messaggio, storia, allegati) => {
      const nomi = new Map<string, string>([...employees.map((e) => [e.id, e.label] as const), ...externalTeams.map((t) => [t.id, t.label] as const)]);
      const perSottofase = chiSottofasi.dati.disponibile ? chiSottofasi.dati.perSottofase : new Map();
      const contesto = contestoFasiPerSilvio({
        oggi, commessa: orderCode ?? "",
        fasi: phases, sottofasiDi,
        quantita: vociSottofasi.perSottofase,
        chiDi: (id) => (perSottofase.get(id) ?? []).map((c: { employee_id: string | null; external_team_id: string | null }) => nomi.get(c.employee_id ?? c.external_team_id ?? "") ?? "").filter(Boolean),
        persone: employees.map((e) => ({ id: e.id, nome: e.label })),
        squadre: chiSottofasi.dati.disponibile ? externalTeams.filter((t) => t.kind === "interna").map((t) => ({ id: t.id, nome: t.label })) : [],
        ditte: chiSottofasi.dati.disponibile ? externalTeams.filter((t) => t.kind !== "interna").map((t) => ({ id: t.id, nome: t.label })) : [],
      });
      // Senza la tabella di chi fa la sottofase, Silvio non propone assegnazioni.
      if (!chiSottofasi.dati.disponibile) contesto.persone = [];
      contesto.calendario = { sabato: calendario.sabato, chiusure: chiusureProssime(oggi, calendario.lavorativo) };
      return chiediSilvioFasi(orderId, messaggio, contesto, storia, allegati, calendario.lavorativo);
    },
    applica: (proposte) => applicaProposte(proposte, {
      aggiungiSottofasi: (a) => aggiungiSottofasi.mutateAsync(a),
      dateSottofasi: (passi) => pianificaSottofasi.mutateAsync(passi),
      dateFase: (a) => pianificaFase(a),
      chiFa: (a) => chiSottofasi.aggiungi.mutateAsync(a),
    }),
  };
  const azioneSilvio = (a: AzioneSilvio) => {
    if (a === "ditte") setDitteAperto(true);
    else if (a === "assegna") setAssegnaPersona();
    else onApriCronoprogramma?.();
  };
  const calendario = useCalendarioCantiere();
  const {chiusure,lavorativo:standardPiano}=calendario;
  const giornoPiano = useMemo(()=>{
    const giorni=condiviso?.data?.giorni;
    return giorni?(d:string)=>giorni.includes(new Date(d+"T12:00:00Z").getUTCDay())&&!chiusure.has(d):standardPiano;
  },[condiviso?.data?.giorni,standardPiano,chiusure]);
  function pianificaFase(patch:Parameters<typeof updatePhase.mutate>[0]) {
    const f=phases.find(x=>x.id===patch.id);
    const voci=sottofasiDi.get(patch.id)??[];
    if(!f?.start_date || !f.end_date || f.status!=="da_iniziare" ||
      !voci.some(s=>s.data_inizio||s.data_fine) ||
      (!("start_date" in patch) && !("end_date" in patch)) ||
      Object.keys(patch).some(k=>!["id","start_date","end_date"].includes(k))) return updatePhase.mutateAsync(patch);
    const lav=giornoPiano;
    const dal=patch.start_date===undefined?f.start_date:patch.start_date;
    if(!dal || patch.end_date===null) throw Error("Rimuovi prima le date delle sottofasi.");
    const al=patch.end_date??fineDaDurata(dal,Number(durataDaDate(f.start_date,f.end_date,lav)),lav);
    if(!al || !lav(dal) || !lav(al) || al<dal) throw Error("Controlla i giorni di lavoro e le date della fase.");
    const c={id:f.id,nome:f.name,prima:f.start_date,fine:f.end_date,dal,al};
    return spostaDate.mutateAsync([{...c,sotto:spostaSottofasi(c,voci,lav)}]);
  }
  const venduto = useVendutoOltreContratto({
    orderId, companyId: effectiveCompany?.id,
    scrivi: scriviVenduto,
    nomeFase: (id) => phases.find((p) => p.id === id)?.name ?? "",
  });
  /** Il venduto della fase quando cambia l'importo di una voce. Un importo di fase personalizzato non segue la somma: `null`. */
  function vendutoConVoce(riga: { faseId: string; venduto: number | null }, importo: number | null | undefined) {
    if (importo === undefined || !canEditOrders || !canViewOrderAmounts) return null;
    const fase = phases.find((p) => p.id === riga.faseId);
    return fase ? vendutoFaseConVoce(fase.importo_venduto, (vociPreviste ?? []).filter((v) => v.phase_id === riga.faseId).map((v) => v.importo), riga.venduto, importo) : null;
  }
  const salvaConVenduto = (faseId: string, cambio: CambioVenduto, rifiuto: unknown, salvaRiga: () => Promise<unknown>) =>
    salvaVoceConVenduto({ cambio, rifiuto, salvaFase: (v) => venduto.salva(faseId, v), ripristinaFase: (v) => scriviVenduto(faseId, v), salvaVoce: salvaRiga });
  function modificaFase(patch:Parameters<typeof updatePhase.mutate>[0]): void | Promise<boolean> {
    if(patch.importo_venduto!==undefined && Object.keys(patch).length===2) return venduto.salva(patch.id,patch.importo_venduto);
    if(!("start_date" in patch)&&!("end_date" in patch)) return updatePhase.mutate(patch);
    try { void pianificaFase(patch).catch(()=>toast.error("Date non salvate. Verifica il piano aggiornato.")); }
    catch(e){toast.error((e as Error).message);}
  }
  const tempiFasi = useMemo(
    () => new Map(fasiCronoprogramma(
      phases.map((p) => ({ id: p.id, name: p.name, status: p.status, percentuale: p.percentuale, start_date: p.start_date, end_date: p.end_date, completata_il: p.completata_il ?? null, iniziata_il: p.iniziata_il ?? null })),
      lavoroRealeFasi(rapportini ?? []),
      oggi,
    ).map((f) => [f.id, f])),
    [phases, rapportini, oggi],
  );

  // Semaforo tempi: atteso vs reale per le fasi con date (match per id fase)
  const { data: scheduleHealth } = useOrderScheduleHealth(orderId);
  const healthByPhaseId = useMemo(() => {
    const map = new Map<string, SchedulePhaseHealth>();
    for (const f of scheduleHealth?.fasi ?? []) map.set(f.id, f);
    return map;
  }, [scheduleHealth]);

  const isMobile = useIsMobile();
  const telefono = isMobile && view === "lavorazioni";
  const filtriCompatti = useIsMobile(1024) && view === "lavorazioni";
  // Dal computer le fasi si gestiscono da una tabella sola, col popup di ogni fase (05/11/2026).
  // La stessa tabella anche da telefono (08/11/2026): un modello solo delle fasi.
  const modoFasi: "schede" | "tabella" = modo === "schede" ? "schede" : "tabella";
  const chiLavoraDi = useMemo(() => {
    if (modoFasi !== "tabella") return new Map();
    const nomePersona = new Map(employees.map((e) => [e.id, e.label]));
    const nomeDitta = new Map(externalTeams.map((t) => [t.id, t.label]));
    return new Map(phases.map((p) => [p.id, {
      squadre: (squadrePerFase.get(p.id) ?? []).map((s) => s.nome),
      persone: p.assignments.filter((a) => a.employee_id).map((a) => nomePersona.get(a.employee_id!) ?? tr("Persona non attiva")),
      ditte: p.assignments.filter((a) => a.external_team_id).map((a) => nomeDitta.get(a.external_team_id!) ?? tr("Ditta non attiva")),
      mezzi: (mezziPerFase.get(p.id) ?? []).map((m) => m.nome),
      articoli: (materialsByPhase.get(p.id) ?? []).length,
    }]));
  }, [modoFasi, phases, employees, externalTeams, squadrePerFase, mezziPerFase, materialsByPhase, tr]);
  const [newPhaseOpen, setNewPhaseOpen] = useState(false);
  const [phaseCreationMode, setPhaseCreationMode] = useState<"manuale" | "modello">("manuale");
  // «Importa» accanto ad «Aggiungi fasi» (14/11/2026): una finestra sua per computo e preventivo.
  const [importaAperto, setImportaAperto] = useState(false);
  const [filter, setFilter] = useState<WorkFilter>("all");
  const [search, setSearch] = useState("");
  const [completedVisibility, setCompletedVisibility] = useState<{orderId: string; value: boolean} | null>(null);
  const phaseList = useRef<HTMLDivElement>(null);
  // Telefono (06/10/2026): in Lavorazioni conteggio e «Aggiungi fasi» su una
  // riga, ricerca col bottone dei filtri (pannello dal basso), le fasi come
  // righe e le completate in fondo. Sotto i 768px, come il resto della commessa.
  const [filtriAperti, setFiltriAperti] = useState(false);
  // Da telefono, in testa: a che punto sono i lavori, la stessa barra della tabella da computer.
  const andamentoTelefono = telefono && phases.length > 0
    ? andamentoLavori(Math.round(phases.reduce((t, p) => t + Number(p.percentuale ?? 0), 0) / phases.length), phases, format(new Date(), "yyyy-MM-dd"))
    : null;
  const today = format(new Date(), "yyyy-MM-dd");
  const squadreGeneraliPerFase = useMemo(() => new Map(phases.map(p => [p.id, generalCrewsForPhase(p, squadre)])), [phases, squadre]);
  const fasiConSquadra = useMemo(() => new Set([...squadre.filter((x) => x.phase_id).map((x) => x.phase_id as string), ...phases.filter(p => (squadreGeneraliPerFase.get(p.id)?.length ?? 0) > 0).map(p => p.id)]), [squadre, phases, squadreGeneraliPerFase]);
  const summary = summarizeWork(phases, unassigned, today, fasiConSquadra);
  const matchesFilter = (p: WorkPhase, value: WorkFilter) => matchesWorkFilter(p, value, today, fasiConSquadra) || (value === "attention" &&
    phasePlanningIssues(p, fasiConSquadra.has(p.id), (materialsByPhase.get(p.id) ?? []).filter(m => m.readiness === "da_ordinare").length).length > 0);
  const attentionCount = phases.filter(p => matchesFilter(p, "attention")).length;
  const phaseOptions = phases.map(p => ({ id: p.id, name: p.name }));
  const completedCount = phases.filter(p => p.status === "completata").length;
  const showCompleted = completedVisibility?.orderId === orderId ? completedVisibility.value
    : false;
  const setShowCompleted = (toggle: (value: boolean) => boolean) => setCompletedVisibility({orderId, value: toggle(showCompleted)});
  const groupCompleted = filter === "all" && !search.trim();
  // Filtri e ricerca servono con tante fasi, o se sono già in uso.
  const conteggiNomi = new Map<string, number>();
  for (const fase of phases) { const nome = fase.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("it"); conteggiNomi.set(nome, (conteggiNomi.get(nome) ?? 0) + 1); }
  const nomiRipetuti = [...conteggiNomi.values()].filter((n) => n > 1).length;
  const mostraFiltri = phases.length > 6 || filter !== "all" || !!search.trim();
  const visiblePhases = phases.filter(p => matchesFilter(p, filter) && p.name.toLocaleLowerCase("it").includes(search.trim().toLocaleLowerCase("it")) && (!view || !groupCompleted || showCompleted || p.status !== "completata"));
  const [newPhaseName, setNewPhaseName] = useState("");
  const [fasiAggiunte, setFasiAggiunte] = useState<string[]>([]);

  const closePhaseDialog = () => {
    setNewPhaseOpen(false);
    setNewPhaseName("");
    setFasiAggiunte([]);
    setPhaseCreationMode("manuale");
  };

  const handleAddPhase = () => {
    if (!canEditOrders || addPhase.isPending || applyTemplate.isPending) return;
    const name = newPhaseName.trim();
    if (!name) {
      toast.error(tr("Inserisci il nome della fase"));
      return;
    }
    addPhase.mutate(name, {
      onSuccess: () => {
        // Resta aperto: di solito le fasi si scrivono una dopo l'altra.
        setNewPhaseName("");
        setFasiAggiunte((prima) => [...prima, name]);
        document.getElementById("new-phase-name")?.focus();
        toast.success(tr("Fase aggiunta"));
      },
    });
  };

  const saveAssignment = async (id: string, source: AssignmentSource, patch: AssignmentPatch) => {
    const all = [...unassigned, ...phases.flatMap(p => p.assignments)];
    const current = all.find(a => a.id === id && a.source === source);
    if (current && patch.phase_id !== undefined && wouldDuplicateAssignment(all, current, patch.phase_id)) {
      const message = tr("Questa persona o squadra è già assegnata alla lavorazione scelta. Gestisci la riga esistente.");
      toast.error(message);
      throw new Error(message);
    }
    return updateAssignment.mutateAsync({ id, source, patch });
  };

  const azioneImporta = canEditOrders && showWork && (
    <Button size="sm" variant={paginaLavorazioni ? "ghost" : "outline"}
      className={cn("font-medium", telefono || paginaLavorazioni ? "h-9 px-2.5" : "min-h-9")}
      onClick={() => setImportaAperto(true)}>
      <FileUp className="h-4 w-4" aria-hidden="true" />{paginaLavorazioni ? tr("Importa fasi") : tr("Importa")}
    </Button>
  );

  const azioniCommessa = (canEditOrders || puoSquadre) ? (
          <>
            {canEditOrders && showWork && (
              // Da telefono, con le fasi già fatte, si viene a controllare e aggiornare:
              // l'arancione pieno resta per la commessa ancora vuota (collaudo 23/11/2026).
              <Button size="sm" variant={telefono && phases.length > 0 ? "outline" : "default"} className={cn(telefono && phases.length > 0 ? "px-3 font-semibold max-sm:flex-1" : "bg-orange-700 px-3 font-semibold text-white hover:bg-orange-800 max-sm:flex-1", paginaLavorazioni ? "min-h-10" : telefono ? "tap-compact h-9" : "max-sm:min-h-11")} onClick={() => setNewPhaseOpen(true)}>
                <ListPlus className="h-4 w-4" aria-hidden="true" />{tr("Aggiungi fasi")}
              </Button>
            )}
            {!paginaLavorazioni && azioneImporta}
            {canEditOrders && showWork && effectiveCompany?.id && user?.id && importaAperto && (
              <ImportaVociDialog
                open
                onOpenChange={setImportaAperto}
                consentiAi
                vociPresenti={0}
                titolo={tr("Importa le fasi")}
                descrizione={tr("Un computo o un preventivo che hai già: ogni capitolo diventa una fase, ogni voce una lavorazione con quantità e importo, pronte per i SAL. Le rivedi prima di importarle; le fasi già presenti si saltano.")}
                notaDestinazione={tr("Ogni capitolo diventa una fase, ogni voce una lavorazione. Le fasi che ci sono già si saltano.")}
                etichettaConferma={(n) => tr(n === 1 ? "Importa {n} voce nelle fasi" : "Importa {n} voci nelle fasi", { n })}
                onAggiungi={(voci, esito, _letti, fonte) => {
                  const fasi = fasiDaRighe(righeDaVociComputo(voci, fonte), phases.map((p) => p.name));
                  const daMandare = fasiPerIlDatabase(fasi, new Set(fasi.map((f) => f.nome)));
                  return importaFasiNelDatabase(orderId, daMandare, fonte?.tipo === "preventivo" ? "preventivo" : "computo",
                    fonte?.nome ?? esito?.intestazione?.titolo ?? voci[0]?.origine ?? null,
                    tr)
                    .then((r) => { avvisaEsitoImport(r, tr); void refetch(); })
                    .catch((e: unknown) => { throw new Error(messaggioLeggibile(e, tr("Riprova."))); });
                }}
                archivioSeparato
                altreFonti={(carica) => (
                  <DocumentiDelGestionale companyId={effectiveCompany.id} mostraImporti={canViewOrderAmounts} onScelto={carica} />
                )}
              />
            )}
            {showTeam && (canEditOrders || puoSquadre) && <>
              <Button size="sm" variant="outline" className={cn("font-semibold", paginaLavorazioni ? "min-h-10" : "min-h-9")} onClick={setAssegnaPersona}><UsersRound className="h-4 w-4" aria-hidden="true" />{tr("Assegna")}</Button>
            </>}
            {(!paginaLavorazioni || telefono) && lavoriExtra && <AperturaFaseExtra.Provider value={setFaseAperta}>{lavoriExtra}</AperturaFaseExtra.Provider>}
            {canEditOrders && <>
            <Dialog open={newPhaseOpen} onOpenChange={(o) => (o ? setNewPhaseOpen(true) : closePhaseDialog())}>
              <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>{tr("Aggiungi una fase")}</DialogTitle>
                  <DialogDescription>{tr("Scrivi una fase oppure usa un modello con più fasi.")}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2" aria-label={tr("Come aggiungere le fasi")}><Button variant={phaseCreationMode === "manuale" ? "default" : "outline"} aria-pressed={phaseCreationMode === "manuale"} onClick={() => setPhaseCreationMode("manuale")}>{tr("Scrivi una fase")}</Button><Button variant={phaseCreationMode === "modello" ? "default" : "outline"} aria-pressed={phaseCreationMode === "modello"} onClick={() => setPhaseCreationMode("modello")}>{tr("Usa un modello")}</Button></div>
                  {/* Modelli di fasi: quelli dell'azienda (con le sottofasi); finché non sono suoi, gli stessi di sempre */}
                  {phaseCreationMode === "modello" && <ModelliFasiPicker
                    inCorso={applyTemplate.isPending}
                    onApplica={(fasi) =>
                      applyTemplate.mutate(fasi, {
                        onSuccess: (aggiunte) => {
                          toast.success(aggiunte ? tr("{n} fasi aggiunte; le fasi già presenti sono state mantenute", { n: aggiunte }) : tr("Le fasi del modello sono già presenti. Eventuali sottofasi mancanti sono state aggiunte."));
                          closePhaseDialog();
                        },
                      })
                    }
                  />}

                  {/* Singola fase manuale */}
                  {phaseCreationMode === "manuale" && <div className="space-y-2">
                    <Label
                      htmlFor="new-phase-name"
                      className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
                    >
                      {tr("Aggiungi una singola fase")}
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        autoFocus
                        id="new-phase-name"
                        value={newPhaseName}
                        placeholder={tr("Es. Opere murarie")}
                        onChange={(e) => setNewPhaseName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddPhase();
                          }
                        }}
                      />
                      <Button
                        aria-label={tr("Aggiungi fase")}
                        onClick={handleAddPhase}
                        disabled={addPhase.isPending || !newPhaseName.trim()}
                      >
                        {addPhase.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Plus className="h-4 w-4" />
                        )}
                        <span className="ml-1">{tr("Aggiungi")}</span>
                      </Button>
                    </div>
                    {fasiAggiunte.length > 0 && (
                      <p role="status" className="text-xs text-muted-foreground">{tr("Aggiunte: {fasi}", { fasi: fasiAggiunte.join(", ") })}</p>
                    )}
                  </div>}

                  {/* Un modello dalle fasi di questa commessa: solo da computer e solo a chi gestisce le impostazioni */}
                  {puoModelli && phases.length > 0 && !isMobile && (
                    <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">{tr("Salva le fasi attuali come modello")}</summary><div className="mt-3">
                      <SalvaFasiComeModello orderId={orderId} numeroFasi={phases.length} />
                    </div></details>
                  )}
                </div>
              </DialogContent>
            </Dialog>
            </>}
          </>
  ) : null;


  const schedaDi = (phase: (typeof phases)[number], apertaSubito = false, sezione?: SezioneFase) => (
              <PhaseCard
                key={phase.id}
                apertaSubito={apertaSubito}
                sezione={sezione}
                phase={phase}
                health={healthByPhaseId.get(phase.id)}
                employees={employees}
                externalTeams={externalTeams}
                materials={materialsByPhase.get(phase.id) ?? []}
                economia={economia.perFase.get(phase.id)}
                orePiano={previsioneSalvata.fasi.get(phase.id)}
                orePianoIncompleto={previsionale.carica || !!previsionale.errore}
                costoVoci={Math.round((costoVociFase.get(phase.id) ?? 0) * 100) / 100}
                tempi={tempiFasi.get(phase.id)}
                oggi={oggi}
                unassignedMaterials={unassignedMaterials}
                allPhases={phases.map((p) => ({ id: p.id, name: p.name }))}
                orderId={orderId}
                orderCode={orderCode}
                onAssignMaterial={(itemId, phaseId) => setMaterialPhase.mutate({ itemId, phaseId })}
                onSplitMaterial={(itemId, parts, opts) =>
                  splitMaterial.mutate({ itemId, parts }, opts)
                }
                onUpdatePhase={(patch) => modificaFase({ id: phase.id, ...patch })}
                onDeletePhase={() => deletePhase.mutate(phase.id)}
                primaFase={phases[0]?.id === phase.id}
                ultimaFase={phases[phases.length - 1]?.id === phase.id}
                onSposta={(verso) => {
                  const ids = phases.map((p) => p.id);
                  const i = ids.indexOf(phase.id), j = i + verso;
                  if (i < 0 || j < 0 || j >= ids.length) return;
                  [ids[i], ids[j]] = [ids[j], ids[i]];
                  riordinaFasi.mutate(ids);
                }}
                onApriAssegnazione={() => apriOrganizza([phase.id], true)}
                onUpdateAssignment={(id, source, patch) =>
                  saveAssignment(id, source, patch)
                }
                onDeleteAssignment={(id, source) => deleteAssignment.mutateAsync({ id, source })}
                squadreFase={squadrePerFase.get(phase.id) ?? []}
                squadreGenerali={(squadreGeneraliPerFase.get(phase.id) ?? []).filter(s => !squadrePerFase.get(phase.id)?.some(q => q.squadra_id === s.squadra_id))}
                onManageGeneral={() => { setFaseAperta(null); setResponsabiliAperti(true); setOrganizzazioneOrdine(orderId); organizationRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                noteFase={notePerFase.get(phase.id)?.length ?? 0}
                mezziFase={mezziPerFase.get(phase.id) ?? []}
                puoSquadre={puoSquadre}
                fasiOpzioni={phaseOptions}
                sottofasi={sottofasiDi.get(phase.id) ?? []}
                azioniSottofasi={{
                  onSegna: (id, fatta) => segnaSottofase.mutate({ id, fatta }),
                  onAggiungi: (nome) => aggiungiSottofase.mutate({ phaseId: phase.id, nome }),
                  onRinomina: (id, nome) => rinominaSottofase.mutate({ id, nome }),
                  onPianifica: (id, piano) => pianificaSottofase.mutate({ id, ...piano, attesa: indiceSottofasi.get(id) }),
                  onPesa: (pesi) => pesaSottofasi.mutate(pesi),
                  onPianificaTutte: (passi) => pianificaSottofasi.mutate(passi),
                  onRiordina: (ids) => riordinaSottofasi.mutate(ids),
                  onParallelo: (id, inParallelo) => paralleloSottofase.mutate({ id, in_parallelo: inParallelo }),
                  onElimina: (id) => eliminaSottofase.mutate(id),
                  calendario,
                  voci: vociSottofasi.perSottofase,
                  vediVenduto: canViewOrderAmounts,
                  vociSenzaSottofase: vociSottofasi.senzaSottofase.get(phase.id) ?? 0,
                  // Dal popup della fase, un clic sulla sottofase apre il suo popup.
                  onApri: apertaSubito ? (id: string) => {
                    const voce = albero.find((r) => r.sottofaseId === id);
                    if (voce) apriOrganizza([voce.id], false);
                  } : undefined,
                  onSottofasiDalleVoci: () => sottofasiDalleVoci.mutate(phase.id),
                  onRisorse: (id, n) => risorseSottofase.mutate({ id, risorse: n }),
                  fasiDopo: phases.filter((p) => p.position > phase.position).map((p) => ({ id: p.id, name: p.name, start_date: p.start_date, end_date: p.end_date })),
                  // Le fasi dopo scorrono tutte dello stesso tanto: le squadre che le seguono con loro.
                  onSpostaFasiDopo: (giorni, ids) => {
                    for (const p of phases) {
                      if (!ids.includes(p.id) || !p.start_date) continue;
                      modificaFase({ id: p.id, start_date: fineDaGiorni(p.start_date, giorni + 1), end_date: p.end_date ? fineDaGiorni(p.end_date, giorni + 1) : null });
                    }
                  },
                }}
              />
  );
  // Le squadre espongono profili HR, le assegnazioni individuali usano employees.
  const membriAssegnati = useDipendentiDeiProfili(!organizza ? [] : squadre
    .filter(s => s.attiva && !s.finita).flatMap(s => s.componenti.map(p => p.id)));
  const assegnatoSu = (id: string, tipo: "persona" | "squadra", ambito: AmbitoLavoro) => {
    if (ambito.sottofaseId) {
      return chiSottofasi.dati.perSottofase.get(ambito.sottofaseId)?.some((r) => tipo === "persona" ? r.employee_id === id : r.external_team_id === id);
    }
    const squadreQui = squadre.filter((s) => s.phase_id === ambito.faseId);
    if (tipo === "squadra") return squadreQui.some((s) => s.squadra_id === id);
    return allAssignments.some((r) => r.employee_id === id && r.phase_id === ambito.faseId)
      || squadreQui.some((s) => s.attiva && !s.finita && s.componenti.some((p) => membriAssegnati.data?.get(p.id) === id));
  };

  const passaggiPiano = ({ ambiti, persone, squadre: selezionate, periodo, diretti }: PianoAssegnazione): PassaggioPiano[] => {
    const passaggi: PassaggioPiano[] = [];
    const fasiSquadre: string[] = [];
    const generali: string[] = [];
    const faseOCommessa = ambiti.filter((a) => !a.sottofaseId && !a.voceId);
    if (faseOCommessa.length && selezionate.length && !squadreQuery.isSuccess) throw new Error(tr("Attendi il caricamento delle squadre già assegnate."));
    const dateVoci: Array<{ id: string; data_inizio: string; data_fine: string; giorni: null }> = [];
    ambiti.forEach((ambito) => {
      const fase = ambito.faseId;
      const sottofase = ambito.sottofaseId;
      if (periodo && (ambito.dal !== periodo.dal || ambito.al !== periodo.al)) {
        if (sottofase && canEditOrders) dateVoci.push({ id: sottofase, data_inizio: periodo.dal, data_fine: periodo.al, giorni: null });
        else if (fase && canEditOrders) passaggi.push({ nome: tr("date di {nome}", { nome: ambito.nome }),
          esegui: () => pianificaFase({ id: fase, start_date: periodo.dal, end_date: periodo.al }) });
      }
      if (sottofase) return;
      for (const { persona, ore } of diretti.filter(r => r.ambito.id === ambito.id)) {
        passaggi.push({ nome: tr("{persona} su {nome}", { persona: employees.find((p) => p.id === persona)?.label ?? tr("Operaio"), nome: ambito.nome }), esegui: () => addAssignment.mutateAsync({
          phase_id: fase, executor_type: "interno", employee_id: persona, external_team_id: null,
          planned_hours: ore, cost_preventivo: 0, cost_consuntivo: 0, hours: null, is_paid: false, paid_date: null, notes: null,
        }) });
      }
      if (fase) { fasiSquadre.push(fase); return; }
      for (const squadraId of selezionate) {
        if (squadre.some((s) => s.squadra_id === squadraId && s.phase_id === null)) continue;
        generali.push(squadraId);
        passaggi.push({ nome: tr("periodo della squadra sulla commessa"), esegui: () => squadraSuCommessa.mutateAsync({
          orderId, squadraId, dal: periodo?.dal ?? null, al: periodo?.al ?? null, capocantiere: false,
        }) });
      }
    });
    const gruppi = incarichiSottofasi(ambiti, persone, selezionate, assegnatoSu);
    for (const { id, tipo, sottofaseIds } of gruppi) {
      const risorsa = tipo === "persona" ? { persona: id } : { ditta: id };
      const nome = tipo === "persona" ? employees.find(p => p.id === id)?.label : squadreDisponibili.data?.find(s => s.id === id)?.nome;
      passaggi.push({
        nome: tr("{nome} · sottofasi da assegnare {n}", { nome: nome ?? tr("Risorsa"), n: sottofaseIds.length }),
        esegui: () => chiSottofasi.aggiungi.mutateAsync({ sottofaseIds, ...risorsa }),
      });
    }
    if (dateVoci.length) passaggi.unshift({ nome: tr("periodi delle sottofasi"), esegui: () => pianificaSottofasi.mutateAsync(dateVoci) });
    if (fasiSquadre.length && selezionate.length && fasiSquadre.some((fase) => selezionate.some((id) => !squadre.some((s) => s.squadra_id === id && s.phase_id === fase)))) {
      passaggi.push({ nome: tr("squadre sulle fasi selezionate"), esegui: () => assegnaSquadre.mutateAsync({ fasi: fasiSquadre, squadre: selezionate, persone: [], ditte: [] }) });
    }
    if (passaggi.length > 1 && canEditOrders) {
      const piano = pianoIncarichi(ambiti, periodo, diretti, gruppi, selezionate, generali);
      return [{ nome: tr("salvataggio congiunto degli incarichi"), esegui: () => salvaIncarichi.mutateAsync(piano),
        compatibilita: passaggi }];
    }
    return passaggi;
  };

  const renderOrganizza = (renderVoce?: (id: string, onChiudi: () => void) => ReactNode) => {
    if (!organizza || aziendaPopup !== effectiveCompany?.id) return null;
    const bersagli = albero.filter((a) => organizza.ids.includes(a.id));
    const attiva = albero.find((a) => a.id === organizza.attiva);
    if ((organizza.sezione === "previsionale" || organizza.sezione === "subappalto") && !attiva) return null;
    if (faseIniziale === organizza.attiva && !attiva) return null;
    const fase = phases.find((p) => p.id === attiva?.faseId);
    const voce = !!attiva && attiva.id !== INTERA_COMMESSA && attiva.id !== fase?.id;
    const puoModificare = canEditOrders && !solaLettura;
    const puoAssegnareDitta = puoModificare && canViewCosts && !!effectiveCompany?.id;
    const puoSubappaltare = puoAssegnareDitta && canViewSubappaltatoriAmministrazione;
    const assegnaDitta = puoAssegnareDitta && tipoAssegnazione === "ditte";
    const sezioni: Array<[SezioneLavoro, string]> = [
      ["sottofasi", tr("Riepilogo")], ["chi", tr("Chi lavora")],
      ...(fase && !voce ? SCHEDE_FASE.filter(([id]) => id !== "sottofasi" && id !== "chi" && (id !== "mezzi" || canViewMezzi || isAdmin) && (id !== "economia" || canViewCosts || canViewOrderAmounts || canViewMargins)).map(([id, nome]) => [id, tr(nome)] as const) : []),
      ...((voce || !fase) && (canViewMezzi || isAdmin) ? [["mezzi", tr("Mezzi")] as const] : []),
      ...(previsionale.disponibile && fase ? [["previsionale", tr("Previsionale")] as const] : []),
      ...(puoSubappaltare ? [["subappalto", tr("Subappalto")] as const] : []),
    ].map(([id, nome]) => [id, nome] as [SezioneLavoro, string]);
    const sezione = sezioni.some(([id]) => id === organizza.sezione) ? organizza.sezione : "sottofasi";
    const destinazione = attiva ? destinazionePrevisto(attiva) : null;
    const chiave = destinazione ? chiavePrevisto(destinazione) : null;
    const pianiVisibili = previsioneSalvata.piani.filter((p) => voce
      ? chiavePrevisto(p.ambito) === chiave
      : p.ambito.faseId === fase?.id);
    const pianiPerSelezione = bersagli.map((ambito) => {
      const destinazione = destinazionePrevisto(ambito);
      return { id: ambito.id, piano: destinazione ? previsioneSalvata.piani.find((p) => chiavePrevisto(p.ambito) === chiavePrevisto(destinazione)) : undefined };
    });
    const primoPiano = pianiPerSelezione[0]?.piano;
    const stessaSquadra = (p: NonNullable<typeof primoPiano>) => JSON.stringify([...p.persone, ...p.squadre.map((s) => s.id)].sort());
    const pianiCompatibili = !!primoPiano && pianiPerSelezione.every(({ piano }) => piano
      && piano.dal === primoPiano.dal && piano.al === primoPiano.al && piano.sabato === primoPiano.sabato
      && stessaSquadra(piano) === stessaSquadra(primoPiano));
    const quoteSalvate = pianiCompatibili && pianiPerSelezione.reduce((t, v) => t + (v.piano?.microOreGiorno ?? 0), 0) <= 24_000_000
      ? Object.fromEntries(pianiPerSelezione.map(({ id, piano }) => [id, piano!.microOreGiorno]))
      : undefined;
    const pianoSalvato = quoteSalvate ? primoPiano : undefined;
    const totale = voce ? (chiave ? previsioneSalvata.ambiti.get(chiave) : undefined)
      : fase ? previsioneSalvata.fasi.get(fase.id) : undefined;
    const previsioniVisibili = <PrevisioniRegistrate piani={pianiVisibili} nomi={previsioneSalvata.nomi} somme={previsioneSalvata.ambiti}
      totale={totale} voce={voce} occupato={occupato}
      onTogli={sezione === "previsionale" && puoModificare && !previsionale.errore ? async (k, op) => {
        setOccupato(true);
        try { await previsionale.togli(k, op); }
        finally { setOccupato(false); }
      } : undefined} />;
    const risorseFase = fase ? mezziPerFase.get(fase.id) ?? [] : [];
    const vaiA = (sezione: SezioneLavoro, subappalto?: AperturaSubappalto) => setOrganizza({ ...organizza, sezione, subappalto });
    const collegamenti = fase && (
      <section className="space-y-2 rounded-lg border bg-slate-50/70 p-3" aria-label={tr("Collegamenti della lavorazione")}>
        <h4 className="text-sm font-semibold">{tr("Risorse collegate")}</h4>
        {(canViewMezzi || isAdmin) && <div className="space-y-1.5">
          {!voce && <MezziPrevistiSintesi orderId={orderId} faseId={fase.id} oggi={oggi} />}
          {!voce && risorseFase.map((m) => <div key={m.id} className="flex gap-2 text-sm">
            <Truck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div><p className="font-medium">{m.nome}{m.targa ? ` · ${m.targa}` : ""}</p>
              <p className="text-xs text-muted-foreground">{m.persona}{m.a_bordo.length ? ` · ${m.a_bordo.join(", ")}` : ""}{m.altrove ? ` · ${tr("risulta su {luogo}", { luogo: m.altrove })}` : ""}</p></div>
          </div>)}
          <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => vaiA("mezzi")}>
            <Truck className="h-3.5 w-3.5" />{tr("Mezzi e attrezzature")}
          </Button>
        </div>}
        <div className="flex flex-wrap gap-1.5">
          {!voce && <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => vaiA("materiali")}>
            {tr("Materiali · {n}", { n: materialsByPhase.get(fase.id)?.length ?? 0 })}
          </Button>}
          {!voce && <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => vaiA("note")}>
            {tr("Note · {n}", { n: notePerFase.get(fase.id)?.length ?? 0 })}
          </Button>}
          {onApriCronoprogramma && <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => { chiudiOrganizza(); onApriCronoprogramma(); }}>{tr("Cronoprogramma")}</Button>}
        </div>
      </section>
    );
    const riepilogoSubappalto = puoSubappaltare && sezione === "sottofasi" && attiva &&
      <SubappaltoLavorazioni orderId={orderId} companyId={effectiveCompany!.id} ambiti={[attiva]} albero={albero} richiedi={bersagli.length===1 && bersagli[0].id===attiva.id ? ()=>vaiA("subappalto","nuova-richiesta") : undefined} apri={() => vaiA("subappalto", "lavorazioni")} />;
    const puoAvanzate = puoModificare && !voce && bersagli.length === 1 && bersagli[0].id === attiva?.id;
    const advanced = avanzate && puoAvanzate;
    const soloVoci = bersagli.length > 0 && bersagli.every(a => !!a.sottofaseId);
    const errorePersone = !!elencoOperai?.isError || (!soloVoci && (membriAssegnati.isError || squadreQuery.isError));
    const erroreSquadre = squadreDisponibili.isError || (!soloVoci && squadreQuery.isError);
    const consentiPersone = puoModificare && !errorePersone;
    const consentiSquadre = puoSquadre && (!voce || puoModificare) && !erroreSquadre;
    return (
      <OrganizzaLavoroDialog key={`${effectiveCompany?.id}:${orderId}`} apertura={{ ...organizza, sezione }} albero={albero}
        sezioni={sezioni} occupato={occupato} onChiudi={chiudiOrganizza}
        onCambio={(a) => {
          if (a.attiva !== organizza.attiva || a.sezione !== sezione || a.ids !== organizza.ids) setAvanzate(false);
          setOrganizza({ ...a, subappalto: undefined });
        }}>
        {sezione === "subappalto" && puoSubappaltare && (
          <SubappaltoLavorazioni orderId={orderId} companyId={effectiveCompany!.id}
            ambiti={bersagli} albero={albero} apertura={organizza.subappalto} onOccupato={setOccupato} />
        )}
        {sezione === "previsionale" && fase && <div className="space-y-4">
          <HrOreFase name={fase.name} assignments={fase.assignments} plan={previsioneSalvata.fasi.get(fase.id)} incompletePlan={previsionale.carica || !!previsionale.errore} />
          {previsioneSalvata.fasi.has(fase.id) && <div className="rounded-lg border bg-background px-4 py-3 text-sm" aria-label={tr("Costo previsto della fase")}>
            {tr("Costo previsto fase")} <strong className="ml-2 tabular-nums">{formatCurrency(economia.perFase.get(fase.id)?.costoPrevisto ?? 0)}</strong>
          </div>}
          {previsioniVisibili}
          {previsionale.carica && <p role="status" className="text-sm text-muted-foreground">{tr("Caricamento previsionale…")}</p>}
          {previsionale.errore && <p role="alert" className="text-sm text-destructive">{previsionale.errore.message} <Button size="sm" variant="outline" onClick={() => void previsionale.riprova()}>{tr("Riprova")}</Button></p>}
          {puoModificare && !previsionale.carica && !previsionale.errore && <>
            <p className="text-xs text-muted-foreground">{bersagli.length > 1
              ? tr("Il salvataggio aggiorna una previsione per ciascuna lavorazione selezionata.")
              : tr("Seleziona più lavorazioni nell’elenco per ripartire le ore.")}</p>
            <PianificaAssegnazione key={organizza.ids.join("|")} ambiti={bersagli}
              persone={employees} squadre={squadreDisponibili.data ?? []} calendario={calendario}
              puoPersone puoSquadre={puoSquadre} puoDate puoVoci onOccupato={setOccupato}
              previsionale={{ salvato: pianoSalvato, quoteSalvate, disponibilita: previsionale.disponibilita, chiaveDisponibilita: previsionale.chiaveDisponibilita, salva: async (dati, operazione) => {
                const ambiti = dati.ambiti.map(destinazionePrevisto).filter((a): a is DestinazionePrevisto => a !== null);
                if (ambiti.length !== dati.ambiti.length) throw new Error(tr("Seleziona una fase o una voce."));
                await previsionale.salva({ ...dati, ambiti, sabato: calendario.sabato }, operazione);
                setOccupato(false);
              } }} />
          </>}
        </div>}
        {sezione === "chi" && <div className="space-y-3">
          {chiSottofasi.errore && bersagli.some(a => a.sottofaseId) && <div role="alert" className="rounded-lg border p-3 text-sm">
            {tr("Non è stato possibile leggere gli incarichi delle sottofasi.")}
            <Button type="button" size="sm" variant="outline" onClick={() => void chiSottofasi.riprova()}>{tr("Riprova")}</Button>
          </div>}
          {fase && <h4 className="text-sm font-semibold">{tr("Assegnazioni attuali")}</h4>}
          {voce && renderVoce && <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-semibold">{tr("Dettaglio della voce")}</summary>
            <div className="mt-3">{renderVoce(organizza.attiva, chiudiOrganizza)}</div>
          </details>}
          {fase && !voce && schedaDi(fase, true, "chi")}
          {previsioniVisibili}
          {puoAssegnareDitta && <div className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1 sm:inline-grid"
            role="group" aria-label={tr("Tipo di assegnazione")}>
            <Button type="button" size="sm" variant="ghost" aria-pressed={!assegnaDitta}
              className={cn("h-auto min-h-9 whitespace-normal px-2 text-left", !assegnaDitta && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary")}
              disabled={occupato} onClick={() => { setTipoAssegnazione("interni"); setAvanzate(false); }}>
              <UsersRound className="size-4 shrink-0" aria-hidden="true" />{tr("Operai e squadre")}
            </Button>
            <Button type="button" size="sm" variant="ghost" aria-pressed={assegnaDitta}
              className={cn("h-auto min-h-9 whitespace-normal px-2 text-left", assegnaDitta && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary")}
              disabled={occupato} onClick={() => { setTipoAssegnazione("ditte"); setAvanzate(false); }}>
              <Building2 className="size-4 shrink-0" aria-hidden="true" />{tr("Ditte e subappaltatori")}
            </Button>
          </div>}
          {!assegnaDitta && puoModificare && !voce && organizza.ids.length === 1 && organizza.ids[0] === organizza.attiva && <TurniLavorazione key={`turni:${organizza.attiva}`} orderId={orderId} faseId={fase?.id ?? null} titolo={fase?.name ?? tr("Intera commessa")} lavorativo={giornoPiano} />}
          {assegnaDitta && puoSubappaltare && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3">
            <p className="text-sm">{bersagli.length ? tr("La richiesta riprende le lavorazioni selezionate.") : tr("Seleziona almeno una lavorazione per chiedere un preventivo.")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" disabled={occupato} onClick={() => vaiA("subappalto")}>{tr("Vedi richieste")}</Button>
              <Button size="sm" disabled={occupato || !bersagli.length} onClick={() => vaiA("subappalto", "nuova-richiesta")}>{tr("Richiedi preventivo")}</Button>
            </div>
          </div>}
          {assegnaDitta && <section className="space-y-3 rounded-xl border bg-background p-3" aria-label={tr("Assegna una ditta")}>
            <h4 className="text-sm font-semibold">{tr("Assegna una ditta già scelta")}</h4>
            {!bersagli.length ? <p className="text-sm text-muted-foreground">{tr("Seleziona una lavorazione da affidare.")}</p>
            : bersagli.length > 1 && puoSubappaltare ? <>
              <p className="text-sm text-muted-foreground">{tr("Verifica quantità e prezzi delle lavorazioni selezionate prima di affidarle.")}</p>
              <Button size="sm" variant="outline" disabled={occupato} onClick={() => vaiA("subappalto", "lavorazioni")}>{tr("Apri affidamento della selezione ({n})", { n: bersagli.length })}</Button>
            </> : voce && bersagli.length === 1 ? <>
              <p className="text-sm text-muted-foreground">{tr("Indica le quantità da affidare nel subappalto della voce.")}</p>
              {puoSubappaltare && <Button size="sm" variant="outline" disabled={occupato} onClick={() => vaiA("subappalto", "lavorazioni")}>{tr("Apri affidamento della voce")}</Button>}
            </> : bersagli.length !== 1 || bersagli[0].id !== attiva?.id ? (
              <p className="text-sm text-muted-foreground">{tr("Scegli una fase o l’intera commessa dall’elenco per assegnarle una ditta.")}</p>
            ) : <AddAssignmentDialog key={`ditta:${organizza.attiva}`} orderId={orderId} phaseId={fase?.id ?? null} incorporato soloDitta aperto
              employees={employees} externalTeams={externalTeams} phases={phaseOptions}
              existingAssignments={[...unassigned, ...phases.flatMap(p => p.assignments)]}
              onOccupato={setOccupato} onAdd={(payload, opts) => addAssignment.mutate(payload, opts)} />}
          </section>}
          {!assegnaDitta && (puoModificare || puoSquadre) && (!advanced
            ? <>{((puoModificare && errorePersone) || (puoSquadre && erroreSquadre)) && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  {[elencoOperai?.isError && tr("Elenco operai non disponibile."), !soloVoci && membriAssegnati.isError && tr("Componenti delle squadre non verificati."), !soloVoci && squadreQuery.isError && tr("Squadre già assegnate non verificate."), puoSquadre && squadreDisponibili.isError && tr("Elenco squadre non disponibile.")].filter(Boolean).join(" ")}
                  <Button type="button" variant="outline" size="sm" onClick={() => {
                    if (elencoOperai?.isError) void elencoOperai.refetch();
                    if (membriAssegnati.isError) void membriAssegnati.refetch();
                    if (squadreQuery.isError) void squadreQuery.refetch();
                    if (squadreDisponibili.isError) void squadreDisponibili.refetch();
                  }}>{tr("Riprova")}</Button>
                </div>
            )}
            {(consentiPersone || consentiSquadre) && (isLoading || elencoOperai?.isLoading || membriAssegnati.isLoading || squadreQuery.isLoading || squadreDisponibili.isLoading
              ? <p role="status" className="text-sm text-muted-foreground">{tr("Caricamento risorse…")}</p>
              : <PianificaAssegnazione key={`assegnazione:${organizza.attiva}:${organizza.ids.join("|")}`} ambiti={bersagli} persone={employees} squadre={squadreDisponibili.data ?? []}
              proposta={proposta?.company === effectiveCompany?.id ? proposta : undefined}
              calendario={calendario} puoPersone={consentiPersone} puoSquadre={consentiSquadre} puoDate={puoModificare}
              verifica={previsionale.disponibile ? previsionale : undefined}
              puoVoci={puoModificare && chiSottofasi.dati.disponibile}
              doveAssegnato={(id, tipo, ambiti) => ambiti.filter((a) => assegnatoSu(id, tipo, a)).length} onPassaggi={passaggiPiano} onOccupato={setOccupato} />)}</>
            : <AddAssignmentDialog key={`assegnazione-avanzata:${organizza.attiva}`} orderId={orderId} phaseId={fase?.id ?? null} incorporato aperto={true}
              employees={employees} externalTeams={externalTeams} phases={phaseOptions} existingAssignments={[...unassigned, ...phases.flatMap((p) => p.assignments)]}
              onOccupato={setOccupato} onAperto={() => setAvanzate(false)} onAdd={(payload, opts) => addAssignment.mutate(payload, opts)} />)}
          {!assegnaDitta && !advanced && !occupato && puoAvanzate && <Button variant="ghost" size="sm" onClick={() => setAvanzate(true)}>{tr("Dettagli avanzati di assegnazione")}</Button>}
        </div>}
        {sezione === "mezzi" && (canViewMezzi || isAdmin) && <div className="space-y-3">
          {voce && fase && <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">{tr("Mezzi della fase {fase} e del cantiere. Puoi riservare un mezzo alla sola sottofase selezionata.", {fase:fase.name})}</p>}
          <PianoMezziCantiere sottofaseId={attiva?.sottofaseId ?? undefined} key={attiva?.id ?? "cantiere"} orderId={orderId} lavorativo={giornoPiano} faseId={fase?.id} />
          {(canViewMezzi || isAdmin) && risorseFase.length > 0 && <section className="rounded-lg border p-3" aria-label={tr("Mezzi delle persone")}>
            <h4 className="mb-2 text-sm font-semibold">{tr("In carico alle persone della fase")}</h4>
            <ul className="space-y-1 text-sm">{!voce && risorseFase.map((m) => <li key={m.id}>{m.nome} · {m.persona}{m.a_bordo.length ? ` · ${m.a_bordo.join(", ")}` : ""}{m.altrove ? ` · ${tr("risulta su {luogo}", { luogo: m.altrove })}` : ""}</li>)}</ul>
          </section>}
        </div>}
        {sezione !== "chi" && sezione !== "subappalto" && sezione !== "previsionale" && sezione !== "mezzi" && (
          voce ? <div className="space-y-3">{renderVoce?.(organizza.attiva, chiudiOrganizza)}<div className="grid items-start gap-3 lg:grid-cols-2">{collegamenti}{riepilogoSubappalto}</div>{previsioniVisibili}</div>
            : fase ? <div className="space-y-3">
              {(sezione === "sottofasi" || sezione === "economia") && <NumeriFase economia={economia.perFase.get(fase.id)} vedeVenduto={canViewOrderAmounts}
                vedeCosti={canViewCosts} vedeMargini={canViewMargins}
                oreSenzaCosto={fase.assignments.filter((a) => a.source === "employee" && (a.hours ?? 0) > 0 && !(a.cost_consuntivo > 0)).reduce((t, a) => t + (a.hours ?? 0), 0)} />}
              {sezione === "sottofasi" ? <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_15rem]">
                {schedaDi(fase, true, sezione)}
                {collegamenti}
              </div> : schedaDi(fase, true, sezione)}
              {riepilogoSubappalto}
              {sezione === "sottofasi" && previsioniVisibili}
            </div>
            : <div className="space-y-2 text-sm">
              {riepilogoSubappalto}
              {squadreGenerali.length > 0 && <p>{tr("Squadre della commessa · {squadre}", { squadre: squadreGenerali.map((s) => s.nome).join(", ") })}</p>}
              {unassigned.length > 0 && <p>{tr("{n} assegnazioni generali", { n: unassigned.length })}</p>}
              <Button size="sm" variant="outline" onClick={() => { chiudiOrganizza(); setResponsabiliAperti(true); setOrganizzazioneOrdine(orderId); organizationRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>{tr("Gestisci assegnazioni generali")}</Button>
            </div>
        )}
      </OrganizzaLavoroDialog>
    );
  };

  const distinta = (
    <DistintaCommessa
      orderId={orderId}
      soloOrganizza={modoFasi !== "tabella"}
      fasi={phases}
      sottofasiDi={sottofasiDi}
      voci={vociPreviste ?? []}
      economiaDi={economia.perFase}
      consuntivoSenzaFase={economia.senzaFase.costoConsuntivo}
      chiDi={chiLavoraDi}
      persone={employees.map((e) => ({ id: e.id, nome: e.label }))}
      ditte={externalTeams.filter((t) => t.kind !== "interna").map((t) => ({ id: t.id, nome: t.label }))}
      puoSquadre={puoSquadre}
      vedeVenduto={canViewOrderAmounts}
      vedeCosti={canViewCosts}
      vedeMargini={canViewMargins}
      puoModificare={canEditOrders}
      oggi={oggi}
      onSegna={(id, fatta) => segnaSottofase.mutate({ id, fatta })}
      onSegnaTutte={(ids, fatta) => segnaSottofasi.mutate({ ids, fatta })}
      onAvanza={(id, a) => avanzaSottofase.mutate({ id, ...a })}
      onPianifica={(id, piano) => pianificaSottofase.mutate({ id, ...piano, attesa: indiceSottofasi.get(id) })}
      onPianificaTutte={(passi) => pianificaSottofasi.mutate(passi)}
      onDateFase={(id, date) => modificaFase({ id, ...date })}
      onDalleVoci={(faseId) => sottofasiDalleVoci.mutate(faseId)}
      onAggiungi={(phaseId, nome) => aggiungiSottofase.mutate({ phaseId, nome })}
      onAggiungiTante={(phaseId, nomi) => aggiungiSottofasi.mutate({ phaseId, nomi })}
      onAvanzaTante={(passi) => avanzaSottofasi.mutate(passi)}
      onScheda={async (r, dati) => {
        try {
          await salvaScheda.mutateAsync({ r, dati });
        } catch (e) {
          // La scheda scrive voce e fase insieme: oltre il contratto si chiede la conferma e si riprova.
          const cambio = oltreContratto(e) ? vendutoConVoce(r, (dati.economia as { importo?: number } | undefined)?.importo) : null;
          if (!cambio) throw e;
          await salvaConVenduto(r.faseId, cambio, new VendutoNonConfermato(), () => salvaScheda.mutateAsync({ r, dati }));
        }
      }}
      onSalvaVoce={!canViewCosts || !vociPreviste ? undefined : async (riga, dati) => {
        const cambio = vendutoConVoce(riga, dati.importo);
        const scriviVoce = () => salvaVoce.mutateAsync({ riga, dati });
        if (cambio) await salvaConVenduto(riga.faseId, cambio, new VendutoNonConfermato(), scriviVoce);
        else await scriviVoce();
        const aggiornamenti: Promise<unknown>[] = [];
        // Solo una misura esplicita e coerente va conservata. Un avanzamento
        // dichiarato in percentuale continua a seguire la quantità prevista.
        if (riga.sottofaseId && riga.quantitaFatta != null && dati.quantita !== riga.quantita &&
            percentualeDaQuantita(riga.quantitaFatta, riga.quantita) === riga.percentuale) {
          const percentuale = percentualeDaQuantita(riga.quantitaFatta, dati.quantita);
          if (percentuale != null && percentuale !== riga.percentuale) {
            aggiornamenti.push(avanzaSottofase.mutateAsync({ id: riga.sottofaseId, percentuale, quantita_fatta: riga.quantitaFatta }));
          }
        }
        const esiti = await Promise.allSettled(aggiornamenti);
        if (esiti.some(e => e.status === "rejected")) {
          toast.warning(tr("Voce salvata. Verifica l’avanzamento e il venduto della fase prima del SAL."));
        } else {
          toast.success(tr("Voce salvata"));
        }
      }}
      onRisorse={(id, n) => risorseSottofase.mutate({ id, risorse: n })}
      onParallelo={(id, insieme) => paralleloSottofase.mutate({ id, in_parallelo: insieme })}
      onRinomina={(id, nome) => rinominaSottofase.mutate({ id, nome })}
      onElimina={(id) => eliminaSottofase.mutate(id)}
      onEliminaFasi={(ids) => deletePhases.mutateAsync(ids)}
      onEliminaFase={(id) => deletePhase.mutateAsync(id)}
      onRiordinaFasi={(ids) => riordinaFasi.mutate(ids)}
      riordinoInCorso={riordinaFasi.isPending || riordinaSottofasi.isPending}
      onRiordina={(ids) => riordinaSottofasi.mutate(ids)}
      lavorativo={giornoPiano}
      onApriScheda={setFaseAperta}
      onOrganizza={apriOrganizza}
      renderOrganizza={renderOrganizza}
      chiSottofasi={chiSottofasi.dati}
      onAggiungiChi={(ids, chi) => chiSottofasi.aggiungi.mutate({ sottofaseIds: ids, ...chi })}
      onTogliChi={(id) => chiSottofasi.togli.mutate(id)}
      onCostiSenzaFase={canEditOrders && costiDaSistemare.length > 0 ? () => setCostiAperti(true) : undefined}
    />
  );

  const aiutoFasi = !telefono && canEditOrders && (
    <SilvioAiuto
      titolo={tr("Silvio · le fasi della commessa")}
      descrizione={tr("Cosa manca perché le fasi siano pronte: date, chi le fa, costi. Ogni punto ha la sua azione.")}
      punti={puntiFasi}
      onAzione={azioneSilvio}
      intestazioneChat={`Commessa ${orderCode ?? ""}: fasi ${phases.map((p) => `«${p.name}» (${p.start_date ?? "senza inizio"} → ${p.end_date ?? "senza fine"}, ${p.percentuale}%)`).join(", ")}.`}
      domande={["Pianifica le date di fasi e sottofasi", "Dividi le fasi in sottofasi", "Chi fa ogni sottofase?", "Cosa manca per partire?"]}
      conversazione={conversazioneFasi}
    />
  );
  // Le richieste d'offerta vivono in un registro solo: da «Ditte e contratti» si va a vederle
  // nella scheda Subappalto, invece di avere due elenchi che non si parlano (29/11/2026).
  const ditteContratti = !telefono && <DitteContrattiCommessa orderId={orderId} aperto={ditteAperto} onAperto={setDitteAperto}
    onVaiAlSubappalto={() => {
      setAziendaPopup(effectiveCompany?.id);
      // Senza `subappalto` si apre sulle richieste d'offerta, che è quello che si cercava.
      setOrganizza({ attiva: INTERA_COMMESSA, ids: [INTERA_COMMESSA], sezione: "subappalto" });
    }} />;
  const azioneVerifica = !telefono && showWork && attentionCount > 0 && (
    <Button variant="ghost" size="sm"
      className={cn("h-8 text-amber-800", paginaLavorazioni && "bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/60")}
      onClick={() => setFaseAperta(phases.find((p) => matchesFilter(p, "attention"))?.id ?? null)}>
      <AlertTriangle className="h-4 w-4" aria-hidden="true" />{tr(attentionCount === 1 ? "Verifica {n} lavorazione" : "Verifica {n} lavorazioni", { n: attentionCount })}
    </Button>
  );

  return (
    // Da telefono niente riquadro attorno: le fasi sono già righe-riquadro
    // (niente card dentro card), e la larghezza va alle fasi.
    <Card className={cn("shadow-none", paginaLavorazioni && "min-w-0 rounded-2xl", telefono && "border-0 bg-transparent")}>
      <CardHeader className={cn("gap-3", telefono ? "p-0 pb-2" : "p-3", view ? "sm:px-4 sm:pb-2 sm:pt-3" : "sm:p-6")}>
        {paginaLavorazioni ? <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3 max-sm:sr-only">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300">
                <HardHat className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-xl font-semibold leading-tight tracking-tight">{tr("Lavorazioni")}</h2>
                {!isLoading && !isError && phases.length > 0 && <p className="mt-0.5 text-xs tabular-nums text-muted-foreground sm:text-sm">
                  {tr(phases.length === 1 ? "{n} fase" : "{n} fasi", { n: phases.length })}
                  {summary.active > 0 && ` · ${tr("{n} in corso", { n: summary.active })}`}
                  {completedCount > 0 && ` · ${tr(completedCount === 1 ? "{n} completata" : "{n} completate", { n: completedCount })}`}
                </p>}
              </div>
            </div>
            {(canEditOrders || puoSquadre || telefono) && <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              {azioniCommessa}
              {/* Telefono (collaudo 23/11/2026): gli strumenti occasionali in un solo «Altro»
                  accanto alle due azioni, invece di una riga in più sopra le fasi. */}
              {telefono && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" size="sm" variant="outline" className="min-h-10 px-3" aria-label={tr("Altro sulle lavorazioni")}>
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {canEditOrders && showWork && <DropdownMenuItem onSelect={() => setImportaAperto(true)}><FileUp className="mr-2 h-4 w-4" aria-hidden="true" />{tr("Importa fasi")}</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => {
                      const apri = !responsabiliAperti;
                      setResponsabiliAperti(apri);
                      if (apri) window.setTimeout(() => document.getElementById("section-squadra")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
                    }}><ShieldCheck className="mr-2 h-4 w-4" aria-hidden="true" />{responsabiliAperti ? tr("Nascondi squadra e sicurezza") : tr("Squadra e sicurezza")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => document.getElementById("section-mezzi")?.scrollIntoView({ block: "start", behavior: "smooth" })}>
                      <Truck className="mr-2 h-4 w-4" aria-hidden="true" />{canViewMezzi || isAdmin ? tr("Mezzi e viaggi") : tr("Indirizzo cantiere")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>}
          </div>
          {!telefono && <div role="group" aria-label={tr("Strumenti delle lavorazioni")} className="flex flex-wrap items-center gap-1 border-t pt-2 text-muted-foreground">
            {azioneImporta}
            {ditteContratti}
            {lavoriExtra && <AperturaFaseExtra.Provider value={setFaseAperta}>{lavoriExtra}</AperturaFaseExtra.Provider>}
            {onApriCronoprogramma && <Button type="button" variant="ghost" size="sm" className="h-9 px-2.5" onClick={onApriCronoprogramma}>
              <CalendarDays className="size-4" aria-hidden="true" />{tr("Cronoprogramma")}
            </Button>}
            <Button type="button" variant="ghost" size="sm" aria-expanded={responsabiliAperti} aria-controls="section-squadra"
              className={cn("h-9 px-2.5", responsabiliAperti && "bg-muted text-foreground")} onClick={() => setResponsabiliAperti(open => !open)}>
              <ShieldCheck className="size-4" aria-hidden="true" />{tr("Squadra e sicurezza")}
              <ChevronDown className={cn("size-3 transition-transform motion-reduce:transition-none", responsabiliAperti && "rotate-180")} aria-hidden="true" />
            </Button>
            <Button asChild variant="ghost" size="sm" className="h-9 px-2.5">
              <a href="#section-mezzi">
                <Truck className="size-4" aria-hidden="true" />{canViewMezzi || isAdmin ? tr("Mezzi e viaggi") : tr("Indirizzo cantiere")}
              </a>
            </Button>
            {(aiutoFasi || azioneVerifica) && <div className="flex flex-wrap items-center gap-1 sm:ml-auto">{azioneVerifica}{aiutoFasi}</div>}
          </div>}
        </> : <>
        <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between", view && "contents")}>
          {/* Dentro le schede della commessa il titolo ripeterebbe la scheda stessa
              e la sua descrizione: resta solo per chi usa uno screen reader. */}
          <div className={cn("space-y-1", view && "sr-only")}>
          <CardTitle className="flex items-center gap-2 text-lg">
            <HardHat className="h-5 w-5 text-primary" />
            {view ? tr("Lavorazioni") : tr("Lavori e squadre")}
          </CardTitle>
          <p className="text-sm text-muted-foreground max-sm:hidden">{tr("Segui le fasi del lavoro. Apri una fase per gestirne i dettagli.")}</p>
          </div>

          {!view && (canEditOrders || puoSquadre) && <div className="flex flex-wrap items-center gap-2">
            {azioniCommessa}
          </div>}
        </div>

        {/* Una riga al posto dei riquadri: quante squadre, operai, ditte e
            lavorazioni, e i collegamenti ad app e rapportini. */}
        {(view || (!isLoading && !isError)) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-600">
            {telefono ? (!isLoading && !isError && <span className="min-w-0 shrink-0 tabular-nums">
              <b className="font-semibold text-slate-900">{phases.length}</b> {phases.length === 1 ? tr("fase") : tr("fasi")}
              {summary.active > 0 && <> · {tr("{n} in corso", { n: summary.active })}</>}
            </span>) : !isLoading && !isError && <span className="tabular-nums">
              <b className="font-semibold text-slate-900">{phases.length}</b> {phases.length === 1 ? tr("fase") : tr("fasi")}
              {summary.active > 0 && <> ({tr("{n} in corso", { n: summary.active })})</>}
              {(!view || squadreAttive.length > 0) && <>{" · "}<b className="font-semibold text-slate-900">{squadreAttive.length}</b> {squadreAttive.length === 1 ? tr("squadra") : tr("squadre")}</>}
              {operaiInSquadra > 0 && <>{" · "}<b className="font-semibold text-slate-900">{operaiInSquadra}</b> {operaiInSquadra === 1 ? tr("operaio in squadra") : tr("operai in squadra")}</>}
              {summary.employees > 0 && <>{" · "}<b className="font-semibold text-slate-900">{summary.employees}</b> {summary.employees === 1 ? tr("operaio assegnato individualmente") : tr("operai assegnati individualmente")}</>}
              {summary.teams > 0 && <> · <b className="font-semibold text-slate-900">{summary.teams}</b> {summary.teams === 1 ? tr("ditta") : tr("ditte")}</>}
              {(!view || note.length > 0) && <>{" · "}<b className="font-semibold text-slate-900">{note.length}</b> {note.length === 1 ? tr("nota") : tr("note")}</>}
            </span>}
            <span className={cn("flex flex-wrap items-center gap-1.5 sm:ml-auto", telefono ? "min-w-0 flex-1 justify-end" : "max-sm:w-full")}>
              {/* Mobile: due azioni compatte, le assegnazioni in un unico menu. */}
              {/* Rapportini e «Scrivi rapportini» stanno solo nella vista Rapportini (31/10/2026). */}
              {aiutoFasi}
              {ditteContratti}
              {azioneVerifica}
              {view && azioniCommessa}
            </span>
          </div>
        )}
        </>}

        {showTeam && !paginaLavorazioni && modoFasi === "tabella" && !telefono && (
          <button type="button" aria-expanded={responsabiliAperti} onClick={() => setResponsabiliAperti((v) => !v)}
            className="flex w-full items-center gap-1 rounded-lg border px-3 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {responsabiliAperti ? <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            {tr("Capocantiere, squadre e figure di sicurezza")}
          </button>
        )}
        {showTeam && <section hidden={(paginaLavorazioni || telefono || modoFasi === "tabella") && !responsabiliAperti} ref={organizationRef} id="section-squadra" aria-label={tr("Responsabili e assegnazioni generali")} className={cn("space-y-3 scroll-mt-24", paginaLavorazioni && "rounded-xl border bg-muted/25 p-2.5 sm:p-3")}>
          {!isLoading && !isError && <>
          <AppCantiere orderId={orderId} modificabile={puoSquadre} nomiSquadre={nomiSquadre} compact gestione
            gestisciAccessiTecnici={canEditOrders && !solaLettura} organizzazione={{
            aperta: organizzazioneAperta,
            riepilogo: squadreQuery.isError ? tr("squadre non disponibili") : squadreQuery.isLoading ? tr("caricamento squadre…") : `${squadreGenerali.length ? tr("Squadra commessa: {squadre}", { squadre: `${squadreGenerali.slice(0, 2).map(s => `${s.nome}${!s.attiva || s.finita ? ` ${tr("(storico)")}` : ""}`).join(", ")}${squadreGenerali.length > 2 ? ` +${squadreGenerali.length - 2}` : ""}` }) : tr("nessuna squadra generale")}${unassigned.length ? ` · ${tr("{n} persone / ditte generali", { n: unassigned.length })}` : ""}`,
            onGestione: () => setOrganizzazioneOrdine(organizzazioneAperta ? null : orderId),
            onTurni: canEditOrders && internalTeamShiftsEnabled ? () => setTurniOrdine(orderId) : undefined,
          }} />
          <div id={`organization-body-${orderId}`} hidden={!organizzazioneAperta} className="space-y-3">
          {squadreQuery.isError ? <div role="alert" className="rounded-lg border border-rose-200 p-3 text-sm">{tr("Squadre non disponibili.")} <Button variant="outline" size="sm" onClick={() => void squadreQuery.refetch()}>{tr("Riprova squadre")}</Button></div> : squadreQuery.isLoading ? <p role="status" className="text-xs text-muted-foreground">{tr("Caricamento squadre…")}</p> : squadreCoinvolte.length > 0 && <div className="flex flex-wrap gap-2" aria-label={tr("Capisquadra della commessa")}>{squadreCoinvolte.map(s => <span key={s.squadra_id} className="rounded-lg border bg-white px-3 py-2 text-sm"><b>{s.nome}</b><span className="ml-2 text-muted-foreground">{tr("Caposquadra: {nome}", { nome: s.responsabile ? `${s.responsabile.nome} ${s.responsabile.cognome}` : tr("da impostare") })}{!s.attiva || s.finita ? ` · ${tr("storico")}` : ""}</span></span>)}{puoSquadre && <a className="self-center text-xs font-medium underline" href="/azienda/manodopera?tab=operai&vista=squadre">{tr("Gestisci capisquadra")}</a>}</div>}
          {organizzazioneAperta && (squadreGenerali.length > 0 || unassigned.length > 0) && <section aria-label={tr("Assegnazioni per tutta la commessa")} className="rounded-lg border px-3 py-2 text-sm">
            <h3 className="font-medium">{tr("Assegnazioni per tutta la commessa · {persone} persone / ditte · {squadre} squadre", { persone: unassigned.length, squadre: squadreGenerali.length })}</h3>
            <div className="mt-3 space-y-3">
              {squadreGenerali.length > 0 && <SquadreCommessa orderId={orderId} modificabile={puoSquadre} aggiungiAperto={aggiungiSquadra} onAggiungiAperto={setAggiungiSquadra} />}
              {unassigned.length > 0 && <UnassignedCard hasPhases={phases.length > 0} assignments={unassigned} employees={employees} externalTeams={externalTeams} phases={phaseOptions} onUpdateAssignment={saveAssignment} onDeleteAssignment={(id, source) => deleteAssignment.mutateAsync({ id, source })} />}
            </div>
          </section>}
          </div>
          </>}
          {organizationContent}
        </section>}
        <Dialog open={turniOrdine === orderId} onOpenChange={open => setTurniOrdine(open ? orderId : null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>{canEditOrders ? tr("Pianifica turni di lavoro") : tr("Turni di lavoro")}</DialogTitle><DialogDescription>{tr("Organizza i giorni di presenza. Le ore lavorate arrivano dai rapportini.")}</DialogDescription></DialogHeader>{turniOrdine === orderId && <InternalTeamShifts key={orderId} orderId={orderId} teams={externalTeams} phases={phaseOptions} canPlan={canEditOrders} />}</DialogContent></Dialog>

        {showWork && !isLoading && !isError && unassigned.some(a => a.source === "employee") && <HrOreFase general name={tr("Ore generali della commessa")} assignments={unassigned} />}
        {canViewOrderAmounts && !isLoading && !isError && phases.length > 0 && <EccezioneVenduto orderId={orderId} contratto={importoContratto} fasi={phases} />}
        {venduto.finestra}
        {/* Economia delle lavorazioni (06/10/2026): venduto, costo previsto e
            consuntivo fase per fase, al posto del riepilogo della sola
            manodopera. Solo in Lavorazioni e quando c'è qualcosa da sommare. */}
        {showWork && modoFasi !== "tabella" && (canViewCosts || canViewOrderAmounts) && !isLoading && !isError && (phases.length > 0 || unassigned.length > 0) && (
          <RiepilogoEconomicoFasi
            economia={economia}
            fasi={phases}
            importoContratto={importoContratto}
            vedeVenduto={canViewOrderAmounts}
            vedeCosti={canViewCosts}
            vedeMargini={canViewMargins}
            onSalvaVenduto={canEditOrders && canViewOrderAmounts ? venduto.salva : undefined}
          />
        )}
        {/* Alert scostamento SAL: avanzamento dichiarato vs costi consumati.
            Si vede solo se l'azienda l'ha acceso in Governance e c'è il permesso costi. */}
        {showWork && canViewCosts && !isLoading && !isError && phases.length > 0 && (
          <AlertScostamentoSal
            avanzamentoPerc={avanzamentoDellaCommessa(avanzamentoMedio)}
            costoPrevisto={economia.totaleFasi.costoPrevisto}
            costoConsuntivo={economia.totaleFasi.costoConsuntivo}
            className="mt-2 max-sm:hidden"
          />
        )}
      </CardHeader>

      <CardContent className={cn(telefono ? "space-y-2 px-0 pb-0" : "px-3 pb-3", !telefono && (view ? "space-y-3 sm:px-4 sm:pb-4" : "space-y-5 sm:px-6 sm:pb-6"))}>
        {showWork && (!logisticaIntegrata || !(canViewMezzi || isAdmin)) && effectiveCompany?.id && <StrumentiComputo key={orderId} companyId={effectiveCompany.id} orderId={orderId}
          iniziale="servizi" etichetta={tr("Noleggi e servizi")} nomeFase={id => phases.find(p => p.id === id)?.name ?? tr("Senza fase")} />}
        {/* I tempi del cronoprogramma del preventivo firmato diventano le date delle fasi (31/10/2026). */}
        {canEditOrders && !isLoading && !isError && <PianoDalPreventivo orderId={orderId} fasi={phases} apri={onApriCronoprogramma} />}
        {/* Dove si trova, quanta strada dalla sede, mezzi e attrezzi */}

        {/* Commessa appena aperta: tre passi, invece di tre riquadri vuoti. */}
        {!isLoading && !isError && phases.length === 0 && unassigned.length === 0 && squadre.length === 0 && (
          <GuidaCantiere
            puoFasi={canEditOrders}
            puoSquadre={puoSquadre}
            onFasi={() => setNewPhaseOpen(true)}
            onSquadra={() => setAssegnaPersona()}
          />
        )}

        {showWork && <>
        <div ref={phaseList} className="scroll-mt-24" />
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            {tr("Caricamento lavorazioni…")}
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-rose-200 bg-rose-50/40 py-10 text-center">
            <p className="max-w-md text-sm text-rose-700">
              {tr("Impossibile caricare le lavorazioni. Controlla la connessione e riprova.")}
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <Loader2 className="mr-1 h-4 w-4" /> {tr("Riprova")}
            </Button>
          </div>
        ) : phases.length === 0 && unassigned.length === 0 ? (
          // La guida qui sopra spiega già da dove partire.
          null
        ) : (
          <>
            {modoFasi === "tabella" && phases.length > 0 ? (
              <>
              {distinta}
              <CostiSenzaFaseDialog
                aperto={costiAperti}
                onChiudi={() => setCostiAperti(false)}
                costi={costiDaSistemare}
                ripartiti={(costiDiretti?.costi ?? []).filter((c) => c.ripartito && !c.phase_id).reduce((t, c) => t + c.importo, 0)}
                fasi={phases}
                inCorso={assegnaFaseCosti.isPending}
                onAssegna={(ids, faseId) => assegnaFaseCosti.mutate({ ids, faseId })}
              />
              </>
            ) : <>
            {andamentoTelefono && <div className="rounded-lg border bg-card px-3 py-2"><BarraAndamento a={andamentoTelefono} /></div>}
            {/* Una riga sola (06/10/2026): titolo, filtri, ricerca e completate
                stavano su quattro righe, con tanto spazio vuoto. */}
            {canEditOrders && nomiRipetuti > 0 && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">{tr("{n} nomi di fase compaiono più volte. Controlla le copie e usa «Altre azioni» (⋯) → «Elimina fase» sulla riga da rimuovere. Le lavorazioni già registrate vanno verificate prima della rimozione.", { n: nomiRipetuti })}</p>}
            {filtriCompatti ? mostraFiltri && (
              <CercaConFiltri
                valore={search}
                onCambia={setSearch}
                segnaposto={tr("Cerca una lavorazione")}
                filtriAttivi={filter !== "all" ? 1 : 0}
                onApriFiltri={() => setFiltriAperti(true)}
              />
            ) : <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{tr("Fasi di lavoro")}</h3>
              {canEditOrders && phases.length > 0 && <p className="basis-full text-xs font-normal normal-case tracking-normal text-muted-foreground">{tr("Per rimuovere una fase, apri «Altre azioni» (⋯) sulla sua riga e scegli «Elimina fase». Le fasi collegate a documenti richiedono prima la gestione dei collegamenti.")}</p>}
              {mostraFiltri && <div className="flex flex-wrap gap-1" aria-label={tr("Filtra lavorazioni")}>
                {([["all", "Tutte"], ["in_corso", "In corso"], ["da_iniziare", "Da iniziare"], ["attention", "Da organizzare"], ["completata", "Completate"]] as const).map(([value, label]) =>
                  <Button key={value} size="sm" className="h-8" variant={filter === value ? "secondary" : "ghost"} aria-pressed={filter === value} onClick={() => setFilter(value)}>{tr(label)}</Button>)}
              </div>}
              {mostraFiltri && <div className="relative min-w-[12rem] flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="h-9 pl-9" aria-label={tr("Cerca lavorazione")} placeholder={tr("Cerca una lavorazione…")} value={search} onChange={e => setSearch(e.target.value)} /></div>}
              {view && groupCompleted && completedCount > 0 && <Button variant="outline" size="sm" className={cn("h-8", !mostraFiltri && "ml-auto")} aria-expanded={showCompleted} onClick={() => setShowCompleted(value => !value)}>{showCompleted ? tr("Nascondi") : tr("Mostra")} {tr(completedCount === 1 ? "{n} fase completata" : "{n} fasi completate", { n: completedCount })}</Button>}
            </div>}
            {filtriCompatti && (
              <PannelloFiltri
                aperto={filtriAperti}
                onAperto={setFiltriAperti}
                attivi={filter !== "all" ? 1 : 0}
                onAzzera={() => setFilter("all")}
                risultati={visiblePhases.length}
                titolo={tr("Lavorazioni")}
              >
                <GruppoFiltri>
                  <SceltaFiltro<WorkFilter>
                    titolo={tr("Stato")} valore={filter} onScegli={setFilter}
                    scelte={([["all", "Tutte"], ["in_corso", "In corso"], ["da_iniziare", "Da iniziare"], ["attention", "Da organizzare"], ["completata", "Completate"]] as const)
                      .map(([value, label]) => ({ value, label: tr(label) }))}
                  />
                </GruppoFiltri>
              </PannelloFiltri>
            )}
            {phases.length > 0 && visiblePhases.length === 0 && <p role="status" className="py-3 text-sm text-muted-foreground">{view && groupCompleted && completedCount > 0 && !showCompleted ? tr("Le lavorazioni sono completate. Verifica eventuali attività aperte e il collaudo prima della consegna.") : tr("Nessuna lavorazione corrisponde ai filtri.")}</p>}
            {view === "lavorazioni" && phases.length > 0 && completedCount === phases.length && visiblePhases.length > 0 && <p role="status" className="text-xs text-muted-foreground">{tr("Le lavorazioni sono completate. Verifica eventuali attività aperte e il collaudo prima della consegna.")}</p>}
            {visiblePhases.map((phase) => schedaDi(phase))}
            {/* Da telefono le completate si aprono in fondo, dopo quelle da fare */}
            {filtriCompatti && view && groupCompleted && completedCount > 0 && (
              <Button variant="ghost" size="sm" className="tap-compact h-9 w-full text-slate-600" aria-expanded={showCompleted} onClick={() => setShowCompleted(value => !value)}>
                {showCompleted ? tr("Nascondi le completate") : tr(completedCount === 1 ? "Mostra {n} fase completata" : "Mostra {n} fasi completate", { n: completedCount })}
              </Button>
            )}
            </>}

          </>
        )}
        </>}

        {!phases.length || isLoading || isError ? renderOrganizza() : modoFasi !== "tabella" ? distinta : null}

        {/* Le ditte in subappalto (DURC e contratto), solo se ce ne sono. */}
        {showTeam && <>
          {effectiveCompany?.id && <PeriodiInCommessa companyId={effectiveCompany.id} orderId={orderId} />}
          <details className="rounded-lg border px-3 py-2 text-sm"><summary className="cursor-pointer font-medium">{tr("Istruzioni per il cantiere")}{note.length > 0 ? ` (${note.length})` : ""}</summary><div className="mt-3"><NoteCantiere orderId={orderId} fasi={phaseOptions} modificabile={puoSquadre} /></div></details>
          <OrderLaborCosts orderId={orderId} editable={canEditOrders} embedded parte="ditte" compact />
          {!logisticaIntegrata && <details className="rounded-lg border px-3 py-2 text-sm"><summary className="cursor-pointer font-medium">{tr("Indirizzo e viaggio")}</summary><div className="mt-3"><CantiereLogistica orderId={orderId} showSiteEquipment={false} /></div></details>}
        </>}
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Commessa appena aperta: come si organizza il cantiere, in tre passi  */
/* ------------------------------------------------------------------ */

function GuidaCantiere({ puoFasi, puoSquadre, onFasi, onSquadra }: {
  puoFasi: boolean;
  puoSquadre: boolean;
  onFasi: () => void;
  onSquadra: () => void;
}) {
  const tr = useT();
  const passi = [
    { n: 1, titolo: tr("Dividi il lavoro in fasi"), testo: tr("Demolizioni, impianti, posa… da un modello o una alla volta, con le date.") },
    { n: 2, titolo: tr("In ogni fase, scegli chi la fa"), testo: tr("Una squadra, una persona o una ditta. Chi ha l'app si trova il cantiere sul telefono.") },
    { n: 3, titolo: tr("Lascia le istruzioni"), testo: tr("Note per tutti, per una squadra o per una persona: le leggono nell'app e sai chi le ha lette.") },
  ];
  return (
    <div className="rounded-2xl border border-orange-200 bg-orange-50/50 p-4">
      <p className="text-sm font-semibold text-slate-900">{tr("Come si organizza questo cantiere")}</p>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">
        {passi.map((p) => (
          <li key={p.n} className="flex gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-bold text-white">{p.n}</span>
            <span className="text-sm">
              <span className="block font-medium text-slate-900">{p.titolo}</span>
              <span className="block text-slate-600">{p.testo}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {puoFasi && (
          <Button size="sm" onClick={onFasi} className="bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white hover:from-orange-600 hover:to-amber-600">
            <ListPlus className="mr-1 h-4 w-4" />{tr("Scegli le fasi")}
          </Button>
        )}
        {puoSquadre && (
          <span className="text-sm text-slate-600">
            {tr("Lavoro semplice, senza fasi?")}{" "}
            <button type="button" onClick={onSquadra} className="font-medium text-orange-700 hover:underline">{tr("Assegna chi lavora a tutta la commessa")}</button>
          </span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Phase card                                                          */
/* ------------------------------------------------------------------ */

interface PhaseCardProps {
  phase: WorkPhase;
  orePiano?: PianoOreFase;
  orePianoIncompleto?: boolean;
  /** Sposta la fase su (-1) o giù (+1) nell'elenco della commessa. */
  onSposta?: (verso: -1 | 1) => void;
  primaFase?: boolean;
  ultimaFase?: boolean;
  /** Venduto, costo previsto e costo consuntivo della fase (economiaFasi). */
  economia?: EconomiaFase;
  /** Quanto valgono le voci della fase (quantità × costo), per la ditta senza previsto. */
  costoVoci?: number;
  /** Date previste e reali e ritardi della fase (cronoprogramma). */
  tempi?: FaseCrono;
  /** Oggi, «yyyy-MM-dd». */
  oggi: string;
  /** Atteso vs reale a oggi (RPC order_schedule_health), solo per fasi datate */
  health?: SchedulePhaseHealth;
  employees: ExecutorOption[];
  externalTeams: ExecutorOption[];
  materials: PhaseMaterial[];
  unassignedMaterials: PhaseMaterial[];
  allPhases: { id: string; name: string }[];
  orderId: string;
  orderCode?: string | null;
  onAssignMaterial: (itemId: string, phaseId: string | null) => void;
  onSplitMaterial: (
    itemId: string,
    parts: { phaseId: string | null; quantity: number }[],
    opts?: { onSuccess?: () => void; onError?: () => void }
  ) => void;
  onUpdatePhase: (patch: {
    name?: string;
    status?: PhaseStatus;
    start_date?: string | null;
    end_date?: string | null;
    /** Il giorno in cui la fase è finita davvero, correggibile a mano. */
    completata_il?: string | null;
    /** Il giorno in cui la fase è partita davvero, correggibile a mano. */
    iniziata_il?: string | null;
    percentuale?: number;
    importo_venduto?: number | null;
  }) => void | Promise<boolean>;
  onDeletePhase: () => void;
  onApriAssegnazione: () => void;
  onUpdateAssignment: (id: string, source: AssignmentSource, patch: AssignmentPatch) => Promise<unknown>;
  /** Nel popup della fase: la scheda scelta in alto; senza, tutto. */
  sezione?: SezioneFase;
  /** Nel popup della fase: aperta anche se non è in corso. */
  apertaSubito?: boolean;
  onDeleteAssignment: (id: string, source: AssignmentSource) => Promise<unknown>;
  /** Squadre che fanno questa fase. */
  squadreFase: SquadraInCommessa[];
  squadreGenerali: SquadraInCommessa[];
  onManageGeneral: () => void;
  /** Quante note per gli operai su questa fase. */
  noteFase: number;
  /** Mezzi e attrezzi di chi lavora su questa fase. */
  mezziFase: MezzoDellaPersona[];
  puoSquadre: boolean;
  fasiOpzioni: { id: string; name: string }[];
  /** Le sottofasi della fase: se ce ne sono, la percentuale ne deriva. */
  sottofasi: Sottofase[];
  azioniSottofasi: {
    onSegna: (id: string, fatta: boolean) => void;
    onAggiungi: (nome: string) => void;
    onRinomina: (id: string, nome: string) => void;
    onPianifica: (id: string, piano: PianoSottofase) => void;
    onPesa: (pesi: Array<{ id: string; peso: number }>) => void;
    onPianificaTutte: (passi: Array<{ id: string } & PianoSottofase>) => void;
    onRiordina: (ids: string[]) => void;
    onParallelo: (id: string, inParallelo: boolean) => void;
    onApri?: (id: string) => void;
    onElimina: (id: string) => void;
    calendario: CalendarioCantiere;
    voci: Map<string, VoceSottofase>;
    vediVenduto: boolean;
    vociSenzaSottofase: number;
    onSottofasiDalleVoci: () => void;
    onRisorse: (id: string, risorse: number | null) => void;
    fasiDopo: Array<{ id: string; name: string; start_date: string | null; end_date: string | null }>;
    onSpostaFasiDopo: (giorni: number, ids: string[]) => void;
  };
}

export type SezioneFase = "sottofasi" | "economia" | "chi" | "mezzi" | "note" | "materiali";
const SCHEDE_FASE: Array<[SezioneFase, string]> = [["sottofasi", "Sottofasi e date"], ["economia", "Economia"], ["chi", "Chi la fa"], ["mezzi", "Mezzi"], ["materiali", "Materiali"], ["note", "Note"]];

/** In cima al popup della fase: i numeri della fase, le schede e la fase prima e dopo. */
function NumeriFase({ economia, vedeVenduto, vedeCosti, vedeMargini, oreSenzaCosto = 0 }: {
  economia?: EconomiaFase;
  /** Ore registrate da persone senza costo orario: valgono 0 € e lo «Speso finora» è più basso del vero. */
  oreSenzaCosto?: number;
  vedeVenduto: boolean;
  vedeCosti: boolean;
  vedeMargini: boolean;
}) {
  const tr = useT();
  const sforato = !!economia && economia.costoPrevisto > 0 && economia.costoConsuntivo > economia.costoPrevisto;
  const numeri: Array<{ etichetta: string; valore: string; nota?: string; rosso?: boolean }> = [];
  if (vedeVenduto) numeri.push({ etichetta: tr("Venduto"), valore: economia?.venduto ? formatCurrency(economia.venduto) : "—", nota: tr("imponibile") });
  if (vedeCosti) {
    numeri.push({ etichetta: tr("Costo previsto"), valore: economia?.costoPrevisto ? formatCurrency(economia.costoPrevisto) : "—" });
    numeri.push({ etichetta: tr("Speso finora"), valore: economia?.costoConsuntivo ? formatCurrency(economia.costoConsuntivo) : "—", rosso: sforato, nota: sforato ? tr("oltre il previsto") : undefined });
  }
  if (vedeVenduto && vedeCosti && vedeMargini) numeri.push({ etichetta: tr("Margine previsto"), valore: economia?.marginePrevistoPct != null ? `${economia.marginePrevistoPct.toLocaleString(intlCampo())}%` : "—" });
  return (
    <div className="space-y-2 pr-8">
      <div className="flex flex-wrap items-start gap-2">
        {numeri.length > 0 && (
          <dl className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-4">
            {numeri.map((n) => (
              <div key={n.etichetta} className="rounded-md border bg-muted/30 px-2.5 py-1.5">
                <dt className="text-[11px] text-muted-foreground">{n.etichetta}</dt>
                <dd className={cn("text-sm font-semibold tabular-nums", n.rosso && "text-rose-700")}>{n.valore}</dd>
                {n.nota && <dd className={cn("text-[10px]", n.rosso ? "text-rose-700" : "text-muted-foreground")}>{n.nota}</dd>}
              </div>
            ))}
          </dl>
        )}
      </div>
      {vedeCosti && oreSenzaCosto > 0 && (
        <p role="status" className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">
          {tr("{ore} ore di persone senza costo orario: nello «Speso finora» valgono 0 €. Il costo orario si mette nella scheda della persona.", { ore: oreSenzaCosto.toLocaleString(intlCampo()) })}
        </p>
      )}
    </div>
  );
}

function PhaseCard({
  phase,
  orePiano,
  orePianoIncompleto = false,
  onSposta,
  primaFase,
  ultimaFase,
  economia,
  costoVoci = 0,
  tempi,
  oggi,
  health,
  employees,
  externalTeams,
  materials,
  unassignedMaterials,
  allPhases,
  orderId,
  orderCode,
  onAssignMaterial,
  onSplitMaterial,
  onUpdatePhase,
  onDeletePhase,
  onApriAssegnazione,
  onUpdateAssignment,
  onDeleteAssignment,
  squadreFase,
  squadreGenerali,
  onManageGeneral,
  noteFase,
  mezziFase,
  puoSquadre,
  fasiOpzioni,
  sottofasi,
  azioniSottofasi,
  apertaSubito = false,
  sezione,
}: PhaseCardProps) {
  const tr = useT();
  const { canEditOrders, canViewCosts, canViewOrderAmounts, canViewMargins, canViewMezzi } = usePermissions();
  const [eliminaAperto, setEliminaAperto] = useState(false);
  const [editingName, setEditingName] = useState(false);
  // Da telefono la fase aperta mostra le sottofasi; date, squadra e note a richiesta.
  const [dettagli, setDettagli] = useState(apertaSubito);
  const [nameDraft, setNameDraft] = useState(phase.name);
  const [progressOpen, setProgressOpen] = useState(false);
  const [progressDraft, setProgressDraft] = useState("");
  // Aperta di default solo se i lavori sono in corso: è la fase su cui si opera
  const [open, setOpen] = useState(() => apertaSubito || phase.status === "in_corso");
  const vedi = (parte: SezioneFase) => !sezione || sezione === parte;
  const [targetSection, setTargetSection] = useState<{ section: PlanningSection } | null>(null);
  const consumedTarget = useRef<typeof targetSection>(null);
  const datesRef = useRef<HTMLDivElement>(null);
  // Il campo della fine reale: ci si arriva anche dalla frase «finita il…».
  const fineRealeRef = useRef<HTMLInputElement>(null);
  const inizioRealeRef = useRef<HTMLInputElement>(null);
  const peopleRef = useRef<HTMLDivElement>(null);
  const materialsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !targetSection || consumedTarget.current === targetSection) return;
    const section = { dates: datesRef, people: peopleRef, materials: materialsRef }[targetSection.section].current;
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ behavior: "smooth", block: "center" });
    consumedTarget.current = targetSection;
  }, [open, targetSection]);
  const isMobile = useIsMobile();
  const compatta = isMobile && !dettagli;

  const meta = statusMeta(phase.status);

  // Materiali scoperti (né in magazzino né già ordinati) → candidati all'OdA
  const missingMaterials = useMemo(
    () => materials.filter((m) => m.readiness === "da_ordinare"),
    [materials]
  );
  // "Pronti" = coperti da giacenza o da un OdA
  const prontiCount = materials.length - missingMaterials.length;
  const planningIssues = phasePlanningIssues(phase, squadreFase.length > 0 || squadreGenerali.length > 0, missingMaterials.length);
  const etichettaAvviso = (issue: { section: PlanningSection; label: string }) => issue.section === "materials"
    ? tr(missingMaterials.length === 1 ? "{n} materiale da ordinare" : "{n} materiali da ordinare", { n: missingMaterials.length })
    : tr(issue.label);
  const avvisi = apertaSubito ? planningIssues.filter((issue) => sezione === "sottofasi" && issue.section === "dates") : planningIssues;

  // Avviso: fase non completata in partenza entro 7 giorni con materiali da ordinare
  const startWarning = useMemo(() => {
    if (phase.status === "completata" || missingMaterials.length === 0 || !phase.start_date) {
      return null;
    }
    const start = parseISO(phase.start_date);
    if (!isValid(start)) return null;
    const days = differenceInCalendarDays(start, new Date());
    return days >= 0 && days <= 7 ? format(start, "dd/MM") : null;
  }, [phase.status, phase.start_date, missingMaterials.length]);

  // Date previste formattate per il riepilogo compatto (visibili a fase chiusa)
  const plannedDates = useMemo(() => {
    const fmt = (iso: string | null) => {
      if (!iso) return null;
      const d = parseISO(iso);
      return isValid(d) ? format(d, "dd/MM") : null;
    };
    return { start: fmt(phase.start_date), end: fmt(phase.end_date) };
  }, [phase.start_date, phase.end_date]);

  // Chi la fa: squadre della fase, poi persone e ditte (le righe dei costi).
  const chiLaFa = useMemo(() => {
    const out: { chiave: string; nome: string; colore: string | null }[] = squadreFase.map((q) => ({
      chiave: `s-${q.squadra_id}`, nome: q.nome, colore: q.colore ?? "#94A3B8",
    }));
    for (const a of phase.assignments) {
      const nome = assignmentName(a, employees, externalTeams);
      out.push({ chiave: `${a.source}-${a.id}`, nome: `${nome}${a.executor_inactive ? ` ${tr("(storico)")}` : ""}`, colore: null });
    }
    return out;
  }, [squadreFase, phase.assignments, employees, externalTeams, tr]);

  const commitName = () => {
    const name = nameDraft.trim();
    setEditingName(false);
    if (name && name !== phase.name) {
      onUpdatePhase({ name });
    } else {
      setNameDraft(phase.name);
    }
  };

  const campoNome = (classe: string) => (
    <Input
      autoFocus
      value={nameDraft}
      aria-label={tr("Nome della fase {fase}", { fase: phase.name })}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setNameDraft(e.target.value)}
      onBlur={commitName}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commitName();
        } else if (e.key === "Escape") {
          setNameDraft(phase.name);
          setEditingName(false);
        }
      }}
      className={classe}
    />
  );
  const tendinaStato = (classe: string) => (
    <Select value={phase.status} disabled={derivata} onValueChange={(v) => onUpdatePhase({ status: v as PhaseStatus })}>
      <SelectTrigger className={classe} aria-label={tr("Stato di {fase}", { fase: phase.name })}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUS_OPTIONS.map((s) => (
          <SelectItem key={s.value} value={s.value}>
            {tr(s.label)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const menuFase = (classe: string) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={classe} aria-label={tr("Altre azioni per {fase}", { fase: phase.name })}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => { setNameDraft(phase.name); setEditingName(true); }}>
          <Pencil className="mr-2 h-4 w-4" />{tr("Rinomina")}
        </DropdownMenuItem>
        {onSposta && (
          <>
            <DropdownMenuItem disabled={primaFase} onSelect={() => onSposta(-1)}>
              <ArrowUp className="mr-2 h-4 w-4" />{tr("Sposta su")}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={ultimaFase} onSelect={() => onSposta(1)}>
              <ArrowDown className="mr-2 h-4 w-4" />{tr("Sposta giù")}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-rose-600 focus:text-rose-700" onSelect={() => setEliminaAperto(true)}>
          <Trash2 className="mr-2 h-4 w-4" />{tr("Elimina fase")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const actualPct = phase.status === "completata" ? 100 : phase.percentuale;
  // Con le sottofasi la percentuale e lo stato li calcola il database: a mano
  // verrebbero riscritti alla prossima spunta.
  const derivata = faseHaSottofasi(sottofasi);
  const pctInRitardo = !!health && Number(health.delta_pct) < 0 && phase.status !== "completata";

  return (
    <Card
      className={cn(
        // Accento colorato a sinistra: stato della fase visibile anche da chiusa
        apertaSubito ? "overflow-hidden border-slate-200 shadow-none" : "border-muted border-l-2 shadow-none",
        !apertaSubito && (phase.status === "completata"
          ? "border-l-emerald-400"
          : phase.status === "in_corso"
            ? "border-l-amber-400"
            : "border-l-slate-200"),
      )}
    >
      {apertaSubito && sezione === "sottofasi" && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-3 py-2">
          <span className="text-sm font-semibold">{tr("Avanzamento")}</span>
          <div className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-slate-200">
            <div className={cn("h-full rounded-full", actualPct === 100 ? "bg-emerald-500" : "bg-blue-600")} style={{ width: `${actualPct}%` }} />
          </div>
          {canEditOrders && !derivata
            ? <Button type="button" variant="ghost" size="sm" className="h-8 font-semibold tabular-nums"
                aria-label={tr("Avanzamento {fase}: {pct}%", { fase: phase.name, pct: actualPct })} onClick={() => { setProgressDraft(String(actualPct)); setProgressOpen(true); }}>{actualPct}%</Button>
            : <span className="text-xs font-semibold tabular-nums">{actualPct}%</span>}
          {canEditOrders ? <>
            {editingName ? campoNome("h-8 min-w-36 max-w-56") : tendinaStato("h-8 w-[9.5rem]")}
            {menuFase("h-8 w-8 text-muted-foreground")}
          </> : <Badge variant="outline" className={meta.badge}>{tr(meta.label)}</Badge>}
        </div>
      )}
      {!apertaSubito && isMobile && (
        // Telefono (06/10/2026): la fase è una riga — pallino, nome, date e chi
        // la fa; a destra avanzamento e ritardo. Stato e menu solo da aperta.
        <div>
<div className="flex items-center pr-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`phase-body-${phase.id}`}
            onClick={() => setOpen((o) => (apertaSubito ? true : !o))}
            className="tap-compact flex min-h-[52px] min-w-0 flex-1 items-center gap-2 py-2.5 pl-2.5 pr-1 text-left active:bg-muted"
          >
            <ChevronRight aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold leading-tight">{phase.name}</span>
              <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted-foreground tabular-nums">
                {plannedDates.start && plannedDates.end
                  ? `${plannedDates.start}–${plannedDates.end}`
                  : plannedDates.start ? tr("dal {data}", { data: plannedDates.start }) : plannedDates.end ? tr("entro {data}", { data: plannedDates.end }) : tr("senza date")}
                {" · "}
                {chiLaFa.length === 0
                  ? squadreGenerali.length > 0 ? tr("Squadra della commessa") : <span className={phase.status !== "completata" ? "text-amber-700" : undefined}>{tr("nessuno")}</span>
                  : chiLaFa.length === 1 ? chiLaFa[0].nome : `${chiLaFa[0].nome} +${chiLaFa.length - 1}`}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className={cn("block text-[13px] font-semibold leading-tight tabular-nums", pctInRitardo ? "text-rose-600" : "text-slate-900")}>{actualPct}%</span>
              <span aria-hidden="true" className="mt-1 block h-1 w-11 overflow-hidden rounded-full bg-muted">
                <span className={cn("block h-full rounded-full", actualPct >= 100 ? "bg-emerald-500" : "bg-blue-600")} style={{ width: `${actualPct}%` }} />
              </span>
              {(() => {
                const r = tempi ? ritardoBreve(tempi, oggi) : null;
                return r ? <span className={cn("mt-0.5 block text-[11px] font-medium leading-tight", r.tono === "rosso" ? "text-rose-600" : "text-amber-700")}>{r.testo}</span> : null;
              })()}
            </span>
          </button>
          {canEditOrders && menuFase("tap-compact h-9 w-9 shrink-0 text-muted-foreground")}
          </div>
          {open && canEditOrders && (dettagli || editingName) && (
            <div className="flex items-center gap-2 px-3 pb-1">
              {editingName ? campoNome("h-9 min-w-0 flex-1") : tendinaStato("tap-compact h-9 min-w-0 flex-1")}
            </div>
          )}
        </div>
      )}
      {!apertaSubito && !isMobile && <CardHeader className={cn("gap-2 p-3", open ? "sm:p-4" : "sm:px-3 sm:py-2.5")}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Zona cliccabile: apre/chiude la fase (accordion fatto a mano:
              i controlli interattivi restano fuori, a destra) */}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={tr("Dettagli {fase}", { fase: phase.name })} aria-expanded={open} aria-controls={`phase-body-${phase.id}`} onClick={() => setOpen(o => !o)}>
            <motion.span
              animate={{ rotate: open ? 0 : -90 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="flex shrink-0 text-muted-foreground"
            >
              <ChevronDown className="h-4 w-4" />
            </motion.span>
            </Button>

            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                meta.dot,
                phase.status === "in_corso" && "animate-pulse",
              )}
            />

            {editingName ? (
              campoNome("h-8 max-w-xs")
            ) : (
              <button type="button" className="min-w-0 break-words text-left font-semibold hover:underline" aria-expanded={open} aria-controls={`phase-body-${phase.id}`} onClick={() => setOpen(o => !o)}>{phase.name}</button>
            )}

            {/* Aperta, lo stato si legge (e si cambia) nella tendina a destra */}
            {!(open && canEditOrders) && (
              <Badge variant="outline" className={`gap-1 ${meta.badge}`}>
                {tr(meta.label)}
              </Badge>
            )}

            {/* Avanzamento reale dichiarato dai rapportini + atteso a oggi:
                barra piccola sempre visibile, "atteso X%" rosso se in ritardo */}
            {(open || phase.status !== "completata") && (() => {
              const inRitardo = pctInRitardo;
              return (
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                    <span
                      className={cn(
                        "block h-full rounded-full transition-all",
                        inRitardo ? "bg-rose-500" : "bg-emerald-500",
                      )}
                      style={{ width: `${Math.min(100, Math.max(0, actualPct))}%` }}
                    />
                  </span>
                  {/* Correzione dall'ufficio: click sulla % → input. Serve
                      quando un rapportino approvato ha dichiarato una %
                      sbagliata (prima non c'era rimedio se non SQL). */}
                  <button
                    type="button"
                    disabled={!canEditOrders || derivata}
                    aria-label={tr("Avanzamento {fase}: {pct}%", { fase: phase.name, pct: actualPct })}
                    className="rounded px-0.5 text-[11px] tabular-nums text-muted-foreground underline-offset-2 hover:underline"
                    title={derivata ? tr("Si calcola dalle sottofasi") : tr("Correggi l'avanzamento della fase")}
                    onClick={(e) => {
                      e.stopPropagation();
                      setProgressDraft(String(actualPct));
                      setProgressOpen(true);
                    }}
                  >
                    {actualPct}%
                  </button>
                  {inRitardo && (
                    <span className="text-[11px] font-medium text-rose-600">
                      {tr("atteso {pct}%", { pct: Math.round(Number(health.expected_pct)) })}
                    </span>
                  )}
                </span>
              );
            })()}

            {/* Riepilogo leggibile a fase chiusa: quando e chi la fa. Aperta non
                serve: date, persone, note e materiali sono subito sotto. */}
            {!open && <div className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <CalendarDays className="h-3 w-3" aria-hidden="true" />
                {plannedDates.start || plannedDates.end
                  ? (plannedDates.start && plannedDates.end ? tr("dal {inizio} al {fine}", { inizio: plannedDates.start, fine: plannedDates.end }) : plannedDates.start ? tr("dal {data}", { data: plannedDates.start }) : tr("al {data}", { data: plannedDates.end ?? "" }))
                  : tr("senza date")}
              </span>
              <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
                <UsersRound className="h-3 w-3" aria-hidden="true" />
                {chiLaFa.length === 0
                  ? squadreGenerali.length > 0 ? <span title={squadreGenerali.map(s => s.nome).join(", ")}>{tr("Squadra della commessa · nel periodo assegnato")}</span> : <span className={phase.status !== "completata" ? "text-amber-700" : undefined}>{tr("nessuno la fa ancora")}</span>
                  : chiLaFa.map((c, i) => (
                    <span key={c.chiave} className="inline-flex items-center gap-1 text-slate-700">
                      {i > 0 && <span className="text-muted-foreground">·</span>}
                      {c.colore && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.colore }} aria-hidden="true" />}
                      {c.nome}
                    </span>
                  ))}
                {chiLaFa.length > 0 && squadreGenerali.length > 0 && <span className="text-muted-foreground" title={squadreGenerali.map(s => s.nome).join(", ")}>· {tr("anche squadra della commessa")}</span>}
              </span>
              {noteFase > 0 && (
                <span className="inline-flex items-center gap-1"><MessageSquare className="h-3 w-3" aria-hidden="true" />{noteFase === 1 ? tr("1 nota") : tr("{n} note", { n: noteFase })}</span>
              )}
              {materials.length > 0 && <span>{materials.length === 1 ? tr("1 materiale") : tr("{n} materiali", { n: materials.length })}</span>}
              {/* Il ritardo detto con i giorni: «62 giorni di ritardo», «finita con 6 giorni di ritardo» */}
              {(() => {
                const t = tempi ? testoTempi(tempi, oggi) : null;
                return t?.breve
                  ? <span className={t.tono === "rosso" ? "text-rose-600" : "text-amber-700"}>{t.breve}</span>
                  : null;
              })()}
              {canViewCosts && economia && costoSforato(economia) && (
                <span className="text-rose-600 max-sm:hidden">{tr("costo oltre il previsto")}</span>
              )}
            </div>}
          </div>

          {/* Controlli a destra: fuori dalla zona cliccabile */}
          {canEditOrders && <div
            className="flex flex-wrap items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {open && tendinaStato("h-8 w-[140px]")}

            {menuFase("h-8 w-8 text-muted-foreground")}

            <AlertDialog open={eliminaAperto} onOpenChange={setEliminaAperto}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("Eliminare la fase?")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {tr("Eliminare la fase «{fase}»? Persone, ditte e materiali restano nella commessa, senza fase. Con la fase se ne vanno anche le sue sottofasi, le voci previste (e con loro il previsto della ditta calcolato dalle voci), la validazione dei materiali, le squadre e le note.", { fase: phase.name })}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction className="bg-rose-600 hover:bg-rose-700" onClick={onDeletePhase}>
                    {tr("Elimina")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>}
        </div>
      </CardHeader>}

      {/* La scheda nel popup ha una testata compatta, come quella mobile. */}
      {(isMobile || apertaSubito) && (
        <AlertDialog open={eliminaAperto} onOpenChange={setEliminaAperto}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{tr("Eliminare «{fase}»?", { fase: phase.name })}</AlertDialogTitle>
              <AlertDialogDescription>
                {tr("Persone, ditte e materiali restano nella commessa, senza fase; le squadre e le note di questa fase se ne vanno con lei.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
              <AlertDialogAction className="bg-rose-600 hover:bg-rose-700" onClick={onDeletePhase}>
                {tr("Elimina")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {avvisi.length > 0 && <div className="flex flex-wrap items-center gap-1 px-3 pb-2 sm:px-4" aria-label={tr("Da organizzare: {fase}", { fase: phase.name })}>
        {avvisi.map(issue => <Button key={issue.section} variant="ghost" size="sm" className="h-auto min-h-8 whitespace-normal px-2 text-xs text-amber-800 hover:bg-amber-50" aria-label={`${etichettaAvviso(issue)}: ${phase.name}`} onClick={() => { setOpen(true); setDettagli(true); setTargetSection({section: issue.section}); }}>{isMobile && issue.section === "people" ? tr("+ Assegna chi la fa") : <><AlertTriangle className="mr-1 h-3 w-3 shrink-0" aria-hidden="true" />{etichettaAvviso(issue)}</>}</Button>)}
      </div>}

      {/* Corpo collassabile: esecutori + materiali */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <CardContent id={`phase-body-${phase.id}`} className={cn("px-3", apertaSubito ? "space-y-3 py-3" : isMobile ? "space-y-3 pb-3 pt-2" : "space-y-4 pb-4 pt-0 sm:px-4")}>
              {phase.notes && !compatta && (!apertaSubito || sezione === "sottofasi") && <details className="text-sm text-muted-foreground">
                <summary className="cursor-pointer">{tr("Descrizione")}</summary>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed">{phase.notes}</p>
              </details>}
              {vedi("sottofasi") && <>
              {/* ── Quando ── */}
              {!compatta && <div ref={datesRef} tabIndex={-1} aria-label={tr("Date di {fase}", { fase: phase.name })} className="flex flex-wrap items-center gap-2 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                <span className="w-24 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground max-sm:hidden">
                  {tr("Date fase")}
                </span>
                <label className="flex items-center gap-1 text-xs text-muted-foreground max-sm:min-w-0 max-sm:flex-1">
                  <span className="max-sm:hidden">{tr("dal")}</span>
                  <Input
                    type="date"
                    disabled={!canEditOrders}
                    key={`${phase.id}-start-${phase.start_date ?? ""}`}
                    defaultValue={phase.start_date ?? ""}
                    onChange={(e) => {
                      const value = e.target.value || null;
                      if (!validWorkDates(value, phase.end_date)) { toast.error(tr("Controlla le date: devono essere valide e la fine non può precedere l'inizio.")); e.target.value = phase.start_date ?? ""; return; }
                      onUpdatePhase({ start_date: value });
                    }}
                    className="h-8 w-auto text-xs max-sm:h-9 max-sm:w-full max-sm:min-w-0 max-sm:px-2"
                    aria-label={tr("Data inizio prevista")}
                  />
                </label>
                <span aria-hidden="true" className="text-xs text-muted-foreground sm:hidden">→</span>
                <label className="flex items-center gap-1 text-xs text-muted-foreground max-sm:min-w-0 max-sm:flex-1">
                  <span className="max-sm:hidden">{tr("al")}</span>
                  <Input
                    type="date"
                    disabled={!canEditOrders}
                    key={`${phase.id}-end-${phase.end_date ?? ""}`}
                    defaultValue={phase.end_date ?? ""}
                    onChange={(e) => {
                      const value = e.target.value || null;
                      if (!validWorkDates(phase.start_date, value)) { toast.error(tr("Controlla le date: devono essere valide e la fine non può precedere l'inizio.")); e.target.value = phase.end_date ?? ""; return; }
                      onUpdatePhase({ end_date: value });
                    }}
                    className="h-8 w-auto text-xs max-sm:h-9 max-sm:w-full max-sm:min-w-0 max-sm:px-2"
                    aria-label={tr("Data fine prevista")}
                  />
                </label>
                {/* Partita e finita davvero: segnata oggi ma fatta venerdì, i giorni si correggono qui.
                    Senza, l'inizio lo deduce il primo rapportino e la fine il giorno della chiusura. */}
                <span className="w-24 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground max-sm:basis-full max-sm:w-auto sm:ml-1 sm:border-l sm:pl-3">
                  {tr("Date reali")}
                </span>
                <label className="flex items-center gap-1 text-xs text-muted-foreground max-sm:min-w-0 max-sm:flex-1">
                  <span>{tr("iniziata il")}</span>
                  <Input
                    type="date"
                    ref={inizioRealeRef}
                    disabled={!canEditOrders}
                    max={oggi}
                    key={`${phase.id}-begun-${phase.iniziata_il ?? ""}`}
                    defaultValue={phase.iniziata_il ?? ""}
                    onChange={(e) => {
                      const value = e.target.value || null;
                      if (value && (value > oggi || (phase.completata_il && value > phase.completata_il))) {
                        toast.error(tr("L'inizio reale non può essere nel futuro né dopo la fine reale."));
                        e.target.value = phase.iniziata_il ?? "";
                        return;
                      }
                      onUpdatePhase({ iniziata_il: value });
                    }}
                    className="h-8 w-auto text-xs max-sm:h-9 max-sm:w-full max-sm:min-w-0 max-sm:px-2"
                    aria-label={tr("Giorno in cui {fase} è iniziata davvero", { fase: phase.name })}
                    title={tr("Vuoto: lo deduce il primo rapportino sulla fase.")}
                  />
                </label>
                {phase.status === "completata" && <label className="flex items-center gap-1 text-xs text-muted-foreground max-sm:min-w-0 max-sm:flex-1">
                  <span>{tr("finita il")}</span>
                  <Input
                    type="date"
                    ref={fineRealeRef}
                    disabled={!canEditOrders}
                    max={oggi}
                    key={`${phase.id}-done-${phase.completata_il ?? ""}`}
                    defaultValue={phase.completata_il ?? ""}
                    onChange={(e) => {
                      const value = e.target.value || null;
                      if (value && (value > oggi || (phase.iniziata_il && value < phase.iniziata_il) || (phase.start_date && value < phase.start_date))) {
                        toast.error(tr("La fine reale non può essere nel futuro né precedere l'inizio della fase."));
                        e.target.value = phase.completata_il ?? "";
                        return;
                      }
                      onUpdatePhase({ completata_il: value });
                    }}
                    className="h-8 w-auto text-xs max-sm:h-9 max-sm:w-full max-sm:min-w-0 max-sm:px-2"
                    aria-label={tr("Giorno in cui {fase} è finita davvero", { fase: phase.name })}
                  />
                </label>}
                {/* Di lato alle date: previsti contro reali, fine vera e ritardo */}
                {tempi && <TempiFase
                  fase={tempi}
                  oggi={oggi}
                  className="max-sm:basis-full sm:ml-1 sm:border-l sm:pl-3"
                  onCorreggi={canEditOrders ? () => {
                    const campo = fineRealeRef.current ?? inizioRealeRef.current;
                    campo?.focus();
                    // Chrome e Safari aprono il calendario; altrove resta il fuoco.
                    (campo as HTMLInputElement & { showPicker?: () => void })?.showPicker?.();
                  } : undefined}
                />}
                {squadreFase.length > 0 && (
                  <span className="text-[11px] text-muted-foreground max-sm:hidden">{tr("Le squadre della fase seguono queste date.")}</span>
                )}
              </div>}

              {/* ── Sottofasi: i passi che decidono l'avanzamento ── */}
              <SottofasiFase
                nomeFase={phase.name}
                sottofasi={sottofasi}
                dateFase={{ start_date: phase.start_date, end_date: phase.end_date }}
                // Una fase già avviata (o chiusa) che si divide in sottofasi riparte da quelle fatte: si avvisa.
                avviata={phase.status !== "da_iniziare" || phase.percentuale > 0 ? { percentuale: actualPct, chiusa: phase.status === "completata" } : null}
                puoModificare={canEditOrders}
                puoSegnare={canEditOrders}
                {...azioniSottofasi}
              />

              </>}{vedi("economia") && (!isMobile || apertaSubito) && <>
              <HrOreFase name={phase.name} assignments={phase.assignments} plan={orePiano} incompletePlan={orePianoIncompleto} />
              {/* ── Economia: venduto, costo previsto, consuntivo, margine ── */}
              {economia && (
                <EconomiaFaseRiga
                  economia={economia}
                  nomeFase={phase.name}
                  completata={phase.status === "completata"}
                  vedeVenduto={canViewOrderAmounts}
                  vedeCosti={canViewCosts}
                  vedeMargini={canViewMargins}
                  onSalvaVenduto={canEditOrders && canViewOrderAmounts ? (importo) => onUpdatePhase({ importo_venduto: importo }) : undefined}
                />
              )}

              </>}{vedi("chi") && !compatta && <>
              {/* ── Chi la fa: squadre, poi persone e ditte ── */}
              <div ref={peopleRef} tabIndex={-1} aria-label={tr("Assegnazioni di {fase}", { fase: phase.name })} className="flex flex-wrap items-start gap-2 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                {sezione !== "chi" && <span className="w-24 shrink-0 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground max-sm:hidden">
                  {tr("Chi la fa")}
                </span>}
                <div className="min-w-0 flex-1 space-y-2">
                  {sezione === "chi" && !chiLaFa.length && !squadreGenerali.length && <p className="text-sm text-muted-foreground">{tr("Nessuna persona, squadra o ditta assegnata.")}</p>}
                  {squadreGenerali.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-slate-50 px-2.5 py-2 text-xs"><span>{tr("Squadra della commessa:")} <strong>{squadreGenerali.map(s => s.nome).join(", ")}</strong> · {tr("nel periodo assegnato")}</span><Button variant="ghost" size="sm" className="h-7 px-2 text-xs" aria-label={tr("Vedi squadra generale per {fase}", { fase: phase.name })} onClick={onManageGeneral}>{tr("Vedi assegnazione generale")}</Button></div>}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <SquadreFase orderId={orderId} fase={{ id: phase.id, name: phase.name }} modificabile={puoSquadre} mostraAggiungi={false} />
                    {(canEditOrders || puoSquadre) && sezione !== "chi" && (
                      <Button variant="outline" size="sm" className={cn("tap-compact h-8 rounded-full px-3", AZIONE_TENUE.persona)}
                        aria-label={tr("Assegna a {fase}", { fase: phase.name })} onClick={onApriAssegnazione}>
                        <Plus className="mr-1 h-4 w-4" /> {tr("Assegna")}
                      </Button>
                    )}
                  </div>
                  {phase.assignments.length > 0 && (
                    <ElencoAssegnazioni>
                      {phase.assignments.map((a) => (
                        <AssignmentRow
                          key={`${a.source}-${a.id}`}
                          assignment={a}
                          employees={employees}
                          externalTeams={externalTeams}
                          phases={allPhases}
                          onUpdate={(patch) => onUpdateAssignment(a.id, a.source, patch)}
                          onDelete={() => onDeleteAssignment(a.id, a.source)}
                          // Solo con una ditta sola: con due, chi fa cosa lo decide chi scrive.
                          previstoVoci={phase.assignments.filter((x) => x.executor_type !== "interno").length === 1 ? costoVoci : 0}
                        />
                      ))}
                    </ElencoAssegnazioni>
                  )}
                </div>
              </div>

              </>}{vedi("mezzi") && (!isMobile || apertaSubito) && <>
              {/* ── Mezzi e attrezzi di chi fa la fase ── */}
              {(mezziFase.length > 0 || canEditOrders || canViewMezzi) && (
                <div className="flex flex-wrap items-start gap-2">
                  <span className="w-24 shrink-0 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground max-sm:hidden">
                    {tr("Mezzi")}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                    <MezziFaseCantiere orderId={orderId} faseId={phase.id} />
                    {mezziFase.map((m) => (
                      <span key={m.id} className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs", AZIONE_TENUE.mezzo)}>
                        <b className="font-semibold">{m.nome}</b>
                        <span className="opacity-80">· {m.persona}{m.a_bordo.length > 0 ? `, ${tr("con {persone}", { persone: m.a_bordo.join(", ") })}` : ""}{m.altrove ? ` · ${tr("risulta su {luogo}", { luogo: m.altrove })}` : ` · ${tr("al seguito della persona")}`}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              </>}{vedi("note") && !compatta && <>
              {/* ── Note per gli operai di questa fase ── */}
              <div className="flex flex-wrap items-start gap-2">
                <span className="w-24 shrink-0 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground max-sm:hidden">
                  {tr("Note")}
                </span>
                <div className="min-w-0 flex-1">
                  <NoteCantiere orderId={orderId} phaseId={phase.id} fasi={fasiOpzioni} modificabile={puoSquadre} compatta />
                  <AggiornamentiFaseCampo orderId={orderId} phaseId={phase.id} />
                </div>
              </div>

              </>}{vedi("materiali") && !compatta && (!isMobile || apertaSubito || planningIssues.some((i) => i.section === "materials")) && <>
              {/* ── Materiali della fase (order_items.phase_id) ── */}
              {(sezione === "materiali" || canEditOrders || materials.length > 0 || unassignedMaterials.length > 0) && (
                <div ref={materialsRef} tabIndex={-1} aria-label={tr("Materiali di {fase}", { fase: phase.name })} className="flex flex-wrap items-start gap-2 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                  {sezione !== "materiali" && <span className="w-24 shrink-0 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground max-sm:hidden">
                    {tr("Materiali")}
                  </span>}
                  <div className="min-w-0 flex-1 space-y-2">
                  {sezione === "materiali" && materials.length === 0 && <p className="text-sm text-muted-foreground">{tr("Nessun materiale collegato alla fase.")}</p>}
                  {materials.length > 0 && <div className="divide-y rounded-lg border">
                  {materials.map((m) => (
                    <div key={m.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1.5">
                      <span className="min-w-[9rem] flex-1 break-words text-sm max-sm:text-[13px]">
                        {m.name}{" "}
                        <span className="text-xs text-muted-foreground">(x{m.quantity})</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {m.readiness === "magazzino" ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-emerald-300 bg-emerald-50 text-emerald-700"
                          >
                            <Check className="h-3 w-3" />
                            {tr("In magazzino")}
                          </Badge>
                        ) : m.readiness === "ordinato" ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-blue-300 bg-blue-50 text-blue-700"
                          >
                            <Truck className="h-3 w-3" />
                            {`OdA ${m.odaNumber ?? ""}`.trim()}
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="gap-1 border-amber-300 bg-amber-50 text-amber-700"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            {tr("Da ordinare")}
                          </Badge>
                        )}
                        {/* Dividi su più fasi: solo con quantità > 1 e non ancora coperto
                            da un OdA — una volta ordinato, la ripartizione è vincolata
                            all'ordine di acquisto e non si può più spezzare. */}
                        {canEditOrders && m.quantity > 1 && m.readiness !== "ordinato" && (
                          <SplitMaterialDialog
                            material={m}
                            phases={allPhases}
                            currentPhaseId={phase.id}
                            onSplit={(parts, opts) => onSplitMaterial(m.id, parts, opts)}
                          />
                        )}
                        {canEditOrders && <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-muted-foreground hover:text-rose-600"
                          onClick={() => onAssignMaterial(m.id, null)}
                          aria-label={tr("Togli dalla fase")}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>}
                      </div>
                    </div>
                  ))}
                  </div>}

                  <div className="flex flex-wrap items-center gap-2">
                    {canEditOrders && <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" size="sm" className="tap-compact h-8">
                          <Plus className="mr-1 h-4 w-4" />
                          <span className="max-sm:hidden">{tr("Collega materiale esistente")}</span>
                          <span className="sm:hidden">{tr("Materiale")}</span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-72 p-1">
                        {unassignedMaterials.length === 0 ? (
                          <p className="p-2 text-xs text-muted-foreground">
                            {tr("Nessun materiale da collegare. Puoi crearne uno con «Nuovo materiale».")}
                          </p>
                        ) : (
                          unassignedMaterials.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              className="w-full rounded-sm px-2 py-1.5 text-left text-[13px] hover:bg-accent"
                              onClick={() => onAssignMaterial(m.id, phase.id)}
                            >
                              {m.name} <span className="text-muted-foreground">x{m.quantity}</span>
                            </button>
                          ))
                        )}
                      </PopoverContent>
                    </Popover>}

                    {canEditOrders && <NewPhaseMaterial orderId={orderId} phaseId={phase.id} phaseName={phase.name} />}
                    {canEditOrders && missingMaterials.length > 0 && (
                      <CreatePurchaseOrderButton
                        orderId={orderId}
                        orderCode={orderCode}
                        items={missingMaterials.map((m) => ({
                          id: m.id,
                          name: m.name,
                          quantity: m.quantity,
                          purchase_price: m.purchase_price ?? undefined,
                          supplier_id: m.supplier_id ?? undefined,
                          vat_rate: m.vat_rate ?? undefined,
                        }))}
                      />
                    )}
                    {materials.length > 0 && (
                      <span
                        className={cn(
                          "text-xs font-medium tabular-nums max-sm:hidden",
                          prontiCount === materials.length ? "text-emerald-600" : "text-amber-600"
                        )}
                      >
                        {tr("{pronti}/{totale} coperti da giacenza o OdA", { pronti: prontiCount, totale: materials.length })}
                      </span>
                    )}
                  </div>

                  {startWarning && (
                    <p className="flex items-center gap-1 text-xs text-amber-600">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {tr("Fase in partenza il {data}: {n} materiali da ordinare", { data: startWarning, n: missingMaterials.length })}
                    </p>
                  )}
                  </div>
                </div>
              )}
              </>}
              {!apertaSubito && isMobile && canEditOrders && <button type="button" aria-expanded={dettagli} onClick={() => setDettagli((d) => !d)} className="tap-compact min-h-9 text-xs font-medium text-primary">{dettagli ? tr("Nascondi i dettagli") : tr("Stato, date, squadra e note")}</button>}
            </CardContent>
          </motion.div>
        )}
      </AnimatePresence>
      <Dialog open={progressOpen} onOpenChange={setProgressOpen}>
        <DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{tr("Rettifica avanzamento")}</DialogTitle><DialogDescription>{tr("{fase}. Correzione manuale dell'ufficio; non modifica i rapportini già registrati.", { fase: phase.name })}</DialogDescription></DialogHeader>
          <Label htmlFor={`progress-${phase.id}`}>{tr("Avanzamento %")}</Label>
          <Input id={`progress-${phase.id}`} type="number" min="0" max="100" step="1" value={progressDraft} onChange={e => setProgressDraft(e.target.value)} />
          <DialogFooter><Button variant="outline" onClick={() => setProgressOpen(false)}>{tr("Annulla")}</Button><Button disabled={!canEditOrders || !progressDraft.trim() || parseWorkAmount(progressDraft) === null || Number(progressDraft) > 100} onClick={() => {
            const value = Math.round(parseWorkAmount(progressDraft)!);
            onUpdatePhase({ percentuale: value, status: value >= 100 ? "completata" : value > 0 ? "in_corso" : "da_iniziare" });
            setProgressOpen(false);
          }}>{tr("Salva avanzamento")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Manodopera senza fase. NON e' un residuo legacy: in produzione e'   */
/* l'88% delle assegnazioni (lavori brevi, subappalti a corpo). Quando */
/* la commessa non ha fasi, questo gruppo E' la manodopera e si        */
/* presenta come tale; l'etichetta "Senza fase" compare solo quando    */
/* esistono anche fasi, per distinguere.                               */
/* ------------------------------------------------------------------ */

interface UnassignedCardProps {
  /** True se la commessa ha almeno una fase: cambia solo l'intestazione. */
  hasPhases: boolean;
  assignments: PhaseAssignment[];
  employees: ExecutorOption[];
  externalTeams: ExecutorOption[];
  phases: { id: string; name: string }[];
  onUpdateAssignment: (id: string, source: AssignmentSource, patch: AssignmentPatch) => Promise<unknown>;
  onDeleteAssignment: (id: string, source: AssignmentSource) => Promise<unknown>;
}

function UnassignedCard({
  hasPhases,
  assignments,
  employees,
  externalTeams,
  phases,
  onUpdateAssignment,
  onDeleteAssignment,
}: UnassignedCardProps) {
  const tr = useT();
  const { canViewCosts } = usePermissions();
  const subtotals = useMemo(() => {
    return assignments.reduce(
      (acc, a) => {
        acc.prev += Number(a.cost_preventivo) || 0;
        acc.cons += Number(a.cost_consuntivo) || 0;
        return acc;
      },
      { prev: 0, cons: 0 }
    );
  }, [assignments]);

  return (
    <Card className="border-dashed bg-muted/30">
      <CardHeader className="gap-3 p-3 sm:p-6 sm:pb-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-muted-foreground">
              {hasPhases ? tr("Assegnazioni all'intera commessa") : tr("Squadra della commessa")}
            </span>
            {hasPhases && (
              <Badge variant="outline" className="border-slate-300 bg-slate-100 text-slate-700">
                {tr("Senza fase")}
              </Badge>
            )}
          </div>
          {canViewCosts && <span className="text-xs text-muted-foreground tabular-nums max-sm:hidden">
            {tr("Costo previsto {previsto} · consuntivo {consuntivo}", { previsto: eur.format(subtotals.prev), consuntivo: eur.format(subtotals.cons) })}
          </span>}
        </div>
        <p className="text-xs text-muted-foreground max-sm:hidden">{hasPhases ? tr("Assegnazioni generali, non legate a una singola fase. Modifica una riga per collegarla a una lavorazione.") : tr("Dipendenti e squadre esterne assegnati al lavoro, anche senza suddivisione in fasi.")}</p>
      </CardHeader>

      <CardContent className="space-y-2 px-3 pb-3 pt-0 sm:px-6 sm:pb-6">
        <ElencoAssegnazioni>
          {assignments.map((a) => (
            <AssignmentRow
              key={`${a.source}-${a.id}`}
              assignment={a}
              employees={employees}
              externalTeams={externalTeams}
              phases={phases}
              onUpdate={(patch) => onUpdateAssignment(a.id, a.source, patch)}
              onDelete={() => onDeleteAssignment(a.id, a.source)}
            />
          ))}
        </ElencoAssegnazioni>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Assignment row                                                      */
/* ------------------------------------------------------------------ */


/* ------------------------------------------------------------------ */
/* Add assignment dialog                                               */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Split material dialog ("100 kg usati in più fasi")                  */
/* ------------------------------------------------------------------ */

// Riga di ripartizione: phaseId = "none" → senza fase (Select non accetta "")
interface SplitRowDraft {
  phaseId: string;
  quantity: string;
}

interface SplitMaterialDialogProps {
  material: PhaseMaterial;
  phases: { id: string; name: string }[];
  currentPhaseId: string | null;
  onSplit: (
    parts: { phaseId: string | null; quantity: number }[],
    opts?: { onSuccess?: () => void; onError?: () => void }
  ) => void;
}

const numeroIT = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 4 });

function SplitMaterialDialog({
  material,
  phases,
  currentPhaseId,
  onSplit,
}: SplitMaterialDialogProps) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<SplitRowDraft[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Riga 1 = fase corrente con tutta la quantità, riga 2 = da compilare
  const initialRows = (): SplitRowDraft[] => [
    { phaseId: currentPhaseId ?? "none", quantity: String(Number(material.quantity)).replace(".", ",") },
    { phaseId: "none", quantity: "0" },
  ];
  // Un articolo di magazzino si divide a pezzi interi; kg, m², m³ anche coi decimali.
  const aPezzi = !!material.stock_item_id;
  const unita = material.unita_misura?.trim() || tr("pz");

  const maxRows = phases.length + 1; // tutte le fasi + "Senza fase"

  const qtyOf = (r: SplitRowDraft) => parseDecimalIT(r.quantity);
  const assigned = Math.round(rows.reduce((acc, r) => acc + qtyOf(r), 0) * 10000) / 10000;
  const errore = rows.length ? erroreDivisione(Number(material.quantity), rows.map((r) => ({ quantity: qtyOf(r) })), aPezzi) : null;
  const sumOk = assigned === Math.round(Number(material.quantity) * 10000) / 10000;
  const valid = rows.length > 0 && errore === null;

  const updateRow = (i: number, patch: Partial<SplitRowDraft>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const handleSubmit = () => {
    if (!valid) return;
    setSubmitting(true);
    onSplit(
      rows.map((r) => ({
        phaseId: r.phaseId === "none" ? null : r.phaseId,
        quantity: qtyOf(r),
      })),
      {
        onSuccess: () => {
          setSubmitting(false);
          setOpen(false);
        },
        // Senza questo, un errore lascerebbe il bottone in spinner per sempre.
        onError: () => setSubmitting(false),
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setRows(o ? initialRows() : []);
        if (!o) setSubmitting(false);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-muted-foreground"
          aria-label={tr("Dividi su più fasi")}
        >
          <Split className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Dividi materiale")}</DialogTitle>
          <DialogDescription>
            {tr("«{nome}» — {quantita} {unita} da ripartire", { nome: material.name, quantita: numeroIT(Number(material.quantity)), unita })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-2">
              <Select value={row.phaseId} onValueChange={(v) => updateRow(i, { phaseId: v })}>
                <SelectTrigger className="h-9 flex-1">
                  <SelectValue placeholder={tr("Fase…")} />
                </SelectTrigger>
                <SelectContent>
                  {phases.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                  <SelectItem value="none">{tr("Senza fase")}</SelectItem>
                </SelectContent>
              </Select>
              <Input
                inputMode={aPezzi ? "numeric" : "decimal"}
                value={row.quantity}
                onChange={(e) => updateRow(i, { quantity: e.target.value })}
                className="h-9 w-20 tabular-nums"
                aria-label={tr("Quantità riga {n}", { n: i + 1 })}
              />
              {rows.length > 2 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-muted-foreground hover:text-rose-600"
                  onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                  aria-label={tr("Rimuovi riga")}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ))}

          <Button
            variant="outline"
            size="sm"
            disabled={rows.length >= maxRows}
            onClick={() => setRows((rs) => [...rs, { phaseId: "none", quantity: "0" }])}
          >
            <Plus className="mr-1 h-4 w-4" />
            {tr("Aggiungi riga")}
          </Button>

          {/* Contatore live: verde solo quando la ripartizione torna */}
          <p
            className={cn(
              "text-xs font-medium tabular-nums",
              sumOk ? "text-emerald-600" : "text-rose-600",
            )}
          >
            {tr("Assegnate {assegnate} / {totale} {unita}", { assegnate: numeroIT(assigned), totale: numeroIT(Number(material.quantity)), unita })}
          </p>
          {/* La somma sbagliata la dice già il contatore; la riga a zero appena aperta la
              finestra non è un errore. Qui solo i pezzi interi di un articolo di magazzino. */}
          {errore && sumOk && aPezzi ? <p className="text-xs text-rose-600">{errore}</p> : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {tr("Annulla")}
          </Button>
          <Button onClick={handleSubmit} disabled={!valid || submitting}>
            {submitting ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Split className="mr-1 h-4 w-4" />
            )}
            {tr("Dividi")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
