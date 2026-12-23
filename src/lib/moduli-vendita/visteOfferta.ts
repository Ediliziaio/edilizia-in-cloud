import { SALES_AREAS } from "./areas";

export const viste = {
  interni: ["Interni", "Foto, dettagli e campioni delle finiture"],
  cantiere: ["Cantiere", "Fasi di lavoro e programma degli interventi"],
  architettura: ["Architettura", "Fotografia e descrizione del progetto"],
  prodotto: ["Prodotto", "Caratteristiche organizzate in schede"],
  energia: ["Energia", "Dati dell’impianto e componenti"],
  tecnico: ["Tecnico", "Specifiche ordinate per argomento"],
  esterni: ["Esterni", "Immagine panoramica e punti di intervento"],
  essenziale: ["Essenziale", "Elenco sintetico dei contenuti"],
  classico: ["Classico", "Impaginazione originale"],
} as const;
export type Vista = keyof typeof viste;
const aree: Record<string, Vista> = {
  bagni: "interni",
  pavimenti: "interni",
  "pareti-soffitti": "interni",
  ristrutturazioni: "cantiere",
  tetti: "cantiere",
  scavi: "cantiere",
  strade: "cantiere",
  ponteggi: "cantiere",
  condomini: "cantiere",
  costruzioni: "architettura",
  facciate: "architettura",
  legno: "architettura",
  pergole: "prodotto",
  falegnameria: "prodotto",
  metallo: "prodotto",
  ascensori: "prodotto",
  climatizzazione: "energia",
  termoidraulica: "energia",
  elettrico: "tecnico",
  industria: "tecnico",
  strutture: "tecnico",
  risanamento: "tecnico",
  antincendio: "tecnico",
  giardini: "esterni",
  piscine: "esterni",
  sport: "esterni",
  pulizie: "essenziale",
  studi: "essenziale",
  // I 20 settori di servizi: ognuno prende la vista del settore che gli somiglia di più.
  terra: "cantiere",
  segnaletica: "cantiere",
  noli: "prodotto",
  memoriali: "prodotto",
  officina: "prodotto",
  "interni-legno": "interni",
  subappalti: "tecnico",
  bonifiche: "tecnico",
  "impianti-fabbrica": "tecnico",
  florovivaismo: "esterni",
  "verde-ciclico": "esterni",
  rurale: "esterni",
  urbano: "esterni",
  trasporti: "essenziale",
  igiene: "essenziale",
  spurghi: "essenziale",
  recupero: "essenziale",
  stabili: "essenziale",
  urgenze: "essenziale",
  tecnici: "essenziale",
};
export function vistaConsigliata(modulo: string, id: unknown): Vista {
  if (typeof id !== "string") return "classico";
  const area = SALES_AREAS.find(
    (a) =>
      a.sourceModule === modulo && a.interventions.some((m) => m.id === id),
  );
  if (!area || !aree[area.id]) return "classico";
  if (/(^|-)(manutenzione|riparazioni)(-|$)/.test(id)) return "essenziale";
  return aree[area.id];
}
export type Campione = { nome: string; colore: string };
export function leggiVista(modulo: string, blocchi: unknown) {
  const b = (blocchi ?? {}) as Record<string, unknown>;
  const consigliata = vistaConsigliata(modulo, b.modulo_intervento);
  const scelta =
    typeof b.studio_vista === "string" && Object.hasOwn(viste, b.studio_vista)
      ? (b.studio_vista as Vista)
      : null;
  const vista =
    consigliata === "classico" ? "classico" : (scelta ?? consigliata);
  const campioni: Campione[] = Array.isArray(b.studio_finiture)
    ? b.studio_finiture.slice(0, 3).map((c) => ({
        nome: typeof c?.nome === "string" ? c.nome.slice(0, 32) : "",
        colore:
          typeof c?.colore === "string" && /^#[a-f0-9]{6}$/i.test(c.colore)
            ? c.colore
            : "#b7afa2",
      }))
    : [];
  const presentazione =
    consigliata !== "classico" &&
    (b.studio_presentazione === "rapida" ||
      b.studio_presentazione === "premium")
      ? b.studio_presentazione
      : "commerciale";
  return { vista, consigliata, scelta, campioni, presentazione };
}
