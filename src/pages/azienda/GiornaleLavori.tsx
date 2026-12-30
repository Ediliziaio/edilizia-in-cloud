import { usePreferenzeDocumentiCantiere } from "@/hooks/usePreferenzeDocumentiCantiere";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { useEffect, useState, useRef, useId } from "react";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkReportAuthorization } from "@/hooks/useWorkReportAuthorization";
import { leggiPaginaGiornale } from "@/hooks/useGiornaliPeriodo";
import { useGPS } from "@/hooks/useGPS";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { DocumentiVuoti } from "@/components/orders/DocumentiVuoti";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { usePeriodoDocumenti } from "@/hooks/usePeriodoDocumenti";
import { EmptyRow } from "@/components/orders/EmptyRow";
import { RiquadroCommessa } from "@/components/orders/TabellaCommessa";
import { BOTTONE_NUOVO, TestataScheda } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { NotebookPen, Plus, MapPin, Camera, Loader2, ClipboardList, Sun, Cloud, CloudRain, Snowflake, Wind, Download, X, Trash2, Lock, PenLine, Users } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { format } from "date-fns";
import { GiornaleCard, GiornaleTabella } from "@/components/orders/GiornaleCard";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { useFotoGiornaleFirmate } from "@/hooks/useFotoGiornaleFirmate";
import { DettaTesto } from "@/components/campo/DettaTesto";
import {
  BUCKET_FOTO_GIORNALE, percorsoFotoGiornale, urlSalvatoFotoGiornale,
} from "../../../supabase/functions/_shared/fotoGiornale";
import {
  MAX_FOTO_PER_RAPPORTINO, avvisiPreparazione, avvisoCaricamento, postiLiberi, preparaFoto, type FotoPronta,
} from "@/lib/campo/preparaFoto";
import { messaggioErroreGiornale, paginaDelGiorno, regoleGiornale, statoGiornale } from "@/lib/campo/statoGiornale";
import { oreLeggibili, personeDelGiorno, type RapportinoPresenze } from "@/lib/campo/presenzeGiornale";
import { leggiPagine } from "@/lib/campo/pagineGiornale";
import { leggiBozzaGiornale, collegaDipendenti, type BozzaLetta } from "@/lib/campo/leggiBozzaGiornale";
import {
  applicaBozza, testoGiaScritto, unisciFonti, type FontiBozza, type ModoBozza,
} from "../../../supabase/functions/_shared/bozzaGiornale";
import {
  righeEventiProposti, unisciEventiProposti, type EventoGiornale, type EventoProposto,
} from "../../../supabase/functions/_shared/eventiGiornale";
import { EventiGiornale, chiaveEventi } from "@/components/giornale/EventiGiornale";
import { InviaDirezioneLavori } from "@/components/giornale/InviaDirezioneLavori";
import { RapportiniUfficio } from "@/components/orders/RapportiniUfficio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Tabelle e RPC nuove (giornale_annotazioni, giornale_firma) non ancora nei tipi generati. */
const dbSenzaTipi = supabase as unknown as SupabaseClient;

interface Annotazione {
  id: string;
  testo: string;
  autore_id: string | null;
  created_at: string;
}

const nomeProfilo = (p: { first_name?: string | null; last_name?: string | null } | null | undefined) =>
  [p?.first_name, p?.last_name].filter(Boolean).join(" ").trim();

const dataOra = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "dd/MM/yyyy HH:mm");
};

const METEO_OPTIONS = [
  { value: "soleggiato", label: "Soleggiato", icon: Sun, color: "text-yellow-500" },
  { value: "nuvoloso", label: "Nuvoloso", icon: Cloud, color: "text-slate-500" },
  { value: "pioggia", label: "Pioggia", icon: CloudRain, color: "text-blue-500" },
  { value: "neve", label: "Neve", icon: Snowflake, color: "text-sky-400" },
  { value: "vento forte", label: "Vento", icon: Wind, color: "text-teal-500" },
];

/** Una foto già compressa, in attesa del salvataggio del report. */
interface FotoPreview extends FotoPronta {
  preview: string;
}

/** Una foto già salvata sul report che si sta correggendo. */
interface FotoSalvata {
  id: string;
  url: string | null;
  storage_path: string | null;
}

/** Quel che serve per riaprire un report salvato: `giornale_lavori` ha più
 *  colonne, qui bastano quelle che il modulo ricompila. */
interface RigaGiornale {
  id: string;
  order_id?: string | null;
  data_lavori?: string | null;
  condizioni_meteo?: string | null;
  lavorazioni_eseguite?: string | null;
  materiali_utilizzati?: string | null;
  personale_presente?: number | string | null;
  note?: string | null;
  avanzamento_percentuale?: number | string | null;
  temperatura?: number | string | null;
  firmato_da?: string | null;
  visibile_cliente?: boolean | null;
  stato?: string | null;
  pm_signed_at?: string | null;
  pm_signed_by?: string | null;
  dl_notified_at?: string | null;
  versioni_rapportini?: Record<string,string>;
  source_rapportini_ids?: string[] | null;
  source_ddt_ids?: string[] | null;
  source_segnalazioni_ids?: string[] | null;
  source_foto_ids?: string[] | null;
  aggiornamento_disponibile_il?: string | null;
}

/** Esito di «Prepara dalla giornata»: vale per quel cantiere e quel giorno. */
interface EsitoBozza {
  orderId: string;
  data: string;
  fonti: FontiBozza;
  vuota: boolean;
  avvisi: string[];
}


/**
 * Il giornale: dal menu su tutte le commesse, dentro la commessa (`orderIdFisso`)
 * solo sulle sue pagine e senza i selettori della commessa, e come terza sezione di
 * Commesse → Rapportini (`incorporata`), dove il titolo lo dà già la pillola: lì la
 * testata grande sparisce e i suoi due pulsanti scendono nella riga dei filtri.
 */
function GiornaleCorpo({ orderIdFisso, incorporata, selectedOrderId, setSelectedOrderId }: {
  orderIdFisso?: string;
  incorporata?: boolean;
  selectedOrderId: string;
  setSelectedOrderId: (valore: string) => void;
}) {
  const tr = useT();
  const formId = useId();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const preferenze = usePreferenzeDocumentiCantiere(companyId);
  const permissions = usePermissions();
  const reportAuthorization = useWorkReportAuthorization();
  const canEditGiornale = reportAuthorization.journal && (permissions.isAdmin || permissions.canEditGiornaleLavori);
  const isMobile = useIsMobile();
  /** Il rapportino che si sta per cancellare, in attesa di conferma. */
  const [daCancellare, setDaCancellare] = useState<any | null>(null);
  const queryClient = useQueryClient();
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const [searchParams] = useSearchParams();
  const paginaDaAprire = searchParams.get("pagina");
  // Dentro Commesse → Rapportini vale il periodo della scheda, lo stesso di Rapportini e Rendiconti.
  const periodo = usePeriodoDocumenti();
  const dal = incorporata ? periodo.intervallo?.da ?? null : null;
  const al = incorporata ? periodo.intervallo?.a ?? null : null;
  const periodoValido = !incorporata || !!periodo.intervallo;
  const { lat: gpsLat, lng: gpsLng, status: gpsStatus, requestPosition } = useGPS(companyId || null);

  const [isExporting, setIsExporting] = useState(false);
  /* L'esportazione mandava fuori sempre tutte le pagine, bozze comprese: chi la girava al
     committente gli dava anche quello che non era stato verificato. Ora si sceglie, e la scelta
     predefinita resta quella di prima per non cambiare le carte in tavola a chi la usa già. */
  const [esporta, setEsporta] = useState<{ dal: string; al: string; soloFirmate: boolean } | null>(null);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<any | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasFirma, setHasFirma] = useState(false);
  const [visibileCliente, setVisibileCliente] = useState(false);
  const [fotoPreview, setFotoPreview] = useState<FotoPreview[]>([]);
  const [fotoProgresso, setFotoProgresso] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleriaInputRef = useRef<HTMLInputElement>(null);

  // Form state
  const [formData, setFormData] = useState({
    data_lavori: format(new Date(), "yyyy-MM-dd"),
    condizioni_meteo: "",
    lavorazioni_eseguite: "",
    materiali_utilizzati: "",
    personale_presente: 0,
    note: "",
    avanzamento_percentuale: 0,
    temperatura: "",
    firmato_da: "",
  });

  // Fetch orders — filter out any with missing/empty id to prevent Radix SelectItem crash
  const { data: rawOrders = [], isError: ordersError } = useQuery({
    queryKey: ["giornale-commesse", companyId],
    queryFn: ({signal}) => leggiPagine((da,a)=>supabase.from("orders")
      .select("id, description, order_code").eq("company_id",companyId!)
      .order("created_at",{ascending:false}).order("id").range(da,a).abortSignal(signal)),
    enabled: reportAuthorization.journal && !!companyId,
  });
  const orders = rawOrders.filter((o) => o?.id && typeof o.id === "string" && o.id.length > 0);

  // Fetch giornale entries
  const { data: entries = [], isLoading, isError: entriesError } = useQuery({
    queryKey: ["giornale-lavori", companyId, selectedOrderId, paginaDaAprire, dal, al],
    queryFn: async ({ signal }) => {
      const data = await leggiPagine((da,a)=>{
      let q = supabase
        .from("giornale_lavori")
        .select("*, giornale_foto(id, url, storage_path)")
        .eq("company_id", companyId!)
        .order("data_lavori", { ascending: false })
        .order("id");
      if (selectedOrderId) q = q.eq("order_id", selectedOrderId);
      if (dal) q = q.gte("data_lavori", dal);
      if (al) q = q.lte("data_lavori", al);
      return q.range(da,a).abortSignal(signal);
      });
      if (paginaDaAprire && !(data ?? []).some((r) => r.id === paginaDaAprire) && (!selectedOrderId || selectedOrderId === searchParams.get("ordine"))) {
        const pagina = await leggiPaginaGiornale(companyId!, paginaDaAprire, selectedOrderId || undefined, signal);
        if (!pagina) throw new Error(tr("La pagina richiesta non è disponibile per questa commessa."));
        return [...(data ?? []), pagina];
      }
      return data || [];
    },
    enabled: reportAuthorization.journal && !!companyId && periodoValido,
  });

  // Le foto già salvate del report in correzione: si vedono e, con il permesso di modifica, si tolgono.
  const editingId: string | undefined = editingEntry?.id;
  const { data: fotoSalvate = [] } = useQuery({
    queryKey: ["giornale-foto-salvate", editingId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("giornale_foto")
        .select("id, url, storage_path")
        .eq("giornale_id", editingId!)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as FotoSalvata[];
    },
    enabled: !!editingId && sheetOpen,
  });

  const fotoSalvateLink = useFotoGiornaleFirmate(fotoSalvate);
  const fotoAlCompleto = postiLiberi(fotoSalvate.length + fotoPreview.length) === 0;

  // Bozza o firmata: la firmata è in sola lettura e accetta solo annotazioni (lo impone anche il database).
  const regole = regoleGiornale(
    editingEntry ? { ...editingEntry, lavorazioni_eseguite: formData.lavorazioni_eseguite } : null,
    canEditGiornale,
  );
  const solaLettura = !regole.puoModificare;
  const [firmaDaConfermare, setFirmaDaConfermare] = useState(false);
  const [esitoBozza, setEsitoBozza] = useState<EsitoBozza | null>(null);
  /** Le fonti da registrare al salvataggio: ci sono solo se la proposta è entrata nel modulo. */
  const [fontiApplicate, setFontiApplicate] = useState<{ orderId: string; data: string; versioni:Record<string,string>; fonti: FontiBozza } | null>(null);
  const [bozzaDaScegliere, setBozzaDaScegliere] = useState<(BozzaLetta & { orderId: string; data: string }) | null>(null);
  const [nuovaAnnotazione, setNuovaAnnotazione] = useState("");
  /** Consegne e segnalazioni proposte: si scrivono come eventi al salvataggio della pagina. */
  const [eventiProposti, setEventiProposti] = useState<{ orderId: string; data: string; eventi: EventoProposto[] } | null>(null);

  // Chi ha lavorato quel giorno su quel cantiere, dai rapportini. Il numero di operai resta la correzione a mano.
  const orderDelGiorno: string = editingEntry?.order_id ?? selectedOrderId;
  const { data: rapportiniGiorno = [], isLoading: caricaRisorse, isError: erroreRisorse, refetch: riprovaRisorse } = useQuery({
    queryKey: ["giornale-rapportini-giorno", companyId, orderDelGiorno, formData.data_lavori],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("campo_rapportini")
        .select("id, user_id, updated_at, stato, ore_lavorate, ore_straordinario, presenze, mezzi_usati, autore:profiles!campo_rapportini_user_id_fkey(first_name, last_name)")
        .eq("company_id", companyId!)
        .eq("order_id", orderDelGiorno)
        .eq("data_lavoro", formData.data_lavori).in("stato",["inviato","approvato"]);
      if (error) throw error;
      return collegaDipendenti(supabase,companyId!, (data ?? []) as unknown as Array<RapportinoPresenze & { updated_at?:string; mezzi_usati?:unknown; autore?: { first_name?: string | null; last_name?: string | null } | null }>);
    },
    enabled: reportAuthorization.journal && sheetOpen && !!companyId && !!orderDelGiorno && !!formData.data_lavori,
  });
  const personeGiorno = personeDelGiorno(
    rapportiniGiorno,
    Object.fromEntries(rapportiniGiorno.filter((r) => r.user_id).map((r) => [r.user_id as string, nomeProfilo(r.autore)])),
  );

  const versioni:Record<string,string> = fontiApplicate?.orderId===orderDelGiorno && fontiApplicate.data===formData.data_lavori
    ? fontiApplicate.versioni : editingEntry?.versioni_rapportini ?? {};
  const modificatiDopoFirma = editingEntry?.pm_signed_at ? rapportiniGiorno.filter(r=>r.updated_at &&
    Date.parse(r.updated_at)>Date.parse(editingEntry.pm_signed_at)) : [];
  const ditteGiorno = rapportiniGiorno.flatMap(r=>Array.isArray(r.presenze) ? r.presenze.filter(p=>p?.subappaltatore_id && !p.employee_id) : []);
  const mezziGiorno = rapportiniGiorno.flatMap(r=>Array.isArray(r.mezzi_usati) ? r.mezzi_usati.filter(m=>m?.nome) : []);
  // Una pagina per cantiere e per giorno: su «Nuovo» con un giorno già scritto si apre quella.
  const nuovaPagina = sheetOpen && !editingEntry?.id;
  const { data: paginaEsistente } = useQuery({
    queryKey: ["giornale-pagina-del-giorno", companyId, selectedOrderId, formData.data_lavori],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("giornale_lavori")
        .select("*, giornale_foto(id, url, storage_path)")
        .eq("company_id", companyId!)
        .eq("order_id", selectedOrderId)
        .eq("data_lavori", formData.data_lavori)
        .maybeSingle();
      if (error) throw error;
      return data as RigaGiornale | null;
    },
    enabled: reportAuthorization.journal && nuovaPagina && !!companyId && !!selectedOrderId && !!formData.data_lavori,
  });
  const paginaGiaScritta: RigaGiornale | undefined = nuovaPagina
    ? paginaDelGiorno(entries as RigaGiornale[], selectedOrderId, formData.data_lavori) ?? paginaEsistente ?? undefined
    : undefined;

  // Annotazioni: solo sulle pagine firmate, solo aggiunta.
  const { data: annotazioni = [] } = useQuery({
    queryKey: ["giornale-annotazioni", editingId],
    queryFn: async () => {
      const { data, error } = await dbSenzaTipi
        .from("giornale_annotazioni")
        .select("id, testo, autore_id, created_at")
        .eq("giornale_id", editingId!)
        .order("created_at", { ascending: true });
      if (error) throw new Error(messaggioErroreGiornale(error));
      return (data ?? []) as Annotazione[];
    },
    enabled: reportAuthorization.journal && sheetOpen && !!editingId && regole.stato === "firmata",
  });

  const { data: eventiPagina = [] } = useQuery({
    queryKey: chiaveEventi(editingId),
    queryFn: async () => {
      const { data, error } = await dbSenzaTipi
        .from("giornale_eventi")
        .select("id, tipo, testo, ora, stato, chiuso_il, chiuso_da, nota_chiusura, autore_id, ddt_id, ticket_id, fase_id, created_at")
        .eq("giornale_id", editingId!);
      if (error) throw new Error(messaggioErroreGiornale(error));
      return (data ?? []) as EventoGiornale[];
    },
    enabled: reportAuthorization.journal && sheetOpen && !!editingId,
  });
  // Validi solo per il cantiere e il giorno per cui sono stati preparati.
  const propostiValidi = eventiProposti?.orderId === orderDelGiorno && eventiProposti.data === formData.data_lavori ? eventiProposti.eventi : [];

  // Nomi di chi ha firmato, di chi ha annotato e di chi ha scritto o chiuso un evento.
  const idsNomi = [...new Set([editingEntry?.pm_signed_by, ...annotazioni.map((a) => a.autore_id), ...eventiPagina.flatMap((e) => [e.autore_id, e.chiuso_da])]
    .filter((x): x is string => !!x))].sort();
  const { data: nomi = {} } = useQuery({
    queryKey: ["giornale-nomi", idsNomi.join(",")],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id, first_name, last_name").in("id", idsNomi);
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((p) => [p.id, nomeProfilo(p)])) as Record<string, string>;
    },
    enabled: idsNomi.length > 0,
  });

  const azzeraBozza = () => {
    setEsitoBozza(null);
    setFontiApplicate(null);
    setBozzaDaScegliere(null);
    setEventiProposti(null);
  };

  const resetForm = () => {
    setFormData({
      data_lavori: format(new Date(), "yyyy-MM-dd"),
      condizioni_meteo: "",
      lavorazioni_eseguite: "",
      materiali_utilizzati: "",
      personale_presente: 0,
      note: "",
      avanzamento_percentuale: 0,
      temperatura: "",
      firmato_da: "",
    });
    // Revoke object URLs to prevent memory leaks before clearing state
    setFotoPreview((prev) => {
      prev.forEach((f) => URL.revokeObjectURL(f.preview));
      return [];
    });
    setHasFirma(false);
    setVisibileCliente(preferenze.data?.giornale_cliente_default === true);
    setEditingEntry(null);
    azzeraBozza();
    // Clear canvas
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
  };

  const openNew = () => {
    resetForm();
    setSheetOpen(true);
  };

  /**
   * Apre un report già salvato per correggerlo. Finora `GiornaleCard` accettava
   * un `onClick` che nessuno le passava: un rapportino sbagliato — ore, meteo,
   * lavorazioni — restava sbagliato per sempre, e l'unico rimedio era scriverne
   * un altro il giorno dopo con la correzione nelle note.
   *
   * La firma NON si ricarica nel canvas: è la firma del capocantiere di quel
   * giorno. Se non si rifirma resta quella; se si rifirma, si sovrascrive.
   */
  // Aperta da tutti quelli che vedono il giornale: chi non può modificare la legge e basta.
  const openEdit = (entry: RigaGiornale) => {
    setFormData({
      data_lavori: entry.data_lavori ?? format(new Date(), "yyyy-MM-dd"),
      // Una bozza serale può non avere il meteo: non si propone «soleggiato» di ufficio.
      condizioni_meteo: entry.condizioni_meteo ?? "",
      lavorazioni_eseguite: entry.lavorazioni_eseguite ?? "",
      materiali_utilizzati: entry.materiali_utilizzati ?? "",
      personale_presente: Number(entry.personale_presente ?? 0),
      note: entry.note ?? "",
      avanzamento_percentuale: Number(entry.avanzamento_percentuale ?? 0),
      temperatura: entry.temperatura != null ? String(entry.temperatura) : "",
      firmato_da: entry.firmato_da ?? "",
    });
    setFotoPreview((prev) => {
      prev.forEach((f) => URL.revokeObjectURL(f.preview));
      return [];
    });
    setHasFirma(false);
    setVisibileCliente(entry.visibile_cliente === true);
    setNuovaAnnotazione("");
    setFirmaDaConfermare(false);
    azzeraBozza();
    if (entry.order_id) setSelectedOrderId(entry.order_id);
    setEditingEntry(entry);
    setSheetOpen(true);
  };

  // Dalla commessa: ?pagina=<id> apre direttamente quella pagina, una volta sola.
  const paginaGiaAperta = useRef(false);
  useEffect(() => {
    if (!paginaDaAprire || paginaGiaAperta.current) return;
    const riga = (entries as RigaGiornale[]).find((e) => e.id === paginaDaAprire);
    if (!riga) return;
    // La pagina arriva da una lettura asincrona: aprila dopo questo commit,
    // annullando l'apertura se nel frattempo cambiano i dati o la navigazione.
    let attiva = true;
    queueMicrotask(() => {
      if (!attiva || paginaGiaAperta.current) return;
      paginaGiaAperta.current = true;
      openEdit(riga);
    });
    return () => { attiva = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginaDaAprire, entries]);

  // Canvas drawing for firma — with HiDPI scaling so coordinates match on Retina/mobile screens
  const getCanvasPos = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement,
  ) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;
    return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    setIsDrawing(true);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCanvasPos(e, canvas);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCanvasPos(e, canvas);
    ctx.lineTo(x, y);
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
    setHasFirma(true);
  };

  const stopDrawing = () => setIsDrawing(false);

  const clearFirma = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasFirma(false);
  };

  // Stessa preparazione del rapportino di campo: compressione in sequenza, limiti chiari, nome file sicuro.
  const handleFotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    // Azzerato subito: riscegliere la stessa foto deve funzionare.
    e.target.value = "";
    if (!files.length) return;
    const giaPresenti = fotoSalvate.length + fotoPreview.length;
    if (postiLiberi(giaPresenti) === 0) {
      toast.error(tr("Questo report ha già {n} foto: togline una per aggiungerne altre.", { n: MAX_FOTO_PER_RAPPORTINO }));
      return;
    }
    try {
      const esito = await preparaFoto(files, {
        giaPresenti,
        onProgresso: (i, n) => setFotoProgresso(tr("Preparo le foto {i} di {n}…", { i, n })),
      });
      setFotoPreview((prev) => [...prev, ...esito.pronte.map((f) => ({ ...f, preview: URL.createObjectURL(f.blob) }))]);
      avvisiPreparazione(esito).forEach((a) => toast.error(a));
    } finally {
      setFotoProgresso(null);
    }
  };

  const removeFoto = (index: number) => {
    setFotoPreview((prev) => {
      URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  };

  /** Toglie una foto già salvata: prima il file, poi la riga (un file orfano è meglio di una riga che punta al vuoto). */
  const eliminaFotoSalvata = useMutation({
    mutationFn: async (foto: FotoSalvata) => {
      if (!canEditGiornale) throw new Error(tr("Permesso di modifica del Giornale non attivo"));
      if (foto.storage_path) await supabase.storage.from(BUCKET_FOTO_GIORNALE).remove([foto.storage_path]);
      const { error } = await supabase.from("giornale_foto").delete().eq("id", foto.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(tr("Foto tolta dal report"));
      queryClient.invalidateQueries({ queryKey: ["giornale-foto-salvate", editingId] });
      queryClient.invalidateQueries({ queryKey: ["giornale-lavori", companyId, selectedOrderId] });
    },
    onError: (err: Error) => toast.error(tr("Impossibile togliere la foto"), { description: err.message }),
  });

  // Save mutation
  const saveEntry = useMutation({
    mutationFn: async () => {
      if (!canEditGiornale) throw new Error(tr("Permesso di modifica del Giornale non attivo"));
      if (!selectedOrderId) throw new Error(tr("Seleziona un ordine"));
      if (!formData.lavorazioni_eseguite.trim()) throw new Error(tr("Le lavorazioni eseguite sono obbligatorie"));

      // Get firma as base64 if present
      let firmaBase64: string | undefined;
      if (hasFirma && canvasRef.current) {
        firmaBase64 = canvasRef.current.toDataURL("image/png");
      }

      // Get GPS if available
      const lat = gpsStatus === "success" ? gpsLat : undefined;
      const lng = gpsStatus === "success" ? gpsLng : undefined;

      const session = await supabase.auth.getSession();
      const userId = session.data.session?.user?.id;

      const campi = {
        order_id: selectedOrderId,
        ...formData,
        condizioni_meteo: formData.condizioni_meteo || null,
        personale_presente: Number(formData.personale_presente),
        avanzamento_percentuale: Number(formData.avanzamento_percentuale),
        visibile_cliente: visibileCliente,
        firmato_da: formData.firmato_da || null,
        // Da quali rapportini, bolle e segnalazioni arriva il testo; se nel frattempo è cambiato il giorno non valgono più.
        ...(fontiApplicate?.orderId === selectedOrderId && fontiApplicate.data === formData.data_lavori ? {...fontiApplicate.fonti,versioni_rapportini:fontiApplicate.versioni} : {}),
      };

      // Correzione di un report esistente: si aggiorna, non se ne crea un altro.
      // Firma e posizione si riscrivono SOLO se in questa sessione si è
      // rifirmato / si ha davvero un GPS: altrimenti una correzione fatta in
      // ufficio cancellerebbe la firma e le coordinate prese in cantiere.
      let entry: { id: string };
      if (editingEntry?.id) {
        const patch: TablesUpdate<"giornale_lavori"> = { ...campi };
        if (firmaBase64) {
          patch.firma_capocantiere = firmaBase64;
          patch.firmato_il = new Date().toISOString();
        }
        if (lat != null && lng != null) {
          patch.latitude = lat;
          patch.longitude = lng;
        }
        const { data, error } = await supabase
          .from("giornale_lavori")
          .update(patch)
          .eq("id", editingEntry.id)
          .eq("company_id", companyId!)
          .select()
          .single();
        if (error) throw new Error(messaggioErroreGiornale(error));
        entry = data;
      } else {
        const { data, error } = await supabase
          .from("giornale_lavori")
          .insert({
            company_id: companyId,
            ...campi,
            latitude: lat,
            longitude: lng,
            firma_capocantiere: firmaBase64,
            firmato_il: hasFirma ? new Date().toISOString() : null,
            created_by: userId,
          })
          .select()
          .single();
        if (error) throw new Error(messaggioErroreGiornale(error));
        entry = data;
      }

      // Upload delle foto: si contano quelle arrivate davvero (file + riga), per dirlo a chi salva.
      let caricate = 0;
      const caricateIdx: number[] = [];
      for (const [i, foto] of fotoPreview.entries()) {
        setFotoProgresso(tr("Carico le foto {i} di {n}…", { i: i + 1, n: fotoPreview.length }));
        // Bucket privato delle foto di cantiere: azienda/commessa sono le cartelle che la policy controlla.
        const fileName = percorsoFotoGiornale(companyId!, selectedOrderId, foto.nomeFile);
        const { error: uploadError } = await supabase.storage
          .from(BUCKET_FOTO_GIORNALE)
          .upload(fileName, foto.blob, { contentType: foto.contentType, upsert: false });
        if (uploadError) { console.error("[GiornaleLavori] upload foto:", uploadError); continue; }
        const { error: rigaError } = await supabase.from("giornale_foto").insert({
          giornale_id: entry.id,
          company_id: companyId,
          storage_path: fileName,
          // Percorso nudo, non un URL: il bucket è privato e si legge solo con link firmati.
          url: urlSalvatoFotoGiornale(fileName),
          latitude: lat,
          longitude: lng,
        });
        if (rigaError) {
          console.error("[GiornaleLavori] riga foto:", rigaError);
          await supabase.storage.from(BUCKET_FOTO_GIORNALE).remove([fileName]);
          continue;
        }
        caricate++;
        caricateIdx.push(i);
      }
      setFotoProgresso(null);
      // Le foto arrivate escono dall'elenco «da caricare»: il pannello resta aperto e un secondo salvataggio le duplicherebbe.
      if (caricateIdx.length) {
        setFotoPreview((prev) => prev.filter((f, i) => {
          if (!caricateIdx.includes(i)) return true;
          URL.revokeObjectURL(f.preview);
          return false;
        }));
      }
      const avvisoFoto = avvisoCaricamento(caricate, fotoPreview.length);
      if (avvisoFoto) toast.error(avvisoFoto);
      queryClient.invalidateQueries({ queryKey: ["giornale-foto-salvate", entry.id] });

      // Gli eventi proposti: l'upsert ignora quelli già scritti, un secondo salvataggio non li raddoppia.
      if (propostiValidi.length) {
        const { conDdt, conTicket } = righeEventiProposti(propostiValidi, companyId!, entry.id);
        for (const [righe, chiave] of [[conDdt, "giornale_id,ddt_id"], [conTicket, "giornale_id,ticket_id"]] as const) {
          if (!righe.length) continue;
          const { error } = await dbSenzaTipi.from("giornale_eventi").upsert(righe, { onConflict: chiave, ignoreDuplicates: true });
          if (error) {
            // La pagina c'è già: il prossimo salvataggio deve aggiornarla, non crearne un'altra.
            setEditingEntry(entry);
            throw new Error(tr("Pagina salvata, ma gli eventi proposti no: {motivo}", { motivo: messaggioErroreGiornale(error) }));
          }
        }
        setEventiProposti(null);
      }
      queryClient.invalidateQueries({ queryKey: chiaveEventi(entry.id) });

      return entry;
    },
    onSuccess: (entry) => {
      toast.success(editingEntry?.id ? tr("Report corretto") : tr("Report giornaliero salvato!"));
      queryClient.invalidateQueries({ queryKey: ["giornale-lavori", companyId, selectedOrderId] });
      // Keep sheet open to allow filling in custom fields for the newly saved entry
      setEditingEntry(entry);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  /**
   * Cancella un rapportino sbagliato.
   *
   * Finora un report si poteva scrivere e — da poco — correggere, ma non
   * disfare: un rapportino inserito sull'ordine sbagliato, o doppio, restava
   * nel diario ufficiale del cantiere per sempre.
   *
   * Le foto non si cancellano da sole: `giornale_foto` sparirebbe anche in
   * CASCADE, ma i file nel bucket resterebbero lì a occupare spazio senza
   * nessuna riga che li nomini. Qui si tolgono prima i file, poi le righe,
   * poi il rapportino — e se i file non si cancellano si va avanti lo stesso:
   * meglio un file orfano che un rapportino sbagliato che non si può togliere.
   */
  const eliminaEntry = useMutation({
    mutationFn: async (entry: { id: string }) => {
      if (!canEditGiornale) throw new Error(tr("Permesso di modifica del Giornale non attivo"));
      if (!companyId) throw new Error(tr("Azienda non disponibile"));
      if (regoleGiornale(entry as RigaGiornale, true).stato === "firmata") {
        throw new Error(tr("Questa pagina del giornale è firmata: non si può eliminare."));
      }

      const { data: foto } = await supabase
        .from("giornale_foto")
        .select("id, storage_path")
        .eq("giornale_id", entry.id);

      const percorsi = (foto ?? [])
        .map((f: { storage_path: string | null }) => f.storage_path)
        .filter((p): p is string => !!p);
      if (percorsi.length > 0) {
        await supabase.storage.from(BUCKET_FOTO_GIORNALE).remove(percorsi);
      }
      await supabase.from("giornale_foto").delete().eq("giornale_id", entry.id);

      const { error } = await supabase
        .from("giornale_lavori")
        .delete()
        .eq("id", entry.id)
        .eq("company_id", companyId);
      if (error) throw new Error(messaggioErroreGiornale(error));
      return percorsi.length;
    },
    onSuccess: (nFoto) => {
      toast.success(tr("Rapportino eliminato"), {
        description: nFoto > 0 ? tr("Rimosse anche {n} foto.", { n: nFoto }) : undefined,
      });
      setDaCancellare(null);
      setSheetOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ["giornale-lavori", companyId, selectedOrderId] });
    },
    onError: (err: Error) => toast.error(tr("Impossibile eliminare"), { description: err.message }),
  });

  /** Mette la proposta nel modulo: niente arriva nel database finché non si salva. */
  const applicaProposta = (letta: BozzaLetta & { orderId: string; data: string }, modo: ModoBozza) => {
    const { bozza, avvisi, orderId, data } = letta;
    setFormData((p) => applicaBozza(p, bozza, modo, { paginaNuova: !editingEntry?.id }));
    const giaRegistrate = fontiApplicate?.orderId === orderId && fontiApplicate.data === data
      ? fontiApplicate.fonti
      : (editingEntry as RigaGiornale | null) ?? undefined;
    const precedenti = fontiApplicate?.orderId===orderId && fontiApplicate.data===data
      ? fontiApplicate.versioni : editingEntry?.versioni_rapportini;
    const versioni = modo === "sostituisci" ? bozza.versioni ?? {} : {...precedenti,...bozza.versioni};
    setFontiApplicate({ orderId, data, versioni, fonti: modo === "sostituisci" ? bozza.fonti : unisciFonti(giaRegistrate, bozza.fonti) });
    setEventiProposti((p) => ({
      orderId,
      data,
      eventi: unisciEventiProposti(p?.orderId === orderId && p.data === data ? p.eventi : [], bozza.eventi, eventiPagina),
    }));
    setEsitoBozza({ orderId, data, fonti: bozza.fonti, vuota: false, avvisi });
    setBozzaDaScegliere(null);
  };

  const preparaBozza = useMutation({
    mutationFn: async () => {
      if (!regole.puoModificare) throw new Error(tr("Permesso di modifica del Giornale non attivo"));
      const orderId = orderDelGiorno;
      const data = formData.data_lavori;
      const letta = await leggiBozzaGiornale(dbSenzaTipi, {
        companyId: companyId!,
        orderId,
        data,
        permessi: {
          amministratore: permissions.isAdmin,
          vedeRapportini: permissions.canViewOrders || permissions.canViewPersone || permissions.canViewCosts,
          vedeSegnalazioni: permissions.canViewTickets,
        },
      });
      return { ...letta, orderId, data };
    },
    onSuccess: (letta) => {
      if (letta.bozza.vuota) {
        setEsitoBozza({ orderId: letta.orderId, data: letta.data, fonti: letta.bozza.fonti, vuota: true, avvisi: letta.avvisi });
        return;
      }
      // Sopra un testo già scritto si decide prima; senza testo non c'è niente da perdere.
      if (testoGiaScritto(formData)) setBozzaDaScegliere(letta);
      else applicaProposta(letta, "aggiungi");
    },
    onError: (err: Error) => toast.error(tr("Non sono riuscito a preparare la pagina"), { description: err.message }),
  });

  /** Firma: prima si salva quel che c'è nel modulo (testo e foto), poi si firma la pagina salvata. */
  const firmaPagina = useMutation({
    mutationFn: async () => {
      if (!regole.puoFirmare) throw new Error(tr("Questa pagina non si può firmare."));
      const salvata = await saveEntry.mutateAsync();
      const { data, error } = await dbSenzaTipi.rpc("giornale_firma", { p_giornale_id: salvata.id });
      if (error) throw new Error(messaggioErroreGiornale(error));
      return data as { stato: string; pm_signed_at: string | null; pm_signed_by: string | null } | null;
    },
    onSuccess: (esito) => {
      toast.success(tr("Giornale firmato: da ora si possono solo aggiungere annotazioni."));
      setFirmaDaConfermare(false);
      setEditingEntry((e: RigaGiornale | null) => (e ? {
        ...e, stato: "firmata", pm_signed_at: esito?.pm_signed_at ?? null, pm_signed_by: esito?.pm_signed_by ?? null,
      } : e));
      queryClient.invalidateQueries({ queryKey: ["giornale-lavori", companyId, selectedOrderId] });
    },
    onError: (err: Error) => {
      setFirmaDaConfermare(false);
      toast.error(tr("Firma non riuscita"), { description: err.message });
    },
  });

  const aggiungiAnnotazione = useMutation({
    mutationFn: async () => {
      const testo = nuovaAnnotazione.trim();
      if (!testo) throw new Error(tr("Scrivi il testo dell'annotazione."));
      if (!editingEntry?.id || !regole.puoAnnotare) throw new Error(tr("Le annotazioni si aggiungono alle pagine firmate."));
      // L'autore lo mette il database (auth.uid()).
      const { error } = await dbSenzaTipi
        .from("giornale_annotazioni")
        .insert({ company_id: companyId, giornale_id: editingEntry.id, testo });
      if (error) throw new Error(messaggioErroreGiornale(error));
    },
    onSuccess: () => {
      toast.success(tr("Annotazione aggiunta"));
      setNuovaAnnotazione("");
      queryClient.invalidateQueries({ queryKey: ["giornale-annotazioni", editingId] });
    },
    onError: (err: Error) => toast.error(tr("Annotazione non salvata"), { description: err.message }),
  });

  const nelPeriodo = entries.filter(r=>(!dal || r.data_lavori>=dal) && (!al || r.data_lavori<=al));
  const periodoPdfErrato = !!(esporta?.dal && esporta.al && esporta.dal > esporta.al);
  const conteggioPdf = useQuery({
    queryKey: ["giornale-conteggio-pdf",companyId,selectedOrderId,esporta],
    enabled: !!esporta && !periodoPdfErrato && !!companyId && reportAuthorization.journal,
    queryFn: async () => {
      const conta = async (firmate:boolean)=>{
        let q = dbSenzaTipi.from("giornale_lavori").select("id",{count:"exact",head:true}).eq("company_id",companyId);
        if(selectedOrderId) q=q.eq("order_id",selectedOrderId);
        if(esporta?.dal) q=q.gte("data_lavori",esporta.dal);
        if(esporta?.al) q=q.lte("data_lavori",esporta.al);
        if(firmate) q=q.eq("stato","firmata");
        const {count,error}=await q;
        if(error || count===null) throw error ?? new Error("Conteggio non disponibile");
        return count;
      };
      const [totale,firmate]=await Promise.all([conta(false),conta(true)]);
      return {pagine:esporta?.soloFirmate ? firmate : totale, bozze:esporta?.soloFirmate ? 0 : totale-firmate};
    },
  });
  const handleExportPdf = async () => {
    if (!companyId) return;
    const scelte = esporta;
    setEsporta(null);
    setIsExporting(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-giornale-pdf", {
        body: {
          company_id: companyId,
          ...(selectedOrderId ? { order_id: selectedOrderId } : {}),
          ...(scelte?.dal ? { dal: scelte.dal } : {}),
          ...(scelte?.al ? { al: scelte.al } : {}),
          ...(scelte?.soloFirmate ? { solo_firmate: true } : {}),
        },
      });
      if (error) {
        const detail = error.context ? await error.context.json?.().catch((): null => null) : null;
        throw new Error(detail?.error || error.message || tr("Errore nella generazione del PDF"));
      }
      if (!data?.html) throw new Error(tr("Nessun contenuto generato"));
      setPrintHtml(data.html);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : tr("Errore nell'esportazione"));
    } finally {
      setIsExporting(false);
    }
  };

  if (reportAuthorization.loading) return <p role="status" className="p-4 text-sm text-muted-foreground">{tr("Caricamento…")}</p>;
  if (!reportAuthorization.journal) return <p role="status" className="p-4 text-sm text-muted-foreground">{tr("Non hai il permesso di consultare il giornale dei lavori.")}</p>;
  if (isScopriPlan) return <UpgradeScopriWall type="generic" inline />;


  const azioni = (
    <div className={orderIdFisso ? "contents" : "flex shrink-0 items-center gap-2"}>
      {/* Su telefono niente export: qui era icon-only, ma un pulsante che
          scarica un PDF resta un download anche senza etichetta. */}
      {!isMobile && (
        <Button variant="outline" size="sm" className={orderIdFisso ? undefined : "border-slate-200 bg-white/80 hover:bg-white"} onClick={() => setEsporta({ dal: dal ?? "", al: al ?? "", soloFirmate: preferenze.data?.giornale_pdf_firmate !== false })} disabled={isExporting}>
          {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          <span className="ml-1">{isExporting ? tr("Generazione...") : tr("Esporta PDF")}</span>
        </Button>
      )}
      {canEditGiornale && (
        <Button size="sm" className={orderIdFisso ? undefined : "bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm shadow-orange-200 hover:from-orange-600 hover:to-amber-600"} onClick={openNew}>
          <Plus className="h-4 w-4" />
          <span className={orderIdFisso ? undefined : "hidden sm:inline ml-1"}>{tr("Report")}</span>
        </Button>
      )}
    </div>
  );

  const sceltaCommessa = !orderIdFisso && (incorporata ? (
    <OfficeSelect label={tr("Commessa")} value={selectedOrderId} onValueChange={setSelectedOrderId} className="h-8 w-72 text-xs max-sm:h-10 max-sm:w-full"
      options={[{ value: "", label: tr("Tutte le commesse") }, ...orders.map((o) => ({ value: o.id, label: [o.order_code, o.description].filter(Boolean).join(" — ") }))]} />
  ) : <Select
      value={selectedOrderId || "__all__"}
      onValueChange={(v) => setSelectedOrderId(v === "__all__" ? "" : v)}
    >
      <SelectTrigger className="flex-1 sm:max-w-xs">
        <SelectValue placeholder={tr("Tutte le commesse")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__all__">{tr("Tutte le commesse")}</SelectItem>
        {orders.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.order_code ? `#${o.order_code} — ` : ""}{o.description}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>);
  const gpsAttivo = gpsStatus === "success" && (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      <MapPin className="h-3 w-3 text-green-500" />
      <span>{tr("GPS attivo")}</span>
    </div>
  );

  const elenco = (
    <>
      {/* Errore di caricamento — non mascherare con l'empty-state "Nessun report" */}
      {(entriesError || ordersError) && (
        <Alert variant="destructive">
          <AlertDescription>{tr("Errore nel caricamento. Riprova.")}</AlertDescription>
        </Alert>
      )}

      {/* Entries list */}
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : entries.length === 0 && orderIdFisso ? (
        <EmptyRow icon={NotebookPen}>{tr("Nessun report giornaliero")}</EmptyRow>
      ) : !periodoValido ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{tr("Scegli una data iniziale e una finale valide. La data finale deve essere uguale o successiva a quella iniziale.")}</p>
      ) : entries.length === 0 && incorporata ? (
        !entriesError && <DocumentiVuoti icona={NotebookPen} mesePrima={periodo.mesePrima} tuttiIPeriodi={periodo.tuttiIPeriodi}>{tr("Nessun report giornaliero")}</DocumentiVuoti>
      ) : entries.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
            <NotebookPen className="h-16 w-16 text-muted-foreground/40" />
            <div>
              <p className="font-semibold text-lg">{tr("Nessun report giornaliero")}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {selectedOrderId ? tr("Nessun report per questo ordine.") : tr("Seleziona un ordine e aggiungi il primo report.")}
              </p>
            </div>
            {canEditGiornale && (
              <Button variant="outline" onClick={openNew}>
                <Plus className="h-4 w-4 mr-2" /> {tr("Aggiungi report")}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : orderIdFisso ? (
        <GiornaleTabella righe={entries as Parameters<typeof GiornaleTabella>[0]["righe"]} onApri={openEdit} />
      ) : (
        <div className="space-y-3">
          {entries.map((entry: any) => (
            <GiornaleCard
              key={entry.id}
              entry={entry}
              onClick={() => openEdit(entry)}
            />
          ))}
        </div>
      )}
    </>
  );

  return (
    <div className={incorporata ? "space-y-3" : "space-y-6 max-md:space-y-3"}>
      {/* Nella scheda Rapportini di Commesse la testata è quella comune: qui solo i comandi, a destra. */}
      {incorporata && (
        <TestataScheda
          titolo={tr("Giornale dei Lavori")}
          azioni={isExporting ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={tr("Generazione...")} /> : undefined}
          altre={!isMobile ? [{ etichetta: tr("Esporta PDF"), icona: Download, disabled: isExporting, onSelect: () => setEsporta({ dal: dal ?? "", al: al ?? "", soloFirmate: preferenze.data?.giornale_pdf_firmate !== false }) }] : undefined}
          nuovo={canEditGiornale ? (
            <Button size="sm" className={BOTTONE_NUOVO} aria-label={tr("Scrivi report")} onClick={openNew}>
              <NotebookPen className="h-3.5 w-3.5" /><span className="testo-intero">{tr("Scrivi report")}</span><span className="testo-minimo">{tr("Scrivi")}</span>
            </Button>
          ) : undefined}
        />
      )}
      {incorporata && (
        <OperationalSummary label={tr("Giornale")} title={tr("Giornale")} icon={NotebookPen} destra={periodo.comando}>
          {!isLoading && !entriesError && periodoValido && <>
            <OperationalSummaryMetric label={tr("Report")} value={nelPeriodo.length} />
            <OperationalSummaryMetric label={tr("Commesse")} value={new Set(nelPeriodo.map((e) => e.order_id)).size} />
            <OperationalSummaryMetric label={tr("Da firmare")} value={nelPeriodo.filter((e) => statoGiornale(e) === "bozza").length} tone="amber" />
          </>}
        </OperationalSummary>
      )}
      {/* Header */}
      {!incorporata && !orderIdFisso && (isMobile ? <TestataScheda titolo={tr("Giornale dei Lavori")} icona={NotebookPen}
        nuovo={canEditGiornale ? { etichetta: tr("Scrivi report"), onClick: openNew } : undefined} /> : <div className="rounded-2xl border border-slate-200 bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-eic-amber-strong text-white shadow-sm shadow-orange-200">
              <NotebookPen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold text-slate-950 sm:text-2xl">{tr("Giornale dei Lavori")}</h1>
              <p className="text-xs text-slate-600 sm:text-sm">{tr("Diario ufficiale del cantiere")}</p>
            </div>
          </div>
          {azioni}
        </div>
      </div>)}

      {/* Order selector */}
      {incorporata ? <BarraElenco label={tr("Filtri")}>{sceltaCommessa}{gpsAttivo}</BarraElenco>
        : !orderIdFisso && <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center">{sceltaCommessa}{gpsAttivo}</div>}

      {/* Nella commessa la stessa testata delle altre schede (23/12/2026). */}
      {orderIdFisso ? (
        <RiquadroCommessa vista icona={<NotebookPen />} titolo={tr("Giornale lavori")} conteggio={isLoading ? undefined : entries.length}
          riassunto={tr("Una pagina per ogni giorno di questa commessa")} avvisi={gpsAttivo} azioni={azioni}>
          <div className="space-y-3">{elenco}</div>
        </RiquadroCommessa>
      ) : elenco}

      {/* ───── Sheet inserimento ───── */}
      <Sheet open={sheetOpen} onOpenChange={(open) => { if (!open) resetForm(); setSheetOpen(open); }}>
        <SheetContent side="bottom" className="h-[95dvh] overflow-y-auto px-4 sm:px-8 lg:px-[max(2rem,calc((100vw-960px)/2))]">
          <SheetHeader className="pb-4">
            <SheetTitle className="flex items-center gap-2">
              <NotebookPen className="h-5 w-5" />
              {!editingEntry?.id ? tr("Report Giornaliero") : solaLettura ? tr("Pagina del giornale") : tr("Correggi il report")}
              {editingEntry?.id && (regole.stato === "firmata" ? (
                <Badge variant="secondary" className="bg-green-100 text-green-700">
                  <Lock className="mr-1 h-3 w-3" aria-hidden="true" />{tr("Firmata")}
                </Badge>
              ) : (
                <Badge variant="outline">{tr("Bozza")}</Badge>
              ))}
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-5 pb-8">
            {regole.stato === "firmata" && (
              <Alert>
                <Lock className="h-4 w-4" />
                <AlertDescription>
                  {editingEntry?.pm_signed_by && nomi[editingEntry.pm_signed_by]
                    ? tr("Firmata il {data} da {nome}.", { data: dataOra(editingEntry?.pm_signed_at), nome: nomi[editingEntry.pm_signed_by] })
                    : tr("Firmata il {data}.", { data: dataOra(editingEntry?.pm_signed_at) })}
                  {" "}{tr("Non si può più modificare: si possono solo aggiungere annotazioni.")}
                </AlertDescription>
              </Alert>
            )}

            {/* Una pagina per cantiere e per giorno: c'è già, si apre quella invece di scriverne un'altra. */}
            {paginaGiaScritta && (
              <Alert>
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span>{tr("Per questo cantiere c'è già la pagina del {data}.", { data: format(new Date(`${formData.data_lavori}T00:00:00`), "dd/MM/yyyy") })}</span>
                  <Button size="sm" variant="outline" onClick={() => openEdit(paginaGiaScritta)}>{tr("Apri la pagina")}</Button>
                </AlertDescription>
              </Alert>
            )}

            <fieldset disabled={solaLettura} className="grid gap-3 rounded-xl border bg-muted/30 p-4 sm:grid-cols-[1fr_auto]">
            {selectedOrderId && <div className="self-center text-sm font-semibold">{orders.find(o=>o.id===selectedOrderId)?.description ?? tr("Commessa selezionata")}</div>}
            {/* Ordine (se non già selezionato) */}
            {!selectedOrderId && (
              <div className="space-y-2">
                <Label htmlFor={`${formId}-commessa`}>{tr("Cantiere / Ordine *")}</Label>
                <Select value={selectedOrderId || undefined} onValueChange={setSelectedOrderId}>
                  <SelectTrigger id={`${formId}-commessa`}><SelectValue placeholder={tr("Seleziona ordine")} /></SelectTrigger>
                  <SelectContent>
                    {orders.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.order_code ? `#${o.order_code} — ` : ""}{o.description}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Data */}
            <div className="space-y-2">
              <Label htmlFor={`${formId}-data`}>{tr("Data lavori")}</Label>
              <Input id={`${formId}-data`}
                type="date"
                value={formData.data_lavori}
                onChange={(e) => setFormData((p) => ({ ...p, data_lavori: e.target.value }))}
              />
            </div>

            </fieldset>
            {/* Chi ha lavorato quel giorno, dai rapportini */}
            {orderDelGiorno && formData.data_lavori && (
              <div className="rounded-lg border p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-sm font-medium">
                    <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    {tr("Presenze dai rapportini")} · {personeGiorno.length} · {oreLeggibili(personeGiorno.reduce((n,p)=>n+p.ore,0))}
                  </p>
                  {rapportiniGiorno.length > 0 && (
                    <Link
                      to={`/azienda/ordini/${orderDelGiorno}?tab=cantiere&vista_cantiere=diario`}
                      className="text-xs text-primary underline-offset-2 hover:underline"
                    >
                      {rapportiniGiorno.length === 1 ? tr("Apri il rapportino") : tr("Apri i {n} rapportini", { n: rapportiniGiorno.length })}
                    </Link>
                  )}
                </div>
                {caricaRisorse ? <p role="status">{tr("Caricamento presenze…")}</p> : erroreRisorse ? <button type="button" className="text-sm text-destructive underline" onClick={()=>void riprovaRisorse()}>{tr("Presenze non disponibili. Riprova")}</button> : rapportiniGiorno.length === 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs text-muted-foreground">{tr("Nessun rapportino per questo giorno su questo cantiere.")}</p>
                    {/* Senza rapportino il giorno restava vuoto e non c'era modo di dire chi c'era
                        (29/11/2026): da qui si scrive il rapportino di questo giorno, già datato. */}
                    {regole.puoModificare && (
                      <RapportiniUfficio orderId={orderDelGiorno} giornoIniziale={formData.data_lavori} className="h-7 px-2 text-xs" />
                    )}
                  </div>
                ) : (
                  <ul className="flex flex-wrap gap-1.5" aria-label={tr("Persone presenti")}>
                    {personeGiorno.map((p) => (
                      <li key={p.chiave} className="rounded-full bg-muted px-2.5 py-1 text-xs">
                        {p.nome} · <span className="tabular-nums">{oreLeggibili(p.ore)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {ditteGiorno.length>0 && <p className="text-sm"><strong>{tr("Ditte")}</strong> · {ditteGiorno.map(d=>[d.nome,oreLeggibili(Number(d.ore)||0)].join(" ")).join(" · ")}</p>}
                {mezziGiorno.length>0 && <p className="text-sm"><strong>{tr("Mezzi")}</strong> · {mezziGiorno.map(m=>[m.nome,m.ore!=null ? oreLeggibili(Number(m.ore)) : ""].join(" ")).join(" · ")}</p>}
                {personeGiorno.some(p=>p.rapportiniIds.length>1) && <p className="text-xs text-amber-800">{tr("Presenze su più rapportini. Verifica eventuali ore sovrapposte.")}</p>}
                {Object.keys(versioni).length>0 && <details className="text-xs">
                  <summary className="cursor-pointer py-1 font-medium">{tr("Versioni dei rapportini utilizzati")} · {Object.keys(versioni).length}</summary>
                  {Object.entries(versioni).map(([id,quando])=>{
                    const attuale=rapportiniGiorno.find(r=>r.id===id);
                    return <p key={id} className="py-1">
                      <a target="_blank" rel="noopener noreferrer" className="text-primary underline" href={`/azienda/ordini?tab=rapportini&rap_periodo=mese&rap_mese=${formData.data_lavori.slice(0,7)}&rap_id=${encodeURIComponent(id)}`}>{tr("Rapportino")} · {id.slice(0,8)}</a>
                      {" · "}{dataOra(quando)}
                      {!caricaRisorse && !erroreRisorse && (!attuale ? " · "+tr("Fonte non disponibile") : attuale.updated_at && Date.parse(attuale.updated_at)!==Date.parse(quando) ? " · "+tr("Modificato il")+" "+dataOra(attuale.updated_at) : "")}
                    </p>;
                  })}
                </details>}
                {modificatiDopoFirma.length>0 && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
                  {tr("Rapportini aggiornati dopo la firma")} · {modificatiDopoFirma.length}
                  {canEditGiornale && <button className="ml-2 underline" type="button" onClick={()=>document.getElementById("nuova_annotazione")?.focus()}>{tr("Aggiungi annotazione")}</button>}
                </div>}
                {solaLettura ? <p className="text-xs">{tr("Dati attuali dei rapportini, separati dalla pagina salvata.")}</p> :
                  personeGiorno.length>0 && formData.personale_presente!==personeGiorno.length && <button type="button" className="rounded-lg bg-primary/10 px-3 py-2 text-sm font-medium text-primary" onClick={()=>setFormData(p=>({...p,personale_presente:personeGiorno.length}))}>{tr("Usa il numero dei presenti")} · {personeGiorno.length}</button>}
              </div>
            )}

            {editingEntry?.aggiornamento_disponibile_il && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {tr("Dopo che questa pagina è stata modificata a mano sono cambiati dei rapportini. Il testo non è stato toccato: usa «Prepara dalla giornata» per riprenderli.")}
              </p>
            )}
            {/* Proposta dai dati del giorno, senza AI: riempie il modulo, si salva solo quando lo decide chi scrive. */}
            {regole.puoModificare && orderDelGiorno && formData.data_lavori && !paginaGiaScritta && (
              <div className="rounded-lg border p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-xs text-muted-foreground">{tr("Riporta rapportini, bolle e segnalazioni del giorno. Controlla il testo prima di salvare.")}</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => preparaBozza.mutate()} disabled={preparaBozza.isPending || saveEntry.isPending}>
                    {preparaBozza.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ClipboardList className="mr-2 h-4 w-4" aria-hidden="true" />}
                    {tr("Prepara dalla giornata")}
                  </Button>
                </div>
                {esitoBozza?.orderId === orderDelGiorno && esitoBozza.data === formData.data_lavori && (
                  <div role="status" className="space-y-1 text-xs">
                    {esitoBozza.vuota ? (
                      <p className="font-medium">{tr("In questa giornata non c'è niente da riportare: nessun rapportino con del testo, nessuna bolla, nessuna segnalazione.")}</p>
                    ) : (
                      <p>
                        {tr("Proposta presa da")}{" "}
                        <Link to={`/azienda/ordini/${orderDelGiorno}?tab=cantiere&vista_cantiere=diario`} className="text-primary underline-offset-2 hover:underline">
                          {tr(esitoBozza.fonti.source_rapportini_ids.length === 1 ? "{n} rapportino" : "{n} rapportini", { n: esitoBozza.fonti.source_rapportini_ids.length })}
                        </Link>
                        {" · "}{tr(esitoBozza.fonti.source_ddt_ids.length === 1 ? "{n} bolla" : "{n} bolle", { n: esitoBozza.fonti.source_ddt_ids.length })}
                        {" · "}{tr(esitoBozza.fonti.source_segnalazioni_ids.length === 1 ? "{n} segnalazione" : "{n} segnalazioni", { n: esitoBozza.fonti.source_segnalazioni_ids.length })}
                        {" · "}{tr("{n} foto", { n: esitoBozza.fonti.source_foto_ids.length })}.
                      </p>
                    )}
                    {esitoBozza.avvisi.map((a) => <p key={a} className="text-amber-700 dark:text-amber-400">{a}</p>)}
                  </div>
                )}
              </div>
            )}

            {/* In sola lettura (firmata o senza permesso) i campi restano visibili ma spenti. */}
            <fieldset disabled={solaLettura} className="min-w-0 space-y-5">
            {/* Meteo */}
            <div className="space-y-2">
              <Label>{tr("Condizioni meteo")}</Label>
              <div className="flex flex-wrap gap-2">
                {METEO_OPTIONS.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      aria-pressed={formData.condizioni_meteo === m.value}
                      onClick={() => setFormData((p) => ({ ...p, condizioni_meteo: m.value }))}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm transition-colors ${
                        formData.condizioni_meteo === m.value
                          ? "border-primary bg-primary/10 text-primary font-medium"
                          : "border-border hover:bg-muted"
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${m.color}`} />
                      {tr(m.label)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Temperatura */}
            <div className="space-y-2">
              <Label htmlFor={`${formId}-temperatura`}>{tr("Temperatura (opzionale)")}</Label>
              <Input id={`${formId}-temperatura`}
                placeholder={tr("es. 18°C")}
                value={formData.temperatura}
                onChange={(e) => setFormData((p) => ({ ...p, temperatura: e.target.value }))}
              />
            </div>

            {/* Lavorazioni */}
            <div className="space-y-2">
              <Label htmlFor={`${formId}-lavorazioni`}>{tr("Lavorazioni eseguite oggi *")}</Label>
              <Textarea id={`${formId}-lavorazioni`}
                placeholder={tr("Descrivi le attività svolte nella giornata...")}
                value={formData.lavorazioni_eseguite}
                onChange={(e) => setFormData((p) => ({ ...p, lavorazioni_eseguite: e.target.value }))}
                rows={4}
                className="resize-none"
              />
              {/* Detta: il testo pulito si aggiunge in fondo, chi scrive lo rivede prima di salvare. */}
              <DettaTesto value={formData.lavorazioni_eseguite} onChange={(t) => setFormData((p) => ({ ...p, lavorazioni_eseguite: t }))} companyId={companyId} contesto="giornale" campo="lavorazioni" etichetta={tr("Lavorazioni eseguite")} disabled={saveEntry.isPending} />
            </div>

            {/* Materiali */}
            <div className="space-y-2">
              <Label htmlFor={`${formId}-materiali`}>{tr("Materiali utilizzati")}</Label>
              <Textarea id={`${formId}-materiali`}
                placeholder={tr("Cemento, ferro, laterizi...")}
                value={formData.materiali_utilizzati}
                onChange={(e) => setFormData((p) => ({ ...p, materiali_utilizzati: e.target.value }))}
                rows={2}
                className="resize-none"
              />
            </div>

            {/* Personale */}
            <div className="space-y-2">
              <Label htmlFor={`${formId}-personale`}>{tr("N. operai presenti")}</Label>
              <Input id={`${formId}-personale`}
                type="number"
                inputMode="numeric"
                min="0"
                max="999"
                value={formData.personale_presente}
                onChange={(e) => setFormData((p) => ({ ...p, personale_presente: parseInt(e.target.value) || 0 }))}
                className="w-24"
              />
            </div>

            {/* Avanzamento */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>{tr("Avanzamento lavori")}</Label>
                <span className="text-sm font-semibold text-primary">{formData.avanzamento_percentuale}%</span>
              </div>
              <Slider
                aria-label={tr("Avanzamento lavori")}
                aria-valuetext={`${formData.avanzamento_percentuale}%`}
                min={0}
                max={100}
                step={5}
                disabled={solaLettura}
                value={[formData.avanzamento_percentuale]}
                onValueChange={([v]) => setFormData((p) => ({ ...p, avanzamento_percentuale: v }))}
                className="py-2"
              />
            </div>

            {/* Note */}
            <div className="space-y-2">
              <Label htmlFor={`${formId}-note`}>{tr("Note aggiuntive")}</Label>
              <Textarea id={`${formId}-note`}
                placeholder={tr("Problemi, osservazioni, comunicazioni...")}
                value={formData.note}
                onChange={(e) => setFormData((p) => ({ ...p, note: e.target.value }))}
                rows={2}
                className="resize-none"
              />
              <DettaTesto value={formData.note} onChange={(t) => setFormData((p) => ({ ...p, note: t }))} companyId={companyId} contesto="giornale" campo="note" etichetta={tr("Note aggiuntive")} disabled={saveEntry.isPending} />
            </div>

            {/* Visibilità cliente */}
            <div className="flex items-center gap-2 p-3 rounded-lg border">
              <input
                type="checkbox"
                id="visibile_cliente"
                checked={visibileCliente}
                onChange={(e) => setVisibileCliente(e.target.checked)}
                className="h-4 w-4 rounded border-border"
              />
              <Label htmlFor="visibile_cliente" className="text-sm font-normal cursor-pointer">
                {tr("Visibile nel portale cliente")}
              </Label>
            </div>

            {/* GPS */}
            <div className="flex items-center gap-3 p-3 rounded-lg border">
              <MapPin className={`h-5 w-5 shrink-0 ${gpsStatus === "success" ? "text-green-500" : "text-muted-foreground"}`} />
              <div className="flex-1 min-w-0">
                {gpsStatus === "success" ? (
                  <p className="text-sm text-green-600 font-medium">{tr("GPS: {gpsLat}, {gpsLng}", { gpsLat: gpsLat.toFixed(4), gpsLng: gpsLng.toFixed(4) })}</p>
                ) : gpsStatus === "loading" ? (
                  <p className="text-sm text-muted-foreground">{tr("Rilevamento posizione...")}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">{tr("Posizione GPS non rilevata")}</p>
                )}
              </div>
              {gpsStatus !== "success" && gpsStatus !== "loading" && (
                <Button variant="outline" size="sm" onClick={requestPosition}>{tr("Richiedi GPS")}</Button>
              )}
            </div>

            {/* Foto: fotocamera e galleria separate. Un input con capture E multiple, sul telefono, apre solo la fotocamera. */}
            <div className="space-y-2">
              <Label>{tr("Foto cantiere")}</Label>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                aria-label={tr("Scatta una foto")}
                className="hidden"
                onChange={handleFotoSelect}
              />
              <input
                ref={galleriaInputRef}
                type="file"
                accept="image/*"
                multiple
                aria-label={tr("Scegli foto dalla galleria")}
                className="hidden"
                onChange={handleFotoSelect}
              />
              {(fotoSalvate.length > 0 || fotoPreview.length > 0) && (
                <div className="grid grid-cols-3 gap-2">
                  {fotoSalvate.map((foto, i) => (
                    <div key={foto.id} className="relative aspect-square rounded-lg overflow-hidden bg-muted">
                      {fotoSalvateLink[i]
                        ? <img loading="lazy" src={fotoSalvateLink[i]} alt={tr("Foto salvata {i}", { i: i + 1 })} className="w-full h-full object-cover" />
                        : <div className="flex h-full items-center justify-center"><Camera className="h-5 w-5 text-muted-foreground" aria-label={tr("Foto salvata {i} non disponibile", { i: i + 1 })} /></div>}
                      {regole.puoModificare && (
                        <button
                          type="button"
                          aria-label={tr("Togli la foto salvata {i}", { i: i + 1 })}
                          disabled={eliminaFotoSalvata.isPending}
                          onClick={() => eliminaFotoSalvata.mutate(foto)}
                          className="tap-compact absolute top-1 right-1 bg-black/60 rounded-full p-1.5 disabled:opacity-50"
                        >
                          <X className="h-3 w-3 text-white" />
                        </button>
                      )}
                    </div>
                  ))}
                  {fotoPreview.map((foto, i) => (
                    <div key={foto.preview} className="relative aspect-square rounded-lg overflow-hidden bg-muted">
                      <img loading="lazy" src={foto.preview} alt={tr("Foto da caricare {i}", { i: i + 1 })} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        aria-label={tr("Togli la foto {i}", { i: i + 1 })}
                        onClick={() => removeFoto(i)}
                        className="tap-compact absolute top-1 right-1 bg-black/60 rounded-full p-1.5"
                      >
                        <X className="h-3 w-3 text-white" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!fotoProgresso || fotoAlCompleto}
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Camera className="h-4 w-4 mr-2" />
                  {fotoSalvate.length + fotoPreview.length > 0 ? tr("Scatta un'altra") : tr("Scatta foto")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!fotoProgresso || fotoAlCompleto}
                  onClick={() => galleriaInputRef.current?.click()}
                >
                  {fotoProgresso ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plus className="h-4 w-4 mr-2" />}
                  {tr("Dalla galleria")}
                </Button>
              </div>
              <p role="status" className="text-xs text-muted-foreground">
                {fotoProgresso
                  ?? (fotoAlCompleto
                    ? tr("{n} foto: è il massimo per un report.", { n: MAX_FOTO_PER_RAPPORTINO })
                    : fotoPreview.length > 0 ? tr("{n} di {massimo} foto · {nuove} da caricare al salvataggio.", { n: fotoSalvate.length + fotoPreview.length, massimo: MAX_FOTO_PER_RAPPORTINO, nuove: fotoPreview.length }) : tr("{n} di {massimo} foto.", { n: fotoSalvate.length + fotoPreview.length, massimo: MAX_FOTO_PER_RAPPORTINO }))}
              </p>
            </div>

            {/* Firma */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>{tr("Firma capocantiere")}</Label>
                {hasFirma && (
                  <Button variant="ghost" size="sm" className="h-9 md:h-6 text-xs" onClick={clearFirma}>
                    {tr("Cancella")}
                  </Button>
                )}
              </div>
              <div className="space-y-2">
                <Input
                  aria-label={tr("Nome e cognome del firmatario")}
                  placeholder={tr("Nome e cognome firmatario")}
                  value={formData.firmato_da}
                  onChange={(e) => setFormData((p) => ({ ...p, firmato_da: e.target.value }))}
                />
                {!solaLettura && (
                <div className="border rounded-lg overflow-hidden bg-white">
                  <canvas
                    ref={canvasRef}
                    width={400}
                    height={120}
                    className="w-full touch-none cursor-crosshair"
                    style={{ maxHeight: "120px" }}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                  />
                </div>
                )}
                {!hasFirma && !solaLettura && (
                  <p className="text-xs text-muted-foreground text-center">{tr("Firma nello spazio sopra")}</p>
                )}
              </div>
            </div>

            </fieldset>

            {/* Fuori dal fieldset: su una pagina firmata un problema si chiude e si riapre lo stesso. */}
            {companyId && orderDelGiorno && !paginaGiaScritta && (
              <EventiGiornale
                companyId={companyId}
                orderId={orderDelGiorno}
                giornaleId={editingId}
                statoPagina={regole.stato}
                haPermesso={canEditGiornale}
                eventi={eventiPagina}
                nomi={nomi}
                proposti={propostiValidi}
                onTogliProposto={(via) => setEventiProposti((p) => (p ? { ...p, eventi: p.eventi.filter((x) => x !== via) } : p))}
              />
            )}

            {/* Annotazioni: l'unica cosa che si aggiunge a una pagina firmata */}
            {regole.stato === "firmata" && editingEntry?.id && (
              <div className="space-y-3 rounded-lg border p-3">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <PenLine className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {tr("Annotazioni")}
                </p>
                {annotazioni.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{tr("Nessuna annotazione.")}</p>
                ) : (
                  <ul className="space-y-2">
                    {annotazioni.map((a) => (
                      <li key={a.id} className="rounded-md bg-muted/60 p-2">
                        <p className="text-xs text-muted-foreground">
                          {dataOra(a.created_at)}{a.autore_id && nomi[a.autore_id] ? ` · ${nomi[a.autore_id]}` : ""}
                        </p>
                        <p className="whitespace-pre-wrap text-sm">{a.testo}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {regole.puoAnnotare && (
                  <div className="space-y-2">
                    <Label htmlFor="nuova_annotazione">{tr("Aggiungi annotazione")}</Label>
                    <Textarea
                      id="nuova_annotazione"
                      placeholder={tr("Correzione, precisazione, evento successivo…")}
                      value={nuovaAnnotazione}
                      onChange={(e) => setNuovaAnnotazione(e.target.value)}
                      rows={2}
                      maxLength={5000}
                      className="resize-none"
                    />
                    <DettaTesto value={nuovaAnnotazione} onChange={setNuovaAnnotazione} companyId={companyId} contesto="giornale" campo="note" etichetta={tr("Annotazione")} disabled={aggiungiAnnotazione.isPending} />
                    <Button
                      size="sm"
                      onClick={() => aggiungiAnnotazione.mutate()}
                      disabled={aggiungiAnnotazione.isPending || !nuovaAnnotazione.trim()}
                    >
                      {aggiungiAnnotazione.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                      {tr("Aggiungi annotazione")}
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Custom fields — shown after save when entry has an id */}
            {editingEntry?.id && (
              <div className="border rounded-lg p-3">
                <EntityCustomFieldsSection
                  entityType="giornale_lavori"
                  entityId={editingEntry.id}
                />
              </div>
            )}

            {/* Hint se ordine non selezionato */}
            {!selectedOrderId && !editingEntry?.id && (
              <p className="text-xs text-amber-600 text-center">
                {tr("Seleziona un cantiere prima di salvare.")}
              </p>
            )}

            {/* Salvataggio. Su un report già salvato il pulsante c'era solo
                "Chiudi": si potevano compilare i campi personalizzati ma non
                correggere niente di quello che era stato scritto. */}
            <div className="space-y-2">
              {!solaLettura && (
              <Button
                className="w-full"
                size="lg"
                onClick={() => saveEntry.mutate()}
                disabled={saveEntry.isPending || firmaPagina.isPending || !!fotoProgresso || !formData.lavorazioni_eseguite.trim() || !selectedOrderId || !!paginaGiaScritta}
              >
                {saveEntry.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> {tr("Salvataggio in corso...")}</>
                ) : editingEntry?.id ? (
                  tr("Salva correzioni")
                ) : (
                  tr("Salva report giornaliero")
                )}
              </Button>
              )}
              {regole.puoFirmare && (
                <Button
                  className="w-full"
                  size="lg"
                  variant="secondary"
                  onClick={() => setFirmaDaConfermare(true)}
                  disabled={saveEntry.isPending || firmaPagina.isPending || !!fotoProgresso}
                >
                  <Lock className="mr-2 h-4 w-4" aria-hidden="true" />
                  {tr("Firma il giornale")}
                </Button>
              )}
              {regole.stato === "firmata" && editingEntry?.id && canEditGiornale && orderDelGiorno && (
                <InviaDirezioneLavori
                  giornaleId={editingEntry.id}
                  orderId={orderDelGiorno}
                  dlNotifiedAt={editingEntry.dl_notified_at}
                  onInviato={(iso) => {
                    setEditingEntry((e: RigaGiornale | null) => (e ? { ...e, dl_notified_at: iso } : e));
                    queryClient.invalidateQueries({ queryKey: ["giornale-lavori", companyId, selectedOrderId] });
                  }}
                />
              )}
              {editingEntry?.id && (
                /* Chiudi riempie la riga, Elimina è l'azione secondaria e
                   sta stretta: su 375 px la riga resta piena e la scelta
                   pericolosa non è quella grande. */
                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    size="lg"
                    variant="outline"
                    onClick={() => { setSheetOpen(false); resetForm(); }}
                  >
                    {tr("Chiudi")}
                  </Button>
                  {regole.puoEliminare && (
                  <Button
                    size="lg"
                    variant="outline"
                    className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setDaCancellare(editingEntry)}
                    aria-label={tr("Elimina questo rapportino")}
                  >
                    <Trash2 className="h-4 w-4" />
                    <span className="ml-1.5 hidden sm:inline">{tr("Elimina")}</span>
                  </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {printHtml && (
        <PrintPreviewModal
          htmlContent={printHtml}
          fileName="giornale-lavori"
          title={tr("Giornale dei Lavori")}
          open={!!printHtml}
          onOpenChange={(open) => { if (!open) setPrintHtml(null); }}
        />
      )}

      {/* Mobile FAB — fixed above bottom nav */}
      {canEditGiornale && (
      <button
        onClick={openNew}
        className="md:hidden fixed right-4 z-40 flex items-center justify-center h-14 w-14 rounded-full bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-lg active:scale-95 transition-all"
        aria-label={tr("Nuovo report giornaliero")}
        // safe-area sull'OFFSET, non come padding interno: il padding schiacciava
        // il content-box del cerchio h-14 e l'icona finiva decentrata/clippata
        style={{ bottom: "calc(5rem + env(safe-area-inset-bottom))" }}
      >
        <Plus className="h-7 w-7" aria-hidden="true" />
      </button>
      )}

      <AlertDialog open={!!bozzaDaScegliere} onOpenChange={(o) => { if (!o) setBozzaDaScegliere(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("In questa pagina c'è già del testo")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Puoi aggiungere la proposta in fondo a quello che c'è, oppure sostituirlo. Finché non salvi non cambia niente.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="border border-input bg-background text-foreground hover:bg-accent"
              onClick={() => { if (bozzaDaScegliere) applicaProposta(bozzaDaScegliere, "sostituisci"); }}
            >
              {tr("Sostituisci")}
            </AlertDialogAction>
            <AlertDialogAction onClick={() => { if (bozzaDaScegliere) applicaProposta(bozzaDaScegliere, "aggiungi"); }}>
              {tr("Aggiungi in fondo")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={firmaDaConfermare} onOpenChange={(o) => { if (!o && !firmaPagina.isPending) setFirmaDaConfermare(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Firmare questa pagina del giornale?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Dopo la firma non si potrà più modificare: si potranno solo aggiungere annotazioni. Prima della firma si salva quello che c'è nel modulo.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="max-h-[45vh] overflow-auto rounded-xl border p-4 text-sm">
            <strong>{formData.data_lavori} · {tr("Operai")} {formData.personale_presente} · {formData.avanzamento_percentuale}%</strong>
            <p className="font-medium text-primary">{tr(visibileCliente ? "Visibile al cliente" : "Pagina interna")}</p>
            {[formData.lavorazioni_eseguite,formData.materiali_utilizzati,formData.note].map((v,i)=>v && <p key={i} className="mt-2 whitespace-pre-wrap break-words">{v}</p>)}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={firmaPagina.isPending}>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); firmaPagina.mutate(); }}
              disabled={firmaPagina.isPending}
            >
              {firmaPagina.isPending ? tr("Firmo...") : tr("Firma il giornale")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!daCancellare} onOpenChange={(o) => { if (!o) setDaCancellare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare questo rapportino?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {daCancellare?.data_lavori
                ? ((daCancellare?.giornale_foto?.length ?? 0) > 0
                  ? tr("Il report del {data} sparisce dal diario del cantiere, insieme alle sue {n} foto. Non si può annullare.", { data: format(new Date(daCancellare.data_lavori), "dd/MM/yyyy"), n: daCancellare.giornale_foto.length })
                  : tr("Il report del {data} sparisce dal diario del cantiere. Non si può annullare.", { data: format(new Date(daCancellare.data_lavori), "dd/MM/yyyy") }))
                : ((daCancellare?.giornale_foto?.length ?? 0) > 0
                  ? tr("Il report sparisce dal diario del cantiere, insieme alle sue {n} foto. Non si può annullare.", { n: daCancellare.giornale_foto.length })
                  : tr("Il report sparisce dal diario del cantiere. Non si può annullare."))}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => { e.preventDefault(); if (daCancellare) eliminaEntry.mutate(daCancellare); }}
              disabled={eliminaEntry.isPending}
            >
              {eliminaEntry.isPending ? tr("Elimino...") : tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Che cosa esportare: niente di obbligatorio, ma la scelta è lì prima di generare. */}
      <AlertDialog open={!!esporta} onOpenChange={(o) => { if (!o) setEsporta(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Esporta il giornale")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Senza un periodo esce tutto il giornale della commessa. Le bozze non sono ancora verificate: se il documento va al committente, lascia solo le pagine firmate.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs text-muted-foreground">{tr("Dal")}
                <Input type="date" className="h-9 w-40" value={esporta?.dal ?? ""}
                  onChange={(e) => setEsporta((v) => (v ? { ...v, dal: e.target.value } : v))} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">{tr("Al")}
                <Input type="date" className="h-9 w-40" value={esporta?.al ?? ""}
                  onChange={(e) => setEsporta((v) => (v ? { ...v, al: e.target.value } : v))} />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={esporta?.soloFirmate ?? false}
                onChange={(e) => setEsporta((v) => (v ? { ...v, soloFirmate: e.target.checked } : v))} />
              {tr("Solo le pagine firmate")}
            </label>
            <p className="text-sm font-medium">{orders.find(o=>o.id===selectedOrderId)?.description ?? (selectedOrderId ? tr("Commessa selezionata") : tr("Tutte le commesse"))}</p>
            <p role="status" className="rounded-lg bg-muted p-3 text-sm">{periodoPdfErrato ? tr("Controlla le date") : conteggioPdf.isError ? tr("Conteggio non disponibile") : conteggioPdf.data ?
              tr("{n} pagine · {b} bozze · Nessun invio automatico",{n:conteggioPdf.data.pagine,b:conteggioPdf.data.bozze}) : tr("Conteggio in corso…")}</p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction disabled={periodoPdfErrato || !conteggioPdf.data?.pagine || conteggioPdf.isError} onClick={(e) => { e.preventDefault(); void handleExportPdf(); }}>{tr("Esporta")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * Il cantiere scelto: nell'indirizzo e ricordato (01/12/2026). Prima stava in `useState`,
 * letto dall'indirizzo una volta sola: si apriva una pagina del giornale, si tornava, e il
 * cantiere era da scegliere di nuovo. Dentro una commessa non c'è scelta da ricordare — il
 * cantiere è quello — e lì l'indirizzo non si tocca.
 */
export function GiornaleLavoriContenuto({ orderIdFisso, incorporata }: { orderIdFisso?: string; incorporata?: boolean }) {
  if (orderIdFisso) {
    return (
      <GiornaleCorpo
        orderIdFisso={orderIdFisso}
        incorporata={incorporata}
        selectedOrderId={orderIdFisso}
        setSelectedOrderId={() => {}}
      />
    );
  }
  return <GiornaleSuTutteLeCommesse incorporata={incorporata} />;
}

function GiornaleSuTutteLeCommesse({ incorporata }: { incorporata?: boolean }) {
  const filtri = useFiltriUrl("giornale", { ordine: "" });
  return (
    <GiornaleCorpo
      incorporata={incorporata}
      selectedOrderId={filtri.valori.ordine}
      setSelectedOrderId={(valore) => filtri.imposta("ordine", valore)}
    />
  );
}

export default function GiornaleLavori() {
  return <GiornaleLavoriContenuto />;
}
