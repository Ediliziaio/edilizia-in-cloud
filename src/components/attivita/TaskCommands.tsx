import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { campoWorkDay } from "@/lib/campo/workDay";
import { Search, Plus } from "lucide-react";
type Row = { id: string; title: string; due_date: string | null };
export function TaskCommands<T extends Row>({
  rows,
  create,
  open,
  describe,
}: {
  rows: T[];
  create?: (text: string) => void;
  open: (row: T) => void;
  describe: (r: T) => string;
}) {
  const [show, set] = useState(false),
    [query, search] = useState("");
  const start = () => {
    search("");
    set(true);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== "k" ||
        e.repeat ||
        e.defaultPrevented ||
        document.querySelector('[role="dialog"]')
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      start();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  const list = show
    ? rows
        .filter((r) =>
          (r.title + " " + describe(r))
            .toLocaleLowerCase()
            .includes(query.trim().toLocaleLowerCase()),
        )
        .slice(0, 20)
    : [];
  const parsed = quickIntent(query, campoWorkDay());
  return (
    <>
      <button
        type="button"
        className="inline-flex min-h-9 items-center gap-2 rounded-lg border px-2 text-xs hover:bg-muted"
        aria-label="Comandi attività"
        onClick={start}
      >
        <Search size={14} />
        <kbd>⌘ K</kbd>
      </button>
      <Dialog open={show} onOpenChange={set}>
        <DialogContent className="max-w-xl">
          <DialogTitle>Comandi attività</DialogTitle>
          <DialogDescription>
            Cerca per titolo, commessa o persona. Apri la scheda per modificarla
            o assegnarla.
          </DialogDescription>
          <input
            autoFocus
            aria-label="Cerca o crea"
            maxLength={250}
            placeholder="Cerca o crea…"
            className="w-full rounded-lg border bg-background p-3"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                if (list.length) {
                  set(false);
                  open(list[0]);
                } else if (create && query.trim()) {
                  set(false);
                  create(query);
                }
              }
            }}
          />
          {create && (
            <button
              type="button"
              className="flex items-center gap-2 rounded-md p-2 text-left text-sm text-primary hover:bg-muted"
              onClick={() => {
                set(false);
                create(query);
              }}
            >
              <Plus size={16} />
              Crea {parsed.title || "attività"}{" "}
              {parsed.parsed && " · " + parsed.due + " " + parsed.priority}
            </button>
          )}
          <div className="max-h-[45vh] overflow-auto">
            {list.map((r) => (
              <button
                type="button"
                className="block w-full rounded-md p-2 text-left text-sm hover:bg-muted"
                key={r.id}
                onClick={() => {
                  set(false);
                  open(r);
                }}
              >
                {r.title}
                <span className="block text-xs text-muted-foreground">
                  {describe(r)} · {r.due_date?.slice(0, 10) || "Senza scadenza"}
                </span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
