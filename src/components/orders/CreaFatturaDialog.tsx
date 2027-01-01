import { venditaNazionaleRf21 } from "../../../supabase/functions/_shared/regimeSdi";
import { CompilaCampiNelTesto } from "@/components/condizioni/DatiDelContratto";
import { articoliOltreContratto } from "@/lib/orders/scontoContratto";
import { vendutoDellaFase } from "@/lib/orders/leggiFasiPerSal";
import { fasiEntroContratto, vociInProporzione } from "@/lib/orders/salEntroContratto";
import { percentualiPrecedenti, type SalPerPrecedente } from "@/lib/orders/salDaFasi";
import { calcolaRiga } from "@/lib/fatturazione/calcoli";
import { conRigheVuote } from "@/lib/condizioni/campi";
import { usePianoRateVerificato } from "@/hooks/usePianoRateVerificato";
import { ripartisciLordoIva, type QuoteIvaMista } from "@/lib/orders/ivaMista";
import "./crea-fattura-dialog.css";
import { ritenutaAncoraDaFatturare } from "@/lib/orders/ritenutaDaFatturare";
import { useState, useMemo, useEffect, useRef } from "react";
import { impostaSuImponibile } from "@/lib/fatturazione/calcoli";
import { QUOTE_30_30_40, scadenze30_30_40 } from "@/lib/fatturazione/scadenzeFattura";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Receipt, Check, User, Package, Loader2, Info, Plus, Trash2, Eye, Scale, RotateCcw, AlertTriangle, Landmark, ClipboardCheck, Layers, ChevronRight,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { supabase } from "@/integrations/supabase/client";
import { isTipoVendita } from "@/lib/fatturazione/registroVendite";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { useCreateDocumento } from "@/hooks/useDocumentiFiscali";
import { useLinkFatturaOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { splitPredefinito, tipoClienteDaProfilo } from "@/lib/fatturazione/fatturaPa";
import { datiPaFattura, snapshotConUfficio } from "@/lib/fatturazione/fatturaPaDaCommessa";
import { useSchedaFiscaleCliente } from "@/hooks/useSchedaFiscaleCliente";
import { SceltaSchedaFiscale } from "@/components/fatturazione/SceltaSchedaFiscale";
import { allineaRighe, colonneCompatibili, codiceUfficioValido, type RiferimentoPaFattura } from "../../../supabase/functions/_shared/riferimentiPaFattura";
import { useRiferimentiPaCommessa } from "@/hooks/useRiferimentiPaCommessa";
import { useUfficiPa } from "@/hooks/useUfficiPa";
import { SelettoreUfficioPa } from "@/components/clients/SelettoreUfficioPa";
import { RiferimentiPaFatturaEditor } from "@/components/fatturazione/RiferimentiPaFatturaEditor";
import type { Installment } from "@/lib/orderUtils";
import { numeroConSegno, numeroScritto, parseDecimalITStrict, testoDelNumero } from "@/lib/parseDecimalIT";
import { METODI_PAGAMENTO_SDI, type ClienteSnapshot, type RigaDocumento, type ScadenzaPagamento } from "@/types/fatturazione";
import { unitaDocumento } from "@/lib/orders/unitaDocumento";
import { causaliConValoreBeni } from "@/lib/fatturazione/beniSignificativi";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DetrazioniFiscaliFields } from "@/components/orders/DetrazioniFiscaliFields";
import { PreviewFattura } from "@/components/fatturazione/PreviewFattura";
import type { EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
import { type DetrazioneValue, EMPTY_DETRAZIONE } from "@/lib/fatturazione/detrazioniEdilizie";
import { useBonusFiscaliFlags } from "@/hooks/useBonusFiscaliFlags";
import { useIsMobile } from "@/hooks/use-mobile";
import { avanzamentoFase } from "@/lib/orders/cronoprogramma";
import {
  type DocumentoPerFatturato,
  type FatturaArchivio,
  type ModoFattura,
  type SalPerFattura,
  documentiDaArchivio,
  fatturatoDaDocumenti,
  giaFatturatoFase,
  fuoriDalleFasi,
  modoSuggerito,
  primaRataDaFatturare,
  quotaDaFatturare,
  quoteDentroIlContratto,
  rataGiaFatturata,
  righeSal,
  rigaFase,
  rigaFuoriDalleFasi,
  rigaVoce,
  salFatturabili,
  salInFattura,
} from "@/lib/orders/fatturaDaLavori";
import { certificatoDelSal } from "@/lib/orders/salCertificato";
import { parseBonusLines, getPreset, causaleBonificoParlante } from "@/lib/orders/bonusFiscali";
import {
  CLAUSOLE_FATTURA,
  PROFILI_FATTURA,
  type ProfiloFattura,
  avvisiClausole,
  clausoleApplicabili,
  clausola,
  clausolePerProfilo,
  clausolePredefinite,
  componiFattura,
  profiloDaCliente,
  testoTrattenuta,
  testoClausolaAllaData,
} from "@/lib/fatturazione/clausoleFattura";
import { useCondizioniDocumento } from "@/hooks/useCondizioniDocumento";
import { testoPiano } from "@/lib/condizioni/archivio";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/** I metodi che un'impresa edile usa davvero; gli altri restano nell'editor. */
const METODI_PROPOSTI = ["MP05", "MP12", "MP08", "MP02", "MP19", "MP23", "MP01"] as const;

/** Contanti: dal 2023 il limite è sotto i 5.000 € (art. 49 D.Lgs. 231/2007). */
const LIMITE_CONTANTI = 5000;

type Scadenza = "vista" | "30" | "60" | "90" | "rata" | "data" | "30-30-40";

const oggiIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const piuGiorni = (giorni: number) => {
  const d = new Date();
  d.setDate(d.getDate() + giorni);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dataIt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(intlCampo());

// ── Types ────────────────────────────────────────────────────────

interface FaseRow {
  id: string;
  name: string;
  status: string;
  percentuale: number | null;
  importo_venduto: number | null;
}

/** Sempre lo stesso elenco vuoto: uno nuovo a ogni disegno rifarebbe i conti. */
const NESSUNA_FASE: FaseRow[] = [];
const NESSUNA_VOCE: VoceRow[] = [];

interface VoceRow {
  id: string;
  phase_id: string;
  descrizione: string;
  unita: string | null;
  quantita: number | null;
  importo: number | null;
  origine?: string | null;
}

/** I campi di una riga scritti a mano: valgono sul calcolato, come testo. */
interface TestiRiga {
  descrizione?: string;
  quantita?: string;
  unita?: string;
  prezzo?: string;
  aliquota?: string;
}

/** Cosa l'utente ha cambiato su una fase o una voce: il resto segue il calcolato. */
interface SceltaRiga {
  esclusa?: boolean;
  /** Importo scritto a mano, come testo. */
  importo?: string;
  /** Fase divisa nelle sue voci del computo. */
  aperta?: boolean;
}

interface OrderItemRow {
  id: string;
  name: string;
  description: string | null;
  quantity: number | null;
  /** 12,5 m² in fattura è «12,5 m²», non «12,5 pz». */
  unita_misura?: string | null;
  unit_price: number | null;
  vat_rate: number | null;
  discount_percent: number | null;
  position: number | null;
}

interface CreaFatturaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApriBozza?: (id: string) => void;
  orderId: string;
  orderCode: string | null;
  orderDescription: string;
  /** Il valore concordato del contratto al netto dell’IVA. */
  totalAmount: number;
  vatRate: number;
  vatSplit?: QuoteIvaMista | null;
  customerId: string | null;
  customerName: string;
  installments: Installment[];
  /** Finché le rate non si sono lette la fattura non si crea: nascerebbe senza la sua rata. */
  statoRate?: "pronto" | "in_caricamento" | "errore";
  /** Il cantiere: nelle fatture vere sta nella descrizione. */
  indirizzoLavori?: string | null;
  /** La rata da cui si è cliccato «Crea fattura» (id, o `pos-N`): senza, la prima ancora da fatturare. */
  rataIniziale?: string | null;
  /** Il verbale da cui si è premuto «Crea fattura»: si apre su «Da SAL», già scelto. */
  salIniziale?: string | null;
}

// ── Helpers ──────────────────────────────────────────────────────

const LABEL_MAP: Record<string, string> = {
  deposit: "Acconto",
  balance: "Saldo",
  financing: "Finanziamento",
};

function fmt(value: number): string {
  return new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(value);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** «25.636,19», «25636.19» e «25636,19» sono lo stesso numero; quello che non si legge vale 0, e ferma la creazione. */
const parseImporto = (s: string): number => parseDecimalITStrict(s) || 0;
const nonSiLegge = (testo?: string | null) => Number.isNaN(numeroScritto(testo ?? ""));

const scriviImporto = (n: number) =>
  new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" }).format(n);
const scriviPercentuale = (n: number) => String(round2(n)).replace(".", ",");

/** Riga da un articolo della commessa, eventualmente a una quota (SAL sugli
 *  articoli). Il prezzo resta quello di listino con lo sconto a parte: prima il
 *  prezzo era già scontato E lo sconto restava sulla riga, e l'editor, che
 *  ricalcola, lo applicava due volte. */
function buildRigaFromItem(item: OrderItemRow, defaultVat: number, quota = 100): RigaDocumento {
  const qty = item.quantity ?? 1;
  const discountPct = item.discount_percent ?? 0;
  const prezzo = round2((item.unit_price ?? 0) * quota / 100);

  let descrizione = item.name;
  if (item.description) descrizione += `\n${item.description}`;
  if (quota !== 100) descrizione += ` — quota del ${scriviPercentuale(quota)}%`;

  return {
    id: item.id, // id stabile dell'articolo
    numero_linea: 0, // rinumerato nella composizione finale
    descrizione,
    quantita: qty,
    unita_misura: unitaDocumento(item.unita_misura),
    prezzo_unitario: prezzo,
    ...(discountPct > 0 && { sconto_percentuale: discountPct }),
    imponibile: 0,
    // L'IVA di vendita della commessa, non quella d'acquisto dell'articolo (una ristrutturazione al 10% usciva al 22%).
    aliquota_iva: String(defaultVat),
    imposta: 0,
    totale_riga: 0,
  };
}

/** Riga descrittiva LIBERA (aggiunta a mano): descrizione + qtà + prezzo + IVA.
 *  Serve per fatture che NON elencano gli articoli ma una prestazione/servizio. */
interface FreeLine {
  id: string;
  descrizione: string;
  quantita: number;
  prezzo: number;
  aliquota: number;
}

function freeLineToRiga(fl: FreeLine, defaultVat: number): RigaDocumento {
  return {
    id: fl.id,
    numero_linea: 0,
    descrizione: fl.descrizione,
    quantita: fl.quantita > 0 ? fl.quantita : 1,
    unita_misura: "pz",
    prezzo_unitario: fl.prezzo || 0,
    imponibile: 0,
    aliquota_iva: String(Math.max(0, fl.aliquota ?? defaultVat)),
    imposta: 0,
    totale_riga: 0,
  };
}

/** Una riga sola «a corpo» per l'importo della rata, IVA inclusa: l'imponibile
 *  si ricava scorporando l'aliquota. */
/**
 * L'imponibile da fatturare per incassare un certo lordo (04/11/2026).
 *
 * Con l'IVA non tutti i totali esistono: l'imposta si calcola sull'imponibile in centesimi
 * interi, quindi al 22% circa un lordo su cinque non è raggiungibile — per 100,01 € si può
 * fare solo 100,00 o 100,02, e non c'è imponibile che dia 100,01. Misurato su 300.000
 * importi: nessuno dei casi storti ha una soluzione esatta.
 *
 * Quando il lordo chiesto non è raggiungibile si sceglie il totale più vicino che NON lo
 * supera: una fattura non deve chiedere al cliente più di quanto la rata dice. Prima lo
 * scorporo arrotondato poteva andare sopra, e la differenza passava in silenzio perché
 * l'avviso tollera un euro.
 */
export function imponibileDalLordo(lordo: number, aliquota: number): number {
  const base = round2(lordo / (1 + aliquota / 100));
  const atteso = round2(lordo);
  const totale = (imponibile: number) => round2(imponibile + impostaSuImponibile(imponibile, aliquota));
  if (totale(base) <= atteso) return base;
  const sotto = round2(base - 0.01);
  return totale(sotto) <= atteso ? sotto : base;
}

const DESCRIZIONE_SVINCOLO = "Svincolo della ritenuta di garanzia";

function buildRigaImporto(descrizione: string, lordo: number, aliquota: number): RigaDocumento {
  const al = Math.max(0, aliquota);
  return {
    id: "importo-rata",
    numero_linea: 0,
    descrizione: descrizione.trim() || "Lavori come da contratto",
    quantita: 1,
    unita_misura: "a corpo",
    prezzo_unitario: imponibileDalLordo(lordo, al),
    imponibile: 0,
    aliquota_iva: String(al),
    imposta: 0,
    totale_riga: 0,
  };
}

/** Come si scrive in fattura: la rata, poi per esteso i lavori e il cantiere, su più righe di testo. */
function descrizioneImporto(inst: Installment | undefined, orderCode: string | null, orderDescription: string, indirizzoLavori?: string | null): string {
  const titolo = inst ? inst.label || LABEL_MAP[inst.type] || "Pagamento" : "Lavori";
  return [
    `${titolo}${orderCode ? ` — commessa n. ${orderCode}` : ""}`,
    orderDescription.trim(),
    indirizzoLavori?.trim() ? `Lavori presso: ${indirizzoLavori.trim()}` : "",
  ].filter(Boolean).join("\n");
}

// ── Component ────────────────────────────────────────────────────

export function CreaFatturaDialog({
  open,
  onApriBozza,
  onOpenChange,
  orderId,
  orderCode,
  orderDescription,
  totalAmount,
  vatRate,
  vatSplit,
  customerId,
  customerName,
  installments,
  statoRate = "pronto",
  indirizzoLavori,
  rataIniziale,
  salIniziale,
}: CreaFatturaDialogProps) {
  const tr = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const invioInCorso = useRef(false);
  const moduloRef = useRef<HTMLDivElement>(null);
  const [salvataggio, setSalvataggio] = useState(false);
  const isMobile = useIsMobile();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const pianoRateVerifica = usePianoRateVerificato(companyId, orderId, open);
  const pianoRateAffidabile = statoRate === "pronto" && pianoRateVerifica.isSuccess && pianoRateVerifica.data === false && !pianoRateVerifica.isFetching && !pianoRateVerifica.isPlaceholderData;
  // 0 è un'aliquota vera (reverse charge, esente): non diventa 22.
  const defaultVat = Number.isFinite(vatRate) && vatRate >= 0 ? vatRate : 22;
  const { data: aziendaFiscale, isLoading: aziendaInLettura } = useAnagraficaAzienda();

  // Il contratto IVA inclusa: la base delle percentuali (le rate sono IVA inclusa). Il valore della commessa
  // arriva senza IVA: prima si divideva una rata con IVA per un contratto senza, e la percentuale usciva gonfiata.
  const contratto = totalAmount > 0 ? Math.round(totalAmount * (1 + defaultVat / 100) * 100) / 100 : installments.reduce((s, i) => s + (i.amount || 0), 0);

  // null = segui il suggerimento (SAL pronto, fasi maturate, rata, articoli).
  const [modoScelto, setModoScelto] = useState<ModoFattura | null>(null);
  const [salScelto, setSalScelto] = useState<string | null>(null);
  const [scelteRighe, setScelteRighe] = useState<Record<string, SceltaRiga>>({});
  const [rataManualeId, setRataManualeId] = useState<string | null>(null);
  // Rata chiesta dall'elenco: decide da dove si parte (il suo SAL, se ne ha uno, se no il suo importo).
  const [rataRichiesta, setRataRichiesta] = useState<string | null>(null);
  const [salSenzaRata, setSalSenzaRata] = useState<string | null>(null);
  // Importo della riga «a corpo»: parte dalla rata e si cambia (il SAL vero non
  // è quasi mai quello previsto in contratto).
  const [importo, setImporto] = useState<{ descrizione: string; lordo: string; aliquota: string }>({
    descrizione: "", lordo: "", aliquota: String(defaultVat),
  });
  // Mentre si scrive la percentuale, il testo resta quello digitato («35,» non diventa «35»). Se non si legge resta anche dopo.
  const [percScritta, setPercScritta] = useState<string | null>(null);
  const [quotaArticoli, setQuotaArticoli] = useState("100");
  // Articoli ESCLUSI dalla fattura (default: tutti inclusi). L'utente spunta via
  // ciò che non vuole in fattura → "solo alcuni articoli".
  const [excludedItemIds, setExcludedItemIds] = useState<Set<string>>(new Set());
  // Righe descrittive LIBERE aggiunte a mano (prestazioni/servizi senza articolo).
  const [freeLines, setFreeLines] = useState<FreeLine[]>([]);
  // Ciò che l'utente ha scritto sulle righe della fattura, per id della riga.
  const [testiRighe, setTestiRighe] = useState<Record<string, TestiRiga>>({});
  // Il riquadro «da dove compilo»: null = aperto solo se la fattura è vuota.
  const [fonteAperta, setFonteAperta] = useState<boolean | null>(null);

  // Tipo di fattura e clausole. null = segui il suggerimento (anagrafica, aliquota).
  const [profiloScelto, setProfiloScelto] = useState<ProfiloFattura | null>(null);
  const [clausoleScelte, setClausoleScelte] = useState<string[] | null>(null);
  const [testiClausole, setTestiClausole] = useState<Record<string, string>>({});
  const [clausoleMie, setClausoleMie] = useState<Array<{ id: string; testo: string }>>([]);
  /** Le condizioni dell'azienda tolte a mano da questa fattura (vengono spuntate da sole). */
  const [aziendaTolte, setAziendaTolte] = useState<string[]>([]);
  const [nuovaClausola, setNuovaClausola] = useState("");
  const [altreClausole, setAltreClausole] = useState(false);
  // Riferimenti PA e ufficio: null = segui la commessa (lotto 4). Quello che si cambia qui resta
  // sulla fattura: commessa e anagrafica non si toccano.
  const [riferimentiScelti, setRiferimentiScelti] = useState<RiferimentoPaFattura[] | null>(null);
  const [ufficioScelto, setUfficioScelto] = useState<string | null>(null);
  const [anteprima, setAnteprima] = useState(false);
  // Percentuali delle trattenute (testo, come si scrive).
  const [percentuali, setPercentuali] = useState<Record<string, string>>({});
  // Valore dei beni significativi in questa fattura (IVA 10%, L. 205/2017 art. 1 c. 19).
  const [valoreBeni, setValoreBeni] = useState("");
  // Pagamento: va nell'XML (DatiPagamento), non solo nel PDF.
  const [metodoScelto, setMetodoScelto] = useState<string | null>(null);
  const [scadenza, setScadenza] = useState<Scadenza>("30");
  const [dataLibera, setDataLibera] = useState("");

  const applicaRata = (inst: Installment | null | undefined) => {
    if (!inst) return;
    setPercScritta(null);
    setImporto({
      descrizione: descrizioneImporto(inst, orderCode, orderDescription, indirizzoLavori),
      lordo: scriviImporto(inst.amount || 0),
      aliquota: String(defaultVat),
    });
    if (contratto > 0) setQuotaArticoli(scriviPercentuale(((inst.amount || 0) / contratto) * 100));
  };

  // Alla apertura: la rata cliccata nell'elenco, o la prima non pagata, fatturata per il suo importo.
  useEffect(() => {
    if (open) {
      const richiesta = rataIniziale ? installments.find((i) => (i.id || `pos-${i.position}`) === rataIniziale) : undefined;
      const firstUnpaid = richiesta ?? primaRataDaFatturare(installments);
      if (firstUnpaid) {
        setRataManualeId(firstUnpaid.id || `pos-${firstUnpaid.position}`);
        applicaRata(firstUnpaid);
      } else {
        setRataManualeId(null);
        setQuotaArticoli("100");
        setImporto({ descrizione: descrizioneImporto(undefined, orderCode, orderDescription, indirizzoLavori), lordo: "", aliquota: String(defaultVat) });
      }
      // reset composizione a ogni apertura
      setModoScelto(salIniziale ? "sal" : null);
      setRataRichiesta(richiesta?.id ?? null);
      setSalScelto(salIniziale ?? null);
      setSalSenzaRata(null);
      setScelteRighe({});
      setExcludedItemIds(new Set());
      setFreeLines([]);
      setTestiRighe({});
      setPercScritta(null);
      setFonteAperta(null);
      setProfiloScelto(null);
      setClausoleScelte(null);
      setTestiClausole({});
      setClausoleMie([]);
      setNuovaClausola("");
      setAltreClausole(false);
      setRiferimentiScelti(null);
      setUfficioScelto(null);
      setPercentuali({});
      setValoreBeni("");
      setMetodoScelto(null);
      // Scadenza: quella della rata se è ancora da venire, se no 30 giorni.
      setScadenza(firstUnpaid?.expected_date && firstUnpaid.expected_date >= oggiIso() ? "rata" : "30");
      setDataLibera("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, installments]);

  // ── Fetch order items ────────────────────────────────────────
  // Articoli o fasi non letti non sono «nessuno»: la voce sparirebbe dalla scelta senza dire perché.
  const { data: orderItems = [], isLoading: itemsLoading, isLoadingError: articoliNonLetti } = useQuery({
    queryKey: ["order-items-for-invoice", orderId],
    enabled: open && !!orderId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_items")
        .select("id, name, description, quantity, unita_misura, unit_price, vat_rate, discount_percent, position")
        .eq("order_id", orderId)
        .order("position");
      if (error) throw error;
      return (data || []) as OrderItemRow[];
    },
  });

  // ── Fasi, voci del computo, SAL e fatture già fatte sulla commessa ───
  // Chi non può vedere gli importi non riceve né il venduto né gli importi delle voci: le fasi non si propongono.
  const { data: fasiLette = NESSUNA_FASE, isLoading: fasiLoading, isLoadingError: fasiNonLette } = useQuery({
    queryKey: ["order-fasi-for-invoice", orderId],
    enabled: open && !!orderId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_work_phases")
        .select("id, name, status, percentuale, importo_venduto")
        .eq("order_id", orderId)
        .order("position");
      if (error) throw error;
      return (data || []) as unknown as FaseRow[];
    },
  });
  const { data: voci = NESSUNA_VOCE, isLoading: vociLoading, isLoadingError: vociNonLette } = useQuery({
    queryKey: ["order-voci-for-invoice", orderId],
    enabled: open && !!orderId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("order_work_phase_voci")
        .select("id, phase_id, descrizione, unita, quantita, importo, origine")
        .eq("order_id", orderId)
        .order("position");
      if (error) throw error;
      return (data || []) as VoceRow[];
    },
  });
  // Senza venduto scritto vale la somma delle voci, come nel SAL: altrimenti la fattura non proponeva le lavorazioni.
  const fasi = useMemo(() => {
    const somme = new Map<string, number>();
    for (const v of voci) somme.set(v.phase_id, (somme.get(v.phase_id) ?? 0) + (Number(v.importo) || 0));
    return fasiLette.map((f) => ({ ...f, importo_venduto: vendutoDellaFase(f.importo_venduto, somme.get(f.id) ?? 0) }));
  }, [fasiLette, voci]);
  // SAL non letti non è «nessun SAL»: la rata di un verbale si fatturerebbe a importo, senza le sue righe e le sue trattenute.
  const { data: salList = [], isLoading: salLoading, isLoadingError: salNonLetti } = useQuery({
    queryKey: ["order-sal-for-invoice", orderId],
    enabled: open && !!orderId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sal_records")
        .select("id, numero_sal, stato, importo_totale, installment_id, data_emissione, sal_voci(id, descrizione, importo_sal, importo_contrattuale, percentuale_avanzamento, fase_id), sal_certificati(netto)")
        .eq("order_id", orderId)
        .order("numero_sal");
      if (error) throw error;
      return (data || []) as unknown as SalPerFattura[];
    },
  });
  // Le ritenute di garanzia che il committente trattiene ancora sui SAL (15/11/2026): allo svincolo si
  // fatturano con «Un importo». Il registro lo legge solo l'amministratore: per gli altri resta vuoto.
  const { data: ritenuteTrattenute = [] } = useQuery({
    queryKey: ["order-ritenute-for-invoice", orderId],
    enabled: open && !!orderId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ritenute_garanzia")
        .select("id, importo, note")
        .eq("order_id", orderId)
        .eq("direzione", "attiva")
        .eq("stato", "trattenuta");
      if (error) return [];
      return (data ?? []) as Array<{ id: string; importo: number; note: string | null }>;
    },
  });
  const { data: documentiCommessa = [], isLoading: documentiLoading, isError: documentiErrore } = useQuery({
    queryKey: ["order-documenti-for-invoice", orderId, companyId, "quote-v1"],
    enabled: open && !!orderId && !!companyId,
    queryFn: async () => {
      const campi = "id, tipo, stato, deleted_at, righe, totale_documento";
      const { data: attribuzioni, error: erroreQuote } = await (supabase.rpc as any)("fattura_quote_per_commessa", { p_company: companyId, p_ordine: orderId });
      if (erroreQuote) throw erroreQuote;
      if (!Array.isArray(attribuzioni)) throw new Error("Ripartizioni non disponibili");
      const statiQuote = new Map<string, { stato: string; importo: number | string | null }>();
      for (const q of attribuzioni as Array<{ fattura_id: string; stato: string; importo: number | string | null }>) {
        if (!q.fattura_id || statiQuote.has(q.fattura_id) || !["intera", "quota", "riferimento", "da_verificare"].includes(q.stato)) throw new Error("Ripartizioni non valide");
        statiQuote.set(q.fattura_id, q);
      }
      const { data: legami, error: errLegami } = await (supabase as any)
        .from("fattura_ordine")
        .select("fattura_id, importo_associato")
        .eq("ordine_id", orderId).eq("company_id", companyId);
      if (errLegami) throw errLegami;
      const quote = new Map<string, number | null>(((legami || []) as Array<{ fattura_id: string; importo_associato: number | null }>).map((l) => [l.fattura_id, l.importo_associato]));
      const { data: diretti, error: errDiretti } = await (supabase as any)
        .from("documenti_fiscali")
        .select(campi)
        .eq("ordine_id", orderId).eq("company_id", companyId)
        .limit(500);
      if (errDiretti) throw errDiretti;
      const trovati = new Map<string, DocumentoPerFatturato>(((diretti || []) as Array<DocumentoPerFatturato & { id: string }>).map((d) => [d.id, d]));
      const mancanti = [...new Set([...quote.keys(), ...statiQuote.keys()])].filter((id) => !trovati.has(id));
      if (mancanti.length > 0) {
        const { data: collegati, error: errCollegati } = await (supabase as any)
          .from("documenti_fiscali")
          .select(campi)
          .in("id", mancanti).eq("company_id", companyId);
        if (errCollegati) throw errCollegati;
        for (const d of (collegati || []) as Array<DocumentoPerFatturato & { id: string }>) trovati.set(d.id, d);
      }
      if ((attribuzioni as Array<{ fattura_id: string; stato: string }>).some(q => q.stato !== "riferimento" && !trovati.has(q.fattura_id))) {
        throw new Error("Documenti o ripartizioni non disponibili");
      }
      // Le fatture in archivio (importate, sincronizzate): senza, quei lavori si rifatturerebbero.
      const { data: archivio, error: errArchivio } = await supabase
        .from("invoices")
        .select("id, document_type, status, subtotal")
        .eq("order_id", orderId).eq("company_id", companyId!)
        .is("deleted_at", null)
        .limit(500);
      if (errArchivio) throw errArchivio;
      const documenti = [...trovati.entries()].flatMap(([id, d]) => {
        const q = statiQuote.get(id);
        if (q?.stato === "riferimento" && isTipoVendita(d.tipo)) return [];
        if (isTipoVendita(d.tipo) && (!q || q.stato === "da_verificare")) throw new Error("Verifica la ripartizione delle fatture tra le commesse");
        // La quota totale non identifica quali righe/fasi siano già fatturate:
        // non attribuire proporzionalmente fasi o imponibili con IVA mista.
        if (q?.stato === "quota" && (q.importo == null || d.totale_documento == null || Math.round(Number(q.importo) * 100) !== Math.round(Math.abs(Number(d.totale_documento)) * 100))) {
          throw new Error("Fattura condivisa: verifica le righe attribuite alla commessa");
        }
        return [{ ...d, importo_associato: q?.stato === "quota" ? Number(q.importo) : null }];
      });
      return [
        ...documenti,
        ...documentiDaArchivio((archivio || []) as FatturaArchivio[], new Set(trovati.keys())),
      ];
    },
  });
  // Lo svincolo già fatturato (anche in bozza) si toglie: la ritenuta resta «trattenuta» nel registro finché
  // l'amministratore non registra lo svincolo, e il pulsante non deve proporre una seconda fattura.
  const svincoloGiaFatturato = (documentiCommessa as Array<{ stato?: string | null; deleted_at?: string | null; righe?: unknown }>)
    .filter((d) => !d.deleted_at && !["annullata", "stornata"].includes(d.stato ?? ""))
    .flatMap((d) => (Array.isArray(d.righe) ? (d.righe as Array<{ descrizione?: string; quantita?: number; prezzo_unitario?: number }>) : []))
    .filter((r) => (r.descrizione ?? "").startsWith(DESCRIZIONE_SVINCOLO))
    .reduce((t, r) => t + Number(r.quantita ?? 1) * Number(r.prezzo_unitario ?? 0), 0);
  const ritenuteDelRegistro = ritenuteTrattenute.reduce((t, r) => t + Number(r.importo || 0), 0);

  // ── Fetch matching anagrafica ────────────────────────────────
  // Mai per nome: un omonimo intesterebbe il documento alla persona sbagliata.
  const schedaFiscale = useSchedaFiscaleCliente(companyId, customerId, open);
  const matchedAnagrafica = schedaFiscale.scheda;

  // ── Derived data ─────────────────────────────────────────────
  // ── Da fasi, voci e SAL ──────────────────────────────────────
  const fatturato = useMemo(() => fatturatoDaDocumenti(documentiCommessa, fasi), [documentiCommessa, fasi]);
  const ritenutaDaSvincolare = ritenutaAncoraDaFatturare(ritenuteDelRegistro, svincoloGiaFatturato, totalAmount, fatturato.totale);
  const riservatoInBozza = useMemo(() => fatturatoDaDocumenti(documentiCommessa.filter(d => d.stato === "bozza"), fasi).totale, [documentiCommessa, fasi]);
  const scelta = (id: string): SceltaRiga => scelteRighe[id] ?? {};
  const cambiaScelta = (id: string, patch: SceltaRiga) => {
    setScelteRighe((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
    if (patch.importo !== undefined) dimenticaPrezzi((riga) => riga.includes(id));
  };

  const contrattoNetto = Math.max(0, Number(totalAmount) || 0);
  // Senza contratto scritto non c'è un tetto: si propone il maturato.
  const articoliOltre = articoliOltreContratto(orderItems.map((i) => calcolaRiga(buildRigaFromItem(i, defaultVat))), contrattoNetto);
  const residuoContratto = contrattoNetto > 0 ? Math.max(0, round2(contrattoNetto - fatturato.totale)) : Infinity;
  // Su una commessa scontata le fasi sono a prezzo pieno: si fatturano come le propone il SAL, dentro il contratto,
  // con gli importi già certificati e i lavori extra al loro prezzo. Le fatture già fatte si tolgono dopo, come sempre.
  const entroContratto = useMemo(() => {
    const extra = new Map<string, number>();
    for (const v of voci) if (v.origine === "variante") extra.set(v.phase_id, (extra.get(v.phase_id) ?? 0) + (Number(v.importo) || 0));
    return fasiEntroContratto(fasi.map((f) => ({ ...f, importo_extra: extra.get(f.id) ?? 0 })), contrattoNetto,
      percentualiPrecedenti(Number.MAX_SAFE_INTEGER, salList as unknown as SalPerPrecedente[]));
  }, [fasi, voci, salList, contrattoNetto]);
  const fasiVendute = useMemo(() => {
    const vendute = entroContratto.fasi.filter((f) => Number(f.importo_venduto) > 0);
    const vendutoTotale = vendute.reduce((t, f) => t + Number(f.importo_venduto), 0);
    const righe = vendute
      .map((f) => {
        const venduto = Number(f.importo_venduto);
        const avanzamento = avanzamentoFase({ status: f.status, percentuale: f.percentuale });
        const gia = giaFatturatoFase(fatturato, f.id, venduto, vendutoTotale);
        return { id: f.id, nome: f.name, venduto, avanzamento, gia, maturato: quotaDaFatturare(venduto, avanzamento, gia) };
      });
    const dentro = quoteDentroIlContratto(righe.map((r) => r.maturato), residuoContratto);
    return righe.map((r, i) => ({ ...r, calcolato: dentro[i] }));
  }, [entroContratto, fatturato, residuoContratto]);
  const vociDiFase = (faseId: string) => {
    const importoDi = (elenco: ReadonlyArray<FaseRow>) => Number(elenco.find((f) => f.id === faseId)?.importo_venduto) || 0;
    return vociInProporzione(voci.filter((v) => v.phase_id === faseId && Number(v.importo) > 0), importoDi(fasi), importoDi(entroContratto.fasi));
  };
  const totaleFasi = round2(fasiVendute.reduce((t, f) => t + f.venduto, 0));
  const fuoriFasi = fuoriDalleFasi(contrattoNetto, fasiVendute);

  // L'importo «ora» di una voce: scritto a mano, o il suo maturato al netto del già fatturato.
  // Le voci aperte non superano mai la quota della fase: il SAL già fatturato e il tetto del contratto stanno lì.
  const quotaVoce = (v: VoceRow, f: (typeof fasiVendute)[number]) => quotaDaFatturare(Number(v.importo), f.avanzamento, fatturato.perVoce.get(v.id) ?? 0);
  const fattoreVoci = (f: (typeof fasiVendute)[number]) => {
    const somma = vociDiFase(f.id).reduce((t, v) => t + quotaVoce(v, f), 0);
    return somma > 0 ? Math.min(1, f.calcolato / somma) : 0;
  };
  const voceCalcolata = (v: VoceRow, f: (typeof fasiVendute)[number]) => round2(quotaVoce(v, f) * fattoreVoci(f));
  const importoVoce = (v: VoceRow, f: (typeof fasiVendute)[number]) => {
    const s = scelta(v.id);
    if (s.esclusa) return 0;
    return s.importo !== undefined ? Math.max(0, parseImporto(s.importo)) : voceCalcolata(v, f);
  };
  const importoFase = (f: (typeof fasiVendute)[number]) => {
    const s = scelta(f.id);
    if (s.esclusa) return 0;
    if (s.aperta) return round2(vociDiFase(f.id).reduce((t, v) => t + importoVoce(v, f), 0));
    return s.importo !== undefined ? Math.max(0, parseImporto(s.importo)) : f.calcolato;
  };

  const salDisponibili = useMemo(() => salFatturabili(salList), [salList]);
  const statoSal = (sal: SalPerFattura) => salInFattura(sal, salList, fatturato, installments);
  const salDaFatturare = salDisponibili.filter((s) => statoSal(s).stato === "da_fatturare");
  // Il più vecchio ancora da fatturare: prima il SAL 1, poi il 2.
  const salPredefinito = salDaFatturare[salDaFatturare.length - 1] ?? null;
  const salRichiesto = rataRichiesta ? salDisponibili.find((s) => s.installment_id === rataRichiesta) ?? null : null;
  const salAttivo = salDisponibili.find((s) => s.id === salScelto) ?? salRichiesto ?? salPredefinito;

  const caricamento = itemsLoading || fasiLoading || vociLoading || salLoading || documentiLoading;
  const suggerito: ModoFattura = rataRichiesta ? (salRichiesto ? "sal" : "importo") : modoSuggerito({
    salDaFatturare: salDaFatturare.length > 0 && residuoContratto > 0,
    fasiConQuota: fasiVendute.some((f) => f.calcolato > 0),
    rataDaFatturare: !!primaRataDaFatturare(installments),
  });
  const mode: ModoFattura = modoScelto ?? suggerito;

  // Scegliere un SAL sceglie anche la sua rata: la fattura resta legata a quella.
  const rataDelSal = salAttivo && salAttivo.id !== salSenzaRata ? salAttivo.installment_id : null;
  const selectedInstId = mode === "sal" ? rataDelSal : rataManualeId;
  const selectedInstallment = installments.find((i) => (i.id || `pos-${i.position}`) === selectedInstId);
  const idFatturaCollegata = selectedInstallment?.documento_fiscale_id ?? selectedInstallment?.fattura?.id;
  const percorsoFatturaCollegata = idFatturaCollegata && `/azienda/documenti/${idFatturaCollegata}/dettaglio`;
  const apriFatturaCollegata = () => {
    if (!idFatturaCollegata || !percorsoFatturaCollegata) return;
    onOpenChange(false);
    if (onApriBozza && selectedInstallment?.fattura?.stato === "bozza") onApriBozza(idFatturaCollegata);
    else navigate(percorsoFatturaCollegata);
  };

  const scegliSal = (id: string) => {
    setSalScelto(id);
    setSalSenzaRata(null);
  };

  const togliRata = () => {
    if (mode === "sal" && salAttivo) {
      setSalSenzaRata(salAttivo.id);
      return;
    }
    setRataManualeId(null);
    if (!selectedInstallment) return;
    const descrizioneRata = descrizioneImporto(selectedInstallment, orderCode, orderDescription, indirizzoLavori);
    setImporto((precedente) => precedente.descrizione === descrizioneRata
      ? { ...precedente, descrizione: descrizioneImporto(undefined, orderCode, orderDescription, indirizzoLavori) }
      : precedente);
  };

  const scegliRata = (inst: Installment, key: string) => {
    if (selectedInstId === key) {
      togliRata();
      return;
    }
    const salDellaRata = inst.id && salDisponibili.find((sal) => sal.installment_id === inst.id);
    if (salDellaRata && (mode === "sal" || modoScelto === null)) {
      scegliSal(salDellaRata.id);
      setModoScelto("sal");
      return;
    }
    setRataManualeId(key);
    applicaRata(inst);
    setModoScelto(mode === "fasi" ? "fasi" : "importo");
  };

  const quota = Math.min(100, Math.max(0, parseImporto(quotaArticoli)));
  const lordoImporto = parseImporto(importo.lordo);
  const aliquotaImporto = importo.aliquota.trim() ? Math.max(0, parseImporto(importo.aliquota)) : defaultVat;
  const percentualeImporto = contratto > 0 ? (lordoImporto / contratto) * 100 : 0;

  // Righe articolo INCLUSE (tutte tranne le escluse), con id stabile dell'articolo.
  const includedItemRighe = useMemo(
    () => orderItems.filter((it) => !excludedItemIds.has(it.id)).map((it) => buildRigaFromItem(it, defaultVat, quota)),
    [orderItems, excludedItemIds, defaultVat, quota],
  );

  const quoteRata = useMemo(() => vatSplit && lordoImporto > 0 ? ripartisciLordoIva(vatSplit, lordoImporto) : null, [vatSplit, lordoImporto]);
  const arrotondamentoProposto = mode === "importo" && quoteRata && quoteRata.rows.filter(row => row.net > 0).every(row => {
    const id = `importo-rata-${row.rate}`;
    const t = testiRighe[id];
    return !scelta(id).esclusa && (!t || (t.prezzo === undefined && t.quantita === undefined && t.aliquota === undefined));
  }) ? quoteRata.rounding : 0;

  // Conserva i prezzi e le aliquote contrattuali. Completa la Natura solo a IVA zero.
  const rf21Nazionale = venditaNazionaleRf21({ tipo: "fattura", cliente_snapshot: matchedAnagrafica }, aziendaFiscale?.regime_fiscale);
  const righeBase = useMemo(() => {
    const daFasi = () => {
      const righe: RigaDocumento[] = [];
      for (const f of fasiVendute) {
        if (scelta(f.id).esclusa) continue;
        if (scelta(f.id).aperta) {
          for (const v of vociDiFase(f.id)) {
            const imp = importoVoce(v, f);
            if (imp > 0) righe.push(rigaVoce(f.id, f.nome, { id: v.id, descrizione: v.descrizione, quantita: v.quantita, unita: v.unita, importo: Number(v.importo) }, imp, defaultVat));
          }
        } else {
          const imp = importoFase(f);
          if (imp > 0) righe.push(rigaFase(f, imp, defaultVat));
        }
      }
      const altri = parseImporto(scelta("fuori-fasi").importo ?? "");
      if (altri > 0) righe.push(rigaFuoriDalleFasi(altri, defaultVat));
      return righe;
    };
    const base = mode === "importo"
      ? (quoteRata ? quoteRata.rows.filter(row => row.net > 0).map(row => ({...buildRigaImporto(`${importo.descrizione} · quota IVA ${row.rate}%`, row.gross, row.rate), id:`importo-rata-${row.rate}`, prezzo_unitario:row.net})) : lordoImporto > 0 ? [buildRigaImporto(importo.descrizione, lordoImporto, aliquotaImporto)] : [])
      : mode === "sal"
        ? (salAttivo && statoSal(salAttivo).stato === "da_fatturare" ? righeSal(salAttivo, salList, defaultVat) : [])
        : mode === "fasi"
          ? daFasi()
          : includedItemRighe;
    // Una riga si scrive come in qualsiasi fattura: ciò che l'utente ha scritto vince sul calcolato.
    return [...base, ...freeLines.map((fl) => freeLineToRiga(fl, defaultVat))]
      .filter((r) => !scelta(r.id).esclusa)
      .map((r): RigaDocumento => {
        const t = testiRighe[r.id];
        if (!t) return r;
        return {
          ...r,
          ...(t.descrizione !== undefined && { descrizione: t.descrizione }),
          ...(t.quantita !== undefined && { quantita: Math.max(0, parseImporto(t.quantita)) }),
          ...(t.unita !== undefined && { unita_misura: t.unita }),
          ...(t.prezzo !== undefined && { prezzo_unitario: parseImporto(t.prezzo) }),
          ...(t.aliquota?.trim() && { aliquota_iva: String(Math.max(0, parseImporto(t.aliquota))) }),
        };
      })
      .map((r): RigaDocumento => rf21Nazionale && !r.natura_iva && Number(r.aliquota_iva) === 0
        ? { ...r, natura_iva: "N2_2" } : r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rf21Nazionale, mode, quoteRata, lordoImporto, importo.descrizione, aliquotaImporto, includedItemRighe, freeLines, defaultVat, fasiVendute, voci, scelteRighe, salAttivo, salList, fatturato, testiRighe]);

  // ── Tipo di fattura e clausole ──────────────────────────────
  const condizioniAzienda = useCondizioniDocumento("fattura");
  // Dal 24/12/2026 la finestra legge quando si apre, non più con la pagina: senza IBAN, regime e condizioni
  // dell'azienda la fattura uscirebbe diversa, quindi finché non sono arrivati non si crea.
  const datiAziendaInArrivo = !!aziendaInLettura || !!condizioniAzienda.caricamento;
  const profiloSuggerito = profiloDaCliente(
    matchedAnagrafica?.tipo_cliente,
    matchedAnagrafica?.ragione_sociale || customerName,
  );
  const profilo = profiloScelto ?? profiloSuggerito;
  // Lo split si propone per la PA, ma non se l'azienda l'ha spento o l'ente non lo applica.
  const splitDiPartenza = splitPredefinito(aziendaFiscale, matchedAnagrafica as { split_payment?: boolean | null } | null | undefined);
  const clausoleCatalogo = clausoleScelte
    ?? clausolePredefinite(profilo, defaultVat).filter((id) => id !== "split_payment" || splitDiPartenza);
  /**
   * Le condizioni che l'azienda ha scritto per le fatture, dall'archivio «Contratti e condizioni»
   * (07/11/2026): prima si riscrivevano a mano a ogni fattura. Arrivano già spuntate — sono lo
   * standard dell'azienda — e si tolgono con una spunta. Quello che finisce in fattura è una copia:
   * cambiare il modello domani non tocca la fattura di oggi.
   */
  const clausoleDAzienda = useMemo(
    () => condizioniAzienda.clausole.map((c, i) => ({
      id: `azienda:${i}`,
      titolo: (c.titolo ?? "").trim() || "Condizione dell'azienda",
      // Testo semplice: va nella causale dell'XML, dove l'HTML dell'editor non deve arrivare.
      testo: testoPiano(c.testo),
    })).filter((c) => c.testo),
    [condizioniAzienda.clausole],
  );
  const clausoleAziendaAttive = clausoleDAzienda.filter((c) => !aziendaTolte.includes(c.id)).map((c) => c.id);
  // Il netto del certificato è già senza ritenuta: la trattenuta a garanzia non si applica di nuovo.
  const ritenutaGiaTolta = mode === "sal" && !!salAttivo && !!certificatoDelSal(salAttivo.sal_certificati);
  const clausoleAttive = clausoleApplicabili(
    [...clausoleCatalogo, ...clausoleAziendaAttive, ...clausoleMie.map((c) => c.id)], { ritenutaGiaTolta },
  );
  const dataFattura = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  const testoClausola = (id: string) => {
    if (clausola(id)?.effetto === "trattenuta") {
      const t = composta.trattenute.find((x) => x.id === id);
      return t ? testoTrattenuta(t) : "";
    }
    return testiClausole[id]
      ?? clausoleMie.find((c) => c.id === id)?.testo
      ?? clausoleDAzienda.find((c) => c.id === id)?.testo
      ?? (clausola(id) ? testoClausolaAllaData(clausola(id)!, dataFattura) : "");
  };
  const toggleClausolaAzienda = (id: string) =>
    setAziendaTolte((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);

  const scegliProfilo = (p: ProfiloFattura) => {
    setProfiloScelto(p);
    setClausoleScelte(null); // le clausole tipiche del nuovo tipo
  };
  const toggleClausola = (id: string) => {
    const attuali = clausoleCatalogo;
    setClausoleScelte(attuali.includes(id) ? attuali.filter((x) => x !== id) : [...attuali, id]);
  };
  const aggiungiClausolaMia = () => {
    const testo = nuovaClausola.trim();
    if (!testo) return;
    setClausoleMie((prev) => [...prev, { id: `mia:${crypto.randomUUID()}`, testo }]);
    setNuovaClausola("");
  };

  const arrotondamentoMisto = clausoleAttive.some(id => ["reverse_charge", "trattenuta"].includes(clausola(id)?.effetto ?? "")) ? 0 : arrotondamentoProposto;
  const composta = useMemo(
    () => componiFattura(righeBase, clausoleAttive, {
      arrotondamento: arrotondamentoMisto,
      formaGiuridica: aziendaFiscale?.forma_giuridica,
      percentuali: Object.fromEntries(
        Object.entries(percentuali).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, parseImporto(v)]),
      ),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [righeBase, arrotondamentoMisto, clausoleAttive.join("|"), aziendaFiscale?.forma_giuridica, JSON.stringify(percentuali)],
  );
  const previewRighe = composta.righe;
  const righeFattura = previewRighe.filter((r) => !r.id.startsWith("trattenuta-"));
  // Un numero che non si legge ferma la creazione, ma solo dove conta: non in una fase tolta o in un altro modo di compilare.
  const nonSiLeggeLaScelta = (id: string) => !scelta(id).esclusa && nonSiLegge(scelta(id).importo);
  const fonteIlleggibile = mode === "importo"
    ? nonSiLegge(importo.lordo) || nonSiLegge(percScritta) || (!vatSplit && nonSiLegge(importo.aliquota))
    : mode === "articoli" ? nonSiLegge(quotaArticoli)
    : mode === "fasi" && (nonSiLeggeLaScelta("fuori-fasi") || fasiVendute.some((f) => scelta(f.id).aperta
      ? !scelta(f.id).esclusa && vociDiFase(f.id).some((v) => nonSiLeggeLaScelta(v.id)) : nonSiLeggeLaScelta(f.id)));
  const righeIlleggibili = righeFattura.some((r) => {
    const t = testiRighe[r.id];
    return !!t && (nonSiLegge(t.quantita) || Number.isNaN(numeroConSegno(t.prezzo ?? "")) || (!r.natura_iva && nonSiLegge(t.aliquota)));
  });
  const iva10 = clausoleAttive.includes("iva_10_recupero");
  const clausoleIlleggibili = (iva10 && nonSiLegge(valoreBeni))
    || clausoleAttive.some((id) => clausola(id)?.effetto === "trattenuta" && nonSiLegge(percentuali[id]));
  const fonteMostrata = fonteIlleggibile || (fonteAperta ?? (mode === "sal" || righeFattura.length === 0));
  const totali = composta.totali;
  const avvisi = avvisiClausole(clausoleAttive, { ritenutaGiaTolta });

  const scriviRiga = (id: string, patch: TestiRiga) => setTestiRighe((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  // Cambiare importo dal riquadro di sopra ridà la parola al calcolato per quella riga.
  const dimenticaPrezzi = (vale: (idRiga: string) => boolean) => setTestiRighe((prev) => Object.fromEntries(
    Object.entries(prev).map(([id, t]) => {
      if (!vale(id)) return [id, t];
      const { prezzo: _prezzo, quantita: _quantita, ...resto } = t;
      return [id, resto];
    }),
  ));
  const aggiungiRiga = () => setFreeLines((prev) => [...prev, {
    id: crypto.randomUUID(), descrizione: "", quantita: 1, prezzo: 0, aliquota: defaultVat,
  }]);
  const togliRiga = (id: string) => {
    if (freeLines.some((f) => f.id === id)) { setFreeLines((prev) => prev.filter((f) => f.id !== id)); return; }
    if (id.startsWith("importo-rata-")) { cambiaScelta(id, {esclusa:true}); return; }
    if (id === "importo-rata") { setImporto((s) => ({ ...s, lordo: "" })); return; }
    if (orderItems.some((i) => i.id === id)) { toggleItem(id); return; }
    const voce = /^fase:[^:]+:voce:(.+)$/.exec(id);
    const fase = /^fase:([^:]+)$/.exec(id);
    if (voce) cambiaScelta(voce[1], { esclusa: true });
    else if (fase) cambiaScelta(fase[1], { esclusa: true });
    else cambiaScelta(id, { esclusa: true });
  };
  const toggleItem = (id: string) => setExcludedItemIds((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  // ── Create mutation ──────────────────────────────────────────
  const createMutation = useCreateDocumento();
  const linkMutation = useLinkFatturaOrdine();

  // Detrazioni fiscali edilizie + causale/note editabile (richiesta utente:
  // "permetti anche la modifica" + clausole detrazioni per l'edilizia).
  const [detrazione, setDetrazione] = useState<DetrazioneValue>(EMPTY_DETRAZIONE);

  // Commessa ripartita su più bonus: la fattura riguarda UNA pratica, quindi
  // una sola clausola. Qui la si sceglie invece di riscriverla a mano.
  const { bonusMultipli } = useBonusFiscaliFlags();
  const { data: bonusLines = [] } = useQuery({
    queryKey: ["order-bonus-lines", orderId],
    enabled: open && bonusMultipli && !!orderId,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("order_bonus_lines")
        .select("*")
        .eq("order_id", orderId)
        .order("position");
      if (error) throw error;
      return parseBonusLines(data);
    },
  });
  const [noteOverride, setNoteOverride] = useState<string | null>(null);
  const autoNote = useMemo(() => {
    // Con una riga sola la rata e la commessa sono già nella descrizione: qui
    // basta il riferimento, senza ripetere.
    const rif = `Rif. commessa ${orderCode || ""}`.trim();
    if (mode !== "articoli") return rif;
    const rataLabel = selectedInstallment
      ? `${selectedInstallment.label || LABEL_MAP[selectedInstallment.type] || "Pagamento"} — `
      : "";
    return `${rataLabel}${rif} — ${orderDescription}`.trim();
  }, [mode, selectedInstallment, orderCode, orderDescription]);
  // Reset a dialog chiusa.
  useEffect(() => {
    if (!open) {
      setDetrazione(EMPTY_DETRAZIONE);
      setNoteOverride(null);
      setAnteprima(false);
    }
  }, [open]);

  // ── Il documento come uscirà (anteprima e creazione) ─────────
  const clienteSnapshot: ClienteSnapshot | undefined = matchedAnagrafica
    ? {
        ragione_sociale: matchedAnagrafica.ragione_sociale || customerName,
        nome: matchedAnagrafica.nome || undefined,
        cognome: matchedAnagrafica.cognome || undefined,
        partita_iva: matchedAnagrafica.partita_iva || undefined,
        codice_fiscale: matchedAnagrafica.codice_fiscale || undefined,
        codice_sdi: matchedAnagrafica.codice_sdi || undefined,
        pec: matchedAnagrafica.pec || undefined,
        indirizzo_via: matchedAnagrafica.indirizzo_via || undefined,
        indirizzo_cap: matchedAnagrafica.indirizzo_cap || undefined,
        indirizzo_comune: matchedAnagrafica.indirizzo_comune || undefined,
        indirizzo_provincia: matchedAnagrafica.indirizzo_provincia || undefined,
        indirizzo_nazione: matchedAnagrafica.indirizzo_nazione || "IT",
        // Vale il profilo scelto qui: «Ente pubblico» per un cliente segnato B2B fa una fattura PA (FPA12).
        tipo_cliente: tipoClienteDaProfilo(profilo, matchedAnagrafica.tipo_cliente || "B2B"),
        ...(typeof (matchedAnagrafica as { split_payment?: boolean | null }).split_payment === "boolean"
          && { split_payment: (matchedAnagrafica as { split_payment?: boolean }).split_payment }),
      }
    : undefined;

  // ── Riferimenti PA e ufficio dalla commessa (lotto 4) ────────
  // Ordine delle fonti: righe «Dati appalto e fatturazione PA» della commessa; se non ci sono,
  // CIG/CUP del contratto generale e del computo; poi quelli dell'anagrafica. L'ufficio: quello
  // scelto qui, quello della commessa, il predefinito dell'ente.
  const { data: rifCommessa, isPending: rifCommessaPending } = useRiferimentiPaCommessa(open ? orderId : null);
  const { tutti: ufficiEnte } = useUfficiPa(matchedAnagrafica?.id ?? null);
  const datiPa = datiPaFattura({
    commessa: { id: orderId, codice: orderCode },
    anagrafica: matchedAnagrafica ?? null,
    tipoCliente: clienteSnapshot?.tipo_cliente ?? (profilo === "pa" ? "PA" : "B2B"),
    righeCommessa: rifCommessa?.righe ?? [],
    fonti: (rifCommessa?.fonti ?? []).filter((f) => !f.giaPresente),
    uffici: ufficiEnte,
    ufficioScelto,
  });
  const riferimentiPa = allineaRighe(riferimentiScelti ?? datiPa.riferimenti_pa, previewRighe);
  const compatibili = colonneCompatibili(riferimentiPa);
  const clientePA = clienteSnapshot?.tipo_cliente === "PA";
  const anagraficaPA = matchedAnagrafica?.tipo_cliente === "PA";
  const mostraCigCup = profilo === "pa" || clientePA || riferimentiPa.length > 0 || !!rifCommessa?.attivi;

  const baseNote = (noteOverride ?? autoNote).trim();
  const extraNote: string[] = [];
  if (detrazione.active && detrazione.manodoperaEvidenzia && detrazione.manodoperaImporto.trim()) {
    extraNote.push(`Di cui costo manodopera: € ${detrazione.manodoperaImporto.trim()}`);
  }
  const noteDoc = [baseNote, ...extraNote].filter(Boolean).join(" — ");

  // Causale (XML) = clausola delle detrazioni + clausole scelte, nell'ordine del catalogo.
  const ordine = (id: string) => {
    const i = CLAUSOLE_FATTURA.findIndex((c) => c.id === id);
    return i < 0 ? CLAUSOLE_FATTURA.length : i;
  };
  const valoreBeniNum = Math.max(0, parseImporto(valoreBeni));
  const causaleBase = [
    ...(detrazione.active && detrazione.clausola.trim() ? [detrazione.clausola.trim()] : []),
    ...[...clausoleAttive].sort((a, b) => ordine(a) - ordine(b)).map((id) => testoClausola(id).trim()).filter(Boolean),
  ];
  // IVA 10% con beni significativi: il loro valore va scritto in fattura (art. 1 c. 19 L. 205/2017).
  const causaleArr = (iva10 && valoreBeniNum > 0 ? causaliConValoreBeni(causaleBase, valoreBeniNum, dataFattura) : causaleBase).map((c) => conRigheVuote(c));
  // I beni significativi hanno il 10% solo fino al valore del resto della prestazione.
  const imponibileDieci = previewRighe.filter((r) => r.aliquota_iva === "10" && !r.natura_iva).reduce((t, r) => t + r.imponibile, 0);
  const beniOltreLimite = iva10 && valoreBeniNum > 0 && valoreBeniNum > imponibileDieci - valoreBeniNum;

  // ── Pagamento ────────────────────────────────────────────────
  const metodo = metodoScelto
    ?? matchedAnagrafica?.metodo_pagamento_default
    // Colonna di anagrafica_azienda che il tipo non dichiara (come in EditorPagamentoSection).
    ?? (aziendaFiscale as { metodo_pagamento_default?: string | null } | null | undefined)?.metodo_pagamento_default
    ?? "MP05";
  const bonifico = metodo === "MP05";
  const iban = (aziendaFiscale?.iban_principale ?? "").replace(/\s+/g, "").toUpperCase();
  const dataRata = selectedInstallment?.expected_date?.slice(0, 10) || "";
  const dataScadenza =
    scadenza === "vista" ? oggiIso()
    : scadenza === "rata" ? (dataRata || piuGiorni(30))
    : scadenza === "data" ? (dataLibera || piuGiorni(30))
    : scadenza === "30-30-40" ? piuGiorni(30) : piuGiorni(Number(scadenza));
  const scadenzePagamento: ScadenzaPagamento[] = scadenza === "30-30-40"
    ? scadenze30_30_40(totali.totale_da_pagare, new Date(`${oggiIso()}T12:00:00`), metodo as ScadenzaPagamento["metodo_pagamento"])
    : [{
    numero_rata: 1,
    data_scadenza: dataScadenza,
    importo: totali.totale_da_pagare,
    metodo_pagamento: metodo as ScadenzaPagamento["metodo_pagamento"],
    pagato: false,
  }];
  const avvisiPagamento: string[] = [];
  if (bonifico && !iban && !aziendaInLettura) avvisiPagamento.push(tr("Manca l'IBAN dell'azienda: senza, il cliente non sa dove pagare."));
  if (metodo === "MP01" && totali.totale_da_pagare >= LIMITE_CONTANTI) {
    avvisiPagamento.push(tr("In contanti si può pagare solo sotto i 5.000 € (art. 49 D.Lgs. 231/2007): scegli un altro metodo."));
  }
  if (detrazione.active && !bonifico) {
    avvisiPagamento.push(tr("Con la detrazione fiscale il cliente deve pagare con bonifico parlante, altrimenti perde il bonus."));
  }
  if (profilo === "pa" && !bonifico && metodo !== "MP23") {
    avvisiPagamento.push(tr("Gli enti pubblici pagano con bonifico sul conto dedicato (o PagoPA)."));
  }

  const datiDocumento = {
    tipo: clientePA ? ("fattura_pa" as const) : ("fattura" as const),
    cliente_snapshot: clienteSnapshot
      ? snapshotConUfficio(clienteSnapshot, datiPa.ufficio)
      : { ragione_sociale: customerName, tipo_cliente: (profilo === "pa" ? "PA" : profilo === "impresa" ? "B2B" : "B2C") as ClienteSnapshot["tipo_cliente"] },
    ...(matchedAnagrafica?.id && { anagrafica_id: matchedAnagrafica.id }),
    righe: previewRighe,
    riepilogo_iva: totali.riepilogo_iva,
    subtotale: totali.subtotale,
    imponibile_totale: totali.imponibile_totale,
    iva_totale: totali.iva_totale,
    arrotondamento: arrotondamentoMisto,
    totale_documento: totali.totale_documento,
    totale_da_pagare: totali.totale_da_pagare,
    ...composta.effetti,
    ...(composta.effetti.ritenuta_acconto && { ritenuta_importo: totali.ritenuta_importo }),
    ordine_id: orderId,
    note_documento: noteDoc,
    ...(causaleArr.length > 0 && { causale: causaleArr }),
    riferimenti_pa: riferimentiPa,
    ...(clientePA && datiPa.ufficio_pa_id && { ufficio_pa_id: datiPa.ufficio_pa_id }),
    ...(compatibili.cig && { cig: compatibili.cig }),
    ...(compatibili.cup && { cup: compatibili.cup }),
    ...(compatibili.codice_commessa_convenzione && { codice_commessa_convenzione: compatibili.codice_commessa_convenzione }),
    data_scadenza: dataScadenza,
    scadenze_pagamento: scadenzePagamento,
    metodo_pagamento_codice: metodo,
    ...(bonifico && iban && {
      iban_pagamento: iban,
      ...(aziendaFiscale?.bic_swift && { bic_pagamento: aziendaFiscale.bic_swift.trim() }),
      ...(aziendaFiscale?.nome_banca && { nome_banca: aziendaFiscale.nome_banca.trim() }),
      intestatario_conto: (aziendaFiscale?.intestatario_conto || aziendaFiscale?.ragione_sociale || "").trim(),
    }),
  };

  const documentoAnteprima = {
    ...datiDocumento,
    numero: "Bozza",
    data_emissione: dataFattura,
    cliente_snapshot: datiDocumento.cliente_snapshot ?? {
      ragione_sociale: customerName,
      tipo_cliente: profilo === "pa" ? "PA" : profilo === "impresa" ? "B2B" : "B2C",
    },
  } as unknown as EditorState;

  const handleCreaFattura = async () => {
    if (rataGiaFatturata(selectedInstallment)) {
      apriFatturaCollegata();
      return;
    }
    if (fonteIlleggibile || righeIlleggibili || clausoleIlleggibili) {
      toast.error(tr("Numero non valido"));
      moduloRef.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]:not(:disabled)')?.focus();
      return;
    }
    if (salNonLetti) {
      toast.error(tr("Non riesco a leggere i SAL della commessa: chiudi e riapri la finestra prima di creare la fattura."));
      return;
    }
    if (documentiErrore || documentiLoading || !companyId) {
      toast.error(tr("Non riesco a verificare le fatture già collegate. Apri Fatturazione e controlla le ripartizioni prima di creare una fattura."));
      return;
    }
    const verificaPiano = await pianoRateVerifica.refetch();
    if (verificaPiano.error || verificaPiano.data !== false) {
      toast.error(tr("Il piano rate è da verificare: gli importi non coincidono con le fatture collegate oppure non è stato possibile verificarli."));
      return;
    }
    if (datiAziendaInArrivo || schedaFiscale.ferma) {
      toast.error(tr("Attendi la verifica dell’anagrafica o riprova il caricamento."));
      return;
    }
    // Blocca la creazione di una fattura senza righe (non emettibile).
    if (previewRighe.length === 0) {
      toast.error(tr("Nessuna riga da fatturare"), {
        description: mode === "importo"
          ? tr("Scrivi l'importo da fatturare o aggiungi una riga.")
          : mode === "sal"
            ? tr("Scegli un SAL con una quota da fatturare o aggiungi una riga.")
            : mode === "fasi"
              ? tr("Scrivi quanto fatturare di almeno una fase o aggiungi una riga.")
              : tr("Includi almeno un articolo o aggiungi una riga descrittiva."),
      });
      return;
    }

    if (vatSplit && previewRighe.some(r => !r.natura_iva && ![10,22].includes(Number(r.aliquota_iva)))) {
      toast.error(tr("Verifica la ripartizione IVA"), {description:tr("Questo contratto ha IVA mista: indica il 10% o il 22% su ciascuna riga, oppure scegli esplicitamente il regime fiscale applicabile.")});
      return;
    }

    if (previewRighe.some((r) => !r.descrizione.trim())) {
      toast.error(tr("C'è una riga senza descrizione"), { description: tr("Scrivila o togli la riga.") });
      return;
    }

    // La protezione dura fino al termine dei collegamenti, anche dopo la creazione
    // della bozza: un secondo clic non deve creare una seconda fattura.
    if (invioInCorso.current) return;
    invioInCorso.current = true;
    setSalvataggio(true);
    try {
      const doc = await createMutation.mutateAsync(datiDocumento);
      // La rata scelta resta legata alla fattura (25/09/2026): pagata
      // l'una, pagata l'altra (collega_rata_fattura e i trigger allinea_*).
      // Prima l'id della rata si buttava dopo aver costruito la fattura.
      const rataId = selectedInstallment?.id;
      let quotaRegistrata = false;
      if (rataId) {
        const { error: rataErr } = await supabase.rpc("collega_rata_fattura" as never, {
          p_rata_id: rataId,
          p_documento_id: doc.id,
        } as never);
        if (rataErr) {
          toast.warning(tr("Fattura creata, ma non collegata alla rata"), { description: rataErr.message });
        } else {
          quotaRegistrata = true;
          await queryClient.invalidateQueries({ queryKey: queryKeys.orders.installments(orderId) });
        }
      }
      // Completa il collegamento documento↔commessa prima di
      // navigare. Se il link fallisce non lasciamo la fattura "orfana"
      // senza avvisare l'utente (stesso pattern di CreaDDTDialog).
      if (companyId) {
        try {
          await linkMutation.mutateAsync({
            fatturaId: doc.id,
            ordineId: orderId,
            // Con la rata il database ha già registrato la quota intera: ripeterla qui viene rifiutato.
            importoAssociato: quotaRegistrata ? undefined : totali.totale_documento,
            companyId,
          });
        } catch (err) {
          toast.error(tr("Fattura creata ma collegamento commessa fallito"), {
            description:
              err instanceof Error ? err.message : tr("Apri il documento e riprova dal dettaglio."),
          });
          onOpenChange(false);
          navigate(`/azienda/documenti/${doc.id}?ordine_link=${orderId}`);
          return;
        }
      }
      queryClient.invalidateQueries({ queryKey: ["order-documenti-for-invoice", orderId] });
      onOpenChange(false);
      if (onApriBozza) onApriBozza(doc.id);
      else navigate(`/azienda/documenti/${doc.id}?ordine_link=${orderId}`);
    } catch {
      // useCreateDocumento mostra già l'errore; il modulo resta aperto per riprovare.
    } finally {
      invioInCorso.current = false;
      setSalvataggio(false);
    }
  };

  const clausoleDelTipo = clausolePerProfilo(profilo);
  const clausoleAltre = CLAUSOLE_FATTURA.filter((c) => !c.profili.includes(profilo));
  const altreAttive = clausoleAltre.filter((c) => clausoleCatalogo.includes(c.id)).length;
  const sectionTitle = "text-xs font-semibold text-muted-foreground uppercase tracking-wider";

  const rigaClausola = (id: string, titolo: string, aiuto?: string, rimuovibile = false) => {
    const attiva = clausoleAttive.includes(id);
    const testo = testoClausola(id);
    const c = clausola(id);
    const giaNelCertificato = ritenutaGiaTolta && c?.effetto === "trattenuta";
    if (giaNelCertificato) aiuto = tr("Già tolta dal certificato di pagamento del SAL: qui non si toglie una seconda volta.");
    return (
      <div key={id} className={`px-3 py-2 space-y-1.5 ${attiva ? "" : "opacity-70"}`}>
        <div className="flex items-start gap-2">
          {rimuovibile ? (
            <Check className="h-4 w-4 mt-0.5 text-primary shrink-0" />
          ) : (
            <Checkbox id={`cl-${id}`} checked={attiva} disabled={giaNelCertificato} onCheckedChange={() => toggleClausola(id)} className="mt-0.5" />
          )}
          <label htmlFor={`cl-${id}`} className="flex-1 min-w-0 cursor-pointer">
            <span className="text-xs font-medium">{titolo}</span>
            {c?.effetto && (
              <span className="ml-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                {c.effetto === "ritenuta_condominio" ? tr("cambia il netto da pagare") : c.effetto === "trattenuta" ? tr("cambia l'importo") : tr("cambia l'IVA")}
              </span>
            )}
            {aiuto && <span className="block text-[11px] text-muted-foreground leading-snug">{aiuto}</span>}
          </label>
          {rimuovibile && (
            <button
              type="button"
              onClick={() => setClausoleMie((prev) => prev.filter((x) => x.id !== id))}
              className="text-muted-foreground hover:text-red-600"
              title={tr("Togli la clausola")}
              aria-label={tr("Togli: {titolo}", { titolo })}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {attiva && c?.effetto === "trattenuta" && (
          <div className="ml-6 space-y-1">
            <label className="flex items-baseline gap-1.5 text-[11px] text-muted-foreground">
              {tr("Percentuale")}
              <span className="w-16">
                <CampoNumeroIT
                  testo={percentuali[id] ?? testoDelNumero(c.percentuale)}
                  onTesto={(testo) => setPercentuali((prev) => ({ ...prev, [id]: testo }))}
                  className="h-6 text-[11px] text-right tabular-nums px-1.5"
                />
              </span>
              %
            </label>
            {testo && <p className="text-[11px] leading-snug rounded bg-muted/40 px-2 py-1.5">{testo}</p>}
          </div>
        )}
        {attiva && id === "iva_10_recupero" && (
          <div className="ml-6 space-y-1">
            <label className="flex flex-wrap items-baseline gap-1.5 text-[11px] text-muted-foreground">
              {tr("Valore dei beni significativi in questa fattura (infissi, sanitari, caldaie, climatizzatori…)")}
              <span className="w-28">
                <CampoNumeroIT
                  testo={valoreBeni}
                  onTesto={setValoreBeni}
                  placeholder="0,00"
                  className="h-6 text-[11px] text-right tabular-nums px-1.5"
                />
              </span>
              €
            </label>
            <p className="text-[11px] text-muted-foreground leading-snug">
              {tr("Obbligatorio indicarlo se ce ne sono (art. 1, c. 19, L. 205/2017): la frase va in fattura da sola.")}
            </p>
            {beniOltreLimite && (
              <p className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                {tr("I beni superano il resto della prestazione: la parte in più va al 22% (DM 29/12/1999).")}{" "}
                {tr("Dividila nell'editor con «Beni significativi».")}
              </p>
            )}
          </div>
        )}
        {attiva && (c ? c.testo !== "" && c.effetto !== "trattenuta" : true) && (
          <Textarea
            aria-label={tr("Testo clausola: {titolo}", { titolo })}
            value={testo}
            onChange={(e) => setTestiClausole((prev) => ({ ...prev, [id]: e.target.value }))}
            rows={2}
            className="text-xs ml-6 w-[calc(100%-1.5rem)]"
            maxLength={600}
          />
        )}
      </div>
    );
  };

  // ── Render ───────────────────────────────────────────────────
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ampiezza="spazio" struttura="scorrevole" className="fattura-commessa-dialog gap-0 p-0">
        <DialogHeader className="border-b px-4 py-3 pr-12 sm:px-5 sm:pr-12">
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" />
            {tr("Crea fattura da commessa {codice}", { codice: orderCode ?? "" })}
          </DialogTitle>
          <DialogDescription>{customerName ? tr("Bozza per {cliente}", { cliente: customerName }) : tr("Bozza")}</DialogDescription>
        </DialogHeader>

        <div className="fattura-commessa-workspace">
        <div className="fattura-commessa-modulo" ref={moduloRef}>
        <dl className="fattura-commessa-riepilogo" aria-label={tr("Riepilogo della bozza")}>
          <div>
            <dt>{tr("Origine")}</dt>
            <dd>{mode === "sal" ? salAttivo ? tr("Verbale SAL n. {n}", { n: salAttivo.numero_sal }) : tr("Scegli un verbale")
              : mode === "fasi" ? tr("Fasi della commessa") : mode === "articoli" ? tr("Articoli") : tr("Importo libero")}</dd>
          </div>
          <div><dt>{tr("Rata collegata")}</dt><dd>{selectedInstallment ? selectedInstallment.label || tr(LABEL_MAP[selectedInstallment.type] || "Pagamento") : tr("Nessuna")}</dd></div>
          <div>
            <dt>{tr("Totale fattura")}</dt>
            <dd className="text-primary">{fmt(totali.totale_documento)}</dd>
            <small>{tr("{imponibile} imponibile · IVA {iva}", { imponibile: fmt(totali.imponibile_totale), iva: fmt(totali.iva_totale) })}
              {previewRighe.some((r) => r.natura_iva?.startsWith("N6")) && ` ${tr("(inversione contabile)")}`}</small>
          </div>
        </dl>

        {/* ── Cliente e tipo di fattura ───────────────────── */}
        <div className="fattura-commessa-cliente rounded-lg border px-3 py-1.5">
          <div className="flex items-center gap-3">
            <User className="h-4 w-4 text-muted-foreground shrink-0" />
            <div className="flex-1 min-w-0">
              <SceltaSchedaFiscale stato={schedaFiscale} />
              {matchedAnagrafica ? (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <Check className="h-3 w-3 text-green-600" />
                  <span className="text-xs text-green-700 dark:text-green-400">
                    {tr("Anagrafica trovata")}
                    {matchedAnagrafica.partita_iva && ` · P.IVA ${matchedAnagrafica.partita_iva}`}
                  </span>
                </div>
              ) : !schedaFiscale.ferma && (
                <span className="text-xs text-orange-800">
                  {tr("Anagrafica fiscale non collegata: la bozza conserva il nome della commessa. Nell’editor seleziona il soggetto corretto o crea la sua anagrafica e completa i dati fiscali.")}
                </span>
              )}
            </div>
          </div>
          <details className="fattura-commessa-opzione group space-y-2">
            <summary>
              <span>{tr("Tipo cliente")}</span>
              <span className="font-normal text-muted-foreground">{(() => { const l = PROFILI_FATTURA.find((p) => p.id === profilo)?.label; return l ? tr(l) : l; })()}</span>
              <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden />
            </summary>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {PROFILI_FATTURA.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={profilo === p.id}
                  onClick={() => scegliProfilo(p.id)}
                  title={tr(p.aiuto)}
                  className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
                    profilo === p.id
                      ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                      : "bg-background hover:bg-muted/40 border-border text-foreground"
                  }`}
                >
                  {tr(p.label)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {(() => { const a = PROFILI_FATTURA.find((p) => p.id === profilo)?.aiuto; return a ? tr(a) : a; })()}
              {profiloScelto === null && matchedAnagrafica && ` ${tr("Proposto dall'anagrafica.")}`}
            </p>
          </details>
        </div>

        {/* ── Rata di riferimento ─────────────────────────── */}
        {installments.length > 0 && (
          <>
            <Separator />
            <div className="space-y-2">
              <p className={sectionTitle}>{tr("Rata di riferimento")}</p>
              {/* A capo anche su telefono: in una fila che scorre, la rata scelta poteva restare fuori dallo schermo. */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={!selectedInstallment}
                  onClick={togliRata}
                  className="rounded-full border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted/30 aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300"
                >
                  {tr("Nessuna rata")}
                </button>
                {installments.map((inst) => {
                  const key = inst.id || `pos-${inst.position}`;
                  const isSelected = selectedInstId === key;
                  const fatturata = rataGiaFatturata(inst);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => scegliRata(inst, key)}
                      title={fatturata ? (inst.fattura?.numero ? tr("Già fatturata con {numero}", { numero: inst.fattura.numero }) : tr("Già fatturata")) : inst.is_paid ? tr("Pagata") : undefined}
                      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                        isSelected
                          ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                          : inst.is_paid
                          ? "bg-muted/40 text-muted-foreground border-muted"
                          : "bg-background hover:bg-muted/30 border-border"
                      }`}
                    >
                      <span>{inst.label || tr(LABEL_MAP[inst.type] || "Pagamento")}</span>{" "}
                      {inst.amount != null && <span className="tabular-nums">{fmt(inst.amount)}</span>}
                      {fatturata && (
                        <span className={`inline-flex items-center gap-0.5 rounded px-1 text-[10px] font-medium ${isSelected ? "bg-orange-100 dark:bg-orange-500/20" : "bg-muted text-muted-foreground"}`}>
                          <Receipt className="h-2.5 w-2.5" /> {inst.fattura?.numero ?? tr("Fatturata")}
                        </span>
                      )}
                      {inst.is_paid && (
                        <Check className={`h-3 w-3 ml-0.5 ${isSelected ? "" : "text-green-600"}`} aria-label={tr("Pagata")} />
                      )}
                    </button>
                  );
                })}
              </div>
              {rataGiaFatturata(selectedInstallment) ? (
                <p className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                  {selectedInstallment?.fattura?.numero ? tr("Questa rata è già fatturata con {numero}.", { numero: selectedInstallment.fattura.numero }) : tr("Questa rata è già fatturata.")}
                </p>
              ) : selectedInstallment?.is_paid && (
                <p className="flex items-center gap-1.5 text-[11px] text-orange-800 dark:text-orange-300">
                  <AlertTriangle className="h-3 w-3" /> {tr("Questa rata risulta già pagata.")}
                </p>
              )}
              {selectedInstallment && mode !== "importo" && totali.totale_documento > 0 && Math.abs(totali.totale_documento - (selectedInstallment.amount || 0)) > 1 && (
                <p className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                  {tr("La fattura vale {fattura}, la rata {rata}: pagata la fattura, la rata risulterà pagata per intero. Se non è così, togli la rata con un clic.", { fattura: fmt(totali.totale_documento), rata: fmt(selectedInstallment.amount || 0) })}
                </p>
              )}
            </div>
          </>
        )}

        <Separator />

        {/* ── Cosa fatturi ─────────────────────────────────── */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={`${sectionTitle} flex items-center gap-1.5`}>
              {tr("Righe della fattura ({n})", { n: righeFattura.length })}
            </p>
            {/* Solo ciò che su questa commessa esiste: il SAL, le fasi vendute, gli articoli. */}
            <div className="inline-flex flex-wrap rounded-md border p-0.5 bg-muted/40" role="group" aria-label={tr("Compila le righe da")}>
              {([
                { id: "importo", etichetta: tr("Un importo"), icona: Receipt },
                ...(salDisponibili.length > 0 ? [{ id: "sal", etichetta: "SAL", icona: ClipboardCheck }] : []),
                ...(fasiVendute.length > 0 ? [{ id: "fasi", etichetta: tr("Fasi"), icona: Layers }] : []),
                ...(orderItems.length > 0 ? [{ id: "articoli", etichetta: tr("Articoli"), icona: Package }] : []),
              ] as Array<{ id: ModoFattura; etichetta: string; icona: typeof Receipt }>).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={mode === o.id}
                  onClick={() => {
                    // Sulla scelta già attiva apre o chiude il riquadro; su un'altra compila da lì e lo apre.
                    setFonteAperta(mode === o.id ? fonteIlleggibile || !fonteMostrata : true);
                    if (mode === "sal" && o.id !== "sal") {
                      setRataManualeId(selectedInstallment ? selectedInstId ?? null : null);
                      if (o.id === "importo") applicaRata(selectedInstallment);
                    }
                    setModoScelto(o.id);
                  }}
                  className={`text-xs px-2.5 py-1 rounded ${mode === o.id ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}
                >
                  <o.icona className="h-3.5 w-3.5 inline mr-1 -mt-0.5" />
                  {o.etichetta}
                </button>
              ))}
            </div>
          </div>

          {caricamento ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {/* Fatture già fatte senza dettaglio: le quote di fasi e SAL non possono saperlo. */}
              {!pianoRateAffidabile && statoRate !== "in_caricamento" && !pianoRateVerifica.isPending && !pianoRateVerifica.isFetching && <p role="alert" className="text-xs text-orange-800">{tr("Il piano rate è da verificare: gli importi non coincidono con le fatture collegate oppure non è stato possibile verificarli.")}</p>}
              {articoliNonLetti && <p role="alert" className="text-xs text-orange-800">{tr("Non riesco a leggere gli articoli della commessa: chiudi e riapri la finestra.")}</p>}
              {(fasiNonLette || vociNonLette) && <p role="alert" className="text-xs text-orange-800">{tr("Non riesco a leggere fasi e voci della commessa.")}</p>}
              {salNonLetti && <p role="alert" className="text-xs text-orange-800">{tr("Non riesco a leggere i SAL della commessa: chiudi e riapri la finestra prima di creare la fattura.")}</p>}
              {documentiErrore && (
                <p className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                  {tr("Non riesco a verificare le fatture già collegate. Apri Fatturazione e controlla le ripartizioni prima di creare una fattura.")}
                </p>
              )}
              {riservatoInBozza > 0 && <p role="status" className="text-xs text-orange-800">{tr("{importo} IVA esclusa sono in bozza e non sono fatturato emesso. Trovi le bozze in «Fatture e Incassi».", { importo: fmt(riservatoInBozza) })}</p>}
              {(mode === "fasi" || (mode === "sal" && salAttivo && statoSal(salAttivo).stato === "da_fatturare")) && fatturato.senzaDettaglio > 0 && (
                <p className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                  {tr("Su questa commessa ci sono già {importo} senza IVA in fatture o bozze senza dettaglio per fase:", { importo: fmt(fatturato.senzaDettaglio) })} {mode !== "fasi" ? (salAttivo && certificatoDelSal(salAttivo.sal_certificati) ? tr("controlla che non comprendano già questo SAL.") : tr("se è un acconto, questo SAL senza certificato di pagamento non lo toglie e lo fatturi una seconda volta: aggiungi il certificato al SAL (recupero acconto) prima di fatturare.")) : Number.isFinite(residuoContratto) ? tr("le quote proposte si fermano ai {importo} che restano del contratto.", { importo: fmt(residuoContratto) }) : tr("controlla le quote prima di creare la fattura.")}
                </p>
              )}
              {/* Le righe di un SAL non dicono quali fasi contenevano: dopo averlo fatturato,
                  le stesse fasi si ripresentano come da fatturare (04/11/2026). */}
              {mode === "fasi" && fatturato.salFatturati.size > 0 && (
                <p className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                  {tr(fatturato.salFatturati.size === 1 ? "Un SAL è già stato fatturato su questa commessa: i lavori che c'erano dentro compaiono qui come ancora da fatturare. Controlla di non fatturarli due volte." : "{n} SAL sono già stati fatturati su questa commessa: i lavori che c'erano dentro compaiono qui come ancora da fatturare. Controlla di non fatturarli due volte.", { n: fatturato.salFatturati.size })}
                </p>
              )}
              {mode !== "importo" && contrattoNetto > 0 && round2(fatturato.totale + totali.imponibile_totale) > contrattoNetto + 1 && (
                <p className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                  {tr("Con questa bozza il totale delle fatture e bozze arriva a {totale}, oltre il contratto di {contratto} senza IVA.", { totale: fmt(round2(fatturato.totale + totali.imponibile_totale)), contratto: fmt(contrattoNetto) })}
                </p>
              )}

              {/* Chi ci scrive lo tiene aperto: la prima cifra fa nascere la riga, e la fattura non è più vuota. */}
              {fonteMostrata && <div className="space-y-3" onChange={() => setFonteAperta(true)}>
                  {vatSplit && <p role="status" className="rounded-md bg-blue-50 p-2 text-xs text-blue-900">{tr("IVA mista: proponiamo due righe al 10% e al 22% in proporzione al contratto. Verifica le quote nelle righe della fattura prima di salvare; per SAL, fasi e articoli conferma l’aliquota di ogni riga.")}</p>}
              {/* Una riga a corpo: l'importo della rata, che si cambia in € o in %. */}
              {mode === "importo" && (
                <div className="rounded-lg border p-3 space-y-2.5">
                  {ritenutaDaSvincolare > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-[11px]">
                      <span>{tr("Ritenuta di garanzia trattenuta sui SAL:")} <strong className="tabular-nums">{fmt(ritenutaDaSvincolare)}</strong> {tr("senza IVA. Si fattura allo svincolo (collaudo o scadenza).")}</span>
                      <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => {
                        setRataManualeId(null);
                        setPercScritta(null);
                        setImporto({ descrizione: `${DESCRIZIONE_SVINCOLO} trattenuta sui SAL${orderCode ? ` — commessa ${orderCode}` : ""}`, lordo: scriviImporto(ritenutaDaSvincolare * (1 + defaultVat / 100)), aliquota: String(defaultVat) });
                        dimenticaPrezzi((id) => id.startsWith("importo-rata"));
                      }}>{tr("Fattura lo svincolo")}</Button>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 items-end has-[[aria-invalid]]:items-start">
                    <div className="space-y-1">
                      <Label htmlFor="fatt-imp-lordo" className="text-[11px] text-muted-foreground">{tr("Importo IVA inclusa")}</Label>
                      <CampoNumeroIT
                        id="fatt-imp-lordo"
                        testo={importo.lordo}
                        onTesto={(lordo) => { setPercScritta(null); setImporto((s) => ({ ...s, lordo })); dimenticaPrezzi((id) => id.startsWith("importo-rata")); }}
                        className="h-8 text-xs text-right tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="fatt-imp-perc" className="text-[11px] text-muted-foreground">{tr("% del contratto")}</Label>
                      <CampoNumeroIT
                        id="fatt-imp-perc"
                        testo={percScritta ?? (contratto > 0 ? scriviPercentuale(percentualeImporto) : "")}
                        onTesto={(testo) => {
                          setPercScritta(testo);
                          if (nonSiLegge(testo)) return;
                          setImporto((s) => ({ ...s, lordo: scriviImporto((contratto * parseImporto(testo)) / 100) }));
                          dimenticaPrezzi((id) => id.startsWith("importo-rata"));
                        }}
                        onBlur={() => { if (!nonSiLegge(percScritta)) setPercScritta(null); }}
                        disabled={contratto <= 0}
                        className="h-8 text-xs text-right tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="fatt-imp-iva" className="text-[11px] text-muted-foreground">IVA %</Label>
                      {vatSplit
                        ? <Input id="fatt-imp-iva" disabled value="10% / 22%" className="h-8 text-xs text-right tabular-nums" />
                        : <CampoNumeroIT
                          id="fatt-imp-iva"
                          testo={importo.aliquota}
                          onTesto={(aliquota) => setImporto((s) => ({ ...s, aliquota }))}
                          className="h-8 text-xs text-right tabular-nums"
                        />}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      {contratto > 0 && tr("Contratto {importo}", { importo: fmt(contratto) })}
                      {!!selectedInstallment?.amount && (
                        <>{contratto > 0 && " · "}{tr("rata prevista {importo}", { importo: fmt(selectedInstallment.amount) })}
                          {contratto > 0 && ` (${scriviPercentuale(((selectedInstallment.amount || 0) / contratto) * 100)}%)`}</>
                      )}
                    </span>
                    {selectedInstallment && round2(lordoImporto) !== round2(selectedInstallment.amount || 0) && (
                      <button
                        type="button"
                        onClick={() => applicaRata(selectedInstallment)}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" /> {tr("Torna all'importo della rata")}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* SAL: la quota nuova del verbale, voce per voce. */}
              {mode === "sal" && (
                <div className="border rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-muted/60 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {tr("Verbali SAL · importi senza IVA")}
                  </div>
                  <div className="divide-y max-h-56 overflow-auto">
                    {salDisponibili.map((sal) => {
                      const { stato, quota: quotaSal } = statoSal(sal);
                      const attivo = salAttivo?.id === sal.id;
                      return (
                        <button
                          key={sal.id}
                          type="button"
                          disabled={stato !== "da_fatturare"}
                          aria-pressed={attivo}
                          onClick={() => scegliSal(sal.id)}
                          className={`w-full grid grid-cols-[1fr_auto] gap-2 px-3 py-2 text-left text-xs ${attivo ? "bg-primary/5" : "hover:bg-muted/30"} disabled:opacity-60 disabled:hover:bg-transparent`}
                        >
                          <span className="min-w-0">
                            <span className="font-medium">{tr("SAL n. {n}", { n: sal.numero_sal })}</span>
                            {sal.data_emissione && <span className="text-muted-foreground"> · {dataIt(sal.data_emissione)}</span>}
                            <span className="text-muted-foreground"> · {tr("cumulativo {importo}", { importo: fmt(Number(sal.importo_totale)) })}</span>
                          </span>
                          <span className="text-right tabular-nums">
                            {stato === "gia_fatturato"
                              ? <span className="text-green-700 dark:text-green-400">{tr("Già fatturato")}</span>
                              : stato === "senza_quota"
                                ? <span className="text-muted-foreground">{tr("Niente di nuovo")}</span>
                                : <span className="font-medium">{fmt(quotaSal)}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Fasi: venduto, avanzamento, già fatturato e quanto fatturare ora. */}
              {mode === "fasi" && (
                <div className="border rounded-lg overflow-hidden">
                  <div className="hidden sm:grid grid-cols-[22px_1fr_84px_44px_84px_96px] gap-1 px-3 py-1.5 bg-muted/60 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span />
                    <span>{tr("Fase · senza IVA")}</span>
                    <span className="text-right">{tr("Venduto")}</span>
                    <span className="text-right">{tr("Avanz.")}</span>
                    <span className="text-right">{tr("In fatture/bozze")}</span>
                    <span className="text-right">{tr("Ora")}</span>
                  </div>
                  <div className="divide-y max-h-72 overflow-auto">
                    {fasiVendute.map((f) => {
                      const s = scelta(f.id);
                      const vociFase = vociDiFase(f.id);
                      return (
                        <div key={f.id} className={s.esclusa ? "opacity-45" : ""}>
                          <div className="grid grid-cols-[22px_1fr_96px] sm:grid-cols-[22px_1fr_84px_44px_84px_96px] gap-1 px-3 py-2 text-xs items-center">
                            <Checkbox checked={!s.esclusa} onCheckedChange={() => cambiaScelta(f.id, { esclusa: !s.esclusa })} aria-label={tr("In fattura: {voce}", { voce: f.nome })} />
                            <span className="min-w-0">
                              <span className="leading-tight line-clamp-2">{f.nome}</span>
                              {vociFase.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => cambiaScelta(f.id, { aperta: !s.aperta })}
                                  aria-expanded={!!s.aperta}
                                  className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] font-medium text-primary hover:underline"
                                >
                                  <ChevronRight className={`h-3 w-3 transition-transform ${s.aperta ? "rotate-90" : ""}`} />
                                  {tr(vociFase.length === 1 ? "{n} voce del computo" : "{n} voci del computo", { n: vociFase.length })}
                                </button>
                              )}
                              <span className="block sm:hidden text-[10px] text-muted-foreground tabular-nums">
                                {fmt(f.venduto)} · {f.avanzamento}% · {tr("in fatture/bozze {importo}", { importo: fmt(f.gia) })}
                              </span>
                            </span>
                            <span className="hidden sm:block text-right tabular-nums text-muted-foreground">{fmt(f.venduto)}</span>
                            <span className="hidden sm:block text-right tabular-nums text-muted-foreground">{f.avanzamento}%</span>
                            <span className="hidden sm:block text-right tabular-nums text-muted-foreground">{fmt(f.gia)}</span>
                            {s.aperta ? (
                              <span className="text-right tabular-nums font-medium">{fmt(importoFase(f))}</span>
                            ) : (
                              <div>
                                <CampoNumeroIT
                                  testo={s.importo ?? scriviImporto(f.calcolato)}
                                  onTesto={(importo) => cambiaScelta(f.id, { importo })}
                                  disabled={!!s.esclusa}
                                  aria-label={tr("Importo da fatturare: {voce}", { voce: f.nome })}
                                  className="h-7 text-xs text-right tabular-nums px-1.5"
                                />
                              </div>
                            )}
                          </div>
                          {s.aperta && !s.esclusa && (
                            <div className="divide-y bg-muted/20">
                              {vociFase.map((v) => {
                                const sv = scelta(v.id);
                                const giaVoce = fatturato.perVoce.get(v.id) ?? 0;
                                const calcolato = voceCalcolata(v, f);
                                return (
                                  <div key={v.id} className={`grid grid-cols-[22px_1fr_96px] gap-1 py-1.5 pl-8 pr-3 text-[11px] items-center ${sv.esclusa ? "opacity-45" : ""}`}>
                                    <Checkbox checked={!sv.esclusa} onCheckedChange={() => cambiaScelta(v.id, { esclusa: !sv.esclusa })} aria-label={tr("In fattura: {voce}", { voce: v.descrizione })} />
                                    <span className="min-w-0 leading-tight">
                                      <span className="line-clamp-2">{v.descrizione}</span>
                                      <span className="block text-[10px] text-muted-foreground tabular-nums">
                                        {v.quantita != null && v.unita ? `${String(v.quantita).replace(".", ",")} ${v.unita} · ` : ""}{fmt(Number(v.importo))}
                                        {giaVoce > 0 ? ` · ${tr("in fatture/bozze {importo}", { importo: fmt(giaVoce) })}` : ""}
                                      </span>
                                    </span>
                                    <div>
                                      <CampoNumeroIT
                                        testo={sv.importo ?? scriviImporto(calcolato)}
                                        onTesto={(importo) => cambiaScelta(v.id, { importo })}
                                        disabled={!!sv.esclusa}
                                        aria-label={tr("Importo da fatturare: {voce}", { voce: v.descrizione })}
                                        className="h-6 text-[11px] text-right tabular-nums px-1.5"
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {fuoriFasi > 0 && (
                      <div className="grid grid-cols-[22px_1fr_96px] sm:grid-cols-[22px_1fr_84px_44px_84px_96px] gap-1 px-3 py-2 text-xs items-center">
                        <span />
                        <span className="leading-tight text-muted-foreground">{tr("Fuori dalle fasi")}</span>
                        <span className="hidden sm:block text-right tabular-nums text-muted-foreground">{fmt(fuoriFasi)}</span>
                        <span className="hidden sm:block" />
                        <span className="hidden sm:block" />
                        <div>
                          <CampoNumeroIT
                            testo={scelta("fuori-fasi").importo ?? ""}
                            onTesto={(importo) => cambiaScelta("fuori-fasi", { importo })}
                            placeholder="0,00"
                            aria-label={tr("Importo da fatturare fuori dalle fasi")}
                            className="h-7 text-xs text-right tabular-nums px-1.5"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  {entroContratto.ridottoDa !== null && (
                    <p role="note" className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
                      {tr("Le lavorazioni valevano {pieno}, il contratto è di {contratto}: gli importi sono già ridotti per rientrare nel contratto.", { pieno: fmt(entroContratto.ridottoDa), contratto: fmt(contrattoNetto) })}
                    </p>
                  )}
                  {contrattoNetto > 0 && totaleFasi > contrattoNetto + 1 && (
                    <p className="flex items-start gap-1.5 border-t px-3 py-1.5 text-[11px] text-orange-800 dark:text-orange-300">
                      <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                      {tr("Le fasi sommano {fasi}, il contratto {contratto} senza IVA: controlla il venduto delle fasi.", { fasi: fmt(totaleFasi), contratto: fmt(contrattoNetto) })}
                    </p>
                  )}
                </div>
              )}

              {mode === "articoli" && articoliOltre > 0 && (
                <p role="status" className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  {tr("Gli articoli valgono {articoli}, la commessa {contratto} senza IVA: lo sconto sul totale non è nei prezzi degli articoli.", { articoli: fmt(contrattoNetto + articoliOltre), contratto: fmt(contrattoNetto) })}
                </p>
              )}
              {/* Articoli della commessa: spunta cosa mettere in fattura e a che quota. */}
              {mode === "articoli" && orderItems.length > 0 && (
                <div className="border rounded-lg overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-muted/60">
                    <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <Package className="h-3 w-3" /> {tr("Articoli · {inclusi}/{totale} in fattura", { inclusi: includedItemRighe.length, totale: orderItems.length })}
                    </span>
                    <div className="flex items-center gap-3">
                      <label className="flex items-baseline gap-1.5 text-[11px] text-muted-foreground" title={tr("Per fatturare un SAL sugli articoli: ogni articolo al X%")}>
                        {tr("Quota")}
                        <span className="w-14">
                          <CampoNumeroIT
                            testo={quotaArticoli}
                            onTesto={(testo) => { setQuotaArticoli(testo); dimenticaPrezzi((id) => orderItems.some((i) => i.id === id)); }}
                            className="h-6 text-[11px] text-right tabular-nums px-1.5"
                          />
                        </span>
                        %
                      </label>
                      <button type="button" className="text-[10px] font-medium text-primary hover:underline" onClick={() => setExcludedItemIds(new Set())}>{tr("Tutti")}</button>
                      <button type="button" className="text-[10px] font-medium text-muted-foreground hover:underline" onClick={() => setExcludedItemIds(new Set(orderItems.map((i) => i.id)))}>{tr("Nessuno")}</button>
                    </div>
                  </div>
                  <div className="divide-y max-h-56 overflow-auto">
                    {orderItems.map((item) => {
                      const included = !excludedItemIds.has(item.id);
                      return (
                        <label
                          key={item.id}
                          className={`grid grid-cols-[22px_1fr_84px] gap-1 px-3 py-1.5 text-xs items-center cursor-pointer transition-colors hover:bg-muted/30 ${included ? "" : "opacity-45"}`}
                        >
                          <Checkbox checked={included} onCheckedChange={() => toggleItem(item.id)} />
                          <span className="leading-tight line-clamp-1">{item.name}</span>
                          <span className="text-right tabular-nums text-muted-foreground">{fmt(((item.quantity ?? 1) * (item.unit_price ?? 0) * quota) / 100)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              </div>}

              {/* Le righe, come in qualsiasi fattura: ognuna si scrive, si cambia, si toglie. */}
              <div className="rounded-lg border overflow-hidden">
                <div className="divide-y">
                  {righeFattura.map((r) => {
                    const t = testiRighe[r.id] ?? {};
                    const testo = t.descrizione ?? r.descrizione;
                    const campo = "h-7 px-1.5 text-xs tabular-nums";
                    const etichetta = "flex items-baseline gap-1 text-[11px] text-muted-foreground max-sm:flex-col max-sm:items-start max-sm:gap-0.5 max-sm:min-w-0";
                    return (
                      <div key={r.id} className="space-y-1.5 px-3 py-2">
                        <Textarea
                          value={testo}
                          onChange={(e) => scriviRiga(r.id, { descrizione: e.target.value })}
                          rows={Math.min(8, Math.max(2, testo.split("\n").reduce((righe, t) => righe + Math.max(1, Math.ceil(t.length / (isMobile ? 38 : 90))), 0)))}
                          placeholder={tr("Descrizione: acconto, saldo, lavori eseguiti, riferimento al preventivo, CIG…")}
                          aria-label={tr("Descrizione della riga")}
                          autoFocus={!r.descrizione && t.descrizione === undefined}
                          maxLength={1000}
                          className="min-h-0 resize-y px-2 py-1.5 text-xs leading-snug"
                        />
                        <div className="flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1 max-sm:grid max-sm:grid-cols-[1.35fr_1.15fr_1.75fr_0.95fr] max-sm:gap-x-1.5 max-sm:items-start">
                          <label className={etichetta}>{tr("Q.tà")}<span className="w-24 max-sm:w-full"><CampoNumeroIT testo={t.quantita ?? testoDelNumero(r.quantita)} onTesto={(quantita) => scriviRiga(r.id, { quantita })} aria-label={tr("Quantità")} className={`${campo} text-right`} /></span></label>
                          <label className={etichetta}>{tr("U.m.")}<Input value={t.unita ?? r.unita_misura} onChange={(e) => scriviRiga(r.id, { unita: e.target.value })} aria-label={tr("Unità di misura")} className={`${campo} w-16 max-sm:w-full`} /></label>
                          <label className={etichetta}>{tr("Prezzo")}<span className="w-24 max-sm:w-full"><CampoNumeroIT leggi={numeroConSegno} testo={t.prezzo ?? scriviImporto(r.prezzo_unitario)} onTesto={(prezzo) => scriviRiga(r.id, { prezzo })} aria-label={tr("Prezzo senza IVA")} className={`${campo} text-right`} /></span></label>
                          <label className={etichetta}>IVA %<span className="w-14 max-sm:w-full"><CampoNumeroIT testo={t.aliquota ?? (r.natura_iva ? "0" : r.aliquota_iva)} onTesto={(aliquota) => scriviRiga(r.id, { aliquota })} disabled={!!r.natura_iva} aria-label={tr("Aliquota IVA")} className={`${campo} text-right`} /></span></label>
                          <span className="flex items-center justify-end gap-3 max-sm:col-span-full">
                            <span className="min-w-[84px] text-right text-xs font-medium tabular-nums">{fmt(r.imponibile)}</span>
                            <button type="button" onClick={() => togliRiga(r.id)} title={tr("Togli la riga")} aria-label={tr("Togli la riga: {riga}", { riga: r.descrizione || tr("senza descrizione") })} className="text-muted-foreground hover:text-red-600">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="border-t px-2 py-1.5">
                  <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={aggiungiRiga}>
                    <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi riga")}
                  </Button>
                  <span className="ml-1 hidden text-[11px] text-muted-foreground sm:inline">{tr("A prezzo 0 è una riga di solo testo (CIG, preventivo, CILA…).")}</span>
                </div>
              </div>

              {/* Trattenute a garanzia: righe in negativo, calcolate dalle clausole */}
              {previewRighe.some((r) => r.id.startsWith("trattenuta-")) && (
                <div className="rounded-lg border border-dashed divide-y">
                  {previewRighe.filter((r) => r.id.startsWith("trattenuta-")).map((r) => (
                    <div key={r.id} className="grid grid-cols-[1fr_40px_84px] gap-1 px-3 py-2 text-xs items-center">
                      <span className="leading-tight">{r.descrizione}</span>
                      <span className="text-right tabular-nums text-muted-foreground">{r.natura_iva ? "0" : r.aliquota_iva}%</span>
                      <span className="text-right tabular-nums font-medium text-red-600 dark:text-red-400">{fmt(r.totale_riga)}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Avviso fattura vuota */}
              {previewRighe.length === 0 && (
                <div className="flex items-center gap-2 p-3 rounded-md bg-card border border-orange-200 text-xs">
                  <Info className="h-4 w-4 shrink-0" />
                  <span>
                    {mode === "importo"
                      ? tr("Scrivi l'importo da fatturare o aggiungi una riga.")
                      : mode === "sal"
                        ? tr("Nessun SAL con una quota da fatturare: scegline un altro o aggiungi una riga.")
                        : mode === "fasi"
                          ? tr("Nessun importo proposto: verifica l'avanzamento delle fasi e gli importi già presenti in fatture o bozze. Puoi inserire un importo o aggiungere una riga.")
                          : tr("Nessuna riga selezionata: includi almeno un articolo o aggiungi una riga.")}
                  </span>
                </div>
              )}

              {/* Totali, con gli effetti delle clausole */}
              {previewRighe.length > 0 && (composta.effetti.esigibilita_iva === "S" || totali.ritenuta_importo > 0 || round2(totali.totale_da_pagare) !== round2(totali.totale_documento)) && (
                <div className="rounded-lg border bg-muted/30 px-3 py-2 space-y-0.5">
                  {composta.effetti.esigibilita_iva === "S" && (
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{tr("IVA versata dall'ente (split payment)")}</span>
                      <span className="tabular-nums">−{fmt(totali.iva_totale)}</span>
                    </div>
                  )}
                  {totali.ritenuta_importo > 0 && (
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{tr("Ritenuta del 4% (condominio)")}</span>
                      <span className="tabular-nums">−{fmt(totali.ritenuta_importo)}</span>
                    </div>
                  )}
                  {round2(totali.totale_da_pagare) !== round2(totali.totale_documento) && (
                    <div className="flex justify-between text-sm font-semibold">
                      <span>{tr("Il cliente ti paga")}</span>
                      <span className="tabular-nums">{fmt(totali.totale_da_pagare)}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* ── Clausole ─────────────────────────────────────── */}
        <Separator />
        <details className="group space-y-2" open={beniOltreLimite || clausoleIlleggibili || profilo === "pa"}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <p className={`${sectionTitle} flex items-center gap-1.5`}>
              <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden />
              <Scale className="h-3.5 w-3.5" /> {tr("Clausole in fattura ({n})", { n: causaleArr.length })}
            </p>
          </summary>

          <div className="rounded-lg border divide-y">
            {clausoleDelTipo.map((c) => rigaClausola(c.id, c.titolo, c.aiuto))}
            {/* Le condizioni che l'azienda ha scritto una volta sola, nelle impostazioni (07/11/2026). */}
            {clausoleDAzienda.map((c) => (
              <div key={c.id} className={`px-3 py-2 space-y-1 ${aziendaTolte.includes(c.id) ? "opacity-70" : ""}`}>
                <div className="flex items-start gap-2">
                  <Checkbox id={`cl-${c.id}`} checked={!aziendaTolte.includes(c.id)}
                    onCheckedChange={() => toggleClausolaAzienda(c.id)} className="mt-0.5" />
                  <label htmlFor={`cl-${c.id}`} className="flex-1 min-w-0 cursor-pointer">
                    <span className="text-xs font-medium">{c.titolo}</span>
                    <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                      {tr("dalle tue condizioni")}
                    </span>
                    <span className="block text-[11px] text-muted-foreground leading-snug line-clamp-2">{testoClausola(c.id)}</span>
                  </label>
                </div>
                {!aziendaTolte.includes(c.id) && (
                  <CompilaCampiNelTesto className="ml-6" testo={testoClausola(c.id)} onTesto={(v) => setTestiClausole((prev) => ({ ...prev, [c.id]: v }))}
                    dati={{ quote: { client_name: customerName, total: totali.totale_documento } }} />
                )}
              </div>
            ))}
            {clausoleMie.map((c) => rigaClausola(c.id, tr("Clausola aggiunta da te"), undefined, true))}
            <div className="flex gap-1.5 p-2">
              <Input
                aria-label={tr("Nuova clausola personalizzata")}
                value={nuovaClausola}
                onChange={(e) => setNuovaClausola(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); aggiungiClausolaMia(); } }}
                placeholder={tr("Scrivi una clausola tua (es. Penale per ritardo, Collaudo entro…)")}
                className="h-8 text-xs"
              />
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1 shrink-0" onClick={aggiungiClausolaMia}>
                <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi")}
              </Button>
            </div>
          </div>

          <button
            type="button"
            aria-expanded={altreClausole}
            onClick={() => setAltreClausole((v) => !v)}
            className="text-[11px] font-medium text-primary hover:underline"
          >
            {altreClausole ? tr("Nascondi le clausole degli altri tipi") : tr("Mostra le clausole degli altri tipi")} ({clausoleAltre.length}
            {altreAttive > 0 && `, ${tr("{n} spuntate", { n: altreAttive })}`})
          </button>
          {altreClausole && (
            <div className="rounded-lg border divide-y">
              {clausoleAltre.map((c) => rigaClausola(c.id, c.titolo, c.aiuto))}
            </div>
          )}

          {avvisi.map((a) => (
            <p key={a} className="flex items-center gap-1.5 text-[11px] text-orange-800 dark:text-orange-300">
              <AlertTriangle className="h-3 w-3 shrink-0" /> {a}
            </p>
          ))}

          {mostraCigCup && (
            <div className="rounded-lg border p-3 space-y-3" data-testid="sezione-pa-fattura">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-medium">{tr("Dati appalto e fatturazione PA")}</p>
                {riferimentiScelti && (
                  <button type="button" className="text-[11px] text-primary hover:underline" onClick={() => setRiferimentiScelti(null)}>
                    {tr("Riprendi quelli della commessa")}
                  </button>
                )}
              </div>
              {clientePA && matchedAnagrafica?.id && (
                <div className="space-y-1">
                  <Label htmlFor="fatt-ufficio-pa" className="text-[11px] text-muted-foreground">{tr("Ufficio destinatario (Codice Univoco Ufficio)")}</Label>
                  <SelettoreUfficioPa
                    id="fatt-ufficio-pa"
                    anagraficaId={matchedAnagrafica.id}
                    value={datiPa.ufficio_pa_id}
                    proponiPredefinito={false}
                    onChange={(id) => setUfficioScelto(id)}
                    className="h-8 text-xs"
                  />
                  {datiPa.ufficio && (
                    <p className="text-[11px] text-muted-foreground" data-testid="origine-ufficio">
                      {tr("Codice")} <span className="font-mono">{datiPa.ufficio.codice}</span> ·{" "}
                      {datiPa.ufficio.origine === "manuale" ? tr("scelto qui") : datiPa.ufficio.origine === "commessa" ? tr("dalla commessa") : tr("dall'anagrafica (predefinito)")}
                    </p>
                  )}
                </div>
              )}
              {datiPa.avvisi.map((a) => (
                <p key={a} className="text-[11px] text-orange-800 dark:text-orange-300">{a}</p>
              ))}
              {rifCommessaPending ? (
                <p className="text-xs text-muted-foreground">{tr("Carico i riferimenti della commessa…")}</p>
              ) : (
                <RiferimentiPaFatturaEditor
                  value={riferimentiPa}
                  onChange={setRiferimentiScelti}
                  righe={previewRighe}
                  vuoto={tr("La commessa non ha riferimenti PA: aggiungili qui (valgono solo per questa fattura) o nella Panoramica della commessa.")}
                />
              )}
              {(profilo === "pa" || clientePA) && !riferimentiPa.some((r) => r.cig || r.cig_non_dovuto) && (
                <p className="text-[11px] text-orange-800 dark:text-orange-300">
                  {tr("Per un appalto pubblico il CIG in fattura è obbligatorio: senza, l'ente non può pagarla e la fattura non si invia.")}{" "}
                  {tr("Se per questo affidamento non è dovuto, spunta «non dovuto» e scrivi il motivo.")}
                </p>
              )}
              {profilo === "pa" && matchedAnagrafica && !anagraficaPA && (
                <p className="text-[11px] text-orange-800 dark:text-orange-300">
                  {tr("In anagrafica il cliente non è segnato come Pubblica Amministrazione: questa fattura parte come fattura PA perché l'hai scelto qui. Correggi anche l'anagrafica, così la prossima volta è già giusta.")}
                </p>
              )}
              {profilo === "pa" && !codiceUfficioValido(datiPa.ufficio?.codice ?? clienteSnapshot?.codice_sdi) && (
                <p className="text-[11px] text-orange-800 dark:text-orange-300">
                  {tr("Manca il Codice Univoco Ufficio dell'ente (6 caratteri): senza, lo SDI non sa a quale ufficio consegnare la fattura. Aggiungi l'ufficio nella scheda del cliente (uffici PA) o sceglilo nell'editor prima dell'invio.")}
                </p>
              )}
            </div>
          )}
        </details>

        {/* ── Pagamento: va nell'XML (DatiPagamento) e nel PDF ── */}
        <Separator />
        <details className="group space-y-2" open={avvisiPagamento.length > 0}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <p className={`${sectionTitle} flex items-center gap-1.5`}>
              <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden />
              <Landmark className="h-3.5 w-3.5" /> {tr("Pagamento")}
            </p>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {scadenzePagamento.length > 1 ? tr("{n} scadenze · 30% / 30% / 40%", { n: scadenzePagamento.length }) : tr("Scadenza {data}", { data: dataIt(dataScadenza) })}
            </span>
          </summary>
          <div className="rounded-lg border p-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
              <div className="space-y-1">
                <Label htmlFor="fattura-metodo" className="text-[11px] text-muted-foreground">{tr("Come")}</Label>
                <Select value={metodo} onValueChange={setMetodoScelto}>
                  <SelectTrigger id="fattura-metodo" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[...new Set<string>([...METODI_PROPOSTI, metodo])].map((m) => (
                      <SelectItem key={m} value={m} className="text-xs">
                        {METODI_PAGAMENTO_SDI[m as keyof typeof METODI_PAGAMENTO_SDI] ?? m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">{tr("Scadenze della fattura")}</Label>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    ["vista", tr("Vista fattura")],
                    ["30", tr("30 giorni")],
                    ["60", tr("60 giorni")],
                    ["90", tr("90 giorni")],
                    ["30-30-40", "30% / 30% / 40%"],
                    ...(dataRata ? [["rata", tr("Data della rata · {data}", { data: dataIt(dataRata) })]] : []),
                    ["data", tr("Altra data")],
                  ] as Array<[Scadenza, string]>).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={scadenza === k}
                      onClick={() => setScadenza(k)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                        scadenza === k ? "border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40" : "bg-background hover:bg-muted/40"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {scadenza === "data" && (
                    <Input
                      type="date"
                      aria-label={tr("Data di scadenza della fattura")}
                      value={dataLibera}
                      onChange={(e) => setDataLibera(e.target.value)}
                      className="h-7 w-36 text-[11px]"
                    />
                  )}
                </div>
              </div>
            </div>
            {scadenzePagamento.length > 1 && (
              <ol aria-label={tr("Scadenze della fattura")} className="grid gap-2 sm:grid-cols-3">
                {scadenzePagamento.map((rata, i) => (
                  <li key={rata.numero_rata} className="rounded-md border bg-muted/30 px-2 py-1.5 text-xs">
                    <span className="text-muted-foreground">{QUOTE_30_30_40[i]}% · {dataIt(rata.data_scadenza)}</span>
                    <strong className="block tabular-nums">{fmt(rata.importo)}</strong>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-muted-foreground">
                {scadenzePagamento.length === 1 && <>{tr("{importo} entro il {data}", { importo: fmt(totali.totale_da_pagare), data: dataIt(dataScadenza) })}</>}
                {bonifico && iban && <> · IBAN <span className="font-mono text-foreground">{iban.replace(/(.{4})/g, "$1 ").trim()}</span></>}
              </span>
              {bonifico && !iban && (
                <Link to="/azienda/impostazioni/fatturazione" className="font-medium text-primary hover:underline">
                  {tr("Aggiungi l'IBAN nelle impostazioni")}
                </Link>
              )}
            </div>
            {avvisiPagamento.map((a) => (
              <p key={a} className="flex items-start gap-1.5 text-[11px] text-orange-800 dark:text-orange-300 leading-snug">
                <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" /> {a}
              </p>
            ))}
          </div>
        </details>

        {/* Causale editabile + detrazioni fiscali edilizie */}
        <Separator />
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="fattura-note" className={sectionTitle}>
              {tr("Note in fattura")}
            </Label>
            <Textarea
              id="fattura-note"
              value={noteOverride ?? autoNote}
              onChange={(e) => setNoteOverride(e.target.value)}
              rows={2}
              className="text-xs"
              maxLength={500}
            />
            <p className="text-[11px] text-muted-foreground">
              {tr("Righe, importi e clausole si possono ancora cambiare nell'editor che si apre dopo la creazione.")}
            </p>
          </div>
          {bonusLines.length > 0 && (
            <div className="rounded-lg border bg-card p-3 space-y-2">
              <p className="text-xs font-semibold">{tr("A quale pratica si riferisce questa fattura?")}</p>
              <p className="text-[11px] text-muted-foreground">
                {tr("La commessa è divisa su {n} agevolazioni: scegline una e la clausola si compila da sola.", { n: bonusLines.length })}
              </p>
              <div className="flex flex-wrap gap-2">
                {bonusLines.map((l) => {
                  const preset = getPreset(l.presetId);
                  const attiva = detrazione.active && detrazione.presetId === l.presetId;
                  return (
                    <Button
                      key={l.position}
                      type="button"
                      size="sm"
                      variant={attiva ? "scelta" : "outline"}
                      className="h-8 text-xs"
                      onClick={() =>
                        setDetrazione({
                          ...detrazione,
                          active: true,
                          presetId: l.presetId,
                          clausola: l.causale?.trim() || preset?.clausola || causaleBonificoParlante(l),
                          manodoperaEvidenzia:
                            detrazione.manodoperaEvidenzia || !!preset?.manodoperaConsigliata,
                        })
                      }
                    >
                      {l.label || preset?.label || tr("Agevolazione")} · {fmt(l.imponibile)}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
          {(profilo === "privato" || profilo === "condominio" || detrazione.active || bonusLines.length > 0) && (
            <DetrazioniFiscaliFields value={detrazione} onChange={setDetrazione} />
          )}
        </div>
        </div>
        <aside className="fattura-commessa-anteprima" aria-label={tr("Anteprima PDF della bozza")}>
          <h3 className="border-b px-3 py-2 text-sm font-medium">{tr("Anteprima PDF")}</h3>
          <div className="fattura-commessa-foglio">
            {open && <PreviewFattura documento={documentoAnteprima} azienda={aziendaFiscale ?? null} logoAziendale={effectiveCompany?.logo_url} marchio={effectiveCompany} scale={1} />}
          </div>
        </aside>
        </div>

        <DialogFooter className="fattura-commessa-azioni">
          <Button
            variant="outline"
            onClick={() => setAnteprima(true)}
            disabled={rataGiaFatturata(selectedInstallment) || previewRighe.length === 0}
            className="gap-1.5"
          >
            <Eye className="h-4 w-4" /> {tr("Anteprima")}
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {tr("Annulla")}
            </Button>
            {rataGiaFatturata(selectedInstallment) ? (
              <Button onClick={apriFatturaCollegata} disabled={!idFatturaCollegata}>
                <Receipt className="h-4 w-4" /> {tr("Apri fattura")}
              </Button>
            ) : <Button
              onClick={() => { void handleCreaFattura(); }}
              disabled={(salvataggio || createMutation.isPending) || salNonLetti || documentiErrore || documentiLoading || !companyId || !pianoRateAffidabile || previewRighe.length === 0 || datiAziendaInArrivo || schedaFiscale.ferma}
            >
              {(salvataggio || createMutation.isPending) ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Receipt className="h-4 w-4" />
              )}
              {(salvataggio || createMutation.isPending)
                ? tr("Creazione in corso...")
                : tr("Crea fattura · {importo}", { importo: fmt(totali.totale_documento) })}
            </Button>}
          </div>
        </DialogFooter>
      </DialogContent>

      {/* Come esce: lo stesso foglio del PDF. */}
      <Dialog open={anteprima} onOpenChange={setAnteprima}>
        <DialogContent struttura="contenuta" className="max-w-4xl h-[90vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-4 py-3 border-b shrink-0">
            <DialogTitle className="text-sm font-medium">{tr("Anteprima — come la riceverà il cliente")}</DialogTitle>
            <DialogDescription className="text-xs">
              {tr("La bozza non è ancora creata: numero e data li assegna l'emissione.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-auto bg-muted/30 p-4 sm:p-6 flex justify-center">
            <PreviewFattura
              documento={documentoAnteprima}
              azienda={aziendaFiscale ?? null}
              logoAziendale={effectiveCompany?.logo_url} marchio={effectiveCompany}
              scale={0.85}
            />
          </div>
          <DialogFooter className="px-4 py-3 border-t shrink-0">
            <Button variant="outline" onClick={() => setAnteprima(false)}>{tr("Torna a modificare")}</Button>
            <Button
              onClick={() => { setAnteprima(false); void handleCreaFattura(); }}
              disabled={(salvataggio || createMutation.isPending)}
            >
              <Receipt className="h-4 w-4" /> {tr("Crea fattura · {importo}", { importo: fmt(totali.totale_documento) })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
