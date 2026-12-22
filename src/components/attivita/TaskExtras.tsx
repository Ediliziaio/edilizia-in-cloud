import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TaskTagPicker } from "./TaskTagPicker";
import { TaskTagBadge } from "./TaskTagBadge";

function Tags({ id, scope }: { id: string; scope: string }) {
  const q = useQuery({
    queryKey: ["task-tags-assigned", id, scope],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_tag_assignments")
        .select("tag:task_tags(id,name,color)")
        .eq("task_id", id);
      if (error) throw error;
      return (data ?? []).flatMap((r) => (r.tag ? [r.tag] : []));
    },
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {q.isError
        ? "Tag non disponibili"
        : q.data && (
            <>
              {q.data.map((tag) => (
                <TaskTagBadge key={tag.id} name={tag.name} color={tag.color} />
              ))}
              <TaskTagPicker
                taskId={id}
                assignedTags={q.data}
                onChanged={() => void q.refetch()}
              />
            </>
          )}
    </div>
  );
}
export function TaskExtras({
  scope,
  category,
  notes,
  setNotes,
  id,
}: {
  scope: string;
  category: string;
  notes: string;
  setNotes: (s: string) => void;
  id?: string;
}) {
  const key = "task-fields:" + scope + ":" + category;
  const [names, setNames] = useState<string[]>(() => {
    try {
      const a = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(a) ? a.filter((n) => typeof n === "string") : [];
    } catch {
      return [];
    }
  });
  const [field, choose] = useState(""),
    [value, write] = useState(""),
    [show, toggle] = useState(false);
  const prefix = "[" + category + " · " + field.trim() + "] ";
  const lines = notes.split("\n");
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)} className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">
        Campi personalizzati {id ? "e tag" : ""}
      </summary>
      {show && (
        <div className="space-y-2 border-s-2 ps-3 py-2">
          {id && <Tags id={id} scope={scope} />}
          <p className="text-xs">
            Valori nelle note della scheda. I nomi dei campi restano su questo
            dispositivo per categoria.
          </p>
          <div className="flex flex-wrap gap-2">
            {names.map((n) => (
              <button
                type="button"
                className="rounded border px-2"
                key={n}
                onClick={() => {
                  choose(n);
                  const p = "[" + category + " · " + n + "] ";
                  write(
                    lines.find((l) => l.startsWith(p))?.slice(p.length) || "",
                  );
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              maxLength={40}
              className="min-w-0 flex-1 rounded border p-2"
              placeholder="Campo"
              aria-label="Nome campo"
              value={field}
              onChange={(e) => choose(e.target.value)}
            />
            <input
              maxLength={160}
              className="min-w-0 flex-1 rounded border p-2"
              placeholder="Valore"
              aria-label="Valore campo"
              value={value}
              onChange={(e) => write(e.target.value)}
            />
            <button
              type="button"
              className="text-primary disabled:opacity-50"
              disabled={!field.trim() || !value.trim()}
              onClick={() => {
                const next = Array.from(
                  new Set([field.trim(), ...names]),
                ).slice(0, 20);
                setNames(next);
                try {
                  localStorage.setItem(key, JSON.stringify(next));
                } catch {
                  /* optional */
                }
                const updated = [...lines];
                const i = lines.findIndex((l) => l.startsWith(prefix));
                updated[i < 0 ? lines.length : i] = prefix + value.trim();
                setNotes(updated.join("\n").replace(/^\n/, ""));
                choose("");
                write("");
              }}
            >
              Aggiorna note
            </button>
          </div>
        </div>
      )}
    </details>
  );
}
