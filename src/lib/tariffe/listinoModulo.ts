/**
 * Voci di «Manodopera e servizi» che vengono da un listino lavorazioni di un modulo
 * (ristrutturazione, bagni, tetti…). Le porta di là `listino_modulo_porta_in_manodopera`
 * (migrazione 20291221163742), che lascia la marcatura `custom_field_values._listino_modulo`
 * con modulo, capitolo e unità originale. Da lì il listino del modulo segue la tariffa.
 */
import { categoriaPrezzarioTariffa } from "@/lib/prezzario/catalogo";
import { areaDiVerticale } from "@/lib/listino/areeStandard";

export type ModuloListino = "rst" | "bgn" | "tet" | "clm" | "ele" | "idr" | "pav" | "pis";

export const LISTINI_MODULO: Record<ModuloListino, { verticale: string; nome: string; slug: string }> = {
  rst: { verticale: "ristrutturazione", nome: "Ristrutturazione", slug: "ristrutturazione" },
  bgn: { verticale: "bagno", nome: "Bagni", slug: "bagni" },
  tet: { verticale: "tetti", nome: "Tetti", slug: "tetti" },
  clm: { verticale: "climatizzazione", nome: "Climatizzazione", slug: "climatizzazione" },
  ele: { verticale: "elettrico", nome: "Elettrico", slug: "elettrico" },
  idr: { verticale: "termoidraulico", nome: "Termoidraulico", slug: "termoidraulico" },
  pav: { verticale: "pavimenti", nome: "Pavimenti", slug: "pavimenti" },
  pis: { verticale: "piscine", nome: "Piscine", slug: "piscine" },
};

export interface MarcaturaListinoModulo {
  modulo: ModuloListino;
  capitolo: string | null;
  unita: string | null;
}

function oggetto(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function listinoModuloDellaTariffa(t: { custom_field_values?: unknown }): MarcaturaListinoModulo | null {
  const m = oggetto(oggetto(t.custom_field_values)?._listino_modulo);
  if (!m) return null;
  const modulo = m.modulo;
  if (typeof modulo !== "string" || !(modulo in LISTINI_MODULO)) return null;
  const testo = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null);
  return { modulo: modulo as ModuloListino, capitolo: testo(m.capitolo), unita: testo(m.unita) };
}

/** Il capitolo della voce: quello del listino del modulo, altrimenti la categoria del prezzario. */
export function capitoloDellaTariffa(t: { custom_field_values?: unknown }): string | null {
  return listinoModuloDellaTariffa(t)?.capitolo ?? categoriaPrezzarioTariffa(t as never) ?? null;
}

/** Il modulo dallo slug della rotta (/azienda/bagni → bgn). */
export function moduloDaSlug(slug: string): ModuloListino | null {
  return (Object.keys(LISTINI_MODULO) as ModuloListino[]).find((m) => LISTINI_MODULO[m].slug === slug) ?? null;
}

/**
 * Link alla pagina «Manodopera e servizi» filtrata sull'area del modulo. Le pagine
 * /azienda/<modulo>/listino non ci sono più (18/12/2026): il listino è uno solo.
 */
export function percorsoManodoperaDelModulo(modulo: ModuloListino): string {
  const area = areaDiVerticale(LISTINI_MODULO[modulo].verticale) ?? LISTINI_MODULO[modulo].verticale;
  return `/azienda/impostazioni/tariffe?area=${encodeURIComponent(area)}`;
}

/** Il modulo di un'area di lavoro, con gli stessi sinonimi di private.modulo_listino_di_area. */
export function moduloDiArea(area: string | null | undefined): ModuloListino | null {
  const chiave = (area ?? "").trim().toLowerCase();
  const sinonimi: Record<string, ModuloListino> = {
    ristrutturazione: "rst", ristrutturazioni: "rst",
    bagno: "bgn", bagni: "bgn",
    tetti: "tet", tetto: "tet",
    climatizzazione: "clm", clima: "clm",
    elettrico: "ele", domotica: "ele",
    termoidraulico: "idr", termoidraulica: "idr", caldaie: "idr", pompe_calore: "idr",
    pavimenti: "pav",
    piscine: "pis", piscina: "pis",
  };
  return sinonimi[chiave] ?? null;
}

/**
 * I campi della scheda con la marcatura del listino aggiornata al capitolo scelto. La voce entra
 * nel listino del modulo se è nuova, se cambia area o se c'era già: una voce vecchia non marcata,
 * salvata senza cambiare area, resta com'era (vedi la migrazione 20291221191742).
 */
export function campiConCapitoloListino(
  campi: Record<string, unknown>,
  opzioni: { area: string | null; nuova: boolean; areaCambiata: boolean; capitolo: string },
): Record<string, unknown> {
  const modulo = moduloDiArea(opzioni.area);
  const marca = listinoModuloDellaTariffa({ custom_field_values: campi });
  if (!modulo) return campi;
  if (!marca && !opzioni.nuova && !opzioni.areaCambiata) return campi;
  return {
    ...campi,
    _listino_modulo: {
      modulo,
      capitolo: opzioni.capitolo.trim() || null,
      unita: marca?.modulo === modulo ? marca.unita : null,
    },
  };
}
