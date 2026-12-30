import { AssistenzaDesktop } from "./AssistenzaDesktop";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Search, Send, Video } from "lucide-react";
import { toast } from "sonner";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { decodeCompanyAccess } from "@/lib/admin/companySecondaryReads";
import { useAuth } from "@/contexts/AuthContext";
import type { SupportThread, SupportPost, ThreadAction } from "@/integrations/supabase/appDatabase";
import { supabase } from "@/integrations/supabase/client";
import { useSupportThreads } from "@/hooks/useSupportThreads";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CannedResponsesPicker } from "./CannedResponsesPicker";
import { Textarea } from "@/components/ui/textarea";
import { SupportMessageBody } from "@/components/SupportMeeting";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { cn } from "@/lib/utils";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { SupportDraft } from "./SupportDraft";
import { ThreadFile, ThreadUpload } from "./ThreadUpload";
import { acceptFile, bucket } from "./threadFiles";
import { sogliaRisposta, supportPriorityLabels } from "./supportInbox";
import styles from "./SupportDesk.module.css";

type Company = { id: string; name: string };
type Props = { initialId?: string; companyId?: string; companies?: Company[]; onRequested?: () => void };
const status = { open: "Da rispondere", pending: "Attesa cliente", resolved: "Risolto" };
const minuti = (somma: number, quanti: number) => (quanti ? Math.round(somma / quanti / 60000) + " min" : "—");
const when = (date: string) =>
  new Date(date).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function ThreadDesk({ initialId, companyId, companies, onRequested }: Props) {
  const admin = !companyId;
  const { user } = useAuth();
  const client = useQueryClient();
  const [selected, setSelected] = useState(initialId ?? "");
  const [search, setSearch] = useState("");
  const [demo, setDemo] = useState(false);
  const query = useSupportThreads(companyId, true, demo);
  const [compact, setCompact] = useState(false);
  const [filter, setFilter] = useState("all");
  const [target, setTarget] = useState(companyId ?? "");
  const [subject, setSubject] = useState("");
  const [initial, setInitial] = useState("");
  const [creating, setCreating] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const available = companies?.filter((c) => isDemoCompanyId(c.id) === demo) ?? [];
  const names = new Map(available.map((c) => [c.id, c.name]));
  const rows = (query.data ?? []).filter((r) =>
    admin ? isDemoCompanyId(r.company_id) === demo : r.company_id === companyId,
  );
  const ticket = rows.find((r) => r.id === selected);
  const answered = rows.filter((r) => r.first_response_at);
  const resolved = rows.filter((r) => r.resolved_at);
  const ratings = rows.flatMap((r) => (r.rating ? [r.rating] : []));
  const waiting = new Set(rows.filter(
    (r) => r.status === "open" && sogliaRisposta(r.updated_at, query.dataUpdatedAt)?.oltre,
  ));
  const filtered = rows.filter(
    (r) =>
      (filter === "all" ||
        (filter === "unclaimed" ? r.status === "open" && !r.owner_id : filter === "overdue"
          ? waiting.has(r)
          : filter === "mine"
            ? r.owner_id === user?.id
            : r.status === filter)) &&
      [r.subject, r.id, names.get(r.company_id)].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  );
  const opened = selected === "new" || !!ticket;
  const filtri = (
    <>
      <option value="all">Tutte ({rows.length})</option>
      {admin && <option value="overdue">Oltre 4 ore ({waiting.size})</option>}
      {admin && <option value="unclaimed">Aperte da assegnare</option>}
      {admin && <option value="mine">In carico a me</option>}
      {Object.entries(status).map(([k, v]) => (
        <option key={k} value={k}>
          {!admin && k === "open" ? "Aperte" : v} ({rows.filter((t) => t.status === k).length})
        </option>
      ))}
    </>
  );

  async function create() {
    if (!target || !subject.trim() || !initial.trim() || creating) return;
    setCreating(true);
    try {
      const { data, error } = await supabase.rpc("platform_support_change", {
        p_action: "create",
        p_company: target,
        p_subject: subject.trim(),
        p_body: initial.trim(),
      });
      if (error || !data) throw error;
      setSelected(data);
      setSubject("");
      setInitial("");
      setFilter("all");
      setSearch("");
      if (!admin) onRequested?.();
      await client.invalidateQueries({ queryKey: ["platform-support"] });
    } catch {
      toast.error("Richiesta non aperta. Verifica i permessi e riprova.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className={cn(styles.desk, admin ? "space-y-3" : "min-h-0 flex-1")}>
      {admin && (
        <>
          <ComandiPagina nuovo={{ etichetta: "Nuova richiesta", breve: "Nuova", onClick: () => setSelected("new"), disabled: creating || query.isError }} />
          <div className="max-md:hidden"><NumeriPagina inAttesa={query.isLoading} numeri={[
            { nome: "Da rispondere", valore: rows.filter((r) => r.status === "open").length },
            { nome: "Oltre 4 ore", valore: waiting.size, tono: waiting.size > 0 ? "attenzione" : "neutro", onClick: () => setFilter("overdue"), attivo: filter === "overdue" },
            { nome: "Risolte", valore: rows.filter((r) => r.status === "resolved").length },
            { nome: "Prima risposta", valore: minuti(answered.reduce((sum, r) => sum + Date.parse(r.first_response_at!) - Date.parse(r.created_at), 0), answered.length), spiega: "In media" },
            { nome: "Risoluzione", valore: minuti(resolved.reduce((sum, r) => sum + Date.parse(r.resolved_at!) - Date.parse(r.created_at), 0), resolved.length), spiega: "In media" },
            { nome: "Voto medio", valore: ratings.length ? (ratings.reduce((sum, n) => sum + n, 0) / ratings.length).toFixed(1).replace(".", ",") + " su 5" : "—", spiega: `${ratings.length} voti` },
          ]} /></div>
          <div className={styles.barra} data-open={opened}>
            <BarraElenco label="Filtra le richieste" destra={<>
              <VisteElenco<string> label="Densità elenco" valore={compact ? "1" : "2"} onCambia={(id) => setCompact(id === "1")} viste={[{ id: "1", nome: "1 riga" }, { id: "2", nome: "2 righe" }]} />
              <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" aria-pressed={demo} disabled={creating}
                onClick={() => {
                  setSelected("");
                  setDemo(!demo);
                  setTarget("");
                  setInitial("");
                  setSubject("");
                  setSearch("");
                }}>
                {demo ? "Torna ai clienti" : "Demo"}
              </Button>
            </>}>
              <CampoRicerca etichetta="Cerca richiesta" placeholder="Azienda, oggetto o codice" valore={search} onCambia={setSearch} />
              <TendinaBarra etichetta="Filtra richieste" valore={filter} onCambia={setFilter}>{filtri}</TendinaBarra>
            </BarraElenco>
          </div>
        </>
      )}
      <div data-open={opened} className={cn(styles.workspace, admin ? "overflow-hidden rounded-xl border bg-card" : styles.customer)}>
        <aside className={styles.queue} aria-label="Richieste per argomento">
          {!admin && <div className="space-y-2 border-b p-3">
            <div className="flex items-center justify-between gap-1">
              <Button size="sm" disabled={creating || query.isError} onClick={() => setSelected("new")}>
                <Plus />
                Nuova richiesta
              </Button>
              <button type="button" className="text-xs font-medium" onClick={() => setCompact(!compact)}>
                {compact ? "2 righe" : "1 riga"}
              </button>
            </div>
            <div className="flex gap-1">
              <Input
                className="h-8 min-w-0 text-xs"
                placeholder="Cerca richiesta"
                aria-label="Cerca richiesta"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="max-w-[48%] rounded border bg-background text-xs"
                aria-label="Filtra richieste"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                {filtri}
              </select>
            </div>
          </div>}
          <div className="min-h-0 flex-1 divide-y overflow-auto">
            {query.isError ? (
              <Button variant="ghost" onClick={() => void query.refetch()}>
                Caricamento non riuscito · Riprova
              </Button>
            ) : (
              !filtered.length && (
                <p className="p-4 text-sm text-muted-foreground">
                  {query.isLoading ? "Caricamento…" : "Nessuna richiesta"}
                </p>
              )
            )}
            {filtered.map((r) => (
              <button
                key={r.id}
                disabled={creating}
                aria-pressed={selected === r.id}
                onClick={() => setSelected(r.id)}
                className={cn(
                  "flex w-full items-center gap-2 border-l-2 px-3 text-left hover:bg-muted/50",
                  compact ? "h-11" : admin ? "min-h-20 py-2" : "h-16",
                  selected === r.id ? "border-l-primary bg-primary/10" : "border-l-transparent",
                )}
              >
                {admin && !compact && (
                  <span
                    aria-hidden
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                  >
                    {names
                      .get(r.company_id)
                      ?.split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join("")
                      .toUpperCase() ?? "?"}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-[13px]">
                    {admin ? (names.get(r.company_id) ?? r.company_id) : r.subject}
                  </strong>
                  {!compact && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {admin ? r.subject : when(r.updated_at)}
                    </span>
                  )}
                  {admin && !compact && (
                    <span className="block truncate text-[11px] text-muted-foreground" title={"Ultimo aggiornamento " + when(r.updated_at)}>
                      {supportPriorityLabels[r.priority]} · {r.owner_id ? r.owner_id === user?.id ? "A me" : "A un collega" : "Da assegnare"}
                      {r.status === "open" && <> · {sogliaRisposta(r.updated_at, query.dataUpdatedAt)?.testo ?? "Tempo non disponibile"}</>}
                    </span>
                  )}
                </span>
                {compact && admin && <span className="min-w-0 flex-1 truncate text-xs">{r.subject}</span>}
                <span
                  className={cn(
                    "text-[11px] font-medium",
                    !admin && "rounded-md bg-muted px-1.5 py-1",
                    r.status === "resolved"
                      ? "text-emerald-700"
                      : r.status === "open"
                        ? "text-primary"
                        : "text-orange-700",
                  )}
                >
                  {admin && waiting.has(r)
                    ? "Oltre 4 ore"
                    : !admin && r.status === "open"
                      ? "Aperta"
                      : !admin && r.status === "pending"
                        ? "Risposta"
                        : status[r.status]}
                </span>
              </button>
            ))}
          </div>
        </aside>
        {selected === "new" ? (
          <form
            className="space-y-3 overflow-auto p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <Button type="button" size="sm" variant="ghost" disabled={creating} onClick={() => setSelected("")}>
              <ArrowLeft /> Tutte le richieste
            </Button>
            <h3 className="font-semibold">Nuova richiesta</h3>
            <p className="text-xs text-muted-foreground">
              Visibile agli utenti autorizzati dell’azienda. Potrai allegare file dopo l’apertura.
            </p>
            <fieldset disabled={creating} className="min-w-0 space-y-3">
              {admin && (
                <select
                  required
                  aria-label="Azienda"
                  className="h-9 w-full rounded-md border bg-background text-sm"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="">Scegli azienda</option>
                  {available.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <Input
                required
                maxLength={150}
                aria-label="Oggetto"
                placeholder="Oggetto"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
              <Textarea
                required
                maxLength={8000}
                aria-label="Descrizione"
                placeholder="Cosa è successo? Quale risultato ti aspettavi?"
                rows={5}
                value={initial}
                onChange={(e) => setInitial(e.target.value)}
              />
              {!admin && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const area = location.pathname.split("/")[2] ?? "";
                    const context =
                      "Sezione: " +
                      (/^[a-z-]{2,40}$/i.test(area) ? area : "Gestionale") +
                      " · " +
                      (window.innerWidth < 768 ? "Mobile" : "Desktop");
                    if (!initial.includes(context)) setInitial([initial, context].filter(Boolean).join("\n"));
                  }}
                >
                  Aggiungi sezione e dispositivo
                </Button>
              )}
              <Button className="w-full" disabled={!target || !subject.trim() || !initial.trim()}>
                Invia richiesta
              </Button>
            </fieldset>
          </form>
        ) : ticket ? (
          <div className={admin ? styles.detail : styles.chat}>
            <ThreadChat
              key={ticket.id}
              ticket={ticket}
              name={names.get(ticket.company_id)}
              admin={admin}
              back={() => setSelected("")}
              draft={drafts[ticket.id] ?? ""}
              edit={(value) => setDrafts((prev) => ({ ...prev, [ticket.id]: value }))}
              onRequested={onRequested}
            />
            {admin && (
              <ThreadProfile
                key={ticket.company_id}
                name={names.get(ticket.company_id)}
                ticket={ticket}
                history={rows.filter((item) => item.company_id === ticket.company_id)}
                open={setSelected}
              />
            )}
          </div>
        ) : (
          <div className={cn(styles.empty, "flex-col items-center justify-center gap-3 bg-muted/20 p-5 text-sm")}>
            <h3 className={admin ? "font-semibold" : "text-lg font-semibold"}>Richieste per argomento</h3>
            <p>Seleziona una richiesta o aprine una nuova.</p>
            {!admin && <span>
              {rows.filter((r) => r.status === "open").length} da rispondere ·{" "}
              {rows.filter((r) => r.status === "resolved").length} risolte
            </span>}
          </div>
        )}
      </div>
    </div>
  );
}

function ThreadChat({
  ticket,
  name,
  admin,
  back,
  draft,
  edit,
  onRequested,
}: {
  ticket: SupportThread;
  name?: string;
  admin: boolean;
  back: () => void;
  draft: string;
  edit: (text: string) => void;
  onRequested?: () => void;
}) {
  const { user, role } = useAuth();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [file, setFile] = useState<File>();
  const [recording, setRecording] = useState(false);
  const [quote, setQuote] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const blocked = admin && !!ticket.owner_id && ticket.owner_id !== user?.id;
  const posts = useQuery({
    queryKey: ["platform-posts", user?.id, ticket.company_id, ticket.id, ticket.version],
    queryFn: async ({ signal }) => {
      const rows: SupportPost[] = [];
      for (;;) {
        const { data, error } = await supabase
          .from("platform_support_posts")
          .select("*")
          .eq("thread_id", ticket.id)
          .order("created_at")
          .order("id")
          .range(rows.length, rows.length + 199)
          .abortSignal(signal);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 200) break;
      }
      return rows;
    },
  });
  const messages = posts.data ?? [];
  const last = messages.at(-1);
  useEffect(() => {
    if (last && !search) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [last, search]);
  useEffect(() => {
    if (admin || !last || search || !bottom.current || !user || ticket.last_role !== "super_admin") return;
    let visible = false;
    const mark = () => {
      if (!visible || document.visibilityState !== "visible") return;
      try {
        localStorage.setItem(
          "thread-read/" + user.id + "/" + ticket.company_id + "/" + ticket.id,
          ticket.updated_at,
        );
      } catch {
        return;
      }
      void client.invalidateQueries({ queryKey: ["support-topic-unread", user.id, ticket.company_id] });
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      mark();
    });
    observer.observe(bottom.current);
    document.addEventListener("visibilitychange", mark);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", mark);
    };
  }, [last, admin, user, search, ticket, client]);
  const pick = (f: File) => {
    if (acceptFile(f)) setFile(f);
  };
  const change = async (action: ThreadAction, value?: string) => {
    if (!user || sending.current || blocked || recording) return;
    sending.current = true;
    setBusy(true);
    try {
      let path: string | undefined;
      let body = value;
      if (action === "reply") {
        body = [quote, draft.trim(), file?.name].filter(Boolean).join("\n");
        if (!body || body.length > 8000) {
          toast.error("Scrivi un messaggio di massimo 8000 caratteri");
          return;
        }
        if (file) {
          path =
            ticket.id +
            "/" +
            user.id +
            "/" +
            crypto.randomUUID() +
            "-" +
            file.name.replace(/[^\w.-]/g, "_").slice(-100);
          const { error } = await supabase.storage
            .from(bucket)
            .upload(path, file, { contentType: file.type.split(";")[0] });
          if (error) throw error;
        }
      }
      const { error } = await supabase.rpc("platform_support_change", {
        p_company: ticket.company_id,
        p_thread: ticket.id,
        p_action: action,
        p_version: ticket.version,
        p_body: body,
        p_attachment: path,
      });
      if (error) throw error;
      if (action === "reply") {
        edit("");
        setQuote("");
        setFile(undefined);
        setSearch("");
        if (!admin) onRequested?.();
      }
    } catch {
      toast.error("Modifica non salvata. Controlla gli ultimi messaggi e i permessi prima di riprovare.");
    } finally {
      await client.invalidateQueries({ queryKey: ["platform-support"] });
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <section className={cn(styles.chat, "overflow-hidden")} aria-label="Dettaglio richiesta">
      <div className="flex items-center gap-2 border-b p-2">
        <Button size="icon" aria-label="Torna alle richieste" variant="ghost" onClick={back} disabled={busy}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold" title={ticket.subject}>
            {ticket.subject}
          </h3>
          <p className="truncate text-xs text-muted-foreground">
            {name ?? "Assistenza"} · #{ticket.id.slice(0, 8)}
          </p>
        </div>
        <Search size={16} />
        <Input
          className="h-8 w-1/3 text-xs"
          aria-label="Cerca nella richiesta"
          placeholder="Cerca"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {admin && (
        <div className="flex flex-wrap items-center gap-2 border-b p-2 text-xs">
          <Button
            size="sm"
            disabled={busy || blocked}
            variant="outline"
            onClick={() => void change(ticket.owner_id ? "release" : "claim")}
          >
            {blocked ? "In carico a un collega" : ticket.owner_id ? "Rilascia" : "Prendi in carico"}
          </Button>
          <select
            aria-label="Priorità richiesta"
            disabled={busy || blocked}
            className="h-8 rounded border bg-background"
            value={ticket.priority}
            onChange={(e) => void change("priority", e.target.value)}
          >
            {(["normal", "high", "urgent"] as const).map((key) => (
              <option key={key} value={key}>
                {supportPriorityLabels[key]}
              </option>
            ))}
          </select>
          {ticket.status !== "resolved" && (
            <Button disabled={busy || blocked} size="sm" variant="outline" onClick={() => void change("resolve")}>
              Risolvi
            </Button>
          )}
          {ticket.rating && <span>{ticket.rating}/5 ★</span>}
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-muted/20 p-3 text-sm">
        {posts.isError && <Button onClick={() => void posts.refetch()}>Riprova</Button>}
        {posts.isLoading && "Caricamento…"}
        {messages
          .filter((m) => m.body.toLowerCase().includes(search.toLowerCase()))
          .map((m) => {
            const mine = (m.author_role === "super_admin") === admin;
            return (
              <div
                key={m.id}
                className={cn(
                  "w-fit max-w-[88%] rounded-xl border p-3",
                  mine ? "ml-auto bg-primary/10" : "bg-card",
                )}
              >
                <SupportMessageBody text={m.body} />
                {m.attachment && <ThreadFile path={m.attachment} />}
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <time>{when(m.created_at)}</time>
                  {!blocked && (
                    <button
                      type="button"
                      disabled={busy}
                      className="underline"
                      onClick={() => setQuote("› " + m.body.slice(0, 150))}
                    >
                      Cita
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        <div ref={bottom} />
      </div>
      {ticket.status === "resolved" && (
        <div className="flex flex-wrap items-center gap-2 border-t p-2 text-xs">
          Risolta · una risposta riaprirà la richiesta
          {!admin &&
            (ticket.rating ? (
              <span>Voto {ticket.rating}/5</span>
            ) : (
              [1, 2, 3, 4, 5].map((n) => (
                <button
                  type="button"
                  key={n}
                  disabled={busy}
                  onClick={() => void change("rate", String(n))}
                  aria-label={"Vota " + n + " su 5"}
                  className="rounded border p-1"
                >
                  {n} ★
                </button>
              ))
            ))}
        </div>
      )}
      {!blocked && (
        <div className="space-y-1 border-t p-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <fieldset disabled={busy} className="flex items-center">
              <ThreadUpload onFile={pick} onRecording={setRecording} />
            </fieldset>
            {user && !busy && !recording && <AssistenzaDesktop
              key={[ticket.company_id, ticket.id, ticket.version, ticket.owner_id, user.id, admin].join(":")}
              ticket={ticket} operatore={admin} utente={user.id}
              verifica={async () => {
                const sessione = await supabase.auth.getUser();
                if (sessione.error || sessione.data.user?.id !== user.id || !ticket.owner_id) return false;
                const esito = await supabase.from("platform_support_threads").select("id")
                  .eq("company_id", ticket.company_id).eq("id", ticket.id)
                  .eq("owner_id", ticket.owner_id).eq("version", ticket.version)
                  .neq("status", "resolved").maybeSingle();
                return !esito.error && esito.data?.id === ticket.id;
              }} />}
            {admin && (
              <a
                className="flex items-center gap-1"
                target="_blank"
                rel="noopener noreferrer"
                href="https://meet.google.com/new"
              >
                <Video size={16} /> Crea Meet
              </a>
            )}
            {admin && role === "super_admin" && !blocked && !busy &&
              <CannedResponsesPicker key={ticket.id} onSelect={text => {
                const proposta = [draft, text].filter(Boolean).join("\n");
                if (proposta.length <= 8000) edit(proposta);
                else toast.error("La risposta supera 8.000 caratteri.");
              }} />}
            {admin && messages.length > 1 && (
              <SupportDraft
                summary
                key={"summary-" + last?.id}
                companyId={ticket.company_id}
                question={messages
                  .slice(-20)
                  .map((m) => (m.author_role === "company" ? "Cliente: " : "Team: ") + m.body)
                  .join("\n")}
              />
            )}
            {admin && last?.author_role === "company" && (
              <SupportDraft
                key={last.id}
                companyId={ticket.company_id}
                question={last.body}
                onUse={(text) => edit([draft, text].filter(Boolean).join("\n"))}
              />
            )}
          </div>
          {quote && (
            <button className="block w-full truncate text-left" onClick={() => setQuote("")}>
              × {quote}
            </button>
          )}
          {file && (
            <button className="block w-full truncate text-left" onClick={() => setFile(undefined)}>
              × {file.name} · {Math.ceil(file.size / 1024)} KB
            </button>
          )}
          <div className="flex items-end gap-2">
            <Textarea
              rows={2}
              className="min-h-12"
              aria-label="Rispondi alla richiesta"
              placeholder="Rispondi o incolla uno screenshot…"
              value={draft}
              disabled={busy}
              onPaste={(e) => {
                const f = e.clipboardData.files[0];
                if (f) {
                  e.preventDefault();
                  pick(f);
                }
              }}
              maxLength={8000}
              onChange={(e) => edit(e.target.value)}
            />
            <Button
              size="icon"
              aria-label="Invia nella richiesta"
              disabled={busy || recording || (!draft.trim() && !file) || !last}
              onClick={() => void change("reply")}
            >
              <Send />
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function ThreadProfile({
  ticket,
  history,
  name,
  open,
}: {
  ticket: SupportThread;
  history: SupportThread[];
  name?: string;
  open: (id: string) => void;
}) {
  const { permissions } = useSuperAdminPermissions();
  const { user } = useAuth();
  const company = useQuery({
    queryKey: ["support-profile", user?.id, ticket.company_id],
    enabled: permissions.can_manage_companies,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("email,phone,status,trial_ends_at,subscription_plans:subscription_plan_id(name)")
        .eq("id", ticket.company_id)
        .single();
      if (error) throw error;
      return data;
    },
    retry: false,
    staleTime: 300000,
  });
  const access = useQuery({
    queryKey: ["support-last-access", user?.id],
    enabled: permissions.super_admin,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_company_last_access");
      if (error) throw error;
      return decodeCompanyAccess(data);
    },
    retry: false,
    staleTime: 300000,
  });
  const last = access.data?.[ticket.company_id];
  return (
    <aside className={styles.profileRail} aria-label="Profilo e storico">
      <div className="space-y-2 border-b p-4 text-xs">
        <h3 className="text-sm font-semibold">Profilo cliente</h3>
        <p className="font-medium">{name}</p>
        {company.data && (
          <>
            <p>{company.data.subscription_plans?.name ?? "Piano non disponibile"}</p>
            <p className="break-all">{company.data.email}</p>
            <p>{company.data.phone}</p>
            {company.data.status === "trial" && company.data.trial_ends_at && (
              <p>Fine prova · {when(company.data.trial_ends_at)}</p>
            )}
          </>
        )}
        {last && <p>Ultimo accesso · {when(last)}</p>}
      </div>
      <div className="space-y-2 border-b p-4 text-xs">
        <h3 className="text-sm font-semibold">Richiesta</h3>
        <p>Aperta · {when(ticket.created_at)}</p>
        <p>Ultimo messaggio · {when(ticket.updated_at)}</p>
        <p>Priorità · {supportPriorityLabels[ticket.priority]}</p>
        <p>
          {ticket.owner_id
            ? ticket.owner_id === user?.id
              ? "In carico a te"
              : "In carico a un collega"
            : "Da assegnare"}
        </p>
      </div>
      <div className="space-y-2 p-4 text-xs">
        <h3 className="text-sm font-semibold">Storico ({history.length})</h3>
        {history.map((h) => (
          <button
            type="button"
            key={h.id}
            className="block w-full truncate text-left hover:underline aria-pressed:font-semibold aria-pressed:text-primary"
            aria-pressed={ticket.id === h.id}
            onClick={() => open(h.id)}
          >
            {h.subject}
          </button>
        ))}
      </div>
    </aside>
  );
}
