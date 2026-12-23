import { TaskFilters } from "./TaskFilter";
import { taskToday } from "@/lib/attivita/workspace";
/**
 * Checklist di un'attività, con responsabile e scadenza per voce.
 *
 * Fino al 2026-09-02 era una lista piatta di titoli: "Posa in opera" non
 * poteva dire chi fa il piano terra e chi il primo, né entro quando. Ogni voce
 * è ora una piccola sottoattività, senza però moltiplicare le righe nella
 * Regia: restano dentro l'attività madre.
 */
import { useRef, useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Plus,
  Trash2,
  CalendarClock,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TaskChecklistProps {
  onDelegate?: (item: VoceChecklist) => void;
  taskId: string;
  companyId?: string;
  taskTitle?: string;
}

interface VoceChecklist {
  id: string;
  title: string;
  is_completed: boolean;
  position: number;
  assigned_to: string | null;
  due_date: string | null;
}

/** L'anno si scrive una cifra alla volta: si salva quando la data è completa, non a ogni tasto. */
function DataVoce({ value, save, label }: { value: string; save: (v: string | null) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  return <Input type="date" aria-label={label} className="h-8 text-sm" value={draft} onChange={(e) => {
    const next = e.target.value;
    setDraft(next);
    if (next >= "2000" && next !== value) save(next);
  }} />;
}

type View = "all" | "todo" | "mine" | "done";

function dataBreve(iso: string): string {
  const [, m, g] = iso.split("-");
  return `${g}/${m}`;
}

export function TaskChecklist({
  onDelegate,
  taskId,
  companyId,
  taskTitle,
}: TaskChecklistProps) {
  const t = useT();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [view, setView] = useState<View>("all");
  const [newItem, setNewItem] = useState("");
  const queryKey = ["task-checklist", taskId, companyId, user?.id];
  const { data: staff = [] } = useCompanyStaffUsers(companyId ?? null);

  const {
    data: items = [],
    isError,
    refetch,
  } = useQuery<VoceChecklist[]>({
    queryKey,
    refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_checklist_items")
        .select("id, title, is_completed, position, assigned_to, due_date")
        .eq("task_id", taskId)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data || []) as VoceChecklist[];
    },
  });

  const nomeDi = (id: string | null) => {
    if (!id) return null;
    const u = staff.find((s) => s.id === id);
    return u
      ? `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() || t("Utente")
      : t("Utente");
  };

  const invalida = () => {
    queryClient.invalidateQueries({ queryKey });
    queryClient.invalidateQueries({ queryKey: ["task-mail"] });
    queryClient.invalidateQueries({
      queryKey: ["task-site", companyId, user?.id, taskId],
    });
    queryClient.invalidateQueries({
      queryKey: ["task-activity-log", companyId, taskId],
    });
  };

  // Due Invio di seguito non devono creare la stessa voce due volte.
  const adding = useRef(false);
  const aggiungi = () => {
    if (adding.current || !newItem.trim()) return;
    adding.current = true;
    addMutation.mutate(newItem.trim(), { onSettled: () => { adding.current = false; } });
  };
  const addMutation = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (title: string) => {
      const { error } = await supabase.from("task_checklist_items").insert({
        task_id: taskId,
        title,
        position:
          items.reduce((max, item) => Math.max(max, item.position), -1) + 1,
      } as never);
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user?.id,
        taskId,
        taskTitle,
        eventType: "task_checklist_item_added",
        description: "ha aggiunto un elemento checklist",
        metadata: { title },
      });
    },
    onSuccess: () => {
      invalida();
      setNewItem("");
      setView("all");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleMutation = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async ({
      id,
      is_completed,
    }: {
      id: string;
      is_completed: boolean;
    }) => {
      const { error } = await supabase
        .from("task_checklist_items")
        .update({ is_completed } as never)
        .eq("id", id);
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user?.id,
        taskId,
        taskTitle,
        eventType: is_completed
          ? "task_checklist_item_completed"
          : "task_checklist_item_reopened",
        description: is_completed
          ? "ha completato un elemento checklist"
          : "ha riaperto un elemento checklist",
        changes: { checklist_item_id: id, is_completed },
      });
    },
    onSuccess: invalida,
    onError: (e: Error) =>
      toast.error(t("Modifica non salvata"), { description: e.message }),
  });

  /** Responsabile o scadenza della singola voce. */
  const dettaglioMutation = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string;
      patch: { assigned_to?: string | null; due_date?: string | null };
    }) => {
      const { error } = await supabase
        .from("task_checklist_items")
        .update(patch as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalida,
    onError: (e: Error) =>
      toast.error(t("Modifica non salvata"), { description: e.message }),
  });

  const deleteMutation = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("task_checklist_items")
        .delete()
        .eq("id", id);
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user?.id,
        taskId,
        taskTitle,
        eventType: "task_checklist_item_deleted",
        description: "ha eliminato un elemento checklist",
        changes: { checklist_item_id: id },
      });
    },
    onSuccess: invalida,
    onError: (e: Error) =>
      toast.error(t("Modifica non salvata"), { description: e.message }),
  });

  const completed = items.filter((i) => i.is_completed).length;
  const total = items.length;
  const today = taskToday();
  const groups = {
    all: items,
    todo: items.filter((i) => !i.is_completed),
    mine: items.filter(
      (i) => !!user && i.assigned_to === user.id && !i.is_completed,
    ),
    done: items.filter((i) => i.is_completed),
  };

  if (isError)
    return (
      <Button variant="outline" onClick={() => refetch()}>
        {t("Checklist")} · {t("Riprova")}
      </Button>
    );
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 empty:hidden">
        {/* Il titolo sta già in cima al pannello. */}
        {total > 0 && (
          <span className="text-xs tabular-nums text-muted-foreground">
            {completed}/{total}
          </span>
        )}
      </div>
      {total > 0 && (
        <Progress value={percent} className="h-1.5 bg-muted-foreground/15" />
      )}

      <div className="space-y-2">
        {(total > 2 || view !== "all") && (
          <TaskFilters<View>
            active={view}
            select={setView}
            items={[
              ["all", "Tutti", total],
              ["todo", "Da fare", groups.todo.length],
              ["mine", "Miei", groups.mine.length],
              ["done", "Conclusi", completed],
            ]}
          />
        )}
        {!!total && !groups[view].length && (
          <p className="py-2 text-sm text-muted-foreground">
            {t("Nessun risultato")}
          </p>
        )}
        {groups[view].map((item) => {
          const inRitardo =
            !item.is_completed && !!item.due_date && item.due_date < today;
          return (
            <div
              key={item.id}
              className="rounded-xl border bg-background px-3 py-2"
            >
              <div className="flex items-start gap-2">
                <Checkbox
                  className="mt-1 shrink-0"
                  disabled={
                    toggleMutation.isPending || deleteMutation.isPending
                  }
                  checked={item.is_completed}
                  onCheckedChange={(checked) =>
                    toggleMutation.mutate({
                      id: item.id,
                      is_completed: !!checked,
                    })
                  }
                  aria-label={
                    item.is_completed
                      ? t("Riapri {voce}", { voce: item.title })
                      : t("Completa {voce}", { voce: item.title })
                  }
                />
                <span
                  dir="auto"
                  className={`min-w-0 flex-1 text-sm leading-6 [overflow-wrap:anywhere] ${item.is_completed ? "text-muted-foreground line-through" : ""}`}
                  title={item.title}
                >
                  {item.title}
                </span>
                {onDelegate && !item.is_completed && (
                  <button
                    type="button"
                    className="min-h-8 rounded-md bg-primary/10 px-2 text-xs font-medium text-primary"
                    onClick={() => onDelegate(item)}
                  >
                    {t("Delega")}
                  </button>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {/* Responsabile della voce */}
                <Select
                  value={item.assigned_to ?? "none"}
                  onValueChange={(val) =>
                    dettaglioMutation.mutate({
                      id: item.id,
                      patch: { assigned_to: val === "none" ? null : val },
                    })
                  }
                >
                  <SelectTrigger
                    className={`h-9 w-auto gap-1 border-none px-1.5 text-xs shadow-none hover:bg-muted ${item.assigned_to ? "text-slate-700 dark:text-slate-300" : "text-muted-foreground"}`}
                    aria-label={t("Responsabile di {voce}", {
                      voce: item.title,
                    })}
                  >
                    <UserRound className="h-3 w-3" />
                    <span className="max-w-[100px] truncate">
                      {nomeDi(item.assigned_to) ?? t("chi?")}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("Nessuno")}</SelectItem>
                    {staff.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {`${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() ||
                          t("Utente")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {/* Scadenza della voce */}
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className={`inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-xs hover:bg-muted ${inRitardo ? "font-semibold text-destructive" : item.due_date ? "text-slate-700 dark:text-slate-300" : "text-muted-foreground"}`}
                      aria-label={t("Scadenza di {voce}", { voce: item.title })}
                    >
                      <CalendarClock className="h-3 w-3" />
                      {item.due_date ? dataBreve(item.due_date) : t("quando?")}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-2" align="end">
                    <DataVoce
                      key={item.due_date ? "si" : "no"}
                      label={t("Scadenza")}
                      value={item.due_date ?? ""}
                      save={(due_date) =>
                        dettaglioMutation.mutate({
                          id: item.id,
                          patch: { due_date },
                        })
                      }
                    />
                    {item.due_date && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-1 h-7 w-full text-xs"
                        onClick={() =>
                          dettaglioMutation.mutate({
                            id: item.id,
                            patch: { due_date: null },
                          })
                        }
                      >
                        {t("Togli la scadenza")}
                      </Button>
                    )}
                  </PopoverContent>
                </Popover>

                <button
                  disabled={
                    deleteMutation.isPending || toggleMutation.isPending
                  }
                  onClick={async () => {
                    if (await confirm({ title: t("Elimina {voce}", { voce: item.title }) + "?", confirmLabel: t("Elimina"), variant: "destructive" }))
                      deleteMutation.mutate(item.id);
                  }}
                  type="button"
                  className="ms-auto grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  aria-label={t("Elimina {voce}", { voce: item.title })}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex gap-2">
        <Input
          data-primo=""
          aria-label={t("Aggiungi elemento alla checklist")}
          readOnly={addMutation.isPending}
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              aggiungi();
            }
          }}
          placeholder={t("Aggiungi elemento...")}
          className="h-10 text-sm"
          maxLength={200}
        />
        <Button
          size="sm"
          variant="ghost"
          className="h-10 px-3"
          onClick={aggiungi}
          disabled={!newItem.trim() || addMutation.isPending}
          aria-label={t("Aggiungi elemento alla checklist")}
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
