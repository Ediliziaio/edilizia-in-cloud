// Lo stato di fatto di un locale visto dalle FOTO del sopralluogo: che cosa c'è
// oggi (sanitari, calorifero, rivestimento, lavatrice, umidità). Serve al
// tecnico per preparare il preventivo, non a disegnare: tutto ciò che sta qui è
// una stima a occhio e resta tale finché una persona non lo conferma.

export const TIPI_SANITARIO_ESISTENTE = ["wc", "bidet", "lavabo", "doccia", "vasca"] as const;
export type TipoSanitarioEsistente = typeof TIPI_SANITARIO_ESISTENTE[number];

export interface SanitarioEsistente {
  tipo: TipoSanitarioEsistente;
  /** Com'è fatto: «a pavimento, scarico a terra», «sospeso», «a colonna», «piatto 80×80 con box»… */
  descrizione: string | null;
  /** Indice (da 1) delle foto in cui si vede. */
  foto: number[];
}

export interface StatoDiFattoLocale {
  /** Nome del locale come nella pianta; null se la foto non si riesce ad attribuire. */
  locale_nome: string | null;
  sanitari: SanitarioEsistente[];
  riscaldamento: { tipo: "termosifone" | "scaldasalviette" | "nessuno_visibile"; descrizione: string | null } | null;
  rivestimento: {
    /** Altezza stimata contando le file di piastrelle, cm. */
    altezza_stimata_cm: number | null;
    /** Come è stata stimata: «11 file da circa 20 cm». */
    criterio: string | null;
    descrizione: string | null;
  } | null;
  pavimento: string | null;
  lavatrice: { presente: boolean; descrizione: string | null } | null;
  /** Macchie, muffa, intonaco che si stacca: dove si vedono. */
  umidita: string[];
  /** Altro che conta per il lavoro: cassetta esterna, boiler, tubi a vista, finestra, soglia… */
  note: string[];
  /** Sempre vero: nessuna di queste voci è una misura. */
  stimato: true;
}

export interface StatoDiFatto {
  locali: StatoDiFattoLocale[];
  /** Ciò che dalle foto non si capisce e va guardato sul posto. */
  dubbi: string[];
}

const testo = (v: unknown, max = 300): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const testi = (v: unknown, quanti = 12): string[] =>
  Array.isArray(v) ? [...new Set(v.map((s) => testo(s, 400)).filter((s): s is string => s !== null))].slice(0, quanti) : [];
const oggetto = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);

/** Lettura tollerante: ciò che non si capisce si scarta, e `stimato` è sempre vero. */
export function leggiStatoDiFatto(grezzo: unknown): StatoDiFatto | null {
  const o = oggetto(grezzo);
  if (!o) return null;
  const locali: StatoDiFattoLocale[] = [];
  for (const raw of (Array.isArray(o.locali) ? o.locali : []).slice(0, 12)) {
    const r = oggetto(raw);
    if (!r) continue;
    const sanitari: SanitarioEsistente[] = [];
    for (const s of (Array.isArray(r.sanitari) ? r.sanitari : []).slice(0, 12)) {
      const x = oggetto(s);
      const tipo = String(x?.tipo ?? "").toLowerCase().replace(/^w\.?c\.?$|^water$|^vaso$/, "wc").replace(/^lavandino$/, "lavabo");
      if (!x || !(TIPI_SANITARIO_ESISTENTE as readonly string[]).includes(tipo)) continue;
      sanitari.push({
        tipo: tipo as TipoSanitarioEsistente,
        descrizione: testo(x.descrizione),
        foto: (Array.isArray(x.foto) ? x.foto : []).filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 20).slice(0, 10),
      });
    }
    const risc = oggetto(r.riscaldamento);
    const tipoRisc = String(risc?.tipo ?? "").toLowerCase();
    const riv = oggetto(r.rivestimento);
    const hRiv = typeof riv?.altezza_stimata_cm === "number" && riv.altezza_stimata_cm >= 20 && riv.altezza_stimata_cm <= 400 ? Math.round(riv.altezza_stimata_cm) : null;
    const lav = oggetto(r.lavatrice);
    locali.push({
      locale_nome: testo(r.locale_nome, 60),
      sanitari,
      riscaldamento: risc ? {
        tipo: /scaldasalviett|termoarred/.test(tipoRisc) ? "scaldasalviette" : /termosifon|calorifer|radiator/.test(tipoRisc) ? "termosifone" : "nessuno_visibile",
        descrizione: testo(risc.descrizione),
      } : null,
      rivestimento: riv ? { altezza_stimata_cm: hRiv, criterio: testo(riv.criterio), descrizione: testo(riv.descrizione) } : null,
      pavimento: testo(r.pavimento),
      lavatrice: lav ? { presente: lav.presente === true, descrizione: testo(lav.descrizione) } : null,
      umidita: testi(r.umidita),
      note: testi(r.note),
      stimato: true,
    });
  }
  const dubbi = testi(o.dubbi);
  return locali.length || dubbi.length ? { locali, dubbi } : null;
}
