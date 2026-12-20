import { officeStatus } from "@/lib/orders/officeWorkspace";
import { useT as useTaskLanguage } from "@/lib/campo/lingua/LinguaCampo";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { inboxModes, mail, type MailMode } from "@/lib/attivita/collaboration";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { TaskDetailPanel } from "./TaskDetailPanel";
export default function TaskInbox() {
  const tr = useTaskLanguage();
  const { user, effectiveCompany, role } = useAuth();
  const access = usePermissions();
  const company = effectiveCompany?.id;
  const [params, setParams] = useSearchParams();
  const id = params.get("scheda");
  const [mode, setMode] = useState<MailMode>("unread");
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
  const list = useQuery({
    queryKey: [...key, mode, page],
    enabled,
    queryFn: () => mail(company!, mode, page),
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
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
      <nav className="flex flex-wrap gap-1">
        {Object.entries(inboxModes).map(([m, label]) => (
          <button
            type="button"
            className="min-h-10 rounded-lg px-3 text-sm hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            aria-pressed={mode === m}
            key={m}
            onClick={() => {
              setMode(m as MailMode);
              setPage(0);
            }}
          >
            {tr(label)}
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
            <button
              type="button"
              key={t.id}
              className="flex w-full flex-wrap items-center gap-3 p-3 text-left hover:bg-muted"
              onClick={() => open(t.id)}
            >
              <span className="min-w-40 flex-1 break-words font-medium">
                {t.title}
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
