import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Home,
  HardHat,
  Wallet,
  TrendingUp,
  LayoutGrid,
  Search,
  Bell,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  ClipboardList,
  FileText,
  CalendarDays,
  Users,
  Check,
  Clock3,
  TriangleAlert,
  MapPin,
  Phone,
  Mail,
  Download,
  RefreshCw,
  Building2,
  WifiOff,
  Pencil,
  Layers,
  Receipt,
  CheckCheck,
  X,
} from "lucide-react";
import {
  Actor,
  Repository,
  Workspace,
  Role,
  Invoice,
  demoAccess,
  gross,
  money,
  num,
  quoteTotals,
  siteCosts,
  siteProgress,
  stageProgress,
  today,
  visibleWorkspace,
} from "./model";
import {
  createDemoRepository,
  resetDemo,
  simulateFailure,
} from "./demoRepository";
import {
  Button,
  Empty,
  External,
  Heading,
  IconButton,
  Notice,
  Progress,
  Row,
  Section,
  Sheet,
  Spinner,
  Tag,
} from "./ui";
import Editor from "./forms";
import {
  download,
  instructionsDocument,
  invoiceDocument,
  quoteDocument,
} from "./documents";
import "./mobile.css";

const demoRepository = createDemoRepository();
const roleNames: Role[] = [
  "Titolare",
  "Ufficio",
  "Commerciale",
  "Capocantiere",
  "Operaio",
];
const names: Record<Role, string> = {
  Titolare: "Andrea",
  Ufficio: "Elena",
  Commerciale: "Giulia Conti",
  Capocantiere: "Marco Riva",
  Operaio: "Paolo Villa",
};
export default function MobilePreview() {
  const [role, setRole] = useState<Role>(() => {
    try {
      const r = localStorage.getItem("eic-mobile-preview-role") as Role;
      return roleNames.includes(r) ? r : "Titolare";
    } catch {
      return "Titolare";
    }
  });
  const actor = useMemo<Actor>(
    () => ({
      role,
      name: names[role],
      access: demoAccess(role),
      ...(["Operaio", "Capocantiere"].includes(role)
        ? { siteIds: ["caviglia"] }
        : {}),
    }),
    [role],
  );
  const base = useLocation().pathname.startsWith("/mobile-preview")
    ? "/mobile-preview"
    : "";
  const navigate = useNavigate();
  return (
    <MobileApp
      key={role}
      repo={demoRepository}
      actor={actor}
      base={base}
      rolePicker={
        <select
          aria-label="Ruolo della preview"
          value={role}
          onChange={(e) => {
            const r = e.target.value as Role;
            try {
              localStorage.setItem("eic-mobile-preview-role", r);
            } catch {
              /* Role remains in memory. */
            }
            setRole(r);
            navigate(base || "/");
          }}
        >
          {roleNames.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      }
    />
  );
}
export interface LiveActions {
  open: (kind: string, id?: string, siteId?: string) => void;
}
export function MobileApp({
  repo,
  actor,
  base,
  rolePicker,
  liveActions,
}: {
  repo: Repository;
  actor: Actor;
  base: string;
  rolePicker?: ReactNode;
  liveActions?: LiveActions;
}) {
  const [raw, setRaw] = useState<Workspace | null>(null),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(""),
    [toast, setToast] = useState(""),
    [online, setOnline] = useState(navigator.onLine),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("Tutti"),
    [period, setPeriod] = useState(30),
    [selectedPoint, setSelectedPoint] = useState(0),
    [diaryDate, setDiaryDate] = useState(""),
    [diaryStage, setDiaryStage] = useState(""),
    [resetConfirm, setResetConfirm] = useState(false);
  const location = useLocation(),
    navigate = useNavigate(),
    [params, setParams] = useSearchParams();
  const path = location.pathname.slice(base.length).split("/").filter(Boolean),
    page = path[0] || "oggi",
    id = path[1] || "",
    sub = path[2] || "panoramica";
  const data = useMemo(
    () => (raw ? visibleWorkspace(raw, actor) : null),
    [raw, actor],
  );
  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setRaw(await repo.read());
    } catch (e) {
      setLoadError(
        e instanceof Error ? e.message : "Dati non disponibili. Riprova.",
      );
    } finally {
      setLoading(false);
    }
  }, [repo]);
  useEffect(() => {
    let active = true;
    repo
      .read()
      .then((d) => {
        if (active) {
          setRaw(d);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (active) {
          setLoadError(
            e instanceof Error ? e.message : "Dati non disponibili.",
          );
          setLoading(false);
        }
      });
    const off = repo.subscribe?.(() => void refresh());
    const network = () => setOnline(navigator.onLine);
    const resumed = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    document.addEventListener("visibilitychange", resumed);
    return () => {
      active = false;
      off?.();
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
      document.removeEventListener("visibilitychange", resumed);
    };
  }, [repo, refresh]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 4500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const go = (url: string) => {
    setFilter("Tutti");
    setDiaryDate("");
    setDiaryStage("");
    navigate(`${base}/${url}`);
  };
  const close = () => {
    const p = new URLSearchParams(params);
    ["form", "id", "site", "stage", "search"].forEach((k) => p.delete(k));
    setParams(p, { replace: true });
  };
  const form = (kind: string, recordId = "", siteId = "", stageId = "") => {
    if (repo.mode === "live" && kind !== "actions") {
      liveActions?.open(kind, recordId, siteId);
      return;
    }
    const p = new URLSearchParams();
    p.set("form", kind);
    if (recordId) p.set("id", recordId);
    if (siteId) p.set("site", siteId);
    if (stageId) p.set("stage", stageId);
    setParams(p);
  };
  const notify = async (work: () => Promise<unknown>, success: string) => {
    try {
      await work();
      setToast(success);
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Operazione non riuscita.");
    }
  };
  const a = actor.access,
    field = ["Capocantiere", "Operaio"].includes(actor.role),
    demo = repo.mode === "demo";
  const nav =
    actor.role === "Commerciale"
      ? [
          { key: "oggi", label: "Oggi", icon: Home },
          { key: "opportunita", label: "Opportunità", icon: TrendingUp },
          { key: "preventivi", label: "Preventivi", icon: FileText },
          { key: "agenda", label: "Agenda", icon: CalendarDays },
          { key: "menu", label: "Menu", icon: LayoutGrid },
        ]
      : [
          { key: "oggi", label: "Oggi", icon: Home },
          ...(a.sites
            ? [{ key: "cantieri", label: "Cantieri", icon: HardHat }]
            : []),
          ...(a.finance
            ? [{ key: "conti", label: "Conti", icon: Wallet }]
            : a.invoices
              ? [{ key: "fatture", label: "Fatture", icon: Receipt }]
              : field
                ? [{ key: "diario", label: "Diario", icon: ClipboardList }]
                : []),
          ...(a.sales
            ? [{ key: "vendite", label: "Vendite", icon: TrendingUp }]
            : field
              ? [{ key: "squadra", label: "Squadra", icon: Users }]
              : []),
          { key: "menu", label: "Menu", icon: LayoutGrid },
        ];
  const activeNav =
    ["opportunita", "preventivi"].includes(page) && actor.role !== "Commerciale"
      ? "vendite"
      : page === "lavorazioni"
        ? "cantieri"
        : page === "rapportini" && field
          ? "diario"
          : page;
  const header = (
    title: string,
    subtitle?: string,
    back?: () => void,
    action?: ReactNode,
  ) => (
    <Heading title={title} subtitle={subtitle} back={back} action={action} />
  );
  const callToAction = (
    label: string,
    kind: string,
    siteId = "",
    stageId = "",
  ) => (
    <Button onClick={() => form(kind, "", siteId, stageId)}>
      <Plus size={18} />
      {label}
    </Button>
  );
  const denied = (
    <Empty
      title="Area non disponibile"
      detail="Questa funzione non è prevista dai permessi del tuo ruolo."
      action={<Button onClick={() => go("oggi")}>Torna a Oggi</Button>}
    />
  );
  function invoiceRow(i: Invoice) {
    return (
      <Row
        key={i.id}
        icon={i.direction === "in" ? <ArrowDownLeft /> : <ArrowUpRight />}
        tone={
          i.status === "Scaduta"
            ? "orange"
            : i.direction === "in"
              ? "green"
              : "blue"
        }
        title={i.party}
        detail={`${i.number} · ${shortDate(i.due)} · ${i.status}`}
        end={<b>{money(gross(i.net, i.vat))}</b>}
        onClick={() => go(`fatture/${i.id}`)}
      />
    );
  }
  function siteCard(site: Workspace["sites"][number], compact = false) {
    return (
      <button
        className={`mv-site-card ${compact ? "compact" : ""}`}
        key={site.id}
        onClick={() => go(`cantieri/${site.id}`)}
      >
        <div className="mv-inline">
          <span className="mv-building">
            <Building2 />
          </span>
          <Tag tone={site.status === "Da verificare" ? "orange" : "green"}>
            {site.status}
          </Tag>
          <ChevronRight size={18} />
        </div>
        <h3>{site.name}</h3>
        <p>
          <MapPin size={13} />
          {site.address}
        </p>
        <Progress
          value={
            demo ? siteProgress(site.id, data!.stages) : (site.progress ?? null)
          }
          label="Avanzamento operativo"
        />
        <div className="mv-site-footer">
          <span>{site.next || "Nessun impegno pianificato"}</span>
          <span className="mv-mini-avatar">
            {site.contact
              .split(" ")
              .map((x) => x[0])
              .slice(0, 2)
              .join("")}
          </span>
        </div>
      </button>
    );
  }
  function quoteRows() {
    return data!.quotes.map((q) => (
      <Row
        key={q.id}
        icon={<FileText />}
        title={q.title}
        detail={`${q.number} · ${data!.clients.find((c) => c.id === q.clientId)?.name ?? ""}`}
        end={
          <>
            <b>{money(quoteTotals(q).total)}</b>
            <Tag>{q.status}</Tag>
          </>
        }
        onClick={() => go(`preventivi/${q.id}`)}
      />
    ));
  }
  function opportunityRows() {
    return data!.opportunities
      .filter((o) => filter === "Tutti" || o.status === filter)
      .map((o) => (
        <Row
          key={o.id}
          icon={<TrendingUp />}
          tone="orange"
          title={o.title}
          detail={`${o.status} · ${shortDate(o.nextDate)} · ${o.next}`}
          end={<b>{money(o.value)}</b>}
          onClick={() => go(`opportunita/${o.id}`)}
        />
      ));
  }
  function reportRows(reports: Workspace["reports"]) {
    return reports.map((r) => (
      <Row
        key={r.id}
        icon={<ClipboardList />}
        tone="green"
        title={r.description}
        detail={`${shortDate(r.date)} · ${r.operator} · ${num(r.hours * r.people)} ore uomo${r.photos.length ? ` · ${r.photos.length} foto` : ""}`}
        onClick={() => go(`rapportini/${r.id}`)}
      />
    ));
  }
  function costRows(costs: Workspace["costs"]) {
    return costs.map((c) => (
      <Row
        key={c.id}
        icon={<Receipt />}
        title={c.supplier}
        detail={`${data!.sites.find((s) => s.id === c.siteId)?.name ?? ""} · ${c.category}`}
        end={
          <b>
            {money(c.net)}
            <small>netto</small>
          </b>
        }
        onClick={() => go(`costi/${c.id}`)}
      />
    ));
  }
  function diary(siteId?: string, stageId?: string) {
    const entries = data!.entries.filter(
      (e) =>
        (!siteId || e.siteId === siteId) &&
        (!stageId || e.stageId === stageId) &&
        (!diaryDate || e.date.startsWith(diaryDate)) &&
        (!diaryStage || e.stageId === diaryStage) &&
        (filter === "Tutti" || e.type === filter),
    );
    return (
      <>
        <div className="mv-filter-inputs">
          <label>
            Giorno
            <input
              type="date"
              aria-label="Filtra diario per data"
              value={diaryDate}
              onChange={(e) => setDiaryDate(e.target.value)}
            />
          </label>
          {!stageId && (
            <label>
              Lavorazione
              <select
                aria-label="Filtra diario per lavorazione"
                value={diaryStage}
                onChange={(e) => setDiaryStage(e.target.value)}
              >
                <option value="">Tutte</option>
                {data!.stages
                  .filter((s) => !siteId || s.siteId === siteId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
        <div className="mv-tabs small">
          {[
            ["Tutti", "Tutti"],
            ["report", "Rapportini"],
            ["progress", "Avanzamento"],
            ["issue", "Problemi"],
            ["document", "Documenti"],
          ].map(([value, label]) => (
            <button
              key={value}
              className={filter === value ? "active" : ""}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mv-card">
          {entries.length ? (
            entries.map((e) => (
              <Row
                key={`${e.id}-${e.type}`}
                icon={
                  e.type === "report" ? (
                    <ClipboardList />
                  ) : e.type === "issue" ? (
                    <TriangleAlert />
                  ) : (
                    <Clock3 />
                  )
                }
                tone={e.type === "issue" ? "orange" : "blue"}
                title={e.title}
                detail={`${shortDate(e.date)} · ${e.detail}`}
                onClick={
                  e.type === "report"
                    ? () => go(`rapportini/${e.recordId}`)
                    : e.stageId
                      ? () => go(`lavorazioni/${e.stageId}`)
                      : undefined
                }
              />
            ))
          ) : (
            <Empty
              title="Nessuna attività per questi filtri"
              detail="Le nuove registrazioni appariranno qui."
            />
          )}
        </div>
      </>
    );
  }
  let content: ReactNode = null;
  if (data) {
    const balance = data.accounts.reduce((n, b) => n + b.balance, 0),
      blocked = data.stages.filter((s) => s.blocked),
      invoices = data.invoices;
    const incoming = invoices.filter(
        (i) => i.direction === "in" && i.status !== "Pagata",
      ),
      outgoing = invoices.filter(
        (i) => i.direction === "out" && i.status !== "Pagata",
      );
    const primary = (kind: string, label: string, siteId = "", stageId = "") =>
      callToAction(label, kind, siteId, stageId);
    if (page === "oggi")
      content = (
        <>
          <div className="mv-greeting">
            <div>
              <p className="mv-eyebrow">
                {new Intl.DateTimeFormat("it-IT", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  timeZone: "Europe/Rome",
                }).format(new Date())}
              </p>
              <h1>
                Ciao, {actor.name.split(" ")[0]}
                <span className="mv-orange-dot">.</span>
              </h1>
              <p>
                {field
                  ? "Il tuo lavoro, a portata di mano."
                  : actor.role === "Commerciale"
                    ? "Le relazioni di oggi, i lavori di domani."
                    : "La tua impresa, con uno sguardo."}
              </p>
            </div>
            <span className="mv-avatar">
              {actor.name[0]}
              {actor.role === "Titolare" ? "R" : ""}
            </span>
          </div>
          {a.finance ? (
            <div className="mv-home-grid">
              <button className="mv-balance" onClick={() => go("conti")}>
                <div className="mv-inline">
                  <span>
                    <span className="mv-balance-dot" />
                    Disponibilità confermata
                  </span>
                  <ArrowUpRight size={19} />
                </div>
                <strong>{money(balance)}</strong>
                <small>
                  {data.accounts.length} conti · Dati{" "}
                  {demo ? "dimostrativi" : "bancari"}
                </small>
                <svg viewBox="0 0 400 70" aria-hidden="true">
                  <defs>
                    <linearGradient id="cash-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#71c8ff" stopOpacity=".25" />
                      <stop offset="1" stopColor="#71c8ff" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 60 C25 58 32 28 62 38 S100 48 122 25 S158 39 182 22 S211 40 240 17 S273 32 300 14 S340 30 365 8 S389 13 400 4 V70 H0Z"
                    fill="url(#cash-fill)"
                  />
                  <path
                    d="M0 60 C25 58 32 28 62 38 S100 48 122 25 S158 39 182 22 S211 40 240 17 S273 32 300 14 S340 30 365 8 S389 13 400 4"
                    fill="none"
                    stroke="#85cdff"
                    strokeWidth="2.5"
                  />
                </svg>
                <div className="mv-balance-bottom">
                  <span>
                    Incassi attesi
                    <b>
                      +
                      {money(
                        incoming.reduce((n, i) => n + gross(i.net, i.vat), 0),
                      )}
                    </b>
                  </span>
                  <span>
                    Pagamenti previsti
                    <b>
                      −
                      {money(
                        outgoing.reduce((n, i) => n + gross(i.net, i.vat), 0),
                      )}
                    </b>
                  </span>
                </div>
              </button>
              <div className="mv-home-aside">
                <div className="mv-mini-stats">
                  <button onClick={() => go("cantieri")}>
                    <HardHat />
                    <strong>{data.sites.length}</strong>
                    <span>Cantieri attivi</span>
                  </button>
                  <button onClick={() => go("vendite")}>
                    <TrendingUp />
                    <strong>
                      {data.opportunities.length + data.quotes.length}
                    </strong>
                    <span>Trattative e offerte</span>
                  </button>
                </div>
                <Button onClick={() => form("actions")} className="mv-orange">
                  <Plus />
                  Nuova registrazione
                </Button>
                <p className="mv-helper">Rapportino, costo o preventivo.</p>
              </div>
            </div>
          ) : field ? (
            <>
              <div className="mv-field-hero">
                <span className="mv-eyebrow">IL TUO CANTIERE OGGI</span>
                <h2>{data.sites[0]?.name ?? "Nessun cantiere assegnato"}</h2>
                <p>
                  <MapPin size={14} />
                  {data.sites[0]?.address}
                </p>
                {data.sites[0] &&
                  primary("report", "Compila il rapportino", data.sites[0].id)}
              </div>
            </>
          ) : (
            <div className="mv-role-hero">
              <span className="mv-glyph">
                <FileText />
              </span>
              <div>
                <h2>
                  {actor.role === "Commerciale"
                    ? "Facciamo il prossimo passo."
                    : "Tutto pronto per la giornata."}
                </h2>
                <p>
                  {actor.role === "Commerciale"
                    ? `${data.opportunities.length} opportunità da seguire`
                    : `${invoices.length} fatture da verificare`}
                </p>
              </div>
              {primary(
                actor.role === "Commerciale" ? "quote" : "cost",
                actor.role === "Commerciale"
                  ? "Nuovo preventivo"
                  : "Registra un costo",
              )}
            </div>
          )}
          <div className="mv-content-grid">
            <Section
              title={
                actor.role === "Commerciale" ? "Prossime azioni" : "Da seguire"
              }
              action={
                <button className="mv-link" onClick={() => go("avvisi")}>
                  Vedi tutto
                  <ChevronRight size={14} />
                </button>
              }
            >
              <div className="mv-card">
                {a.invoices &&
                  incoming
                    .filter((i) => i.due < today())
                    .slice(0, 1)
                    .map((i) => (
                      <Row
                        key={i.id}
                        icon={<Clock3 />}
                        tone="orange"
                        title="Un incasso da seguire"
                        detail={`${i.party} · Fattura ${i.number} scaduta`}
                        end={<b>{money(gross(i.net, i.vat))}</b>}
                        onClick={() => go(`fatture/${i.id}`)}
                      />
                    ))}
                {blocked.slice(0, 1).map((s) => (
                  <Row
                    key={s.id}
                    icon={<TriangleAlert />}
                    tone="orange"
                    title={s.name}
                    detail={s.blocked}
                    onClick={() => go(`lavorazioni/${s.id}`)}
                  />
                ))}
                {a.sales &&
                  (actor.role === "Commerciale"
                    ? opportunityRows()
                    : data.quotes
                        .slice(0, 1)
                        .map((q) => (
                          <Row
                            key={q.id}
                            icon={<FileText />}
                            title="Un preventivo da completare"
                            detail={`${q.title} · Bozza`}
                            onClick={() => go(`preventivi/${q.id}`)}
                          />
                        )))}
                {!a.sales &&
                  !blocked.length &&
                  (!a.invoices || !incoming.some((i) => i.due < today())) && (
                    <Row
                      icon={<CheckCheck />}
                      tone="green"
                      title="La giornata è sotto controllo"
                      detail="Apri il cantiere per leggere istruzioni e attività."
                      onClick={() => go("cantieri")}
                    />
                  )}
              </div>
            </Section>
            <Section
              title={
                a.sales && !a.sites ? "I tuoi preventivi" : "Attività recenti"
              }
            >
              <div className="mv-card">
                {a.sales && !a.sites
                  ? quoteRows()
                  : data.entries
                      .slice(0, 2)
                      .map((e) => (
                        <Row
                          key={e.id}
                          icon={
                            e.type === "report" ? <ClipboardList /> : <Clock3 />
                          }
                          tone="green"
                          title={e.title}
                          detail={e.detail}
                          onClick={() =>
                            e.type === "report"
                              ? go(`rapportini/${e.recordId}`)
                              : go(`cantieri/${e.siteId}/diario`)
                          }
                        />
                      ))}
                {!data.entries.length && !a.sales && (
                  <Empty title="Nessuna attività recente" />
                )}
              </div>
            </Section>
          </div>
          {a.sites && (
            <Section
              title="I tuoi cantieri"
              action={
                <button className="mv-link" onClick={() => go("cantieri")}>
                  Tutti
                  <ChevronRight size={14} />
                </button>
              }
            >
              <div className="mv-sites-grid">
                {data.sites.slice(0, 3).map((s) => siteCard(s, true))}
              </div>
            </Section>
          )}
          <div className="mv-bottom-note">
            <span className="mv-live-dot" />
            {demo
              ? "Esempi realistici · salvati su questo dispositivo"
              : "Sessione autenticata · servizi condivisi"}
          </div>
        </>
      );
    else if (page === "cantieri" && a.sites) {
      const site = data.sites.find((s) => s.id === id);
      content = !id ? (
        <>
          {header(
            "Cantieri",
            `${data.sites.length} cantieri, un unico punto di partenza.`,
          )}
          <div className="mv-sites-grid">
            {data.sites.map((s) => siteCard(s))}
          </div>
          {!data.sites.length && (
            <Empty
              title="Nessun cantiere assegnato"
              detail="I lavori abilitati al tuo utente compariranno qui."
            />
          )}
        </>
      ) : !site ? (
        <>
          {header("Cantiere", undefined, () => go("cantieri"))}
          <Empty title="Cantiere non disponibile" />
        </>
      ) : (
        <>
          {header(site.name, site.address, () => go("cantieri"))}
          <nav className="mv-tabs" aria-label="Aree del cantiere">
            {["panoramica", "lavorazioni", "diario", "documenti"].map((t) => (
              <button
                key={t}
                className={sub === t ? "active" : ""}
                onClick={() => go(`cantieri/${id}/${t}`)}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </nav>
          {sub === "panoramica" ? (
            <>
              <div className="mv-card mv-padding">
                <div className="mv-inline">
                  <Tag tone={site.status === "In corso" ? "green" : "orange"}>
                    {site.status}
                  </Tag>
                  <span className="mv-helper">{site.contact}</span>
                </div>
                <Progress
                  value={
                    demo
                      ? siteProgress(id, data.stages)
                      : (site.progress ?? null)
                  }
                  label="Avanzamento operativo"
                />
                <p className="mv-next">
                  <CalendarDays size={18} />
                  {site.next || "Nessun impegno pianificato"}
                </p>
                {a.reports && primary("report", "Nuovo rapportino", id)}
              </div>
              <Section title="Prima di iniziare">
                <div className="mv-card mv-padding">
                  <h3>Istruzioni di cantiere</h3>
                  <p className="mv-body-text">
                    {site.instructions ||
                      "Consulta i documenti originali del cantiere."}
                  </p>
                  <button
                    className="mv-link"
                    onClick={() => go(`cantieri/${id}/documenti`)}
                  >
                    Apri documenti
                    <External />
                  </button>
                </div>
              </Section>
              {a.costs && (
                <Section title="Numeri della commessa">
                  <div className="mv-stats-grid">
                    <div>
                      <small>Costi registrati · netto</small>
                      <strong>{money(siteCosts(id, data))}</strong>
                    </div>
                    <div>
                      <small>Budget · netto</small>
                      <strong>{money(site.budget)}</strong>
                    </div>
                  </div>
                  <div className="mv-card">
                    {[
                      ["SAL validati", site.validatedSal],
                      ["Fatturato", site.invoiced],
                      ["Incassato", site.received],
                    ].map(([label, value]) => (
                      <div className="mv-number-row" key={label}>
                        <span>{label}</span>
                        <b>{money(value as number)}</b>
                      </div>
                    ))}
                    <Row
                      icon={<Receipt />}
                      title="Costi e acquisti"
                      detail="Spese, ricevute e collegamenti"
                      onClick={() => go(`costi?site=${id}`)}
                    />
                  </div>
                  <Button secondary onClick={() => form("cost", "", id)}>
                    <Plus />
                    Registra costo
                  </Button>
                </Section>
              )}
              <Section title="Referente">
                <div className="mv-card">
                  <Row
                    icon={<Users />}
                    title={site.contact || "Referente non indicato"}
                    detail={site.phone}
                    end={
                      site.phone ? (
                        <a
                          className="mv-contact"
                          href={`tel:${site.phone}`}
                          aria-label={`Chiama ${site.contact}`}
                        >
                          <Phone size={19} />
                        </a>
                      ) : undefined
                    }
                  />
                </div>
              </Section>
            </>
          ) : sub === "lavorazioni" ? (
            <>
              {a.plan && primary("stage", "Aggiungi fase", id)}
              {data.stages
                .filter((s) => s.siteId === id && !s.parentId)
                .map((s) => (
                  <section className="mv-phase" key={s.id}>
                    <button
                      className="mv-phase-title"
                      onClick={() => go(`lavorazioni/${s.id}`)}
                    >
                      <Layers size={19} />
                      <strong>{s.name}</strong>
                      <span>{stageProgress(s, data.stages)}%</span>
                      <ChevronRight size={16} />
                    </button>
                    <div className="mv-card">
                      {data.stages
                        .filter((c) => c.parentId === s.id)
                        .map((c) => (
                          <Row
                            key={c.id}
                            icon={c.blocked ? <TriangleAlert /> : <HardHat />}
                            tone={c.blocked ? "orange" : "blue"}
                            title={c.name}
                            detail={
                              c.blocked
                                ? "Bloccata · Tocca per leggere il motivo"
                                : `${c.planned == null ? `${c.percent}%` : num(c.done) + " / " + num(c.planned) + " " + c.unit} · ${c.origin}`
                            }
                            end={<b>{stageProgress(c, data.stages)}%</b>}
                            onClick={() => go(`lavorazioni/${c.id}`)}
                          />
                        ))}
                      {!data.stages.some((c) => c.parentId === s.id) && (
                        <div className="mv-padding">
                          <Progress
                            value={stageProgress(s, data.stages)}
                            label="Stato della fase"
                          />
                        </div>
                      )}
                      {a.plan && (
                        <button
                          className="mv-add-row"
                          onClick={() => form("stage", "", id, s.id)}
                        >
                          <Plus size={17} />
                          Aggiungi sottofase
                        </button>
                      )}
                    </div>
                  </section>
                ))}
              {!data.stages.some((s) => s.siteId === id) && (
                <Empty
                  title="Nessuna lavorazione"
                  detail="Crea la prima fase per organizzare il lavoro."
                />
              )}
            </>
          ) : sub === "diario" ? (
            <>
              {a.reports && primary("report", "Nuovo rapportino", id)}
              {diary(id)}
            </>
          ) : (
            <>
              <Notice>
                I documenti della preview sono dimostrativi. Nel gestionale si
                aprono gli originali con accesso riservato.
              </Notice>
              <div className="mv-card">
                <Row
                  icon={<FileText />}
                  title="Istruzioni di cantiere"
                  detail="Revisione 02 · PDF dimostrativo"
                  end={<Download size={18} />}
                  onClick={() =>
                    notify(
                      async () =>
                        download(
                          await instructionsDocument(
                            site.name,
                            site.instructions,
                          ),
                          `istruzioni-${id}.pdf`,
                        ),
                      "Documento preparato",
                    )
                  }
                />
              </div>
            </>
          )}
        </>
      );
    } else if (page === "lavorazioni" && a.sites) {
      const s = data.stages.find((s) => s.id === id);
      const parent = s?.parentId
        ? data.stages.find((x) => x.id === s.parentId)
        : null;
      const children = data.stages.filter((x) => x.parentId === id);
      content = !s ? (
        denied
      ) : (
        <>
          {header(
            s.name,
            `${data.sites.find((x) => x.id === s.siteId)?.name} · ${parent?.name ?? "Fase principale"}`,
            () => go(`cantieri/${s.siteId}/lavorazioni`),
            a.plan ? (
              <IconButton
                label="Modifica lavorazione"
                onClick={() => form("stage", s.id, s.siteId)}
              >
                <Pencil />
              </IconButton>
            ) : undefined,
          )}
          <div className="mv-card mv-padding">
            <div className="mv-inline">
              <Tag
                tone={
                  s.blocked
                    ? "orange"
                    : stageProgress(s, data.stages) >= 100
                      ? "green"
                      : "blue"
                }
              >
                {s.blocked
                  ? "Bloccata"
                  : stageProgress(s, data.stages) >= 100
                    ? "Completata"
                    : stageProgress(s, data.stages) > 0
                      ? "In corso"
                      : "Da iniziare"}
              </Tag>
              <span className="mv-helper">{s.origin}</span>
            </div>
            <Progress
              value={stageProgress(s, data.stages)}
              label="Avanzamento"
            />
            {s.planned != null && (
              <div className="mv-quantity">
                <strong>
                  {num(s.done)}
                  <span>
                    {" "}
                    / {num(s.planned)} {s.unit}
                  </span>
                </strong>
                <small>Totale eseguito / previsto</small>
              </div>
            )}
            {s.blocked ? (
              <Notice error>{s.blocked}</Notice>
            ) : (
              !children.length &&
              a.progress &&
              primary("progress", "Registra avanzamento", s.siteId, s.id)
            )}
            <div className="mv-meta">
              <span>
                Responsabile<b>{s.responsible || "Da assegnare"}</b>
              </span>
              <span>
                Prevista<b>{s.end ? shortDate(s.end) : "Da pianificare"}</b>
              </span>
            </div>
          </div>
          {children.length > 0 && (
            <Section title="Sottofasi">
              <div className="mv-card">
                {children.map((c) => (
                  <Row
                    key={c.id}
                    title={c.name}
                    detail={`${stageProgress(c, data.stages)}% · ${c.origin}`}
                    onClick={() => go(`lavorazioni/${c.id}`)}
                  />
                ))}
              </div>
              {a.plan && (
                <Button
                  secondary
                  onClick={() => form("stage", "", s.siteId, s.id)}
                >
                  <Plus />
                  Aggiungi sottofase
                </Button>
              )}
            </Section>
          )}
          <Section title="Dal cantiere">
            {a.reports && (
              <Button
                secondary
                onClick={() => form("report", "", s.siteId, s.id)}
              >
                <ClipboardList />
                Nuovo rapportino
              </Button>
            )}
            <div className="mv-card">
              {reportRows(data.reports.filter((r) => r.stageId === s.id))}
              {!data.reports.some((r) => r.stageId === s.id) && (
                <Empty title="Nessun rapportino collegato" />
              )}
            </div>
          </Section>
          {a.costs && (
            <Section title="Costi collegati">
              <div className="mv-card">
                {costRows(data.costs.filter((c) => c.stageId === s.id))}
                {!data.costs.some((c) => c.stageId === s.id) && (
                  <Empty title="Nessun costo collegato" />
                )}
              </div>
              <Button
                secondary
                onClick={() => form("cost", "", s.siteId, s.id)}
              >
                <Plus />
                Aggiungi costo
              </Button>
            </Section>
          )}
          <Section title="Storico e problemi">{diary(s.siteId, s.id)}</Section>
        </>
      );
    } else if (page === "rapportini" && a.reports) {
      const r = data.reports.find((r) => r.id === id);
      content = !id ? (
        <>
          {header("Rapportini", "Attività, ore e foto della giornata.")}
          {primary("report", "Nuovo rapportino")}
          <div className="mv-card">{reportRows(data.reports)}</div>
        </>
      ) : !r ? (
        denied
      ) : (
        <>
          {header("Rapportino", shortDate(r.date), () =>
            go(`cantieri/${r.siteId}/diario`),
          )}
          <div className="mv-card mv-padding">
            <Tag tone="green">Registrato nella preview</Tag>
            <h2 className="mv-detail-title">{r.description}</h2>
            <div className="mv-meta">
              <span>
                Cantiere<b>{data.sites.find((s) => s.id === r.siteId)?.name}</b>
              </span>
              <span>
                Lavorazione
                <b>
                  {data.stages.find((s) => s.id === r.stageId)?.name ??
                    "Attività generale"}
                </b>
              </span>
            </div>
            <div className="mv-stats-grid">
              <div>
                <small>Durata dell’attività</small>
                <strong>{num(r.hours)} h</strong>
              </div>
              <div>
                <small>{r.people} persone · totale</small>
                <strong>{num(r.people * r.hours)} ore uomo</strong>
              </div>
            </div>
            <p className="mv-body-text">Compilato da {r.operator}</p>
            {r.quantity != null && (
              <Notice>
                Quantità aggiuntiva registrata: {num(r.quantity)}{" "}
                {data.stages.find((s) => s.id === r.stageId)?.unit || "%"}.
                Inclusa nel totale, senza nuovi conteggi alla riapertura.
              </Notice>
            )}
            {r.issue && <Notice error>{r.issue}</Notice>}
          </div>
          <Section title={`Foto · ${r.photos.length}`}>
            <div className="mv-report-photos">
              {r.photos.map((photo, i) => (
                <figure key={i}>
                  <img src={photo.url} alt={photo.name} />
                  <figcaption>{photo.name}</figcaption>
                </figure>
              ))}
            </div>
            {!r.photos.length && <Empty title="Nessuna foto allegata" />}
          </Section>
        </>
      );
    } else if (page === "diario" && a.reports)
      content = (
        <>
          {header("Diario", "Il filo del lavoro, giorno dopo giorno.")}
          {primary("report", "Nuovo rapportino")}
          {diary()}
        </>
      );
    else if (page === "costi" && a.costs) {
      const c = data.costs.find((c) => c.id === id),
        site = params.get("site");
      content = !id ? (
        <>
          {header("Costi", "Spese e collegamenti ai cantieri.")}
          {primary("cost", "Registra un costo", site ?? "")}
          <div className="mv-card">
            {costRows(data.costs.filter((c) => !site || c.siteId === site))}
            {!data.costs.length && <Empty title="Nessun costo registrato" />}
          </div>
        </>
      ) : !c ? (
        denied
      ) : (
        <>
          {header(c.supplier, c.category, () => go("costi"))}
          <div className="mv-card mv-padding">
            <span className="mv-eyebrow">COSTO REGISTRATO</span>
            <div className="mv-detail-money">{money(gross(c.net, c.vat))}</div>
            <div className="mv-number-row">
              <span>Imponibile</span>
              <b>{money(c.net)}</b>
            </div>
            <div className="mv-number-row">
              <span>IVA {c.vat}%</span>
              <b>{money(gross(c.net, c.vat) - c.net)}</b>
            </div>
            <div className="mv-meta">
              <span>
                Cantiere<b>{data.sites.find((s) => s.id === c.siteId)?.name}</b>
              </span>
              <span>
                Data del costo<b>{shortDate(c.date)}</b>
              </span>
              <span>
                Data pagamento
                <b>
                  {c.paymentDate ? shortDate(c.paymentDate) : "Non registrato"}
                </b>
              </span>
            </div>
            {c.note && <p className="mv-body-text">{c.note}</p>}
            {c.attachment && (
              <img
                className="mv-receipt"
                src={c.attachment.url}
                alt={c.attachment.name}
              />
            )}
            <Button onClick={() => form("cost", c.id, c.siteId)}>
              <Pencil />
              Modifica costo
            </Button>
          </div>
          {data.invoices.some((i) => i.costId === c.id) ? (
            <Notice>
              Costo già sostituito dalla fattura collegata nel totale della
              commessa.
            </Notice>
          ) : (
            <Notice>
              Quando arriva la fattura, aprila e collega questo costo per
              evitare il doppio conteggio.
            </Notice>
          )}
        </>
      );
    } else if (page === "fatture" && a.invoices) {
      const invoice = invoices.find((i) => i.id === id);
      content = !id ? (
        <>
          {header("Fatture", "Documenti, scadenze e associazioni.")}
          <div className="mv-tabs">
            {["Tutti", "Emesse", "Ricevute", "Scadute"].map((t) => (
              <button
                key={t}
                className={filter === t ? "active" : ""}
                onClick={() => setFilter(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="mv-card">
            {invoices
              .filter(
                (i) =>
                  filter === "Tutti" ||
                  (filter === "Emesse" && i.direction === "in") ||
                  (filter === "Ricevute" && i.direction === "out") ||
                  (filter === "Scadute" &&
                    i.due < today() &&
                    i.status !== "Pagata"),
              )
              .map(invoiceRow)}
            {!invoices.length && <Empty title="Nessuna fattura disponibile" />}
          </div>
        </>
      ) : !invoice ? (
        denied
      ) : (
        <>
          {header(
            `Fattura ${invoice.number}`,
            invoice.direction === "in" ? "Emessa" : "Ricevuta",
            () => go("fatture"),
          )}
          <div className="mv-card mv-padding">
            <Tag tone={invoice.status === "Scaduta" ? "orange" : "blue"}>
              {invoice.status}
            </Tag>
            <h2 className="mv-detail-title">{invoice.party}</h2>
            <div className="mv-detail-money">
              {money(gross(invoice.net, invoice.vat))}
            </div>
            <div className="mv-number-row">
              <span>Imponibile</span>
              <b>{money(invoice.net)}</b>
            </div>
            <div className="mv-number-row">
              <span>IVA {invoice.vat}%</span>
              <b>{money(gross(invoice.net, invoice.vat) - invoice.net)}</b>
            </div>
            <div className="mv-number-row">
              <span>Scadenza</span>
              <b>{shortDate(invoice.due)}</b>
            </div>
            <Button onClick={() => form("invoice", invoice.id)}>
              <Layers />
              Associa a cantiere / costo
            </Button>
          </div>
          <Section title="Associazioni">
            <div className="mv-card">
              {invoice.allocations.map((a) => (
                <Row
                  key={a.siteId}
                  title={
                    data.sites.find((s) => s.id === a.siteId)?.name ??
                    "Cantiere"
                  }
                  end={<b>{money(a.net)} netto</b>}
                  onClick={() => go(`cantieri/${a.siteId}`)}
                />
              ))}
            </div>
            {invoice.costId && (
              <Notice>
                Il costo collegato è sostituito dalla fattura nel totale, senza
                duplicazioni.
              </Notice>
            )}
          </Section>
          <Button
            secondary
            onClick={() =>
              notify(
                async () =>
                  download(
                    await invoiceDocument(invoice, data),
                    `fattura-demo-${invoice.number.replaceAll("/", "-")}.pdf`,
                  ),
                "Riepilogo dimostrativo preparato",
              )
            }
          >
            <Download />
            Apri riepilogo dimostrativo
          </Button>
          <Notice>
            L’originale fiscale e gli esiti SdI sono disponibili nel gestionale
            collegato.
          </Notice>
        </>
      );
    } else if (page === "vendite" && a.sales)
      content = (
        <>
          {header("Vendite", "Dalla prima conversazione al prossimo lavoro.")}
          {primary("quote", "Nuovo preventivo")}
          <div className="mv-stats-grid">
            <button onClick={() => go("opportunita")}>
              <small>Opportunità aperte</small>
              <strong>
                {money(
                  data.opportunities
                    .filter((o) => !["Vinta", "Persa"].includes(o.status))
                    .reduce((n, o) => n + o.value, 0),
                )}
              </strong>
            </button>
            <button onClick={() => go("preventivi")}>
              <small>Preventivi in bozza</small>
              <strong>{data.quotes.length}</strong>
            </button>
          </div>
          <Section
            title="Opportunità"
            action={
              <button className="mv-link" onClick={() => go("opportunita")}>
                Tutte
                <ChevronRight size={14} />
              </button>
            }
          >
            <div className="mv-card">{opportunityRows()}</div>
            <Button secondary onClick={() => form("opportunity")}>
              <Plus />
              Nuova opportunità
            </Button>
          </Section>
          <Section
            title="Preventivi"
            action={
              <button className="mv-link" onClick={() => go("preventivi")}>
                Tutti
                <ChevronRight size={14} />
              </button>
            }
          >
            <div className="mv-card">{quoteRows()}</div>
          </Section>
        </>
      );
    else if (page === "opportunita" && a.sales) {
      const o = data.opportunities.find((o) => o.id === id),
        client = data.clients.find((c) => c.id === o?.clientId);
      content = !id ? (
        <>
          {header("Opportunità", "Tieni vivo il prossimo passo.")}
          {primary("opportunity", "Nuova opportunità")}
          <div className="mv-tabs">
            {["Tutti", "Nuova", "Sopralluogo", "Offerta", "Vinta", "Persa"].map(
              (t) => (
                <button
                  key={t}
                  className={filter === t ? "active" : ""}
                  onClick={() => setFilter(t)}
                >
                  {t}
                </button>
              ),
            )}
          </div>
          <div className="mv-card">
            {opportunityRows()}
            {!data.opportunities.length && (
              <Empty title="Nessuna opportunità" />
            )}
          </div>
        </>
      ) : !o ? (
        denied
      ) : (
        <>
          {header(o.title, client?.name, () => go("opportunita"))}
          <div className="mv-card mv-padding">
            <Tag tone="orange">{o.status}</Tag>
            <div className="mv-detail-money">{money(o.value)}</div>
            <div className="mv-meta">
              <span>
                Referente<b>{o.responsible}</b>
              </span>
              <span>
                Prossimo contatto<b>{shortDate(o.nextDate)}</b>
              </span>
            </div>
            <Notice>{o.next}</Notice>
            {o.notes && <p className="mv-body-text">{o.notes}</p>}
            <Button onClick={() => form("opportunity", o.id)}>
              <Pencil />
              Aggiorna trattativa
            </Button>
            <div className="mv-inline mv-contacts">
              {client?.phone && (
                <a href={`tel:${client.phone}`}>
                  <Phone size={17} />
                  Chiama
                </a>
              )}
              {client?.email && (
                <a href={`mailto:${client.email}`}>
                  <Mail size={17} />
                  Email
                </a>
              )}
            </div>
          </div>
          <Button secondary onClick={() => form("quote", "", "", o.id)}>
            <FileText />
            Crea preventivo da questa opportunità
          </Button>
        </>
      );
    } else if (page === "preventivi" && a.sales) {
      const q = data.quotes.find((q) => q.id === id);
      const totals = q ? quoteTotals(q) : null;
      content = !id ? (
        <>
          {header("Preventivi", "Bozze modificabili, pronte da completare.")}
          {primary("quote", "Nuovo preventivo")}
          <div className="mv-card">
            {quoteRows()}
            {!data.quotes.length && <Empty title="Nessun preventivo" />}
          </div>
        </>
      ) : !q || !totals ? (
        denied
      ) : (
        <>
          {header(q.number, q.title, () => go("preventivi"))}
          <div className="mv-card mv-padding">
            <div className="mv-inline">
              <Tag>{q.status}</Tag>
              <span className="mv-helper">
                {data.clients.find((c) => c.id === q.clientId)?.name}
              </span>
            </div>
            <div className="mv-detail-money">{money(totals.total)}</div>
            <p className="mv-helper">IVA inclusa · sconto {q.discount}%</p>
            <Button onClick={() => form("quote", q.id)}>
              <Pencil />
              Modifica preventivo
            </Button>
          </div>
          <Section title="Lavori previsti">
            <div className="mv-card">
              {q.lines.map((l) => (
                <Row
                  key={l.id}
                  title={l.description}
                  detail={`${num(l.quantity)} ${l.unit} × ${money(l.price)}`}
                  end={<b>{money(l.quantity * l.price)}</b>}
                />
              ))}
            </div>
          </Section>
          <div className="mv-card">
            <div className="mv-number-row">
              <span>Imponibile</span>
              <b>{money(totals.net)}</b>
            </div>
            <div className="mv-number-row">
              <span>IVA {q.vat}%</span>
              <b>{money(totals.tax)}</b>
            </div>
            <div className="mv-number-row">
              <span>Totale</span>
              <b>{money(totals.total)}</b>
            </div>
          </div>
          <Button
            secondary
            onClick={() =>
              notify(
                async () =>
                  download(
                    await quoteDocument(q, data),
                    `${q.number.replaceAll("/", "-")}.pdf`,
                  ),
                "PDF dimostrativo generato",
              )
            }
          >
            <Download />
            Genera PDF dimostrativo
          </Button>
          {q.notes && <p className="mv-body-text">{q.notes}</p>}
          <Notice>
            La generazione è locale. Invio, firma e accettazione richiedono i
            servizi del gestionale.
          </Notice>
        </>
      );
    } else if ((page === "conti" || page === "scadenze") && a.finance) {
      const end = new Date(today() + "T12:00:00");
      end.setDate(end.getDate() + period);
      const endDate = end.toISOString().slice(0, 10),
        due = invoices.filter((i) => i.due <= endDate && i.status !== "Pagata");
      const inc = due
          .filter((i) => i.direction === "in")
          .reduce((n, i) => n + gross(i.net, i.vat), 0),
        out = due
          .filter((i) => i.direction === "out")
          .reduce((n, i) => n + gross(i.net, i.vat), 0);
      const points = Array.from({ length: 5 }, (_, index) => {
        const date = new Date(today() + "T12:00:00");
        date.setDate(date.getDate() + Math.round((period * index) / 4));
        const day = date.toISOString().slice(0, 10);
        return {
          date: day,
          value:
            balance +
            due
              .filter((i) => i.due <= day)
              .reduce(
                (n, i) =>
                  n + (i.direction === "in" ? 1 : -1) * gross(i.net, i.vat),
                0,
              ),
        };
      });
      const point = points[Math.min(selectedPoint, 4)],
        max = Math.max(...points.map((p) => p.value), 1);
      content = (
        <>
          {header(
            page === "conti" ? "Conti e liquidità" : "Scadenze",
            "Confermato oggi. Previsto nei prossimi giorni.",
          )}
          <div className="mv-tabs" aria-label="Periodo finanziario">
            {[7, 30, 90].map((p) => (
              <button
                key={p}
                className={period === p ? "active" : ""}
                onClick={() => {
                  setPeriod(p);
                  setSelectedPoint(0);
                }}
              >
                {p} giorni
              </button>
            ))}
          </div>
          <div className="mv-card mv-padding">
            <span className="mv-eyebrow">DISPONIBILITÀ CONFERMATA</span>
            <div className="mv-detail-money">
              {data.accounts.length ? money(balance) : "Conti non collegati"}
            </div>
            <p className="mv-helper">
              Fonte: {demo ? "conti dimostrativi" : "servizi bancari"} ·
              Aggiornato {shortDate(data.updated)}
            </p>
            <div className="mv-forecast-heading">
              <span>Previsione al {shortDate(point.date)}</span>
              <b>{money(point.value)}</b>
            </div>
            <div
              className="mv-bars"
              role="group"
              aria-label="Previsione liquidità toccabile"
            >
              {points.map((p, i) => (
                <button
                  key={i}
                  aria-label={`${shortDate(p.date)}: ${money(p.value)}`}
                  aria-pressed={selectedPoint === i}
                  onClick={() => setSelectedPoint(i)}
                >
                  <span
                    className={selectedPoint === i ? "active" : ""}
                    style={{ height: `${Math.max(8, (p.value / max) * 95)}%` }}
                  />
                  <small>{shortDate(p.date)}</small>
                </button>
              ))}
            </div>
            <Notice>
              Previsione senza probabilità di incasso. Include anche le scadenze
              già superate, con evidenza nel dettaglio.
            </Notice>
          </div>
          <div className="mv-stats-grid">
            <button
              onClick={() => {
                go("fatture");
              }}
            >
              <small>Incassi attesi · {period} giorni</small>
              <strong className="mv-green">+{money(inc)}</strong>
            </button>
            <button onClick={() => go("scadenze")}>
              <small>Pagamenti previsti</small>
              <strong>−{money(out)}</strong>
            </button>
          </div>
          <Section title="Scadenze nel periodo">
            <div className="mv-card">
              {due.sort((a, b) => a.due.localeCompare(b.due)).map(invoiceRow)}
              {!due.length && <Empty title="Nessuna scadenza nel periodo" />}
            </div>
          </Section>
          <Section title="I tuoi conti">
            <div className="mv-card">
              {data.accounts.map((b) => (
                <Row
                  key={b.name}
                  icon={<Wallet />}
                  title={b.name}
                  detail={`Dati di esempio · ${shortDate(b.updated)}`}
                  end={<b>{money(b.balance)}</b>}
                />
              ))}
            </div>
          </Section>
        </>
      );
    } else if (page === "clienti" && a.clients)
      content = (
        <>
          {header("Clienti", "Persone e imprese con cui lavori.")}
          {primary("client", "Nuovo cliente")}
          <div className="mv-card">
            {data.clients.map((c) => (
              <Row
                key={c.id}
                icon={<Users />}
                title={c.name}
                detail={c.email}
                end={
                  <div className="mv-inline">
                    {c.phone && (
                      <a
                        href={`tel:${c.phone}`}
                        className="mv-contact"
                        aria-label={`Chiama ${c.name}`}
                      >
                        <Phone size={18} />
                      </a>
                    )}
                    {c.email && (
                      <a
                        href={`mailto:${c.email}`}
                        className="mv-contact"
                        aria-label={`Scrivi a ${c.name}`}
                      >
                        <Mail size={18} />
                      </a>
                    )}
                  </div>
                }
              />
            ))}
          </div>
        </>
      );
    else if (page === "squadra" && a.sites)
      content = (
        <>
          {header("Squadra", "Le persone del tuo cantiere.")}
          <Notice>
            Organico dimostrativo. Le assegnazioni reali dipendono dalla
            sessione e dalla programmazione.
          </Notice>
          <div className="mv-card">
            {[
              "Marco Riva · Capocantiere",
              "Paolo Villa · Posa",
              "Ahmed Hassan · Posa",
            ].map((name) => (
              <Row
                key={name}
                icon={<Users />}
                title={name}
                detail={data.sites[0]?.name}
              />
            ))}
          </div>
        </>
      );
    else if (page === "agenda")
      content = (
        <>
          {header("Agenda", "Prossimi impegni e contatti.")}
          <div className="mv-card">
            {data.sites.map((s) => (
              <Row
                key={s.id}
                icon={<CalendarDays />}
                title={s.next}
                detail={s.name}
                onClick={() => go(`cantieri/${s.id}`)}
              />
            ))}
            {data.opportunities.map((o) => (
              <Row
                key={o.id}
                icon={<Phone />}
                title={o.next}
                detail={`${shortDate(o.nextDate)} · ${o.title}`}
                onClick={() => go(`opportunita/${o.id}`)}
              />
            ))}
          </div>
        </>
      );
    else if (page === "avvisi")
      content = (
        <>
          {header("Da seguire", "Ogni priorità porta al suo dettaglio.", () =>
            go("oggi"),
          )}
          <div className="mv-card">
            {incoming.filter((i) => i.due < today()).map(invoiceRow)}
            {blocked.map((s) => (
              <Row
                key={s.id}
                icon={<TriangleAlert />}
                tone="orange"
                title={s.name}
                detail={s.blocked}
                onClick={() => go(`lavorazioni/${s.id}`)}
              />
            ))}
            {a.sales && opportunityRows()}
            {!blocked.length &&
              !incoming.length &&
              !data.opportunities.length && (
                <Empty title="Nessuna priorità aperta" />
              )}
          </div>
        </>
      );
    else if (page === "menu")
      content = (
        <>
          {header(
            "Il tuo spazio",
            `${actor.role} · ${demo ? "Impresa Riva, azienda demo" : "Azienda attiva"}`,
          )}
          <div className="mv-card">
            {a.reports && (
              <Row
                icon={<ClipboardList />}
                title="Rapportini e foto"
                detail="Il lavoro raccontato sul campo"
                onClick={() => go("rapportini")}
              />
            )}{" "}
            {a.costs && (
              <Row
                icon={<Receipt />}
                title="Costi"
                detail="Spese, allegati e associazioni"
                onClick={() => go("costi")}
              />
            )}{" "}
            {a.invoices && (
              <Row
                icon={<FileText />}
                title="Fatture"
                detail="Emesse, ricevute e scadenze"
                onClick={() => go("fatture")}
              />
            )}{" "}
            {a.clients && (
              <Row
                icon={<Users />}
                title="Clienti"
                detail="Anagrafiche e contatti"
                onClick={() => go("clienti")}
              />
            )}{" "}
            {a.sales && (
              <Row
                icon={<TrendingUp />}
                title="Opportunità e preventivi"
                detail="Il percorso commerciale"
                onClick={() => go("vendite")}
              />
            )}{" "}
            <Row
              icon={<CalendarDays />}
              title="Agenda"
              detail="Prossimi impegni"
              onClick={() => go("agenda")}
            />
            {a.reports && (
              <Row
                icon={<TriangleAlert />}
                tone="orange"
                title="Segnala un problema"
                detail="Una nota al cantiere e alla lavorazione"
                onClick={() => form("issue")}
              />
            )}
          </div>
          <Section title={demo ? "Modalità preview" : "Sessione e servizi"}>
            <div className="mv-card mv-padding">
              <h3>
                {demo
                  ? "Dati di esempio, operazioni complete"
                  : "Stesso account, stessa azienda"}
              </h3>
              <p className="mv-body-text">
                {demo
                  ? "Le registrazioni rimangono su questo browser. Non sono sincronizzate con il gestionale. Cambia ruolo dalla barra in alto per verificare le viste."
                  : "I dati arrivano dalla sessione autenticata. Le operazioni aprono i percorsi esistenti e mantengono le regole del gestionale."}
              </p>
              {demo ? (
                <>
                  <Button
                    secondary
                    onClick={() => {
                      simulateFailure();
                      setToast(
                        "Il prossimo salvataggio fallirà una volta. La bozza resterà disponibile.",
                      );
                    }}
                  >
                    Simula un invio fallito
                  </Button>
                  <button
                    className="mv-link mv-danger"
                    onClick={() => setResetConfirm(true)}
                  >
                    Ripristina i dati dimostrativi
                  </button>
                </>
              ) : (
                <Button secondary onClick={() => liveActions?.open("desktop")}>
                  Apri il gestionale
                  <External />
                </Button>
              )}
            </div>
          </Section>
          <Notice>
            {demo
              ? "Limiti: PDF locali, pesi di avanzamento dimostrativi, banca non connessa. L’approvazione dei rapportini è simulata con registrazione immediata."
              : "Per foto offline, dettatura, documenti fiscali e avanzamenti si usano i servizi originali del prodotto."}
          </Notice>
          <p className="mv-version">
            Edilizia in Cloud · Mobile V1 · 30.11.2026
          </p>
        </>
      );
    else content = denied;
  }
  const kind = params.get("form"),
    formTitles: Record<string, string> = {
      stage: params.get("id")
        ? "Modifica lavorazione"
        : params.get("stage")
          ? "Nuova sottofase"
          : "Nuova fase",
      progress: "Aggiorna avanzamento",
      report: "Nuovo rapportino",
      cost: params.get("id") ? "Modifica costo" : "Nuovo costo",
      invoice: "Associa la fattura",
      quote: params.get("id") ? "Modifica preventivo" : "Nuovo preventivo",
      opportunity: params.get("id")
        ? "Aggiorna opportunità"
        : "Nuova opportunità",
      client: "Nuovo cliente",
      issue: "Segnala un problema",
    };
  const allowedForms: Record<string, boolean> = {
    stage: a.plan,
    progress: a.progress,
    report: a.reports,
    cost: a.costs,
    invoice: a.invoices,
    quote: a.sales,
    opportunity: a.sales,
    client: a.clients,
    issue: a.reports,
  };
  const searchItems = data
    ? [
        ...data.sites.map((s) => ({
          title: s.name,
          detail: s.address,
          to: `cantieri/${s.id}`,
        })),
        ...data.stages.map((s) => ({
          title: s.name,
          detail: "Lavorazione",
          to: `lavorazioni/${s.id}`,
        })),
        ...data.invoices.map((i) => ({
          title: i.party,
          detail: `Fattura ${i.number}`,
          to: `fatture/${i.id}`,
        })),
        ...data.quotes.map((q) => ({
          title: q.title,
          detail: `Preventivo ${q.number}`,
          to: `preventivi/${q.id}`,
        })),
        ...data.opportunities.map((o) => ({
          title: o.title,
          detail: o.next,
          to: `opportunita/${o.id}`,
        })),
        ...data.costs.map((c) => ({
          title: c.supplier,
          detail: "Costo · " + money(c.net),
          to: `costi/${c.id}`,
        })),
        ...data.reports.map((r) => ({
          title: r.description,
          detail: "Rapportino · " + r.operator,
          to: `rapportini/${r.id}`,
        })),
      ].filter((x) =>
        `${x.title} ${x.detail}`.toLowerCase().includes(query.toLowerCase()),
      )
    : [];
  return (
    <div className="mv1">
      <header className="mv-top">
        <button
          className="mv-brand"
          onClick={() => go("oggi")}
          aria-label="Edilizia in Cloud · Oggi"
        >
          <span className="mv-brandmark">
            <Building2 size={21} />
          </span>
          <span>
            edilizia<span>in cloud</span>
          </span>
        </button>
        <div className="mv-top-actions">
          {rolePicker && (
            <div className="mv-role-picker">
              <span>PREVIEW</span>
              {rolePicker}
            </div>
          )}
          <IconButton
            label="Cerca"
            onClick={() => {
              setQuery("");
              setParams({ search: "1" });
            }}
          >
            <Search />
          </IconButton>
          <IconButton label="Avvisi" onClick={() => go("avvisi")}>
            <Bell />
            <i />
          </IconButton>
        </div>
      </header>
      {!online && (
        <div className="mv-network" role="status">
          <WifiOff size={15} />
          Sei offline. Le bozze restano sul dispositivo.
        </div>
      )}
      {loadError && (
        <div className="mv-main">
          <Notice error>{loadError}</Notice>
          <Button secondary onClick={refresh}>
            <RefreshCw />
            Riprova caricamento
          </Button>
        </div>
      )}
      <main className="mv-main" id="main-content">
        {loading && !data ? <Spinner /> : content}
      </main>
      <nav
        className="mv-bottom-nav"
        aria-label="Navigazione principale"
        style={{ gridTemplateColumns: `repeat(${nav.length},1fr)` }}
      >
        {nav.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            aria-current={activeNav === key ? "page" : undefined}
            className={activeNav === key ? "active" : ""}
            onClick={() => go(key)}
          >
            <span>
              <Icon size={22} />
            </span>
            <small>{label}</small>
          </button>
        ))}
      </nav>
      {toast && (
        <div className="mv-toast" role="status">
          <Check size={18} />
          <span>{toast}</span>
          <button onClick={() => setToast("")} aria-label="Chiudi conferma">
            <X size={16} />
          </button>
        </div>
      )}
      <Sheet
        open={!!kind}
        title={
          kind === "actions"
            ? "Cosa vuoi registrare?"
            : (formTitles[kind ?? ""] ?? "Operazione non disponibile")
        }
        subtitle={
          kind === "actions"
            ? "Parti da ciò che serve, ora."
            : demo
              ? "Preview · dati dimostrativi"
              : "Dati dell’azienda attiva"
        }
        onClose={close}
      >
        {kind === "actions" ? (
          <div className="mv-action-sheet">
            {[
              [
                "report",
                "Rapportino",
                "Ore, attività e foto",
                ClipboardList,
                a.reports,
              ],
              ["cost", "Costo", "Spesa e cantiere", Receipt, a.costs],
              ["quote", "Preventivo", "Una nuova offerta", FileText, a.sales],
              [
                "opportunity",
                "Opportunità",
                "Il prossimo lavoro",
                TrendingUp,
                a.sales,
              ],
              [
                "issue",
                "Segnalazione",
                "Un problema da risolvere",
                TriangleAlert,
                a.reports,
              ],
            ]
              .filter((x) => x[4])
              .map(([type, title, detail, Icon]) => {
                const I = Icon as typeof FileText;
                return (
                  <Row
                    key={String(type)}
                    icon={<I />}
                    title={String(title)}
                    detail={String(detail)}
                    onClick={() => form(String(type))}
                  />
                );
              })}
          </div>
        ) : data && kind && allowedForms[kind] ? (
          <Editor
            key={`${actor.role}:${kind}:${params.get("id")}:${params.get("site")}:${params.get("stage")}`}
            kind={kind}
            id={params.get("id") ?? ""}
            siteId={params.get("site") ?? ""}
            stageId={params.get("stage") ?? ""}
            data={data}
            actor={actor}
            repo={repo}
            onSaved={(d) => {
              setRaw(d);
            }}
            onClose={close}
          />
        ) : (
          denied
        )}
      </Sheet>
      <Sheet
        open={params.has("search")}
        title="Trova quello che ti serve"
        subtitle="Cerca nei dati disponibili per il tuo ruolo."
        onClose={close}
      >
        <div className="mv-search">
          <label>
            <Search size={20} />
            <input
              aria-label="Cerca per nome, documento o attività"
              placeholder="Cantiere, fattura, attività…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <p className="mv-helper">{searchItems.length} risultati</p>
          {searchItems.slice(0, 35).map((r, i) => (
            <Row
              key={i}
              title={r.title}
              detail={r.detail}
              onClick={() => go(r.to)}
            />
          ))}
          {!searchItems.length && (
            <Empty
              title="Nessun risultato"
              detail="Prova con un altro nome o numero."
            />
          )}
        </div>
      </Sheet>
      <Sheet
        open={resetConfirm}
        title="Ripristina la preview"
        subtitle="Cancella le registrazioni demo e riparte dagli esempi iniziali."
        onClose={() => setResetConfirm(false)}
      >
        <div className="mv-form">
          <Notice>
            Questa operazione riguarda soltanto i dati dimostrativi del browser.
          </Notice>
          <Button
            onClick={async () => {
              await resetDemo();
              setResetConfirm(false);
              await refresh();
              go("oggi");
            }}
          >
            Ripristina dati demo
          </Button>
          <Button secondary onClick={() => setResetConfirm(false)}>
            Mantieni i miei dati
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
function shortDate(value: string) {
  if (!value) return "Da definire";
  const d = new Date(value.length === 10 ? value + "T12:00:00" : value);
  return Number.isNaN(d.getTime())
    ? "Data non disponibile"
    : new Intl.DateTimeFormat("it-IT", {
        day: "numeric",
        month: "short",
        timeZone: "Europe/Rome",
      }).format(d);
}
