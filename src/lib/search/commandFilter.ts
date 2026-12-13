import { defaultFilter } from "cmdk";

const normalizza = (testo: string) => testo
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[‘’ʼ]/g, "'")
  .replace(/\s+/g, " ")
  .trim();

/** Stesso punteggio di cmdk, senza perdere nomi per accenti, apostrofi o spazi incollati. */
export function filtroRicercaComando(value: string, search: string, keywords?: string[]): number {
  return defaultFilter(normalizza(value), normalizza(search), keywords?.map(normalizza));
}
