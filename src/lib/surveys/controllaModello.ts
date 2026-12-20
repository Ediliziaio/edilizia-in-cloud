/**
 * Controllo di forma di un modello di sopralluogo: quello che il motore dei campi dà per scontato.
 *
 * Non corregge niente (per il modello scritto dall'AI c'è `shared/sopralluoghi/modelloGenerato.ts`):
 * elenca i difetti, uno per riga, con il punto in cui stanno. Un elenco vuoto vuol dire che il modello
 * si può disegnare: chiavi uniche nel loro ambito, tipi e unità che esistono, scelte con le opzioni,
 * condizioni «mostra solo se» che puntano a un campo vero, righe del preventivo senza segnaposto inventati.
 */
import type { ConditionalRule, FieldDefinition, FieldSection, PhotoChecklistItem, TemplateSchema } from "@/types/surveys";
import { segnapostoSconosciuti } from "./editorModello";

const TIPI = new Set(["text", "textarea", "number", "dimension", "select", "multiselect", "boolean", "compound_boolean", "date", "color", "currency", "wall_points"]);
const UNITA = new Set(["cm", "mm", "m", "mq", "ml", "kw", "kwh", "kg", "l", "gradi", "°C"]);
const LARGHEZZE = new Set([3, 4, 6, 8, 12]);
const OPERATORI = new Set(["eq", "neq", "in", "not_in", "truthy", "falsy", "contains"]);
const CHIAVE = /^[a-z][a-z0-9_]*$/;
const CON_OPZIONI = new Set(["select", "multiselect", "wall_points"]);

const regole = (r: ConditionalRule | ConditionalRule[] | undefined) => (!r ? [] : Array.isArray(r) ? r : [r]);

/** Tutti i campi di un ambito, compresi quelli annidati in un «Sì/No con sotto-campi». */
export function campiPiatti(campi: readonly FieldDefinition[]): FieldDefinition[] {
  return campi.flatMap((f) => [f, ...campiPiatti(f.nested_fields ?? [])]);
}

function controllaAmbito(dove: string, sezioni: readonly FieldSection[], difetti: string[]) {
  const campi = campiPiatti(sezioni.flatMap((s) => s.fields ?? []));
  const perChiave = new Map(campi.map((f) => [f.key, f]));
  const viste = new Set<string>();
  const sezioniViste = new Set<string>();

  const controllaRegole = (qui: string, r: ConditionalRule | ConditionalRule[] | undefined, propria?: string) => {
    for (const regola of regole(r)) {
      if (!OPERATORI.has(regola.operator)) difetti.push(`${qui}: operatore sconosciuto «${regola.operator}»`);
      const comanda = perChiave.get(regola.field);
      if (!comanda) { difetti.push(`${qui}: «mostra solo se» punta a «${regola.field}», che non esiste`); continue; }
      if (regola.field === propria) difetti.push(`${qui}: «mostra solo se» punta a se stesso`);
      const valori = regola.operator === "in" || regola.operator === "not_in"
        ? (Array.isArray(regola.value) ? regola.value : [])
        : regola.operator === "eq" || regola.operator === "neq" || regola.operator === "contains" ? [regola.value] : [];
      if ((regola.operator === "in" || regola.operator === "not_in") && !Array.isArray(regola.value))
        difetti.push(`${qui}: «${regola.operator}» vuole un elenco di valori`);
      if (comanda.options?.length)
        for (const v of valori)
          if (typeof v === "string" && !comanda.options.some((o) => o.value === v))
            difetti.push(`${qui}: «${regola.field}» non ha la scelta «${v}»`);
    }
  };

  for (const s of sezioni) {
    const quiSezione = `${dove} › ${s.key}`;
    if (!CHIAVE.test(s.key ?? "")) difetti.push(`${quiSezione}: chiave di sezione non valida`);
    if (sezioniViste.has(s.key)) difetti.push(`${quiSezione}: sezione doppia`);
    sezioniViste.add(s.key);
    if (!s.label?.trim()) difetti.push(`${quiSezione}: sezione senza titolo`);
    if (!s.fields?.length) difetti.push(`${quiSezione}: sezione senza campi`);
    controllaRegole(quiSezione, s.show_if);
    for (const f of campiPiatti(s.fields ?? [])) {
      const qui = `${quiSezione} › ${f.key}`;
      if (!CHIAVE.test(f.key ?? "")) difetti.push(`${qui}: chiave non valida`);
      if (viste.has(f.key)) difetti.push(`${qui}: chiave doppia nello stesso ambito`);
      viste.add(f.key);
      if (!f.label?.trim()) difetti.push(`${qui}: campo senza etichetta`);
      if (!TIPI.has(f.type)) difetti.push(`${qui}: tipo sconosciuto «${f.type}»`);
      if (f.width !== undefined && !LARGHEZZE.has(f.width)) difetti.push(`${qui}: larghezza ${f.width} non prevista`);
      if (f.mobile_width !== undefined && f.mobile_width !== 6) difetti.push(`${qui}: larghezza sul telefono non prevista`);
      if (f.unit !== undefined && !UNITA.has(f.unit)) difetti.push(`${qui}: unità sconosciuta «${f.unit}»`);
      if (f.type === "dimension" && !f.unit) difetti.push(`${qui}: misura senza unità`);
      if (f.min !== undefined && f.max !== undefined && f.max < f.min) difetti.push(`${qui}: massimo sotto il minimo`);
      if (CON_OPZIONI.has(f.type)) {
        const valori = (f.options ?? []).map((o) => o.value);
        if (valori.length < 2) difetti.push(`${qui}: servono almeno due scelte`);
        if (new Set(valori).size !== valori.length) difetti.push(`${qui}: scelte doppie`);
        if ((f.options ?? []).some((o) => !o.value || !o.label?.trim())) difetti.push(`${qui}: scelta senza codice o senza nome`);
      }
      if (f.type === "compound_boolean" && !f.nested_fields?.length) difetti.push(`${qui}: «Sì/No con sotto-campi» senza sotto-campi`);
      if (f.input_mode !== undefined && f.type !== "text") difetti.push(`${qui}: la tastiera si sceglie solo per un campo di testo`);
      controllaRegole(qui, f.show_if, f.key);
    }
  }
}

function controllaFoto(dove: string, foto: readonly PhotoChecklistItem[] | undefined, difetti: string[]) {
  const viste = new Set<string>();
  for (const p of foto ?? []) {
    if (!CHIAVE.test(p.key ?? "")) difetti.push(`${dove} › foto ${p.key}: chiave non valida`);
    if (viste.has(p.key)) difetti.push(`${dove} › foto ${p.key}: foto doppia`);
    viste.add(p.key);
    if (!p.label?.trim()) difetti.push(`${dove} › foto ${p.key}: foto senza etichetta`);
  }
}

export function controllaModello(schema: TemplateSchema): string[] {
  const difetti: string[] = [];
  if (schema.version !== 1) difetti.push("Versione dello schema non prevista");
  controllaAmbito("Dati iniziali", schema.header_schema ?? [], difetti);
  controllaFoto("Foto generali", schema.general_required_photos, difetti);

  const area = schema.area_definition;
  if (!area?.label?.trim() || !area?.label_plural?.trim()) difetti.push("Area senza nome");
  if (area?.fields?.length) controllaAmbito("Area", [{ key: "area_fields", label: "Dati area", fields: area.fields }], difetti);
  controllaFoto("Area", area?.required_photos, difetti);

  const tipi = new Set<string>();
  for (const t of schema.element_types ?? []) {
    const dove = `Tipo ${t.key}`;
    if (!CHIAVE.test(t.key ?? "")) difetti.push(`${dove}: chiave non valida`);
    if (tipi.has(t.key)) difetti.push(`${dove}: tipo doppio`);
    tipi.add(t.key);
    if (!t.label?.trim() || !t.label_plural?.trim()) difetti.push(`${dove}: manca il nome, singolare o plurale`);
    if (!t.sections?.length) difetti.push(`${dove}: nessuna sezione`);
    controllaAmbito(dove, t.sections ?? [], difetti);
    controllaFoto(dove, t.required_photos, difetti);
  }

  for (const [chiave, riga] of Object.entries(schema.output_mapping?.estimate_lines ?? {})) {
    const tipo = (schema.element_types ?? []).find((t) => t.key === chiave);
    if (!tipo) { difetti.push(`Riga del preventivo per «${chiave}», che non è un tipo del modello`); continue; }
    for (const k of segnapostoSconosciuti(riga.description_template, tipo))
      difetti.push(`Riga del preventivo di ${chiave}: {${k}} non è un campo del tipo`);
  }
  return difetti;
}
