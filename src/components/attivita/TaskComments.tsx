import { quickIntent } from "@/lib/attivita/quickIntent";
import { giornoRoma } from "@/lib/attivita/squadra";
import { shiftWorkDay } from "@/lib/campo/workDay";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { UserPlus } from "lucide-react";
import { TaskSearch } from "./TaskFilter";
import { matchesTask } from "@/lib/attivita/workspace";
import { AtSign, Ellipsis, MessageSquare, X, Users } from "lucide-react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { filtroRicercaComando } from "@/lib/search/commandFilter";
import { readDraft, writeDraft } from "@/lib/attivita/draft";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { Fragment, useEffect, useRef, useState, type ReactNode, useId } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Send, Trash2 } from "lucide-react";
import { format, isSameDay, isToday, isYesterday } from "date-fns";
import { useTaskLog } from "./taskRecord";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { fraseBreve } from "@/lib/attivita/cronologia";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { caricaProfiliPerId } from "@/lib/profilesLookup";

interface TaskCommentsProps {
  /** Mostra anche le modifiche alla scheda, giorno per giorno. */
  activity?: boolean;
  onCountChange?: (count: number) => void;
  participants?: { id: string; name: string }[];
  pins?: Set<string>;
  /** Il commento può diventare subito un incarico per una persona. */
  assign?: {
    people: { value: string; label: string }[];
    run: (job: { comment: string; person: string; due: string; subject: string; priority: string }) => void;
  };
  /** Righe sotto al testo del messaggio: a chi è stato assegnato. */
  below?: (comment: { id: string }) => ReactNode;
  more?: (comment: { id: string; content: string }) => ReactNode;
  tools?: (comment: { id: string; content: string }) => ReactNode;
  assignee?: string | null;
  assigneeName?: string;
  taskId: string;
  orderId?: string | null;
  readOnly?: boolean;
  companyId?: string;
  taskTitle?: string;
}

function DayLine({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2 py-2 text-xs font-medium before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
    <span className="rounded-full border px-3 py-0.5">{children}</span>
  </div>;
}

export function TaskComments({
  onCountChange,
  activity,
  participants = [],
  pins,
  assign,
  below,
  tools,
  more,
  assignee,
  orderId,
  assigneeName,
  taskId,
  companyId,
  taskTitle,
  readOnly,
}: TaskCommentsProps) {
  const t = useT();
  const tr = t;
  const confirm = useConfirm();
  const { user, role, isImpersonating } = useAuth();
  const queryClient = useQueryClient();
  const editor = useRef<HTMLTextAreaElement>(null);
  const [reply, setReply] = useState<string | null>(null);

  const [title, setTitle] = useState<string | null>(null);
  const [linked, link] = useState(false);
  const follow = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async () => {
      if (!user || !companyId || !title?.trim() || readOnly) throw Error();
      const { error } = await supabase.from("tasks").insert({
        company_id: companyId,
        created_by: user.id,
        assigned_to: user.id,
        title: title.trim(),
        priority: "normale",
        category: linked && orderId ? "ordini" : "altro",
        order_id: linked ? orderId : null,
        status: "da_fare",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setTitle(null);
      link(false);
      invalidateOfficeWorkspace(queryClient);
      toast.success(tr("Attività personale creata"));
    },
    onError: () => toast.error(tr("Creazione non riuscita")),
  });

  const draftKey = JSON.stringify([
    "task-draft",
    companyId,
    taskId,
    user?.id,
    role,
    isImpersonating,
  ]);
  const [draft, setDraft] = useState(() => ({
    key: draftKey,
    text: readOnly ? "" : readDraft(draftKey),
  }));
  if (draft.key !== draftKey)
    setDraft({ key: draftKey, text: readOnly ? "" : readDraft(draftKey) });
  const content = draft.key === draftKey ? draft.text : "";
  function setContent(text: string) {
    setDraft({ key: draftKey, text });
    writeDraft(draftKey, text);
  }
  const [selection, setSelection] = useState<{
    key: string;
    people: string[];
    office?: string;
  }>({ key: draftKey, people: [] });
  const [given, give] = useState<{ key: string; person: string; due: string | null } | null>(null);
  const [assignOpen, openAssign] = useState(false);
  const target = given?.key === draftKey ? assign?.people.find((p) => p.value === given.person) : undefined;
  const today = giornoRoma(new Date());
  const intent = quickIntent(content.replace(/\s+/g, " "), today);
  const picked = useRef(false);
  const due = given?.due ?? (intent.due || shiftWorkDay(today, 1));
  const dueOk = !!due && due >= today;
  const [messageSearch, filterMessages] = useState("");
  const [search, setSearch] = useState("");
  function togglePerson(id: string, checked: boolean) {
    setSelection({
      key: draftKey,
      office: selectedOffice,
      people: checked
        ? [...new Set([...selected, id])]
        : selected.filter((x) => x !== id),
    });
  }
  function toggleOffice(id?: string) {
    setSelection({ key: draftKey, people: selected, office: id });
  }
  const office = useQuery({
    queryKey: ["task-mention-office", companyId, taskId, user?.id, role],
    enabled: !!companyId && !readOnly && !!user?.id,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("ufficio_id")
        .eq("company_id", companyId!)
        .eq("id", taskId)
        .maybeSingle();
      if (error || !data?.ufficio_id) return null;
      const result = await supabase
        .from("company_uffici")
        .select("id,nome")
        .eq("id", data.ufficio_id)
        .eq("company_id", companyId!)
        .eq("attivo", true)
        .maybeSingle();
      if (result.error) throw result.error;
      return result.data;
    },
  });

  const queryKey = ["task-comments", taskId, companyId, user?.id];

  const {
    data: comments = [],
    isSuccess,
    isError,
    refetch,
  } = useQuery({
    queryKey,
    refetchInterval: 30000,
    gcTime: 0,
    queryFn: async () => {
      // task_comments.user_id punta ad auth.users: l'embed `profiles!…` falliva
      // SEMPRE (400) e il vecchio fallback mostrava ogni autore come "Utente".
      const { data, error } = await supabase
        .from("task_comments")
        .select("*")
        .eq("task_id", taskId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      const righe = (data || []) as any[];
      const profili = await caricaProfiliPerId(righe.map((r) => r.user_id));
      return righe.map((r) => ({
        ...r,
        profile: profili.get(r.user_id) ?? null,
      }));
    },
  });

  useEffect(() => {
    onCountChange?.(isSuccess ? comments.length : 0);
  }, [comments.length, isSuccess, onCountChange]);
  const uid = user?.id;
  useEffect(() => {
    if (!uid || !companyId || !supabase.channel) return;
    const channel = supabase
      .channel("task-chat:" + companyId + ":" + taskId + ":" + uid)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "task_comments",
          filter: "task_id=eq." + taskId,
        },
        () => {
          void queryClient.invalidateQueries({
            queryKey: ["task-comments", taskId, companyId, uid],
          });
          void queryClient.invalidateQueries({ queryKey: ["task-mail"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [uid, companyId, taskId, queryClient]);

  const choices = new Map(participants.map((p) => [p.id, p.name]));
  for (const c of comments)
    if (c.profile)
      choices.set(
        c.user_id,
        [c.profile.first_name, c.profile.last_name].filter(Boolean).join(" "),
      );
  if (assignee) choices.set(assignee, assigneeName || t("Utente"));
  if (uid) choices.delete(uid);
  const selected =
    selection.key === draftKey
      ? selection.people.filter((id) => choices.has(id))
      : [];
  const selectedOffice =
    selection.key === draftKey && selection.office === office.data?.id
      ? selection.office
      : undefined;
  const others = selected.filter((id) => id !== assignee);
  const notify = !!assignee && selected.includes(assignee);
  const options = [...choices].filter(
    ([, label]) => !search || filtroRicercaComando(label, search) > 0,
  );
  const officeOption =
    office.data &&
    (!search || filtroRicercaComando(office.data.nome, search) > 0)
      ? office.data
      : null;
  const addMutation = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (text: string) => {
      if (!user) throw new Error(t("Non autenticato"));
      const job = target && assign && dueOk
        ? { comment: crypto.randomUUID(), person: target.value, due, subject: (intent.title || text).slice(0, 200), priority: intent.priority, run: assign.run }
        : null;
      const { error } = await supabase.from("task_comments").insert({
        ...(job ? { id: job.comment } : {}),
        task_id: taskId,
        user_id: user.id,
        ...(notify && assignee ? { mention_user_id: assignee } : {}),
        content: text,
        reply_to: reply,
        notify_ids: others,
        ...(selectedOffice ? { notify_office_id: selectedOffice } : {}),
      } as any);
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user.id,
        taskId,
        taskTitle,
        eventType: "task_comment_added",
        description: "ha aggiunto un commento",
        metadata: { preview: text.slice(0, 120) },
      });
      return job;
    },
    onSuccess: (job) => {
      if (job) {
        const { run, ...order } = job;
        run(order);
      }
      give(null);
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({
        queryKey: ["task-activity-log", companyId, taskId],
      });
      void queryClient.invalidateQueries({ queryKey: ["task-mail"] });
      setContent("");
      filterMessages("");
      setSelection({ key: draftKey, people: [] });
      setReply(null);

      queryClient.invalidateQueries({ queryKey: ["registro-giornata"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const deleteMutation = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("task_comments")
        .delete()
        .eq("id", id);
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user?.id,
        taskId,
        taskTitle,
        eventType: "task_comment_deleted",
        description: "ha eliminato un commento",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({
        queryKey: ["task-activity-log", companyId, taskId],
      });
    },
    onError: (e: Error) => toast.error(t("Eliminazione non riuscita"), { description: e.message }),
  });

  const shown = comments.filter((c) =>
    matchesTask(
      messageSearch,
      c.content,
      c.profile?.first_name,
      c.profile?.last_name,
    ),
  );
  const log = useTaskLog(companyId, activity ? taskId : undefined);
  const { statuses } = useTaskStatuses(companyId);
  const events = messageSearch ? [] : (log.data ?? []).filter((e) => !String(e.event_type ?? "").startsWith("task_comment"));
  // I fissati restano in cima; il resto è una sola linea del tempo, dal più vecchio al più recente.
  const pinned = shown.filter((m) => pins?.has(m.id));
  type LogRow = NonNullable<typeof log.data>[number];
  const timeline = [
    ...shown.filter((m) => !pins?.has(m.id)).map((message) => ({ at: message.created_at as string, message, event: null as LogRow | null })),
    ...events.map((event) => ({ at: event.created_at as string, message: null as (typeof comments)[number] | null, event })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // La stessa modifica ripetuta di seguito dalla stessa persona è una riga sola, con quante volte.
  const storia = timeline.reduce<Array<(typeof timeline)[number] & { volte: number }>>((rows, row) => {
    const prima = rows.at(-1);
    if (row.event && prima?.event && prima.event.actor_name === row.event.actor_name
      && prima.event.description === row.event.description && isSameDay(new Date(prima.at), new Date(row.at)))
      rows[rows.length - 1] = { ...row, volte: prima.volte + 1 };
    else rows.push({ ...row, volte: 1 });
    return rows;
  }, []);
  const day = (iso: string) => {
    const date = new Date(iso);
    return isToday(date) ? t("Oggi") : isYesterday(date) ? t("Ieri") : format(date, "EEEE d MMMM yyyy", { locale: dateFnsCampo() });
  };
  const list = useRef<HTMLDivElement>(null);
  const last = timeline.at(-1)?.at;
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const toEnd = () => { box.scrollTop = box.scrollHeight; };
    toEnd();
    if (typeof ResizeObserver === "undefined") return;
    // Finché il pannello è chiuso la lista non ha altezza: si va in fondo quando compare.
    let visible = box.clientHeight > 0;
    const observer = new ResizeObserver(() => {
      const now = box.clientHeight > 0;
      // Il nome dell’incaricato compare sotto l’ultimo messaggio dopo l’invio: chi è in fondo ci resta.
      if (now && (!visible || box.scrollHeight - box.scrollTop - box.clientHeight < 80)) toEnd();
      visible = now;
    });
    observer.observe(box);
    if (box.lastElementChild) observer.observe(box.lastElementChild);
    return () => observer.disconnect();
  }, [last]);
  // «@»: chi avvisare (solo chi è già coinvolto, come vuole il database) o a chi affidare il lavoro.
  const at = content.lastIndexOf("@");
  const mention = readOnly || addMutation.isPending ? null : content.match(/(?:^|\s)@([^@\n]{0,40})$/);
  const query = mention?.[1].toLowerCase() ?? "";
  const matches = (label: string) => !!mention && label.toLowerCase().includes(query);
  const [menu, setMenu] = useState({ query: "", index: 0, closedAt: -1 });
  type Pick = { id: string; label: string; kind: "office" | "notify" | "assign" };
  const picks: Pick[] = !mention || menu.closedAt === at ? [] : [
    ...(office.data && matches(office.data.nome) ? [{ id: office.data.id, label: office.data.nome, kind: "office" as const }] : []),
    ...[...choices].filter(([id, label]) => matches(label) && (id === assignee || others.length < 10 || others.includes(id)))
      .map(([id, label]) => ({ id, label, kind: "notify" as const })),
    ...(assign?.people ?? []).filter((p) => matches(p.label)).map((p) => ({ id: p.value, label: p.label, kind: "assign" as const })),
  ];
  const menuOpen = picks.length > 0;
  const activePick = menu.query === query ? Math.min(menu.index, picks.length - 1) : 0;
  const menuId = useId();
  function choose(pick: Pick) {
    // Un incarico mostra già la persona sotto al testo: la «@» si toglie. Un avviso resta scritto.
    const next = content.slice(0, at) + (pick.kind === "assign" ? "" : "@" + pick.label + " ");
    if (next.length > 1000) return;
    setContent(next);
    if (pick.kind === "assign") give({ key: draftKey, person: pick.id, due: null });
    else if (pick.kind === "office") toggleOffice(pick.id);
    else togglePerson(pick.id, true);
    editor.current?.focus();
  }
  useEffect(() => {
    if (!menuOpen) return;
    // Esc chiude solo l'elenco: va fermato prima che lo senta la finestra dell'attività.
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setMenu({ query: "", index: 0, closedAt: at });
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [menuOpen, at]);
  useEffect(() => {
    if (menuOpen) document.getElementById(menuId + "-" + activePick)?.scrollIntoView?.({ block: "nearest" });
  }, [menuOpen, activePick, menuId]);
  const sending = useRef(false);
  const handleSubmit = () => {
    if (sending.current || readOnly || addMutation.isPending || !content.trim() || (target && !dueOk)) return;
    sending.current = true;
    addMutation.mutate(content.trim(), { onSettled: () => { sending.current = false; } });
  };

  const renderMessage = (c: (typeof comments)[number]) => (
              <div
                key={c.id}
                className={
                  pins?.has(c.id)
                    ? "flex gap-2 group rounded-lg border-l-4 border-amber-400 bg-background p-2"
                    : "flex gap-3 group px-1 pt-2 pb-1"
                }
              >
                <Avatar className="size-8 shrink-0">
                  <AvatarFallback className="bg-primary/10 text-xs font-medium text-primary">
                    {(
                      [
                        c.profile?.first_name?.[0],
                        c.profile?.last_name?.[0],
                      ].join("") || "?"
                    ).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 [overflow-wrap:anywhere]">
                    <span className="text-[13px] font-semibold">
                      {c.profile
                        ? `${c.profile.first_name} ${c.profile.last_name}`
                        : t("Utente")}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {format(new Date(c.created_at), pins?.has(c.id) ? "d MMM HH:mm" : "HH:mm", {
                        locale: dateFnsCampo(),
                      })}
                    </span>
                  </div>
                  {c.reply_to && (
                    <blockquote className="truncate border-l-2 pl-2 text-xs text-muted-foreground">
                      {comments.find((x) => x.id === c.reply_to)?.content ??
                        tr("Commento rimosso")}
                    </blockquote>
                  )}
                  <p
                    dir="auto"
                    className="mt-1 text-sm text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]"
                  >
                    {c.content}
                  </p>
                  {below?.(c)}
                  {!readOnly && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs font-medium text-muted-foreground [&>button]:min-h-8 [&>button:hover]:text-primary">
                      <button
                        type="button"
                        onClick={() => {
                          setReply(c.id);
                          editor.current?.focus();
                        }}
                      >
                        {tr("Rispondi")}
                      </button>
                      {tools?.(c)}
                      {(companyId || more) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={t("Altre azioni")}
                              className="grid min-w-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
                            >
                              <Ellipsis size={17} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {more?.(c)}
                            {companyId && (
                              <DropdownMenuItem
                                disabled={follow.isPending}
                                onSelect={() =>
                                  setTitle(c.content.slice(0, 200))
                                }
                              >
                                {tr("Crea attività per me")}
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  )}
                </div>
                {!readOnly && c.user_id === user?.id && (
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={async () => {
                      if (await confirm({ title: t("Elimina commento") + "?", confirmLabel: t("Elimina"), variant: "destructive" }))
                        deleteMutation.mutate(c.id);
                    }}
                    aria-label={t("Elimina commento")}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-destructive transition-all shrink-0 mt-1"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
  );
  return (
    <div className="task-comments space-y-3">
      <h3 className="sr-only">
        {t("Commenti")} · {comments.length}
      </h3>
      {isSuccess && !comments.length && !events.length && (
        <div className="flex flex-col items-center gap-2 py-5 text-center text-sm text-muted-foreground">
          <MessageSquare aria-hidden size={22} className="text-primary/70" />
          <p>{t("Nessun messaggio in questa conversazione.")}</p>
          {!readOnly && !content && (!!choices.size || office.data) && (
            <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium text-foreground hover:bg-muted"
              onClick={() => { setContent("@"); editor.current?.focus(); }}>
              <AtSign size={15} />{t("Menziona")}
            </button>
          )}
        </div>
      )}
      {(comments.length > 7 || messageSearch) && (
        <TaskSearch
          value={messageSearch}
          change={filterMessages}
          label={t("Cerca nei messaggi")}
        />
      )}
      {messageSearch && !shown.length && (
        <p className="text-sm text-muted-foreground">{t("Nessun risultato")}</p>
      )}
      {(pinned.length > 0 || timeline.length > 0) && (
        <div ref={list} tabIndex={0} role="log" aria-label={t("Commenti")} className="task-message-list max-h-[300px] overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40">
          {pinned.length > 0 && <DayLine>{t("Fissati")}</DayLine>}
          {pinned.map(renderMessage)}
          {storia.map(({ at, message, event, volte }, i) => (
            <Fragment key={message?.id ?? event?.id ?? i}>
              {(!i || day(at) !== day(storia[i - 1].at)) && <DayLine>{day(at)}</DayLine>}
              {message ? renderMessage(message) : event && (
                <p className="flex items-baseline gap-3 px-1 py-1 text-xs text-muted-foreground">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span>{event.actor_name || t("Utente")}</span>{" "}
                    {fraseBreve(event, statuses, t)}
                    {volte > 1 && ` ×${volte}`}
                  </span>
                  <time dateTime={at} className="shrink-0 text-[11px]">{format(new Date(at), "HH:mm")}</time>
                </p>
              )}
            </Fragment>
          ))}
        </div>
      )}

      {isError && (
        <Button onClick={() => void refetch()} variant="outline">
          {t("Riprova")}
        </Button>
      )}
      {!readOnly && title !== null && (
        <div className="flex flex-wrap gap-2 rounded-lg border p-2 text-xs">
          {orderId && (
            <label className="flex w-full items-center gap-2">
              <input
                type="checkbox"
                checked={linked}
                onChange={(e) => link(e.target.checked)}
              />
              {tr("Collega alla stessa commessa e condividi con l’ufficio")}
            </label>
          )}
          <input
            aria-label={tr("Titolo attività personale")}
            className="min-w-0 flex-1 border p-2"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            type="button"
            disabled={!title.trim() || follow.isPending}
            onClick={() => follow.mutate()}
          >
            {tr("Crea per me")}
          </button>
          <button
            type="button"
            disabled={follow.isPending}
            onClick={() => setTitle(null)}
          >
            {tr("Annulla")}
          </button>
        </div>
      )}
      {!readOnly && reply && (
        <div className="flex gap-2 text-xs">
          <span className="truncate">
            {tr("In risposta a ·")}{" "}
            {comments.find((x) => x.id === reply)?.content}
          </span>
          <button type="button" onClick={() => setReply(null)}>
            {tr("Annulla")}
          </button>
        </div>
      )}
      {!readOnly && (
        <div className="task-composer-area">
        <div className="task-composer relative rounded-xl border border-input bg-background shadow-sm focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/10">
        {menuOpen && (
          <div id={menuId} role="listbox" aria-label={t("Scegli una persona")}
            className="absolute -inset-x-px bottom-full z-20 mb-1.5 max-h-64 overflow-y-auto overscroll-contain rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg">
            {picks.map((pick, i) => {
              const group = pick.kind === "assign" ? "Assegna a" : "Avvisa";
              const first = !i || (pick.kind === "assign") !== (picks[i - 1].kind === "assign");
              return <Fragment key={pick.kind + pick.id}>
                {first && <p aria-hidden className={"px-2 pb-1 pt-2 text-xs font-semibold text-muted-foreground" + (i ? " mt-1 border-t" : "")}>{t(group)}</p>}
                <button type="button" role="option" tabIndex={-1} id={menuId + "-" + i} aria-selected={i === activePick}
                  aria-label={t(group) + " " + pick.label}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => { if (i !== activePick) setMenu({ query, index: i, closedAt: -1 }); }}
                  onClick={() => choose(pick)}
                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-start text-sm aria-selected:bg-muted">
                  <span aria-hidden className={"grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-semibold " + (pick.kind === "assign" ? "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200" : "bg-primary/10 text-primary")}>
                    {pick.kind === "office" ? <Users size={14} /> : pick.label.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{pick.label}</span>
                  {pick.kind === "assign" ? <UserPlus size={14} aria-hidden className="shrink-0 text-eic-orange-deep dark:text-orange-300" /> : <AtSign size={14} aria-hidden className="shrink-0 text-muted-foreground" />}
                </button>
              </Fragment>;
            })}
          </div>
        )}
          <Textarea
            ref={editor}
            aria-label={t("Scrivi un commento...")}
            disabled={addMutation.isPending}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t(choices.size || office.data || assign ? "Scrivi un commento, o @ per una persona" : "Scrivi un commento...")}
            aria-autocomplete="list"
            aria-controls={menuOpen ? menuId : undefined}
            aria-activedescendant={menuOpen ? menuId + "-" + activePick : undefined}
            rows={2}
            className="task-message-input min-h-14 max-h-40 resize-none border-0 bg-transparent text-sm shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 [field-sizing:content]"
            maxLength={1000}
            onKeyDown={(e) => {
              if (menuOpen && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setMenu({ query, index: (activePick + (e.key === "ArrowDown" ? 1 : picks.length - 1)) % picks.length, closedAt: -1 });
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  choose(picks[activePick]);
                  return;
                }
              }
              if (
                e.key === "Enter" &&
                (e.metaKey || e.ctrlKey) &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />
          {assign && target && <div className="px-1.5 pb-1.5">
                  <span className="task-one-line flex min-h-9 w-full items-center gap-1.5 rounded-lg bg-orange-50 ps-2.5 text-xs font-medium text-orange-800 dark:bg-orange-950 dark:text-orange-200">
                    <UserPlus size={14} aria-hidden className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate" title={target.label}>{target.label}</span>
                    {intent.priority !== "normale" && <span className="shrink-0 font-semibold">{t(intent.priority[0].toUpperCase() + intent.priority.slice(1))}</span>}
                    <input type="date" required aria-label={t("Scadenza")} title={t("Scadenza")} value={due} min={today} aria-invalid={!dueOk} disabled={addMutation.isPending}
                      onBlur={() => { if (!due) give({ key: draftKey, person: target.value, due: null }); }}
                      onChange={(e) => give({ key: draftKey, person: target.value, due: e.target.value })}
                      className="w-32 shrink-0 rounded bg-transparent aria-[invalid=true]:text-destructive text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
                    <button type="button" aria-label={t("Annulla assegnazione")} title={t("Annulla assegnazione")} disabled={addMutation.isPending}
                      onClick={() => { give(null); editor.current?.focus(); }}
                      className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-orange-100 dark:hover:bg-orange-900">
                      <X size={14} aria-hidden />
                    </button>
                  </span>
          </div>}
          <div className="flex items-end gap-2 px-1.5 pb-1.5">
            {(!!choices.size || office.data || !!assign) && (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {assign && !target && (
                  <Popover open={assignOpen} onOpenChange={openAssign}>
                    <PopoverTrigger asChild>
                      <button type="button" disabled={addMutation.isPending || !assign.people.length}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-primary">
                        <UserPlus size={14} aria-hidden className="text-eic-orange-deep dark:text-orange-300" />{t("Assegna a")}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" aria-label={t("Assegna a")} className="w-72 max-w-[calc(100vw-24px)] rounded-xl p-0"
                      onCloseAutoFocus={(e) => { if (!picked.current) return; picked.current = false; e.preventDefault(); editor.current?.focus(); }}>
                      <Command label={t("Assegna a")} loop className="rounded-xl"
                        filter={(_, query, keywords) => filtroRicercaComando(keywords?.[0] ?? "", query)}>
                        <CommandInput placeholder={t("Cerca per nome")} aria-label={t("Cerca per nome")} />
                        <CommandList className="max-h-60 overscroll-contain p-1">
                          <CommandEmpty>{t("Nessun risultato")}</CommandEmpty>
                          {assign.people.map((p) => (
                            <CommandItem key={p.value} value={p.value} keywords={[p.label]} className="min-h-10 gap-2 rounded-lg"
                              onSelect={() => { picked.current = true; give({ key: draftKey, person: p.value, due: null }); openAssign(false); }}>
                              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-orange-100 text-[10px] font-semibold text-orange-800 dark:bg-orange-950 dark:text-orange-200">
                                {p.label.split(/\s+/).slice(0, 2).map((s) => s[0]).join("").toUpperCase()}
                              </span>
                              <span className="truncate">{p.label}</span>
                            </CommandItem>
                          ))}
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                )}
                {(!!choices.size || office.data) && <Popover onOpenChange={() => setSearch("")}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      disabled={addMutation.isPending}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-primary"
                    >
                      <AtSign size={14} />
                      {t("Notifica")}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    aria-label={t("Notifiche")}
                    className="w-72 max-w-[calc(100vw-24px)] rounded-xl p-2 text-sm"
                  >
                    {choices.size > 5 && (
                      <input
                        type="search"
                        className="mb-1 w-full rounded-lg border bg-background p-2"
                        aria-label={t("Cerca per nome")}
                        placeholder={t("Cerca per nome")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    )}
                    <div className="max-h-56 overflow-y-auto overscroll-contain">
                      {officeOption && (
                        <label className="flex min-h-11 items-center gap-2 border-b px-2 font-medium">
                          <input
                            type="checkbox"
                            checked={!!selectedOffice}
                            disabled={addMutation.isPending}
                            onChange={(e) =>
                              toggleOffice(
                                e.target.checked ? officeOption.id : undefined,
                              )
                            }
                          />
                          <Users size={15} />
                          {t("Area / Ufficio")} · {officeOption.nome}
                        </label>
                      )}
                      {options.map(([id, label]) => (
                        <label
                          key={id}
                          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-muted"
                        >
                          <input
                            type="checkbox"
                            checked={selected.includes(id)}
                            disabled={
                              addMutation.isPending ||
                              (id !== assignee &&
                                others.length >= 10 &&
                                !selected.includes(id))
                            }
                            onChange={(e) => togglePerson(id, e.target.checked)}
                          />
                          <span className="sr-only">{tr("Notifica @")}</span>
                          <span className="break-words">{label}</span>
                        </label>
                      ))}
                      {!officeOption && !options.length && (
                        <p className="p-3 text-muted-foreground">
                          {t("Nessun risultato")}
                        </p>
                      )}
                    </div>
                  </PopoverContent>
                </Popover>}
                {selectedOffice && (
                  <button
                    type="button"
                    disabled={addMutation.isPending}
                    className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-full bg-primary/10 px-2 text-xs text-primary"
                    onClick={() => toggleOffice()}
                  >
                    <Users size={14} />
                    <span className="truncate">{office.data?.nome}</span>
                    <X size={14} />
                  </button>
                )}
                {selected.map((id) => (
                  <button
                    type="button"
                    disabled={addMutation.isPending}
                    className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-full bg-primary/10 px-2 text-xs text-primary"
                    key={id}
                    onClick={() => togglePerson(id, false)}
                  >
                    <span className="truncate">@{choices.get(id)}</span>
                    <X size={14} />
                  </button>
                ))}
              </div>
            )}
            <Button
              size="sm"
              className={(target ? "gap-1.5 bg-eic-orange-deep px-3 text-white hover:bg-orange-700" : "size-9 p-0") + " ms-auto h-9 shrink-0 rounded-lg disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"}
              type="button"
              onClick={handleSubmit}
              disabled={!content.trim() || addMutation.isPending || (!!target && !dueOk)}
              aria-label={target ? undefined : t("Invia commento")}
            >
              <Send className="h-4 w-4" />{target && t("Assegna")}
            </Button>
          </div>
        </div>
        </div>
      )}
    </div>
  );
}
