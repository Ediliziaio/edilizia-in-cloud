import { ElencoTelefono, RigaElenco, note } from "@/components/shared/ElencoTelefono";
import { DuplicateChecks } from "./TreasuryChecks";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useLayoutEffect, useEffect, useMemo, useState, useRef, lazy, Suspense } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  Search,
  SlidersHorizontal,
  Columns3,
  Download,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  ArrowDownLeft,
  ExternalLink,
  MessageSquare,
  Loader2,
  Receipt,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, type VoceAltre } from "@/components/orders/TestataScheda";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useAuth } from "@/contexts/AuthContext";
import { formatDateIt } from "@/lib/formatters";
import { formatTreasuryCurrency as money } from "@/lib/treasury";
import { neutralizeCsvFormula } from "@/lib/csvExport";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import {
  bankRpc,
  bankCausale,
  bankVisibilityKey,
  bankState,
  bankJobs,
  bankFiltersPayload,
  loadBankPage,
  loadBankApertiVecchi,
  bankFiltriApertiVecchi,
  EMPTY_BANK_FILTERS,
  CONTEXT_LABELS,
  type BankFilters,
  type BankMovement,
  type BankPage,
} from "@/lib/finance/bankWorkspace";
import { BankMovementDetail, type BankDetailSection } from "./BankMovementDetail";
const BankReconciliationWorkspace = lazy(() => import("./BankReconciliationWorkspace").then(m => ({ default: m.BankReconciliationWorkspace })));
import { prettyTxDesc } from "./txLabel";
import { controparteMovimento } from "./controparteDaCausale";
import { useContropartiMovimenti, type ControparteMovimento } from "@/lib/finance/cassaVoci";

/** Da dove viene il nome, detto a chi ci passa sopra: un nome certo non è un'ipotesi. */
const SPIEGA_ORIGINE: Record<string, string> = {
  documento: "dal documento abbinato",
  motore: "dal documento che questo movimento paga",
  istituto: "la banca del conto",
  ente: "versamento F24",
  conto: "giroconto tra conti tuoi",
};
import { CategoriaMovimento } from "./CategoriaMovimento";
import { ChiudiSpeseBancarie } from "./ChiudiSpeseBancarie";
import { useVociMovimenti } from "@/lib/finance/cassaVoci";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AvvisoImportBanca } from "@/components/tesoreria/AvvisoImportBanca";

const columns = {
  category: "Categoria",
  state: "Riconciliazione",
  matched: "Abbinato",
  remaining: "Residuo",
  documents: "Fatture e pagamenti",
  jobs: "Commesse",
  contexts: "Altri riferimenti",
  notes: "Note interne",
  reference: "Riferimento",
  value_date: "Data valuta",
};
type Column = keyof typeof columns;
const defaults: Column[] = [
  "state",
  "category",
  "remaining",
  "documents",
  "jobs",
  "contexts",
  "notes",
];
const ordini: Record<string, string> = {
  date: "Dal più recente",
  amount: "Dall'importo più alto",
};
const states: Record<string, string> = {
  all: "Tutti i movimenti",
  work: "Da lavorare",
  suggestion: "Da verificare",
  pending: "Da collegare",
  partial: "Parziali",
  reconciled: "Riconciliate",
  ignored: "Senza fattura",
};
const categoryChoices = [
  "Clienti",
  "Fornitori",
  "Stipendi",
  "Affitti",
  "Tasse & Tributi",
  "Utenze",
  "Assicurazioni",
  "Ristorazione",
  "Trasferte",
  "Bancario",
  "Entrata",
];
type FeedProps = {
  companyId: string;
  refreshKey?: number;
  mode?: "all" | "reconcile";
};

function savedColumns(key: string): Column[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(raw)
      ? raw.filter((k): k is Column => typeof k === "string" && Object.hasOwn(columns, k))
      : defaults;
  } catch {
    return defaults;
  }
}

export default function TransactionsFeed(props: FeedProps) {
  const { user } = useAuth();
  const scope = JSON.stringify([props.companyId, user?.id]);
  const [params, setParams] = useSearchParams();
  const [initialScope] = useState(scope);
  useEffect(() => {
    if (initialScope !== scope && params.has("movimento")) {
      const next = new URLSearchParams(params);
      next.delete("movimento");
      setParams(next, { replace: true });
    }
  }, [scope, initialScope, params, setParams]);

  // Il cambio di azienda o di utente chiude anche selezioni ed esportazioni pendenti.
  return <ScopedFeed key={scope} {...props} initialMovement={initialScope === scope ? params.get("movimento") : null} />;
}

function ScopedFeed({
  companyId,
  refreshKey = 0,
  mode = "all",
  initialMovement,
}: FeedProps & { initialMovement: string | null }) {
  const tr = useT();
  const telefono = useIsMobile();
  const perms = usePermissions();
  // 20290914360000: associare (riconciliazione .1, senza cascata) e la voce di cassa (tesoreria .4).
  const puoAssociare = perms.canReconcileBankTransactions && !azioneNegata(perms, "can_reconcile_bank_transactions.1", false);
  const puoClassificare = perms.canReconcileBankTransactions && !azioneNegata(perms, "can_view_tesoreria.4");
  const { user } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [speseBancarie, setSpeseBancarie] = useState(false);
  const until = params.get("apertiAl");
  const [filters, setFilters] = useState<BankFilters>(() =>
    mode==="reconcile" && until && /^\d{4}-\d{2}-\d{2}$/.test(until)
      ? bankFiltriApertiVecchi({fino_al:until})
      : ({
    ...EMPTY_BANK_FILTERS,
    state: mode === "reconcile" ? "work" : "all",
  }));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const exportContext = useMemo(() => ({ companyId, userId: user?.id }), [companyId, user?.id]);
  const [pendingExport, setPendingExport] = useState<typeof exportContext | null>(null);
  const exporting = pendingExport === exportContext;
  const [scanning, setScanning] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  // «Fai lo stesso per i simili» (lotto D): la conferma in blocco si apre solo su questi movimenti.
  const [simili, setSimili] = useState<string[] | null>(null);
  const [selected, setSelected] = useState(initialMovement);
  const [detailSection, setDetailSection] = useState<BankDetailSection>();
  // v2 (14/11/2026): la colonna Categoria è diventata di serie; le scelte salvate
  // prima non la contenevano e l'avrebbero tenuta nascosta.
  const prefKey = `eic:bank-columns:v2:${user?.id ?? "user"}:${companyId}`;
  const [visible, setVisible] = useState<Column[]>(() => savedColumns(prefKey));
  useEffect(() => {
    if (filters.search === search) return;
    const t = setTimeout(() => {
      setFilters((f) => ({ ...f, search }));
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search, filters.search]);
  const change = (key: keyof BankFilters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(0);
  };
  const validation = useMemo(() => {
    try {
      bankFiltersPayload(filters);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : tr("Filtri non validi");
    }
  }, [filters]);
  const data = useQuery({
    queryKey: [
      "bank-movimenti-workspace",
      companyId,
      filters,
      page,
      refreshKey,
      bankVisibilityKey(perms),
    ],
    queryFn: ({ signal }) => loadBankPage(companyId, filters, page, signal),
    enabled: !!companyId && !validation,
    retry: false,
  });
  // La coda dei vecchi (28/11/2026): quanti sono aperti da oltre 30 giorni e quanto valgono,
  // per tutta l'azienda e non solo per i filtri a video. La chiave parte come quella del
  // registro, così si aggiorna con lui dopo ogni riconciliazione.
  const vecchi = useQuery({
    queryKey: [
      "bank-movimenti-workspace",
      "aperti-vecchi",
      companyId,
      refreshKey,
      bankVisibilityKey(perms),
    ],
    queryFn: () => loadBankApertiVecchi(companyId, 30),
    enabled: !!companyId,
    retry: false,
  });
  const filtriVecchi = vecchi.data ? bankFiltriApertiVecchi(vecchi.data) : null;
  const guardandoVecchi =
    !!filtriVecchi &&
    filters.state === filtriVecchi.state &&
    filters.to === filtriVecchi.to &&
    filters.sort === filtriVecchi.sort &&
    filters.account === filtriVecchi.account;
  const mostraVecchi = () => {
    if (!filtriVecchi) return;
    // Tutti i conti: il conteggio è dell'azienda intera, e le righe devono tornare con lui.
    setFilters(filtriVecchi);
    setSearch("");
    setPage(0);
  };
  const idsPagina = (data.data?.rows ?? []).map(r => r.id);
  const analisi = useQuery({
    queryKey: ["bank-movimenti-workspace", companyId, "esiti", idsPagina, refreshKey, bankVisibilityKey(perms)],
    queryFn: () => bankRpc<Record<string, {esito: string | null; natura: string | null; il: string | null}>>(
      "tesoreria_esiti_pagina", { p_company: companyId, p_ids: idsPagina }),
    enabled: !!companyId && !validation && idsPagina.length > 0 && perms.canReconcileBankTransactions,
    retry: false,
    refetchInterval: query => Object.values(query.state.data ?? {}).some(e => !e.esito) ? 60000 : false,
  });
  const aperti = (data.data?.rows ?? []).filter(r => analisi.data?.[r.id]);
  const daControllare = aperti.filter(r => {
    const stato = analisi.data?.[r.id]?.esito;
    return stato && stato !== "automatico";
  });
  const attesa = aperti.filter(r => !analisi.data?.[r.id]?.esito).length;
  const vociPagina = useVociMovimenti(
    visible.includes("category") ? companyId : null,
    (data.data?.rows ?? []).map((r) => r.id),
  );
  // Chi sta dall'altra parte: lo decide il server, con la stessa regola di prima nota e scadenzario.
  const contropartiPagina = useContropartiMovimenti(
    companyId,
    (data.data?.rows ?? []).map((r) => r.id),
  );
  // I conti col nome che si legge — «BPER Banca ···0769» — deciso dal server, lo stesso che compare
  // nella colonna «Conto» e nel popup: l'Open Banking li chiama tutti «Account» (19/11/2026).
  const accounts = useQuery({
    queryKey: ["bank-workspace-accounts", companyId, refreshKey],
    queryFn: async () => {
      const righe = await bankRpc<Array<{ id: string; nome: string; currency: string | null; attivo: boolean }>>(
        "tesoreria_conti", { p_company: companyId });
      return righe ?? [];
    },
    enabled: !!companyId,
  });
  const active = Object.entries(filters).filter(
    ([k, v]) => v !== EMPTY_BANK_FILTERS[k as keyof BankFilters],
  );
  const shown = Object.keys(columns).filter((k) =>
    visible.includes(k as Column),
  ) as Column[];
  const reset = () => {
    setFilters({
      ...EMPTY_BANK_FILTERS,
      state: mode === "reconcile" ? "work" : "all",
    });
    setSearch("");
    setPage(0);
  };
  const select = (key: Column) =>
    setVisible((v) => {
      const next = v.includes(key) ? v.filter((x) => x !== key) : [...v, key];
      try {
        localStorage.setItem(prefKey, JSON.stringify(next));
      } catch {
        /* Preferences do not affect financial data. */
      }
      return next;
    });
  function close() {
    setSelected(null);
    setDetailSection(undefined);
    if (params.has("movimento")) {
      const next = new URLSearchParams(params);
      next.delete("movimento");
      setParams(next, { replace: true });
    }
  }
  function openMovement(id: string, section?: BankDetailSection) {
    setDetailSection(section);
    setSelected(id);
  }
  async function scan() {
    setScanning(true);
    try {
      const n = await bankRpc<number>("bank_suggerisci_riconciliazioni", {
        p_company: companyId,
      });
      toast.success(tr("{n} nuove proposte da verificare", { n: String(n ?? "") }), {
        description: tr("Nessun pagamento registrato automaticamente."),
      });
      refreshFinancialQueries(client);
      change("state", "suggestion");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Analisi non riuscita"));
    } finally {
      setScanning(false);
    }
  }
  // Una richiesta avviata prima di un cambio azienda o di sessione
  // non deve consegnare un file nel nuovo contesto, nemmeno dopo A → B → A.
  const exportEpoch = useRef(0);
  useLayoutEffect(() => {
    return () => { exportEpoch.current++; };
  }, [companyId, user?.id]);

  async function exportAll() {
    const epoch = exportEpoch.current;
    setPendingExport(exportContext);
    try {
      const entries: BankMovement[] = [];
      let count = -1;
      for (let offset = 0; count < 0 || offset < count; offset += 100) {
        const result = await bankRpc<BankPage>("bank_movimenti_elenco", {
          p_company: companyId,
          p_filters: bankFiltersPayload(filters),
          p_offset: offset,
          p_limit: 100,
        });
        if (epoch !== exportEpoch.current) return;
        if (count >= 0 && count !== result.count)
          throw new Error(
            tr("I movimenti sono cambiati durante l’esportazione. Riprova."),
          );
        count = result.count;
        entries.push(...result.rows);
        if (!result.rows.length) break;
      }
      if (
        entries.some((m) => !m.id?.trim() || !m.account_id?.trim()) ||
        entries.length !== count ||
        new Set(entries.map((r) => r.id)).size !== entries.length
      )
        throw new Error(tr("Esportazione incompleta: aggiorna e riprova."));
      // Le controparti di TUTTE le righe esportate, non solo di quelle a schermo: il foglio deve
      // dire gli stessi nomi della tabella.
      const controparti: Record<string, ControparteMovimento> = {};
      for (let i = 0; i < entries.length; i += 200) {
        Object.assign(controparti, await bankRpc<Record<string, ControparteMovimento>>("tesoreria_controparti", {
          p_company: companyId,
          p_movimenti: entries.slice(i, i + 200).map((r) => r.id),
        }) ?? {});
        if (epoch !== exportEpoch.current) return;
      }
      const matrix: unknown[][] = [
        [
          "Data",
          "Controparte",
          "Importo",
          "Causale",
          "Conto",
          "Valuta",
          "Stato",
          "Abbinato",
          "Residuo",
          "Documenti",
          "Commesse",
          "Altri riferimenti",
          "Note interne",
          "Riferimento",
          "Data valuta",
          "ID azienda",
          "ID conto",
          "ID movimento",
          "Revisione abbinamenti",
          "Fonte controparte",
          "Controparte dedotta",
        ],
        ...entries.map((m) => {
          const cp = controparteMovimento(m, controparti[m.id]);
          return [
            m.booking_date,
            cp.nome,
            String(m.amount).replace(".", ","),
            m.description ?? "",
            m.account_name,
            m.currency,
            bankState(m).label,
            String(m.links.matched).replace(".", ","),
            String(m.links.remaining).replace(".", ","),
            m.links.financial.map((f) => `${f.label}: ${f.amount}`).join(" | "),
            bankJobs(m)
              .map((j) => j.label)
              .join(" | "),
            m.links.contexts
              .map((c) => `${CONTEXT_LABELS[c.kind]}: ${c.label} (${c.amount})`)
              .join(" | "),
            m.note,
            m.reference,
            m.value_date,
            companyId,
            m.account_id,
            m.id,
            m.links.revision,
            cp.origine,
            cp.nome ? (cp.dedotta ? "Sì" : "No") : "",
          ];
        }),
      ];
      const csv =
        "\uFEFF" +
        matrix
          .map((row) =>
            row
              .map(
                (v) =>
                  '"' +
                  neutralizeCsvFormula(String(v ?? "")).replaceAll('"', '""') +
                  '"',
              )
              .join(";"),
          )
          .join("\r\n");
      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `movimenti-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(tr("Esportati {n} movimenti", { n: entries.length }));
    } catch (e) {
      if (epoch !== exportEpoch.current) return;
      toast.error(e instanceof Error ? e.message : tr("Esportazione non riuscita"));
    } finally {
      if (epoch === exportEpoch.current) setPendingExport(null);
    }
  }
  function cell(m: BankMovement, k: Column | "counterparty" | "account") {
    switch (k) {
      case "counterparty": {
        // La banca a volte non manda il nome: lo si ricava dalla causale e lo si dice.
        const cp = controparteMovimento(m, contropartiPagina.data?.[m.id]);
        return (
          <span
            className={`block max-w-56 truncate ${cp.dedotta ? "text-muted-foreground" : ""}`}
            title={cp.dedotta ? tr("{nome} · ricavato dalla causale: la banca non ha comunicato il nome", { nome: String(cp.nome ?? "") }) : (cp.nome ? `${cp.nome}${SPIEGA_ORIGINE[cp.origine ?? ""] ? ` · ${tr(SPIEGA_ORIGINE[cp.origine ?? ""])}` : ""}` : "")}
          >
            {cp.nome || "—"}
          </span>
        );
      }
      case "account":
        return (
          <span className="block max-w-52 truncate" title={m.account_name}>
            {m.account_name || "—"}
          </span>
        );
      case "category":
        return (
          <CategoriaMovimento
            company={companyId}
            tx={m.id}
            importo={m.amount}
            revisione={m.links.revision}
            voce={vociPagina.data?.[m.id]}
            testoVecchio={m.category}
            puoModificare={puoClassificare && m.status === "booked"}
            compatta
          />
        );
      case "state": {
        const s = bankState(m);
        return (
          <button
            type="button"
            onClick={() => openMovement(m.id)}
            aria-label={tr("{label}: apri {m}", { label: String(s.label ?? ""), m: String(prettyTxDesc(m) ?? "") })}
          >
            <Badge
              variant="outline"
              className={`whitespace-nowrap ${s.className}`}
            >
              {s.label}
            </Badge>
          </button>
        );
      }
      case "matched":
        return money(m.links.matched, "—", m.currency);
      case "remaining":
        return money(m.links.remaining, "—", m.currency);
      case "documents":
        return m.links.financial.length ? (
          <button
            type="button"
            className="max-w-60 truncate text-left text-primary hover:underline"
            onClick={() => openMovement(m.id, "documents")}
            title={m.links.financial.map((f) => f.label).join(" · ")}
          >
            {m.links.financial[0].label}
            {m.links.financial.length > 1 &&
              ` +${m.links.financial.length - 1}`}
          </button>
        ) : puoAssociare ? (
          <button
            className="text-primary hover:underline"
            onClick={() => openMovement(m.id, "documents")}
            aria-label={tr("Collega fatture e pagamenti: {m}", { m: String(prettyTxDesc(m) ?? "") })}
          >
            {tr("Collega")}
          </button>
        ) : (
          <span className="text-muted-foreground">—</span>
        );
      case "jobs": {
        const jobs = bankJobs(m);
        return jobs.length ? (
          <span className="flex items-center gap-1">
            <Link
              to={jobs[0].url!}
              className="block max-w-48 truncate text-primary hover:underline"
              title={jobs[0].label}
            >
              {jobs[0].label}
            </Link>
            {jobs.length > 1 && (
              <button
                onClick={() => openMovement(m.id, "contexts")}
                className="rounded bg-muted px-1.5 py-0.5 text-xs"
              >
                +{jobs.length - 1}
              </button>
            )}
          </span>
        ) : (
          <button
            className="text-primary hover:underline"
            onClick={() => openMovement(m.id, "contexts")}
          >
            {puoAssociare ? tr("Collega") : "—"}
          </button>
        );
      }
      case "contexts": {
        const list = m.links.contexts.filter((c) => c.kind !== "commessa");
        return list.length ? (
          <button
            onClick={() => openMovement(m.id, "contexts")}
            className="max-w-52 truncate text-left hover:underline"
            title={list.map((c) => c.label).join(" · ")}
          >
            {list[0].label}
            {list.length > 1 && ` +${list.length - 1}`}
          </button>
        ) : (
          "—"
        );
      }
      case "notes":
        return m.note ? (
          <button
            type="button"
            title={m.note}
            onClick={() => openMovement(m.id)}
            className="flex max-w-64 items-center gap-2 text-left"
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{m.note}</span>
          </button>
        ) : (
          <button
            type="button"
            className="text-muted-foreground hover:underline"
            onClick={() => openMovement(m.id)}
          >
            {perms.canReconcileBankTransactions ? tr("Aggiungi nota") : "—"}
          </button>
        );
      case "reference":
        return <span title={m.reference ?? ""}>{m.reference || "—"}</span>;
      case "value_date":
        return formatDateIt(m.value_date);
    }
  }
  const altre: VoceAltre[] = [
    ...(perms.canReconcileBankTransactions && telefono ? [{ etichetta: tr("Trova corrispondenze"), icona: Sparkles, onSelect: (): void => void scan(), disabled: scanning }] : []),
    ...(perms.canReconcileBankTransactions ? [{ etichetta: tr("Chiudi le spese bancarie"), icona: Receipt, onSelect: () => setSpeseBancarie(true) }] : []),
    { etichetta: tr("Esporta risultati"), icona: Download, onSelect: () => void exportAll(), disabled: exporting || !!validation || !data.data?.count },
  ];
  return (
    <div className="space-y-3">
      {/* I comandi stanno in alto accanto al titolo della pagina, come nelle altre (24/12/2026). */}
      <h2 className="sr-only">{mode === "reconcile" ? tr("Verifica e riconcilia") : tr("Movimenti bancari")}</h2>
      <ComandiPagina
        azioni={perms.canReconcileBankTransactions && (
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => void scan()} disabled={scanning}>
            {scanning ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {tr("Trova corrispondenze")}
          </Button>
        )}
        altre={altre}
        nuovo={perms.canReconcileBankTransactions && <Button size="sm" className={BOTTONE_NUOVO} onClick={() => setReconciling(true)}>{tr("Riconcilia")}</Button>}
      />
      <div className="eic-barra-elenco rounded-xl border bg-card p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1 sm:max-w-md">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={tr("Cerca movimenti")}
              placeholder={tr("Causale, nome, importo, data, fattura, commessa o note…")}
              className="h-8 pl-8 sm:text-xs max-sm:h-9"
            />
          </div>
          {/* Lo stato è una tendina sola, non una fila di pulsanti. */}
          <UniformSelect aria-label={tr("Stato dei movimenti")} value={filters.state} onChange={(e) => change("state", e.target.value)}
            className="h-8 max-w-44 rounded-md border bg-background px-2.5 text-xs">
            {Object.entries(states).map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
          </UniformSelect>
          <UniformSelect
            aria-label={tr("Filtra per conto")}
            value={filters.account}
            onChange={(e) => change("account", e.target.value)}
            className="h-8 max-w-44 rounded-md border bg-background px-2.5 text-xs"
          >
            <option value="all">{tr("Tutti i conti")}</option>
            {accounts.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}{a.attivo === false ? ` ${tr("· chiuso")}` : ""}
              </option>
            ))}
          </UniformSelect>
          <Button variant={expanded ? "scelta" : "outline"} size="sm" className={BOTTONE_SECONDARIO} onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
            <SlidersHorizontal />
            {tr("Filtri")} {active.length > 0 && `(${active.length})`}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "ml-auto px-2")} aria-label={tr("Colonne")} title={tr("Colonne")}>
                <Columns3 />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {Object.entries(columns).map(([k, l]) => (
                <DropdownMenuCheckboxItem
                  key={k}
                  checked={visible.includes(k as Column)}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={() => select(k as Column)}
                >
                  {tr(l)}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {accounts.isError && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {tr("Elenco conti non disponibile.")}{" "}
            <button
              className="underline"
              onClick={() => void accounts.refetch()}
            >
              {tr("Riprova")}
            </button>
          </p>
        )}
        {expanded && (
          <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                [
                  "direction",
                  "Direzione",
                  [
                    ["all", "Entrate e uscite"],
                    ["credit", "Entrate"],
                    ["debit", "Uscite"],
                  ],
                ],
                ["sort", "Ordina per", Object.entries(ordini)],
                [
                  "linked",
                  "Collegamenti",
                  [
                    ["all", "Tutti"],
                    ["yes", "Con collegamenti"],
                    ["no", "Senza collegamenti"],
                    ...Object.entries(CONTEXT_LABELS),
                  ],
                ],
                [
                  "category",
                  "Categoria",
                  [
                    ["all", "Tutte le categorie"],
                    ...Array.from(
                      new Set([
                        ...categoryChoices,
                        ...(data.data?.facets?.categories ?? []),
                      ]),
                    )
                      .sort()
                      .map((c) => [c, c]),
                  ],
                ],
                [
                  "currency",
                  "Valuta",
                  [
                    ["all", "Tutte le valute"],
                    ...Array.from(
                      new Set([
                        "EUR",
                        ...(accounts.data ?? []).map(
                          (a) => a.currency || "EUR",
                        ),
                        ...(data.data?.facets?.currencies ?? []),
                      ]),
                    ).map((c) => [c, c]),
                  ],
                ],
              ] as [keyof BankFilters, string, string[][]][]
            ).map(([k, label, opts]) => (
              <label key={k} className="text-xs text-muted-foreground">
                {tr(label)}
                <UniformSelect
                  aria-label={tr(label)}
                  value={filters[k]}
                  onChange={(e) => change(k, e.target.value)}
                  className="mt-1 h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground"
                >
                  {opts.map(([v, l]) => (
                    <option key={v} value={v}>
                      {tr(l)}
                    </option>
                  ))}
                </UniformSelect>
              </label>
            ))}
            {(
              [
                ["from", "Dal", "date"],
                ["to", "Al", "date"],
                ["min", "Importo minimo (assoluto)", "text"],
                ["max", "Importo massimo (assoluto)", "text"],
              ] as [keyof BankFilters, string, string][]
            ).map(([k, l, t]) => (
              <label key={k} className="text-xs text-muted-foreground">
                {tr(l)}
                <Input
                  aria-label={tr(l)}
                  type={t}
                  inputMode={t === "text" ? "decimal" : undefined}
                  value={filters[k]}
                  onChange={(e) => change(k, e.target.value)}
                  className="mt-1 text-foreground"
                />
              </label>
            ))}
          </div>
        )}
        {active.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {active.map(([k, v]) => (
              <button
                key={k}
                onClick={() => {
                  if (k === "search") setSearch("");
                  change(
                    k as keyof BankFilters,
                    EMPTY_BANK_FILTERS[k as keyof BankFilters],
                  );
                }}
                className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-1 text-xs"
                aria-label={tr("Rimuovi filtro {k}", { k: String(k ?? "") })}
              >
                <span className="truncate">
                  {k === "state"
                    ? tr(states[v])
                    : k === "sort"
                      ? `${tr("Ordina per")}: ${tr(ordini[v] ?? v)}`
                    : k === "account"
                      ? accounts.data?.find((a) => a.id === v)?.nome ||
                        tr("Conto selezionato")
                      : `${tr(({ search: "Ricerca", direction: "Direzione", category: "Categoria", currency: "Valuta", linked: "Collegamenti", from: "Dal", to: "Al", min: "Minimo", max: "Massimo" } as Record<string, string>)[k] ?? k)}: ${v}`}
                </span>
                <X className="h-3 w-3 shrink-0" />
              </button>
            ))}
            <button
              onClick={reset}
              className="text-xs text-primary hover:underline"
            >
              {tr("Ripristina filtri")}
            </button>
          </div>
        )}
      </div>
      {!validation && !data.isFetching && !data.isError && <DuplicateChecks rows={data.data?.rows ?? []} open={openMovement} />}
      {perms.canReconcileBankTransactions && !validation && !data.isFetching && !data.isError && analisi.isError &&
        <button className="text-sm underline" onClick={() => void analisi.refetch()}>{tr("Analisi non disponibile · Riprova")}</button>}
      {perms.canReconcileBankTransactions && !validation && !data.isFetching && !data.isError && !analisi.isError && aperti.length > 0 && (
        <details className="rounded-xl border bg-card px-4 py-3 text-sm">
          <summary className="cursor-pointer">
            <strong>{tr("Regole automatiche · pagina corrente")}</strong> · {daControllare.length} {tr("da verificare")} · {aperti.length - daControllare.length - attesa} {tr("con riscontro univoco")} · {attesa} {tr("in attesa di analisi")}
          </summary>
          <p className="my-2 text-xs text-muted-foreground">{tr("Ultimi esiti salvati sui movimenti aperti. Apri una riga per aggiornare la verifica prima di confermare.")}</p>
          {daControllare.map(r => {
            const e = analisi.data![r.id];
            const stati: Record<string,string> = {scelta:"Più alternative", proposta:"Proposta", conflitto:"Conflitto", scartato:"Scartato"};
            const nature: Record<string,string> = {possibile_acconto:"Possibile acconto", riba_distinta:"Distinta Ri.Ba.", addebito_diretto:"Addebito diretto", spesa_bancaria:"Spesa bancaria", anticipo_fatture:"Anticipo fatture", spesa_carta:"Carta", bollettino:"Bollettino", sconosciuta:"Da identificare", stipendi:"Stipendi", f24:"F24", acconto:"Acconto", parziale:"Parziale", documento:"Documento", finanziamento:"Finanziamento"};
            return <button key={r.id} onClick={() => openMovement(r.id)}
              className="flex w-full gap-3 border-t py-2 text-left hover:bg-muted">
              <span>{tr(stati[e.esito!] ?? "Da gestire")}</span>
              <span className="min-w-0 flex-1 truncate">{bankCausale(r)}</span>
              <span>{tr(nature[e.natura ?? ""] ?? "Dettagli")} ›</span>
            </button>;
          })}
        </details>
      )}
      {(vecchi.data?.numero ?? 0) > 0 && vecchi.data && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-orange-200 bg-orange-50/60 px-4 py-2 text-sm text-orange-950 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-100"
        >
          <span>
            <strong>{vecchi.data.numero}</strong>{" "}
            {tr("aperti da oltre {giorni} giorni ·", { giorni: String(vecchi.data.giorni) })}{" "}
            <strong>{money(vecchi.data.importo, "—", "EUR")}</strong>
            {vecchi.data.piu_vecchio && (
              <span className="text-orange-800 dark:text-orange-300">
                {" "}
                {tr("· il più vecchio del {data}", { data: formatDateIt(vecchi.data.piu_vecchio) })}
              </span>
            )}
          </span>
          <Button
            size="sm"
            variant={guardandoVecchi ? "secondary" : "outline"}
            className="h-7 border-orange-200 bg-white text-xs dark:bg-card"
            disabled={guardandoVecchi}
            onClick={mostraVecchi}
          >
            {guardandoVecchi ? tr("In vista, dal più grande") : tr("Mostra dal più grande")}
          </Button>
        </div>
      )}
      {validation && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 p-3 text-sm text-destructive"
        >
          {validation}
        </p>
      )}
      {!validation && data.isError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 p-4 text-sm"
        >
          <p>{tr("Movimenti non disponibili: {message}", { message: String(data.error.message ?? "") })}</p>
          <Button
            size="sm"
            variant="outline"
            className="mt-2"
            onClick={() => void data.refetch()}
          >
            {tr("Riprova")}
          </Button>
        </div>
      )}
      {!validation && !data.isError && (
        <>
          {data.data?.totals.map((t) => (
            <div
              key={t.currency}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-muted/20 px-4 py-3 text-sm"
            >
              <span className="font-medium">{tr("{n} movimenti · {currency}", { n: String(t.n ?? ""), currency: String(t.currency ?? "") })}</span>
              <span>
                {tr("Entrate")}{" "}
                <strong className="text-emerald-700">
                  {money(t.income, "—", t.currency)}
                </strong>
              </span>
              <span>
                {tr("Uscite")}{" "}
                <strong className="text-red-700">
                  {money(t.expenses, "—", t.currency)}
                </strong>
              </span>
              <span className="rounded-md bg-amber-50 px-2 py-1 text-amber-900">
                <strong>{t.unreconciled_count ?? 0}</strong> {tr("da riconciliare ·")} <strong>{money(t.unreconciled_amount ?? 0, "—", t.currency)}</strong>
              </span>
              <span>
                {tr("Saldo dei movimenti")}{" "}
                <strong>{money(t.net, "—", t.currency)}</strong>
              </span>
            </div>
          ))}
          {telefono && !!data.data?.rows.length ? (
            <ElencoTelefono etichetta={tr("Movimenti")}>
              {data.data.rows.map((m) => (
                <RigaElenco key={m.id} onApri={() => openMovement(m.id)}
                  titolo={controparteMovimento(m, contropartiPagina.data?.[m.id]).nome || "—"}
                  nota={note(formatDateIt(m.booking_date), bankCausale(m))}
                  altraNota={note(m.account_name, vociPagina.data?.[m.id] ? undefined : m.category)}
                  valore={<span className={m.amount >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}>{money(m.amount, "—", m.currency)}</span>}
                  stato={m.status !== "booked" ? tr("In attesa") : tr(bankState(m).label)} />
              ))}
            </ElencoTelefono>
          ) : (
          <div className="max-h-[70vh] overflow-auto rounded-xl border bg-card">
            {/* Un movimento per riga: niente a capo, la causale intera sta nel title e nel dettaglio. */}
            <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap [&_td]:py-2 [&_th]:py-2.5">
              <thead className="sticky top-0 z-20 bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="sticky left-0 top-0 z-30 min-w-[112px] bg-muted px-4 py-3 text-left max-sm:static">
                    {tr("Data")}
                  </th>
                  <th className="min-w-48 px-4 py-3 text-left">{tr("Controparte")}</th>
                  <th className="min-w-36 px-4 py-3 text-right">{tr("Importo")}</th>
                  <th className="min-w-64 px-4 py-3 text-left">
                    {tr("Causale")}
                  </th>
                  <th className="min-w-44 px-4 py-3 text-left">{tr("Conto")}</th>
                  {shown.map((k) => (
                    <th key={k} className="px-4 py-3 text-left">
                      {tr(columns[k])}
                    </th>
                  ))}
                  <th className="sticky right-0 bg-card px-3 py-3 text-right">
                    {tr("Dettaglio")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.isPending ? (
                  <tr>
                    <td
                      colSpan={shown.length + 6}
                      className="p-8 text-center"
                      role="status"
                    >
                      {tr("Caricamento movimenti…")}
                    </td>
                  </tr>
                ) : data.data?.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={shown.length + 6}
                      className="p-10 text-center text-muted-foreground"
                    >
                      {tr("Nessun movimento con questi filtri.")}
                      {active.length > 0 && (
                        <Button variant="link" onClick={reset}>
                          {tr("Ripristina filtri")}
                        </Button>
                      )}
                      {active.length === 0 && <AvvisoImportBanca companyId={companyId} />}
                    </td>
                  </tr>
                ) : (
                  data.data?.rows.map((m) => (
                    <tr key={m.id} className="border-t hover:bg-muted/20">
                      <td className="sticky left-0 z-10 min-w-[112px] bg-card px-4 py-3 max-sm:static">
                        {formatDateIt(m.booking_date)}
                      </td>
                      <td className="max-w-56 px-4 py-3">
                        {cell(m, "counterparty")}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${m.amount >= 0 ? "text-emerald-700" : "text-red-700"}`}
                      >
                        {money(m.amount, "—", m.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="flex max-w-full items-center gap-2 text-left font-medium hover:text-primary"
                          onClick={() => openMovement(m.id)}
                          title={bankCausale(m)}
                        >
                          {m.transaction_type === "credit" ? (
                            <ArrowDownLeft className="h-4 w-4 shrink-0 text-emerald-600" />
                          ) : (
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-red-600" />
                          )}
                          <span className="block max-w-[360px] truncate">{bankCausale(m)}</span>
                          {m.status !== "booked" && (
                            <span className="shrink-0 text-xs font-normal text-muted-foreground">
                              {tr("· in attesa in banca")}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="max-w-52 px-4 py-3">
                        {cell(m, "account")}
                      </td>
                      {shown.map((k) => (
                        <td key={k} className="max-w-80 px-4 py-3">
                          {cell(m, k)}
                        </td>
                      ))}
                      <td className="sticky right-0 bg-card px-3 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={tr("Dettaglio movimento: {m}", { m: String(prettyTxDesc(m) ?? "") })}
                          onClick={() => openMovement(m.id)}
                        >
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {tr("{n} risultati · pagina {pagina} di {pagine}", { n: data.data?.count ?? 0, pagina: page + 1, pagine: Math.max(1, Math.ceil((data.data?.count ?? 0) / 50)) })}
              {data.isFetching && !data.isPending && ` ${tr("· aggiornamento…")}`}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 0 || data.isFetching}
                onClick={() => setPage((p) => p - 1)}
                aria-label={tr("Pagina precedente")}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  (page + 1) * 50 >= (data.data?.count ?? 0) || data.isFetching
                }
                onClick={() => setPage((p) => p + 1)}
                aria-label={tr("Pagina successiva")}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </>
      )}
      {speseBancarie && perms.canReconcileBankTransactions && (
        <ChiudiSpeseBancarie
          companyId={companyId}
          accounts={accounts.data ?? []}
          contoIniziale={filters.account !== "all" ? filters.account : undefined}
          dalIniziale={filters.from || undefined}
          alIniziale={filters.to || undefined}
          open={speseBancarie}
          onOpenChange={setSpeseBancarie}
          onFatto={() => refreshFinancialQueries(client)}
        />
      )}
      {reconciling && perms.canReconcileBankTransactions && <Suspense fallback={<p role="status">{tr("Apertura riconciliazione…")}</p>}><BankReconciliationWorkspace key={`${companyId}:${user?.id}:${simili?.join(",") ?? ""}`} company={companyId} filters={filters} accounts={accounts.data ?? []} soloMovimenti={simili ?? undefined} onClose={() => { setReconciling(false); setSimili(null); }} /></Suspense>}
      {selected && companyId && (
        <BankMovementDetail
          key={`${companyId}:${selected}`}
          company={companyId}
          id={selected}
          initialSection={detailSection}
          onClose={close}
          onRiconciliaSimili={perms.canReconcileBankTransactions ? (ids) => { close(); setSimili(ids); setReconciling(true); } : undefined}
        />
      )}
    </div>
  );
}
