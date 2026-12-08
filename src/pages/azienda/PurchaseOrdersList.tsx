import { compileDocumentSearch, prepareDocumentSearchFields } from "@/lib/search/documentTextSearch";
import { purchaseOrderSearchFields, rfqSearchFields } from "@/lib/acquisti/documentSearchFields";
import { PurchasingSearchError, usePurchaseOrderSearchContents, useSupplierRfqSearchContents } from "@/hooks/usePurchasingSearchContents";
import { TestataScheda, BOTTONE_SECONDARIO, RICERCA_BARRA, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { createPortal } from "react-dom";
import { useSlotAzioniSezione } from "@/hooks/useSlotAzioniSezione";
import { OperationalDateRange } from "@/components/orders/OperationalDateRange";
import { useOperationalDeletion } from "@/hooks/useOperationalDeletion";
import { OperationalExtraFilters } from "@/components/orders/OperationalExtraFilters";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { FornitoreCombobox } from "@/components/orders/FornitoreCombobox";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import {
  useOperationalArchive,
  inOperationalScope,
} from "@/hooks/useOperationalArchive";
import {
  filtraFontiPipeline,
  type FontePipelineAcquisti,
} from "@/lib/acquisti/pipelineAcquisti";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalArchive } from "@/components/orders/OperationalArchive";
import { OperationalTable } from "@/components/orders/OperationalTable";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { usePipelineTransition } from "@/hooks/usePipelineTransition";
import { Fragment, useState, useMemo, useCallback } from "react";
import {
  ODA_STATUS_LABELS as STATUS_LABELS,
  ODA_STATUS_CHIP_VARIANT as STATUS_CHIP_VARIANT,
} from "@/lib/odaStatus";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NuovoOdaCommessaDialog } from "@/components/orders/NuovoOdaCommessaDialog";
import { CampoNumeroNuovoOda } from "@/components/orders/CampoNumeroNuovoOda";
import { messaggioErroreNumeroOda, numeroManualeOda } from "@/lib/acquisti/numerazioneOda";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ShoppingCart,
  Plus,
  Search,
  Truck,
  ShieldCheck,
  FileText,
  ChevronDown,
  FileSpreadsheet,
  X,
  Calendar as CalendarIcon,
  Package,
  Wallet,
  Link2,
  ArrowRight,
  AlertTriangle,
  Send,
  Check,
  CalendarClock,
} from "lucide-react";
import {
  usePurchaseOrders,
  type PurchaseOrder,
} from "@/hooks/usePurchaseOrders";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { useOperationalSuppliers } from "@/hooks/useOperationalSuppliers";
import { formatCurrency } from "@/lib/formatters";
import { exportToCSV, exportToXLSX } from "@/lib/csvExport";
import { useToast } from "@/hooks/use-toast";
import { toast as sonnerToast } from "sonner";
import { cn } from "@/lib/utils";
import {
  ODA_ORIGINI,
  ODA_ORIGINE_INFO,
  type OdaOrigine,
} from "@/lib/odaOrigine";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useUfficioAcquistiAuthorization } from "@/hooks/useUfficioAcquistiAuthorization";
import { letturaSenzaPrezzi } from "@/lib/acquisti/letturaSenzaPrezzi";
import { useSupplierRfqs } from "@/hooks/useSupplierRfqs";
import { useAcquistiDaOrdinare } from "@/hooks/useAcquistiDaOrdinare";
import {
  costruisciPipeline,
  filtraOda,
  giorniRitardoOda,
  leggiFiltriAcquisti,
  scriviFiltroAcquisti,
} from "@/lib/acquisti/pipelineAcquisti";
import { OperationalViewSwitch } from "@/components/orders/OperationalViewSwitch";
import { useIsMobile } from "@/hooks/use-mobile";
import { PipelineAcquisti } from "@/components/acquisti/PipelineAcquisti";
import {
  QuoteChip,
  QuotePrimaryButton,
  type HubTab,
} from "@/components/marketing/preventivi/ui/builderUI";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const VERIFICATION_BADGES: Record<
  string,
  { label: string; className: string }
> = {
  match: {
    label: "Verificato",
    className:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
  },
  partial_match: {
    label: "Discrepanze",
    className:
      "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
  },
  mismatch: {
    label: "Non conforme",
    className: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400",
  },
};

/**
 * Importo senza centesimi per le card KPI: a sei cifre "365.225,30 €" veniva
 * troncato in "365...." e il numero spariva del tutto. Sui totali di sintesi
 * i centesimi non servono a nessuno.
 */
function euroCompatto(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  // Sopra i centomila la forma per esteso non entra nella card (misurato:
  // servono 102px, ce ne sono 82) e veniva troncata a meta'. Meglio un numero
  // arrotondato ma leggibile che uno preciso e invisibile: il dettaglio
  // esatto e' comunque nella colonna Totale della tabella.
  return new Intl.NumberFormat(intlCampo(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
    ...(Math.abs(v) >= 100_000 ? { notation: "compact" as const } : {}),
  }).format(v);
}

/** Giorni di ritardo di un ordine ad oggi (regola in lib/acquisti/pipelineAcquisti). */
function giorniDiRitardo(o: {
  status: string;
  expected_delivery_date: string | null;
}): number | null {
  return giorniRitardoOda(o, new Date().toLocaleDateString("en-CA"));
}

/**
 * Quanto è arrivato di un ordine, riga per riga: «2/3» vuol dire due righe
 * complete su tre. Senza righe non c'è niente da contare.
 */
function avanzamento(
  o: PurchaseOrder,
): { righe: number; complete: number; iniziate: number } | null {
  const righe = (o.purchase_order_items ?? []).filter(
    (r) => Number(r.quantity ?? 0) > 0,
  );
  if (righe.length === 0) return null;
  return {
    righe: righe.length,
    complete: righe.filter(
      (r) => Number(r.quantity_received ?? 0) >= Number(r.quantity ?? 0),
    ).length,
    iniziate: righe.filter((r) => Number(r.quantity_received ?? 0) > 0).length,
  };
}

/**
 * Il valore arrivato di un ordine: tutto se è «ricevuto», altrimenti la quota
 * delle righe già arrivate (quantità ricevuta × prezzo). Prima contava solo gli
 * ordini «ricevuto»: una commessa con ordini parziali al 90% diceva 0%.
 */
function valoreArrivato(o: PurchaseOrder): number {
  const totale = Number(o.total ?? 0);
  if (o.status === "ricevuto") return totale;
  const righe = o.purchase_order_items ?? [];
  let ordinato = 0;
  let arrivato = 0;
  for (const r of righe) {
    const q = Number(r.quantity ?? 0);
    const p = Number(r.unit_price ?? 0);
    ordinato += q * p;
    arrivato += Math.min(Number(r.quantity_received ?? 0), q) * p;
  }
  return ordinato > 0 ? totale * (arrivato / ordinato) : 0;
}

const numeroDdt = (o: PurchaseOrder) => o.ddt_ricezione?.[0]?.count ?? 0;

/** Gli stati che pesano come impegno di spesa: mandati al fornitore, non annullati. */
const impegnato = (o: PurchaseOrder) =>
  !["bozza", "annullato"].includes(o.status);

function Arrivato({ o }: { o: PurchaseOrder }) {
  const t = useT();
  const a = avanzamento(o);
  const ddt = numeroDdt(o);
  if (o.status === "bozza" || o.status === "annullato")
    return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex items-center gap-2">
      {a ? (
        <span
          className="inline-flex items-center gap-1.5"
          title={t("{complete} righe arrivate su {righe}", { complete: String(a.complete ?? ""), righe: String(a.righe ?? "") })}
        >
          <span className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-200">
            <span
              className={cn(
                "block h-full rounded-full",
                a.complete === a.righe ? "bg-emerald-500" : "bg-amber-500",
              )}
              style={{
                width: `${Math.round(((a.complete + (a.iniziate - a.complete) * 0.5) / a.righe) * 100)}%`,
              }}
            />
          </span>
          <span className="text-xs tabular-nums text-slate-600">
            {a.complete}/{a.righe}
          </span>
        </span>
      ) : (
        <span
          className="text-xs text-muted-foreground"
          title={t("Ordine senza righe: non c'è niente da contare")}
        >
          {t("senza righe")}
        </span>
      )}
      {ddt > 0 && (
        <span
          className="text-[11px] text-muted-foreground"
          title={ddt === 1 ? t("{n} bolla registrata", { n: 1 }) : t("{n} bolle registrate", { n: ddt })}
        >
          · {ddt} DDT
        </span>
      )}
    </div>
  );
}

function CommessaCella({ o }: { o: PurchaseOrder }) {
  const t = useT();
  if (!o.order_id || !o.orders?.order_code)
    return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Link
        to={`/azienda/ordini/${o.order_id}`}
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
      >
        <Link2 className="h-3 w-3" />
        {o.orders.order_code}
      </Link>
      {/* il costo di un ordine su una commessa cestinata non finisce in nessun margine visibile */}
      {o.orders.deleted_at && (
        <span
          className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700"
          title={t("La commessa è nel cestino")}
        >
          {t("nel cestino")}
        </span>
      )}
    </span>
  );
}

function VerificationBadge({ result }: { result: string | null | undefined }) {
  const t = useT();
  if (!result) return null;
  const cfg = VERIFICATION_BADGES[result];
  if (!cfg) return null;
  return (
    <Badge className={`text-xs border-0 gap-1 ${cfg.className}`}>
      <ShieldCheck className="h-3 w-3" />
      {t(cfg.label)}
    </Badge>
  );
}

export default function PurchaseOrdersList() {
  const tTesto = useT();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { orders, isLoading, isError, create } = usePurchaseOrders();
  const { suppliers, isLoading: suppliersLoading, isError: suppliersError, refetch: refetchSuppliers } = useOperationalSuppliers();
  const { effectiveCompany } = useAuth();
  const perm = usePermissions();
  const { rfqs, contatori, isLoading: rfqInCaricamento } = useSupplierRfqs();
  const materialiQuery = useAcquistiDaOrdinare(effectiveCompany?.id);
  const materiali = useMemo(
    () => materialiQuery.data ?? [],
    [materialiQuery.data],
  );
  const puoAgire =
    !perm.solaLettura &&
    (perm.canManagePurchasing || perm.canEditOrders || perm.isAdmin);
  const acquisti = useUfficioAcquistiAuthorization();
  const puoCreareOda = puoAgire && acquisti.crea;
  const vedeCosti = (perm.canViewCosts || perm.isAdmin) && !letturaSenzaPrezzi();
  const odaMovement = usePipelineTransition({ kind: "oda", enabled: puoAgire });
  const rfqMovement = usePipelineTransition({ kind: "rfq", enabled: puoAgire });
  const movePurchaseDocument = (key: string, target: string) => {
    const [kind, id] = key.split(":");
    if (kind === "oda") {
      const o = orders.find((o) => o.id === id);
      if (!o) return;
      odaMovement.request(
        {
          id: o.id,
          label: o.oda_number,
          status: o.status,
          stage:
            o.status === "bozza"
              ? "da_ordinare"
              : o.status === "ricevuto"
                ? "consegnato"
                : o.status === "parziale"
                  ? "in_consegna"
                  : "ordinato",
          href: `/azienda/ordini-acquisto/${o.id}`,
        },
        target,
      );
    } else {
      const r = rfqs.find((r) => r.id === id);
      if (!r) return;
      rfqMovement.request(
        {
          id: r.id,
          label: r.rfq_number,
          status: r.status,
          stage: r.status,
          href: `/azienda/richieste-offerta/${r.id}`,
          responses: contatori[r.id]?.risposte ?? 0,
        },
        target === "da_ordinare"
          ? "bozza"
          : target === "offerta"
            ? r.status
            : "aggiudicata",
      );
    }
  };

  // Vista, filtri e scheda nell'URL: un link copiato riapre la stessa schermata,
  // e le notifiche portano direttamente alla commessa giusta.
  const [params, setParams] = useSearchParams();
  useOperationalViewMemory("oda", [
    "vista",
    "oda_ambito",
    "oda_fonte",
    "cerca",
    "stato",
    "commessa",
    "forn",
    "fase",
    "ritardo",
    "periodo", "oda_da", "oda_a",
    "raggruppa",
  ], { restoreView: false });
  const filtri = useMemo(() => leggiFiltriAcquisti(params), [params]);
  const imposta = useCallback(
    (chiave: string, valore: string | null | boolean) => {
      setParams(
        (prima) => {
          const next = scriviFiltroAcquisti(prima, chiave, valore);
          if (chiave === "stato") next.set("oda_ambito", "all");
          return next;
        },
        {
          replace: true,
        },
      );
    },
    [setParams],
  );
  // Sul telefono le colonne affiancate non ci stanno: sempre l'elenco (a righe, vedi più sotto),
  // anche quando l'indirizzo chiede «vista=pipeline» (es. «Acquisti da fare»).
  const telefono = useIsMobile(640);
  const slotAzioni = useSlotAzioniSezione(640);
  const vistaPrincipale = telefono ? "elenco" : filtri.vista;
  const archive = useOperationalArchive(
    "oda_ambito",
    // Conta la vista chiesta, non quella mostrata: sul telefono «Acquisti da fare» resta sugli attivi.
    filtri.stato || filtri.vista === "elenco" ? "all" : "active",
  );
  const tab = filtri.stato ?? "tutti";
  const setTab = (v: string) =>
    setParams(
      (prima) => {
        const next = scriviFiltroAcquisti(
          prima,
          "stato",
          v === "tutti" ? null : v,
        );
        next.set("oda_ambito", "all");
        if (["bozze", "ricevuti", "annullati"].includes(v))
          next.delete("ritardo");
        return next;
      },
      { replace: true },
    );
  const search = filtri.cerca;
  const ricercaDocumento = useMemo(() => compileDocumentSearch(search), [search]);
  const ricercaAttiva = !!search.trim();
  const setSearch = (v: string) => imposta("cerca", v);
  const [newOpen, setNewOpen] = useState(false);
  const [newSupplierId, setNewSupplierId] = useState("");
  const [newDelivery, setNewDelivery] = useState("");
  const [newWarehouseId, setNewWarehouseId] = useState<string | null>(null);
  // Come si sta ordinando: e' la prima domanda del dialog, perche' decide i
  // passaggi successivi (chi compra al banco non deve "inviare" niente).
  const [newOrigine, setNewOrigine] = useState<OdaOrigine | null>(null);
  const [newRiferimento, setNewRiferimento] = useState("");
  // Numero scritto a mano (null = quello proposto) e il proposto, per capire se è stato cambiato.
  const [newNumero, setNewNumero] = useState<{ scritto: string | null; anteprima: string | null }>({ scritto: null, anteprima: null });
  // Null e' una scelta legittima: scorte di magazzino e attrezzatura non
  // hanno una commessa, e non devono fingerne una.
  const [importDocumentOpen, setImportDocumentOpen] = useState(false);
  const [newOrderId, setNewOrderId] = useState<string | null>(null);

  // Filtri, tutti in vista: commessa, fornitore, periodo. Prima stavano in
  // un menu a parte (con gli importi min/max, che nessuno usava) e la commessa
  // non c'era: per vedere cosa si è ordinato per un cantiere la si cercava a mano.
  const filterOrder = filtri.commessa ?? "all"; // all | _nessuna | id commessa
  const filterPeriodo = (
    ["30", "90", "anno", "personalizzato"].includes(params.get("periodo") ?? "")
      ? params.get("periodo")
      : "tutto"
  ) as "tutto" | "30" | "90" | "anno" | "personalizzato";
  const vista: "elenco" | "commessa" =
    params.get("raggruppa") === "commessa" ? "commessa" : "elenco";

  const activeFiltersCount =
    (filtri.commessa ? 1 : 0) +
    (filtri.fornitore ? 1 : 0) +
    (filtri.fase ? 1 : 0) +
    (filtri.soloRitardo ? 1 : 0) +
    (filtri.cerca ? 1 : 0) +
    (filterPeriodo !== "tutto" ? 1 : 0) +
    (tab !== "tutti" ? 1 : 0) +
    (params.has("oda_fonte") ? 1 : 0);

  const clearFilters = () => {
    setParams(
      (prima) => {
        const p = new URLSearchParams(prima);
        for (const k of [
          "commessa",
          "forn",
          "fase",
          "ritardo",
          "cerca",
          "periodo", "oda_da", "oda_a",
          "stato",
          "oda_pagina",
          "oda_fonte",
        ])
          p.delete(k);
        return p;
      },
      { replace: true },
    );
  };

  // Le scelte dei filtri vengono da ciò che c'è (ordini, richieste, materiali),
  // non da tutta l'anagrafica.
  const commesseInElenco = useMemo(() => {
    const m = new Map<string, { codice: string; cestino: boolean }>();
    for (const o of orders) {
      if (o.order_id && o.orders?.order_code)
        m.set(o.order_id, {
          codice: o.orders.order_code,
          cestino: !!o.orders.deleted_at,
        });
    }
    for (const x of materiali)
      if (!m.has(x.order_id))
        m.set(x.order_id, { codice: x.commessa, cestino: false });
    for (const r of rfqs)
      if (r.order_id && r.orders?.order_code && !m.has(r.order_id))
        m.set(r.order_id, { codice: r.orders.order_code, cestino: false });
    return [...m.entries()].sort((a, b) =>
      a[1].codice.localeCompare(b[1].codice, "it", { numeric: true }),
    );
  }, [orders, materiali, rfqs]);
  const fornitoriInElenco = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of orders)
      if (o.supplier_id) m.set(o.supplier_id, o.suppliers?.name ?? "Fornitore");
    for (const x of materiali) {
      if (x.supplier_id && !m.has(x.supplier_id))
        m.set(
          x.supplier_id,
          suppliers.find((s) => s.id === x.supplier_id)?.name ?? "Fornitore",
        );
    }
    for (const r of rfqs)
      for (const id of contatori[r.id]?.fornitori ?? []) {
        if (!m.has(id))
          m.set(
            id,
            suppliers.find((s) => s.id === id)?.name ?? "Fornitore invitato",
          );
      }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "it"));
  }, [orders, materiali, suppliers, rfqs, contatori]);
  // Le fasi: solo quelle con materiali validati, della commessa scelta se c'è.
  const fasiInElenco = useMemo(() => {
    const m = new Map<
      string,
      { etichetta: string; codice: string; posizione: number }
    >();
    for (const x of materiali) {
      if (!x.phase_id || (filtri.commessa && x.order_id !== filtri.commessa))
        continue;
      m.set(x.phase_id, {
        etichetta: filtri.commessa ? x.fase : `${x.commessa} › ${x.fase}`,
        codice: x.commessa,
        posizione: x.posizioneFase,
      });
    }
    return [...m.entries()].sort(
      (a, b) =>
        a[1].codice.localeCompare(b[1].codice, "it", { numeric: true }) ||
        a[1].posizione - b[1].posizione,
    );
  }, [materiali, filtri.commessa]);

  const oggi = new Date().toLocaleDateString("en-CA");
  const candidatiRicerca = useMemo(() => filtraOda(orders, materiali, { ...filtri, cerca: '' }, oggi), [orders, materiali, filtri, oggi]);
  const idRicerca = useMemo(() => candidatiRicerca.map(order => order.id), [candidatiRicerca]);
  const contenutiRicerca = usePurchaseOrderSearchContents(idRicerca, !!search.trim() && !ricercaDocumento.errors.length);
  const ordiniPreparati = useMemo(() => new Map((ricercaAttiva ? orders : []).map(order => [order.id, prepareDocumentSearchFields(purchaseOrderSearchFields(order, contenutiRicerca.data?.get(order.id)))])), [orders, contenutiRicerca.data, ricercaAttiva]);
  const ordiniRicercati = useMemo(() => !search.trim() ? orders : !contenutiRicerca.data ? [] : orders.filter(order => ricercaDocumento.matchesPrepared(ordiniPreparati.get(order.id)!)), [orders, search, ricercaDocumento, contenutiRicerca.data, ordiniPreparati]);
  const richiesteCandidate = useMemo(() => rfqs.filter(rfq => {
    if (filtri.stato || filtri.periodo) return false;
    if (filtri.commessa === '_nessuna' ? !!rfq.order_id : filtri.commessa && rfq.order_id !== filtri.commessa) return false;
    if (filtri.fornitore === '_nessuno') return false;
    if (filtri.fornitore && rfq.supplier_id_aggiudicato !== filtri.fornitore && !contatori[rfq.id]?.fornitori.includes(filtri.fornitore)) return false;
    return !filtri.fase || materiali.some(m => m.phase_id === filtri.fase && m.rfqId === rfq.id);
  }), [rfqs, filtri, contatori, materiali]);
  const idRichiesteRicerca = useMemo(() => richiesteCandidate.map(rfq => rfq.id), [richiesteCandidate]);
  const contenutiRichieste = useSupplierRfqSearchContents(idRichiesteRicerca, vistaPrincipale === 'pipeline' && !!search.trim() && !ricercaDocumento.errors.length);
  const richiestePreparate = useMemo(() => new Map((ricercaAttiva ? rfqs : []).map(rfq => [rfq.id, prepareDocumentSearchFields(rfqSearchFields(rfq, contenutiRichieste.data?.get(rfq.id)))])), [rfqs, contenutiRichieste.data, ricercaAttiva]);
  const materialiPreparati = useMemo(() => new Map((ricercaAttiva ? materiali : []).map(m => [m.id, prepareDocumentSearchFields([[m.name, m.specifiche, m.commessa, m.fase]])])), [materiali, ricercaAttiva]);
  const richiesteRicercate = useMemo(() => !search.trim() ? rfqs : !contenutiRichieste.data ? [] : richiesteCandidate.filter(rfq => ricercaDocumento.matchesPrepared(richiestePreparate.get(rfq.id)!)), [rfqs, richiesteCandidate, search, ricercaDocumento, contenutiRichieste.data, richiestePreparate]);
  const materialiRicercati = useMemo(() => !search.trim() ? materiali : materiali.filter(materiale => ricercaDocumento.matchesPrepared(materialiPreparati.get(materiale.id)!)), [materiali, search, ricercaDocumento, materialiPreparati]);
  const caricaContenuti = contenutiRicerca.isSearching || (vistaPrincipale === 'pipeline' && contenutiRichieste.isSearching);
  const erroreContenuti = contenutiRicerca.isError ? contenutiRicerca.error : vistaPrincipale === 'pipeline' && contenutiRichieste.isError ? contenutiRichieste.error : null;
  const tutteColonne = useMemo(
    () =>
      costruisciPipeline({
        materiali: materialiRicercati.filter(m => !filtri.fase || m.phase_id === filtri.fase),
        rfqs: richiesteRicercate.filter(r => !filtri.fase || materiali.some(m => m.phase_id === filtri.fase && m.rfqId === r.id)),
        contatori,
        oda: filtraOda(ordiniRicercati, materiali, { ...filtri, cerca: '' }, oggi),
        filtri: { ...filtri, cerca: '', fase: null },
        oggi,
      }),
    [materiali, materialiRicercati, richiesteRicercate, contatori, ordiniRicercati, filtri, oggi],
  );

  const tuttiFiltrati = useMemo(
    () => filtraOda(ordiniRicercati, materiali, { ...filtri, cerca: '' }, oggi),
    [ordiniRicercati, materiali, filtri, oggi],
  );

  const fonte: FontePipelineAcquisti = [
    "materiali",
    "offerte",
    "ordini",
  ].includes(params.get("oda_fonte") ?? "")
    ? (params.get("oda_fonte") as FontePipelineAcquisti)
    : "tutte";
  const colonne = filtraFontiPipeline(tutteColonne, fonte).filter((c) =>
    inOperationalScope(c.id === "consegnato", archive.scope),
  );
  const filtered = useMemo(
    () =>
      tuttiFiltrati.filter((o) =>
        inOperationalScope(
          ["ricevuto", "annullato"].includes(o.status),
          archive.scope,
        ),
      ),
    [tuttiFiltrati, archive.scope],
  );
  const pagineElenco = Math.max(1, Math.ceil(filtered.length / 25));
  const paginaElenco = Math.max(
    1,
    Math.min(Math.floor(Number(params.get("oda_pagina")) || 1), pagineElenco),
  );
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026): senza un ordine scelto
  // resta quello di sempre. Vale anche dentro i gruppi «per commessa».
  const colonneOda = useTabellaAScelta<PurchaseOrder>("ordini_acquisto", [
    { chiave: "numero", titolo: tTesto("N° OdA"), prima: true, valore: (o) => o.oda_number, classe: "p-3 font-medium" },
    { chiave: "stato", titolo: tTesto("Stato"), valore: (o) => tTesto(STATUS_LABELS[o.status] || o.status), classe: "p-3 font-medium" },
    { chiave: "fornitore", titolo: tTesto("Fornitore"), valore: (o) => o.suppliers?.name ?? null, classe: "p-3 font-medium" },
    { chiave: "commessa", titolo: tTesto("Commessa"), valore: (o) => o.orders?.order_code ?? null, classe: "p-3 font-medium" },
    { chiave: "data", titolo: tTesto("Data"), valore: (o) => o.issue_date, classe: "p-3 font-medium" },
    { chiave: "arrivato", titolo: tTesto("Arrivato"), valore: (o) => (Number(o.total) > 0 ? valoreArrivato(o) / Number(o.total) : null), classe: "p-3 font-medium" },
    ...(vedeCosti ? [{ chiave: "totale", titolo: tTesto("Totale"), destra: true, valore: (o: PurchaseOrder) => Number(o.total), classe: "p-3 font-medium" }] : []),
    { chiave: "consegna", titolo: tTesto("Consegna"), valore: (o) => o.expected_delivery_date, classe: "p-3 font-medium" },
  ]);
  const visibili = colonneOda.ordina(filtered).slice((paginaElenco - 1) * 25, paginaElenco * 25);
  const selection = useOperationalDeletion("oda", visibili.map(o => ({
    id: o.id, label: o.oda_number, href: `/azienda/ordini-acquisto/${o.id}`,
    phase: { id: o.id, label: o.oda_number, href: `/azienda/ordini-acquisto/${o.id}`, status: o.status, stage: o.status === "bozza" ? "da_ordinare" : o.status === "ricevuto" ? "consegnato" : o.status === "parziale" ? "in_consegna" : "ordinato" },
    values: { fornitore: o.suppliers?.name ?? "", commessa: o.orders?.order_code ?? "", data: o.issue_date, consegna: o.expected_delivery_date ?? "", stato: STATUS_LABELS[o.status] ?? o.status, ...(vedeCosti ? { totale: String(o.total) } : {}) },
  })), puoAgire && vistaPrincipale === "elenco" && vista === "elenco", {
    filename: "ordini-acquisto", columns: [
      { key: "documento", label: tTesto("N° OdA") }, { key: "fornitore", label: tTesto("Fornitore") }, { key: "commessa", label: tTesto("Commessa") }, { key: "data", label: tTesto("Emissione") }, { key: "consegna", label: tTesto("Consegna prevista") }, { key: "stato", label: tTesto("Stato") }, ...(vedeCosti ? [{ key: "totale", label: "Totale €" }] : []),
    ],
  });

  // Per commessa: quanto si è impegnato e quanto è arrivato per ogni cantiere.
  // Gli ordini senza commessa (scorte, attrezzatura) stanno in un gruppo loro.
  const perCommessa = useMemo(() => {
    const gruppi = new Map<
      string,
      {
        id: string | null;
        codice: string;
        descrizione: string | null;
        cestino: boolean;
        ordini: PurchaseOrder[];
      }
    >();
    for (const o of filtered) {
      const chiave = o.order_id ?? "__nessuna";
      const g = gruppi.get(chiave) ?? {
        id: o.order_id,
        codice: o.orders?.order_code ?? "Senza commessa",
        descrizione: o.order_id
          ? (o.orders?.description ?? null)
          : tTesto("Scorte di magazzino, attrezzatura, spese generali"),
        cestino: !!o.orders?.deleted_at,
        ordini: [],
      };
      g.ordini.push(o);
      gruppi.set(chiave, g);
    }
    return [...gruppi.values()]
      .map((g) => {
        const imp = g.ordini.filter(impegnato);
        return {
          ...g,
          impegnato: imp.reduce((t, o) => t + Number(o.total), 0),
          arrivato: imp.reduce((t, o) => t + valoreArrivato(o), 0),
          inRitardo: g.ordini.filter((o) => giorniDiRitardo(o) !== null).length,
          daMandare: g.ordini.filter((o) => o.status === "bozza").length,
        };
      })
      .sort((a, b) =>
        a.id === null ? 1 : b.id === null ? -1 : b.impegnato - a.impegnato,
      );
  }, [filtered]);
  const [gruppiAperti, setGruppiAperti] = useState<Set<string>>(new Set());

  // Export handlers
  const buildExportRows = useCallback(() => {
    return filtered.map((o) => ({
      oda_number: o.oda_number,
      supplier: o.suppliers?.name ?? "",
      order_code: o.orders?.order_code ?? "",
      destination:
        o.warehouses?.name ??
        (o.delivery_warehouse_id ? "Magazzino selezionato" : ""),
      issue_date: format(new Date(o.issue_date), "dd/MM/yyyy"),
      expected_delivery: o.expected_delivery_date
        ? format(new Date(o.expected_delivery_date), "dd/MM/yyyy")
        : "",
      status: STATUS_LABELS[o.status] ?? o.status,
      arrivato: (() => {
        const a = avanzamento(o);
        return a ? `${a.complete}/${a.righe} righe` : "";
      })(),
      total: String(Number(o.total).toFixed(2)),
      verification: o.last_verification?.result ?? "",
    }));
  }, [filtered]);

  const exportColumns = useMemo(
    () => [
      { key: "oda_number", label: "N° OdA" },
      { key: "supplier", label: "Fornitore" },
      { key: "order_code", label: "Commessa collegata" },
      { key: "destination", label: "Magazzino destinazione" },
      { key: "issue_date", label: "Data Emissione" },
      { key: "expected_delivery", label: "Consegna Prevista" },
      { key: "status", label: "Stato" },
      { key: "arrivato", label: "Arrivato" },
      { key: "total", label: "Totale €" },
      { key: "verification", label: "Verifica" },
    ],
    [],
  );

  const exportCSV = useCallback(() => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: tTesto("Nessun OdA da esportare"), variant: "destructive" });
      return;
    }
    exportToCSV(
      rows,
      exportColumns,
      `oda-${format(new Date(), "yyyy-MM-dd")}.csv`,
    );
    toast({ title: tTesto("CSV esportato — {n} OdA", { n: rows.length }) });
  }, [buildExportRows, exportColumns, toast]);

  const exportXLSX = useCallback(async () => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: tTesto("Nessun OdA da esportare"), variant: "destructive" });
      return;
    }
    await exportToXLSX(
      rows,
      exportColumns,
      `oda-${format(new Date(), "yyyy-MM-dd")}.xlsx`,
    );
    toast({ title: tTesto("Excel esportato — {n} OdA", { n: rows.length }) });
  }, [buildExportRows, exportColumns, toast]);

  const exportPDF = useCallback(async () => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: tTesto("Nessun OdA da esportare"), variant: "destructive" });
      return;
    }
    try {
      const jsPDFModule = await import("jspdf");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const jsPDF = jsPDFModule.default ?? (jsPDFModule as any).jsPDF;
      const doc = new jsPDF({
        orientation: "landscape",
        unit: "pt",
        format: "a4",
      });
      doc.setFontSize(14);
      doc.text("Ordini d'Acquisto", 40, 40);
      doc.setFontSize(9);
      doc.text(
        `Esportato il ${format(new Date(), "dd/MM/yyyy HH:mm")} — ${rows.length} OdA`,
        40,
        56,
      );

      const cols = [
        { key: "oda_number", label: "N° OdA", w: 70 },
        { key: "supplier", label: "Fornitore", w: 160 },
        { key: "order_code", label: "Ordine", w: 70 },
        { key: "issue_date", label: "Emissione", w: 70 },
        { key: "expected_delivery", label: "Consegna", w: 70 },
        { key: "status", label: "Stato", w: 80 },
        { key: "total", label: "Totale €", w: 80, align: "right" as const },
      ];
      let y = 80;
      let x = 40;
      doc.setFont("helvetica", "bold");
      doc.setFillColor(240, 240, 240);
      doc.rect(
        40,
        y - 12,
        cols.reduce((a, c) => a + c.w, 0),
        18,
        "F",
      );
      cols.forEach((c) => {
        doc.text(c.label, x + 4, y);
        x += c.w;
      });
      y += 14;
      doc.setFont("helvetica", "normal");

      rows.forEach((r, i) => {
        if (y > 540) {
          doc.addPage();
          y = 40;
        }
        x = 40;
        if (i % 2 === 1) {
          doc.setFillColor(250, 250, 250);
          doc.rect(
            40,
            y - 10,
            cols.reduce((a, c) => a + c.w, 0),
            14,
            "F",
          );
        }
        cols.forEach((c) => {
          const val = String(r[c.key as keyof typeof r] ?? "");
          const maxLen = Math.floor(c.w / 5);
          const trimmed =
            val.length > maxLen ? val.slice(0, maxLen - 1) + "…" : val;
          if (c.align === "right") {
            const num = Number(val);
            const formatted =
              !isNaN(num) && val !== ""
                ? `€ ${num.toLocaleString("it-IT", { minimumFractionDigits: 2 })}`
                : trimmed;
            doc.text(formatted, x + c.w - 4, y, { align: "right" });
          } else {
            doc.text(trimmed, x + 4, y);
          }
          x += c.w;
        });
        y += 13;
      });

      doc.save(`oda-${format(new Date(), "yyyy-MM-dd")}.pdf`);
      toast({ title: tTesto("PDF esportato — {n} OdA", { n: rows.length }) });
    } catch (e) {
      toast({
        title: tTesto("Errore export PDF"),
        description: e instanceof Error ? e.message : tTesto("Generazione PDF fallita"),
        variant: "destructive",
      });
    }
  }, [buildExportRows, toast]);

  // I numeri sulle schede seguono i filtri comuni: «Da mandare 3» per la commessa scelta.
  const counts = useMemo(() => {
    const base = filtraOda(
      ordiniRicercati,
      materiali,
      { ...filtri, cerca: '' },
      oggi,
    );
    const inCorso = base.filter((o) =>
      ["inviato", "confermato", "parziale"].includes(o.status),
    );
    return {
      tutti: base.length,
      bozze: base.filter((o) => o.status === "bozza").length,
      attivi: inCorso.length,
      ricevuti: base.filter((o) => o.status === "ricevuto").length,
      annullati: base.filter((o) => o.status === "annullato").length,
    };
  }, [ordiniRicercati, materiali, filtri, oggi]);

  /**
   * KPI rifatti il 2026-08-06. I precedenti raccontavano poco:
   *   "Collegati commesse" mostrava 41 su 41 — un numero che non varia mai
   *      non e' un indicatore, e' decorazione.
   *   "Valore totale" sommava anche bozze e annullati, cioe' impegni che non
   *      esistono: su questa azienda gonfiava il dato di 38.935 € di bozze.
   *   "Attivi" contava le bozze fra gli ordini attivi, ma una bozza non e'
   *      mai stata mandata a nessuno.
   *
   * E soprattutto mancava il dato che conta: 14 ordini su 41 hanno la
   * consegna prevista gia' passata e la merce non e' mai arrivata. 132.387 €
   * di roba promessa e non consegnata, invisibili in pagina.
   */
  const kpis = useMemo(() => {
    const oggi = new Date().toLocaleDateString("en-CA"); // confronto su data locale
    const base = filtraOda(
      ordiniRicercati,
      materiali,
      { ...filtri, cerca: '' },
      oggi,
    );
    const inCorso = base.filter((o) =>
      ["inviato", "confermato", "parziale"].includes(o.status),
    );
    const inRitardo = inCorso.filter(
      (o) => o.expected_delivery_date && o.expected_delivery_date < oggi,
    );
    const bozze = base.filter((o) => o.status === "bozza");
    const somma = (list: typeof orders) =>
      list.reduce((s, o) => s + Number(o.total), 0);

    return {
      lateCount: inRitardo.length,
      lateTotal: somma(inRitardo),
      draftCount: bozze.length,
      draftTotal: somma(bozze),
      inCorsoCount: inCorso.length,
      inCorsoTotal: somma(inCorso),
      // Impegnato = quello che ho promesso di pagare: esclude bozze
      // (non mandate) e annullati (non dovuti). Stessa regola del margine
      // di commessa, cosi' i due numeri non si contraddicono.
      committedTotal: somma(
        base.filter((o) => !["bozza", "annullato"].includes(o.status)),
      ),
    };
  }, [ordiniRicercati, materiali, filtri]);

  const handleCreate = () => {
    if (!newSupplierId || !newOrigine) return;
    create.mutate(
      {
        supplier_id: newSupplierId,
        expected_delivery_date: newOrigine === "negozio" ? undefined : newDelivery || undefined,
        delivery_warehouse_id: newWarehouseId,
        origine: newOrigine,
        supplier_reference: newRiferimento.trim() || null,
        order_id: newOrderId,
        oda_number: numeroManualeOda(newNumero.scritto, newNumero.anteprima),
      },
      {
        onSuccess: (data: { id: string }) => {
          setNewOpen(false);
          setNewSupplierId("");
          setNewDelivery("");
          setNewWarehouseId(null);
          setNewOrigine(null);
          setNewRiferimento("");
          setNewOrderId(null);
          setNewNumero({ scritto: null, anteprima: null });
          navigate(`/azienda/ordini-acquisto/${data.id}`);
        },
        onError: (errore: unknown) => {
          const manuale = numeroManualeOda(newNumero.scritto, newNumero.anteprima);
          sonnerToast.error(manuale && (errore as { code?: string } | null)?.code === "23505"
            ? messaggioErroreNumeroOda(errore, manuale)
            : "Errore nella creazione dell'ordine. Riprova.");
        },
      },
    );
  };

  const hubTabs: HubTab[] = [
    {
      key: "tutti",
      label: tTesto("Tutti"),
      icon: <ShoppingCart className="h-4 w-4" />,
      count: counts.tutti,
    },
    // «In ritardo» non è più una scheda: è il filtro comune «Solo in ritardo»,
    // che vale anche per la pipeline.
    {
      key: "bozze",
      label: tTesto("Da mandare"),
      icon: <Send className="h-4 w-4" />,
      count: counts.bozze,
    },
    {
      key: "attivi",
      label: tTesto("In arrivo"),
      icon: <Truck className="h-4 w-4" />,
      count: counts.attivi,
    },
    {
      key: "ricevuti",
      label: tTesto("Ricevuti"),
      icon: <Package className="h-4 w-4" />,
      count: counts.ricevuti,
    },
    {
      key: "annullati",
      label: tTesto("Annullati"),
      icon: <X className="h-4 w-4" />,
      count: counts.annullati,
    },
  ];

  const rigaOrdine = (o: PurchaseOrder) => (
    <tr
      key={o.id}
      className={`border-b hover:bg-muted/30 cursor-pointer ${o.status === "annullato" ? "opacity-50" : ""}`}
      onClick={() => navigate(`/azienda/ordini-acquisto/${o.id}`)}
    >
      {selection.enabled && <td onClick={e => e.stopPropagation()}>{selection.checkbox(o.id, o.oda_number)}</td>}
      {colonneOda.celle({
        numero: (
      <td className="p-3 font-mono text-xs font-medium">{o.oda_number}</td>
        ),
        stato: (
      <td className="p-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-1.5">
          {puoAgire ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-auto gap-1 px-1"
                  disabled={odaMovement.saving || o.status === "annullato"}
                  aria-label={tTesto("Gestisci stato ordine {numero}: {stato}", { numero: o.oda_number, stato: tTesto(STATUS_LABELS[o.status] || o.status) })}
                >
                  <QuoteChip
                    variant={STATUS_CHIP_VARIANT[o.status] || "default"}
                  >
                    {tTesto(STATUS_LABELS[o.status] || o.status)}
                  </QuoteChip>
                  <ChevronDown className="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                onClick={(e) => e.stopPropagation()}
              >
                <DropdownMenuItem
                  disabled={o.status !== "bozza"}
                  onSelect={() =>
                    movePurchaseDocument(`oda:${o.id}`, "ordinato")
                  }
                >
                  {tTesto("Ordine inviato")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => navigate(`/azienda/ordini-acquisto/${o.id}`)}
                >
                  {tTesto("Ricezioni e DDT")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <QuoteChip variant={STATUS_CHIP_VARIANT[o.status] || "default"}>
              {tTesto(STATUS_LABELS[o.status] || o.status)}
            </QuoteChip>
          )}
          <VerificationBadge result={o.last_verification?.result} />
        </div>
      </td>
        ),
        fornitore: (
      <td className="p-3">
        <div className="flex items-center gap-1.5">
          <Truck className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span className="truncate max-w-[180px]">
            {o.suppliers?.name || "—"}
          </span>
        </div>
      </td>
        ),
        commessa: (
      <td className="p-3 text-xs">
        <CommessaCella o={o} />
      </td>
        ),
        data: (
      <td className="p-3 text-muted-foreground">
        {format(new Date(o.issue_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}
      </td>
        ),
        arrivato: (
      <td className="p-3">
        <Arrivato o={o} />
      </td>
        ),
        totale: (
        <td className="p-3 text-right font-medium">
          {formatCurrency(Number(o.total))}
        </td>
        ),
        consegna: (
      <td className="p-3 text-sm">
        {o.expected_delivery_date ? (
          <>
            <span className="text-muted-foreground">
              {format(new Date(o.expected_delivery_date), "dd/MM/yyyy", {
                locale: dateFnsCampo(),
              })}
            </span>
            {/* Il ritardo va detto, non lasciato calcolare a mente:
                            su questa azienda 14 ordini su 41 erano scaduti e
                            in pagina non si vedeva da nessuna parte. */}
            {giorniDiRitardo(o) !== null && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                <AlertTriangle className="h-3 w-3" />
                {tTesto("{n}gg", { n: giorniDiRitardo(o) ?? 0 })}
              </span>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
        ),
      })}
    </tr>
  );

  return (
    <div className="space-y-3">
      {odaMovement.dialog}
      {rfqMovement.dialog}
      {/* Telefono: «+» tondo sulla riga delle sezioni di Commesse, niente barra arancio a tutta riga. */}
      {slotAzioni && createPortal(
        <QuotePrimaryButton disabled={!puoCreareOda} onClick={() => setNewOpen(true)} size="sm" aria-label={tTesto("Nuovo ordine d'acquisto")} className="h-9 w-9 justify-center rounded-full p-0">
          <Plus className="h-4 w-4" />
        </QuotePrimaryButton>, slotAzioni)}
      {/* Testata comune delle schede di Commesse (25/11/2026): «Esporta» nel «⋯», «Nuovo OdA»
          come «Nuova Commessa», niente frase sotto il titolo. */}
      {!slotAzioni && <TestataScheda
        titolo={tTesto("Acquisti")}
        azioni={
          /* Cosa manca da ordinare ed entro quando, in tutte le commesse. Dal telefono no
             (decisione del founder, 23/11/2026): si usa da tablet e computer. */
          <Button asChild variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")}>
            <Link to="/azienda/fabbisogno-materiali">
              <CalendarClock />
              {tTesto("Fabbisogno")}
            </Link>
          </Button>
        }
        altre={[
          { gruppo: tTesto("OdA filtrati ({n})", { n: filtered.length }), etichetta: "CSV", icona: FileText, onSelect: exportCSV, disabled: !vedeCosti },
          { gruppo: tTesto("OdA filtrati ({n})", { n: filtered.length }), etichetta: "Excel", icona: FileSpreadsheet, onSelect: exportXLSX, disabled: !vedeCosti },
          { gruppo: tTesto("OdA filtrati ({n})", { n: filtered.length }), etichetta: "PDF", icona: FileText, onSelect: exportPDF, disabled: !vedeCosti },
        ]}
        nuovo={{ etichetta: tTesto("Nuovo OdA"), onClick: () => setNewOpen(true), disabled: !puoCreareOda }}
      />}

      {/* KPI — cliccabili: ognuno filtra la lista sotto, cosi' il numero
          porta direttamente agli ordini che lo compongono. */}
      {/* Riepilogo comune a pipeline ed elenco; segue i filtri di ricerca e di emissione. */}
      {(vistaPrincipale === "elenco" ||
        ["tutte", "ordini"].includes(fonte)) && (
        <OperationalSummary compatto fascia label={tTesto("Riepilogo acquisti")} title={tTesto("Materiali e consegne")} icon={ShoppingCart} error={isError} note={tTesto("Segue i filtri di ricerca e di emissione degli ordini.")}>
          <OperationalSummaryMetric
            isLoading={isLoading}
            label={tTesto("In ritardo")}
            value={kpis.lateCount}
            icon={AlertTriangle}
            hint={
              vedeCosti
                ? kpis.lateCount > 0
                  ? euroCompatto(kpis.lateTotal)
                  : tTesto("nessuno")
                : tTesto("ordini da sollecitare")
            }
            tone={kpis.lateCount > 0 ? "red" : "green"}
            onClick={() => imposta("ritardo", !filtri.soloRitardo)}
            active={filtri.soloRitardo}
          />
          <OperationalSummaryMetric
            isLoading={isLoading}
            label={tTesto("Da mandare")}
            value={kpis.draftCount}
            icon={Send}
            hint={
              vedeCosti
                ? kpis.draftCount > 0
                  ? euroCompatto(kpis.draftTotal)
                  : tTesto("nessuna bozza")
                : tTesto("ordini in bozza")
            }
            tone="amber"
            onClick={() => setTab(tab === "bozze" ? "tutti" : "bozze")}
            active={tab === "bozze"}
          />
          <OperationalSummaryMetric
            isLoading={isLoading}
            label={tTesto("In arrivo")}
            value={kpis.inCorsoCount}
            icon={Truck}
            hint={
              vedeCosti
                ? euroCompatto(kpis.inCorsoTotal)
                : tTesto("inviati, confermati o parziali")
            }
            tone="blue"
            onClick={() => setTab(tab === "attivi" ? "tutti" : "attivi")}
            active={tab === "attivi"}
          />
          <OperationalSummaryMetric
            isLoading={isLoading}
            label={vedeCosti ? tTesto("Impegnato") : tTesto("Ricevuti")}
            value={
              vedeCosti ? euroCompatto(kpis.committedTotal) : counts.ricevuti
            }
            icon={Wallet}
            hint={vedeCosti ? tTesto("escluse bozze e annullati") : tTesto("ordini completati")}
            tone="green"
          />
        </OperationalSummary>
      )}

      {/* Vista e filtri comuni: valgono per la pipeline e per l'elenco, e stanno nell'URL. */}
      <section aria-label={tTesto("Filtri acquisti")} className="rounded-xl border bg-white p-2.5 shadow-sm max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none">
        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto max-sm:overflow-visible"><div className={RICERCA_BARRA}>
            <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={
                vistaPrincipale === "pipeline"
                  ? tTesto("Cerca ordine, richiesta o materiale…")
                  : tTesto("Cerca OdA, articoli o note…")
              }
              aria-label={tTesto("Cerca negli acquisti")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 border-slate-200 pl-8 text-xs shadow-none max-sm:h-9 max-sm:text-sm"
            />
          </div>{(vistaPrincipale === "elenco" || ["tutte", "ordini"].includes(fonte)) && <Select value={tab} onValueChange={setTab}><SelectTrigger aria-label={tTesto("Stato degli OdA")} className={cn(TENDINA_STATO_BARRA, "max-sm:h-9 max-sm:w-[8.5rem] max-sm:text-sm")}><SelectValue /></SelectTrigger><SelectContent>{hubTabs.map(item => <SelectItem key={item.key} value={item.key}>{item.key === "tutti" ? tTesto("Tutti gli stati") : item.label}</SelectItem>)}</SelectContent></Select>}{!telefono && <OperationalViewSwitch
            value={vistaPrincipale}
            onChange={(v) =>
              setParams(
                (before) => {
                  const next = scriviFiltroAcquisti(
                    before,
                    "vista",
                    v === "elenco" ? null : v,
                  );
                  next.set("oda_ambito", archive.scope);
                  return next;
                },
                { replace: true },
              )
            }
          />}<OperationalExtraFilters count={Number(!!filtri.commessa) + Number(!!filtri.fornitore) + Number(!!filtri.fase) + Number(filtri.soloRitardo) + Number(filterPeriodo !== "tutto") + Number(params.has("oda_fonte")) + Number(archive.scope !== "all")}>      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">

          {vistaPrincipale === "pipeline" && (
            <Select
              value={fonte}
              onValueChange={(v) =>
                setParams(
                  (before) => {
                    const next = new URLSearchParams(before);
                    if (v === "tutte") next.delete("oda_fonte");
                    else next.set("oda_fonte", v);
                    next.delete("oda_pagina");
                    if (["materiali", "offerte"].includes(v)) {
                      next.delete("stato");
                      next.delete("periodo");
                      next.set("oda_ambito", "active");
                    }
                    if (v === "materiali") next.delete("ritardo");
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              <SelectTrigger
                aria-label={tTesto("Contenuto pipeline acquisti")}
                className="h-8 w-[145px] text-xs "
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tutte">{tTesto("Tutti i contenuti")}</SelectItem>
                <SelectItem value="materiali">{tTesto("Materiali da comprare")}</SelectItem>
                <SelectItem value="offerte">{tTesto("Richieste d’offerta")}</SelectItem>
                <SelectItem value="ordini">{tTesto("Ordini d’acquisto")}</SelectItem>
              </SelectContent>
            </Select>
          )}

          <Select
            value={filterOrder}
            onValueChange={(v) => imposta("commessa", v === "all" ? null : v)}
          >
            <SelectTrigger
              aria-label={tTesto("Commessa")}
              className={cn(
                "h-8 w-auto min-w-[140px] text-xs ",
                filtri.commessa && "border-orange-300 bg-orange-50",
              )}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tTesto("Tutte le commesse")}</SelectItem>
              <SelectItem value="_nessuna">{tTesto("Senza commessa")}</SelectItem>
              {commesseInElenco.map(([id, c]) => (
                <SelectItem key={id} value={id}>
                  {c.codice}
                  {c.cestino ? ` ${tTesto("(nel cestino)")}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={filtri.fornitore ?? "all"}
            onValueChange={(v) => imposta("forn", v === "all" ? null : v)}
          >
            <SelectTrigger
              aria-label={tTesto("Fornitore")}
              className={cn(
                "h-8 w-auto min-w-[140px] text-xs ",
                filtri.fornitore && "border-orange-300 bg-orange-50",
              )}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tTesto("Tutti i fornitori")}</SelectItem>
              <SelectItem value="_nessuno">
                {tTesto("Materiali senza fornitore")}
              </SelectItem>
              {fornitoriInElenco.map(([id, nome]) => (
                <SelectItem key={id} value={id}>
                  {nome === "Fornitore" || nome === "Fornitore invitato" ? tTesto(nome) : nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fasiInElenco.length > 0 && (
            <Select
              value={filtri.fase ?? "all"}
              onValueChange={(v) => imposta("fase", v === "all" ? null : v)}
            >
              <SelectTrigger
                aria-label={tTesto("Fase")}
                className={cn(
                  "h-8 w-auto min-w-[120px] text-xs ",
                  filtri.fase && "border-orange-300 bg-orange-50",
                )}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tTesto("Tutte le fasi")}</SelectItem>
                {fasiInElenco.map(([id, f]) => (
                  <SelectItem key={id} value={id}>
                    {f.etichetta}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <button
            type="button"
            aria-pressed={filtri.soloRitardo}
            onClick={() => imposta("ritardo", !filtri.soloRitardo)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium ",
              filtri.soloRitardo
                ? "border-red-300 bg-red-50 text-red-700"
                : "border-slate-200 text-slate-600 hover:bg-slate-50",
            )}
          >
            <AlertTriangle className="h-3.5 w-3.5" /> {tTesto("Solo in ritardo")}
          </button>
        </div>

        {(vistaPrincipale === "elenco" ||
          ["tutte", "ordini"].includes(fonte)) && (
          <div className="flex flex-col gap-2 border-t border-slate-100 pt-2 sm:flex-row sm:items-center">

            <div className="flex items-center gap-2">
              <Select
                value={filterPeriodo}
                onValueChange={(v) =>
                  imposta("periodo", v === "tutto" ? null : v)
                }
              >
                <SelectTrigger
                  aria-label={tTesto("Emissione OdA")}
                  title={tTesto("Data di emissione degli ordini di acquisto")}
                  className={cn(
                    "h-8 w-auto min-w-[130px] text-xs ",
                    filterPeriodo !== "tutto" &&
                      "border-orange-300 bg-orange-50",
                  )}
                >
                  <CalendarIcon className="mr-1 h-3.5 w-3.5 text-muted-foreground" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutto">{tTesto("Emissione: sempre")}</SelectItem>
                  <SelectItem value="30">{tTesto("Ultimi 30 giorni")}</SelectItem>
                  <SelectItem value="90">{tTesto("Ultimi 90 giorni")}</SelectItem>
                  <SelectItem value="anno">{tTesto("Quest'anno")}</SelectItem>
                  <SelectItem value="personalizzato">{tTesto("Intervallo di date")}</SelectItem>
                </SelectContent>
              </Select>
              {filterPeriodo === "personalizzato" && <OperationalDateRange from={params.get("oda_da") ?? ""} to={params.get("oda_a") ?? ""} onChange={values => setParams(before => {let next = new URLSearchParams(before); if ("da" in values) next = scriviFiltroAcquisti(next,"oda_da",values.da ?? null);if ("a" in values) next = scriviFiltroAcquisti(next,"oda_a",values.a ?? null);return next;},{replace:true})} />}
              {vistaPrincipale === "elenco" && (
                <div
                  className="flex rounded-lg bg-slate-100 p-0.5 "
                  role="group"
                  aria-label={tTesto("Raggruppa")}
                >
                  {(
                    [
                      ["elenco", "Singoli OdA"],
                      ["commessa", "Per commessa"],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={vista === v}
                      onClick={() =>
                        imposta(
                          "raggruppa",
                          v === "commessa" ? "commessa" : null,
                        )
                      }
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium",
                        vista === v
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-800",
                      )}
                    >
                      {tTesto(label)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
          <OperationalArchive
            label={tTesto("acquisti")}
            scope={archive.scope}
            onChange={(v) => archive.setScope(v, ["stato", "oda_pagina"])}
            active={
              vistaPrincipale === "pipeline"
                ? filtraFontiPipeline(tutteColonne, fonte)
                    .filter((c) => c.id !== "consegnato")
                    .reduce((n, c) => n + c.conteggio, 0)
                : tuttiFiltrati.filter(
                    (o) => !["ricevuto", "annullato"].includes(o.status),
                  ).length
            }
            history={
              vistaPrincipale === "pipeline"
                ? filtraFontiPipeline(tutteColonne, fonte)
                    .filter((c) => c.id === "consegnato")
                    .reduce((n, c) => n + c.conteggio, 0)
                : tuttiFiltrati.filter((o) =>
                    ["ricevuto", "annullato"].includes(o.status),
                  ).length
            }
          />
          <span>
            {isLoading
              ? tTesto("Caricamento ordini…")
              : vistaPrincipale === "pipeline"
                ? tTesto("{n} elementi nella pipeline", { n: colonne.reduce((total, c) => total + c.conteggio, 0) })
                : tTesto("{n} OdA con i filtri attuali", { n: filtered.length })}
          </span>
          <OperationalHelp>
            {vistaPrincipale === "pipeline"
              ? tTesto("La pipeline include materiali validati, richieste d’offerta e ordini. Con un filtro per stato o emissione vengono mostrati solo gli OdA.")
              : tTesto("L’elenco contiene gli ordini d’acquisto. Materiali da ordinare e richieste d’offerta si trovano nella pipeline.")}
          </OperationalHelp>
          {activeFiltersCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              onClick={clearFilters}
            >
              <X className="mr-1 h-3 w-3" /> {tTesto("Azzera")}
            </Button>
          )}
          <Link
            to="/azienda/magazzino"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            {tTesto("Lista acquisti magazzino")} <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
</OperationalExtraFilters></div>
      </section>

      {/* Pipeline o tabella */}
      {ricercaDocumento.errors.length ? <p role="alert" className="text-sm text-destructive">{ricercaDocumento.errors.map(error => tTesto(error)).join(' ')}</p> : caricaContenuti ? <Skeleton className="h-60 w-full" /> : erroreContenuti ? <Alert variant="destructive"><AlertDescription>{tTesto(erroreContenuti instanceof PurchasingSearchError ? erroreContenuti.message : "Impossibile cercare nei contenuti degli ordini. La ricerca non è completa.")} {!(erroreContenuti instanceof PurchasingSearchError && erroreContenuti.kind === "too-broad") && <Button variant="link" size="sm" onClick={() => { if (contenutiRicerca.isError) void contenutiRicerca.refetch(); if (contenutiRichieste.isError) void contenutiRichieste.refetch(); }}>{tTesto("Riprova")}</Button>}</AlertDescription></Alert> : vistaPrincipale === "pipeline" ? (
        isError || materialiQuery.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              {tTesto("Acquisti non caricati del tutto.")}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => materialiQuery.refetch()}
              >
                {tTesto("Riprova")}
              </button>
            </AlertDescription>
          </Alert>
        ) : tab === "annullati" ? (
          <div className="rounded-xl border border-dashed p-8 text-center">
            <p className="text-sm text-slate-600">
              {tTesto("Gli ordini annullati restano consultabili nell’elenco, fuori dalle fasi operative.")}
            </p>
            <Button
              variant="outline"
              className="mt-3"
              onClick={() => imposta("vista", "elenco")}
            >{tTesto("Apri elenco degli annullati ({n})", { n: filtered.length })}</Button>
          </div>
        ) : (
          <PipelineAcquisti
            onMove={movePurchaseDocument}
            saving={odaMovement.saving || rfqMovement.saving}
            colonne={colonne}
            vedeCosti={vedeCosti}
            puoAgire={puoAgire}
            caricamento={
              isLoading || rfqInCaricamento || materialiQuery.isLoading
            }
          />
        )
      ) : isLoading ? (
        <>
          {/* Mobile card skeleton */}
          <div className="divide-y border rounded-lg sm:hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="h-4 w-16 shrink-0" />
              </div>
            ))}
          </div>
          {/* Desktop table skeleton */}
          <div className="hidden divide-y border rounded-lg sm:block">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-3">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="ml-auto h-4 w-20" />
              </div>
            ))}
          </div>
        </>
      ) : isError ? (
        <Alert variant="destructive">
          <AlertDescription>
            {tTesto("Errore nel caricamento degli ordini. Riprova.")}
          </AlertDescription>
        </Alert>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 space-y-3">
          <Package className="h-12 w-12 mx-auto text-muted-foreground/40" />
          <p className="text-muted-foreground font-medium">
            {activeFiltersCount
              ? tTesto("Nessun OdA per i filtri selezionati")
              : tTesto("Nessun ordine d'acquisto")}
          </p>
          <p className="text-sm text-muted-foreground">
            {activeFiltersCount
              ? tTesto("Modifica o azzera i filtri per rivedere gli ordini.")
              : tTesto("Crea il primo ordine d'acquisto per gestire i tuoi fornitori.")}
          </p>
          {activeFiltersCount > 0 && (
            <Button variant="outline" size="sm" onClick={clearFilters}>
              {tTesto("Azzera filtri")}
            </Button>
          )}
          {!activeFiltersCount && puoCreareOda && (
            <Button onClick={() => setNewOpen(true)} className="mt-2">
              <Plus className="h-4 w-4 mr-1" /> {tTesto("Crea il primo OdA")}
            </Button>
          )}
        </div>
      ) : (
        <>
          {selection.toolbar}
          {selection.confirmation}
          {/* Telefono (collaudo 23/11/2026): schede invece della tabella, che da 390px
              tagliava fornitore e importi e scorreva di lato. Stessi dati, stessa pagina. */}
          {vista === "elenco" && (
            <ul aria-label={tTesto("Ordini d’acquisto")} className="divide-y overflow-hidden rounded-lg border bg-card sm:hidden">
              {visibili.map((o) => {
                const ritardo = giorniDiRitardo(o);
                return (
                  <li key={o.id} className={o.status === "annullato" ? "opacity-50" : undefined}>
                    <button type="button" onClick={() => navigate(`/azienda/ordini-acquisto/${o.id}`)}
                      className="flex w-full items-start gap-3 px-3 py-2.5 text-left active:bg-muted">
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">{o.oda_number}</span>
                          <QuoteChip variant={STATUS_CHIP_VARIANT[o.status] || "default"}>{tTesto(STATUS_LABELS[o.status] || o.status)}</QuoteChip>
                        </span>
                        <span className="mt-0.5 block truncate text-sm font-semibold">{o.suppliers?.name || tTesto("Fornitore da scegliere")}</span>
                        <span className="block truncate text-xs text-muted-foreground">{o.orders?.order_code ? (o.orders.deleted_at ? tTesto("Commessa {codice} · nel cestino", { codice: o.orders.order_code }) : tTesto("Commessa {codice}", { codice: o.orders.order_code })) : tTesto("Senza commessa")}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        {vedeCosti && <span className="block text-sm font-bold tabular-nums">{formatCurrency(Number(o.total))}</span>}
                        {o.expected_delivery_date && (
                          <span className={cn("block text-[11px]", ritardo !== null ? "font-semibold text-destructive" : "text-muted-foreground")}>
                            {ritardo !== null ? tTesto("In ritardo {ritardo}gg", { ritardo: String(ritardo ?? "") }) : tTesto("Arrivo {valore}", { valore: format(new Date(o.expected_delivery_date), "dd/MM", { locale: dateFnsCampo() }) })}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className={cn(vista === "elenco" && "max-sm:hidden")}>
          <div className="flex justify-end pb-2">
            <SceltaColonne colonne={colonneOda.scelta} compatto />
          </div>
          <OperationalTable label={tTesto("Elenco ordini d’acquisto")}>
            <thead>
              <tr className="border-b bg-muted/50">
                {selection.enabled && <th scope="col">{selection.header}</th>}
                {/* La colonna "Destinazione" e' stata tolta: su 41 ordini nessuno
                  aveva il magazzino impostato, quindi diceva "Da decidere" 41
                  volte su 41. Il dato resta nel dettaglio, dove si imposta. */}
                {colonneOda.teste()}
              </tr>
            </thead>
            <tbody>
              {vista === "elenco"
                ? visibili.map(rigaOrdine)
                : perCommessa.map((g) => {
                    const chiave = g.id ?? "__nessuna";
                    const aperto =
                      gruppiAperti.has(chiave) || filterOrder !== "all";
                    return (
                      <Fragment key={chiave}>
                        <tr
                          className="cursor-pointer border-b bg-slate-50/80 hover:bg-slate-100"
                          onClick={() =>
                            setGruppiAperti((prima) => {
                              const dopo = new Set(prima);
                              if (dopo.has(chiave)) dopo.delete(chiave);
                              else dopo.add(chiave);
                              return dopo;
                            })
                          }
                        >
                          {/* Una cella sola su tutta la riga: le colonne si scelgono e si spostano,
                              il riepilogo del gruppo resta in fondo a destra. */}
                          <td colSpan={colonneOda.quante + (selection.enabled ? 1 : 0)} className="p-3">
                            <div className="flex items-center gap-2">
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 shrink-0 text-slate-400 transition-transform",
                                  !aperto && "-rotate-90",
                                )}
                              />
                              {g.id ? (
                                <Link
                                  to={`/azienda/ordini/${g.id}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-semibold text-slate-900 hover:underline"
                                >
                                  {g.codice}
                                </Link>
                              ) : (
                                <span className="font-semibold text-slate-700">
                                  {g.id ? g.codice : tTesto("Senza commessa")}
                                </span>
                              )}
                              {g.cestino && (
                                <span className="rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                                  {tTesto("commessa nel cestino")}
                                </span>
                              )}
                              {g.descrizione && (
                                <span className="min-w-0 truncate text-xs text-muted-foreground">
                                  {g.descrizione}
                                </span>
                              )}
                              <span className="ml-auto shrink-0 pl-3 text-xs text-slate-600">
                                {g.ordini.length === 1 ? tTesto("{n} ordine", { n: 1 }) : tTesto("{n} ordini", { n: g.ordini.length })}
                                {g.daMandare > 0 && (
                                  <span className="ml-2 text-amber-700">{tTesto("{daMandare} da mandare", { daMandare: String(g.daMandare ?? "") })}</span>
                                )}
                                {g.inRitardo > 0 && (
                                  <span className="ml-2 font-semibold text-destructive">{tTesto("{inRitardo} in ritardo", { inRitardo: String(g.inRitardo ?? "") })}</span>
                                )}
                                <span className="ml-3" title={tTesto("Valore degli ordini ricevuti sul totale impegnato")}>
                                  {g.impegnato > 0
                                    ? tTesto("{valore}% arrivato", { valore: Math.round((g.arrivato / g.impegnato) * 100) })
                                    : "—"}
                                </span>
                                {vedeCosti && (
                                  <span className="ml-3 font-semibold tabular-nums text-slate-900" title={tTesto("Impegnato: ordini mandati, senza bozze e annullati")}>
                                    {formatCurrency(g.impegnato)}
                                  </span>
                                )}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {aperto && colonneOda.ordina(g.ordini).map(rigaOrdine)}
                      </Fragment>
                    );
                  })}
            </tbody>
          </OperationalTable>
          </div>
          <nav
            aria-label={tTesto("Pagine ordini di acquisto")}
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 py-2 text-xs text-slate-500",
              vista !== "elenco" && "hidden",
            )}
          >
            <span>{tTesto("{paginaElenco}–{valore} di {n} OdA · le esportazioni includono tutti i risultati filtrati", { paginaElenco: (paginaElenco - 1) * 25 + 1, valore: Math.min(paginaElenco * 25, filtered.length), n: filtered.length })}</span>
            {pagineElenco > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={paginaElenco === 1}
                  onClick={() =>
                    imposta("oda_pagina", String(paginaElenco - 1))
                  }
                >
                  {tTesto("Precedenti")}
                </Button>
                <span>
                  {paginaElenco} / {pagineElenco}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={paginaElenco === pagineElenco}
                  onClick={() =>
                    imposta("oda_pagina", String(paginaElenco + 1))
                  }
                >
                  {tTesto("Successivi")}
                </Button>
              </div>
            )}
          </nav>
        </>
      )}

      {importDocumentOpen && <NuovoOdaCommessaDialog open onOpenChange={setImportDocumentOpen} orderId={newOrderId} items={[]} initialOrigine="documento" />}
      {/* New OdA Dialog */}
      <Dialog open={newOpen} onOpenChange={(open) => { if (!create.isPending) setNewOpen(open); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{tTesto("Nuovo ordine d’acquisto")}</DialogTitle>
            <DialogDescription>{tTesto("Scegli come acquisti e il fornitore. Nel passaggio successivo aggiungi articoli, quantità e prezzi.")}</DialogDescription>
          </DialogHeader>
          <Button type="button" variant="outline" className="justify-start" onClick={() => { setNewOpen(false); setImportDocumentOpen(true); }}>
            <FileSpreadsheet className="mr-2 h-4 w-4" />{tTesto("Importa da PDF, foto o Excel / CSV")}
          </Button>
          <div className="space-y-4">
            {/* Prima domanda: come stai ordinando. Decide i passaggi che
                l'ordine dovra' fare — chi compra al banco ha gia' la merce e
                non deve passare per "inviato" e "confermato".
                Riquadri con icona invece di cinque paragrafi in colonna: la
                spiegazione lunga compare solo per quello scelto, cosi' la
                scelta si legge in un colpo d'occhio e il resto del form non
                finisce sotto la piega. */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">{tTesto("1. Come acquisti?")}</h3>
              <div className="grid grid-cols-2 gap-2">
                {ODA_ORIGINI.map((o) => {
                  const info = ODA_ORIGINE_INFO[o];
                  const Icona = info.icona;
                  const scelta = newOrigine === o;
                  return (
                    <button
                      key={o}
                      type="button"
                      onClick={() => { setNewOrigine(o); setNewRiferimento(""); if (o === "negozio") setNewDelivery(""); }}
                      aria-pressed={scelta}
                      className={cn(
                        "relative flex items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2",
                        // L'acquisto al banco e' l'unico che chiude tutto in un
                        // passaggio: sta su una riga sua, non spaiato in fondo.
                        o === "negozio" && "col-span-2",
                        scelta
                          ? "border-orange-400 bg-orange-50 ring-2 ring-orange-200 shadow-sm"
                          : "border-slate-200 hover:border-slate-300 hover:bg-slate-50",
                      )}
                    >
                      <Icona
                        className={cn(
                          "mt-0.5 h-4 w-4 shrink-0",
                          scelta ? "text-orange-600" : "text-slate-400",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block text-sm font-semibold leading-tight",
                          scelta ? "text-orange-900" : "text-slate-700",
                        )}
                      >
                        {tTesto(info.titoloBreve)}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-slate-500">{tTesto(({ email: "Da inviare via email al fornitore", telefono: "Già concordato a voce o per messaggio", portale: "Già acquistato sul sito del fornitore", documento: "Da registrare da PDF o modulo firmato", negozio: "Già acquistato e ritirato in negozio" })[o])}</span>
                      </span>
                      {scelta && (
                        <Check className="h-3.5 w-3.5 ml-auto shrink-0 text-orange-600" />
                      )}
                    </button>
                  );
                })}
              </div>
              {newOrigine && (
                <p className="text-xs text-slate-500 leading-snug pt-0.5">
                  {ODA_ORIGINE_INFO[newOrigine].descrizione}
                </p>
              )}
            </div>
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-900">{tTesto("2. Fornitore e commessa")}</h3>
            <div className="space-y-2">
              <Label>{tTesto("Commessa")} <span className="font-normal text-slate-400">{tTesto("· facoltativa")}</span></Label>
              <CommessaCombobox value={newOrderId} onChange={setNewOrderId} />
              <p className="text-[11px] text-slate-500">
                {tTesto("Collega il cantiere per attribuirgli il costo, oppure lascia «Acquisto generico».")}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="nuovo-oda-fornitore">{tTesto("Fornitore")} <span className="font-normal text-slate-400">{tTesto("· obbligatorio")}</span></Label>
              <FornitoreCombobox fornitori={suppliers} value={newSupplierId} onChange={setNewSupplierId} isLoading={suppliersLoading} isError={suppliersError} onRetry={() => void refetchSuppliers()}/>

            </div>
            </div>
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-900">3. {newOrigine === "negozio" ? tTesto("Riferimento e magazzino") : tTesto("Consegna e riferimenti")} <span className="font-normal text-slate-400">{tTesto("· facoltativi")}</span></h3>
            <CampoNumeroNuovoOda
              supplierId={newSupplierId || null}
              value={newNumero.scritto}
              onChange={(scritto, anteprima) => setNewNumero({ scritto, anteprima })}
            />
            {/* Chi ha comprato online o al banco ha gia' un numero d'ordine o
                uno scontrino: chiederlo qui evita di doverlo cercare dopo. */}
            {newOrigine && ODA_ORIGINE_INFO[newOrigine].riferimentoLabel && (
              <div className="space-y-2">
                <Label>{tTesto("{riferimentoLabel} (opzionale)", { riferimentoLabel: String(ODA_ORIGINE_INFO[newOrigine].riferimentoLabel ?? "") })}</Label>
                <Input
                  value={newRiferimento}
                  onChange={(e) => setNewRiferimento(e.target.value)}
                  placeholder={tTesto("Es. 2026-A-4471")}
                />
              </div>
            )}
            {/* Al banco la merce e' gia' arrivata: chiedere quando la
                consegneranno non ha senso. */}
            {newOrigine !== "negozio" && (
              <div className="space-y-2">
                <Label htmlFor="nuovo-oda-consegna">{tTesto("Data di consegna prevista")}</Label>
                <Input
                  id="nuovo-oda-consegna"
                  type="date"
                  value={newDelivery}
                  onChange={(e) => setNewDelivery(e.target.value)}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>
                {newOrigine === "negozio"
                  ? tTesto("Magazzino in cui scaricare")
                  : tTesto("Magazzino di destinazione (opzionale)")}
              </Label>
              <WarehouseSelect
                value={newWarehouseId}
                onChange={setNewWarehouseId}
                nullable
                placeholder={tTesto("Magazzino predefinito")}
              />
            </div>
            </div>
            {newOrigine && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600" aria-live="polite">{tTesto("Prossimo passo: aggiungi gli articoli, poi «{azione}».", { azione: String(ODA_ORIGINE_INFO[newOrigine].azione ?? "") })}</p>
            )}
          </div>
          <DialogFooter className="border-t border-slate-100 pt-4 sm:items-center">
            {(!newSupplierId || !newOrigine) && <p className="mr-auto text-xs text-slate-500" role="status">{!newOrigine ? tTesto("Scegli come acquisti per continuare.") : tTesto("Seleziona il fornitore per continuare.")}</p>}
            <Button variant="outline" disabled={create.isPending} onClick={() => setNewOpen(false)}>
              {tTesto("Annulla")}
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!newSupplierId || !newOrigine || create.isPending}
            >
              {create.isPending ? tTesto("Creazione…") : tTesto("Crea e aggiungi articoli")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
