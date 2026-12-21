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
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Send, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { caricaProfiliPerId } from "@/lib/profilesLookup";

interface TaskCommentsProps {
  onCountChange?: (count: number) => void;
  participants?: { id: string; name: string }[];
  pins?: Set<string>;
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

export function TaskComments({
  onCountChange,
  participants = [],
  pins,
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
  const { user, role, isImpersonating } = useAuth();
  const queryClient = useQueryClient();
  const editor = useRef<HTMLTextAreaElement>(null);
  const [reply, setReply] = useState<string | null>(null);

  const [title, setTitle] = useState<string | null>(null);
  const [linked, link] = useState(false);
  const follow = useMutation({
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
  const addMutation = useMutation({
    mutationFn: async (text: string) => {
      if (!user) throw new Error(t("Non autenticato"));
      const { error } = await supabase.from("task_comments").insert({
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
    },
    onSuccess: () => {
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

  const deleteMutation = useMutation({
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
  });

  const shown = comments.filter((c) =>
    matchesTask(
      messageSearch,
      c.content,
      c.profile?.first_name,
      c.profile?.last_name,
    ),
  );
  const mention = content.match(/(?:^|\s)@([^@\n]{0,40})$/);
  const handleSubmit = () => {
    if (readOnly || addMutation.isPending || !content.trim()) return;
    addMutation.mutate(content.trim());
  };

  return (
    <div className="space-y-3">
      <h3 className="sr-only">
        {t("Commenti")} · {comments.length}
      </h3>
      {isSuccess && !comments.length && (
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
      {(comments.length > 2 || messageSearch) && (
        <TaskSearch
          value={messageSearch}
          change={filterMessages}
          label={t("Cerca nei messaggi")}
        />
      )}
      {messageSearch && !shown.length && (
        <p className="text-sm text-muted-foreground">{t("Nessun risultato")}</p>
      )}
      {shown.length > 0 && (
        <div className="divide-y max-h-[300px] overflow-y-auto">
          {shown
            .sort(
              (a, b) =>
                Number(pins?.has(b.id) ?? false) -
                Number(pins?.has(a.id) ?? false),
            )
            .map((c) => (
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
                      {format(new Date(c.created_at), "d MMM HH:mm", {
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
                  {!readOnly && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs font-medium text-primary [&>button]:min-h-9">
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
                    onClick={() => deleteMutation.mutate(c.id)}
                    aria-label={t("Elimina commento")}
                    className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-all shrink-0 mt-1"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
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
      {mention && !readOnly && (
        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
          {office.data &&
            office.data.nome
              .toLowerCase()
              .includes(mention[1].toLowerCase()) && (
              <button
                type="button"
                className="min-h-10 rounded-lg border px-2"
                onClick={() => {
                  const next =
                    content.slice(0, content.lastIndexOf("@")) +
                    "@" +
                    office.data.nome +
                    " ";
                  if (next.length <= 1000) {
                    setContent(next);
                    toggleOffice(office.data?.id);
                  }
                }}
              >
                @{office.data.nome}
              </button>
            )}
          {[...choices]
            .filter(([, label]) =>
              label.toLowerCase().includes(mention[1].toLowerCase()),
            )
            .map(([id, label]) => (
              <button
                type="button"
                className="min-h-10 rounded-lg border px-2"
                key={id}
                disabled={
                  addMutation.isPending ||
                  (id !== assignee &&
                    others.length >= 10 &&
                    !others.includes(id))
                }
                onClick={() => {
                  const next =
                    content.slice(0, content.lastIndexOf("@")) +
                    "@" +
                    label +
                    " ";
                  if (next.length > 1000) return;
                  setContent(next);
                  togglePerson(id, true);
                }}
              >
                @{label}
              </button>
            ))}
        </div>
      )}
      {!readOnly && (
        <div className="rounded-xl border border-input bg-background shadow-sm focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/10">
          <Textarea
            ref={editor}
            aria-label={t("Scrivi un commento...")}
            disabled={addMutation.isPending}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t("Scrivi un commento...")}
            rows={2}
            className="task-message-input min-h-14 max-h-40 resize-none border-0 bg-transparent text-sm shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 [field-sizing:content]"
            maxLength={1000}
            onKeyDown={(e) => {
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
          <div className="flex items-end gap-2 border-t border-border/60 px-1.5 py-1">
            {(!!choices.size || office.data) && (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <Popover onOpenChange={() => setSearch("")}>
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
                </Popover>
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
              className="ms-auto size-9 shrink-0 rounded-lg p-0 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
              type="button"
              onClick={handleSubmit}
              disabled={!content.trim() || addMutation.isPending}
              aria-label={t("Invia commento")}
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
