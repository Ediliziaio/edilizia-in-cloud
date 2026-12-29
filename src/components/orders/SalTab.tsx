import "./cost-workspace.css";
import "./sal-records.css";
import "./sal-draft-dialog.css";
import { type ModalitaCostoFinanziaria, costoDaSottrarreAlSaldo, costoTrattenuto } from "@/lib/finanziamenti/costoFinanziaria";
import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CercaSezione } from "./SezioneCommessa";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger,
} from "@/components/ui/dialog";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Plus, FileBarChart2, Loader2, Download, Trash2, Wand2, Banknote, Check, CircleHelp, Clock, ListChecks, Receipt, Mail, Pencil, PenLine } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { downloadQuotePdf } from "@/lib/preventivi/quotePdfDownload";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { maturatoPrecedente, nettoSal } from "@/lib/orders/salNetto";
import { fasiEntroContratto } from "@/lib/orders/salEntroContratto";
import { vociSalDaFasi, collegaVociAFasi, percentualiPrecedenti, percentualePrecedenteVoce, vociSottoIlPrecedente, type FasePerSal } from "@/lib/orders/salDaFasi";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import type { Installment } from "@/lib/orderUtils";
import { queryKeys } from "@/lib/queryKeys";
import { useSalMatura } from "@/hooks/useSalMatura";
import { useSostituisciRate } from "@/hooks/usePianoPagamenti";
import { rataPerServer, saldoDaAllineare } from "@/lib/orders/modelliPagamento";
import { salMaturato } from "@/lib/orders/salMaturazione";
import { numeroNuovoSal, prossimoStatoSal, rataDaAllineareAlSal, rataDaSal, rateSalDaEmettere } from "@/lib/orders/salRate";
import {usePermissions} from "@/hooks/usePermissions";
import {campoSal,nomeVoceSal,prepareSalLines,salNumber,salLineAmount,salListIssues,salEmissionIssue} from "@/lib/orders/salDraft";
import { leggiPeriodoDaiMovimenti } from "@/lib/orders/salPeriodoDaiMovimenti";
import {saveSalDraft,SalSaveError} from "@/lib/orders/saveSalDraft";
import {SalPlanInfo} from "./SalPlanInfo";
import { FORMATI_VERBALE_SAL, type FormatoVerbaleSal } from "@/lib/orders/formatiVerbaleSal";
import { VerbaleSalDialog } from "./VerbaleSalDialog";
import { InviaLinkFirmaSal, type RichiestaFirmaSal } from "./InviaLinkFirmaSal";
import { riepilogoSalPerFirma } from "@/lib/orders/salEmail";
import { LetteraSalCommessa } from "./LetteraSalCommessa";
import {CertificatoSal} from "./CertificatoSal";
import {anticipazioneDalPiano,certificatoProposto,certificatoDelSal,motivoCertificatoBloccato, certificatoPrecedente, leggiImportoItaliano, percentualeRitenutaContratto, RITENUTA_MASSIMA} from "@/lib/orders/salCertificato";
import {giornoLocale} from "@/lib/orders/cronoprogramma";
import {leggiFasiPerSal} from "@/lib/orders/leggiFasiPerSal";
import {arrotondamentoAbituale, campiDelCertificatoSalvato, certificatoNelModulo, detrazioniDelPeriodo, rataProposta, rataSaldoPerSalFinale, vociCheCambiano, type Arrotondamento} from "@/lib/orders/salNuovoVerbale";
import { SalDraftPhases } from "./SalDraftPhases";
import { SalRecordPhases } from "./SalRecordPhases";
import { SalScheda } from "./SalScheda";
import { RiquadroCommessa } from "./TabellaCommessa";
import { NumeriCosti } from "./VisteCosti";
import { useFraseOltreContratto } from "./oltreContratto";
import type { SalVoce } from "@/lib/orders/salPeriodo";
import { OfficeSelect } from "./OfficeSelect";
import { ApriComputoCommessa } from "@/components/computo/commessa/ApriComputoCommessa";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import {conPercentuale, conQuantita, percentualeFaseDaSottofasi, preparaSottofasi, quantitaOltreContratto, type SottofaseSalDraft} from "@/lib/orders/salSottofasi";
import { vociDaBozza, type VoceBozza } from "@/lib/orders/salBozzaModifica";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface SalRecord {
  id: string;
  numero_sal: number;
  data_emissione: string;
  stato: "bozza" | "emesso" | "approvato" | "firmato";
  importo_totale: number;
  note: string | null;
  /** Rata del piano pagamenti che questo verbale certifica (SAL = rata). */
  installment_id: string | null;
  sal_voci: SalVoce[];
  sal_certificati?: unknown;
}

const STATO_LABELS: Record<string, string> = {
  bozza: "Bozza",
  emesso: "Emesso",
  approvato: "Approvato",
  firmato: "Firmato dal cliente",
};

const virgola = (v: string | number) => String(v).replace(".", ",");

function fmtDate(d: string): string {
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

interface SalTabProps {
  orderId: string;
  companyId: string;
  orderTotalAmount?: number;
  /** Piano rate della commessa: se presente mostra l'avanzamento incassi in
      cima alla sezione (stesso riepilogo impostato in creazione/modifica). */
  installments?: Installment[];
  /** Com'è andata la lettura delle rate: non lette non vuol dire che non ci sono, e senza l'acconto da recuperare risulterebbe zero. */
  statoRate?: "pronto" | "in_caricamento" | "errore";
  onRiprovaRate?: () => void;
  vatRate?: number;
  /** Costo finanziaria già "gated" dal chiamante (0 se non financing). */
  financingCost?: number;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  showPaymentProgress?: boolean;
  onApriBozzaFattura?: (id: string) => void;
  /** «Crea fattura» dal SAL maturato: apre la finestra già su quel verbale e sulla sua rata. */
  onCreaFattura?: (da: { salId: string; rataId: string | null }) => void;
  /** Dove si mette in regola il lavoro fatto oltre il contratto. */
  onApriVarianti?: () => void;
}

interface VoceForm {
  descrizione: string;
  importo_contrattuale: string;
  percentuale_avanzamento: string;
  note: string;
  /** Fase della commessa da cui nasce la voce; assente = voce libera. */
  fase_id?: string | null;
  /** Dettaglio per sottofase: la % della voce è la loro media pesata. */
  sottofasi?: SottofaseSalDraft[];
}

/** Le fasi uguali al SAL precedente: nel modulo stanno nascoste, e si salvano così. */
const fasiSenzaCambi = (voci: ReadonlyArray<VoceForm>, prec: ReturnType<typeof percentualiPrecedenti>) => {
  const cambia = vociCheCambiano(voci, prec);
  return new Set(voci.flatMap((v, i) => (!cambia[i] && v.fase_id ? [v.fase_id] : [])));
};

/** Le sottofasi del verbale misurate oltre la quantità del contratto: il di più non è nel SAL, e va detto. */
const oltreDelVerbale = (sal: SalRecord, conImporti: boolean) => (sal.sal_voci ?? []).flatMap((v) => (v.sal_voci_sottofasi ?? []).flatMap((d) => {
  if (["corpo", "a corpo"].includes((d.unita ?? "").trim().toLocaleLowerCase("it"))) return [];
  const o = quantitaOltreContratto({ quantita_contratto: d.quantita_contratto, unita: d.unita, quantita_a_oggi: d.quantita_a_oggi, importo_contrattuale: conImporti ? d.importo_contrattuale : null });
  return o ? [{ nome: d.descrizione, o }] : [];
}));

const emptyVoce = (): VoceForm => ({
  descrizione: "",
  importo_contrattuale: "",
  percentuale_avanzamento: "",
  note: "",
});

export function SalTab({ orderId, companyId, orderTotalAmount, installments, statoRate = "pronto", onRiprovaRate, vatRate = 22, financingCost = 0, financingCostMode, showPaymentProgress = true, onApriBozzaFattura, onCreaFattura, onApriVarianti }: SalTabProps) {
  const tr = useT();
  const fraseOltre = useFraseOltreContratto();
  const queryClient = useQueryClient();
  const permissions = usePermissions();
  // I SAL sono di chi ha «Venduto e importi» (15/11/2026): gli altri li vedono, senza importi, e non li fanno.
  const vedeImporti = permissions.canViewOrderAmounts !== false;
  const puoFareSal = permissions.canEditOrders && vedeImporti;
  const euro = (n: number | null | undefined) => (!vedeImporti || n == null ? "—" : formatCurrency(n));
  const confirm = useConfirm();
  const [salSearch, setSalSearch] = useState("");
  const [salStatus, setSalStatus] = useState("tutti");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [note, setNote] = useState("");
  const [review,setReview]=useState(false);
  const [formError,setFormError]=useState("");
  const [saveBlocked,setSaveBlocked]=useState(false);
  const saving=useRef(false);
  const draftRevision=useRef(0);
  /** La revisione con cui il modulo si è aperto (o compilato dalle fasi): da lì in poi c'è qualcosa da perdere. */
  const revisioneIntatta=useRef(0);
  // Il modello: le rate nascono dal contratto, ogni SAL certifica la sua rata.
  const [rataCollegata, setRataCollegata] = useState<string>("");
  // La bozza riaperta nel modulo (07/12/2026): il salvataggio la aggiorna invece di crearne un'altra.
  const [inModifica, setInModifica] = useState<{ id: string; numero: number; haCertificato: boolean } | null>(null);
  const [voci, setVoci] = useState<VoceForm[]>([emptyVoce()]);
  // Una voce sotto il SAL precedente abbassa il certificato: si salva solo se dichiarata rettifica.
  const [rettifica, setRettifica] = useState(false);
  // Lotto C (10/11/2026): le voci che non cambiano dal SAL precedente stanno nascoste (si salvano lo stesso),
  // e il certificato di pagamento si compila nello stesso modulo.
  const [fasiInvariate, setFasiInvariate] = useState<Set<string>>(new Set());
  const [mostraTutte, setMostraTutte] = useState(false);
  const [conCertificato, setConCertificato] = useState(false);
  const [certRitenuta, setCertRitenuta] = useState("");
  const [certAltre, setCertAltre] = useState("");
  const [certRecupero, setCertRecupero] = useState("");
  const [certNota, setCertNota] = useState("");
  // null = come il certificato prima (chi arrotonda a 100 € lo fa ogni volta).
  const [certArrotonda, setCertArrotonda] = useState<Arrotondamento | null>(null);
  // Quanto dei lavori è variante, se nella bozza riaperta era stato diviso a mano: non ha un campo qui, ma non si perde.
  const [certVarianti, setCertVarianti] = useState<number | null>(null);
  /** Il corpo del modulo che scorre: a ogni passo si riparte dall'alto, dove stanno errori e avvisi. */
  const corpoModulo = useRef<HTMLDivElement>(null);
  const [indiceFasi, setIndiceFasi] = useState<HTMLDivElement | null>(null);
  const inCima = () => { if (corpoModulo.current) corpoModulo.current.scrollTop = 0; };
  // Il SAL di cui è aperto il modulo del certificato, dal menu della sua scheda.
  const [certificatoDi, setCertificatoDi] = useState<string | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [verbaleDi, setVerbaleDi] = useState<SalRecord | null>(null);
  // La lettera di trasmissione: si apre dal SAL e, da sola, appena il SAL è creato.
  const [letteraDi, setLetteraDi] = useState<string | null>(null);
  const [dettaglioSalId, setDettaglioSalId] = useState<string | null>(null);
  const pulsanteDettaglioSal = useRef<HTMLButtonElement | null>(null);
  const [printTitle, setPrintTitle] = useState("");
  const [signatureUrl,setSignatureUrl]=useState<RichiestaFirmaSal|null>(null);
  // Il SAL di cui si sta preparando il link (08/12/2026): prima un «occupato» unico spegneva il pulsante su tutti i SAL.

  const { data: salList = [], isLoading, isError, isFetching, refetch } = useQuery<SalRecord[]>({
    queryKey: ["sal-records", orderId, companyId],
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from("sal_records")
        .select("*, sal_voci(id, descrizione, importo_contrattuale, percentuale_avanzamento, importo_sal, note, fase_id, sal_voci_sottofasi(id, sottofase_id, posizione, descrizione, unita, quantita_contratto, quantita_a_oggi, importo_contrattuale, percentuale_avanzamento, importo_sal)), sal_certificati(*)",{count:"exact"})
        .eq("order_id", orderId)
        .eq("company_id", companyId)
        .order("numero_sal", { ascending: false });
      if (error) throw error;
      if(typeof count==="number" && count>(data?.length??0))throw new Error("Storico SAL incompleto: non vengono calcolati importi su risultati troncati.");
      return (data || []) as SalRecord[];
    },
    enabled: !!orderId && !!companyId,
  });

  // Chi ha firmato dal link e quando (08/12/2026): il nome lo scrive il committente sulla pagina
  // di firma, in sal_signature_tokens. La leggono solo gli amministratori (regola della tabella):
  // per gli altri la riga resta senza firmatario, come prima.
  const salFirmatiIds = salList.filter((sal) => sal.stato === "firmato").map((sal) => sal.id);
  const { data: firmeSal = {} } = useQuery<Record<string, { nome: string | null; il: string }>>({
    queryKey: ["sal-firme", orderId, companyId, salFirmatiIds.join(",")],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sal_signature_tokens")
        .select("sal_id, signed_at, signed_by_name")
        .eq("company_id", companyId)
        .in("sal_id", salFirmatiIds)
        .not("signed_at", "is", null)
        .order("signed_at", { ascending: false });
      if (error) throw error;
      const perSal: Record<string, { nome: string | null; il: string }> = {};
      for (const riga of data ?? []) {
        if (riga.signed_at && !perSal[riga.sal_id]) perSal[riga.sal_id] = { nome: riga.signed_by_name, il: riga.signed_at };
      }
      return perSal;
    },
    enabled: !!companyId && salFirmatiIds.length > 0,
  });

  const dettaglioSal = salList.find((sal) => sal.id === dettaglioSalId);
  const precedenteDettaglio = dettaglioSal ? maturatoPrecedente(dettaglioSal, salList) : 0;
  const salPrimaDelDettaglio = dettaglioSal && salList.find((sal) => sal.numero_sal < dettaglioSal.numero_sal && sal.stato !== "bozza");

  // Quando matura la rata di un SAL (lo sceglie l'azienda) e come si cambia una rata dal verbale.
  const salMatura = useSalMatura(companyId);
  // La ritenuta concordata nel contratto: `orders.ritenuta_garanzia` (dal preventivo) e, se lì non
  // c'è, quella scritta nel contratto col committente (29/11/2026). Prima un lavoro per un
  // committente con ritenuta 0,5% apriva il certificato a zero, e la trattenuta andava scritta a
  // mano ogni volta — o dimenticata.
  const { data: ritenutaContratto = null } = useQuery({
    queryKey: ["order-ritenuta-garanzia", orderId, companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("ritenuta_garanzia, appalto_contratto_id")
        .eq("id", orderId).eq("company_id", companyId).maybeSingle();
      if (error) return null;
      const dalPreventivo = percentualeRitenutaContratto(data?.ritenuta_garanzia);
      if (dalPreventivo !== null) return dalPreventivo;
      const contrattoId = (data as { appalto_contratto_id?: string | null } | null)?.appalto_contratto_id;
      if (!contrattoId) return null;
      const db = supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: { ritenuta_pct?: number | null } | null; error: unknown }> } } } };
      const { data: contratto, error: e2 } = await db.from("appalto_contratti").select("ritenuta_pct").eq("id", contrattoId).maybeSingle();
      if (e2) return null;
      return percentualeRitenutaContratto({ percentuale: contratto?.ritenuta_pct ?? null });
    },
    enabled: !!orderId && !!companyId,
  });
  // L'acconto già fatturato o incassato, senza IVA: ogni certificato ne recupera la sua parte.
  const anticipazione = anticipazioneDalPiano(installments ?? [], vatRate);
  // Un lavoro pubblico ha la sua contabilità (libretto delle misure, SAL e certificato sul computo): qui la si
  // indica, invece di lasciarla sotto Articoli → Apri computo dove nessuno la trovava (15/11/2026).
  const { data: lavoroPubblico = false } = useQuery({
    queryKey: ["computo-lavoro-pubblico", orderId, companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("computo_uploads").select("id").eq("order_id", orderId).eq("company_id", companyId).eq("lavoro_pubblico", true).limit(1);
      return !error && (data ?? []).length > 0;
    },
    enabled: !!orderId && !!companyId,
    staleTime: 5 * 60 * 1000,
  });
  const sostituisciRate = useSostituisciRate(orderId);
  // La ritenuta dei certificati nel registro delle ritenute (15/11/2026): la scrive l'emissione, se emette un
  // amministratore; altrimenti resta fuori e qui si vede. Il registro lo legge solo l'amministratore.
  const { data: salNelRegistro } = useQuery({
    queryKey: ["sal-ritenute-registro", orderId, companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("ritenute_garanzia").select("sal_record_id").eq("order_id", orderId).eq("company_id", companyId).not("sal_record_id", "is", null);
      if (error) throw error;
      return new Set((data ?? []).map((r) => r.sal_record_id as string));
    },
    enabled: !!orderId && !!companyId && permissions.isAdmin,
  });
  const registraRitenuta = useMutation({
    meta: { silent: true },
    mutationFn: async (salId: string) => {
      const { data, error } = await supabase.rpc("sal_ritenuta_nel_registro", { p_sal: salId });
      if (error) throw new Error(error.message);
      if (!data) throw new Error(tr("Niente da registrare: la ritenuta di questo SAL è già tolta dai certificati prima."));
    },
    onSuccess: () => {
      toast.success(tr("Ritenuta registrata: la trovi in Ritenute a garanzia, da svincolare."));
      void queryClient.invalidateQueries({ queryKey: ["sal-ritenute-registro", orderId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Fasi di lavorazione della commessa, con sottofasi e voci: per compilare il verbale
  // dall'avanzamento dichiarato in cantiere (src/lib/orders/leggiFasiPerSal.ts).
  const [fasiRidotteDa, setFasiRidotteDa] = useState<number | null>(null);
  /** Le voci dalle fasi, con gli importi dentro il contratto: su una commessa scontata le fasi sono a prezzo pieno. */
  const vociDalleFasi = (fasi: FasePerSal[], prec: ReturnType<typeof percentualiPrecedenti>) => {
    const entro = fasiEntroContratto(fasi, orderTotalAmount, prec);
    setFasiRidotteDa(entro.ridottoDa);
    return vociSalDaFasi(entro.fasi, prec);
  };
  const leggiFasi = (): Promise<FasePerSal[]> => leggiFasiPerSal(supabase, orderId, companyId);
  const chiaveFasi = ["sal-fasi-commessa", orderId, companyId];
  const { data: fasiSal = [], isError: fasiError, refetch: refetchFasi } = useQuery<FasePerSal[]>({
    queryKey: chiaveFasi,
    queryFn: leggiFasi,
    enabled: !!orderId && !!companyId && dialogOpen,
  });

  // AI: suggerisce % avanzamento dalle voci ordine + storico SAL + rapportini
  const aiSuggestMutation = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      if(!puoFareSal || !dialogOpen)throw new Error(tr("Non hai il permesso di compilare il SAL."));
      const revision=draftRevision.current;
      // Su una bozza riaperta il numero è il suo, non quello del verbale dopo.
      const { data, error } = await supabase.functions.invoke("suggerisci-sal-ai", {
        body: { order_id: orderId, company_id: companyId, numero_sal: numeroNuovo },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error ?? tr("Suggerimento fallito"));
      return {...data,draftRevision:revision};
    },
    onSuccess: (data) => {
      if(!dialogOpen || draftRevision.current!==data.draftRevision){toast.info(tr("Bozza modificata: il suggerimento AI non ha sostituito i tuoi dati."));return;}
      const voci_suggerite: Array<{
        descrizione: string;
        importo_contrattuale: number;
        perc_suggerita: number;
      }> = data?.suggerimenti?.voci_suggerite ?? [];
      if (voci_suggerite.length === 0) {
        toast.info(tr("L'AI non ha trovato voci da suggerire"));
        return;
      }
      // Le voci dell'AI sono nuove: si mostrano tutte.
      draftRevision.current++;
      setFasiInvariate(new Set());
      const collegate: VoceForm[] = collegaVociAFasi<VoceForm>(voci_suggerite.map((v) => ({
        descrizione: v.descrizione ?? "",
        importo_contrattuale: campoSal(Number(v.importo_contrattuale) || 0),
        percentuale_avanzamento: campoSal(Number(v.perc_suggerita) || 0),
        note: "",
      })), fasiSal);
      // Anche l'AI legge gli articoli a prezzo pieno: stessa regola delle fasi.
      const entro = fasiEntroContratto(collegate.map((v) => ({ id: v.fase_id ?? undefined, name: v.descrizione, percentuale: null as number | null, importo_venduto: salNumber(v.importo_contrattuale) })),
        orderTotalAmount, percentualiPrecedenti(numeroNuovo, salList));
      setFasiRidotteDa(entro.ridottoDa);
      setVoci(entro.ridottoDa === null ? collegate : collegate.map((v, i) => ({ ...v, importo_contrattuale: campoSal(entro.fasi[i].importo_venduto ?? 0) })));
      const noteDraft = data?.suggerimenti?.note_sal_draft;
      if (noteDraft && !note) setNote(noteDraft);
      toast.success(
        tr("Compilate {n} voci · % globale {pct}", { n: voci_suggerite.length, pct: data?.suggerimenti?.percentuale_globale_suggerita ?? "—" }),
      );
      const warnings: string[] = data?.suggerimenti?.warnings ?? [];
      warnings.forEach((w) => toast.warning(w, { duration: 6000 }));
    },
    onError: (err) => toast.error(`AI: ${messaggioErrore(err)}`),
  });

  const createSalMutation = useMutation({
    meta: { silent: true },
    mutationFn: async ({emetti}:{emetti:boolean}) => {
      if(!puoFareSal || !review || blocked || saveBlocked)throw new Error(tr("Controlla lo storico e il riepilogo prima di salvare."));
      if(vociInDiscesa.length>0 && !rettifica)throw new Error(tr("Alcune voci scendono sotto il SAL precedente: conferma che è una rettifica o correggi le percentuali."));
      if(rataCollegata && (!(installments??[]).some(i=>i.id===rataCollegata) || salList.some(s=>s.installment_id===rataCollegata && s.id!==inModifica?.id)))
        throw new Error(tr("La rata non è disponibile o ha già un verbale SAL."));
      if(conCertificato && !certificatoNuovo)throw new Error(tr("Controlla ritenuta e detrazioni del certificato."));
      if(emetti && !salMatura)throw new Error(tr("Regola di maturazione del SAL non verificata: salva la bozza ed emettila dalla scheda."));
      const numero=inModifica ? inModifica.numero : numeroNuovoSal((installments??[]).find(i=>i.id===rataCollegata)??null,salList);
      if(emetti){const problema=salEmissionIssue({id:inModifica?.id ?? "nuovo",numero_sal:numero,stato:"bozza"},salList);if(problema)throw new Error(problema);}
      let id:string;
      if(inModifica){
        // Bozza riaperta: voci, note e rata si sostituiscono in un colpo solo (sal_bozza_aggiorna).
        const prepared=prepareSalLines(voci,orderTotalAmount);
        const righe=prepared.rows.map((r,i)=>({...r,fase_id:r.fase_id ?? null,
          sottofasi:voci[i]?.sottofasi?.length ? preparaSottofasi(voci[i].sottofasi!,nomeVoceSal(voci[i].descrizione,i)) : []}));
        const {error}=await supabase.rpc("sal_bozza_aggiorna",{p_sal_id:inModifica.id,p_note:note,p_installment_id:(rataCollegata||null) as unknown as string,p_voci:righe as unknown as Json});
        if(error)throw new SalSaveError(tr("Bozza non aggiornata: {errore}", { errore: error.message }));
        id=inModifica.id;
      }else{
        ({id}=await saveSalDraft(supabase,{orderId,companyId,number:numero,
          date:giornoLocale(new Date().toISOString()),note,installmentId:rataCollegata||null,lines:voci,contractNet:orderTotalAmount}));
      }
      // La bozza c'è: da qui in poi un errore non la annulla (rifarla creerebbe un doppione), lo si dice.
      const avvisi:string[]=[];
      let certificatoOk=true;
      if(conCertificato && certificatoNuovo){
        const {error}=await supabase.from("sal_certificati").upsert({sal_id:id,order_id:orderId,company_id:companyId,...certificatoNuovo});
        if(error){certificatoOk=false;avvisi.push(tr("Certificato non salvato ({errore}): aggiungilo dalla scheda del SAL.", { errore: error.message }));}
      }else if(inModifica?.haCertificato && !conCertificato){
        // Tolto il certificato dalla bozza: resterebbe con gli importi di prima.
        const {error}=await supabase.from("sal_certificati").delete().eq("sal_id",id).eq("company_id",companyId);
        if(error)avvisi.push(tr("Il certificato di prima è rimasto: toglilo dalla scheda del SAL."));
      }
      let emesso=false;
      if(emetti && certificatoOk){
        const {data,error}=await supabase.from("sal_records").update({stato:"emesso",data_emissione:giornoLocale(new Date().toISOString())})
          .eq("id",id).eq("order_id",orderId).eq("company_id",companyId).eq("stato","bozza").select("id,stato");
        if(error || data?.length!==1)avvisi.push(tr("Il SAL è salvato in bozza ma non emesso: emettilo dalla scheda."));
        else emesso=true;
      }else if(emetti)avvisi.push(tr("Il SAL resta in bozza finché il certificato non è salvato."));
      return {id,emesso,avvisi,modificata:!!inModifica};
    },
    onSuccess: ({id,emesso,avvisi,modificata}) => {
      if(avvisi.length)avvisi.forEach(a=>toast.warning(a,{duration:9000}));
      else toast.success(emesso ? tr("SAL emesso. Nessuna fattura o email generata.") : modificata ? tr("Bozza SAL aggiornata.") : tr("Bozza SAL salvata. Nessuna fattura o email generata."));
      refreshSal();setDialogOpen(false);setInModifica(null);setNote("");setRataCollegata("");setVoci([emptyVoce()]);setReview(false);setRettifica(false);
      // La lettera accompagna un verbale emesso (22/12/2026): prima si apriva già sulla bozza, da mandare
      // al committente quando il verbale poteva ancora cambiare.
      if(vedeImporti && emesso)setLetteraDi(id);
    },
    onError: (error:Error) => {
      setReview(false);
      setFormError(error.message);setSaveBlocked(error instanceof SalSaveError && error.uncertain);
      refreshSal();toast.error(error.message);
    },
    onSettled:()=>{saving.current=false;},
  });
  const deleteSalMutation = useMutation({
    meta: { silent: true },
    mutationFn: async (salId:string) => {
      const row=salList.find(s=>s.id===salId);
      if(!puoFareSal || blocked || row?.stato!=="bozza")throw new Error(tr("Si può eliminare solo una bozza SAL."));
      const {data,error}=await supabase.from("sal_records").delete().eq("id",salId).eq("order_id",orderId).eq("company_id",companyId).eq("stato","bozza").select("id");
      if(error || data?.length!==1)throw new Error(tr("Eliminazione non confermata: il SAL potrebbe essere stato modificato."));
    },
    onSuccess:()=>{toast.success(tr("Bozza SAL eliminata"));refreshSal();},
    onError:(error:Error)=>{toast.error(error.message);refreshSal();},
  });
  const cambiaStato = useMutation({
    meta: { silent: true },
    mutationFn: async ({id,stato:next}:{id:string;stato:"emesso"|"approvato"}) => {
      const row=salList.find(s=>s.id===id);
      if(!puoFareSal || blocked || !salMatura || !row || prossimoStatoSal(row.stato)?.stato!==next)throw new Error(tr("Passaggio non consentito o regola SAL non verificata."));
      const sequenceIssue=salEmissionIssue(row,salList);
      if(sequenceIssue)throw new Error(sequenceIssue);
      // Il tetto del contratto vale quando si emette. Un'approvazione registra quello che il cliente ha detto:
      // se nel frattempo una variante ha abbassato il contratto, il verbale emesso resta quello.
      const prepared=prepareSalLines((row.sal_voci??[]).map(v=>({descrizione:v.descrizione,importo_contrattuale:campoSal(Number(v.importo_contrattuale)),percentuale_avanzamento:campoSal(Number(v.percentuale_avanzamento)),note:v.note??""})),next==="emesso" ? orderTotalAmount : undefined);
      if(Math.abs(prepared.total-Number(row.importo_totale))>0.01)throw new Error(tr("Totale SAL diverso dalle voci: verifica la bozza prima di emetterla."));
      const patch=next==="emesso" ? {stato:next,data_emissione:giornoLocale(new Date().toISOString())} : {stato:next};
      const {data,error}=await supabase.from("sal_records").update(patch).eq("id",id).eq("order_id",orderId).eq("company_id",companyId).eq("stato",row.stato).select("id,stato");
      if(error || data?.length!==1 || data[0].stato!==next)throw new Error(tr("Passaggio non confermato: aggiorna lo storico SAL."));
    },
    onSuccess:(_data,{id,stato:next})=>{
      toast.success(next==="emesso"?tr("SAL emesso, non incassato"):tr("Approvazione registrata, non firma del cliente"));refreshSal();
      if(next==="emesso" && vedeImporti)setLetteraDi(id);
    },
    onError:(error:Error)=>{toast.error(error.message);refreshSal();},
  });

  const handleExportPdf = async (sal: SalRecord, fotoIds: string[] = [], allegati: string[] = [], formato: FormatoVerbaleSal = "completo", download = false) => {
    if (!vedeImporti || isExporting) return;
    setIsExporting(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-sal-pdf", {
        body: { sal_id: sal.id, company_id: companyId, prepare_signature:false, foto_ids: fotoIds, allegati, formato },
      });
      if (error) throw new Error(await edgeErrorMessage(error, tr("Errore nella generazione del PDF")));
      if (typeof data?.html !== "string" || !data.html.trim()) throw new Error(tr("Nessun contenuto generato"));
      if (download && formato !== "sintetico") {
        const { generaVerbaleSalScaricabile } = await import("@/lib/orders/scaricaVerbaleSal");
        const pdf = await generaVerbaleSalScaricabile(data.html, formato);
        const versione = formato === "periodo" ? "solo-periodo" : "cumulativo";
        await downloadQuotePdf(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), `SAL-${sal.numero_sal}-${versione}.pdf`);
        return;
      }
      setPrintTitle(`SAL n. ${sal.numero_sal} · ${FORMATI_VERBALE_SAL[formato].titolo}`);
      setPrintHtml(data.html);
      setVerbaleDi(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? tr(err.message) : tr("Errore nell'esportazione"));
    } finally {
      setIsExporting(false);
    }
  };

  const updateVoce = (index: number, field: keyof VoceForm, value: string) => {
    draftRevision.current++;
    const fase = voci[index]?.fase_id;
    if (fase) setFasiInvariate(current => { const next = new Set(current); next.delete(fase); return next; });
    setVoci((prev) => prev.map((v, i) => (i === index ? { ...v, [field]: value } : v)));
  };

  // Una sottofase cambia: la % della fase è la loro media (pesata sugli importi o sul peso).
  const updateSottofase = (index: number, j: number, campo: "percentuale" | "quantita", valore: string) => {
    draftRevision.current++;
    const fase = voci[index]?.fase_id;
    if (fase) setFasiInvariate(current => { const next = new Set(current); next.delete(fase); return next; });
    setVoci((prev) => prev.map((v, i) => {
      if (i !== index || !v.sottofasi) return v;
      const sottofasi = v.sottofasi.map((d, k) => (k !== j ? d : campo === "quantita" ? conQuantita(d, valore) : conPercentuale(d, valore)));
      const media = percentualeFaseDaSottofasi(sottofasi);
      return { ...v, sottofasi, percentuale_avanzamento: media != null ? campoSal(media) : v.percentuale_avanzamento };
    }));
  };

  const addVoce = () => {draftRevision.current++;setMostraTutte(true);setVoci((prev) => [...prev, emptyVoce()]);};

  const removeVoce = (index: number) => {
    draftRevision.current++;
    if (voci.length === 1) return;
    setVoci((prev) => prev.filter((_, i) => i !== index));
  };

  const computedImporto = (v: VoceForm) => {
    const contrattuale=salNumber(v.importo_contrattuale),perc=salNumber(v.percentuale_avanzamento);
    return contrattuale!==null && perc!==null && perc<=100 ? salLineAmount(contrattuale,perc) : 0;
  };

  const totalDialogImporto = voci.reduce((cents, v) => cents + Math.round(computedImporto(v)*100), 0)/100;
  const rataScelta = (installments ?? []).find((i) => i.id === rataCollegata) ?? null;
  const numeroNuovo = inModifica ? inModifica.numero : numeroNuovoSal(rataScelta, salList);
  const precedenteNuovo = maturatoPrecedente({ id: inModifica?.id ?? "nuovo", numero_sal: numeroNuovo }, salList);
  // Il verbale è cumulativo: ogni voce riparte dalla % del SAL emesso prima di questo.
  const precedentiVoci = percentualiPrecedenti(numeroNuovo, salList);
  // Quanto dicono i giorni nel periodo di questo verbale (28/11/2026): dal SAL precedente a oggi.
  // Serve a chi compila per sapere da dove vengono i numeri; il verbale resta cumulativo.
  const salPrimaDiQuesto = salList.find((x) => x.numero_sal < numeroNuovo && x.stato !== "bozza");
  const periodoDaiGiorni = useQuery({
    queryKey: ["sal-periodo-dai-movimenti", orderId, salPrimaDiQuesto?.data_emissione ?? null],
    queryFn: () => leggiPeriodoDaiMovimenti(orderId, salPrimaDiQuesto?.data_emissione ?? null, null),
    enabled: dialogOpen,
  });
  const vociInDiscesa = vociSottoIlPrecedente(voci, precedentiVoci);
  // Il certificato nello stesso modulo: ritenuta del certificato prima, acconti = già maturato.
  const certificatoPrima = certificatoPrecedente({ numero_sal: numeroNuovo }, salList);
  const arrotondamento: Arrotondamento = certArrotonda ?? arrotondamentoAbituale(certificatoPrima);
  const ritenutaScritta = certRitenuta.trim() ? leggiImportoItaliano(certRitenuta) : null;
  const altreScritte = certAltre.trim() ? leggiImportoItaliano(certAltre) : null;
  const recuperoScritto = certRecupero.trim() ? leggiImportoItaliano(certRecupero) : null;
  const certificatoValido = (ritenutaScritta === null || (Number.isFinite(ritenutaScritta) && ritenutaScritta >= 0 && ritenutaScritta <= RITENUTA_MASSIMA))
    && (altreScritte === null || (Number.isFinite(altreScritte) && altreScritte >= 0))
    && (recuperoScritto === null || (Number.isFinite(recuperoScritto) && recuperoScritto >= 0));
  const certificatoCalcolato = certificatoValido
    ? certificatoNelModulo({ cumulativo: totalDialogImporto, precedente: certificatoPrima, giaMaturato: precedenteNuovo, ritenutaPct: ritenutaScritta, altreDetrazioni: altreScritte, recupero: recuperoScritto, varianti: certVarianti, nota: certNota, arrotonda: arrotondamento, anticipazione, contratto: orderTotalAmount, ritenutaContratto })
    : null;
  // Un recupero scritto a mano resta quello anche se i lavori cambiano: si mostra quanto direbbe il calcolo, per rimetterlo.
  const recuperoDalCalcolo = certificatoProposto(totalDialogImporto, certificatoPrima, precedenteNuovo, { anticipazione, contratto: orderTotalAmount, ritenutaContratto }).recupero_anticipazione;
  const recuperoFuoriCalcolo = recuperoScritto !== null && Number.isFinite(recuperoScritto) && Math.abs(recuperoScritto - recuperoDalCalcolo) > 0.005;
  // Un netto negativo non è un certificato da pagare: il verbale abbassa il già certificato (rettifica).
  const certificatoNegativo = !!certificatoCalcolato && certificatoCalcolato.netto < 0;
  // Oltre il 20% il database rifiuta il certificato, e il verbale sarebbe già salvato senza.
  const ritenutaTroppoAlta = (ritenutaScritta !== null && ritenutaScritta > RITENUTA_MASSIMA) || (!!certificatoCalcolato && certificatoCalcolato.ritenuta_pct > RITENUTA_MASSIMA);
  const certificatoNuovo = certificatoNegativo || ritenutaTroppoAlta ? null : certificatoCalcolato;
  const motivoCertificato = !conCertificato || certificatoNuovo ? "" : certificatoNegativo && !ritenutaTroppoAlta
    ? tr("Il netto del certificato viene {importo}: ritenuta, detrazioni e acconti superano i lavori di questo verbale. Controlla le voci e le detrazioni, oppure togli il certificato se è una rettifica.", { importo: formatCurrency(certificatoCalcolato!.netto) })
    : tr("Ritenuta tra 0 e {max}%, detrazioni non negative.", { max: RITENUTA_MASSIMA });
  const togliCertificato = <Button type="button" variant="outline" size="sm" onClick={() => {draftRevision.current++;setConCertificato(false);}}>{tr("Togli il certificato")}</Button>;
  const nuoviLavori = nettoSal(totalDialogImporto, precedenteNuovo).daFatturare;
  const daPagare = conCertificato ? certificatoNuovo?.netto ?? null : nuoviLavori;
  const salPrecedente = salList.find(s => s.numero_sal === precedentiVoci.numero);
  const detrazioni = conCertificato && certificatoNuovo
    ? detrazioniDelPeriodo(nuoviLavori, certificatoNuovo, certificatoDelSal(salPrecedente?.sal_certificati), !!salPrecedente)
    : [];
  const rataSuggerita = !rataScelta && (rataProposta(installments ?? [], salList)
    || rataSaldoPerSalFinale(installments ?? [], salList, totalDialogImporto, orderTotalAmount));
  const impostaRata = (id: string) => {
    draftRevision.current++;
    setRataCollegata(id);
    const numero = inModifica ? inModifica.numero : numeroNuovoSal((installments ?? []).find(r => r.id === id) ?? null, salList);
    setFasiInvariate(fasiSenzaCambi(voci, percentualiPrecedenti(numero, salList)));
  };
  /** Le fasi ferme dal SAL prima si nascondono; se sono ferme tutte no: resterebbe una tabella vuota. */
  const nascondiInvariate = (nuove: VoceForm[], prec: ReturnType<typeof percentualiPrecedenti>) => {
    const invariate = fasiSenzaCambi(nuove, prec);
    setFasiInvariate(invariate);
    setMostraTutte(nuove.every((v) => !!v.fase_id && invariate.has(v.fase_id)));
  };
  const vociNascoste = mostraTutte ? 0 : voci.filter((v) => v.fase_id && fasiInvariate.has(v.fase_id)).length;
  const tutteInvariate = precedentiVoci.numero !== null && voci.every((v) => !!v.fase_id && fasiInvariate.has(v.fase_id));
  /** Il verbale, diverso da quello aperto, che certifica già la rata. */
  const salDellaRata = (id: string | undefined) => (id ? salList.find((s) => s.installment_id === id && s.id !== inModifica?.id) : undefined);
  const contrattualeVoci = voci.reduce((c, v) => c + Math.round((salNumber(v.importo_contrattuale) ?? 0) * 100), 0) / 100;

  const listIssues=salListIssues(salList);
  const ratePronte=statoRate==="pronto";
  const blocked=isLoading || isError || isFetching || listIssues.length>0 || !ratePronte;
  // Con nessun lavoro segnato il verbale varrebbe 0 €: si può tenere in bozza, non emettere.
  const nullaEseguito=voci.reduce((somma,v)=>somma+computedImporto(v),0)<0.005;
  const refreshSal=()=>{
    void queryClient.invalidateQueries({queryKey:["sal-records",orderId]});
    void queryClient.invalidateQueries({queryKey:["sal-presenza",orderId]});
    void queryClient.invalidateQueries({queryKey:["order-supplier-payments","quadro",orderId]});
    void queryClient.invalidateQueries({queryKey:["sal-legami",orderId]});
    void queryClient.invalidateQueries({queryKey:["sal-ritenute-registro",orderId]});
    void queryClient.invalidateQueries({queryKey:queryKeys.orders.installments(orderId)});
    void queryClient.invalidateQueries({queryKey:["order-installments",orderId]});
    void queryClient.invalidateQueries({queryKey:["order-sal-for-invoice",orderId]});
  };
  // Una bozza alla volta (lo pretende il database). Se dopo la bozza c'è già un SAL emesso, quella bozza è da eliminare.
  const bozzaAperta=salList.find(s=>s.stato==="bozza") ?? null;
  const bozzaVecchia=!!bozzaAperta && salList.some(s=>s.numero_sal>bozzaAperta.numero_sal && s.stato!=="bozza");
  const openComposer=(installmentId="")=>{
    if(!puoFareSal || blocked)return;
    if(saveBlocked){toast.error(tr("Un salvataggio precedente resta da verificare: ricarica lo storico prima di creare un altro SAL."));return;}
    if(bozzaAperta){
      // «Prepara SAL» su una rata senza numero, con una bozza già aperta: si continua quella, su quella rata.
      if(!bozzaVecchia)apriModifica(bozzaAperta,installmentId);
      return;
    }
    const rata = installmentId;
    // Il certificato si propone da sé quando c'è da togliere qualcosa: acconto da recuperare o ritenuta del contratto.
    const haCertificati=salList.some(s=>certificatoDelSal(s.sal_certificati)) || anticipazione>0 || (ritenutaContratto ?? 0)>0;
    draftRevision.current++;const apertura=draftRevision.current;revisioneIntatta.current=apertura;setInModifica(null);setNote("");setFasiRidotteDa(null);setVoci([emptyVoce()]);setRataCollegata(rata);setReview(false);setRettifica(false);setFormError("");
    setFasiInvariate(new Set());setMostraTutte(false);setConCertificato(haCertificati);setCertRitenuta("");setCertAltre("");setCertRecupero("");setCertNota("");setCertArrotonda(null);setCertVarianti(null);setDialogOpen(true);
    // Il verbale nasce dalle fasi della commessa: appena arrivano, la bozza ancora
    // intatta si compila (nome, venduto, % dal cantiere ma mai sotto il SAL
    // precedente). Se nel frattempo l'ufficio ha scritto qualcosa, non si tocca.
    const numero=numeroNuovoSal((installments??[]).find(i=>i.id===rata)??null,salList);
    void queryClient.fetchQuery({queryKey:chiaveFasi,queryFn:leggiFasi}).then(fasi=>{
      if(draftRevision.current!==apertura)return;
      const prec=percentualiPrecedenti(numero,salList);
      const daFasi=vociDalleFasi(fasi,prec);
      if(!daFasi.length)return;
      draftRevision.current++;revisioneIntatta.current=draftRevision.current;setVoci(daFasi);nascondiInvariate(daFasi,prec);
    }).catch(()=>{/* fasi non disponibili: il modulo lo dice e si compila a mano */});
  };
  /** Riapre una bozza nel modulo, con le voci, la rata, le note e il certificato salvati. */
  const apriModifica=(sal:SalRecord,rataProposta="")=>{
    if(!puoFareSal || blocked || sal.stato!=="bozza")return;
    const cert=certificatoDelSal(sal.sal_certificati);
    const testo=(n:unknown)=>n==null || !Number.isFinite(Number(n)) ? "" : String(Number(n)).replace(".",",");
    const campi=cert && campiDelCertificatoSalvato(cert,{precedente:certificatoPrecedente(sal,salList),giaMaturato:maturatoPrecedente(sal,salList),anticipazione,contratto:orderTotalAmount,ritenutaContratto});
    const salvate=(sal.sal_voci??[]) as unknown as VoceBozza[];
    draftRevision.current++;const apertura=draftRevision.current;revisioneIntatta.current=apertura;
    setInModifica({id:sal.id,numero:sal.numero_sal,haCertificato:!!cert});
    setNote(sal.note??"");setRataCollegata(sal.installment_id??rataProposta);setVoci(vociDaBozza(salvate));
    setReview(false);setRettifica(false);setFormError("");setFasiInvariate(new Set());setMostraTutte(true);
    setConCertificato(!!cert);setCertRitenuta(cert ? testo(cert.ritenuta_pct) : "");setCertAltre(testo(campi?.altreDetrazioni));
    setCertRecupero(testo(campi?.recupero));setCertNota(cert?.altre_detrazioni_nota ?? "");setCertArrotonda(campi ? campi.arrotonda : null);setCertVarianti(campi?.varianti ?? null);
    setDialogOpen(true);
    // Le fasi danno solo i pesi delle sottofasi, che la bozza non conserva: le percentuali restano quelle salvate.
    void queryClient.fetchQuery({queryKey:chiaveFasi,queryFn:leggiFasi}).then(fasi=>{
      if(draftRevision.current!==apertura)return;
      setVoci(vociDaBozza(salvate,vociSalDaFasi(fasi,percentualiPrecedenti(sal.numero_sal,salList))));
    }).catch(()=>{/* senza fasi i pesi restano 1: le percentuali salvate non cambiano */});
  };
  /** X, Esc e «Annulla»: senza niente da perdere si esce, altrimenti si chiede. Un clic fuori non chiude. */
  const chiudiModulo=async()=>{
    if(saving.current || createSalMutation.isPending)return;
    if(draftRevision.current!==revisioneIntatta.current && !(await confirm({
      title:tr("Uscire senza salvare?"),description:tr("Le modifiche al verbale non salvate si perdono."),
      confirmLabel:tr("Esci senza salvare"),cancelLabel:tr("Continua a scrivere"),
    })))return;
    draftRevision.current++;setDialogOpen(false);
  };
  const reviewDraft=()=>{
    try{
      prepareSalLines(voci,orderTotalAmount);
      // Anche il dettaglio: una quantità che non si legge passava al riepilogo con la % di prima, e fermava solo il salvataggio.
      voci.forEach((v,i)=>{if(v.sottofasi?.length)preparaSottofasi(v.sottofasi,nomeVoceSal(v.descrizione,i));});
      setFormError("");setReview(true);
    }catch(e){setFormError(e instanceof Error ? e.message : tr("Controlla le voci del SAL."));setMostraTutte(true);}
    inCima();
  };

  // ── Le azioni sul verbale, sempre dopo una conferma ─────────────────
  const avanzaStato=async(sal:SalRecord)=>{
    const prossimo=prossimoStatoSal(sal.stato);
    if(!prossimo)return;
    const emette=prossimo.stato==="emesso";
    if(await confirm({
      title:emette ? tr("Emettere il SAL #{n}?", { n: sal.numero_sal }) : tr("Registrare l'approvazione del SAL #{n}?", { n: sal.numero_sal }),
      description:emette ? tr("Il verbale esce dalla bozza. La rata può maturare secondo la regola aziendale, ma non viene creata una fattura, inviata un'email o registrato un incasso.") : tr("Registra solo un'approvazione realmente ottenuta. Questo comando non appone la firma del cliente e può far maturare la rata collegata."),
      confirmLabel:tr(prossimo.etichetta),
    }))cambiaStato.mutate({id:sal.id,stato:prossimo.stato});
  };
  const eliminaSal=async(sal:SalRecord)=>{
    if(await confirm({
      title:tr("Eliminare il SAL #{n}?", { n: sal.numero_sal }),
      description:tr("Lo stato avanzamento lavori verrà rimosso definitivamente. L'operazione non può essere annullata."),
      confirmLabel:tr("Elimina"),variant:"destructive",
    }))deleteSalMutation.mutate(sal.id);
  };
  const mandaInFirma=(sal:SalRecord)=>{
    // Gli stessi numeri della riga: questo SAL, non il cumulativo del certificato.
    const prima=salList.find((x)=>x.numero_sal<sal.numero_sal && x.stato!=="bozza");
    setSignatureUrl({salId:sal.id,numeroSal:sal.numero_sal,riepilogo:riepilogoSalPerFirma({
      totale:sal.importo_totale,precedente:maturatoPrecedente(sal,salList),certificato:certificatoDelSal(sal.sal_certificati),
      certificatoPrima:certificatoDelSal(prima?.sal_certificati),haPrima:!!prima,
    })});
  };
  /** La rata prende il valore del SAL e il saldo la differenza: senza, il piano non torna più al totale del contratto. */
  const allineaRata=async(rata:Installment,proposta:number)=>{
    const nuove=(installments ?? []).map((r)=>(r.id===rata.id ? {...r,amount:proposta,importo_da_misurare:false} : r));
    const saldo=saldoDaAllineare(nuove,Math.round(totalWithVat*100)/100,costoDaSottrarreAlSaldo(financingCost,financingCostMode));
    const daCambiare=saldo && !nuove.find((r)=>r.id===saldo.id)?.documento_fiscale_id ? saldo : null;
    if(!(await confirm({
      title:tr("Portare la rata a {importo}?", { importo: formatCurrency(proposta) }),
      description:[
        tr("La quota nuova di questo SAL vale {importo} con l'IVA. Verifica separatamente approvazione, acconti e fatture già emesse. Le provvigioni sulla rata si ricalcolano sul nuovo importo.", { importo: formatCurrency(proposta) }),
        daCambiare ? tr("Il saldo «{rata}» passa da {prima} a {dopo}: così il piano torna al totale del contratto.", { rata: daCambiare.label, prima: formatCurrency(daCambiare.salvato), dopo: formatCurrency(daCambiare.calcolato) }) : "",
      ].filter(Boolean).join(" "),
      confirmLabel:tr("Cambia la rata"),
    })))return;
    sostituisciRate.mutate(nuove.map((r)=>rataPerServer(daCambiare && r.id===daCambiare.id ? {...r,amount:daCambiare.calcolato} : r)));
  };

  // ── Avanzamento incassi (piano rate della commessa) ─────────────────
  // Stessa matematica di FinancialSummaryReadOnly: il saldo è il residuo del
  // totale ivato al netto delle altre rate e del costo finanziaria.
  const totalWithVat = (orderTotalAmount ?? 0) * (1 + vatRate / 100);
  // Piani a 3+ rate: SAL intermedi e saldo arrivano ENTRAMBI come 'balance'
  // (il tipo rata non conosce altro). Solo l'ULTIMA balance è il residuo
  // calcolato: le intermedie valgono il loro importo — prima ogni riga
  // 'balance' mostrava l'intero residuo (68.000 € su due righe diverse).
  const posSaldoFinale = (installments ?? []).reduce<number | null>(
    (acc, i) => (i.type === "balance" ? Math.max(acc ?? i.position, i.position) : acc),
    null,
  );
  const isSaldoFinale = (i: { type: string; position: number }) =>
    i.type === "balance" && i.position === posSaldoFinale;
  const sommaAltreRate = (installments ?? [])
    .filter((i) => !isSaldoFinale(i))
    .reduce((s, i) => s + i.amount, 0);
  const balanceAmount = Math.max(0, totalWithVat - sommaAltreRate - costoDaSottrarreAlSaldo(financingCost, financingCostMode));
  const oggi = new Date();
  oggi.setHours(0, 0, 0, 0);
  const recapRows = (installments ?? [])
    .map((inst) => ({ inst, amount: inst.documento_quota_lorda != null ? Number(inst.documento_quota_lorda) : isSaldoFinale(inst) ? balanceAmount : inst.type === "financing" && financingCostMode === "trattenuto" ? Math.max(0, inst.amount - financingCost) : inst.amount }))
    .filter(({ inst, amount }) => amount > 0 || inst.type === "balance")
    .map((row) => ({
      ...row,
      scaduta: !row.inst.is_paid && !!row.inst.expected_date && new Date(row.inst.expected_date) < oggi,
    }));
  const incassato = recapRows.filter((r) => r.inst.is_paid).reduce((s, r) => s + r.amount, 0);
  const incassoTarget = Math.max(0, totalWithVat - costoTrattenuto(financingCost, financingCostMode));
  const incassoPct = incassoTarget > 0 ? Math.round((incassato / incassoTarget) * 100) : 0;
  const rateIncassate = recapRows.filter((r) => r.inst.is_paid).length;
  const fmtDateIt = (d: string) => {
    try { return new Date(d).toLocaleDateString(intlCampo()); } catch { return d; }
  };

  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if(isError || listIssues.length)return <div role="alert" className="rounded-lg border p-4 text-sm space-y-2"><p>{listIssues[0] || tr("Storico SAL non disponibile. Non vengono calcolati importi su uno storico incompleto.")}</p><Button variant="outline" size="sm" onClick={()=>void refetch()}>{tr("Riprova SAL")}</Button></div>;

  const searchSal = salSearch.trim().toLocaleLowerCase("it");
  // Si filtra solo la vista: precedenti, quote e numerazione usano sempre lo storico completo.
  const visibleSal = salList.filter(sal => {
    const rata = installments?.find(i => i.id === sal.installment_id);
    const text = [`SAL ${sal.numero_sal}`, `SAL #${sal.numero_sal}`, fmtDate(sal.data_emissione), sal.data_emissione, STATO_LABELS[sal.stato], sal.note, rata?.label, ...(sal.sal_voci ?? []).map(v => v.descrizione)].join(" ").toLocaleLowerCase("it");
    return (salStatus === "tutti" || salStatus === sal.stato) && (!searchSal || text.includes(searchSal));
  });

  // ── I numeri del riquadro ────────────────────────────────────────────
  const ultimo = salList.find((x) => x.stato !== "bozza");
  // Il contratto è quello della commessa con le varianti approvate; le voci del verbale servono solo se manca.
  const contratto = Number(orderTotalAmount) > 0 ? Number(orderTotalAmount) : (ultimo?.sal_voci ?? []).reduce((t, v) => t + Number(v.importo_contrattuale), 0);
  const eseguito = Number(ultimo?.importo_totale) || 0;
  const certificatiEmessi = salList.filter((s) => s.stato !== "bozza").map((s) => certificatoDelSal(s.sal_certificati)).filter(Boolean);
  const nettoCertificati = certificatiEmessi.reduce((c, x) => c + Math.round(Number(x.netto) * 100), 0) / 100;
  const ritenutaAOggi = Number(certificatiEmessi[0]?.ritenuta) || 0;
  const rateAttese = ratePronte ? rateSalDaEmettere(installments ?? [], salList) : [];

  return (
    <div className="commessa-cost-workspace commessa-sal">
      <RiquadroCommessa vista icona={<FileBarChart2 />} titolo={tr("SAL al cliente")} conteggio={salList.length}
        azioni={<>
          {/* La spiegazione serve la prima volta: sta dietro un pulsante, non in mezzo alla pagina. */}
          <Dialog>
            <DialogTrigger asChild><Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" title={tr("Come funziona il SAL e quando matura la rata")}><CircleHelp className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{tr("Come funziona")}</Button></DialogTrigger>
            <DialogContent className="max-w-xl">
              <DialogHeader><DialogTitle>{tr("Come funziona il SAL e quando matura la rata")}</DialogTitle><DialogDescription className="sr-only">{tr("Il SAL certifica il lavoro eseguito fino a oggi. Non è una fattura né un incasso.")}</DialogDescription></DialogHeader>
              <SalPlanInfo companyId={companyId} installments={installments ?? []} senzaTitolo />
            </DialogContent>
          </Dialog>
          {/* Una bozza alla volta, lo pretende il database: se c'è già, il pulsante la riapre invece di farne un'altra e fallire. */}
          {puoFareSal && (bozzaAperta && !bozzaVecchia
            ? <Button size="sm" disabled={blocked || dialogOpen} onClick={() => apriModifica(bozzaAperta)}><Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{tr("Continua la bozza n. {n}", { n: bozzaAperta.numero_sal })}</Button>
            : <Button size="sm" disabled={blocked || bozzaVecchia} title={bozzaVecchia ? tr("Elimina prima la bozza del SAL n. {n}", { n: bozzaAperta?.numero_sal ?? "" }) : undefined} onClick={() => openComposer()}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />{salList.length === 0 ? tr("Crea verbale") : tr("Nuovo verbale")}</Button>)}
        </>}
        numeri={ultimo && vedeImporti ? <NumeriCosti etichetta={tr("Riepilogo dei SAL")} voci={[
          { titolo: tr("Contratto con i lavori extra"), valore: contratto, nota: tr("IVA esclusa") },
          { titolo: tr("Eseguito a tutto l'ultimo SAL"), valore: eseguito, nota: contratto > 0 ? tr("{pct}% · verbale {n}", { pct: campoSal((eseguito / contratto) * 100, 1), n: ultimo.numero_sal }) : tr("verbale {n}", { n: ultimo.numero_sal }) },
          ...(certificatiEmessi.length > 0 ? [{ titolo: tr("Netto dei certificati"), valore: nettoCertificati, nota: ritenutaAOggi > 0 ? tr("ritenuta a oggi {importo}", { importo: formatCurrency(ritenutaAOggi) }) : undefined }] : []),
          { titolo: tr("Resta da eseguire"), valore: Math.max(0, Math.round((contratto - eseguito) * 100) / 100) },
        ]} /> : undefined}>
        <div className="space-y-3">
      {lavoroPubblico && (
        <div role="note" className="sal-avviso">
          <span>{tr("Lavoro pubblico: libretto delle misure, SAL e certificati di pagamento si fanno nella contabilità del computo.")}</span>
          <ApriComputoCommessa orderId={orderId} />
        </div>
      )}

      {!vedeImporti && (
        <p role="note" className="sal-avviso">
          {tr("I SAL li prepara ed emette chi ha il permesso «Venduto e importi»: qui li vedi con le percentuali, senza importi.")}
        </p>
      )}

      {statoRate === "errore" && vedeImporti && (
        <div role="alert" className="sal-avviso">
          <span>{tr("Le rate non si sono caricate. Finché mancano, SAL e fatture restano fermi: l'acconto da recuperare risulterebbe zero.")}</span>
          {onRiprovaRate && <Button type="button" variant="outline" size="sm" onClick={onRiprovaRate}>{tr("Riprova")}</Button>}
        </div>
      )}

      {/* Avanzamento incassi: riporta qui il piano rate della commessa (lo
          stesso Riepilogo Finanziario di creazione/modifica) così lo stato
          finanziario è visibile direttamente nella sezione SAL. */}
      {showPaymentProgress && vedeImporti && recapRows.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Banknote className="h-4 w-4 text-primary" aria-hidden="true" />
                {tr("Avanzamento incassi")}
              </CardTitle>
              <span className="text-xs text-muted-foreground">
                {tr("{incassate}/{totale} rate incassate", { incassate: rateIncassate, totale: recapRows.length })}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-muted-foreground">
                  {tr("Incassato {incassato} su {totale}", { incassato: formatCurrency(incassato), totale: formatCurrency(incassoTarget) })}
                </span>
                <span className="font-semibold">{Math.min(100, incassoPct)}%</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-green-500 transition-all"
                  style={{ width: `${Math.min(100, incassoPct)}%` }}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              {recapRows.map(({ inst, amount, scaduta }) => (
                <div key={inst.position} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="text-muted-foreground truncate">{inst.label}</span>
                    {(() => {
                      // Il verbale collegato alla rata: quando matura (emesso, o approvato dal
                      // cliente: lo sceglie l'azienda) la rata è MATURATA — via libera alla fattura.
                      const salRata = inst.id ? salList.find((sr) => sr.installment_id === inst.id) : undefined;
                      if (!salRata) return null;
                      return (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            salMaturato(salMatura, salRata.stato)
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
                              : "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200"
                          }`}
                          title={tr("Verbale SAL n. {n} — {stato}", { n: salRata.numero_sal, stato: tr(STATO_LABELS[salRata.stato]) })}
                        >
                          <FileBarChart2 className="h-3 w-3" aria-hidden="true" />
                          SAL {salRata.numero_sal}
                          {salMaturato(salMatura, salRata.stato) ? ` · ${tr("maturata")}` : ""}
                        </span>
                      );
                    })()}
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="font-medium">{formatCurrency(amount)}</span>
                    {inst.is_paid ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-medium text-green-800 dark:bg-green-900/40 dark:text-green-200">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        {inst.paid_date ? tr("Pagato il {data}", { data: fmtDateIt(inst.paid_date) }) : tr("Pagato")}
                      </span>
                    ) : (
                      <span
                        className={
                          scaduta
                            ? "inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-900/50 dark:text-red-300"
                            : "inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800 dark:bg-orange-950/60 dark:text-orange-300"
                        }
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {scaduta ? tr("Scaduta") : tr("Non pagato")}
                        {inst.expected_date ? ` · ${tr("prev. {data}", { data: fmtDateIt(inst.expected_date) })}` : ""}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {tr("Per segnare una rata come pagata usa i bottoni Pagato/Non pagato nel Riepilogo Finanziario (sezione Pagamenti).")}
            </p>
          </CardContent>
        </Card>
      )}

      {/* SAL = rata: il piano rate aspetta questi verbali. «Prepara SAL» apre il verbale già legato alla sua rata. */}
      {rateAttese.length > 0 && (
        <section className="sal-attesi" aria-label={tr("Rate previste al SAL")}>
          <h4>{tr("Rate previste al SAL")}</h4>
          {rateAttese.map((inst) => (
            <div key={inst.id} className="sal-scheda-riga">
              <span>
                {inst.trigger_numero ? tr("SAL n. {n}", { n: inst.trigger_numero }) : "SAL"} <span className="text-muted-foreground">· {inst.label}</span>
              </span>
              <span className="sal-scheda-riga-azioni">
                <strong>{euro(inst.amount)}</strong>
                {/* Con una bozza aperta si finisce prima quella: il pulsante non apriva il SAL della riga. */}
                {puoFareSal && (bozzaAperta && (bozzaVecchia || inst.trigger_numero != null || !!bozzaAperta.installment_id)
                  ? <span className="sal-scheda-perche">{bozzaVecchia ? tr("Elimina prima la bozza del SAL n. {n}", { n: bozzaAperta.numero_sal }) : tr("dopo la bozza n. {n}", { n: bozzaAperta.numero_sal })}</span>
                  : <Button type="button" size="sm" variant="outline" disabled={blocked} onClick={() => openComposer(inst.id ?? "")}>{tr("Prepara SAL")}</Button>)}
              </span>
            </div>
          ))}
        </section>
      )}

      {salList.length === 0 ? (
        <p className="commessa-empty">{puoFareSal ? tr("Nessun verbale. Crea una bozza dalle fasi oppure compila le voci a mano.") : tr("Nessun verbale SAL su questa commessa.")}</p>
      ) : (
        <>
          {(salList.length > 1 || !!salSearch || salStatus !== "tutti") && (
            <div className="commessa-barra">
              <CercaSezione valore={salSearch} onCambia={setSalSearch} etichetta={tr("Cerca verbale SAL")} suggerimento={tr("Cerca numero, data, rata o lavorazione…")} svuota={tr("Cancella ricerca SAL")} />
              <OfficeSelect label={tr("Stato dei verbali SAL")} value={salStatus} onValueChange={setSalStatus} className="sal-stato-filtro" options={[
                { value: "tutti", label: tr("Tutti gli stati ({n})", { n: salList.length }) },
                ...Object.entries(STATO_LABELS).map(([value, label]) => ({ value, label: `${tr(label)} (${salList.filter(s => s.stato === value).length})` })),
              ]} />
              <p role="status" className="sal-conteggio">{tr("{visibili} di {totale} verbali · più recenti prima", { visibili: visibleSal.length, totale: salList.length })}{vedeImporti ? ` · ${tr("importi netti, IVA esclusa")}` : ` · ${tr("importi riservati")}`}</p>
            </div>
          )}
          {visibleSal.length === 0 && <p className="commessa-empty">{tr("Nessun verbale corrisponde ai filtri.")} <Button variant="link" size="sm" className="h-auto p-0" onClick={() => { setSalSearch(""); setSalStatus("tutti"); }}>{tr("Mostra tutti i verbali")}</Button></p>}
          <div className="sal-lista">
            {visibleSal.map((sal) => {
              const precedente = maturatoPrecedente(sal, salList);
              const certificato = certificatoDelSal(sal.sal_certificati);
              const quota = nettoSal(sal.importo_totale, precedente).daFatturare;
              // Quello che il cliente deve pagare per questo SAL: il netto del certificato, se c'è.
              const daPagareOra = certificato ? Number(certificato.netto) : quota;
              const salPrima = salList.find((x) => x.numero_sal < sal.numero_sal && x.stato !== "bozza");
              const nVoci = sal.sal_voci?.length ?? 0;
              const problema = salEmissionIssue(sal, salList);
              const bozzaDaButtare = sal.stato === "bozza" && bozzaVecchia;
              const prossimo = prossimoStatoSal(sal.stato);
              const maturato = salMaturato(salMatura, sal.stato);
              const firma = firmeSal[sal.id];
              const motivoBlocco = motivoCertificatoBloccato(sal, salList, installments ?? []);

              const rata = sal.installment_id ? installments?.find((i) => i.id === sal.installment_id) : undefined;
              const importoRata = rata ? recapRows.find((r) => r.inst.id === rata.id)?.amount ?? rata.amount : 0;
              const fatturaId = rata?.documento_fiscale_id ?? rata?.fattura?.id;
              const fatturaBozza = rata?.fattura?.stato === "bozza";
              const daSal = rataDaSal(daPagareOra, vatRate);
              const proposta = rata && sal.stato !== "bozza" ? rataDaAllineareAlSal({
                rata, saldoFinale: isSaldoFinale(rata), importoMostrato: importoRata, nettoDaFatturare: daPagareOra, aliquotaIva: vatRate,
              }) : null;
              const fatturaDiversa = !!fatturaId && !fatturaBozza && sal.stato !== "bozza" && Math.abs(importoRata - daSal) > 1;
              const daFatturare = ratePronte && permissions.canViewBilling && !!onCreaFattura && maturato && !fatturaId && !rata?.invoice_id && daPagareOra > 0;
              const statiRata = rata ? [
                fatturaId ? fatturaBozza ? tr("fattura in bozza") : rata.fattura?.numero ? tr("fatturata n. {numero}", { numero: rata.fattura.numero }) : tr("fatturata") : "",
                rata.is_paid ? tr("incassata") : maturato ? tr("da incassare") : "",
              ].filter(Boolean) : [];

              const ritenutaDaRegistrare = !!certificato && sal.stato !== "bozza" && Number(certificato.ritenuta) > 0 && permissions.isAdmin && !!salNelRegistro;
              // I metri oltre il contratto si dicono una volta, sul verbale più recente: è cumulativo.
              const oltre = sal.id === salList[0].id ? oltreDelVerbale(sal, vedeImporti) : [];

              return (
                <SalScheda key={sal.id} numero={sal.numero_sal} stato={sal.stato} etichettaStato={tr(STATO_LABELS[sal.stato])}
                  // «Bozza» ed «Emesso» li dice già lo stato: la parola serve solo quando lo stato è andato oltre.
                  data={sal.stato === "bozza" || sal.stato === "emesso" ? fmtDate(sal.data_emissione) : tr("Emesso il {data}", { data: fmtDate(sal.data_emissione) })}
                  dataEstesa={sal.stato === "bozza" ? tr("Bozza del {data}", { data: fmtDate(sal.data_emissione) }) : tr("Emesso il {data}", { data: fmtDate(sal.data_emissione) })}
                  firma={firma ? firma.nome
                    ? tr("Firmato da {nome} il {data}", { nome: firma.nome, data: fmtDate(giornoLocale(firma.il)) })
                    : tr("Firmato dal committente il {data}", { data: fmtDate(giornoLocale(firma.il)) }) : null}
                  nVoci={nVoci}
                  onVoci={(pulsante) => { pulsanteDettaglioSal.current = pulsante; setDettaglioSalId(sal.id); }}
                  importi={vedeImporti ? { cumulativo: sal.importo_totale, precedente, quota } : null}
                  azioni={<>
                    {puoFareSal && sal.stato === "bozza" && !bozzaDaButtare && <Button type="button" variant="outline" size="sm" disabled={blocked || dialogOpen}
                      onClick={() => apriModifica(sal)} title={tr("Riapre la bozza nel modulo: voci, percentuali, note, rata e certificato")}>
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />{tr("Modifica")}</Button>}
                    {puoFareSal && prossimo && <Button type="button" variant="outline" size="sm"
                      disabled={cambiaStato.isPending || blocked || !salMatura || !nVoci || !!problema} onClick={() => void avanzaStato(sal)}>{tr(prossimo.etichetta)}</Button>}
                    {puoFareSal && sal.stato === "emesso" && <Button type="button" variant="outline" size="sm" disabled={blocked} onClick={() => mandaInFirma(sal)}>
                      <PenLine className="h-3.5 w-3.5" aria-hidden="true" />{tr("Manda in firma")}</Button>}
                    <Button type="button" variant="outline" size="sm" onClick={() => setVerbaleDi(sal)} aria-label={tr("Anteprima e stampa SAL")} disabled={!vedeImporti || isExporting}
                      title={!vedeImporti ? tr("Il verbale contiene importi: serve il permesso Venduto e importi.") : tr("Apri le opzioni e l’anteprima del verbale")}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />{tr("Verbale PDF")}</Button>
                  </>}
                  menu={vedeImporti ? <>
                    {puoFareSal && sal.stato === "approvato" && <DropdownMenuItem disabled={blocked} onSelect={() => mandaInFirma(sal)}><PenLine className="mr-2 h-3.5 w-3.5" aria-hidden="true" />{tr("Manda in firma")}</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => setLetteraDi(sal.id)}><Mail className="mr-2 h-3.5 w-3.5" aria-hidden="true" />{tr("Lettera di trasmissione")}</DropdownMenuItem>
                    {/* Quando non si può più cambiare, il perché si legge qui: è il posto dove lo si cerca. */}
                    {puoFareSal && certificato && <DropdownMenuItem className="data-[disabled]:opacity-100 data-[disabled]:text-muted-foreground" disabled={blocked || !!motivoBlocco} onSelect={() => setCertificatoDi(sal.id)}>
                      <Banknote className="mr-2 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{tr("Modifica certificato")}{motivoBlocco && <small className="sal-menu-perche">{tr(motivoBlocco.chiave, motivoBlocco.valori)}</small>}</span>
                    </DropdownMenuItem>}
                    {daFatturare && !rata && <DropdownMenuItem onSelect={() => onCreaFattura?.({ salId: sal.id, rataId: null })}><Receipt className="mr-2 h-3.5 w-3.5" aria-hidden="true" />{tr("Crea fattura")}</DropdownMenuItem>}
                    {puoFareSal && sal.stato === "bozza" && <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={deleteSalMutation.isPending} onSelect={() => void eliminaSal(sal)}><Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />{tr("Elimina SAL")}</DropdownMenuItem>
                    </>}
                  </> : undefined}>
                  {problema && <div className="sal-scheda-riga sal-scheda-avviso">
                    <span>{tr(problema)}</span>
                    {puoFareSal && bozzaDaButtare && <span className="sal-scheda-riga-azioni"><Button type="button" variant="outline" size="sm" disabled={deleteSalMutation.isPending} onClick={() => void eliminaSal(sal)}>{tr("Elimina SAL")}</Button></span>}
                  </div>}
                  {vedeImporti && <CertificatoSal salId={sal.id} orderId={orderId} companyId={companyId} numero={sal.numero_sal} cumulativo={sal.importo_totale}
                    certificato={certificato}
                    precedente={certificatoPrecedente(sal, salList)}
                    giaMaturato={precedente}
                    bloccato={!!motivoBlocco}
                    inModifica={certificatoDi === sal.id} onModifica={(aperto) => setCertificatoDi(aperto ? sal.id : null)}
                    avvisoSenza={anticipazione > 0 && quota > 0 ? tr("C'è un acconto di {importo} senza IVA già fatturato o incassato: senza certificato questo SAL lo fattura una seconda volta.", { importo: formatCurrency(anticipazione) }) : null}
                    opzioni={{ anticipazione, contratto: orderTotalAmount, ritenutaContratto }}
                    periodo={{ quota, certificatoPrima: certificatoDelSal(salPrima?.sal_certificati), haPrima: !!salPrima }}
                    aliquotaIva={vatRate}
                    notaRitenuta={ritenutaDaRegistrare && salNelRegistro?.has(sal.id) ? tr("Ritenuta nel registro «Ritenute a garanzia»: torna allo svincolo.") : undefined}
                    puoModificare={puoFareSal && !blocked} />}
                  {ritenutaDaRegistrare && !salNelRegistro?.has(sal.id) && <div className="sal-scheda-riga sal-scheda-avviso">
                    <span>{tr("La ritenuta di questo SAL non è nel registro delle ritenute: senza, nessuno ricorda di farsela restituire.")}</span>
                    <span className="sal-scheda-riga-azioni"><Button type="button" size="sm" variant="outline" disabled={registraRitenuta.isPending} onClick={() => registraRitenuta.mutate(sal.id)}>{tr("Registra la ritenuta")}</Button></span>
                  </div>}
                  {/* La rata certificata da questo verbale (SAL = rata): a che punto è, e cosa resta da fare. */}
                  {vedeImporti && rata && <div className="sal-scheda-riga">
                    <span>{[tr("Rata «{rata}»: {importo} · IVA inclusa", { rata: rata.label, importo: formatCurrency(importoRata) }), ...statiRata].join(" · ")}</span>
                    {fatturaDiversa && <span className="sal-scheda-perche">{tr("La fattura è di {fattura}; il SAL con l'IVA vale {sal}: differenza {differenza}.", { fattura: formatCurrency(importoRata), sal: formatCurrency(daSal), differenza: formatCurrency(Math.abs(importoRata - daSal)) })}</span>}
                    <span className="sal-scheda-riga-azioni">
                      {puoFareSal && proposta !== null && <Button type="button" variant="outline" size="sm" disabled={sostituisciRate.isPending} onClick={() => void allineaRata(rata, proposta)}>
                        {tr("Imposta la rata a {importo}", { importo: formatCurrency(proposta) })}</Button>}
                      {permissions.canViewBilling && fatturaId && (onApriBozzaFattura && fatturaBozza
                        ? <Button type="button" variant="outline" size="sm" onClick={() => onApriBozzaFattura(fatturaId)}><Receipt className="h-3.5 w-3.5" aria-hidden="true" />{tr("Apri fattura")}</Button>
                        : <Button asChild variant="outline" size="sm"><Link to={`/azienda/documenti/${fatturaId}/dettaglio`}><Receipt className="h-3.5 w-3.5" aria-hidden="true" />{tr("Apri fattura")}</Link></Button>)}
                      {daFatturare && <Button type="button" variant="outline" size="sm" onClick={() => onCreaFattura?.({ salId: sal.id, rataId: rata.id ?? null })}><Receipt className="h-3.5 w-3.5" aria-hidden="true" />{tr("Crea fattura")}</Button>}
                    </span>
                  </div>}
                  {oltre.length > 0 && <div className="sal-scheda-riga sal-scheda-avviso">
                    <span>{oltre.slice(0, 3).map(({ nome, o }) => <span key={nome} className="block">{`${nome}: ${fraseOltre(o)}`}</span>)}</span>
                    {onApriVarianti && <span className="sal-scheda-riga-azioni"><Button type="button" variant="outline" size="sm" onClick={onApriVarianti}>{tr("Vai ai lavori extra")}</Button></span>}
                  </div>}
                </SalScheda>
              );
            })}
          </div>
        </>
      )}
        </div>
      </RiquadroCommessa>

      {dettaglioSal && (
        <Dialog open onOpenChange={(aperto) => { if (!aperto) setDettaglioSalId(null); }}>
          <DialogContent ampiezza="modulo" struttura="contenuta" className="sal-record-dialog gap-0 p-0"
            onCloseAutoFocus={(event) => {
              if (pulsanteDettaglioSal.current?.isConnected) {
                event.preventDefault();
                pulsanteDettaglioSal.current.focus();
              }
            }}>
            <DialogHeader className="border-b px-4 py-3 pr-11">
              <DialogTitle>{tr("Voci del verbale · SAL n. {n}", { n: dettaglioSal.numero_sal })}</DialogTitle>
              <DialogDescription>
                {tr(STATO_LABELS[dettaglioSal.stato])} · {fmtDate(dettaglioSal.data_emissione)} · {tr(dettaglioSal.sal_voci.length === 1 ? "{n} voce" : "{n} voci", { n: dettaglioSal.sal_voci.length })}
              </DialogDescription>
            </DialogHeader>
            <SalRecordPhases key={dettaglioSal.id} fasi={dettaglioSal.sal_voci} totale={dettaglioSal.importo_totale}
              precedente={precedenteDettaglio} fasiPrecedenti={salPrimaDelDettaglio ? salPrimaDelDettaglio.sal_voci ?? [] : null}
              certificato={vedeImporti ? certificatoDelSal(dettaglioSal.sal_certificati) : null}
              certificatoPrima={vedeImporti ? certificatoDelSal(salPrimaDelDettaglio?.sal_certificati) : null}
              pdfInCorso={isExporting}
              onScaricaPdf={(formato) => void handleExportPdf(dettaglioSal, [], [], formato, true)}
              nota={dettaglioSal.note} vedeImporti={vedeImporti} />
          </DialogContent>
        </Dialog>
      )}

      <LetteraSalCommessa orderId={orderId} salId={letteraDi} verbali={salList} valoreContratto={orderTotalAmount ?? null}
        puoModificare={puoFareSal} onChiusa={() => setLetteraDi(null)} />

      {/* Il modulo del verbale: testata, i tre numeri sempre in vista, le lavorazioni e il pagamento. */}
      <Dialog open={dialogOpen} onOpenChange={open=>{if(!open)void chiudiModulo();}}>
        {/* Il fuoco parte dalla finestra: cadeva su «Suggerisci AI», e un Invio di troppo la faceva partire. */}
        <DialogContent ampiezza="modulo" className="sal-draft-dialog max-h-[90dvh] flex flex-col overflow-hidden p-0" onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => { e.preventDefault(); (e.target as HTMLElement | null)?.focus({ preventScroll: true }); }}>
          <DialogHeader className="shrink-0 flex-row flex-wrap items-center gap-x-5 gap-y-1 space-y-0 border-b px-4 py-3 pr-11 text-left">
            <DialogTitle className="text-base">
              {review ? tr("Controlla il SAL") : inModifica ? tr("Modifica la bozza del SAL n. {n}", { n: inModifica.numero }) : tr("Nuova bozza SAL")}
            </DialogTitle>
            <DialogDescription className="sr-only">{tr("Compila i lavori eseguiti fino a oggi, poi controlla e salva il verbale.")}</DialogDescription>
            <ol aria-label={tr("Passaggi del verbale SAL")} className="sal-draft-steps">
              <li aria-current={!review ? 'step' : undefined}><span>1</span> {tr("Lavorazioni")}</li>
              <li aria-current={review ? 'step' : undefined}><span>2</span> {tr("Riepilogo e salvataggio")}</li>
            </ol>
          </DialogHeader>

          {/* Fuori dalla parte che scorre: in fondo al modulo non si vedeva, e il pulsante sembrava non fare niente. */}
          {formError && <p role="alert" className="sal-draft-errore">{formError}</p>}
          <div className="sal-draft-corpo">
          {/* Come nel rapportino: a sinistra il conto e l'indice delle fasi, a destra le voci da compilare. */}
          <aside className="sal-draft-lato">
          <div role="group" className="sal-draft-overview" aria-label={tr("Riepilogo economico del verbale")}>
            <div><span>{tr("Eseguito a oggi")}</span><strong>{formatCurrency(totalDialogImporto)}</strong><small>{tr("Tutti i lavori, dall’inizio")}</small></div>
            <div data-segno="−"><span>{tr("Già riconosciuto")}</span><strong>{formatCurrency(precedenteNuovo)}</strong><small>{tr("Nei SAL precedenti")}</small></div>
            <div data-segno="=" data-rettifica={nuoviLavori < 0}><span>{tr("Nuovi lavori")}</span><strong>{formatCurrency(nuoviLavori)}</strong><small>{nuoviLavori < 0 ? tr("In calo") : tr("In questo SAL")}</small></div>
            <div data-rettifica={daPagare !== null && daPagare < 0}><span>{daPagare !== null && daPagare < 0 ? tr("Rettifica") : tr("Da pagare per questo SAL")}</span><strong>{daPagare === null ? tr("Da verificare") : formatCurrency(daPagare)}</strong><small>{tr("IVA esclusa")}</small></div>
          </div>
            {!review && <>
            {Math.round(totalDialogImporto * 100) > Math.round(orderTotalAmount * 100) && orderTotalAmount > 0 && <p role="alert" className="rounded-lg border p-3 text-sm text-orange-800 dark:text-orange-300">{tr("Le voci riconoscono {differenza} in più rispetto al contratto netto di {contratto}. Verifica gli importi delle fasi e gli eventuali lavori extra prima di emettere il SAL.", { differenza: formatCurrency(totalDialogImporto - orderTotalAmount), contratto: formatCurrency(orderTotalAmount) })}</p>}

            {orderTotalAmount > 0 && contrattualeVoci < orderTotalAmount - .01 && <p className="sal-contract-gap" role="note">{tr("{importo} del contratto netto ancora da ripartire nelle lavorazioni. Verifica gli importi prima dell’emissione.", { importo: formatCurrency(orderTotalAmount - contrattualeVoci) })}</p>}
            {fasiRidotteDa !== null && contrattualeVoci <= orderTotalAmount + .01 && <p className="sal-contract-gap" role="note">{tr("Le lavorazioni valevano {pieno}, il contratto è di {contratto}: gli importi sono già ridotti per rientrare nel contratto.", { pieno: formatCurrency(fasiRidotteDa), contratto: formatCurrency(orderTotalAmount) })}</p>}
            {/* Le voci valgono più del contratto ma i lavori riconosciuti ancora no: prima lo si scopriva solo al salvataggio. */}
            {orderTotalAmount > 0 && contrattualeVoci > orderTotalAmount + .01 && Math.round(totalDialogImporto * 100) <= Math.round(orderTotalAmount * 100) && <p className="sal-contract-gap" data-avviso role="note">{tr("Le voci valgono {differenza} in più del contratto con i lavori extra approvati ({contratto}): correggi gli importi, altrimenti il verbale non si salva.", { differenza: formatCurrency(contrattualeVoci - orderTotalAmount), contratto: formatCurrency(orderTotalAmount) })}</p>}
            {/* Un numero negativo da solo spaventa e non spiega: si dice perché e che cosa fare. */}
            {nuoviLavori < 0 && <p className="sal-contract-gap" data-avviso role="note">{precedentiVoci.numero !== null && !voci.some((v) => percentualePrecedenteVoce(v, precedentiVoci) !== null)
              ? tr("Il SAL n. {numero} non era diviso in queste lavorazioni, quindi il confronto è solo sul totale: a oggi riconosci {importo} in meno. Controlla le percentuali, o prosegui se è una rettifica.", { numero: precedentiVoci.numero, importo: formatCurrency(-nuoviLavori) })
              : tr("A oggi riconosci {importo} in meno dei SAL precedenti. Controlla le percentuali, o prosegui se è una rettifica.", { importo: formatCurrency(-nuoviLavori) })}</p>}
            </>}
            <div ref={setIndiceFasi} hidden={review} className="sal-draft-indice" />
          </aside>
          <div ref={corpoModulo} className="sal-draft-centro">
          <fieldset hidden={review} className="space-y-4 min-w-0" disabled={review || createSalMutation.isPending || !puoFareSal}>

            {/* Voci */}
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div><h3 className="text-sm font-semibold">{tr("Lavorazioni da certificare")}</h3><p className="text-xs text-muted-foreground">{tutteInvariate
                  ? tr("Niente è cambiato dal SAL n. {numero}: aggiorna qui sotto le quantità o le percentuali di oggi.", { numero: precedentiVoci.numero ?? "" })
                  : tr("Aggiorna le quantità o le percentuali. Gli importi sono al netto dell’IVA.")}</p></div>
                <div className="flex items-center gap-1 flex-wrap max-sm:w-full max-sm:flex-nowrap max-sm:[&>button]:min-w-0 max-sm:[&>button]:flex-auto max-sm:[&>button]:gap-1 max-sm:[&>button]:px-1.5 max-sm:[&>button]:text-[13px]">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={async () => { if(!fasiSal.length)return;
                      const hasInput=voci.some(v=>v.descrizione.trim() || v.importo_contrattuale.trim());
                      if(hasInput && !(await confirm({title:tr("Sostituire le voci della bozza?"),description:tr("I dati già scritti saranno sostituiti dalle lavorazioni della commessa."),confirmLabel:tr("Usa le fasi")})))return;
                      const v=vociDalleFasi(fasiSal,precedentiVoci);draftRevision.current++;setVoci(v);nascondiInvariate(v,precedentiVoci); }}
                    disabled={fasiSal.length === 0}
                    className="gap-1"
                    title={tr("Compila le voci dalle fasi di lavorazione: descrizione e % di avanzamento dichiarate in cantiere")}
                  >
                    <ListChecks className="h-3.5 w-3.5" />
                    {tr("Dalle fasi")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => aiSuggestMutation.mutate()}
                    disabled={aiSuggestMutation.isPending}
                    className="gap-1"
                    title={tr("Suggerisci voci e % avanzamento dall'AI")}
                  >
                    {aiSuggestMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    {tr("Suggerisci AI")}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={addVoce}>
                    <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" /> {tr("Aggiungi voce")}
                  </Button>
                </div>
              </div>
              {fasiError && <p role="alert" className="text-xs text-destructive">{tr("Fasi non disponibili: compila a mano o")} <button type="button" className="underline" onClick={()=>void refetchFasi()}>{tr("riprova le fasi")}</button>.</p>}

              {!tutteInvariate && vociNascoste > 0 && (
                <p className="sal-contract-gap">
                  {vociNascoste === 1 ? tr("1 voce è uguale al SAL n. {numero}: restano nel verbale con gli stessi importi. Puoi aprirle dalla colonna delle fasi.", { numero: precedentiVoci.numero ?? "" }) : tr("{n} voci sono uguali al SAL n. {numero}: restano nel verbale con gli stessi importi. Puoi aprirle dalla colonna delle fasi.", { n: vociNascoste, numero: precedentiVoci.numero ?? "" })}
                </p>
              )}
              <SalDraftPhases key={`${formError ? "errore" : "bozza"}-${voci.length}`} lines={voci} previous={precedentiVoci} unchanged={fasiInvariate} showAll={mostraTutte}
                onShowAll={() => setMostraTutte(true)} onChange={updateVoce} onSubphaseChange={updateSottofase} onRemove={removeVoce}
                periodo={periodoDaiGiorni.data} indice={indiceFasi} />
            </div>

            {/* Sempre aperta (22/12/2026): chiusa dietro una freccia nascondeva il motivo per cui il SAL non si salvava. */}
            <section className="sal-payment-settings" aria-labelledby="sal-pagamento-titolo">
              <h3 id="sal-pagamento-titolo">{tr("Pagamento, ritenute e note")}</h3>
            {/* Rata certificata: il piano rate nasce dagli importi del
                contratto, e ogni verbale SAL matura la sua rata. Facoltativo
                per non bloccare chi usa i SAL come soli documenti. */}
            {(installments ?? []).length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs">{tr("Rata collegata")} <span className="font-normal text-muted-foreground">· {tr("facoltativa")}</span></Label>
                <div className="sal-rate">
                  <button type="button" aria-pressed={rataCollegata === ""} onClick={() => impostaRata("")} className={rataCollegata === "" ? "sal-rata font-medium" : "sal-rata"}>{tr("Nessuna")}</button>
                  {recapRows.map(({ inst, amount }) => {
                    const altroSal = salDellaRata(inst.id);
                    const scelta = !!inst.id && rataCollegata === inst.id;
                    // Una rata già incassata o fatturata si può collegare, ma chi compila lo deve vedere.
                    const segni = [
                      rataSuggerita && rataSuggerita === inst.id ? tr("suggerita dal piano") : "",
                      altroSal ? tr("SAL n. {n}", { n: altroSal.numero_sal }) : "",
                      inst.is_paid ? tr("incassata") : inst.documento_fiscale_id ? tr("fatturata") : "",
                    ].filter(Boolean);
                    return (
                      <button
                        key={inst.position}
                        type="button"
                        aria-pressed={scelta}
                        title={!inst.id ? tr("Salva prima il piano rate.") : altroSal ? tr("Già collegata al SAL n. {n}", { n: altroSal.numero_sal }) : tr("Collega questa rata al verbale")}
                        disabled={!inst.id || !!altroSal}
                        onClick={() => { if (inst.id) impostaRata(inst.id); }}
                        className={scelta ? "sal-rata font-medium" : "sal-rata"}
                      >
                        {inst.label} · {formatCurrency(amount)}{segni.map((s) => <span key={s}> · {s}</span>)}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">{recapRows.every(({ inst }) => !inst.id || !!salDellaRata(inst.id)) ? tr("Le rate sono già collegate ai verbali o non ancora salvate. Puoi proseguire senza rata.") : tr("Puoi collegare una rata del piano anche quando il verbale nasce dalle lavorazioni.")}</p>
              </div>
            )}

            {rataScelta && <p className="text-xs text-muted-foreground">
              {tr("SAL n. {numero}. La rata «{rata}» vale {importo} IVA inclusa.", { numero: numeroNuovo, rata: rataScelta.label, importo: formatCurrency(recapRows.find(r => r.inst.id === rataScelta.id)?.amount ?? rataScelta.amount) })}
            </p>}

            {/* Certificato di pagamento: nello stesso modulo, non più un passaggio a parte (lotto C). */}
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={conCertificato} onChange={(e) => {draftRevision.current++;setConCertificato(e.target.checked);}} />
                {tr("Certificato di pagamento")}
              </label>
              {!conCertificato && anticipazione > 0 && <p className="text-xs text-orange-800 dark:text-orange-300">{tr("C'è un acconto di {importo} senza IVA già fatturato o incassato: senza certificato questo SAL lo fattura una seconda volta.", { importo: formatCurrency(anticipazione) })}</p>}
              {conCertificato && (
                <>
                  <div className="sal-certificate-layout"><div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="cert-nuovo-ritenuta" className="text-xs">{tr("Ritenuta di garanzia %")}</Label>
                      <Input id="cert-nuovo-ritenuta" inputMode="decimal" className="h-8 text-sm" value={certRitenuta} aria-invalid={ritenutaTroppoAlta || undefined}
                        placeholder={campoSal(Number(certificatoCalcolato?.ritenuta_pct ?? certificatoPrima?.ritenuta_pct ?? ritenutaContratto ?? 0))}
                        onChange={(e) => {draftRevision.current++;setCertRitenuta(e.target.value);}} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cert-nuovo-recupero" className="text-xs">{tr("Recupero acconto (totale a oggi)")}</Label>
                      <Input id="cert-nuovo-recupero" inputMode="decimal" className="h-8 text-sm" value={certRecupero}
                        placeholder={campoSal(Number(certificatoCalcolato?.recupero_anticipazione ?? 0))}
                        onChange={(e) => {draftRevision.current++;setCertRecupero(e.target.value);}} />
                      {recuperoFuoriCalcolo && <button type="button" className="sal-usa-calcolo" onClick={() => {draftRevision.current++;setCertRecupero("");}}>{tr("Usa il calcolo: {importo}", { importo: formatCurrency(recuperoDalCalcolo) })}</button>}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cert-nuovo-altre" className="text-xs">{tr("Altre detrazioni (totale a oggi)")}</Label>
                      <Input id="cert-nuovo-altre" inputMode="decimal" className="h-8 text-sm" value={certAltre}
                        placeholder={campoSal(Number(certificatoPrima?.altre_detrazioni ?? 0))}
                        onChange={(e) => {draftRevision.current++;setCertAltre(e.target.value);}} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cert-nuovo-nota" className="text-xs">{tr("Motivo delle detrazioni")}</Label>
                      <Input id="cert-nuovo-nota" className="h-8 text-sm" value={certNota} placeholder={certificatoPrima?.altre_detrazioni_nota ?? ""}
                        onChange={(e) => {draftRevision.current++;setCertNota(e.target.value);}} />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    <span className="mr-1 text-muted-foreground">{tr("Arrotonda il netto")}</span>
                    {([0, 10, 100] as const).map((passo) => (
                      <button key={passo} type="button" aria-pressed={arrotondamento === passo}
                        onClick={() => {draftRevision.current++;setCertArrotonda(passo);}}
                        className={`rounded-md border px-2 py-1 ${arrotondamento === passo ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted"}`}>
                        {passo === 0 ? tr("No") : tr("a {n} €", { n: passo })}
                      </button>
                    ))}
                  </div>
                  </div><div className="sal-certificate-calculation">
                  {certificatoNuovo ? (
                    <dl aria-label={tr("Certificato di pagamento")} className="space-y-0.5 text-sm">
                      {([
                        [tr("Lavori a tutto il SAL"), certificatoNuovo.lavori_contrattuali + certificatoNuovo.varianti],
                        [tr("Ritenuta {pct}%", { pct: certificatoNuovo.ritenuta_pct.toLocaleString(intlCampo()) }), -certificatoNuovo.ritenuta],
                        ...(certificatoNuovo.recupero_anticipazione > 0 ? [[tr("Recupero anticipazione"), -certificatoNuovo.recupero_anticipazione] as [string, number]] : []),
                        ...(certificatoNuovo.altre_detrazioni > 0 ? [[tr("Altre detrazioni"), -certificatoNuovo.altre_detrazioni] as [string, number]] : []),
                        [tr("Acconti già certificati"), -certificatoNuovo.acconti_precedenti],
                        ...(Number(certificatoNuovo.rinviato) > 0 ? [[tr("Rinviato al prossimo certificato"), -Number(certificatoNuovo.rinviato)] as [string, number]] : []),
                      ] as Array<[string, number]>).map(([t, v]) => (
                        <div key={t} className="flex justify-between text-muted-foreground"><dt>{t}</dt><dd className="tabular-nums">{formatCurrency(v)}</dd></div>
                      ))}
                      <div className="flex justify-between font-semibold"><dt>{tr("Netto del certificato")}</dt><dd className="tabular-nums">{formatCurrency(certificatoNuovo.netto)}</dd></div>
                      <div className="flex justify-between text-muted-foreground"><dt>{tr("Con l'IVA {pct}%", { pct: campoSal(vatRate) })}</dt><dd className="tabular-nums">{formatCurrency(rataDaSal(certificatoNuovo.netto, vatRate))}</dd></div>
                    </dl>
                  ) : !review && <div role="alert" className="space-y-2 text-xs text-destructive"><p>{motivoCertificato}</p>{togliCertificato}</div>}
                  </div></div>
                  {anticipazione > 0 && <p className="text-[11px] text-muted-foreground">{tr("Acconto già fatturato o incassato: {importo} senza IVA. Si recupera in proporzione ai lavori, così all'ultimo SAL è tolto tutto.", { importo: formatCurrency(anticipazione) })}</p>}
                  {!certificatoPrima && !(ritenutaContratto ?? 0) && !ritenutaScritta && <p className="text-[11px] text-muted-foreground">{tr("Il contratto non dice una ritenuta di garanzia: scrivila se l'avete concordata.")}</p>}
                  <p className="text-[11px] text-muted-foreground">{certificatoPrima ? tr("Gli acconti sono il netto dei certificati prima: non si riscrivono a mano. Quello che l'arrotondamento toglie torna nel certificato dopo.") : tr("Gli acconti sono il netto dei certificati prima (o il cumulativo dei SAL emessi): non si riscrivono a mano. Quello che l'arrotondamento toglie torna nel certificato dopo.")}</p>
                </>
              )}
            </div>

            {/* Note */}
            <div className="space-y-1.5">
              <Label htmlFor="sal-notes" className="text-xs">{tr("Note SAL · visibili al cliente")}</Label>
              <Textarea
                id="sal-notes"
                value={note}
                onChange={(e) => {draftRevision.current++;setNote(e.target.value);}}
                placeholder={tr("Condizioni o annotazioni per il cliente. Non inserire costi o note riservate.")}
                rows={2}
                className="resize-none"
              />
            </div>
            </section>
          </fieldset>
          {review && <section aria-label={tr("Controllo del verbale SAL")} className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{tr("SAL n. {numero} · Verifica prima di salvare", { numero: numeroNuovo })}</h3>
              <Button type="button" variant="outline" size="sm" disabled={createSalMutation.isPending} onClick={()=>{setReview(false);setRettifica(false);inCima();}}>{tr("Modifica bozza")}</Button>
            </div>
            {/* Prima di tutto quello che tiene spenti i pulsanti: in fondo alla tabella non lo si vedeva. */}
            {vociInDiscesa.length > 0 && (
              <div role="alert" className="space-y-2 rounded-lg border p-3 text-sm text-orange-800 dark:text-orange-300">
                <p className="font-medium">{tr("Queste voci scendono sotto il SAL n. {numero}:", { numero: precedentiVoci.numero ?? "" })}</p>
                <ul className="list-disc pl-5 text-xs">
                  {vociInDiscesa.map((d, i) => <li key={i}>{tr("{voce}: dal {prima}% al {dopo}%", { voce: d.descrizione, prima: virgola(d.precedente), dopo: virgola(d.attuale) })}</li>)}
                </ul>
                <p className="text-xs">{tr("Il verbale è cumulativo: abbassare una voce riduce il già certificato. Salvalo solo se è una rettifica.")}</p>
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input type="checkbox" checked={rettifica} onChange={(e) => setRettifica(e.target.checked)} disabled={createSalMutation.isPending} />
                  {tr("È una rettifica: le percentuali più basse sono corrette")}
                </label>
              </div>
            )}
            <div className="sal-review-payment">
              {/* Il motivo per intero, non «torna indietro e controlla»: qui i pulsanti di salvataggio sono spenti per questo. */}
              {motivoCertificato && <div className="space-y-2 text-destructive"><p>{motivoCertificato}</p>{togliCertificato}</div>}
              {/* Lavori e netto stanno già nei tre numeri in alto: qui solo che cosa c'è in mezzo. */}
              {(detrazioni.length > 0 || (daPagare !== null && daPagare >= 0)) && <dl className="sal-conto" aria-label={tr("Calcolo del pagamento del periodo")}>
                {detrazioni.map(({ chiave, valori, amount }) => <div key={chiave}><dt>{tr(chiave, valori)}</dt><dd>{amount > 0 ? "+" : "−"} {formatCurrency(Math.abs(amount))}</dd></div>)}
                {daPagare !== null && daPagare >= 0 && <div className="sal-conto-netto"><dt>{tr("Con IVA {pct}%", { pct: campoSal(vatRate) })}</dt><dd>{formatCurrency(rataDaSal(daPagare, vatRate))}</dd></div>}
              </dl>}
              <p><strong>{tr("Rata collegata:")}</strong> {rataScelta ? `${rataScelta.label} · ${tr("{importo} IVA inclusa", { importo: formatCurrency(recapRows.find(r => r.inst.id === rataScelta.id)?.amount ?? rataScelta.amount) })}` : tr("Nessuna")}</p>
              {note && <p className="whitespace-pre-wrap">{note}</p>}
            </div>
            <div className="sal-phase-table-scroll"><table className="sal-phase-table sal-review-table"><thead><tr><th>{tr("Lavorazione")}</th><th>{tr("SAL precedente")}</th><th>{tr("A oggi")}</th><th>{tr("Eseguito netto")}</th></tr></thead>
              <tbody>{voci.map((v, i) => {
                const prima = percentualePrecedenteVoce(v, precedentiVoci);
                return <tr key={i}><td>{v.descrizione}{!!v.sottofasi?.length && <small className="block text-muted-foreground">{tr(v.sottofasi.length === 1 ? "{n} voce nel verbale" : "{n} voci nel verbale", { n: v.sottofasi.length })}</small>}</td><td data-etichetta={tr("SAL precedente")}>{prima === null ? "—" : `${virgola(prima)}%`}</td><td data-etichetta={tr("A oggi")}>{virgola(v.percentuale_avanzamento)}%</td><td data-etichetta={tr("Eseguito netto")}>{formatCurrency(computedImporto(v))}</td></tr>;
              })}</tbody>
            </table></div>
            <p className="text-xs text-muted-foreground">{tr("Salva una bozza per il controllo interno, oppure emetti il verbale per fissare il contratto e i lavori extra approvati a oggi.")}</p>
            {nullaEseguito && <p role="alert" className="text-xs text-destructive">{tr("Nessun lavoro eseguito: il verbale vale 0 € e non si può emettere. Scrivi le quantità o le percentuali.")}</p>}
          </section>}
          </div>
          </div>

          <div className="sal-draft-piede">
            <p>{tr("Il salvataggio del verbale non crea fatture o incassi.")}</p>
            <Button className="h-auto whitespace-normal max-sm:min-h-11 max-sm:flex-1" variant="outline" disabled={createSalMutation.isPending} onClick={() => void chiudiModulo()}>{tr("Annulla")}</Button>
            <Button
              className="h-auto whitespace-normal max-sm:min-h-11 max-sm:flex-1"
              variant={review ? "outline" : "default"}
              onClick={() => {if(!review){reviewDraft();return;}if(saving.current)return;saving.current=true;createSalMutation.mutate({emetti:false});}}
              disabled={createSalMutation.isPending || aiSuggestMutation.isPending || blocked || saveBlocked || !puoFareSal || (review && vociInDiscesa.length > 0 && !rettifica) || (review && conCertificato && !certificatoNuovo)}
            >
              {createSalMutation.isPending ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> {tr("Salvataggio...")}</>
              ) : (
                review ? (inModifica ? tr("Salva le modifiche") : tr("Salva bozza SAL")) : tr("Controlla riepilogo")
              )}
            </Button>
            {review && (
              <Button
                className="h-auto whitespace-normal max-sm:min-h-11 max-sm:flex-1"
                onClick={async () => {
                  if (saving.current) return;
                  const ok = await confirm({ title: tr("Emettere il SAL n. {n}?", { n: numeroNuovo }), description: tr("Il verbale conserva il contratto e i lavori extra approvati al momento dell’emissione. L’eventuale rata segue il piano pagamenti della commessa."), confirmLabel: tr("Emetti") });
                  if (!ok || saving.current) return;
                  saving.current = true; createSalMutation.mutate({ emetti: true });
                }}
                disabled={createSalMutation.isPending || blocked || saveBlocked || !puoFareSal || !salMatura || (vociInDiscesa.length > 0 && !rettifica) || (conCertificato && !certificatoNuovo) || nullaEseguito || !!salEmissionIssue({ id: inModifica?.id ?? "nuovo", numero_sal: numeroNuovo, stato: "bozza" }, salList)}
              >
                {tr("Salva ed emetti")}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <InviaLinkFirmaSal richiesta={signatureUrl} onClose={()=>setSignatureUrl(null)} orderId={orderId} companyId={companyId}/>

      {verbaleDi && (() => {
        // salList è dal più recente: il precedente è il primo con un numero più basso e già emesso.
        const precedente = salList.find((x) => x.numero_sal < verbaleDi.numero_sal && x.stato !== "bozza");
        return <VerbaleSalDialog numero={verbaleDi.numero_sal} orderId={orderId} companyId={companyId}
          dal={precedente?.data_emissione ?? null} al={verbaleDi.data_emissione} inCorso={isExporting}
          onGenera={(fotoIds, allegati, formato) => void handleExportPdf(verbaleDi, fotoIds, allegati, formato)} onClose={() => setVerbaleDi(null)} />;
      })()}
      {printHtml && (
        <PrintPreviewModal
          htmlContent={printHtml}
          fileName={printTitle}
          title={printTitle}
          soloPdf
          open={!!printHtml}
          onOpenChange={(open) => { if (!open) setPrintHtml(null); }}
        />
      )}
    </div>
  );
}
