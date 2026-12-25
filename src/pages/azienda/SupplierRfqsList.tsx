import { useIsMobile } from "@/hooks/use-mobile";
import { ElencoTelefono, RigaElenco, StatoRiga, note, type TonoStato } from "@/components/shared/ElencoTelefono";
import { compileDocumentSearch, prepareDocumentSearchFields } from "@/lib/search/documentTextSearch";
import { rfqSearchFields } from "@/lib/acquisti/documentSearchFields";
import { PurchasingSearchError, useSupplierRfqSearchContents } from "@/hooks/usePurchasingSearchContents";
import { MiglioreOfferta } from "@/components/acquisti/MiglioreOfferta";
import { OperationalDateRange } from "@/components/orders/OperationalDateRange";
import { UniformSelect } from "@/components/ui/uniform-select";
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
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { usePipelineTransition } from "@/hooks/usePipelineTransition";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FileQuestion,
  ShoppingCart,
  Search,
  Clock,
  Inbox,
  Trophy,
  CalendarClock,
  AlertTriangle,
  X,
  FileDown,
} from "lucide-react";
import { OperationalViewSwitch } from "@/components/orders/OperationalViewSwitch";
import {
  OperationalBoard,
  OperationalPagination,
} from "@/components/orders/OperationalBoard";
import { useSupplierRfqs, type SupplierRfq } from "@/hooks/useSupplierRfqs";
import { useOperationalSuppliers } from "@/hooks/useOperationalSuppliers";
import { usePermissions } from "@/hooks/usePermissions";
import { useUfficioAcquistiAuthorization } from "@/hooks/useUfficioAcquistiAuthorization";
import { RDO_STATUS_LABELS, RDO_STATUS_COLORS } from "@/lib/rdoStatus";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { TestataScheda, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { exportToCSV } from "@/lib/csvExport";
import {
  inOperationalPeriod,
  operationalPeriod,
  operationalPage,
  updateOperationalParams,
} from "@/lib/orders/operationalFilters";
import { cn } from "@/lib/utils";
import { format, differenceInCalendarDays } from "date-fns";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const dataIt = (iso?: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—";
const OPEN = ["bozza", "inviata", "in_valutazione"];
const STAGES = [
  {
    id: "bozza",
    label: "Da inviare",
    hint: "Completa le voci e invita i fornitori",
    accent: "border-t-slate-400",
  },
  {
    id: "inviata",
    label: "In attesa",
    hint: "Raccogli le risposte dei fornitori",
    accent: "border-t-blue-500",
  },
  {
    id: "in_valutazione",
    label: "In valutazione",
    hint: "Confronta prezzi e condizioni",
    accent: "border-t-orange-500",
  },
  {
    id: "aggiudicata",
    label: "Aggiudicate",
    hint: "Verifica l’ordine d’acquisto collegato",
    accent: "border-t-emerald-500",
  },
  {
    id: "chiusa",
    label: "Chiuse / annullate",
    hint: "Richieste concluse senza aggiudicazione",
    accent: "border-t-slate-300",
  },
];
const STATUSES = [
  "tutti",
  "aperte",
  "bozza",
  "inviata",
  "in_valutazione",
  "aggiudicata",
  "chiusa",
  "annullata",
];

/** Il colore dello stato nella riga da telefono, come le pillole della tabella. */
const TONO_RDO: Record<string, TonoStato> = { inviata: "blu", in_valutazione: "arancio", aggiudicata: "verde", annullata: "rosso" };

export default function SupplierRfqsList() {
  const t = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  useOperationalViewMemory("rdo", [
    "rdo_vista",
    "rdo_ambito",
    "rdo_cerca",
    "rdo_stato",
    "rdo_commessa",
    "rdo_fornitore",
    "rdo_periodo", "rdo_da", "rdo_a",
    "rdo_focus",
  ], { restoreView: false });
  const { rfqs, contatori, isLoading, isError, create } = useSupplierRfqs();
  const { suppliers } = useOperationalSuppliers();
  const perm = usePermissions();
  const acquisti = useUfficioAcquistiAuthorization();
  const canCreate =
    !perm.solaLettura &&
    (perm.canManagePurchasing || perm.canEditOrders || perm.isAdmin) && acquisti.richiedi;
  const view = params.get("rdo_vista") === "pipeline" ? "pipeline" : "elenco";
  const search = params.get("rdo_cerca") ?? "";
  const ricercaDocumento = useMemo(() => compileDocumentSearch(search), [search]);
  const ricercaAttiva = !!search.trim();
  const archive = useOperationalArchive(
    "rdo_ambito",
    params.has("rdo_stato") || view === "elenco" ? "all" : "active",
  );
  const rawStatus = params.get("rdo_stato") ?? "tutti";
  const status = STATUSES.includes(rawStatus) ? rawStatus : "tutti";
  const order = params.get("rdo_commessa") ?? "all";
  const supplier = params.get("rdo_fornitore") ?? "all";
  const period = operationalPeriod(params.get("rdo_periodo"));
  const dateFrom = params.get("rdo_da") ?? "";
  const dateTo = params.get("rdo_a") ?? "";
  const focus = ["risposte", "attesa", "scadute"].includes(
    params.get("rdo_focus") ?? "",
  )
    ? params.get("rdo_focus")!
    : "";
  const update = (values: Record<string, string | null>) =>
    setParams(
      updateOperationalParams(
        params,
        "rdo",
        "stato" in values ? { ...values, ambito: "all" } : values,
      ),
      {
        replace: true,
      },
    );
  const clear = () =>
    update({
      cerca: null,
      stato: null,
      commessa: null,
      fornitore: null,
      periodo: null, da: null, a: null,
      focus: null,
    });
  const active = [
    !!search,
    status !== "tutti",
    order !== "all",
    supplier !== "all",
    period !== "tutto",
    !!focus,
  ].filter(Boolean).length;
  const today = format(new Date(), "yyyy-MM-dd");
  const overdue = (r: SupplierRfq) =>
    OPEN.includes(r.status) &&
    !!r.scadenza_offerte &&
    r.scadenza_offerte.slice(0, 10) < today;
  const [newOpen, setNewOpen] = useState(false);
  const movement = usePipelineTransition({ kind: "rfq", enabled: canCreate });
  const moveDocument = (id: string, target: string) => {
    const r = rfqs.find((r) => r.id === id);
    if (r)
      movement.request(
        {
          id: r.id,
          label: r.rfq_number,
          status: r.status,
          stage: ["chiusa", "annullata"].includes(r.status)
            ? "chiusa"
            : r.status,
          href: `/azienda/richieste-offerta/${r.id}`,
          responses: contatori[r.id]?.risposte ?? 0,
        },
        target,
      );
  };

  const [titolo, setTitolo] = useState("");
  const [descrizione, setDescrizione] = useState("");
  const [fabbisogno, setFabbisogno] = useState("");
  const [scadenza, setScadenza] = useState("");

  const commesse = useMemo(
    () =>
      [
        ...new Map(
          rfqs
            .filter((r) => r.order_id)
            .map((r) => [r.order_id!, r.orders?.order_code || "Commessa"]),
        ).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1], "it", { numeric: true })),
    [rfqs],
  );
  const invited = new Set(Object.values(contatori).flatMap((c) => c.fornitori));
  const availableSuppliers = suppliers.filter((s) => invited.has(s.id));
  const metadataBase = rfqs.filter((r) => {
    if (
      order === "none" ? !!r.order_id : order !== "all" && r.order_id !== order
    )
      return false;
    if (supplier !== "all" && !contatori[r.id]?.fornitori.includes(supplier))
      return false;
    return inOperationalPeriod(r.created_at, period, undefined, {da:dateFrom,a:dateTo});
  });
  const matchesStatus = (r: SupplierRfq, value: string) => value === "tutti" || (value === "aperte" ? OPEN.includes(r.status) : r.status === value);
  const matchesFocus = (r: SupplierRfq) => !focus || (focus === "scadute" ? overdue(r) : OPEN.includes(r.status) && (focus === "risposte" ? (contatori[r.id]?.risposte ?? 0) > 0 : (contatori[r.id]?.inAttesa ?? 0) > 0));
  const candidates = metadataBase.filter(r => matchesStatus(r, status) && matchesFocus(r) && inOperationalScope(!OPEN.includes(r.status), archive.scope));
  const contenutiRicerca = useSupplierRfqSearchContents(candidates.map(r => r.id), !!search.trim() && !ricercaDocumento.errors.length);
  const documentiPreparati = useMemo(() => new Map((ricercaAttiva ? rfqs : []).map(r => [r.id, prepareDocumentSearchFields(rfqSearchFields(r, contenutiRicerca.data?.get(r.id)))])), [rfqs, contenutiRicerca.data, ricercaAttiva]);
  const base = (search.trim() ? candidates : metadataBase).filter(r => !ricercaDocumento.errors.length && (!search.trim() || (!!contenutiRicerca.data && ricercaDocumento.matchesPrepared(documentiPreparati.get(r.id)!))));
  const kpis = {
    aperte: base.filter((r) => OPEN.includes(r.status)).length,
    risposte: base.filter(
      (r) => OPEN.includes(r.status) && (contatori[r.id]?.risposte ?? 0) > 0,
    ).length,
    attesa: base.filter(
      (r) => OPEN.includes(r.status) && (contatori[r.id]?.inAttesa ?? 0) > 0,
    ).length,
    aggiudicate: base.filter((r) => r.status === "aggiudicata").length,
  };
  const focused = base.filter(
    (r) =>
      !focus ||
      (focus === "scadute"
        ? overdue(r)
        : OPEN.includes(r.status) &&
          (focus === "risposte"
            ? (contatori[r.id]?.risposte ?? 0) > 0
            : (contatori[r.id]?.inAttesa ?? 0) > 0)),
  );
  const filtered = focused
    .filter(
      (r) =>
        matchesStatus(r, status) &&
        inOperationalScope(!OPEN.includes(r.status), archive.scope),
    )
    .sort((a, b) => {
      if (overdue(a) !== overdue(b)) return overdue(a) ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026): senza un ordine scelto
  // resta quello di sempre (prima le scadute, poi le più recenti).
  const tab = useTabellaAScelta<SupplierRfq>("richieste_offerta", [
    { chiave: "numero", titolo: t("N° richiesta"), prima: true, valore: (r) => r.rfq_number },
    { chiave: "oggetto", titolo: t("Oggetto"), valore: (r) => r.titolo },
    { chiave: "commessa", titolo: t("Commessa"), valore: (r) => r.orders?.order_code ?? null },
    { chiave: "risposta_entro", titolo: t("Risposta entro"), valore: (r) => r.scadenza_offerte },
    { chiave: "serve_entro", titolo: t("Serve entro"), valore: (r) => r.data_fabbisogno },
    { chiave: "risposte", titolo: t("Risposte"), valore: (r) => contatori[r.id]?.risposte ?? 0 },
    ...(perm.canViewCosts ? [{ chiave: "migliore", titolo: t("Migliore offerta"), destra: true, valore: (r: SupplierRfq) => contatori[r.id]?.migliore ?? null }] : []),
    { chiave: "stato", titolo: t("Stato"), valore: (r) => t(RDO_STATUS_LABELS[r.status] ?? r.status) },
  ]);
  const ordinate = tab.ordina(filtered);
  const page = operationalPage(params.get("rdo_pagina"), filtered.length);
  const visible = ordinate.slice((page - 1) * 25, page * 25);
  const selection = useOperationalDeletion("rfq", visible.map(r => ({
    id: r.id, label: r.rfq_number, href: `/azienda/richieste-offerta/${r.id}`,
    phase: { id: r.id, label: r.rfq_number, href: `/azienda/richieste-offerta/${r.id}`, status: r.status, stage: r.status, responses: contatori[r.id]?.risposte ?? 0 },
    values: { titolo: r.titolo, stato: RDO_STATUS_LABELS[r.status] ?? r.status, scadenza: r.scadenza_offerte ?? "", risposte: String(contatori[r.id]?.risposte ?? 0) },
  })), canCreate && view === "elenco", {
    filename: "richieste-offerta", columns: [{ key: "documento", label: "N° RdO" }, { key: "titolo", label: "Titolo" }, { key: "stato", label: "Stato" }, { key: "scadenza", label: "Scadenza offerte" }, { key: "risposte", label: "Risposte ricevute" }],
  });
  const selectKpi = (value: string, nextFocus = "") =>
    update({ stato: value, focus: nextFocus });
  const response = (r: SupplierRfq) => {
    const c = contatori[r.id];
    const wait =
      OPEN.includes(r.status) && c?.inAttesa && c.attesaDal
        ? differenceInCalendarDays(new Date(), new Date(c.attesaDal))
        : 0;
    return (
      <div className="space-y-1 whitespace-nowrap text-xs">
        <span>
          {t("{risposte}/{invitati} risposte", { risposte: c?.risposte ?? 0, invitati: c?.invitati ?? 0 })}
        </span>
        {wait > 3 && (
          <span className="ml-2 text-orange-800">{t("In attesa da {wait} giorni", { wait: String(wait ?? "") })}</span>
        )}
      </div>
    );
  };
  const card = (r: SupplierRfq) => (
    <article
      className={cn(
        "rounded-lg border border-slate-200 bg-white p-2 shadow-sm",
        overdue(r) && "border-orange-200",
      )}
    >
      <PipelineCardHeading>
        <Link
          to={`/azienda/richieste-offerta/${r.id}`}
          className="min-w-0 truncate font-mono text-xs font-semibold text-primary hover:underline"
          title={r.rfq_number}
        >
          {r.rfq_number}
        </Link>
        <Badge
          className={cn("shrink-0 text-[10px]", RDO_STATUS_COLORS[r.status])}
        >
          {t(RDO_STATUS_LABELS[r.status] ?? r.status)}
        </Badge>
      </PipelineCardHeading>
      <Link
        to={`/azienda/richieste-offerta/${r.id}`}
        className="mt-1 block text-xs font-semibold hover:underline"
      >
        {r.titolo}
      </Link>
      <p className="mt-1 text-xs text-muted-foreground">
        {r.orders?.order_code ?? t("Senza commessa")}
      </p>
      {r.status === "aggiudicata" && r.supplier_id_aggiudicato && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("Fornitore scelto: {fornitore}", { fornitore: suppliers.find((s) => s.id === r.supplier_id_aggiudicato)?.name ||
            t("Apri aggiudicazione per i dettagli") })}
        </p>
      )}
      <div className="my-2">{response(r)}</div>
      <p
        className={cn(
          "flex items-center gap-1 text-xs",
          overdue(r) ? "text-orange-800" : "text-muted-foreground",
        )}
      >
        <CalendarClock className="h-3.5 w-3.5" />
        {t("Risposta entro")} {dataIt(r.scadenza_offerte)}
      </p>
      {r.data_fabbisogno && (
        <p className="mt-1 text-xs text-muted-foreground">{t("Serve entro {data_fabbisogno}", { data_fabbisogno: String(dataIt(r.data_fabbisogno) ?? "") })}</p>
      )}
      {overdue(r) && (
        <p className="mt-1 text-xs font-medium text-orange-700">
          {t("Termine di risposta superato")}
        </p>
      )}
      {perm.canViewCosts && (contatori[r.id]?.risposte ?? 0) > 0 && (
        <p className="mt-3 text-xs">
          {t("Migliore offerta")}{" "}
          <strong className="float-right tabular-nums">
            <MiglioreOfferta richiesta={r} contatori={contatori[r.id]} />
          </strong>
        </p>
      )}
    </article>
  );
  const handleCreate = () => {
    if (!canCreate || !titolo.trim()) return;
    create.mutate(
      {
        titolo: titolo.trim(),
        descrizione: descrizione.trim() || undefined,
        data_fabbisogno: fabbisogno || null,
        scadenza_offerte: scadenza || null,
      },
      {
        onSuccess: (r) => {
          setNewOpen(false);
          setTitolo("");
          setDescrizione("");
          setFabbisogno("");
          setScadenza("");
          navigate(`/azienda/richieste-offerta/${r.id}`);
        },
      },
    );
  };

  // Quello che si vede con i filtri attivi, tutte le pagine: le stesse colonne della selezione.
  const esportaCsv = () => exportToCSV(filtered.map((r) => ({
    documento: r.rfq_number ?? "", titolo: r.titolo ?? "", stato: RDO_STATUS_LABELS[r.status] ?? r.status,
    scadenza: r.scadenza_offerte ?? "", risposte: String(contatori[r.id]?.risposte ?? 0),
  })), [{ key: "documento", label: "N° RdO" }, { key: "titolo", label: "Titolo" }, { key: "stato", label: "Stato" }, { key: "scadenza", label: "Scadenza offerte" }, { key: "risposte", label: "Risposte ricevute" }], "richieste-offerta.csv");

  return (
    <div className="min-w-0 space-y-3">
      {/* Testata comune delle schede di Commesse (25/11/2026): «Nuova richiesta» da 32px arancio
          sfumato (era alta 40px) e, nel «⋯», l'esportazione che qui mancava. */}
      <TestataScheda
        icona={FileQuestion} titolo={t("Richieste d’offerta")}
        altre={filtered.length > 0 ? [{ gruppo: t("Esporta"), soloComputer: true, etichetta: "CSV (Excel)", icona: FileDown, onSelect: esportaCsv }] : undefined}
        nuovo={{ etichetta: t("Nuova richiesta"), onClick: () => setNewOpen(true), disabled: !canCreate }}
      />
      <OperationalSummary compatto fascia label={t("Riepilogo richieste d’offerta")} title={t("Le richieste ai fornitori")} icon={FileQuestion} error={isError} note={t("Richieste aperte, risposte e aggiudicazioni nel perimetro corrente.")}>
        <OperationalSummaryMetric
          icon={FileQuestion}
          label={t("Aperte")}
          value={kpis.aperte}
          hint={t("bozze, inviate e in valutazione")}
          tone="blue"
          isLoading={isLoading}
          onClick={() => selectKpi("aperte")}
          active={status === "aperte" && !focus}
        />
        <OperationalSummaryMetric
          icon={Inbox}
          label={t("Da valutare")}
          value={kpis.risposte}
          hint={t("richieste con almeno una risposta")}
          tone="amber"
          isLoading={isLoading}
          onClick={() => selectKpi("aperte", "risposte")}
          active={focus === "risposte"}
        />
        <OperationalSummaryMetric
          icon={Clock}
          label={t("In attesa di risposte")}
          value={kpis.attesa}
          hint={t("richieste con fornitori in attesa")}
          tone="orange"
          isLoading={isLoading}
          onClick={() => selectKpi("aperte", "attesa")}
          active={focus === "attesa"}
        />
        <OperationalSummaryMetric
          icon={Trophy}
          label={t("Aggiudicate")}
          value={kpis.aggiudicate}
          hint={t("richieste assegnate a un fornitore")}
          tone="green"
          isLoading={isLoading}
          onClick={() => selectKpi("aggiudicata")}
          active={status === "aggiudicata"}
        />
      </OperationalSummary>
      <BarraElenco label={t("Filtri richieste d’offerta")}
        destra={<>
          {view === "elenco" && !telefono && <SceltaColonne colonne={tab.scelta} compatto />}
          <OperationalViewSwitch
            value={view}
            onChange={(v) => update({ vista: v, ambito: archive.scope })}
          />
        </>}>
        <div className={RICERCA_ELENCO}>
            <Search className="absolute left-3 top-2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label={t("Cerca richieste d’offerta")}
              placeholder={t("Cerca richiesta, articoli o note…")}
              value={search}
              onChange={(e) => update({ cerca: e.target.value })}
              className="h-8 pl-9 text-xs"
            />
          </div><UniformSelect aria-label={t("Stato richieste d’offerta")} className={cn(TENDINA_STATO_BARRA, "rounded-md border bg-background px-3")} value={status} onChange={e => update({ stato: e.target.value, focus: null })}>{STATUSES.map(id => <option key={id} value={id}>{id === "tutti" ? t("Tutti gli stati") : id === "aperte" ? t("Aperte") : RDO_STATUS_LABELS[id]}</option>)}</UniformSelect><OperationalExtraFilters count={Number(order !== "all") + Number(supplier !== "all") + Number(period !== "tutto") + Number(!!focus) + Number(archive.scope !== "all")}>      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">

          <OperationalHelp>
            {t("Apri una richiesta per invitare i fornitori, registrare una risposta o confrontare le offerte.")}
          </OperationalHelp>

          <Select value={order} onValueChange={(v) => update({ commessa: v })}>
            <SelectTrigger
              aria-label={t("Commessa richieste d’offerta")}
              className="h-8 w-[165px] text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutte le commesse")}</SelectItem>
              <SelectItem value="none">{t("Senza commessa")}</SelectItem>
              {commesse.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={supplier}
            onValueChange={(v) => update({ fornitore: v })}
          >
            <SelectTrigger
              aria-label={t("Fornitore invitato")}
              className="h-8 w-[165px] text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti i fornitori")}</SelectItem>
              {availableSuppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!!active && (
            <Button size="sm" variant="ghost" onClick={clear}>
              <X className="h-3.5 w-3.5" />
              {t("Azzera ({n})", { n: active })}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 sm:flex-nowrap">

          <Select value={period} onValueChange={(v) => update({ periodo: v })}>
            <SelectTrigger
              aria-label={t("Creazione richiesta")}
              className="h-8 w-[190px] shrink-0 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tutto">{t("Creazione: sempre")}</SelectItem>
              <SelectItem value="30">{t("Ultimi 30 giorni")}</SelectItem>
              <SelectItem value="90">{t("Ultimi 90 giorni")}</SelectItem>
              <SelectItem value="anno">{t("Quest’anno")}</SelectItem>
              <SelectItem value="personalizzato">{t("Intervallo di date")}</SelectItem>
            </SelectContent>
          </Select>
          {period === "personalizzato" && <OperationalDateRange from={dateFrom} to={dateTo} onChange={values => update(values)} />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <OperationalArchive
            label={t("richieste d’offerta")}
            scope={archive.scope}
            onChange={(v) =>
              archive.setScope(v, ["rdo_stato", "rdo_focus", "rdo_pagina"])
            }
            active={base.filter((r) => OPEN.includes(r.status)).length}
            history={base.filter((r) => !OPEN.includes(r.status)).length}
          />
          <span>{t("{n} di {totale} richieste", { n: filtered.length, totale: rfqs.length })}</span>
          <Button
            variant={focus === "scadute" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={focus === "scadute"}
            onClick={() =>
              update({
                focus: focus === "scadute" ? null : "scadute",
                stato: "aperte",
              })
            }
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            {t("Risposta scaduta ({n})", { n: base.filter(overdue).length })}
          </Button>
        </div>
      </div></OperationalExtraFilters>
      </BarraElenco>
      {ricercaDocumento.errors.length ? <p role="alert" className="text-sm text-destructive">{ricercaDocumento.errors.map(error => t(error)).join(' ')}</p> : contenutiRicerca.isSearching ? <Skeleton className="h-60 w-full" /> : contenutiRicerca.isError ? <div role="alert" className="rounded border p-3 text-sm">{t(contenutiRicerca.error instanceof PurchasingSearchError ? contenutiRicerca.error.message : "Impossibile cercare nei contenuti delle richieste. La ricerca non è completa.")} {!(contenutiRicerca.error instanceof PurchasingSearchError && contenutiRicerca.error.kind === "too-broad") && <Button variant="link" size="sm" onClick={() => void contenutiRicerca.refetch()}>{t("Riprova")}</Button>}</div> : isError ? (
        <div role="alert" className="rounded-xl border p-6 text-sm">
          {t("Impossibile caricare le richieste d’offerta. Riprova ricaricando la pagina.")}
        </div>
      ) : isLoading ? (
        <Skeleton className="h-60 w-full" />
      ) : !filtered.length ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <FileQuestion className="mx-auto mb-3 h-8 w-8 text-slate-300" />
          <p className="text-sm text-muted-foreground">
            {rfqs.length
              ? archive.scope === "active"
                ? t("Nessuna richiesta aperta con questi filtri. Le richieste concluse sono nello storico.")
                : t("Nessuna richiesta con questi filtri.")
              : t("Nessuna richiesta d’offerta. Crea una richiesta per raccogliere e confrontare i prezzi dei fornitori.")}
          </p>
          {archive.scope === "active" &&
            base.some((r) => !OPEN.includes(r.status)) && (
              <Button
                variant="outline"
                className="mt-3"
                onClick={() =>
                  archive.setScope("history", ["rdo_stato", "rdo_focus"])
                }
              >
                {t("Consulta storico")}
              </Button>
            )}
          {!!active && (
            <Button variant="outline" className="mt-3" onClick={clear}>
              {t("Azzera filtri")}
            </Button>
          )}
        </div>
      ) : view === "pipeline" ? (
        <>
          <OperationalBoard
            label={t("Pipeline richieste d’offerta")}
            onOpen={(r) => navigate(`/azienda/richieste-offerta/${r.id}`)}
            renderActions={(r) =>
              r.purchase_order_id ? (
                <Button asChild variant="ghost" size="icon" className="h-6 w-6">
                  <Link
                    to={`/azienda/ordini-acquisto/${r.purchase_order_id}`}
                    aria-label={t("Apri ordine d’acquisto")}
                    title={t("Ordine d’acquisto collegato")}
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              ) : null
            }
            onMove={canCreate ? moveDocument : undefined}
            disabled={movement.saving}
            getLabel={(r) => r.rfq_number}
            columns={STAGES.map((s) => ({
              ...s,
              label: t(s.label),
              hint: t(s.hint),
              items: filtered.filter((r) =>
                s.id === "chiusa"
                  ? ["chiusa", "annullata"].includes(r.status)
                  : r.status === s.id,
              ),
            }))}
            renderCard={card}
          />
        </>
      ) : (
        <>
          {selection.toolbar}
          {selection.confirmation}
          {telefono ? (
            <ElencoTelefono etichetta={t("Elenco richieste d’offerta")}>
              {visible.map((r) => (
                <RigaElenco key={r.id} href={`/azienda/richieste-offerta/${r.id}`} spenta={r.status === "annullata"}
                  segno={selection.enabled ? selection.checkbox(r.id, r.rfq_number) : undefined}
                  titolo={r.titolo}
                  nota={note(r.rfq_number, r.order_id && r.orders?.order_code)}
                  altraNota={<><span className={overdue(r) ? "text-allerta-700 dark:text-allerta-300" : undefined}>{overdue(r) ? t("Scaduta") : t("Risposta entro")} {dataIt(r.scadenza_offerte)}</span>{r.data_fabbisogno && ` · ${t("Serve entro")} ${dataIt(r.data_fabbisogno)}`}</>}
                  valore={<MiglioreOfferta richiesta={r} contatori={contatori[r.id]} />}
                  stato={<><StatoRiga tono={TONO_RDO[r.status]}>{t(RDO_STATUS_LABELS[r.status] ?? r.status)}</StatoRiga> · {contatori[r.id]?.risposte ?? 0}/{contatori[r.id]?.invitati ?? 0}</>} />
              ))}
            </ElencoTelefono>
          ) : (
          <OperationalTable label={t("Elenco richieste d’offerta")}>
            <thead className="border-b bg-muted/50 text-left">
              <tr>
                {selection.enabled && <th scope="col">{selection.header}</th>}
                {tab.teste()}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} className="border-b hover:bg-muted/30">
                  {selection.enabled && <td>{selection.checkbox(r.id, r.rfq_number)}</td>}
                  {tab.celle({
                    numero: (
                  <td className="p-3">
                    <Link
                      to={`/azienda/richieste-offerta/${r.id}`}
                      className="whitespace-nowrap font-mono text-xs text-primary hover:underline"
                    >
                      {r.rfq_number}
                    </Link>
                  </td>
                    ),
                    oggetto: (
                  <td>
                    <Link
                      to={`/azienda/richieste-offerta/${r.id}`}
                      className="block min-w-56 max-w-80 truncate font-medium hover:text-primary hover:underline"
                      title={r.titolo}
                    >
                      {r.titolo}
                    </Link>
                  </td>
                    ),
                    commessa: (
                  <td className="whitespace-nowrap p-3 text-muted-foreground">
                    {r.order_id ? (
                      <Link
                        to={`/azienda/ordini/${r.order_id}`}
                        className="text-primary hover:underline"
                      >
                        {r.orders?.order_code ?? t("Apri commessa")}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                    ),
                    risposta_entro: (
                  <td
                    className={cn(
                      "p-3 whitespace-nowrap",
                      overdue(r) && "text-orange-800",
                    )}
                  >
                    {dataIt(r.scadenza_offerte)}
                    {overdue(r) && <span className="ml-1.5 text-xs">{t("Scaduta")}</span>}
                  </td>
                    ),
                    serve_entro: (
                  <td className="whitespace-nowrap p-3 text-muted-foreground">
                    {dataIt(r.data_fabbisogno)}
                  </td>
                    ),
                    risposte: (
                  <td className="p-3">{response(r)}</td>
                    ),
                    migliore: (
                    <td className="whitespace-nowrap p-3 text-right tabular-nums">
                      <MiglioreOfferta richiesta={r} contatori={contatori[r.id]} />
                    </td>
                    ),
                    stato: (
                  <td className="p-3">
                    <Badge
                      className={cn(
                        "whitespace-nowrap",
                        RDO_STATUS_COLORS[r.status],
                      )}
                    >
                      {t(RDO_STATUS_LABELS[r.status] ?? r.status)}
                    </Badge>
                  </td>
                    ),
                  })}
                </tr>
              ))}
            </tbody>
          </OperationalTable>
          )}
          <OperationalPagination
            page={page}
            total={filtered.length}
            onChange={(v) => update({ pagina: String(v) })}
            label={t("Pagine richieste d’offerta")}
          />
        </>
      )}
      {movement.dialog}
      <Dialog open={newOpen && canCreate} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Nuova richiesta d'offerta")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="rdo-titolo">{t("Cosa ti serve")}</Label>
              <Input
                id="rdo-titolo"
                value={titolo}
                onChange={(e) => setTitolo(e.target.value)}
                placeholder={t("Es. Ferro d'armatura per fondazioni lotto B")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rdo-desc">
                {t("Dettagli per il fornitore (facoltativo)")}
              </Label>
              <Textarea
                id="rdo-desc"
                rows={2}
                value={descrizione}
                onChange={(e) => setDescrizione(e.target.value)}
                placeholder={t("Condizioni, luogo di consegna, requisiti particolari.")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="rdo-fab">{t("Serve in cantiere entro")}</Label>
                <Input
                  id="rdo-fab"
                  type="date"
                  value={fabbisogno}
                  onChange={(e) => setFabbisogno(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rdo-scad">{t("Risposta entro")}</Label>
                <Input
                  id="rdo-scad"
                  type="date"
                  value={scadenza}
                  onChange={(e) => setScadenza(e.target.value)}
                />
              </div>
            </div>
            <p className="text-xs text-slate-500">
              {t("Prossimo passo: elenchi cosa serve e a quali fornitori. Se l'hai già chiesta per telefono o WhatsApp, la segni come chiesta e scrivi i prezzi quando arrivano.")}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewOpen(false)}>
              {t("Annulla")}
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!canCreate || !titolo.trim() || create.isPending}
            >
              {create.isPending ? t("Creazione...") : t("Crea richiesta")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
