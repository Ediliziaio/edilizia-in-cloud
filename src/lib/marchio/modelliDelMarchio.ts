/**
 * Quali modelli di preventivo prendono i colori da «Marchio e colori» e quali ne hanno uno loro (22/12/2026).
 *
 * La pagina prometteva «due colori, per la piattaforma e per i documenti», ma un modello con un colore scelto
 * da qualcuno vince sul marchio, com'è giusto: solo che nessuno lo diceva. Qui c'è la regola, la stessa che
 * usano i PDF (`temaColori`, `secondarioDelModello`, `coloreDelBlocco`).
 *
 * «Usa i colori del marchio» rimette il modello ai colori con cui nasce: per i PDF vogliono dire «nessuna
 * scelta», quindi da lì in avanti segue il marchio anche se il marchio cambia.
 */
import { supabase } from "@/integrations/supabase/client";
import { COLORI_DI_FABBRICA_FV, normalizzaHex } from "../../../supabase/functions/_shared/temaColori";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface Famiglia {
  tabella: string;
  nome: string;
  primario: { colonna: string; diSerie: string };
  /** Assente per Serramenti: il suo modello non sceglie un secondo colore. */
  secondario?: { colonna: string; diSerie: string[] };
  /** Il fondo della copertina scelto a mano: torna vuoto quando il modello segue il marchio. */
  fondo?: string;
  /** Le chiavi della cache da rileggere dopo la modifica. */
  cache: string[];
}

/** Il fondo della copertina ha un altro nome nei Tetti, e nelle Piscine non c'è: chiederlo farebbe fallire tutto l'elenco. */
const edile = (sigla: string, nome: string, fondo: string | null = "pdf_cover_bg_color"): Famiglia => ({
  tabella: `${sigla}_template_pdf`,
  nome,
  primario: { colonna: "color_primary", diSerie: "#1E3A5F" },
  secondario: { colonna: "color_secondary", diSerie: ["#F97316", "#3B82F6"] },
  ...(fondo ? { fondo } : {}),
  cache: [`${sigla}-template`],
});

export const FAMIGLIE_MODULI: ReadonlyArray<Famiglia> = [
  {
    tabella: "sr_template_pdf", nome: "Serramenti", primario: { colonna: "colore_primario", diSerie: "#2D7D5C" },
    fondo: "pdf_cover_bg_color", cache: ["sr-template-pdf"],
  },
  {
    tabella: "fv_template_pdf", nome: "Fotovoltaico",
    primario: { colonna: "colore_primario", diSerie: COLORI_DI_FABBRICA_FV.primario },
    secondario: { colonna: "colore_accento", diSerie: [COLORI_DI_FABBRICA_FV.accento] },
    fondo: "pdf_cover_bg_color", cache: ["fv", "template-pdf"],
  },
  edile("rst", "Ristrutturazione"), edile("bgn", "Bagni"), edile("tet", "Tetti", "cover_bg_color"), edile("clm", "Climatizzazione"),
  edile("ele", "Elettrico"), edile("idr", "Termoidraulico"), edile("pav", "Pavimenti"), edile("pis", "Piscine", null),
];

/** I modelli del computo e del preventivo classico: più di uno per azienda, col nome scelto da lei. */
export const FAMIGLIA_CLASSICI: Famiglia = {
  tabella: "quote_templates", nome: "Preventivo",
  primario: { colonna: "primary_color", diSerie: "#1E40AF" },
  secondario: { colonna: "secondary_color", diSerie: ["#3B82F6", "#F97316"] },
  cache: ["quote-templates"],
};
/** Solo i modelli che danno un colore al documento. */
const TIPI_CLASSICI = ["offerta", "copertina", "condizioni", "legali"];

export type RigaColori = Record<string, unknown> & { id: string };

export interface ModelloDelMarchio {
  id: string;
  famiglia: Famiglia;
  /** Il nome da mostrare; `daTradurre` è falso per i nomi scritti dall'azienda. */
  nome: string;
  daTradurre: boolean;
  /** I colori suoi, quelli che vincono sul marchio. Vuoto = segue il marchio. */
  coloriSuoi: string[];
  /** Com'erano le colonne: servono per tornare indietro. */
  prima: Record<string, unknown>;
}

/** I colori scelti nel modello che NON sono quelli del marchio. */
export function coloriSuoi(
  famiglia: Famiglia, riga: Record<string, unknown>, marchio: { primario: string; secondario: string },
): string[] {
  const primario = normalizzaHex(riga[famiglia.primario.colonna]);
  const secondario = famiglia.secondario ? normalizzaHex(riga[famiglia.secondario.colonna]) : null;
  const suoi: string[] = [];
  if (primario && primario !== famiglia.primario.diSerie && primario !== normalizzaHex(marchio.primario)) suoi.push(primario);
  if (secondario && !famiglia.secondario?.diSerie.includes(secondario)
    // Senza un colore dei bottoni, le evidenze sono del marchio: lo stesso colore scritto nel modello non cambia niente.
    && secondario !== normalizzaHex(marchio.secondario || marchio.primario)) suoi.push(secondario);
  return [...new Set(suoi)];
}

/** Cosa si scrive nel modello perché segua il marchio. */
export function coloriPerSeguire(famiglia: Famiglia): Record<string, string | null> {
  return {
    [famiglia.primario.colonna]: famiglia.primario.diSerie,
    ...(famiglia.secondario ? { [famiglia.secondario.colonna]: famiglia.secondario.diSerie[0] } : {}),
    ...(famiglia.fondo ? { [famiglia.fondo]: null } : {}),
  };
}

const colonne = (f: Famiglia) => ["id", ...Object.keys(coloriPerSeguire(f))].join(", ");

export interface RigheModelli { famiglia: Famiglia; righe: RigaColori[] }

export async function leggiRigheModelli(azienda: string): Promise<RigheModelli[]> {
  const risposte = await Promise.all([
    db.from(FAMIGLIA_CLASSICI.tabella).select(`${colonne(FAMIGLIA_CLASSICI)}, name, kind`)
      .eq("company_id", azienda).eq("is_active", true).in("kind", TIPI_CLASSICI).order("name").limit(200),
    ...FAMIGLIE_MODULI.map((f) => db.from(f.tabella).select(colonne(f)).eq("company_id", azienda).limit(1)),
  ]);
  return risposte.map((r: { data: RigaColori[] | null; error: Error | null }, i: number) => {
    // Un elenco a metà direbbe «seguono tutti» quando non è vero: meglio l'errore.
    if (r.error) throw r.error;
    return { famiglia: i === 0 ? FAMIGLIA_CLASSICI : FAMIGLIE_MODULI[i - 1], righe: r.data ?? [] };
  });
}

export function modelliDelMarchio(gruppi: RigheModelli[], marchio: { primario: string; secondario: string }): ModelloDelMarchio[] {
  return gruppi.flatMap(({ famiglia, righe }) => righe.map((riga) => {
    const nomeSuo = famiglia === FAMIGLIA_CLASSICI && typeof riga.name === "string" ? riga.name.trim() : "";
    return {
      id: riga.id, famiglia, nome: nomeSuo || famiglia.nome, daTradurre: !nomeSuo,
      coloriSuoi: coloriSuoi(famiglia, riga, marchio),
      prima: Object.fromEntries(Object.keys(coloriPerSeguire(famiglia)).map((c) => [c, riga[c] ?? null])),
    };
  }));
}

/** Scrive i colori di un modello. Zero righe toccate = nessun permesso: è un errore, non un successo. */
export async function scriviColoriModello(azienda: string, m: ModelloDelMarchio, valori: Record<string, unknown>): Promise<void> {
  const { data, error } = await db.from(m.famiglia.tabella).update(valori).eq("id", m.id).eq("company_id", azienda).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Modello non aggiornato");
}
