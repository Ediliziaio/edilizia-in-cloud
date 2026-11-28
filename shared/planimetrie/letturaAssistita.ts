import { zonaFotoValida, type ZonaFotoDocumento } from "./letturaTipi.ts";

export const TIPI_TAVOLA = ["muro", "porta", "finestra", "scala", "locale", "terrazzo", "superficie"] as const;
export type TipoTavola = (typeof TIPI_TAVOLA)[number];
export type PuntoTavola = { x: number; y: number };
export type TrattoTavola = { da: PuntoTavola; a: PuntoTavola; spessore: number };
export type ElementoLetturaTavola = {
  id: string;
  tipo: TipoTavola;
  zona: ZonaFotoDocumento;
  stato: "da_verificare" | "inserito" | "scartato";
  nome?: string;
  superficieMq?: number;
  /** Centro della scritta selezionato dall'operatore quando trascrive una superficie. */
  puntoTrascritto?: PuntoTavola;
  /** Se confermata su una variante, identifica il disegno a cui è stata associata. */
  propostaId?: string;
  tratto?: TrattoTavola;
};

export type LetturaAssistita = { percorso: string; elementi: ElementoLetturaTavola[]; etichetteLette?: boolean; superficiLette?: boolean };

const numeroNormalizzato = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
const puntoValido = (p: PuntoTavola | undefined) => !!p && numeroNormalizzato(p.x) && numeroNormalizzato(p.y);

export function letturaAssistitaValida(valore: unknown): valore is LetturaAssistita {
  if (!valore || typeof valore !== "object") return false;
  const { percorso, elementi, etichetteLette, superficiLette } = valore as LetturaAssistita;
  if (typeof percorso !== "string" || !/^[\w-]+\/ricalco\/[\w.-]+$/.test(percorso) || !Array.isArray(elementi) || elementi.length > 400
    || (etichetteLette !== undefined && typeof etichetteLette !== "boolean") || (superficiLette !== undefined && typeof superficiLette !== "boolean")) return false;
  const ids = new Set<string>();
  return elementi.every((elemento) => {
    if (!elemento || typeof elemento.id !== "string" || !/^[\w-]{1,80}$/.test(elemento.id) || ids.has(elemento.id)
      || !TIPI_TAVOLA.includes(elemento.tipo) || !zonaFotoValida(elemento.zona)
      || !["da_verificare", "inserito", "scartato"].includes(elemento.stato)) return false;
    if ((elemento.tipo === "locale" || elemento.nome !== undefined)
      && (typeof elemento.nome !== "string" || !elemento.nome.trim() || elemento.nome.length > 80)) return false;
    if (elemento.tipo === "superficie") {
      if (typeof elemento.superficieMq !== "number" || !Number.isFinite(elemento.superficieMq) || elemento.superficieMq <= 0) return false;
      const punto = elemento.puntoTrascritto;
      if (punto !== undefined && (!puntoValido(punto) || punto.x < elemento.zona.x || punto.x > elemento.zona.x + elemento.zona.larghezza
        || punto.y < elemento.zona.y || punto.y > elemento.zona.y + elemento.zona.altezza)) return false;
      if (elemento.propostaId !== undefined && (elemento.stato !== "inserito" || typeof elemento.propostaId !== "string" || !elemento.propostaId.trim() || elemento.propostaId.length > 120)) return false;
    } else if (elemento.superficieMq !== undefined || elemento.propostaId !== undefined || elemento.puntoTrascritto !== undefined) return false;
    if (elemento.tipo !== "locale" && elemento.tipo !== "terrazzo" && elemento.tipo !== "superficie") {
      const t = elemento.tratto;
      if (!t || !puntoValido(t.da) || !puntoValido(t.a) || (t.da.x === t.a.x && t.da.y === t.a.y)
        || !numeroNormalizzato(t.spessore) || t.spessore <= 0) return false;
    }
    ids.add(elemento.id);
    return true;
  });
}
