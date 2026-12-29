import { compileDocumentSearch, prepareDocumentSearchFields } from "@/lib/search/documentTextSearch";
import { campiRicercaBolla } from "@/lib/ddt/ricercaBolle";
import { quantitaOmogenea } from "@/lib/ddt/quantitaPerUnita";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { TestataScheda, BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { OperationalDateRange } from "@/components/orders/OperationalDateRange";
import { useOperationalDeletion } from "@/hooks/useOperationalDeletion";
import { OperationalExtraFilters } from "@/components/orders/OperationalExtraFilters";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { PipelineCardHeading } from "@/components/orders/PipelineDrag";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import {
  useOperationalArchive,
  inOperationalScope,
} from "@/hooks/useOperationalArchive";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalArchive } from "@/components/orders/OperationalArchive";
import { OperationalTable } from "@/components/orders/OperationalTable";
import { usePipelineTransition } from "@/hooks/usePipelineTransition";
// ============================================================================
// DDTRicezioneList — Vista globale dei DDT fornitori (UX procedurale)
// ----------------------------------------------------------------------------
// Tab usata dentro OrdersList.tsx accanto a "Ordini d'Acquisto".
// Include:
//   • Header + KPI con evidenza non conformità / da verificare
//   • Filtro pill mobile-first (tutti/atteso/parziale/ricevuto/verificato/non_conforme)
//   • Card mobile con allegati mini-icon + DDTStatusBadge
//   • Tabella desktop con colonna corriere + allegati
//   • Dialog Nuovo DDT → wizard procedurale 3 step
// ============================================================================

import { Fragment, type ReactNode, useCallback, useMemo, useState } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  FileCheck,
  Plus,
  Search,
  Truck,
  Warehouse as WarehouseIcon,
  FileText,
  ArrowRight,
  ArrowLeft,
  AlertTriangle,
  Paperclip,
  ChevronDown,
  FileSpreadsheet,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  useDDTRicezioneList,
  type DDTStato,
  type DDTRicezioneWithJoins,
} from "@/hooks/useDDTRicezione";
import { useBolleNonFatturate, useDiscordanzeBolle } from "@/hooks/useControlliBolle";
import { useArrivoBolle } from "@/hooks/useStatoConfermaBolle";
import {
  DDTStatusBadge,
  metaStatoDDT,
} from "@/components/ddt/DDTStatusBadge";
import { type ArrivoBolla } from "@/lib/ddt/arrivoBolla";
import { conSigla } from "@/lib/orders/conSigla";
import { NewDDTDialog } from "@/components/ddt/NewDDTDialog";
import { RevisioneDocumento, RiepilogoInviiWhatsApp, RigaDocumentoInIngresso, StatoDocumentoInIngresso, VocaleDocumento, nomeDocumentoInIngresso } from "@/components/ddt/DocumentiInIngresso";
import { useIsMobile } from "@/hooks/use-mobile";
import { AvvisoPossibileDuplicatoDDT } from "@/components/ddt/AvvisoPossibileDuplicatoDDT";
import { useDocumentiInIngresso } from "@/hooks/useDocumentiInIngresso";
import { OriginaliConfronto } from "@/components/fatturazione/OriginaliConfronto";
import { originaliBolla } from "@/lib/fatturazione/originaliConfronto";
import { STATO_DOCUMENTO } from "@/hooks/useDocumentiDDT";
import type { DocumentoPersistente } from "@/lib/ddt/documentiPersistenti";
import { BolleInBloccoDialog } from "@/components/ddt/BolleInBloccoDialog";
import { ConfermaInBloccoDialog } from "@/components/ddt/ConfermaInBloccoDialog";
import { exportToCSV, exportToXLSX } from "@/lib/csvExport";
import { useToast } from "@/hooks/use-toast";
import { OperationalViewSwitch } from "@/components/orders/OperationalViewSwitch";

// ── Commessa e fornitore di una bolla ───────────────────────────────────────
// Dal 29/10/2026 stanno sulla bolla stessa: una bolla senza ordine d'acquisto
// li ha SOLO lì. Si legge prima la colonna propria, poi, per le bolle vecchie,
// il giro attraverso l'ODA. Scritto una volta: filtri, ricerca, ordinamento,
// esportazione e tabella devono dire tutti la stessa cosa.
const commessaIdDi = (d: DDTRicezioneWithJoins) =>
  d.order_id ?? d.purchase_orders?.order_id ?? null;
const commessaCodiceDi = (d: DDTRicezioneWithJoins) =>
  d.orders?.order_code ?? d.purchase_orders?.orders?.order_code ?? null;
const fornitoreIdDi = (d: DDTRicezioneWithJoins) =>
  d.supplier_id ?? d.purchase_orders?.supplier_id ?? null;
const fornitoreNomeDi = (d: DDTRicezioneWithJoins) =>
  d.suppliers?.name ?? d.purchase_orders?.suppliers?.name ?? null;
import {
  OperationalBoard,
  OperationalPagination,
} from "@/components/orders/OperationalBoard";
import { usePermissions } from "@/hooks/usePermissions";
import { idBollaValido } from "../../../shared/aiAttivita";
import { haQuantitaRicevutaDDT,
  riepilogoQuantitaDDT,
  destinazioneConsegneDDT,
  magazziniConsegneDDT,
} from "@/lib/ddt/riepilogoConsegne";
import {
  inOperationalPeriod,
  operationalPage,
  operationalPeriod,
  updateOperationalParams,
} from "@/lib/orders/operationalFilters";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

type FilterKey = "tutti" | "da_registrare" | DDTStato;
type SortDirection = "asc" | "desc";
type DDTSortKey =
  | "numero"
  | "data"
  | "fornitore"
  | "corriere"
  | "magazzino"
  | "allegati"
  | "quantita"
  | "stato";

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "tutti", label: "Tutti" },
  { key: "da_registrare", label: "Da registrare" },
  { key: "atteso", label: "In arrivo" },
  { key: "parziale", label: "Parziali" },
  { key: "ricevuto", label: "Ricevuti da verificare" },
  { key: "verificato", label: "Verificate" },
  { key: "non_conforme", label: "Non conformi" },
];

function getSortValue(d: DDTRicezioneWithJoins, key: DDTSortKey, arrivo: ArrivoBolla) {
  const po = d.purchase_orders;
  switch (key) {
    case "numero":
      return d.numero_ddt;
    case "data":
      return new Date(d.data_ricezione ?? 0).getTime();
    case "fornitore":
      return fornitoreNomeDi(d) ?? po?.oda_number ?? "";
    case "corriere":
      return d.corriere ?? "";
    case "magazzino":
      return magazziniConsegneDDT(d);
    case "allegati":
      return (d.attachments?.length ?? 0) + (d.ddt_file_url ? 1 : 0);
    case "quantita":
      if (!d.ricezione_esplicita && !d.consegne?.length) {
        if (!d.righe_quantita?.length) return Number(d.quantita_ricevuta ?? 0);
        const omogenea = quantitaOmogenea(d.righe_quantita);
        if (omogenea !== null) return omogenea;
      }
      return riepilogoQuantitaDDT(d);
    case "stato":
      return metaStatoDDT(d.stato, arrivo).label;
    default:
      return "";
  }
}

function compareSortValues(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""), "it", {
    numeric: true,
    sensitivity: "base",
  });
}

function SortIcon({
  active,
  direction,
}: {
  active: boolean;
  direction: SortDirection;
}) {
  if (!active) return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
  return direction === "asc" ? (
    <ArrowUp className="h-3.5 w-3.5" />
  ) : (
    <ArrowDown className="h-3.5 w-3.5" />
  );
}

function SortableTh({
  label,
  active,
  direction,
  onClick,
  align = "left",
}: {
  label: string;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  align?: "left" | "center" | "right";
}) {
  return (
    <th
      scope="col"
      aria-sort={
        active ? (direction === "asc" ? "ascending" : "descending") : "none"
      }
      className={cn(
        "p-3 font-medium",
        align === "left" && "text-left",
        align === "center" && "text-center",
        align === "right" && "text-right",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex items-center gap-1 align-middle font-semibold transition-colors hover:text-foreground",
          align === "center" && "justify-center",
          align === "right" && "justify-end",
        )}
      >
        {label}
        <SortIcon active={active} direction={direction} />
      </button>
    </th>
  );
}

export default function DDTRicezioneList() {
  const [params] = useSearchParams();
  const permissions = usePermissions();
  const canCreate =
    !permissions.solaLettura &&
    (permissions.canEditWarehouse ||
      permissions.canManagePurchasing ||
      permissions.canEditOrders ||
      permissions.isAdmin);
  const documentoId = params.get("ddt_documento");
  return idBollaValido(documentoId)
    ? <DocumentoDDTCollegato key={documentoId} id={documentoId} canCreate={canCreate} />
    : <ElencoDDT canCreate={canCreate} />;
}

function DocumentoDDTCollegato({ id, canCreate }: { id: string; canCreate: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const ingresso = useDocumentiInIngresso(canCreate, id);
  const documento = ingresso.query.data?.find(j => j.id === id);
  const duplicato = ingresso.duplicati.get(id);
  const letturaDoc = ingresso.letture.get(id);
  const mittente = ingresso.mittenti.get(documento?.created_by ?? "");
  const [vista, setVista] = useState<"modifica" | "originale" | null>(null);
  const stato = documento?.status;
  const puoLeggere = canCreate && (stato === "da_leggere" || stato === "error");
  const puoCompilare = canCreate && (stato === "review" || puoLeggere);
  const mostraEditor = puoCompilare && (vista === "modifica" || (vista === null && stato === "review"));
  if (documento?.status === "registered" && documento.ddt_id) {
    return <Navigate to={`/azienda/ddt/${documento.ddt_id}`} replace />;
  }

  return (
    <section aria-labelledby="bolla-collegata" className="space-y-4 pb-6">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-3 sm:p-4">
        <div className="flex min-w-0 items-start gap-2">
          <Button asChild variant="ghost" size="icon" className="shrink-0">
            <Link aria-label={t("Tutte le bolle")} to="/azienda/ordini?tab=ddt"><ArrowLeft className="size-4" aria-hidden="true" /></Link>
          </Button>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 id="bolla-collegata" className="text-lg font-bold sm:text-xl">{letturaDoc?.numero ? conSigla(t("Bolla"), letturaDoc.numero) : t("Bolla in ingresso")}</h1>
              {stato && <StatoDocumentoInIngresso stato={stato} />}
            </div>
            {documento && <p className="text-xs text-muted-foreground">
              {letturaDoc?.fornitore && <><span className="font-medium text-foreground">{letturaDoc.fornitore}</span>{" · "}</>}
              {documento.source === "whatsapp" ? "WhatsApp" : documento.source === "campo" ? t("App cantiere") : t("Caricamento ufficio")}
              {mittente ? ` · ${mittente}` : ""}{" · "}{new Date(documento.created_at).toLocaleDateString(intlCampo())}
            </p>}
          </div>
        </div>
        {documento && <div className="flex flex-wrap gap-2">
          {puoLeggere && !mostraEditor && (
            <Button variant="outline" size="sm" disabled={ingresso.riprovando === id} onClick={() => {
              setVista(null);
              void ingresso.riprova(documento);
            }}>{stato === "error" ? t("Rileggi con l’AI") : t("Leggi con l’AI")}</Button>
          )}
          {puoCompilare && (
            <Button size="sm" variant={mostraEditor ? "outline" : "default"}
              onClick={() => setVista(mostraEditor ? "originale" : "modifica")}>
              {mostraEditor ? t("Solo originale") : stato === "review" ? t("Controlla e registra") : t("Compila a mano")}
            </Button>
          )}
        </div>}
      </header>
      {ingresso.query.isLoading && <p role="status" className="text-sm text-muted-foreground">{t("Caricamento della bolla…")}</p>}
      {ingresso.query.isError && <div className="flex items-center gap-2">
        <p role="alert" className="text-sm text-destructive">{t("Caricamento della bolla non riuscito.")}</p>
        <Button size="sm" variant="outline" onClick={() => void ingresso.query.refetch()}>{t("Riprova")}</Button>
      </div>}
      {!ingresso.query.isLoading && !ingresso.query.isError && !documento && (
        <p role="status" className="text-sm text-muted-foreground">{t("Bolla non disponibile per questa utenza.")}</p>
      )}
      {documento && (
        <>
          {duplicato && <AvvisoPossibileDuplicatoDDT duplicato={duplicato} />}
          {documento.whatsapp_voice_message_id && (
            <VocaleDocumento companyId={documento.company_id} messageId={documento.whatsapp_voice_message_id} />
          )}
          {documento.last_error && <p className="text-sm text-destructive">{documento.last_error}</p>}
          {stato === "split" && !!documento.split_ids?.length && (
            <div className="space-y-2 rounded-lg border bg-card p-4">
              <p className="text-sm font-medium">{t("Bolle ricavate dal PDF")}</p>
              <ul className="flex flex-wrap gap-2">
                {documento.split_ids.filter(idBollaValido).map((figlio, i) => (
                  <li key={figlio}>
                    <Button asChild size="sm" variant="outline">
                      <Link to={`/azienda/ordini?tab=ddt&ddt_documento=${figlio}`}>{t("Apri bolla {i}", { i: i + 1 })}</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {mostraEditor ? (
            <RevisioneDocumento documento={documento} incorporata onClose={() => setVista("originale")}
              onRegistrata={ddtId => navigate(`/azienda/ddt/${ddtId}`, { replace: true })} />
          ) : (
            <section aria-label={t("Bolla originale")} className="rounded-xl border bg-card p-3 sm:p-4">
              <h2 className="mb-2 text-sm font-semibold">{t("Bolla originale")}</h2>
              <OriginaliConfronto companyId={documento.company_id} files={originaliBolla(documento.company_id, {}, [documento])} />
            </section>
          )}
        </>
      )}
    </section>
  );
}

function ElencoDDT({ canCreate }: { canCreate: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  useOperationalViewMemory("ddt", [
    "ddt_vista",
    "ddt_ambito",
    "ddt_cerca",
    "ddt_stato",
    "ddt_commessa",
    "ddt_fornitore",
    "ddt_periodo", "ddt_da", "ddt_a",
    "ddt_focus",
  ], { restoreView: false });
  const update = (values: Record<string, string | null>) =>
    setParams(
      updateOperationalParams(
        params,
        "ddt",
        "stato" in values || "focus" in values
          ? { ...values, ambito: "all" }
          : values,
      ),
      {
        replace: true,
      },
    );
  const rawTab = params.get("ddt_stato") ?? "tutti";
  const idInvio = params.get("ddt_invio");
  const invioSelezionato = idBollaValido(idInvio) ? idInvio : undefined;
  const tab: FilterKey = FILTERS.some((f) => f.key === rawTab)
    ? (rawTab as FilterKey)
    : "tutti";
  const setTab = (v: FilterKey) =>
    update({ stato: v, focus: null, invio: null, ambito: "all" });
  const search = params.get("ddt_cerca") ?? "";
  const setSearch = (v: string) => update({ cerca: v });
  // Sul telefono le colonne affiancate non ci stanno: sempre l'elenco, a righe.
  const telefono = useIsMobile(640);
  const view = !telefono && params.get("ddt_vista") === "pipeline" ? "pipeline" : "elenco";
  const archive = useOperationalArchive(
    "ddt_ambito",
    params.has("ddt_stato") || view === "elenco" ? "all" : "active",
  );
  const focus = ["pendenti", "verifica", "da_confermare", "non_tornano", "non_fatturate"].includes(params.get("ddt_focus") ?? "")
    ? params.get("ddt_focus")
    : "";
  const filterOrder = params.get("ddt_commessa") ?? "all";
  const filterSupplier = params.get("ddt_fornitore") ?? "all";
  const filterPeriodo = operationalPeriod(params.get("ddt_periodo"));
  const dateFrom = params.get("ddt_da") ?? "";
  const dateTo = params.get("ddt_a") ?? "";
  const setFilterOrder = (v: string) => update({ commessa: v });
  const setFilterSupplier = (v: string) => update({ fornitore: v });
  const setFilterPeriodo = (v: string) => update({ periodo: v });
  const [newOpen, setNewOpen] = useState(false);
  const [bloccoOpen, setBloccoOpen] = useState(false);
  const [confermaBloccoOpen, setConfermaBloccoOpen] = useState(false);
  const movement = usePipelineTransition({ kind: "ddt", enabled: canCreate });
  const ingresso = useDocumentiInIngresso(canCreate, undefined, invioSelezionato);
  const [unaSettimanaFa] = useState(() => Date.now() - 7 * 86_400_000);

  const [sort, setSort] = useState<{
    key: DDTSortKey;
    direction: SortDirection;
  }>({
    key: "data",
    direction: "desc",
  });

  const {
    data: datiDdt,
    isLoading: caricaDdt,
    isError: erroreDdt,
    refetch,
    searchAccessState = "ready",
  } = useDDTRicezioneList({ searchContents: !!search.trim() });
  const verificaPermessi = !!search.trim() && searchAccessState === "loading";
  const errorePermessi = !!search.trim() && (searchAccessState === "error" || searchAccessState === "denied");
  const isLoading = caricaDdt || verificaPermessi;
  const isError = erroreDdt || errorePermessi;
  // L1, 07/12/2026: le bolle con merce arrivata e non ancora confermata (né giacenza né
  // materiale della commessa). Lo stato lo calcola il database (ddt_stato_conferma).
  const { stati: statiConferma, arrivoDi: arrivoDiId, inLettura: statiInLettura, errore: statiNonLetti, riprova: rileggiStati } = useArrivoBolle();
  const conMerceDaConfermare = (id: string) => (statiConferma?.get(id)?.righe_aperte ?? 0) > 0;
  // La testata resta «atteso» anche a merce confermata: l'etichetta dice quello che è successo davvero.
  const arrivoDi = useCallback((d: DDTRicezioneWithJoins) => arrivoDiId(d.id, !!d.consegne?.length), [arrivoDiId]);
  // L5, 07/12/2026: bolle che non tornano con la fattura e bolle arrivate e mai fatturate.
  const discordanze = useDiscordanzeBolle();
  const nonFatturate = useBolleNonFatturate();
  const euroNonTornano = useMemo(() => {
    const m = new Map<string, number>();
    const righe = Array.isArray(discordanze.data) ? discordanze.data : [];
    for (const d of righe) for (const id of d.ddt_ids ?? []) m.set(id, (m.get(id) ?? 0) + Number(d.differenza_euro ?? 0));
    return m;
  }, [discordanze.data]);
  const bolleNonTornano = useMemo(() => new Set(euroNonTornano.keys()), [euroNonTornano]);
  const euro = (n: number) => n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const segnaleControlli = (id: string) => {
    const e = euroNonTornano.get(id);
    const nf = nonFatturate.data?.get(id);
    if (e == null && !nf) return null;
    return (
      <span className="block text-[11px] leading-tight text-orange-800">
        {e != null && (e >= 0
          ? t("Fattura non torna: {e} in più", { e: euro(e) })
          : t("Fattura non torna: {e} in meno", { e: euro(-e) }))}
        {e != null && nf && " · "}
        {nf && (nf.fattura_citata
          ? t("Mai fatturata ({g} gg) · la cita la fattura {f}", { g: nf.giorni, f: nf.fattura_citata })
          : t("Mai fatturata ({g} gg)", { g: nf.giorni }))}
      </span>
    );
  };
  const ddtList = useMemo(() => isError || verificaPermessi ? [] : datiDdt ?? [], [datiDdt, isError, verificaPermessi]);
  // 11/11/2026: «Nuovo DDT» non dipende più dagli ordini. La bolla senza ordine
  // si registra già (NewDDTDialog, origine «senza ordine»): chi non usa gli
  // ordini al fornitore, come Bonarrigo con 0 ordini, aveva il pulsante spento.

  const activeFiltersCount = [
    filterOrder !== "all",
    filterSupplier !== "all",
    filterPeriodo !== "tutto",
    !!search,
    tab !== "tutti",
    !!focus,
    !!invioSelezionato,
  ].filter(Boolean).length;
  const clearFilters = () =>
    update({
      commessa: null,
      fornitore: null,
      periodo: null, da: null, a: null,
      cerca: null,
      stato: null,
      focus: null,
      invio: null,
    });
  const stage = (d: (typeof ddtList)[number]) =>
    d.has_damages || d.stato === "non_conforme"
      ? "non_conforme"
      : d.stato === "attesa"
        ? "atteso"
        : d.stato;
  // La fase che si vede in contatori, filtri e colonne: è quella dell'etichetta. `stage` resta lo stato
  // scritto, da cui partono i passaggi.
  const faseVista = (d: (typeof ddtList)[number]) => {
    const fase = stage(d);
    const arrivo = fase === "atteso" ? arrivoDi(d) : null;
    return arrivo === "tutta" ? "verificato" : arrivo === "in_parte" ? "parziale" : fase;
  };
  const moveDocument = (id: string, target: string) => {
    const d = ddtList.find((d) => d.id === id);
    if (d)
      movement.request(
        {
          id: d.id,
          label: d.numero_ddt,
          status: d.stato,
          stage: stage(d),
          href: `/azienda/ddt/${d.id}`,
          damages: d.has_damages,
          quantity: haQuantitaRicevutaDDT(d) ? 1 : 0,
        },
        target,
      );
  };

  // le scelte vengono dalle bolle che ci sono, non da tutta l'anagrafica
  const commesseInElenco = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of ddtList) {
      const id = commessaIdDi(d);
      const codice = commessaCodiceDi(d);
      if (id && codice) m.set(id, codice);
    }
    return [...m.entries()].sort((a, b) =>
      a[1].localeCompare(b[1], "it", { numeric: true }),
    );
  }, [ddtList]);
  const fornitoriInElenco = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of ddtList) {
      const id = fornitoreIdDi(d);
      if (id) m.set(id, fornitoreNomeDi(d) ?? "Fornitore");
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "it"));
  }, [ddtList]);

  // Colonne a scelta (07/12/2026): l'ordinamento resta quello delle teste di prima.
  const colonneDdt = useColonneTabella("ddt_ricevuti", [
    { chiave: "numero", etichetta: t("N° bolla"), fissa: true, ancorata: "inizio" },
    { chiave: "stato", etichetta: t("Stato") },
    { chiave: "data", etichetta: t("Data") },
    { chiave: "fornitore", etichetta: t("Fornitore") },
    { chiave: "oda", etichetta: t("OdA") },
    { chiave: "commessa", etichetta: t("Commessa") },
    { chiave: "corriere", etichetta: t("Corriere") },
    { chiave: "magazzino", etichetta: t("Magazzino") },
    { chiave: "allegati", etichetta: t("Allegati") },
    { chiave: "quantita", etichetta: t("Q.tà") },
    { chiave: "azioni", etichetta: t("Azioni"), fissa: true, ancorata: "fine" },
  ]);
  const chiaviDdt = colonneDdt.colonne.map((c) => c.chiave);

  const handleSort = (key: DDTSortKey) => {
    setSort((current) => ({
      key,
      direction:
        current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  const ricercaDocumento = useMemo(() => compileDocumentSearch(search), [search]);
  const cercaNeiDocumenti = !!search.trim();
  const testiRicerca = useMemo(() => cercaNeiDocumenti
    ? new Map(ddtList.map(d => [d.id, prepareDocumentSearchFields(campiRicercaBolla(d))])) : null,
  [ddtList, cercaNeiDocumenti]);
  const baseFiltered = useMemo(() => {
    let list = ddtList;
    if (search.trim()) list = list.filter((d) => ricercaDocumento.matchesPrepared(testiRicerca?.get(d.id) ?? []));

    if (filterOrder === "none") list = list.filter((d) => !commessaIdDi(d));
    else if (filterOrder !== "all")
      list = list.filter((d) => commessaIdDi(d) === filterOrder);
    if (filterSupplier !== "all") {
      list = list.filter((d) => fornitoreIdDi(d) === filterSupplier);
    }
    list = list.filter((d) =>
      inOperationalPeriod(d.data_ricezione, filterPeriodo, undefined, {da:dateFrom,a:dateTo}),
    );

    return [...list].sort((a, b) => {
      const result = compareSortValues(
        getSortValue(a, sort.key, arrivoDi(a)),
        getSortValue(b, sort.key, arrivoDi(b)),
      );
      return sort.direction === "asc" ? result : -result;
    });
  }, [ddtList, search, ricercaDocumento, testiRicerca, filterOrder, filterSupplier, filterPeriodo, dateFrom, dateTo, sort, arrivoDi]);
  const filtered = baseFiltered.filter(
    (d) =>
      !invioSelezionato &&
      (tab === "tutti" || faseVista(d) === tab) &&
      inOperationalScope(faseVista(d) === "verificato", archive.scope) &&
      (!focus ||
        (focus === "pendenti"
          ? ["atteso", "parziale"].includes(faseVista(d))
          : focus === "da_confermare"
            ? conMerceDaConfermare(d.id)
            : focus === "non_tornano"
              ? bolleNonTornano.has(d.id)
              : focus === "non_fatturate"
                ? !!nonFatturate.data?.has(d.id)
                : stage(d) === "ricevuto")),
  );
  const pendingBase = ingresso.documenti.filter((j) => {
    if (archive.scope === "history" || filterSupplier !== "all" || focus === "pendenti" || focus === "da_confermare")
      return false;
    if (filterOrder === "none" && j.order_id) return false;
    if (
      filterOrder !== "all" &&
      filterOrder !== "none" &&
      j.order_id !== filterOrder
    )
      return false;
    if (!inOperationalPeriod(j.created_at, filterPeriodo, undefined, {da:dateFrom,a:dateTo})) return false;
    const l = ingresso.letture.get(j.id);
    return ricercaDocumento.matches([
      ...j.files.map((f) => f.name), STATO_DOCUMENTO[j.status], j.source,
      l?.numero ?? "", l?.fornitore ?? "", l?.corriere ?? "", l?.ordine ?? "", ...(l?.righe.map((x) => x.descrizione) ?? []),
      ingresso.commesse.get(j.order_id ?? "") ?? "", ingresso.mittenti.get(j.created_by ?? "") ?? "",
    ]);
  });
  const daConfermare = baseFiltered.filter((d) => conMerceDaConfermare(d.id)).length;
  const nonTornano = baseFiltered.filter((d) => bolleNonTornano.has(d.id)).length;
  const mai_fatturate = baseFiltered.filter((d) => nonFatturate.data?.has(d.id)).length;
  // Lette e mai confermate: finché restano qui la merce non risulta arrivata. Si contano senza filtri.
  const ferme = ingresso.documenti.filter(j => j.status === "review" && Date.parse(j.created_at) < unaSettimanaFa).length;
  const pendingDaVerificare = pendingBase.filter(j => ["review", "da_leggere", "error"].includes(j.status));
  // I filtri sulle bolle registrate (merce da confermare, controlli con la fattura) non
  // riguardano i documenti ancora da leggere: con quei filtri l'elenco li nasconde.
  const pending = focus === "da_confermare" || focus === "non_tornano" || focus === "non_fatturate"
    ? []
    : tab === "ricevuto" || focus === "verifica"
    ? pendingDaVerificare
    : ["tutti", "da_registrare"].includes(tab) ? pendingBase : [];
  type ListRow =
    | { tipo: "ddt"; ddt: DDTRicezioneWithJoins }
    | { tipo: "documento"; documento: DocumentoPersistente };
  const rows: ListRow[] = [
    ...filtered.map((ddt): ListRow => ({ tipo: "ddt", ddt })),
    ...pending.map((documento): ListRow => ({ tipo: "documento", documento })),
  ];
  const rowSortValue = (r: ListRow) =>
    r.tipo === "ddt"
      ? getSortValue(r.ddt, sort.key, arrivoDi(r.ddt))
      : sort.key === "data"
        ? new Date(r.documento.created_at).getTime()
        : sort.key === "numero"
          ? ingresso.letture.get(r.documento.id)?.numero ?? r.documento.files[0]?.name
          : sort.key === "stato"
            ? STATO_DOCUMENTO[r.documento.status]
            : sort.key === "fornitore"
              ? ingresso.letture.get(r.documento.id)?.fornitore ?? ""
              : sort.key === "corriere"
                ? ingresso.letture.get(r.documento.id)?.corriere ?? ""
                : sort.key === "allegati" ? r.documento.files.length : "";
  rows.sort(
    (a, b) =>
      compareSortValues(rowSortValue(a), rowSortValue(b)) *
      (sort.direction === "asc" ? 1 : -1),
  );
  const page = operationalPage(params.get("ddt_pagina"), rows.length);
  const visibleRows = rows.slice((page - 1) * 25, page * 25);
  const selection = useOperationalDeletion("ddt", visibleRows.flatMap(row => {
    if (row.tipo !== "ddt") return [];
    const d = row.ddt;
    return [{ id: d.id, label: d.numero_ddt, href: `/azienda/ddt/${d.id}`,
      phase: { id: d.id, label: d.numero_ddt, href: `/azienda/ddt/${d.id}`, status: d.stato, stage: stage(d), damages: d.has_damages, quantity: haQuantitaRicevutaDDT(d) ? 1 : 0 },
      values: { fornitore: fornitoreNomeDi(d) ?? "", commessa: commessaCodiceDi(d) ?? "", oda: d.purchase_orders?.oda_number ?? "", data: d.data_ricezione ?? "", stato: metaStatoDDT(d.stato, arrivoDi(d)).label, quantita: riepilogoQuantitaDDT(d) },
    }];
  }), canCreate && view === "elenco", {
    filename: "ddt", columns: [{ key: "documento", label: "N° bolla" }, { key: "fornitore", label: "Fornitore" }, { key: "commessa", label: "Commessa" }, { key: "oda", label: "OdA" }, { key: "data", label: "Data" }, { key: "stato", label: "Stato" }, { key: "quantita", label: "Quantità" }],
  });

  // Export
  const buildExportRows = () => {
    return filtered.map((d) => {
      const po = d.purchase_orders;
      return {
        numero_ddt: d.numero_ddt,
        data: d.data_ricezione
          ? format(new Date(d.data_ricezione), "dd/MM/yyyy")
          : "",
        oda: po?.oda_number ?? "",
        supplier: fornitoreNomeDi(d) ?? "",
        order_code: commessaCodiceDi(d) ?? "",
        corriere: d.corriere ?? "",
        autista: d.autista_nome ?? "",
        stato: metaStatoDDT(d.stato, arrivoDi(d)).label,
        quantita: riepilogoQuantitaDDT(d),
        destinazione: destinazioneConsegneDDT(d),
        magazzino: magazziniConsegneDDT(d),
        has_damages: d.has_damages || d.stato === "non_conforme" ? "Sì" : "No",
        attachments_count: String(
          (d.attachments?.length ?? 0) + (d.ddt_file_url ? 1 : 0),
        ),
      };
    });
  };

  const exportColumns = useMemo(
    () => [
      { key: "numero_ddt", label: "N° bolla" },
      { key: "data", label: "Data" },
      { key: "oda", label: "N° OdA" },
      { key: "supplier", label: "Fornitore" },
      { key: "order_code", label: "Ordine Cliente" },
      { key: "corriere", label: "Corriere" },
      { key: "autista", label: "Autista" },
      { key: "stato", label: "Stato" },
      { key: "quantita", label: "Q.tà Ricevuta" },
      { key: "destinazione", label: "Destinazione" },
      { key: "magazzino", label: "Magazzino" },
      { key: "has_damages", label: "Non conforme" },
      { key: "attachments_count", label: "N. Allegati" },
    ],
    [],
  );

  // Si aspetta di sapere cosa è già arrivato. Se non si riesce a leggerlo, il foglio dice «Stato non letto».
  const nienteEsportazione = isError || isLoading || statiInLettura || !filtered.length;
  const exportCSV = () => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: t("Nessuna bolla da esportare"), variant: "destructive" });
      return;
    }
    exportToCSV(
      rows,
      exportColumns,
      `ddt-${format(new Date(), "yyyy-MM-dd")}.csv`,
    );
    toast({ title: t("CSV esportato — {n} bolle", { n: rows.length }) });
  };

  const exportXLSX = async () => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: t("Nessuna bolla da esportare"), variant: "destructive" });
      return;
    }
    await exportToXLSX(
      rows,
      exportColumns,
      `ddt-${format(new Date(), "yyyy-MM-dd")}.xlsx`,
    );
    toast({ title: t("Excel esportato — {n} bolle", { n: rows.length }) });
  };

  const exportPDF = async () => {
    const rows = buildExportRows();
    if (rows.length === 0) {
      toast({ title: t("Nessuna bolla da esportare"), variant: "destructive" });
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
      doc.text("Bolle / DDT fornitori", 40, 40);
      doc.setFontSize(9);
      doc.text(
        `Esportato il ${format(new Date(), "dd/MM/yyyy HH:mm")} — ${rows.length} bolle`,
        40,
        56,
      );

      const cols = [
        { key: "numero_ddt", label: "N° bolla", w: 70 },
        { key: "data", label: "Data", w: 60 },
        { key: "supplier", label: "Fornitore", w: 140 },
        { key: "oda", label: "OdA", w: 60 },
        { key: "corriere", label: "Corriere", w: 90 },
        { key: "stato", label: "Stato", w: 80 },
        { key: "quantita", label: "Q.tà", w: 50, align: "right" as const },
        { key: "has_damages", label: "NC", w: 40 },
        {
          key: "attachments_count",
          label: "All.",
          w: 40,
          align: "right" as const,
        },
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
            doc.text(trimmed, x + c.w - 4, y, { align: "right" });
          } else {
            doc.text(trimmed, x + 4, y);
          }
          x += c.w;
        });
        y += 13;
      });

      doc.save(`ddt-${format(new Date(), "yyyy-MM-dd")}.pdf`);
      toast({ title: t("PDF esportato — {n} bolle", { n: rows.length }) });
    } catch (e) {
      toast({
        title: t("Errore export PDF"),
        description: e instanceof Error ? e.message : t("Generazione PDF fallita"),
        variant: "destructive",
      });
    }
  };

  const columns = [
    {
      id: "atteso",
      label: t("In arrivo"),
      hint: t("Merce ancora da ricevere"),
      accent: "border-t-sky-500",
    },
    {
      id: "parziale",
      label: t("Parziali"),
      hint: t("Ricezione da completare"),
      accent: "border-t-orange-500",
    },
    {
      id: "ricevuto",
      label: t("Da verificare"),
      hint: t("Merce ricevuta, controllo da eseguire"),
      accent: "border-t-rose-500",
    },
    {
      id: "verificato",
      label: t("Verificate"),
      hint: t("Controllo completato senza danni segnalati"),
      accent: "border-t-emerald-500",
    },
    {
      id: "non_conforme",
      label: t("Non conformi / danni"),
      hint: t("Difformità o danni da approfondire"),
      accent: "border-t-rose-500",
    },
  ].map((c) => ({ ...c, items: filtered.filter((d) => faseVista(d) === c.id) }));
  const renderCard = (ddt: (typeof ddtList)[number]) => (
    <article
      className={cn(
        "block rounded-lg border border-slate-200 bg-white p-2 shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        stage(ddt) === "non_conforme" && "border-rose-200",
      )}
    >
      <PipelineCardHeading>
        <Link
          to={`/azienda/ddt/${ddt.id}`}
          className="min-w-0 truncate font-mono text-xs font-semibold text-primary"
          title={ddt.numero_ddt}
        >
          {ddt.numero_ddt}
        </Link>
        <DDTStatusBadge stato={ddt.stato} arrivo={arrivoDi(ddt)} size="sm" />
      </PipelineCardHeading>
      <p className="mt-2 text-sm font-medium">
        {fornitoreNomeDi(ddt) ?? t("Fornitore non indicato")}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {ddt.purchase_orders?.oda_number ?? t("Senza ordine d'acquisto")}
      </p>
      <p className="mt-1 text-xs text-primary">
        {commessaCodiceDi(ddt) ?? t("Senza commessa")}
        {` · ${destinazioneConsegneDDT(ddt)}`}
      </p>
      <div className="mt-2 space-y-1 text-xs text-muted-foreground">
        <p>
          {ddt.data_ricezione
            ? format(new Date(ddt.data_ricezione), "dd/MM/yyyy")
            : t("Data non indicata")}
          {ddt.ora_arrivo ? ` · ${ddt.ora_arrivo.slice(0, 5)}` : ""}
        </p>
        <p>{magazziniConsegneDDT(ddt)}</p>
        {ddt.corriere && (
          <p className="flex items-center gap-1">
            <Truck className="h-3 w-3" />
            {ddt.corriere}
          </p>
        )}
      </div>
      <p className="mt-2 text-xs font-medium">
        {ddt.ricezione_esplicita ? t("Consegne") : t("Quantità ricevuta")}:{" "}
        {riepilogoQuantitaDDT(ddt)}
      </p>
      {ddt.has_damages && (
        <p className="mt-2 flex items-center gap-1 text-xs font-medium text-rose-700">
          <AlertTriangle className="h-3 w-3" />
          {t("Danni segnalati")}
        </p>
      )}
      <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">
        {t("{n} allegati", { n: (ddt.attachments?.length ?? 0) + (ddt.ddt_file_url ? 1 : 0) })}
      </p>
    </article>
  );

  return (
    <div className="space-y-3">
      {/* Testata comune delle schede di Commesse (25/11/2026): «Esporta» nel «⋯», comandi da 32px,
          niente frase sotto il titolo. */}
      <TestataScheda
        icona={FileCheck} titolo={t("Bolle / DDT fornitori")}
        azioni={canCreate && <>
          {(pendingBase.length > 0 || ingresso.invii.length > 0 || !!invioSelezionato) && (
            <Button
              variant={tab === "da_registrare" ? "secondary" : "outline"}
              size="sm"
              className={BOTTONE_SECONDARIO}
              aria-label={t("Documenti in ingresso ({n})", { n: pendingBase.length })}
              aria-pressed={tab === "da_registrare"}
              onClick={() => setTab(tab === "da_registrare" ? "tutti" : "da_registrare")}
            >
              {t("Documenti in ingresso")}
              <span className="tabular-nums">({pendingBase.length})</span>
            </Button>
          )}
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setBloccoOpen(true)}>
            {t("Carica più bolle")}
          </Button>
        </>}
        altre={telefono ? undefined : [
          { gruppo: t("Bolle filtrate ({n})", { n: filtered.length }), etichetta: "CSV", icona: FileText, onSelect: exportCSV, disabled: nienteEsportazione },
          { gruppo: t("Bolle filtrate ({n})", { n: filtered.length }), etichetta: "Excel", icona: FileSpreadsheet, onSelect: exportXLSX, disabled: nienteEsportazione },
          { gruppo: t("Bolle filtrate ({n})", { n: filtered.length }), etichetta: "PDF", icona: FileText, onSelect: exportPDF, disabled: nienteEsportazione },
        ]}
        nuovo={{ etichetta: t("Nuova bolla"), onClick: () => { if (canCreate) setNewOpen(true); }, disabled: !canCreate }}
      />

      <OperationalSummary label={t("Riepilogo bolle")} title={t("Ricezioni e controlli")} icon={Truck} error={isError}>
        {([{ key: "atteso", label: t("In arrivo") }, { key: "parziale", label: t("Ricezioni parziali") }, { key: "ricevuto", label: t("Da verificare") }, { key: "non_conforme", label: t("Non conformi") }] as const).map(item => {
          const registrati = baseFiltered.filter(ddt => faseVista(ddt) === item.key).length;
          const totale = registrati + (item.key === "ricevuto" ? pendingDaVerificare.length : 0);
          return <OperationalSummaryMetric key={item.key} label={item.label} value={totale} isLoading={isLoading}
            className={item.key === "ricevuto" && totale > 0 ? "border-rose-300/50 [&>span:last-child]:text-rose-300" : undefined}
            tone={item.key === "non_conforme" && totale > 0 ? "amber" : undefined}
            onClick={() => setTab(tab === item.key ? "tutti" : item.key)} active={tab === item.key} />;
        })}
      </OperationalSummary>

      {ferme > 0 && tab !== "da_registrare" && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>{t("Bolle lette da più di una settimana e non ancora confermate: {n}. La loro merce non è registrata.", { n: ferme })}</span>
          <Button variant="outline" size="sm" onClick={() => update({ commessa: null, fornitore: null, periodo: null, da: null, a: null, cerca: null, focus: null, invio: null, stato: "da_registrare", ambito: "all" })}>{t("Controlla e conferma")}</Button>
        </div>
      )}
      {ricercaDocumento.errors.length > 0 && <p role="status" className="text-xs text-orange-800">{ricercaDocumento.errors.map(e => t(e)).join(" ")}</p>}
      <BarraElenco label={t("Filtri bolle")}
        destra={<>
          {!telefono && view === "elenco" && <SceltaColonne colonne={colonneDdt} compatto />}
          {!telefono && <OperationalViewSwitch
            value={view}
            onChange={(v) => update({ vista: v, ambito: archive.scope })}
          />}
        </>}>
        <div className={RICERCA_ELENCO}>
            <Search className="absolute left-3 top-2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label={t("Cerca bolle")}
              placeholder={t("Cerca bolle, articoli, note o riferimenti…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-9 text-xs max-sm:h-9 max-sm:text-sm"
            />
          </div><Select value={tab} onValueChange={value => setTab(value as FilterKey)}><SelectTrigger aria-label={t("Stato bolla")} className={cn(TENDINA_STATO_BARRA, "max-sm:h-9 max-sm:w-[8.5rem] max-sm:text-sm")}><SelectValue /></SelectTrigger><SelectContent>{FILTERS.map(f => <SelectItem key={f.key} value={f.key}>{f.key === "tutti" ? t("Tutti gli stati") : f.label}</SelectItem>)}</SelectContent></Select><OperationalExtraFilters count={Number(filterOrder !== "all") + Number(filterSupplier !== "all") + Number(filterPeriodo !== "tutto") + Number(!!focus) + Number(archive.scope !== "all")}>      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">

          <OperationalHelp>
            {t("Apri una bolla per registrare la ricezione, verificare la merce o consultare gli allegati. I documenti con danni sono raccolti tra le non conformità.")}
          </OperationalHelp>

          <Select value={filterOrder} onValueChange={setFilterOrder}>
            <SelectTrigger
              aria-label={t("Commessa della bolla")}
              className="h-8 w-[165px] text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutte le commesse")}</SelectItem>
              <SelectItem value="none">{t("Senza commessa")}</SelectItem>
              {commesseInElenco.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterSupplier} onValueChange={setFilterSupplier}>
            <SelectTrigger
              aria-label={t("Fornitore della bolla")}
              className="h-8 w-[165px] text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti i fornitori")}</SelectItem>
              {fornitoriInElenco.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!!activeFiltersCount && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-3.5 w-3.5" />
              {t("Azzera ({n})", { n: activeFiltersCount })}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 sm:flex-nowrap">

          <Select value={filterPeriodo} onValueChange={setFilterPeriodo}>
            <SelectTrigger
              aria-label={t("Data di ricezione della bolla")}
              className="h-8 w-[190px] shrink-0 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tutto">{t("Ricezione: sempre")}</SelectItem>
              <SelectItem value="30">{t("Ultimi 30 giorni")}</SelectItem>
              <SelectItem value="90">{t("Ultimi 90 giorni")}</SelectItem>
              <SelectItem value="anno">{t("Quest’anno")}</SelectItem>
              <SelectItem value="personalizzato">{t("Intervallo di date")}</SelectItem>
            </SelectContent>
          </Select>
          {filterPeriodo === "personalizzato" && <OperationalDateRange from={dateFrom} to={dateTo} onChange={values => update(values)} />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <OperationalArchive
            label={t("Bolla")}
            scope={archive.scope}
            onChange={(v) =>
              archive.setScope(v, ["ddt_stato", "ddt_focus", "ddt_pagina"])
            }
            active={
              baseFiltered.filter((d) => faseVista(d) !== "verificato").length +
              pendingBase.length
            }
            history={
              baseFiltered.filter((d) => faseVista(d) === "verificato").length
            }
          />
          <span>
            {rows.length === 1 ? t("{n} documento caricato", { n: 1 }) : t("{n} documenti caricati", { n: rows.length })} · {t("{n} da registrare", { n: pending.length })}
            {focus === "pendenti"
              ? ` ${t("· Attesi e parziali")}`
              : focus === "verifica"
                ? ` ${t("· Ricevuti da verificare")}`
                : focus === "da_confermare"
                  ? ` ${t("· Con merce da confermare")}`
                  : focus === "non_tornano"
                    ? ` ${t("· Bolla e fattura non tornano")}`
                    : focus === "non_fatturate"
                      ? ` ${t("· Arrivate e mai fatturate")}`
                      : ""}
          </span>
          {daConfermare > 0 && (
            <Button
              type="button"
              variant={focus === "da_confermare" ? "secondary" : "outline"}
              size="sm"
              className="h-7 text-xs"
              aria-pressed={focus === "da_confermare"}
              onClick={() => update({ focus: focus === "da_confermare" ? null : "da_confermare", stato: null, invio: null })}
            >
              {daConfermare === 1
                ? t("1 bolla con merce da confermare")
                : t("{n} bolle con merce da confermare", { n: daConfermare })}
            </Button>
          )}
          {(nonTornano > 0 || focus === "non_tornano") && (
            <Button
              type="button"
              variant={focus === "non_tornano" ? "secondary" : "outline"}
              size="sm"
              className="h-7 segno-avviso border-orange-200 text-xs text-orange-800"
              aria-pressed={focus === "non_tornano"}
              title={t("Righe dove la fattura dice una quantità o un prezzo diverso dalla bolla o dall'ordine")}
              onClick={() => update({ focus: focus === "non_tornano" ? null : "non_tornano", stato: null, invio: null })}
            >
              {nonTornano === 1
                ? t("1 bolla non torna con la fattura")
                : t("{n} bolle non tornano con la fattura", { n: nonTornano })}
            </Button>
          )}
          {(mai_fatturate > 0 || focus === "non_fatturate") && (
            <Button
              type="button"
              variant={focus === "non_fatturate" ? "secondary" : "outline"}
              size="sm"
              className="h-7 text-xs"
              aria-pressed={focus === "non_fatturate"}
              title={t("Merce arrivata e confermata, ancora senza una fattura collegata dopo i giorni di attesa")}
              onClick={() => update({ focus: focus === "non_fatturate" ? null : "non_fatturate", stato: null, invio: null })}
            >
              {mai_fatturate === 1
                ? t("1 bolla arrivata e mai fatturata")
                : t("{n} bolle arrivate e mai fatturate", { n: mai_fatturate })}
            </Button>
          )}
          {canCreate && focus === "da_confermare" && filtered.length > 0 && (
            <Button type="button" size="sm" className="h-7 text-xs" onClick={() => setConfermaBloccoOpen(true)}>
              {t("Conferma in blocco")}
            </Button>
          )}
          <span>{t("Le esportazioni includono le bolle registrate filtrate.")}</span>
        </div>
      </div></OperationalExtraFilters>
      </BarraElenco>

      {canCreate && ingresso.ripresaLocale.queueCount > 0 && (
        <p
          role="status"
          className="rounded-lg border border-orange-200 bg-card p-3 text-sm"
        >
          {t("{n} invii conservati su questo dispositivo. Lascia aperta la pagina per completarli.", { n: ingresso.ripresaLocale.queueCount })}{" "}
          {ingresso.ripresaLocale.failedCount > 0 && (
            <Button
              variant="link"
              size="sm"
              onClick={() => void ingresso.ripresaLocale.retry()}
            >
              {t("Riprova invii")}
            </Button>
          )}
        </p>
      )}
      {canCreate && ingresso.query.isError && (
        <p role="alert" className="rounded-lg border p-3 text-sm">
          {t("Le letture in ingresso non sono aggiornate. I documenti già caricati restano disponibili.")}{" "}
          <Button
            variant="link"
            size="sm"
            onClick={() => void ingresso.query.refetch()}
          >
            {t("Riprova letture")}
          </Button>
        </p>
      )}
      {canCreate && ingresso.query.isLoading && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("Caricamento documenti in lettura…")}
        </p>
      )}
      {canCreate && tab === "da_registrare" && !focus && archive.scope !== "history" && (
        <RiepilogoInviiWhatsApp invii={ingresso.invii} selezionato={invioSelezionato}
          onApri={invio => update({ invio, stato: "da_registrare", cerca: null, commessa: null, fornitore: null,
            periodo: null, da: null, a: null, focus: null, pagina: null })} />
      )}
      {canCreate && ingresso.infoNonAggiornate && <p role="status" className="text-sm text-muted-foreground">{t("Riepilogo invii e confronto duplicati momentaneamente indisponibili.")}</p>}

      {statiNonLetti && !isError && (
        <p role="alert" className="rounded-lg border border-orange-200 bg-card p-3 text-sm">
          {t("Non riesco a leggere quali bolle sono già arrivate: quelle attese dicono «Stato non letto».")}{" "}
          <Button variant="link" size="sm" onClick={rileggiStati}>{t("Riprova")}</Button>
        </p>
      )}

      {/* ─── List ─────────────────────────────────────────────── */}
      {isError ? (
        <div role="alert" className="rounded-xl border p-6 text-sm">
          {t(errorePermessi
            ? searchAccessState === "denied" ? "Non hai i permessi per cercare nei contenuti delle bolle." : "Impossibile verificare i permessi di ricerca."
            : "Impossibile caricare le bolle.")}{" "}
          {errorePermessi ? <Button variant="outline" size="sm" onClick={() => setSearch("")}>{t("Cancella ricerca")}</Button>
            : <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova")}</Button>}
        </div>
      ) : isLoading ? (
        <div className="space-y-2">
          {verificaPermessi && <p role="status" className="text-sm text-muted-foreground">{t("Verifica dei permessi di ricerca…")}</p>}
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-lg border bg-white p-3">
              <div className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-3 w-3/5" />
                </div>
                <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          hasFilter={activeFiltersCount > 0}
          canCreate={canCreate}
          onCreate={() => {
            if (canCreate) setNewOpen(true);
          }}
          // Un controllo che non trova niente (per es. dopo aver alzato le soglie) lascia la lista
          // vuota, e sul telefono il pulsante del filtro sta nel pannello chiuso: si esce da qui.
          onTogliFiltro={focus ? () => update({ focus: null, stato: null, invio: null }) : undefined}
        />
      ) : view === "pipeline" && tab !== "da_registrare" ? (
        <>
          {pending.length > 0 && (
            <OperationalTable label={t("Documenti da registrare")}>
              <thead>
                <tr>
                  <th>{t("Documento")}</th>
                  <th>{t("Stato")}</th>
                  <th>{t("Data")}</th>
                  <th>{t("Fornitore")}</th>
                  <th>{t("OdA")}</th>
                  <th>{t("Commessa")}</th>
                  <th>{t("Corriere")}</th>
                  <th>{t("Destinazione")}</th>
                  <th>{t("Allegati")}</th>
                  <th>{t("Q.tà")}</th>
                  <th>{t("Azioni")}</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((j) => (
                  <RigaDocumentoInIngresso
                    key={j.id}
                    documento={j}
                    duplicato={ingresso.duplicati.get(j.id)}
                    lettura={ingresso.letture.get(j.id)}
                    commessa={ingresso.commesse.get(j.order_id ?? "")}
                    mittente={ingresso.mittenti.get(j.created_by ?? "")}
                    apri={j => navigate(`/azienda/ordini?tab=ddt&ddt_documento=${j.id}`)}
                    riprova={ingresso.riprova}
                    riprovando={ingresso.riprovando}
                  />
                ))}
              </tbody>
            </OperationalTable>
          )}
          <OperationalBoard
            label={t("Pipeline bolle")}
            onOpen={(ddt) => navigate(`/azienda/ddt/${ddt.id}`)}
            onMove={canCreate ? moveDocument : undefined}
            disabled={movement.saving}
            getLabel={(r) => r.numero_ddt}
            columns={columns}
            renderCard={renderCard}
          />
        </>
      ) : (
        <>
          {selection.toolbar}
          {selection.confirmation}
          {telefono ? (
            <ul aria-label={t("Elenco bolle")} className="divide-y overflow-hidden rounded-lg border bg-card">
              {visibleRows.map((row) => {
                if (row.tipo === "documento") {
                  const j = row.documento;
                  const l = ingresso.letture.get(j.id);
                  const fonte = j.source === "whatsapp" ? "WhatsApp" : j.source === "campo" ? t("App cantiere") : t("Caricamento ufficio");
                  return (
                    <li key={j.id}>
                      <button type="button" onClick={() => navigate(`/azienda/ordini?tab=ddt&ddt_documento=${j.id}`)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
                        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{l?.fornitore ?? nomeDocumentoInIngresso(j)}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[
                              ingresso.duplicati.get(j.id) && t("Possibile duplicato"),
                              l?.nonBolla && t("Non sembra una bolla"),
                              l?.numero && conSigla(t("Bolla"), l.numero),
                              fonte,
                              j.order_id ? ingresso.commesse.get(j.order_id) ?? t("Commessa assegnata") : t("Da associare"),
                            ].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="shrink-0"><StatoDocumentoInIngresso piccolo stato={j.status} /></span>
                      </button>
                    </li>
                  );
                }
                const ddt = row.ddt;
                const fornitore = fornitoreNomeDi(ddt) ?? ddt.purchase_orders?.oda_number ?? t("Fornitore da indicare");
                return (
                  <li key={ddt.id}>
                    <Link to={`/azienda/ddt/${ddt.id}`} className="flex w-full items-center gap-2 px-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{fornitore}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {conSigla(t("Bolla"), ddt.numero_ddt)}{ddt.data_ricezione ? ` · ${new Date(ddt.data_ricezione).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit", year: "2-digit" })}` : ""}{ddt.has_damages ? ` ${t("· con danni")}` : ""}
                        </span>
                        {segnaleControlli(ddt.id)}
                      </span>
                      <DDTStatusBadge stato={ddt.stato} arrivo={arrivoDi(ddt)} size="sm" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
          <>
          <OperationalTable label={t("Elenco bolle")}>
            <thead>
              <tr className="border-b bg-muted/50">
                {selection.enabled && <th scope="col">{selection.header}</th>}
                {inOrdine(chiaviDdt, {
                  numero: <SortableTh label={t("N° bolla")} active={sort.key === "numero"} direction={sort.direction} onClick={() => handleSort("numero")} />,
                  stato: <SortableTh label={t("Stato")} active={sort.key === "stato"} direction={sort.direction} onClick={() => handleSort("stato")} />,
                  data: <SortableTh label={t("Data")} active={sort.key === "data"} direction={sort.direction} onClick={() => handleSort("data")} />,
                  fornitore: <SortableTh label={t("Fornitore")} active={sort.key === "fornitore"} direction={sort.direction} onClick={() => handleSort("fornitore")} />,
                  oda: <th scope="col">{t("OdA")}</th>,
                  commessa: <th scope="col">{t("Commessa")}</th>,
                  corriere: <SortableTh label={t("Corriere")} active={sort.key === "corriere"} direction={sort.direction} onClick={() => handleSort("corriere")} />,
                  magazzino: <SortableTh label={t("Magazzino")} active={sort.key === "magazzino"} direction={sort.direction} onClick={() => handleSort("magazzino")} />,
                  allegati: <SortableTh label={t("Allegati")} active={sort.key === "allegati"} direction={sort.direction} onClick={() => handleSort("allegati")} align="center" />,
                  quantita: <SortableTh label={t("Q.tà")} active={sort.key === "quantita"} direction={sort.direction} onClick={() => handleSort("quantita")} align="right" />,
                  azioni: <th scope="col">{t("Azioni")}</th>,
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                if (row.tipo === "documento")
                  return (
                    <RigaDocumentoInIngresso
                      key={row.documento.id}
                      documento={row.documento}
                      duplicato={ingresso.duplicati.get(row.documento.id)}
                      lettura={ingresso.letture.get(row.documento.id)}
                      commessa={ingresso.commesse.get(row.documento.order_id ?? "")}
                      mittente={ingresso.mittenti.get(row.documento.created_by ?? "")}
                      apri={j => navigate(`/azienda/ordini?tab=ddt&ddt_documento=${j.id}`)}
                      riprova={ingresso.riprova}
                      riprovando={ingresso.riprovando}
                      colonnaSelezione={selection.enabled}
                      colonne={chiaviDdt}
                    />
                  );
                const ddt = row.ddt;
                const po = ddt.purchase_orders;
                const attachCount =
                  (ddt.attachments?.length ?? 0) + (ddt.ddt_file_url ? 1 : 0);
                return (
                  <tr
                    key={ddt.id}
                    className="border-b hover:bg-muted/30 cursor-pointer transition-colors"
                    onClick={() => navigate(`/azienda/ddt/${ddt.id}`)}
                  >
                    {selection.enabled && <td onClick={e => e.stopPropagation()}>{selection.checkbox(ddt.id, ddt.numero_ddt)}</td>}
                    {inOrdine(chiaviDdt, {
                    numero: (
                    <td className="p-3">
                      <div className="flex items-center gap-1.5">
                        {ddt.ddt_file_url && (
                          <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                        )}
                        <Link
                          to={`/azienda/ddt/${ddt.id}`}
                          className="font-mono text-xs font-medium text-primary hover:underline"
                        >
                          {ddt.numero_ddt}
                        </Link>
                      </div>
                      {segnaleControlli(ddt.id)}
                    </td>
                    ),
                    stato: (
                    <td className="p-3" onClick={(e) => e.stopPropagation()}>
                      {canCreate ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-auto gap-1 px-1"
                              disabled={movement.saving}
                              aria-label={t("Gestisci stato bolla {numero}: {stato}", { numero: ddt.numero_ddt, stato: t(metaStatoDDT(ddt.stato, arrivoDi(ddt)).label) })}
                            >
                              <DDTStatusBadge stato={ddt.stato} arrivo={arrivoDi(ddt)} size="sm" />
                              <ChevronDown className="h-3 w-3" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="start"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <DropdownMenuLabel>{t("Cambia stato")}</DropdownMenuLabel>
                            {FILTERS.filter(
                              (f) =>
                                !["tutti", "da_registrare"].includes(f.key),
                            ).map((f) => (
                              <DropdownMenuItem
                                key={f.key}
                                // Spento solo lo stato scritto: una bolla arrivata tutta si può ancora segnare verificata.
                                disabled={stage(ddt) === f.key}
                                onSelect={() => moveDocument(ddt.id, f.key)}
                              >
                                {t(f.label)}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <DDTStatusBadge stato={ddt.stato} arrivo={arrivoDi(ddt)} size="sm" />
                      )}
                      {ddt.has_damages && (
                        <AlertTriangle className="ml-1 inline-block h-3 w-3 text-rose-500" />
                      )}
                    </td>
                    ),
                    data: (
                    <td className="p-3 text-muted-foreground text-xs">
                      {ddt.data_ricezione
                        ? format(new Date(ddt.data_ricezione), "dd/MM/yyyy", {
                            locale: dateFnsCampo(),
                          })
                        : "—"}
                    </td>
                    ),
                    fornitore: (
                    <td>
                      <span
                        className="block min-w-40 max-w-56 truncate font-medium"
                        title={fornitoreNomeDi(ddt) ?? undefined}
                      >
                        {fornitoreNomeDi(ddt) || "—"}
                      </span>
                    </td>
                    ),
                    oda: (
                    <td className="whitespace-nowrap font-mono text-xs">
                      {po?.oda_number ? (
                        <Link
                          to={`/azienda/ordini-acquisto/${po.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-primary hover:underline"
                        >
                          {po.oda_number}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    ),
                    commessa: (
                    <td className="whitespace-nowrap text-xs">
                      {commessaIdDi(ddt) && commessaCodiceDi(ddt) ? (
                        <Link
                          to={`/azienda/ordini/${commessaIdDi(ddt)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-primary hover:underline"
                        >
                          {commessaCodiceDi(ddt)}
                        </Link>
                      ) : (
                        "—"
                      )}
                      {commessaIdDi(ddt) && ddt.orders?.deleted_at && (
                        <span className="ml-1 text-[10px] text-orange-800">{t("nel cestino")}</span>
                      )}
                    </td>
                    ),
                    corriere: (
                    <td className="p-3 text-xs">
                      {ddt.corriere ? (
                        <div className="flex items-center gap-1.5">
                          <Truck className="h-3 w-3 text-muted-foreground" />
                          <span className="truncate max-w-[140px]">
                            {ddt.corriere}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    ),
                    magazzino: (
                    <td className="p-3 text-xs">
                      {ddt.warehouses?.name ? (
                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                          <WarehouseIcon className="h-3 w-3" />
                          {magazziniConsegneDDT(ddt)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">
                          {magazziniConsegneDDT(ddt)}
                        </span>
                      )}
                    </td>
                    ),
                    allegati: (
                    <td className="p-3 text-center">
                      {attachCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs text-primary font-medium">
                          <Paperclip className="h-3 w-3" />
                          {attachCount}
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </td>
                    ),
                    quantita: (
                    <td className="min-w-48 max-w-64 whitespace-normal p-3 text-right text-xs font-medium">
                      {riepilogoQuantitaDDT(ddt)}
                    </td>
                    ),
                    azioni: (
                    <td>
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                      >
                        <Link to={`/azienda/ddt/${ddt.id}`}>
                          {t("Apri")}
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </Button>
                    </td>
                    ),
                    })}
                  </tr>
                );
              })}
            </tbody>
          </OperationalTable>
          </>
          )}
          <OperationalPagination
            page={page}
            total={rows.length}
            onChange={(v) => update({ pagina: String(v) })}
            label={t("Pagine bolle")}
          />
        </>
      )}

      {canCreate && ingresso.query.hasNextPage && (
        <Button
          variant="outline"
          disabled={ingresso.query.isFetchingNextPage}
          onClick={() => void ingresso.query.fetchNextPage()}
        >
          {ingresso.query.isFetchingNextPage
            ? t("Caricamento…")
            : ingresso.query.isFetchNextPageError
              ? t("Riprova a caricare altri documenti")
              : t("Carica altri documenti da registrare")}
        </Button>
      )}

      {/* ─── New DDT Wizard ─────────────────────────────────── */}
      {movement.dialog}
      {canCreate && <NewDDTDialog open={newOpen} onOpenChange={setNewOpen} />}
      {canCreate && bloccoOpen && (
        <BolleInBloccoDialog open onOpenChange={setBloccoOpen} />
      )}
      {canCreate && confermaBloccoOpen && (
        <ConfermaInBloccoDialog open onOpenChange={setConfermaBloccoOpen} bolle={filtered} />
      )}
    </div>
  );
}

// ============================================================================
// Empty state
// ============================================================================
function inOrdine(chiavi: readonly string[], celle: Record<string, ReactNode>) {
  return chiavi.map((k) => <Fragment key={k}>{celle[k]}</Fragment>);
}

function EmptyState({
  hasFilter,
  canCreate,
  onCreate,
  onTogliFiltro,
}: {
  hasFilter: boolean;
  canCreate: boolean;
  onCreate: () => void;
  onTogliFiltro?: () => void;
}) {
  const t = useT();
  return (
    <div className="text-center py-12 sm:py-16 space-y-3 rounded-lg border-2 border-dashed">
      <div className="h-12 w-12 mx-auto rounded-full bg-muted flex items-center justify-center">
        <FileCheck className="h-6 w-6 text-muted-foreground/50" />
      </div>
      <p className="text-muted-foreground font-medium">
        {hasFilter
          ? t("Nessuna bolla corrisponde ai filtri")
          : t("Nessuna bolla registrata")}
      </p>
      <p className="text-sm text-muted-foreground max-w-md mx-auto">
        {hasFilter
          ? t("Prova a cambiare i filtri o la ricerca per trovare la bolla.")
          : t("Registra la prima bolla per tracciare le ricezioni merce con allegati, dati corriere e verifica qualità.")}
      </p>
      {onTogliFiltro && (
        <Button type="button" variant="outline" size="sm" onClick={onTogliFiltro}>
          {t("Mostra tutte le bolle")}
        </Button>
      )}
      {canCreate && !hasFilter && (
        <Button
          onClick={onCreate}
          variant="outline"
          className="mt-2"
        >
          <Plus className="h-4 w-4" /> {t("Registra la prima bolla")}
        </Button>
      )}
    </div>
  );
}
