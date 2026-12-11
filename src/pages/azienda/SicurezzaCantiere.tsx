import {PulsanteProfiliRequisiti} from "@/components/sicurezza/ProfiliRequisitiDialog";
import { BriefingSicurezzaUfficio } from "@/components/sicurezza/BriefingSicurezzaUfficio";
import { readAllPages } from "@/lib/personale/readAllPages";
import { usePermissions } from "@/hooks/usePermissions";
import { useSicurezzaCantiereAuthorization } from "@/hooks/useSicurezzaCantiereAuthorization";
import {
  SafetyWorkflow,
  type SafetyTransition,
} from "@/components/sicurezza/SafetyWorkflow";
import {
  DUVRI_STAGES,
  VERBALI_STAGES,
  DURC_STAGES,
  SCADENZE_STAGES,
  faseNota,
  faseDurc,
  faseAdempimento,
} from "@/lib/sicurezza/workflow";
import { useMemo, useState } from "react";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Plus,
  FileDown,
  AlertTriangle,
  Loader2,
  HardHat,
  Users,
  ClipboardList,
  Building2,
  CalendarClock,
  Pencil,
  Trash2,
  UserCheck,
  FileText,
  HeartPulse,
  ShieldCheck,
} from "lucide-react";
import { RegistroEventiSicurezza } from "@/components/sicurezza/RegistroEventiSicurezza";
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
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { format } from "date-fns";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
// MP-CAN-001 Fase 3 — types/constants/helpers estratti
import type {
  OrderOption,
  PosDocument,
  DuvriDocument,
  VerbaleSicurezza,
  SubappaltatoreSicurezza,
  AdempimentoSicurezza,
  PrintableSafetyDoc,
} from "./SicurezzaCantiere/types";
import { PosElencoTab } from "@/components/sicurezza/PosElencoTab";
import { FigureSicurezzaTab } from "@/components/sicurezza/FigureSicurezzaTab";
import { corpoDuvriHtml } from "@/lib/sicurezza/duvriHtml";
import { SdsAziendali } from "@/components/sicurezza/SdsAziendali";
import { DocumentiSicurezza } from "@/components/sicurezza/DocumentiSicurezza";
import { Link, useSearchParams } from "react-router-dom";
import {
  getSupabaseErrorMessage,
  escapeHtml,
  readFunctionError,
  isPastDate,
} from "./SicurezzaCantiere/helpers";
import { NOME_TIPO_SICUREZZA } from "@/lib/sicurezza/scadenzeCommessa";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** «Nomina dei coordinatori», non «nomina coordinatori». */
const nomeTipoAdempimento = (tipo: string | null | undefined) =>
  (tipo && NOME_TIPO_SICUREZZA[tipo]) || tipo?.replace(/_/g, " ") || "";

const SCHEDE = [
  "pos",
  "documenti",
  "sds",
  "figure",
  "duvri",
  "verbali",
  "subappaltatori",
  "scadenzario",
  "eventi",
];

export default function SicurezzaCantiere() {
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const schedaAttiva = SCHEDE.includes(searchParams.get("tab") ?? "")
    ? searchParams.get("tab")!
    : "pos";
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();
  const canWrite =
    (permissions.canViewSicurezzaCantiere || permissions.isAdmin) &&
    !permissions.solaLettura;
  // Le azioni di Sicurezza Cantiere (20290914091000): verbali e documenti
  // «caricare», adempimenti «scadenze», DUVRI «POS/PSC». Senza regole esplicite
  // valgono quanto canWrite.
  const azioniSicurezza = useSicurezzaCantiereAuthorization();
  const canCarica = canWrite && azioniSicurezza.carica;
  const canScadenze = canWrite && azioniSicurezza.scadenze;
  const canPsc = canWrite && azioniSicurezza.psc;
  const queryClient = useQueryClient();
  const { isScopriPlan } = useSubscriptionLimits();

  const [duvriDialogOpen, setDuvriDialogOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [costiSicurezza, setCostiSicurezza] = useState("0");
  const [expandedDuvri, setExpandedDuvri] = useState<string | null>(null);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [printTitle, setPrintTitle] = useState("");

  // M3 — verbali, subappaltatori, scadenzario
  const [verbaleDialogOpen, setVerbaleDialogOpen] = useState(false);
  // Modifica ed eliminazione di verbali, subappaltatori e adempimenti: finora
  // le tre schede erano di SOLO inserimento. Un verbale con la data sbagliata,
  // un subappaltatore che non lavora più al cantiere o un adempimento inserito
  // due volte restavano lì per sempre.
  const [verbaleInModifica, setVerbaleInModifica] = useState<string | null>(
    null,
  );
  const [subappaltatoreInModifica, setSubappaltatoreInModifica] = useState<
    string | null
  >(null);
  const [adempimentoInModifica, setAdempimentoInModifica] = useState<
    string | null
  >(null);
  const [daCancellare, setDaCancellare] = useState<{
    tabella:
      | "verbali_sicurezza"
      | "subappaltatori_sicurezza"
      | "adempimenti_sicurezza";
    id: string;
    etichetta: string;
    descrizione: string;
  } | null>(null);
  const [verbaleForm, setVerbaleForm] = useState({
    order_id: "",
    data: format(new Date(), "yyyy-MM-dd"),
    tipo: "sopralluogo",
    esito: "",
    note: "",
    redatto_da: "",
  });
  const [subappaltatoreDialogOpen, setSubappaltatoreDialogOpen] =
    useState(false);
  const [subappaltatoreForm, setSubappaltatoreForm] = useState({
    order_id: "",
    ragione_sociale: "",
    tipo_lavori: "",
    responsabile: "",
    telefono: "",
    data_inizio: "",
    data_fine: "",
    durc_scadenza: "",
  });
  const [adempimentoDialogOpen, setAdempimentoDialogOpen] = useState(false);
  const [adempimentoForm, setAdempimentoForm] = useState({
    order_id: "",
    titolo: "",
    tipo: "corso_formazione",
    scadenza_data: "",
    note: "",
  });

  // Fetch orders for selector
  const { data: orders = [], isError: ordersError } = useQuery<OrderOption[]>({
    queryKey: ["orders-for-sicurezza", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      // 2026-05-27 (UX audit): .limit(50) → 500 — vedi nota in GiornaleLavori
      const { data, error } = await supabase
        .from("orders")
        .select("id, description, order_code")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw new Error(getSupabaseErrorMessage(error));
      return (data || []) as OrderOption[];
    },
    enabled: !!companyId,
  });

  // Fetch POS documents
  const { data: posDocs = [] } = useQuery<
    Pick<PosDocument, "id" | "status" | "order_id" | "created_at">[]
  >({
    // Sotto ["pos"]: è la chiave che le mutation di usePos invalidano (prima il
    // numero dei POS in alto restava vecchio dopo una creazione o eliminazione).
    queryKey: ["pos", "kpi", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const rows = await readAllPages((from,to)=>supabase
        .from("pos_documents")
        .select("id, status, order_id, created_at")
        .eq("company_id", companyId)
        .or("document_type.is.null,document_type.eq.pos")
        .is("superseded_by", null)
        .order("created_at", { ascending: false }).order("id").range(from,to));
      return rows as PosDocument[];
    },
    enabled: !!companyId,
  });

  // Fetch DUVRI documents
  const {
    data: duvriDocs = [],
    isLoading: duvriLoading,
    isError: duvriError,
  } = useQuery<DuvriDocument[]>({
    queryKey: ["duvri-documents", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("duvri_documents")
        .select("*, orders(description, order_code)")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(getSupabaseErrorMessage(error));
      return (data || []) as DuvriDocument[];
    },
    enabled: !!companyId,
  });

  // M3 queries
  const {
    data: verbali = [],
    isLoading: verbaliLoading,
    isError: verbaliError,
  } = useQuery<VerbaleSicurezza[]>({
    queryKey: ["verbali-sicurezza", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("verbali_sicurezza")
        .select("*, orders(description, order_code)")
        .eq("company_id", companyId)
        .order("data", { ascending: false });
      if (error) throw new Error(getSupabaseErrorMessage(error));
      return (data || []) as VerbaleSicurezza[];
    },
    enabled: !!companyId,
  });

  const {
    data: subappaltatori = [],
    isLoading: subappaltatoriLoading,
    isError: subappaltatoriError,
  } = useQuery<SubappaltatoreSicurezza[]>({
    queryKey: ["subappaltatori-sicurezza", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("subappaltatori_sicurezza")
        .select("*, orders(description, order_code)")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(getSupabaseErrorMessage(error));
      return (data || []) as SubappaltatoreSicurezza[];
    },
    enabled: !!companyId,
  });

  const {
    data: adempimenti = [],
    isLoading: adempimentiLoading,
    isError: adempimentiError,
  } = useQuery<AdempimentoSicurezza[]>({
    queryKey: ["adempimenti-sicurezza", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("adempimenti_sicurezza")
        .select("*, orders(description, order_code)")
        .eq("company_id", companyId)
        .order("scadenza_data", { ascending: true });
      if (error) throw new Error(getSupabaseErrorMessage(error));
      return (data || []) as AdempimentoSicurezza[];
    },
    enabled: !!companyId,
  });

  const safetyStats = useMemo(() => {
    const durcScaduti = subappaltatori.filter((s) =>
      isPastDate(s.durc_scadenza),
    ).length;
    const adempimentiScaduti = adempimenti.filter(
      (a) => a.stato !== "completato" && isPastDate(a.scadenza_data),
    ).length;
    const adempimentiDaFare = adempimenti.filter(
      (a) => a.stato !== "completato",
    ).length;

    return [
      {
        tab: "pos",
        label: "POS",
        value: posDocs.length,
        helper: t("{n} bozze", { n: posDocs.filter((d) => d.status === "bozza").length }),
        tone: "blue",
        icon: HardHat,
      },
      {
        tab: "duvri",
        label: "DUVRI",
        value: duvriDocs.length,
        helper: t("{n} bozze", { n: duvriDocs.filter((d) => d.status === "bozza").length }),
        tone: "indigo",
        icon: Users,
      },
      {
        tab: "subappaltatori",
        label: t("Subappaltatori"),
        value: subappaltatori.length,
        helper: durcScaduti
          ? t("{n} DURC scaduti", { n: durcScaduti })
          : t("{n} date DURC mancanti", { n: subappaltatori.filter((s) => !s.durc_scadenza).length }),
        tone: durcScaduti ? "red" : "green",
        icon: Building2,
      },
      {
        tab: "scadenzario",
        label: t("Scadenze aperte"),
        value: adempimentiDaFare,
        helper: adempimentiScaduti
          ? t("{n} scadute", { n: adempimentiScaduti })
          : t("Nessuna scaduta"),
        tone: adempimentiScaduti ? "red" : "amber",
        icon: CalendarClock,
      },
    ];
  }, [adempimenti, duvriDocs, posDocs, subappaltatori, t]);

  // M3 mutations
  const createVerbaleMutation = useMutation({
    mutationFn: async () => {
      if (!canCarica)
        throw new Error(
          t("Non hai il permesso di modificare la sicurezza cantiere"),
        );
      if (!companyId) throw new Error(t("Nessuna azienda selezionata"));
      if (!verbaleForm.esito)
        throw new Error(t("Seleziona l’esito del controllo prima di salvare il verbale"));
      if (!verbaleForm.note.trim() && !verbaleForm.redatto_da.trim())
        throw new Error(t("Inserisci almeno le note o il nome del redattore"));
      const campi = {
        order_id: verbaleForm.order_id || null,
        data: verbaleForm.data,
        tipo: verbaleForm.tipo,
        esito: verbaleForm.esito,
        note: verbaleForm.note.trim() || null,
        redatto_da: verbaleForm.redatto_da.trim() || null,
      };
      const { error } = verbaleInModifica
        ? await supabase
            .from("verbali_sicurezza")
            .update(campi)
            .eq("id", verbaleInModifica)
            .eq("company_id", companyId)
        : await supabase
            .from("verbali_sicurezza")
            .insert({ company_id: companyId, ...campi });
      if (error) throw new Error(getSupabaseErrorMessage(error));
    },
    onSuccess: () => {
      toast.success(verbaleInModifica ? t("Verbale corretto") : t("Verbale salvato"));
      queryClient.invalidateQueries({
        queryKey: ["verbali-sicurezza", companyId],
      });
      setVerbaleDialogOpen(false);
      setVerbaleInModifica(null);
      setVerbaleForm({
        order_id: "",
        data: format(new Date(), "yyyy-MM-dd"),
        tipo: "sopralluogo",
        esito: "",
        note: "",
        redatto_da: "",
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createSubappaltatoreM = useMutation({
    mutationFn: async () => {
      if (!canWrite)
        throw new Error(
          t("Non hai il permesso di modificare la sicurezza cantiere"),
        );
      if (!companyId) throw new Error(t("Nessuna azienda selezionata"));
      if (!subappaltatoreForm.ragione_sociale.trim())
        throw new Error(t("Ragione sociale obbligatoria"));
      const campi = {
        order_id: subappaltatoreForm.order_id || null,
        ragione_sociale: subappaltatoreForm.ragione_sociale.trim(),
        tipo_lavori: subappaltatoreForm.tipo_lavori || null,
        responsabile: subappaltatoreForm.responsabile || null,
        telefono: subappaltatoreForm.telefono || null,
        data_inizio: subappaltatoreForm.data_inizio || null,
        data_fine: subappaltatoreForm.data_fine || null,
        durc_scadenza: subappaltatoreForm.durc_scadenza || null,
      };
      const { error } = subappaltatoreInModifica
        ? await supabase
            .from("subappaltatori_sicurezza")
            .update(campi)
            .eq("id", subappaltatoreInModifica)
            .eq("company_id", companyId)
        : await supabase
            .from("subappaltatori_sicurezza")
            .insert({ company_id: companyId, ...campi });
      if (error) throw new Error(getSupabaseErrorMessage(error));
    },
    onSuccess: () => {
      toast.success(
        subappaltatoreInModifica
          ? t("Subappaltatore aggiornato")
          : t("Subappaltatore aggiunto"),
      );
      queryClient.invalidateQueries({
        queryKey: ["subappaltatori-sicurezza", companyId],
      });
      setSubappaltatoreDialogOpen(false);
      setSubappaltatoreInModifica(null);
      setSubappaltatoreForm({
        order_id: "",
        ragione_sociale: "",
        tipo_lavori: "",
        responsabile: "",
        telefono: "",
        data_inizio: "",
        data_fine: "",
        durc_scadenza: "",
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createAdempimentoM = useMutation({
    mutationFn: async () => {
      if (!canScadenze)
        throw new Error(
          t("Non hai il permesso di modificare la sicurezza cantiere"),
        );
      if (!companyId) throw new Error(t("Nessuna azienda selezionata"));
      if (!adempimentoForm.titolo.trim())
        throw new Error(t("Titolo obbligatorio"));
      const campi = {
        order_id: adempimentoForm.order_id || null,
        titolo: adempimentoForm.titolo.trim(),
        tipo: adempimentoForm.tipo,
        scadenza_data: adempimentoForm.scadenza_data || null,
        note: adempimentoForm.note || null,
      };
      // In modifica lo `stato` NON si tocca: è governato dal pulsante
      // Completa/Riapri, e riportarlo a "da_fare" qui riaprirebbe di nascosto
      // un adempimento già chiuso.
      const { error } = adempimentoInModifica
        ? await supabase
            .from("adempimenti_sicurezza")
            .update(campi)
            .eq("id", adempimentoInModifica)
            .eq("company_id", companyId)
        : await supabase
            .from("adempimenti_sicurezza")
            .insert({ company_id: companyId, ...campi, stato: "da_fare" });
      if (error) throw new Error(getSupabaseErrorMessage(error));
    },
    onSuccess: () => {
      toast.success(
        adempimentoInModifica
          ? t("Adempimento aggiornato")
          : t("Adempimento aggiunto"),
      );
      queryClient.invalidateQueries({
        queryKey: ["adempimenti-sicurezza", companyId],
      });
      setAdempimentoDialogOpen(false);
      setAdempimentoInModifica(null);
      setAdempimentoForm({
        order_id: "",
        titolo: "",
        tipo: "corso_formazione",
        scadenza_data: "",
        note: "",
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleAdempimentoStato = useMutation({
    mutationFn: async ({ id, stato }: { id: string; stato: string }) => {
      if (!canScadenze)
        throw new Error(
          t("Non hai il permesso di modificare la sicurezza cantiere"),
        );
      if (!companyId) throw new Error(t("Nessuna azienda selezionata"));
      const prima = adempimenti.find((a) => a.id === id);
      if (!prima || !["da_fare", "completato"].includes(stato))
        throw new Error(t("Passaggio non valido"));
      const { data, error } = await supabase
        .from("adempimenti_sicurezza")
        .update({ stato })
        .eq("id", id)
        .eq("company_id", companyId)
        .eq("stato", prima.stato)
        .select("id")
        .single();
      if (error || !data)
        throw new Error(
          t("Stato non aggiornato: la voce è cambiata o non hai i permessi. Aggiorna e riprova."),
        );
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["adempimenti-sicurezza", companyId],
      }),
    onError: (err: Error) => toast.error(err.message),
  });

  // Check subappaltatori per ordine selezionato
  const { data: hasSubappaltatori } = useQuery({
    queryKey: ["has-subappaltatori", selectedOrderId],
    queryFn: async () => {
      if (!companyId || !selectedOrderId) return false;
      // I subappaltatori della commessa sono quelli dell'elenco sicurezza: un
      // ordine d'acquisto a un fornitore di materiali non è un subappalto.
      const { count, error } = await supabase
        .from("subappaltatori_sicurezza")
        .select("*", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("order_id", selectedOrderId);
      if (error) throw new Error(getSupabaseErrorMessage(error));
      return (count || 0) > 0;
    },
    enabled: !!companyId && !!selectedOrderId,
  });

  // Generate DUVRI
  const generateDuvri = useMutation({
    mutationFn: async () => {
      if (!canPsc)
        throw new Error(
          t("Non hai il permesso di modificare la sicurezza cantiere"),
        );
      if (!companyId) throw new Error(t("Nessuna azienda selezionata"));
      if (!selectedOrderId)
        throw new Error(t("Seleziona una commessa prima di generare il DUVRI"));
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (!token)
        throw new Error(t("Sessione non valida. Accedi di nuovo e riprova."));
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/genera-duvri`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            order_id: selectedOrderId,
            company_id: companyId,
            costi_sicurezza: parseFloat(costiSicurezza) || 0,
          }),
        },
      );
      if (!res.ok) {
        throw new Error(
          await readFunctionError(res, t("Errore generazione DUVRI")),
        );
      }
      return res.json();
    },
    onSuccess: () => {
      toast.success(t("DUVRI generato con successo!"));
      queryClient.invalidateQueries({
        queryKey: ["duvri-documents", companyId],
      });
      setDuvriDialogOpen(false);
      setSelectedOrderId("");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  /**
   * Aprire "Nuovo" azzera sempre il modulo e la modalità modifica: senza,
   * dopo aver corretto un record il pulsante Nuovo lo ripresenterebbe già
   * compilato e ne creerebbe un duplicato.
   */
  const nuovoVerbale = () => {
    setVerbaleInModifica(null);
    setVerbaleForm({
      order_id: "",
      data: format(new Date(), "yyyy-MM-dd"),
      tipo: "sopralluogo",
      esito: "",
      note: "",
      redatto_da: "",
    });
    setVerbaleDialogOpen(true);
  };
  const nuovoSubappaltatore = () => {
    setSubappaltatoreInModifica(null);
    setSubappaltatoreForm({
      order_id: "",
      ragione_sociale: "",
      tipo_lavori: "",
      responsabile: "",
      telefono: "",
      data_inizio: "",
      data_fine: "",
      durc_scadenza: "",
    });
    setSubappaltatoreDialogOpen(true);
  };
  const nuovoAdempimento = () => {
    setAdempimentoInModifica(null);
    setAdempimentoForm({
      order_id: "",
      titolo: "",
      tipo: "corso_formazione",
      scadenza_data: "",
      note: "",
    });
    setAdempimentoDialogOpen(true);
  };

  /** Eliminazione di un verbale / subappaltatore / adempimento inserito per errore. */
  const eliminaRiga = useMutation({
    mutationFn: async (bersaglio: { tabella: string; id: string }) => {
      if (!(bersaglio.tabella === "verbali_sicurezza" ? canCarica : bersaglio.tabella === "adempimenti_sicurezza" ? canScadenze : canWrite))
        throw new Error(
          t("Non hai il permesso di modificare la sicurezza cantiere"),
        );
      if (!companyId) throw new Error(t("Nessuna azienda selezionata"));
      const { error } = await supabase
        .from(bersaglio.tabella as never)
        .delete()
        .eq("id", bersaglio.id)
        .eq("company_id", companyId);
      if (error) throw new Error(getSupabaseErrorMessage(error));
      return bersaglio.tabella;
    },
    onSuccess: (tabella) => {
      toast.success(t("Eliminato"));
      const chiavi: Record<string, string> = {
        verbali_sicurezza: "verbali-sicurezza",
        subappaltatori_sicurezza: "subappaltatori-sicurezza",
        adempimenti_sicurezza: "adempimenti-sicurezza",
      };
      queryClient.invalidateQueries({ queryKey: [chiavi[tabella], companyId] });
      setDaCancellare(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateDuvriStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      if (!canPsc)
        throw new Error(
          t("Non hai il permesso di modificare la sicurezza cantiere"),
        );
      if (!companyId) throw new Error(t("Nessuna azienda selezionata"));
      const prima = duvriDocs.find((d) => d.id === id);
      if (!prima || !["bozza", "firmato", "archiviato"].includes(status))
        throw new Error(t("Passaggio non valido"));
      const { data, error } = await supabase
        .from("duvri_documents")
        .update({ status })
        .eq("id", id)
        .eq("company_id", companyId)
        .eq("status", prima.status)
        .select("id")
        .single();
      if (error || !data)
        throw new Error(
          t("Stato non aggiornato: il documento è cambiato o non hai i permessi. Aggiorna e riprova."),
        );
    },
    onSuccess: () => {
      toast.success(t("Stato DUVRI aggiornato"));
      queryClient.invalidateQueries({
        queryKey: ["duvri-documents", companyId],
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const buildDocHtml = (doc: PrintableSafetyDoc, tipo: "POS" | "DUVRI") => {
    const order = orders.find((o) => o.id === doc.order_id);
    const orderLabel =
      order?.order_code || order?.description || doc.order_id || "";
    const safeOrderLabel = escapeHtml(orderLabel);
    const safeStatus = escapeHtml(doc.status || "—");
    const safeGeneratedDate = escapeHtml(
      doc.created_at
        ? new Date(doc.created_at).toLocaleDateString("it-IT")
        : "—",
    );
    return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(tipo)} — ${safeOrderLabel}</title>
  <style>
    @page { size: A4; margin: 15mm; }
    body { font-family: Arial, sans-serif; max-width: 800px; margin: 40px auto; color: #111; line-height: 1.6; }
    h1 { font-size: 1.5rem; border-bottom: 2px solid #333; padding-bottom: 8px; }
    .meta { display: flex; gap: 24px; flex-wrap: wrap; margin: 16px 0; font-size: 0.875rem; color: #555; }
    .meta span { display: flex; gap: 4px; }
    .content { white-space: pre-wrap; margin-top: 8px; }
    h2 { font-size: 1.05rem; margin-top: 24px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.8rem; margin-top: 8px; }
    th, td { border: 1px solid #bbb; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #f2f2f2; }
    table.firme td { height: 40px; width: 65%; }
    @media print { body { margin: 20px; } }
  </style>
</head>
<body>
  <h1>D.Lgs 81/08 — ${escapeHtml(tipo)}</h1>
  <div class="meta">
    <span><strong>Ordine:</strong> ${safeOrderLabel}</span>
    <span><strong>Stato:</strong> ${safeStatus}</span>
    <span><strong>Generato:</strong> ${safeGeneratedDate}</span>
  </div>
  ${corpoDuvriHtml(doc.generated_content)}
</body>
</html>`;
  };

  const dataBreve = (value?: string | null) =>
    value ? value.slice(0, 10).split("-").reverse().join("/") : "—";
  // tradotta = false per il titolo del documento stampato, che resta in italiano
  const commessa = (id?: string | null, tradotta = true) =>
    id
      ? (orders.find((o) => o.id === id)?.order_code ?? (tradotta ? t("Commessa") : "Commessa"))
      : tradotta ? t("Senza commessa") : "Senza commessa";
  const linkCommessa = (id?: string | null) =>
    id ? (
      <Link
        to={`/azienda/ordini/${id}`}
        className="text-xs text-primary hover:underline"
      >
        {commessa(id)}
      </Link>
    ) : (
      <span className="text-muted-foreground">—</span>
    );
  const modificaVerbale = (v: VerbaleSicurezza) => {
    if (!canCarica) return;
    setVerbaleInModifica(v.id);
    setVerbaleForm({
      order_id: v.order_id ?? "",
      data: v.data ?? format(new Date(), "yyyy-MM-dd"),
      tipo: v.tipo ?? "sopralluogo",
      esito: v.esito ?? "",
      note: v.note ?? "",
      redatto_da: v.redatto_da ?? "",
    });
    setVerbaleDialogOpen(true);
  };
  const modificaSub = (r: SubappaltatoreSicurezza) => {
    if (!canWrite) return;
    setSubappaltatoreInModifica(r.id);
    setSubappaltatoreForm({
      order_id: r.order_id ?? "",
      ragione_sociale: r.ragione_sociale ?? "",
      tipo_lavori: r.tipo_lavori ?? "",
      responsabile: r.responsabile ?? "",
      telefono: r.telefono ?? "",
      data_inizio: r.data_inizio ?? "",
      data_fine: r.data_fine ?? "",
      durc_scadenza: r.durc_scadenza ?? "",
    });
    setSubappaltatoreDialogOpen(true);
  };
  const modificaAdempimento = (a: AdempimentoSicurezza) => {
    if (!canScadenze) return;
    setAdempimentoInModifica(a.id);
    setAdempimentoForm({
      order_id: a.order_id ?? "",
      titolo: a.titolo ?? "",
      tipo: a.tipo ?? "corso_formazione",
      scadenza_data: a.scadenza_data ?? "",
      note: a.note ?? "",
    });
    setAdempimentoDialogOpen(true);
  };
  const transitionAdempimento = (
    a: AdempimentoSicurezza,
    target: string,
  ): SafetyTransition =>
    target === "completato"
      ? {
          title: t("Completa l’adempimento"),
          description: t("Confermi di aver completato «{titolo}»?", { titolo: String(a.titolo ?? "") }),
          label: t("Conferma completamento"),
          run: () =>
            toggleAdempimentoStato.mutateAsync({
              id: a.id,
              stato: "completato",
            }),
        }
      : target === "da_fare" && faseDurc(a.scadenza_data) !== "scaduto"
        ? {
            title: t("Riapri l’adempimento"),
            description:
              t("L’attività tornerà tra quelle da fare; la scadenza registrata resta invariata."),
            label: t("Riapri"),
            run: () =>
              toggleAdempimentoStato.mutateAsync({
                id: a.id,
                stato: "da_fare",
              }),
          }
        : {
            title: t("Verifica la scadenza"),
            description:
              t("La colonna Scaduti dipende dalla data registrata. Apri l’attività per controllare scadenza e dettagli, senza inventare un ritardo o un rinnovo."),
            run: () => modificaAdempimento(a),
          };
  const transitionDuvri = (
    d: DuvriDocument,
    target: string,
  ): SafetyTransition =>
    target === "altro"
      ? {
          title: t("Controlla il documento"),
          description: t("Apri il DUVRI per verificare il suo stato registrato."),
          run: () => setExpandedDuvri(d.id),
        }
      : {
          title:
            target === "firmato"
              ? t("Registra la firma già raccolta")
              : target === "archiviato"
                ? t("Archivia il DUVRI")
                : t("Riapri il DUVRI"),
          description:
            target === "firmato"
              ? t("Confermi che il documento sia già stato firmato? Questo passaggio registra lo stato, senza apporre una firma al documento.")
              : target === "archiviato"
                ? t("Il documento resterà consultabile nella colonna Archiviati.")
                : t("Il documento tornerà in bozza; controlla che i dati e la versione da usare siano corretti."),
          label: t("Conferma passaggio"),
          run: () =>
            updateDuvriStatus.mutateAsync({ id: d.id, status: target }),
        };
  const azioniDuvri = (d: DuvriDocument) => (
    <>
      <Button
        size="icon"
        variant="ghost"
        className="h-6 w-6"
        aria-label={t("Scarica PDF DUVRI")}
        title={t("Scarica PDF DUVRI")}
        onClick={() => {
          setPrintTitle(`DUVRI — ${commessa(d.order_id, false)}`);
          setPrintHtml(buildDocHtml(d, "DUVRI"));
        }}
      >
        <FileDown className="h-3.5 w-3.5" />
      </Button>
    </>
  );
  // Il «nuovo» di ogni scheda sta nella barra dei filtri, come «Nuovo POS» (25/11/2026).
  const bottoneNuovo = (etichetta: string, onClick: () => void, consentito = canWrite) => (
    <Button size="sm" disabled={!consentito} onClick={onClick} className={BOTTONE_NUOVO}>
      <Plus />
      {etichetta}
    </Button>
  );
  if (isScopriPlan) return <UpgradeScopriWall type="generic" inline />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><div>
        <h1 className="text-xl font-bold leading-tight tracking-tight">{t("Sicurezza cantiere")}</h1>
        <p className="sr-only">{t("Documenti, verifiche e scadenze collegati alle commesse.")}</p>
      </div>{companyId&&<PulsanteProfiliRequisiti companyId={companyId} className={BOTTONE_SECONDARIO}/>}</div>
      {/* Niente fascia gialla col testo normativo: era un avviso fisso, non
          un'azione, e ripeteva a ogni visita cosa sono POS e DUVRI. */}

      {/* Mobile: i due numeri che chiedono di fare qualcosa. */}
      <KpiMobili
        className="sm:hidden"
        voci={[
          {
            label: t("Scadenze aperte"),
            valore: String(
              adempimenti.filter((a) => a.stato !== "completato").length,
            ),
            tono: adempimenti.some(
              (a) => a.stato !== "completato" && isPastDate(a.scadenza_data),
            )
              ? "text-red-600"
              : undefined,
          },
          {
            label: t("DURC scaduti"),
            valore: String(
              subappaltatori.filter((s) => isPastDate(s.durc_scadenza)).length,
            ),
            tono: subappaltatori.some((s) => isPastDate(s.durc_scadenza))
              ? "text-red-600"
              : undefined,
          },
        ]}
      />

      {/* Riepilogo basso come nelle schede di Commesse (25/11/2026): prima quattro card da 82px. */}
      <div className="max-sm:hidden">
      <OperationalSummary compatto label={t("Riepilogo")} title={t("Documenti e scadenze")} icon={ShieldCheck}>
        {safetyStats.map((stat) => (
          <OperationalSummaryMetric
            key={stat.tab}
            label={stat.label}
            // La nota accanto alla cifra, non sotto: la fascia resta bassa come in DDT e Acquisti.
            value={<>{stat.value}<span className={cn("ml-2 text-[11px] font-normal leading-none tracking-normal", stat.tone === "red" ? "text-amber-300" : "text-blue-100/80")}>{stat.helper}</span></>}
            tone={stat.tone === "red" ? "red" : undefined}
            active={schedaAttiva === stat.tab}
            onClick={() =>
              setSearchParams(
                (p) => {
                  const n = new URLSearchParams(p);
                  n.set("tab", stat.tab);
                  return n;
                },
                { replace: true },
              )
            }
          />
        ))}
      </OperationalSummary>
      </div>

      {/* Tabs POS / DUVRI */}
      {/* Mobile: POS, verbali e scadenze (quel che serve in cantiere). Figure e
          DUVRI si preparano al computer; i subappaltatori hanno la loro pagina. */}
      {/* La scheda segue ?tab= (link dalla commessa: «Tutti i verbali e le scadenze»). */}
      <Tabs
        value={schedaAttiva}
        onValueChange={(v) =>
          setSearchParams(
            (p) => {
              const n = new URLSearchParams(p);
              n.set("tab", v);
              return n;
            },
            { replace: true },
          )
        }
      >
        {/* Da 640 le schede stanno a sinistra, larghe quanto servono: su tutta
            la riga restavano sei voci centrate in una fascia grigia. */}
        <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl border bg-white p-1 shadow-sm">
          <TabsTrigger value="pos" className="h-8 shrink-0 gap-1.5 px-3 text-[13px]">
            <HardHat className="h-3.5 w-3.5" /> POS
          </TabsTrigger>
          <TabsTrigger value="documenti" className="h-8 shrink-0 gap-1.5 px-3 text-[13px]">
            <FileText className="h-3.5 w-3.5" /> {t("Documenti")}
          </TabsTrigger>
          <TabsTrigger value="sds" className="h-8 shrink-0 gap-1.5 px-3 text-[13px]"><FileText className="h-3.5 w-3.5" /> {t("SDS prodotti")}</TabsTrigger>
          <TabsTrigger
            value="figure"
            className="h-8 shrink-0 gap-1.5 px-3 text-[13px] max-sm:hidden"
          >
            <UserCheck className="h-3.5 w-3.5" /> {t("Figure")}
          </TabsTrigger>
          <TabsTrigger value="duvri" className="h-8 shrink-0 gap-1.5 px-3 text-[13px] max-sm:hidden">
            <Users className="h-3.5 w-3.5" /> DUVRI
          </TabsTrigger>
          <TabsTrigger value="verbali" className="h-8 shrink-0 gap-1.5 px-3 text-[13px]">
            <ClipboardList className="h-3.5 w-3.5" /> {t("Verbali")}
          </TabsTrigger>
          <TabsTrigger
            value="subappaltatori"
            className="h-8 shrink-0 gap-1.5 px-3 text-[13px] max-sm:hidden"
          >
            <Building2 className="h-3.5 w-3.5" /> {t("Subappaltatori")}
          </TabsTrigger>
          <TabsTrigger value="scadenzario" className="h-8 shrink-0 gap-1.5 px-3 text-[13px]">
            <CalendarClock className="h-3.5 w-3.5" /> {t("Scadenze")}
          </TabsTrigger>
          {/* Infortuni e quasi-incidenti segnalati dagli operai (23/11/2026). */}
          <TabsTrigger value="eventi" className="h-8 shrink-0 gap-1.5 px-3 text-[13px]">
            <HeartPulse className="h-3.5 w-3.5" /> {t("Infortuni")}
          </TabsTrigger>
        </TabsList>

        {/* ───── DOCUMENTI: archivio di tutti i cantieri (PSC, notifica, PiMUS, DURC…) ───── */}
        <TabsContent value="documenti" className="mt-3">
          {companyId && (
            <DocumentiSicurezza
              companyId={companyId}
              sola={!canCarica}
              workflow
            />
          )}
        </TabsContent>

        <TabsContent value="sds" className="mt-3">{companyId && <SdsAziendali companyId={companyId} />}</TabsContent>

        {/* ───── POS TAB: modello ufficiale (DI 9/9/2014) ───── */}
        <TabsContent
          value="pos"
          className="space-y-4 mt-3 max-sm:space-y-2"
        >
          <PosElencoTab orders={orders} />
        </TabsContent>

        {/* ───── FIGURE DELLA SICUREZZA ───── */}
        <TabsContent
          value="figure"
          className="space-y-4 mt-3 max-sm:space-y-2"
        >
          <FigureSicurezzaTab />
        </TabsContent>

        {/* ───── DUVRI TAB ───── */}
        <TabsContent value="duvri" className="mt-3 space-y-3">
          {(duvriLoading || duvriError || ordersError) && <div className="flex justify-end">{bottoneNuovo(t("Genera DUVRI"), () => setDuvriDialogOpen(true), canPsc)}</div>}
          {duvriLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : duvriError || ordersError ? (
            <p role="alert">
              {t("Documenti DUVRI non disponibili. Aggiorna la pagina e riprova.")}
            </p>
          ) : (
            <SafetyWorkflow<DuvriDocument>
              toolbarAction={bottoneNuovo(t("Genera DUVRI"), () => setDuvriDialogOpen(true), canPsc)}
              namespace="duvri"
              onOpen={(d) => setExpandedDuvri(d.id)}
              label="DUVRI"
              items={duvriDocs}
              stages={DUVRI_STAGES}
              orders={orders}
              getOrderId={(d) => d.order_id}
              getTitle={(d) => `DUVRI · ${commessa(d.order_id)}`}
              getStage={(d) => faseNota(d.status, DUVRI_STAGES)}
              getSearch={(d) =>
                [
                  d.committente_nome,
                  d.orders?.description,
                  d.orders?.order_code,
                  d.status,
                ].join(" ")
              }
              canWrite={canPsc}
              onTransition={transitionDuvri}
              note={t("La firma va raccolta sul documento. Lo spostamento in Firmati ne registra soltanto l’avvenuta raccolta.")}
              renderActions={azioniDuvri}
              renderCard={(d) => (
                <>
                  <p className="text-xs text-muted-foreground">
                    {t("Committente:")} {d.committente_nome || t("da indicare")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {d.interferenze?.length ?? 0} {t("interferenze ·")}{" "}
                    {dataBreve(d.created_at)}
                  </p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">
                    {d.orders?.description}
                  </p>
                </>
              )}
              columns={[
                {
                  label: t("Documento"),
                  render: (d) => `DUVRI · ${d.id.slice(0, 8)}`,
                },
                { label: t("Commessa"), render: (d) => linkCommessa(d.order_id) },
                {
                  label: t("Cantiere"),
                  render: (d) => (
                    <span
                      className="block max-w-64 truncate"
                      title={d.orders?.description ?? undefined}
                    >
                      {d.orders?.description || "—"}
                    </span>
                  ),
                },
                {
                  label: t("Committente"),
                  render: (d) => d.committente_nome || "—",
                },
                {
                  label: t("Interferenze"),
                  render: (d) => d.interferenze?.length ?? 0,
                },
                {
                  label: t("Imprese"),
                  render: (d) => d.subappaltatori?.length ?? 0,
                },
                {
                  label: t("Costi sicurezza"),
                  render: (d) =>
                    d.costi_sicurezza == null
                      ? "—"
                      : Number(d.costi_sicurezza).toLocaleString(intlCampo(), {
                          style: "currency",
                          currency: "EUR",
                        }),
                },
                { label: t("Creazione"), render: (d) => dataBreve(d.created_at) },
              ]}
            />
          )}
          {duvriDocs
            .filter((d) => d.id === expandedDuvri)
            .map((doc) => (
              <Dialog
                key={doc.id}
                open={true}
                onOpenChange={(v) => {
                  if (!v) setExpandedDuvri(null);
                }}
              >
                <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>{t("DUVRI · {order_id}", { order_id: String(commessa(doc.order_id) ?? "") })}</DialogTitle>
                    <DialogDescription>
                      {doc.committente_nome || t("Dettagli del documento")} ·{" "}
                      {dataBreve(doc.created_at)}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-3 pt-2 border-t">
                    <p className="text-sm">
                      <strong>{t("Costi sicurezza:")} </strong>
                      {doc.costi_sicurezza == null
                        ? t("Non indicati")
                        : Number(doc.costi_sicurezza).toLocaleString(intlCampo(), {
                            style: "currency",
                            currency: "EUR",
                          })}
                    </p>
                    {doc.interferenze?.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold mb-1">
                          {t("Interferenze e misure")}
                        </p>
                        <div className="space-y-1">
                          {doc.interferenze.map((i, idx) => (
                            <div
                              key={idx}
                              className="text-xs p-2 rounded bg-muted/50 space-y-0.5"
                            >
                              <div className="font-medium">
                                ⚠️ {i.rischio || t("Interferenza da verificare")}
                              </div>
                              {i.livello_rischio && (
                                <div className="text-muted-foreground">{t("Livello: {livello_rischio}", { livello_rischio: String(i.livello_rischio ?? "") })}</div>
                              )}
                              <div className="text-muted-foreground">
                                ✅{" "}
                                {i.misura ||
                                  i.misura_prevenzione ||
                                  t("Misura da completare")}
                              </div>
                              {i.responsabile && (
                                <div className="text-muted-foreground">
                                  👷 {i.responsabile}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {doc.misure_prevenzione && (
                      <div>
                        <p className="text-xs font-semibold mb-1">
                          {t("Misure generali")}
                        </p>
                        <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                          {doc.misure_prevenzione}
                        </p>
                      </div>
                    )}
                    <EntityCustomFieldsSection
                      entityType="duvri_document"
                      entityId={doc.id}
                    />
                  </div>
                  <DialogFooter>
                    {azioniDuvri(doc)}
                    <Button
                      variant="outline"
                      onClick={() => setExpandedDuvri(null)}
                    >
                      {t("Chiudi")}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            ))}
        </TabsContent>

        {/* ───── VERBALI TAB ───── */}
        <TabsContent value="verbali" className="mt-3 space-y-3">
          {(verbaliLoading || verbaliError) && <div className="flex justify-end">{bottoneNuovo(t("Nuovo verbale"), nuovoVerbale, canCarica)}</div>}
          {verbaliLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : verbaliError ? (
            <p role="alert">
              {t("Verbali non disponibili. Aggiorna la pagina e riprova.")}
            </p>
          ) : (
            <SafetyWorkflow<VerbaleSicurezza>
              toolbarAction={bottoneNuovo(t("Nuovo verbale"), nuovoVerbale, canCarica)}
              namespace="verbali"
              label={t("Verbali")}
              items={verbali}
              stages={VERBALI_STAGES}
              orders={orders}
              getOrderId={(v) => v.order_id}
              getTitle={(v) => `${v.tipo} · ${dataBreve(v.data)}`}
              getStage={(v) => faseNota(v.esito, VERBALI_STAGES)}
              getSearch={(v) =>
                [
                  v.tipo,
                  v.esito,
                  v.note,
                  v.redatto_da,
                  v.orders?.description,
                  v.orders?.order_code,
                ].join(" ")
              }
              canWrite={canCarica}
              note={t("Le colonne rappresentano l’esito registrato del verbale. Per modificarlo, rivedi il verbale e salva l’esito effettivo.")}
              onTransition={(v) => ({
                title: t("Rivedi l’esito del verbale"),
                description:
                  t("Apri il verbale, verifica note e osservazioni e registra l’esito corretto. Il trascinamento non dichiara da solo la conformità del cantiere."),
                run: () => modificaVerbale(v),
              })}
              renderCard={(v) => (
                <>
                  <p className="text-xs text-muted-foreground">
                    {t("Redatto da:")} {v.redatto_da || t("non indicato")}
                  </p>
                  <p className="line-clamp-4 text-xs text-muted-foreground">
                    {v.note || t("Nessuna nota")}
                  </p>
                </>
              )}
              renderActions={
                canCarica
                  ? (v) => (
                      <>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          aria-label={t("Modifica verbale")}
                          title={t("Modifica verbale")}
                          onClick={() => modificaVerbale(v)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 text-destructive"
                          aria-label={t("Elimina verbale")}
                          onClick={() =>
                            setDaCancellare({
                              tabella: "verbali_sicurezza",
                              id: v.id,
                              etichetta: t("il verbale"),
                              descrizione: t("{tipo} del {data}", { tipo: v.tipo, data: dataBreve(v.data) }),
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )
                  : undefined
              }
              columns={[
                {
                  label: t("Tipo"),
                  render: (v) => <span className="capitalize">{v.tipo}</span>,
                },
                { label: t("Commessa"), render: (v) => linkCommessa(v.order_id) },
                { label: t("Data"), render: (v) => dataBreve(v.data) },
                { label: t("Redatto da"), render: (v) => v.redatto_da || "—" },
                {
                  label: t("Note"),
                  render: (v) => (
                    <span
                      className="block max-w-80 truncate"
                      title={v.note ?? undefined}
                    >
                      {v.note || "—"}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </TabsContent>

        {/* ───── SUBAPPALTATORI TAB ───── */}
        <TabsContent value="subappaltatori" className="mt-3 space-y-3">
          {(subappaltatoriLoading || subappaltatoriError) && <div className="flex justify-end">{bottoneNuovo(t("Aggiungi subappaltatore"), nuovoSubappaltatore)}</div>}
          {subappaltatoriLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : subappaltatoriError ? (
            <p role="alert">
              {t("Subappaltatori non disponibili. Aggiorna la pagina e riprova.")}
            </p>
          ) : (
            <SafetyWorkflow<SubappaltatoreSicurezza>
              toolbarAction={bottoneNuovo(t("Aggiungi subappaltatore"), nuovoSubappaltatore)}
              namespace="subappaltatori"
              defaultView="elenco"
              label={t("Subappaltatori")}
              items={subappaltatori}
              stages={DURC_STAGES}
              orders={orders}
              getOrderId={(r) => r.order_id}
              getTitle={(r) => r.ragione_sociale}
              getStage={(r) => faseDurc(r.durc_scadenza)}
              getSearch={(r) =>
                [
                  r.ragione_sociale,
                  r.tipo_lavori,
                  r.responsabile,
                  r.telefono,
                  r.orders?.description,
                  r.orders?.order_code,
                ].join(" ")
              }
              canWrite={canWrite}
              note={t("Le colonne derivano dalla data DURC registrata; non attestano la verifica del documento. Per un rinnovo aggiorna il documento e la sua data.")}
              onTransition={(r) => ({
                title: t("Aggiorna il DURC del subappaltatore"),
                description:
                  t("La fase dipende dalla scadenza registrata. Controlla il documento aggiornato e inserisci la data effettiva; trascinare la scheda non rinnova il DURC."),
                run: () => modificaSub(r),
              })}
              renderCard={(r) => (
                <>
                  <p className="text-xs text-muted-foreground">
                    {r.tipo_lavori || t("Lavori non indicati")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("Responsabile:")} {r.responsabile || t("da indicare")}
                  </p>
                  {r.telefono && (
                    <a
                      className="block text-xs text-primary"
                      href={`tel:${r.telefono}`}
                    >
                      {r.telefono}
                    </a>
                  )}
                  <p className="text-xs text-muted-foreground">{t("Scadenza DURC: {scadenza}", { scadenza: String(dataBreve(r.durc_scadenza) ?? "") })}</p>
                </>
              )}
              renderActions={
                canWrite
                  ? (r) => (
                      <>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          aria-label={t("Modifica subappaltatore")}
                          title={t("Modifica subappaltatore")}
                          onClick={() => modificaSub(r)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 text-destructive"
                          aria-label={t("Elimina subappaltatore")}
                          onClick={() =>
                            setDaCancellare({
                              tabella: "subappaltatori_sicurezza",
                              id: r.id,
                              etichetta: t("il subappaltatore"),
                              descrizione: r.ragione_sociale,
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )
                  : undefined
              }
              columns={[
                { label: t("Impresa"), render: (r) => r.ragione_sociale },
                { label: t("Commessa"), render: (r) => linkCommessa(r.order_id) },
                { label: t("Lavori"), render: (r) => r.tipo_lavori || "—" },
                { label: t("Responsabile"), render: (r) => r.responsabile || "—" },
                {
                  label: t("Telefono"),
                  render: (r) =>
                    r.telefono ? (
                      <a className="text-primary" href={`tel:${r.telefono}`}>
                        {r.telefono}
                      </a>
                    ) : (
                      "—"
                    ),
                },
                {
                  label: t("Scadenza DURC"),
                  render: (r) => dataBreve(r.durc_scadenza),
                },
                {
                  label: t("Inizio lavori"),
                  render: (r) => dataBreve(r.data_inizio),
                },
                { label: t("Fine lavori"), render: (r) => dataBreve(r.data_fine) },
              ]}
            />
          )}
        </TabsContent>

        {/* ───── SCADENZARIO TAB ───── */}
        <TabsContent value="scadenzario" className="mt-3 space-y-3">
          {(adempimentiLoading || adempimentiError) && <div className="flex justify-end">{bottoneNuovo(t("Aggiungi adempimento"), nuovoAdempimento, canScadenze)}</div>}
          {adempimentiLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : adempimentiError ? (
            <p role="alert">
              {t("Scadenzario non disponibile. Aggiorna la pagina e riprova.")}
            </p>
          ) : (
            <SafetyWorkflow<AdempimentoSicurezza>
              toolbarAction={bottoneNuovo(t("Aggiungi adempimento"), nuovoAdempimento, canScadenze)}
              namespace="scadenze"
              defaultView="elenco"
              label={t("Adempimenti")}
              items={[...adempimenti].sort(
                (a, b) =>
                  Number(a.stato === "completato") -
                    Number(b.stato === "completato") ||
                  (a.scadenza_data || "9999").localeCompare(
                    b.scadenza_data || "9999",
                  ),
              )}
              stages={SCADENZE_STAGES}
              orders={orders}
              getOrderId={(a) => a.order_id}
              getTitle={(a) => a.titolo}
              getStage={faseAdempimento}
              getSearch={(a) =>
                [a.titolo, a.tipo, a.note, commessa(a.order_id)].join(" ")
              }
              canWrite={canScadenze}
              onTransition={transitionAdempimento}
              note={t("Sposta in Completati per registrare un’attività svolta. La colonna Scaduti dipende dalla data; per ripianificare modifica la scadenza.")}
              renderCard={(a) => (
                <>
                  <p className="text-xs capitalize text-muted-foreground">
                    {nomeTipoAdempimento(a.tipo)}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("Scadenza: {data}", { data: String(dataBreve(a.scadenza_data) ?? "") })}</p>
                  <p className="line-clamp-3 text-xs text-muted-foreground">
                    {a.note}
                  </p>
                </>
              )}
              renderActions={
                canScadenze
                  ? (a) => (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          disabled={toggleAdempimentoStato.isPending}
                          onClick={() =>
                            toggleAdempimentoStato.mutate({
                              id: a.id,
                              stato:
                                a.stato === "completato"
                                  ? "da_fare"
                                  : "completato",
                            })
                          }
                        >
                          {a.stato === "completato" ? t("Riapri") : t("Completa")}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          aria-label={t("Modifica adempimento")}
                          onClick={() => modificaAdempimento(a)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 text-destructive"
                          aria-label={t("Elimina adempimento")}
                          onClick={() =>
                            setDaCancellare({
                              tabella: "adempimenti_sicurezza",
                              id: a.id,
                              etichetta: t("l’adempimento"),
                              descrizione: a.titolo,
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )
                  : undefined
              }
              columns={[
                { label: t("Attività"), render: (a) => a.titolo },
                { label: t("Commessa"), render: (a) => linkCommessa(a.order_id) },
                {
                  label: t("Tipo"),
                  render: (a) => (
                    <span className="capitalize">
                      {nomeTipoAdempimento(a.tipo) || "—"}
                    </span>
                  ),
                },
                {
                  label: t("Scadenza"),
                  render: (a) => dataBreve(a.scadenza_data),
                },
                {
                  label: t("Note"),
                  render: (a) => (
                    <span
                      className="block max-w-80 truncate"
                      title={a.note ?? undefined}
                    >
                      {a.note || "—"}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </TabsContent>

        <TabsContent value="eventi" className="mt-3">
          {companyId && <RegistroEventiSicurezza companyId={companyId} puoScrivere={canWrite} />}
          {/* Formazione breve del mattino e ingressi controllati dall'app (piano campo completo 2.4 e 2.5). */}
          {companyId && <BriefingSicurezzaUfficio companyId={companyId} />}
        </TabsContent>
      </Tabs>

      {/* ───── Dialog Genera POS ───── */}
      {/* ───── Dialog Genera DUVRI ───── */}
      <Dialog open={duvriDialogOpen} onOpenChange={setDuvriDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              {t("Genera DUVRI con AI")}
            </DialogTitle>
            <DialogDescription className="max-sm:sr-only">
              {t("Seleziona la commessa, verifica i subappaltatori e genera il documento DUVRI.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="duvri-commessa">{t("Ordine / Cantiere")}</Label>
              <Select
                value={selectedOrderId || undefined}
                onValueChange={setSelectedOrderId}
              >
                <SelectTrigger id="duvri-commessa">
                  <SelectValue placeholder={t("Seleziona ordine")} />
                </SelectTrigger>
                <SelectContent>
                  {orders.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.order_code ? `#${o.order_code} — ` : ""}
                      {o.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {selectedOrderId && hasSubappaltatori === false && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-700">
                  {t("Nessun subappaltatore registrato per questo ordine. Il DUVRI è richiesto quando ci sono subappaltatori. Puoi comunque generarlo come documento preventivo.")}
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="duvri-costi">{t("Costi sicurezza stimati (€)")}</Label>
              <Input
                id="duvri-costi"
                type="number"
                inputMode="decimal"
                placeholder="0"
                value={costiSicurezza}
                onChange={(e) => setCostiSicurezza(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDuvriDialogOpen(false)}
            >
              {t("Annulla")}
            </Button>
            <Button
              onClick={() => generateDuvri.mutate()}
              disabled={
                !canPsc || !selectedOrderId || generateDuvri.isPending
              }
            >
              {generateDuvri.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> {t("Generazione in corso...")}
                </>
              ) : (
                <>
                  <Users className="h-4 w-4 mr-2" /> {t("Genera con AI")}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ───── Dialog Nuovo Verbale ───── */}
      <Dialog
        open={verbaleDialogOpen}
        onOpenChange={(v) => {
          setVerbaleDialogOpen(v);
          if (!v) setVerbaleInModifica(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5" />
              {verbaleInModifica ? t("Correggi il verbale") : t("Nuovo Verbale")}
            </DialogTitle>
            <DialogDescription className="max-sm:sr-only">
              {t("Registra un sopralluogo, una riunione o un'ispezione di sicurezza.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label htmlFor="verbale-commessa">{t("Cantiere (opzionale)")}</Label>
              <Select
                value={verbaleForm.order_id || "__none__"}
                onValueChange={(v) =>
                  setVerbaleForm((p) => ({
                    ...p,
                    order_id: v === "__none__" ? "" : v,
                  }))
                }
              >
                <SelectTrigger id="verbale-commessa">
                  <SelectValue placeholder={t("Tutti i cantieri")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t("Nessun cantiere")}</SelectItem>
                  {orders.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="verbale-data">{t("Data")}</Label>
                <Input id="verbale-data"
                  type="date"
                  value={verbaleForm.data}
                  onChange={(e) =>
                    setVerbaleForm((p) => ({ ...p, data: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="verbale-tipo">{t("Tipo")}</Label>
                <Select
                  value={verbaleForm.tipo}
                  onValueChange={(v) =>
                    setVerbaleForm((p) => ({ ...p, tipo: v }))
                  }
                >
                  <SelectTrigger id="verbale-tipo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sopralluogo">{t("Sopralluogo")}</SelectItem>
                    <SelectItem value="riunione">{t("Riunione")}</SelectItem>
                    <SelectItem value="ispezione">{t("Ispezione")}</SelectItem>
                    <SelectItem value="altro">{t("Altro")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="verbale-esito">{t("Esito")}</Label>
              <Select
                value={verbaleForm.esito}
                onValueChange={(v) =>
                  setVerbaleForm((p) => ({ ...p, esito: v }))
                }
              >
                <SelectTrigger id="verbale-esito">
                  <SelectValue placeholder={t("Seleziona l’esito del controllo")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="conforme">{t("Conforme")}</SelectItem>
                  <SelectItem value="parzialmente_conforme">
                    {t("Parzialmente conforme")}
                  </SelectItem>
                  <SelectItem value="non_conforme">{t("Non conforme")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="verbale-autore">{t("Redatto da")}</Label>
              <Input id="verbale-autore"
                value={verbaleForm.redatto_da}
                onChange={(e) =>
                  setVerbaleForm((p) => ({ ...p, redatto_da: e.target.value }))
                }
                placeholder={t("Nome e cognome")}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="verbale-note">{t("Note")}</Label>
              <textarea id="verbale-note"
                className="w-full border rounded-md p-2 text-sm resize-none min-h-[80px]"
                value={verbaleForm.note}
                onChange={(e) =>
                  setVerbaleForm((p) => ({ ...p, note: e.target.value }))
                }
                placeholder={t("Osservazioni, prescrizioni...")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setVerbaleDialogOpen(false);
                setVerbaleInModifica(null);
              }}
            >
              {t("Annulla")}
            </Button>
            <Button
              onClick={() => createVerbaleMutation.mutate()}
              disabled={!canCarica || createVerbaleMutation.isPending || !verbaleForm.esito}
            >
              {createVerbaleMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : verbaleInModifica ? (
                t("Salva correzioni")
              ) : (
                t("Salva verbale")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ───── Dialog Nuovo Subappaltatore ───── */}
      <Dialog
        open={subappaltatoreDialogOpen}
        onOpenChange={(v) => {
          setSubappaltatoreDialogOpen(v);
          if (!v) setSubappaltatoreInModifica(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              {subappaltatoreInModifica
                ? t("Modifica subappaltatore")
                : t("Nuovo Subappaltatore")}
            </DialogTitle>
            <DialogDescription className="max-sm:sr-only">
              {t("Collega un subappaltatore alla sicurezza di cantiere e monitora la scadenza DURC.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label htmlFor="sub-sicurezza-ragione">{t("Ragione Sociale *")}</Label>
              <Input id="sub-sicurezza-ragione"
                value={subappaltatoreForm.ragione_sociale}
                onChange={(e) =>
                  setSubappaltatoreForm((p) => ({
                    ...p,
                    ragione_sociale: e.target.value,
                  }))
                }
                placeholder={t("es. Impianti Rossi Srl")}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sub-sicurezza-commessa">{t("Cantiere (opzionale)")}</Label>
              <Select
                value={subappaltatoreForm.order_id || "__none__"}
                onValueChange={(v) =>
                  setSubappaltatoreForm((p) => ({
                    ...p,
                    order_id: v === "__none__" ? "" : v,
                  }))
                }
              >
                <SelectTrigger id="sub-sicurezza-commessa">
                  <SelectValue placeholder={t("Tutti i cantieri")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t("Nessun cantiere")}</SelectItem>
                  {orders.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sub-sicurezza-lavori">{t("Tipo lavori")}</Label>
                <Input id="sub-sicurezza-lavori"
                  value={subappaltatoreForm.tipo_lavori}
                  onChange={(e) =>
                    setSubappaltatoreForm((p) => ({
                      ...p,
                      tipo_lavori: e.target.value,
                    }))
                  }
                  placeholder={t("es. Impianti elettrici")}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sub-sicurezza-responsabile">{t("Responsabile")}</Label>
                <Input id="sub-sicurezza-responsabile"
                  value={subappaltatoreForm.responsabile}
                  onChange={(e) =>
                    setSubappaltatoreForm((p) => ({
                      ...p,
                      responsabile: e.target.value,
                    }))
                  }
                  placeholder={t("Nome referente")}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sub-sicurezza-inizio">{t("Data inizio")}</Label>
                <Input id="sub-sicurezza-inizio"
                  type="date"
                  value={subappaltatoreForm.data_inizio}
                  onChange={(e) =>
                    setSubappaltatoreForm((p) => ({
                      ...p,
                      data_inizio: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sub-sicurezza-fine">{t("Data fine")}</Label>
                <Input id="sub-sicurezza-fine"
                  type="date"
                  value={subappaltatoreForm.data_fine}
                  onChange={(e) =>
                    setSubappaltatoreForm((p) => ({
                      ...p,
                      data_fine: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sub-sicurezza-durc">{t("Scadenza DURC")}</Label>
              <Input id="sub-sicurezza-durc"
                type="date"
                value={subappaltatoreForm.durc_scadenza}
                onChange={(e) =>
                  setSubappaltatoreForm((p) => ({
                    ...p,
                    durc_scadenza: e.target.value,
                  }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setSubappaltatoreDialogOpen(false);
                setSubappaltatoreInModifica(null);
              }}
            >
              {t("Annulla")}
            </Button>
            <Button
              onClick={() => createSubappaltatoreM.mutate()}
              disabled={!canWrite || createSubappaltatoreM.isPending}
            >
              {createSubappaltatoreM.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : subappaltatoreInModifica ? (
                t("Salva modifiche")
              ) : (
                t("Aggiungi")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ───── Dialog Nuovo Adempimento ───── */}
      <Dialog
        open={adempimentoDialogOpen}
        onOpenChange={(v) => {
          setAdempimentoDialogOpen(v);
          if (!v) setAdempimentoInModifica(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5" />
              {adempimentoInModifica
                ? t("Modifica adempimento")
                : t("Nuovo Adempimento")}
            </DialogTitle>
            <DialogDescription className="max-sm:sr-only">
              {t("Inserisci una scadenza obbligatoria per formazione, certificati o controlli.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {/* La commessa: prima order_id restava sempre vuoto e la scadenza non
                si vedeva nel cantiere a cui si riferisce. */}
            <div className="space-y-1">
              <Label htmlFor="adempimento-commessa">{t("Commessa")}</Label>
              <Select
                value={adempimentoForm.order_id || "nessuna"}
                onValueChange={(v) =>
                  setAdempimentoForm((p) => ({
                    ...p,
                    order_id: v === "nessuna" ? "" : v,
                  }))
                }
              >
                <SelectTrigger id="adempimento-commessa">
                  <SelectValue placeholder={t("Tutta l'azienda")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nessuna">{t("Tutta l'azienda")}</SelectItem>
                  {orders.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.order_code ? `${o.order_code} · ` : ""}
                      {o.description ?? ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="adempimento-titolo">{t("Titolo *")}</Label>
              <Input id="adempimento-titolo"
                value={adempimentoForm.titolo}
                onChange={(e) =>
                  setAdempimentoForm((p) => ({ ...p, titolo: e.target.value }))
                }
                placeholder={t("es. Corso di aggiornamento sicurezza")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="adempimento-tipo">{t("Tipo")}</Label>
                <Select
                  value={adempimentoForm.tipo}
                  onValueChange={(v) =>
                    setAdempimentoForm((p) => ({ ...p, tipo: v }))
                  }
                >
                  <SelectTrigger id="adempimento-tipo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="corso_formazione">
                      {t("Corso formazione")}
                    </SelectItem>
                    <SelectItem value="visita_medica">{t("Visita medica")}</SelectItem>
                    <SelectItem value="manutenzione_dpi">
                      {t("Manutenzione DPI")}
                    </SelectItem>
                    <SelectItem value="rinnovo_certificato">
                      {t("Rinnovo certificato")}
                    </SelectItem>
                    <SelectItem value="altro">{t("Altro")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="adempimento-scadenza">{t("Scadenza")}</Label>
                <Input id="adempimento-scadenza"
                  type="date"
                  value={adempimentoForm.scadenza_data}
                  onChange={(e) =>
                    setAdempimentoForm((p) => ({
                      ...p,
                      scadenza_data: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="adempimento-note">{t("Note")}</Label>
              <Input id="adempimento-note"
                value={adempimentoForm.note}
                onChange={(e) =>
                  setAdempimentoForm((p) => ({ ...p, note: e.target.value }))
                }
                placeholder={t("Opzionale")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAdempimentoDialogOpen(false);
                setAdempimentoInModifica(null);
              }}
            >
              {t("Annulla")}
            </Button>
            <Button
              onClick={() => createAdempimentoM.mutate()}
              disabled={!canScadenze || createAdempimentoM.isPending}
            >
              {createAdempimentoM.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : adempimentoInModifica ? (
                t("Salva modifiche")
              ) : (
                t("Aggiungi")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Eliminazione di un verbale / subappaltatore / adempimento */}
      <AlertDialog
        open={!!daCancellare}
        onOpenChange={(v) => {
          if (!v) setDaCancellare(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare {nome}?", { nome: String(daCancellare?.etichetta ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {daCancellare?.descrizione
                ? `"${daCancellare.descrizione}" `
                : ""}
              {t("verrà rimosso definitivamente. Se è un documento che hai già consegnato o citato altrove, meglio correggerlo che cancellarlo.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={eliminaRiga.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (daCancellare) eliminaRiga.mutate(daCancellare);
              }}
            >
              {eliminaRiga.isPending ? t("Eliminazione...") : t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Riapertura di un documento chiuso per errore */}

      {printHtml && (
        <PrintPreviewModal
          htmlContent={printHtml}
          fileName={printTitle}
          title={printTitle}
          open={!!printHtml}
          onOpenChange={(open) => {
            if (!open) setPrintHtml(null);
          }}
        />
      )}
    </div>
  );
}
