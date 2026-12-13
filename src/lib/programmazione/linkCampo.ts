import { dataCivileValida } from "./assegnazioni";
import { spostaGiorno } from "./giornata";
export const visteMieiCantieri = ["oggi", "domani", "prossimi", "assegnati", "attenzione"] as const;
export type VistaMieiCantieri = typeof visteMieiCantieri[number];

/** A notification chooses a view/date, never a permission or a company. */
export function agendaDaLink(parametri: URLSearchParams, oggi: string): { vista: VistaMieiCantieri; giorno?: string } {
  const filtro = parametri.get("cantieri");
  if (visteMieiCantieri.includes(filtro as VistaMieiCantieri)) return { vista: filtro as VistaMieiCantieri };
  const giorno = parametri.get("programma");
  if (!giorno || !dataCivileValida(giorno) || !dataCivileValida(oggi) || giorno < spostaGiorno(oggi, -61) || giorno > spostaGiorno(oggi, 61)) return { vista: "oggi" };
  return { giorno, vista: giorno === oggi ? "oggi" : giorno === spostaGiorno(oggi, 1) ? "domani" : giorno > oggi ? "prossimi" : "assegnati" };
}
