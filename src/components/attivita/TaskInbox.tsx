import { officeStatus } from "@/lib/orders/officeWorkspace";
import { useT as useTaskLanguage } from "@/lib/campo/lingua/LinguaCampo";
import { useState } from "react";
import {
  useQueries,
  useQuery,
  useQueryClient,
  useMutation,
} from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import {
  commitAction,
  inboxModes,
  mail,
  type MailMode,
} from "@/lib/attivita/collaboration";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TaskDetailPanel } from "./TaskDetailPanel";
export default function TaskInbox() {
  const tr = useTaskLanguage();
  const { user, effectiveCompany, role } = useAuth();
  const access = usePermissions();
  const company = effectiveCompany?.id;
  const [params, setParams] = useSearchParams();
  const id = params.get("scheda");
  const initialMode = params.get("posta") ?? "unread";
  const mode = Object.hasOwn(inboxModes, initialMode)
    ? (initialMode as MailMode)
    : "unread";
  const [page, setPage] = useState(0);
  const enabled = !!company && !!user && !access.isLoading;
  const key = [
    "task-mail",
    company,
    user?.id,
    role,
    access.canViewTeamTasks,
    access.solaLettura,
  ];
  const qc = useQueryClient();
  const read = useMutation({
    retry: false,
    mutationFn: (taskId: string) =>
      commitAction(company!, taskId, user!.id, crypto.randomUUID(), {
        kind: "read",
        recipient: user!.id,
      }),
    onSuccess: async (_, taskId) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["task-mail", company] }),
        qc.invalidateQueries({ queryKey: ["task-actions", company, taskId] }),
      ]);
    },
    onError: () => toast.error(tr("Modifica non salvata")),
  });
  const list = useQuery({
    queryKey: [...key, mode, page],
    enabled,
    queryFn: () => mail(company!, mode, page),
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
  });
  const attention = [
    "unread",
    "mentions",
    "review",
    "request",
    "delegated",
  ] as const;
  const counters = useQueries({
    queries: attention.map((m) => ({
      queryKey: [...key, m, 0],
      queryFn: () => mail(company!, m, 0),
      enabled,
      gcTime: 0,
      retry: false,
      refetchInterval: 60000,
    })),
  });
  const detail = useQuery({
    queryKey: [...key, "detail", id],
    enabled: enabled && !!id,
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("*")
        .eq("company_id", company!)
        .eq("id", id!)
        .single();
      if (error) throw error;
      return data;
    },
  });
  function open(task?: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (task) next.set("scheda", task);
        else next.delete("scheda");
        return next;
      },
      { replace: !task },
    );
  }
  if (!enabled) return null;
  const rows = list.data ?? [];
  const total = rows[0]?.total ?? 0;
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <h2 className="text-xl font-semibold">{tr("Posta attività")}</h2>
      <nav className="flex flex-wrap gap-1 rounded-xl bg-muted/40 p-1">
        {Object.entries(inboxModes).map(([m, label]) => (
          <button
            type="button"
            className="min-h-10 rounded-lg px-3 text-sm hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            aria-pressed={mode === m}
            key={m}
            onClick={() => {
              setParams(
                (prev) => {
                  const next = new URLSearchParams(prev);
                  next.delete("scheda");
                  next.set("posta", m);
                  return next;
                },
                { replace: true },
              );
              setPage(0);
            }}
          >
            <span>{tr(label)}</span>
            {attention.map(
              (item, index) =>
                item === m &&
                counters[index].isSuccess && (
                  <span
                    key={item}
                    className="ms-2 rounded-full bg-background/90 px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground"
                  >
                    {counters[index].data?.[0]?.total ?? 0}
                  </span>
                ),
            )}
          </button>
        ))}
      </nav>
      {list.isError ? (
        <Button variant="outline" onClick={() => list.refetch()}>
          {tr("Posta non disponibile · Riprova")}
        </Button>
      ) : list.isPending ? (
        <p>{tr("Caricamento…")}</p>
      ) : (
        <div className="divide-y">
          {!rows.length && (
            <p className="py-6 text-muted-foreground">
              {tr("Nessuna attività in questa vista.")}
            </p>
          )}
          {rows.map((t) => (
            <div className="flex flex-wrap items-center gap-1" key={t.id}>
              <button
                type="button"
                aria-current={id === t.id ? "true" : undefined}
                className="flex min-w-0 flex-auto flex-wrap items-center gap-3 rounded-lg p-3 text-left hover:bg-muted aria-current:bg-primary/10"
                onClick={() => open(t.id)}
              >
                <span className="min-w-40 flex-1 break-words font-medium">
                  {t.title}
                  {t.priority === "urgente" && (
                    <span className="ms-2 text-xs font-semibold text-destructive">
                      {tr("Urgente")}
                    </span>
                  )}
                  {t.children > 0 && (
                    <span className="ms-2 text-xs text-muted-foreground">
                      {tr("Incarichi")} · {t.children}
                    </span>
                  )}
                </span>
                <span className="text-sm">
                  {tr(officeStatus(t.status))} ·{" "}
                  {t.due_date?.slice(0, 10).split("-").reverse().join("/") ??
                    tr("Senza data")}
                </span>
                {!!t.unread && (
                  <span className="rounded-full bg-primary px-2 py-1 text-xs text-primary-foreground">
                    {t.unread} {tr("da leggere")}
                  </span>
                )}
              </button>
              {t.unread > 0 && !access.solaLettura && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={read.isPending}
                  aria-label={tr("Segna come letto") + " · " + t.title}
                  onClick={() => read.mutate(t.id)}
                >
                  {tr("Segna come letto")}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between">
        {page > 0 && (
          <Button variant="outline" onClick={() => setPage(page - 1)}>
            {tr("Precedente")}
          </Button>
        )}
        {total > 0 && (
          <span>
            {page * 50 + 1}–{page * 50 + rows.length} {tr("di")}
            {total}
          </span>
        )}
        {(page + 1) * 50 < total && (
          <Button onClick={() => setPage(page + 1)}>{tr("Successiva")}</Button>
        )}
      </div>
      {id && detail.isError && (
        <Button variant="outline" onClick={() => open()}>
          {tr("Attività non disponibile · Chiudi")}
        </Button>
      )}
      {id && detail.isSuccess && detail.data?.id === id && (
        <TaskDetailPanel task={detail.data} onClose={() => open()} />
      )}
    </section>
  );
}
