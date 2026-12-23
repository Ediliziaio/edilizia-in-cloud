import { TASK_CATEGORY_OPTIONS } from "@/lib/taskCategories";

/**
 * I campi personalizzati stanno nelle note, una riga per campo: «[categoria · Nome] valore».
 * Qui si separano dal testo libero, così la scheda li mostra in tabella e la descrizione resta pulita.
 */
export type NoteField = { category: string; name: string; value: string; line: number };

const categories = new Set<string>(TASK_CATEGORY_OPTIONS.map(c => c.value));

function parse(line: string) {
  const found = line.match(/^\[([a-z_]+) · (.+?)\](?: (.*))?$/);
  return found && categories.has(found[1]) ? { category: found[1], name: found[2], value: found[3] ?? "" } : null;
}

export function noteFields(notes: string): NoteField[] {
  return notes.split("\n").flatMap((text, line) => {
    const field = parse(text);
    return field ? [{ ...field, line }] : [];
  });
}

/** Le note senza le righe dei campi. */
export const noteBody = (notes: string) => notes.split("\n").filter(line => !parse(line)).join("\n");

/** Cambia il testo libero e lascia i campi in fondo, come sono. */
export function withNoteBody(notes: string, body: string) {
  const fields = notes.split("\n").filter(line => parse(line));
  return [...(body ? [body] : []), ...fields].join("\n");
}

/** Scrive un campo; senza valore la riga sparisce dalle note. */
export function withNoteField(notes: string, field: { category: string; name: string; line?: number }, value: string) {
  const lines = notes ? notes.split("\n") : [];
  const at = field.line ?? lines.length;
  lines.splice(at, field.line === undefined ? 0 : 1, ...(value ? [`[${field.category} · ${field.name}] ${value}`] : []));
  return lines.join("\n");
}
