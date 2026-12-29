import { serializeFieldValue, validateFieldValue } from "./values";

export type Regole = {
  gruppo?: string;
  rapido?: boolean;
  conversione?: boolean;
  mostraCRM?: boolean;
  destinazione?: string;
  ambito?: "cliente" | "committente" | "entrambi";
  soloAdmin?: boolean;
  esporta?: boolean;
  filtra?: boolean;
  /** Scheda contatto: la sezione in cui compare. Senza, sta in «Campi personalizzati». */
  sezione?: "contatto" | "generali" | "aggiuntive";
  /** Scheda contatto: si mostra solo se la risposta a un altro campo contiene queste parole. */
  mostraSe?: { campo: string; contiene: string };
}

export interface Campo {
  id: string;
  name: string;
  field_type: string;
  options?: string[] | null;
  is_required?: boolean;
  help_text?: string | null;
  anagrafica?: unknown;
}

export function regole(c: { anagrafica?: unknown } | object): Regole {
  return "anagrafica" in c && c.anagrafica && typeof c.anagrafica === "object" ? c.anagrafica as Regole : {};
}

export function trova(q: string, ...parti: unknown[]) {
  const normalizza = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const termine = normalizza(q);
  return !termine || parti.some(v => normalizza(v).includes(termine));
}

export function vuoto(v: unknown) {
  return ["", "[]"].includes(serializeFieldValue(v).trim());
}

export function verifica(campi: Campo[], dati: Record<string, unknown>) {
  for (const c of campi) {
    const v = dati[c.id];
    if (vuoto(v)) {
      if (c.is_required) return "Compila il campo " + c.name;
      continue;
    }
    const problema = validateFieldValue(c.field_type, v);
    if (problema) return c.name + " — " + problema;
  }
}

export function valoriCompilati(campi: Campo[], dati: Record<string, unknown>) {
  return Object.fromEntries(campi.filter(c => !vuoto(dati[c.id])).map(c => [c.id, serializeFieldValue(dati[c.id])]));
}

export function compatibili(a: Campo, b: Campo) {
  return a.field_type !== "file" && a.field_type === b.field_type &&
    (a.options ?? []).every(o => b.options?.includes(o)) && regole(b).ambito !== "committente";
}
