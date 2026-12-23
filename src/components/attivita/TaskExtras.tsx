import { useState } from "react";
import { Plus, SquarePen, X } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { noteFields, withNoteField } from "@/lib/attivita/noteFields";
import { TaskSection } from "./TaskSection";

type Row = { category: string; name: string; value: string; line?: number };
const same = (a: Row, b: Row) => a.category === b.category && a.name === b.name;

/** Campi propri dell'azienda: una riga per campo, si scrive direttamente nel valore. */
export function TaskExtras({ scope, category, notes, setNotes, readOnly }: {
  scope: string;
  category: string;
  notes: string;
  setNotes: (s: string) => void;
  readOnly?: boolean;
}) {
  const tr = useT();
  const key = "task-fields:" + scope + ":" + category;
  const [names, setNames] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(saved) ? saved.filter((n) => typeof n === "string") : [];
    } catch {
      return [];
    }
  });
  const fields: Row[] = noteFields(notes);
  // L'ordine resta quello d'apertura: svuotando un valore la riga non si sposta sotto le dita.
  const [order, setOrder] = useState<Row[]>(() => [...fields, ...names.map((name) => ({ category, name, value: "" }))]);
  const [draft, setDraft] = useState("");
  const [added, setAdded] = useState("");

  const rows: Row[] = [];
  for (const slot of order) {
    if (rows.some((r) => same(r, slot))) continue;
    const found = fields.filter((f) => same(f, slot));
    rows.push(...(found.length ? found : [{ ...slot, value: "", line: undefined }]));
  }
  rows.push(...fields.filter((f) => !order.some((slot) => same(slot, f))));
  const visible = readOnly ? rows.filter((r) => r.value) : rows;

  function remember(next: string[]) {
    setNames(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* La memoria del browser può mancare: il campo resta comunque nella scheda. */
    }
  }
  function write(row: Row, value: string) {
    if (!order.some((slot) => same(slot, row))) setOrder([...order, row]);
    setNotes(withNoteField(notes, row, value));
  }
  function add() {
    const name = draft.trim().replace(/\]/g, ")");
    if (!name) return;
    const row = { category, name, value: "" };
    if (!rows.some((r) => same(r, row))) setOrder([...order, row]);
    remember([name, ...names.filter((n) => n !== name)].slice(0, 20));
    setAdded(name);
    setDraft("");
  }
  function remove(row: Row) {
    if (row.line !== undefined) setNotes(withNoteField(notes, row, ""));
    setOrder(order.filter((slot) => !same(slot, row)));
    if (row.category === category) remember(names.filter((n) => n !== row.name));
  }

  if (readOnly && !visible.length) return null;
  return (
    <TaskSection icon={SquarePen} title={tr("Campi personalizzati")}
      hint={fields.filter((f) => f.value).map((f) => f.name + ": " + f.value).join(" · ")}>
      <div className="task-lines">
        {visible.map((row, i) => (
          <div className="task-line" key={row.category + row.name + visible.slice(0, i).filter((r) => same(r, row)).length}>
            <span dir="auto">{row.name}</span>
            <div className="flex min-w-0 items-center">
              <input dir="auto" maxLength={160} aria-label={row.name} placeholder="—" value={row.value}
                ref={(node) => { if (node && added === row.name) { node.focus(); setAdded(""); } }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) e.preventDefault(); }}
                onChange={(e) => write(row, e.target.value)} />
              {!readOnly && <button type="button" onClick={() => remove(row)} title={tr("Rimuovi campo")} aria-label={tr("Rimuovi campo") + " · " + row.name}
                className="grid size-9 shrink-0 place-items-center text-muted-foreground hover:text-destructive"><X size={14} aria-hidden /></button>}
            </div>
          </div>
        ))}
        {!readOnly && <div className="flex min-w-0 items-center">
          <Plus size={15} aria-hidden className="ms-3 shrink-0 text-eic-orange-deep dark:text-orange-300" />
          <input maxLength={40} aria-label={tr("Nome del campo")} placeholder={tr("Aggiungi campo")} value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); add(); } }} />
          {draft.trim() && <button type="button" onClick={add}
            className="min-h-9 shrink-0 px-3 text-xs font-medium text-eic-orange-deep hover:underline dark:text-orange-300">{tr("Aggiungi")}</button>}
        </div>}
      </div>
    </TaskSection>
  );
}
