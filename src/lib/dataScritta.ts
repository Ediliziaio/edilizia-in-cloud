import { dataCivileValida } from "@/lib/programmazione/assegnazioni";

/**
 * Una data scritta a mano arriva una cifra alla volta: dopo la prima cifra dell'anno il campo dice già «0002-01-11»,
 * che è una data valida ma non quella che si sta scrivendo. Vera solo se l'anno è finito.
 */
export const dataScrittaPerIntero = (v: string): boolean => dataCivileValida(v) && v >= "1900-01-01" && v < "2200-01-01";
