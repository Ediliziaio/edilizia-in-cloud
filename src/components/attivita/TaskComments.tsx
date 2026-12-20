import { readDraft, writeDraft } from "@/lib/attivita/draft";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MessageSquare, Send, Trash2 } from "lucide-react";
import { ChipIcona } from "./SezioneCard";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { caricaProfiliPerId } from "@/lib/profilesLookup";

interface TaskCommentsProps {
  participants?: { id: string; name: string }[];
  pins?: Set<string>;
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
  participants = [],
  pins,
  tools,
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
  const [reply, setReply] = useState<string | null>(null);
  const [others, setOthers] = useState<string[]>([]);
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
  const [notify, setNotify] = useState(false);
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
  const [team, setTeam] = useState(false);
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
        ...(team && office.data ? { notify_office_id: office.data.id } : {}),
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
      setTeam(false);
      setNotify(false);
      setReply(null);
      setOthers([]);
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

  const choices = new Map(participants.map((p) => [p.id, p.name]));
  for (const c of comments)
    if (c.profile)
      choices.set(
        c.user_id,
        [c.profile.first_name, c.profile.last_name].filter(Boolean).join(" "),
      );
  if (assignee) choices.set(assignee, assigneeName || t("Utente"));
  if (uid) choices.delete(uid);
  const mention = content.match(/(?:^|\s)@([^@\n]{0,40})$/);
  const handleSubmit = () => {
    if (readOnly || addMutation.isPending || !content.trim()) return;
    addMutation.mutate(content.trim());
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <ChipIcona icon={MessageSquare} tono="arancio" />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
          {t("Commenti")}
        </span>
        {comments.length > 0 && (
          <span className="text-[10px] text-muted-foreground ml-auto">
            {comments.length}
          </span>
        )}
      </div>

      {comments.length > 0 && (
        <div className="space-y-3 max-h-[300px] overflow-y-auto">
          {[...comments]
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
                    : "flex gap-2 group rounded-lg bg-background p-2"
                }
              >
                <Avatar className="w-6 h-6 shrink-0 mt-0.5">
                  <AvatarFallback className="text-[10px]">
                    {(
                      c.profile?.first_name?.[0] ||
                      c.user_id?.[0] ||
                      "?"
                    ).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-medium">
                      {c.profile
                        ? `${c.profile.first_name} ${c.profile.last_name}`
                        : t("Utente")}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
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
                    className="text-sm text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]"
                  >
                    {c.content}
                  </p>
                  {!readOnly && (
                    <div className="flex flex-wrap gap-3 text-xs text-blue-700">
                      <button type="button" onClick={() => setReply(c.id)}>
                        {tr("Rispondi")}
                      </button>
                      {tools?.(c)}
                      {companyId && (
                        <button
                          type="button"
                          disabled={follow.isPending}
                          onClick={() => setTitle(c.content.slice(0, 200))}
                        >
                          {tr("Crea attività per me")}
                        </button>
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
      {!readOnly &&
        participants
          .filter(
            (p) =>
              p.id !== uid &&
              p.id !== assignee &&
              !comments.some((c) => c.user_id === p.id),
          )
          .map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={others.includes(p.id)}
                disabled={others.length >= 10 && !others.includes(p.id)}
                onChange={(e) =>
                  setOthers(
                    e.target.checked
                      ? [...others, p.id]
                      : others.filter((x) => x !== p.id),
                  )
                }
              />
              {tr("Notifica @")}
              {p.name}
            </label>
          ))}
      {!readOnly &&
        comments
          .filter(
            (c, i) =>
              c.user_id !== user?.id &&
              c.user_id !== assignee &&
              c.profile &&
              comments.findIndex((x) => x.user_id === c.user_id) === i,
          )
          .map((c) => (
            <label key={c.user_id} className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={others.includes(c.user_id)}
                disabled={others.length >= 10 && !others.includes(c.user_id)}
                onChange={(e) =>
                  setOthers(
                    e.target.checked
                      ? [...others, c.user_id]
                      : others.filter((x) => x !== c.user_id),
                  )
                }
              />
              {tr("Notifica @")}
              {c.profile.first_name} {c.profile.last_name}
            </label>
          ))}
      {!readOnly && assignee && assignee !== user?.id && (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => setNotify(e.target.checked)}
          />
          {tr("Notifica @")}
          {assigneeName}
        </label>
      )}
      {!readOnly && office.data && (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={team}
            disabled={addMutation.isPending}
            onChange={(e) => setTeam(e.target.checked)}
          />
          {t("Notifica")} @{office.data.nome}
        </label>
      )}
      {mention && !readOnly && (
        <div className="flex flex-wrap gap-2">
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
                    setTeam(true);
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
                  if (id === assignee) setNotify(true);
                  else setOthers([...new Set([...others, id])]);
                }}
              >
                @{label}
              </button>
            ))}
        </div>
      )}
      {!readOnly && (
        <div className="flex gap-2">
          <Textarea
            disabled={addMutation.isPending}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t("Scrivi un commento...")}
            rows={2}
            className="text-sm min-h-[60px]"
            maxLength={1000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleSubmit();
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            className="h-auto px-2 self-end"
            type="button"
            onClick={handleSubmit}
            disabled={!content.trim() || addMutation.isPending}
            aria-label={t("Invia commento")}
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
