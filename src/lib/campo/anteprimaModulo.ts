/**
 * L'anteprima del modulo su dati finti: come lo vede l'operaio sul telefono e come esce nel PDF.
 *
 * Perché esiste: fino all'08/12/2026 l'unico modo di sapere com'era un modulo era accenderlo per tutti.
 *
 * Modulo puro e senza effetti: niente Supabase, niente React, nessuna scrittura. I valori sono finti e
 * deterministici (nessun `Math.random`, nessun `new Date()`), così l'anteprima di oggi e quella di domani
 * si assomigliano e la prova non balla.
 */
import {
  campiPerContesto, componiValori, chiaveValore, valoriDaStampare,
  type BloccoStandard, type CampoModulo, type ContestoCampi, type FaseScelta, type ModuloSchema, type ValoreCampo,
} from "../../../supabase/functions/_shared/moduliCantiere";

/** I nomi delle parti del rapportino: li usano l'editor del modulo e l'anteprima, con le stesse parole. */
export const NOMI_BLOCCHI: Record<BloccoStandard, string> = {
  fasi: "Fasi e lavorazioni",
  avanzamento: "Avanzamento",
  materiali: "Materiali",
  mezzi: "Mezzi e attrezzi",
  foto: "Foto",
  straordinario: "Straordinario",
};

/** Due fasi finte: bastano a mostrare che un campo «per ogni fase» si ripete. */
export const FASI_ANTEPRIMA: FaseScelta[] = [
  { id: "00000000-0000-4000-8000-000000000001", nome: "Posa" },
  { id: "00000000-0000-4000-8000-000000000002", nome: "Finiture" },
];

const NUMERO_PER_UNITA: Record<string, number> = { pz: 8, nr: 3, "m²": 24.5, "m³": 12, m: 18, kg: 40, l: 25, h: 6 };

/** Un valore plausibile per il tipo del campo. `i` distingue le fasi, così l'anteprima non è tutta uguale. */
function valoreFinto(c: CampoModulo, i: number): unknown {
  switch (c.tipo) {
    case "boolean": return i % 2 === 0;
    case "number": return (NUMERO_PER_UNITA[c.unita ?? ""] ?? 12) + i;
    case "date": return "2027-03-18";
    case "select": return c.opzioni?.[0] ?? "";
    case "multiselect": return c.opzioni?.slice(0, 2).filter(Boolean) ?? [];
    case "textarea": return i === 0
      ? "Esempio: lavorazione conclusa, nessun problema da segnalare."
      : "Esempio: da ricontrollare domani con il capocantiere.";
    default: return i === 0 ? "Esempio" : "Esempio 2";
  }
}

/** I valori finti pronti per `CampiModulo`: una voce per campo, e una per campo e fase. */
export function datiFintiModulo(campi: CampoModulo[], fasi: FaseScelta[] = FASI_ANTEPRIMA): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of campi) {
    if (c.livello === "fase") fasi.forEach((f, i) => { out[chiaveValore(c.chiave, f.id)] = valoreFinto(c, i); });
    else out[chiaveValore(c.chiave)] = valoreFinto(c, 0);
  }
  return out;
}

export const CONTESTO_ANTEPRIMA = (ruolo: ContestoCampi["ruolo"]): ContestoCampi =>
  ({ ruolo, momento: "giornaliero", subappaltatore: false, soloOre: false });

/** Quello che finirebbe nel documento: passa dalla strada vera (`componiValori`), non da una copia. */
export function valoriFintiModulo(schema: ModuloSchema, ruolo: ContestoCampi["ruolo"] = "capo",
                                  fasi: FaseScelta[] = FASI_ANTEPRIMA, momento: ContestoCampi["momento"] = "giornaliero",
                                  modifiche: Record<string, unknown> = {}, verbale = false): ValoreCampo[] {
  const campi = verbale ? schema.campi.filter(c => !c.archiviato) : campiPerContesto(schema, { ...CONTESTO_ANTEPRIMA(ruolo), momento });
  return componiValori(campi, { ...datiFintiModulo(campi, fasi), ...modifiche }, [], fasi);
}

export interface RigaAnteprimaPdf { fase?: string; valori: ValoreCampo[] }

/**
 * Come il PDF raggruppa i campi propri: prima quelli del rapportino, poi un blocco per fase — e solo
 * quelli che `stampa` lascia passare per quel documento (`mai` non esce, `interno` non va al cliente).
 */
export function righeAnteprimaPdf(schema: ModuloSchema, documento: "interno" | "cliente",
                                  fasi: FaseScelta[] = FASI_ANTEPRIMA, ruolo: ContestoCampi["ruolo"] = "capo",
                                  momento: ContestoCampi["momento"] = "giornaliero",
                                  modifiche: Record<string, unknown> = {}, verbale = false): RigaAnteprimaPdf[] {
  const stampabili = valoriDaStampare(valoriFintiModulo(schema, ruolo, fasi, momento, modifiche, verbale), documento);
  const righe: RigaAnteprimaPdf[] = [];
  const generali = stampabili.filter(v => !v.phase_id);
  if (generali.length) righe.push({ valori: generali });
  for (const f of fasi) {
    const valori = stampabili.filter(v => v.phase_id === f.id);
    if (valori.length) righe.push({ fase: f.nome, valori });
  }
  return righe;
}

/** Quanti campi non escono mai dal gestionale: la risposta alla domanda «e nel PDF cosa si vede?». */
export function campiFuoriDallaStampa(schema: ModuloSchema): number {
  return schema.campi.filter(c => !c.archiviato && c.stampa === "mai").length;
}

export const esempioRapportino = {
  ore: "8",
  descrizione: "Posa completata al primo piano.",
};

export function materialeEsempio(schema: ModuloSchema) {
  return { nome: "Collante", quantita: 3, unita: schema.materiali?.unita[0] ?? "sacchi" };
}
