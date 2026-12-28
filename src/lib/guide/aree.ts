import { macroAreas } from "@/lib/sidebarConfig";

/** Le guide ordinate come il menu: area, poi pagina. */
export interface PaginaDiGuide<T> { titolo: string; url: string; guide: T[] }
export interface AreaDiGuide<T> { titolo: string; pagine: PaginaDiGuide<T>[]; totale: number }

const pulito = (url: string) => url.split(/[?#]/)[0].replace(/\/$/, "");
const IMPOSTAZIONI = "/azienda/impostazioni";

export function raggruppaPerArea<T extends { percorso: string }>(guide: T[]): AreaDiGuide<T>[] {
  const voci = macroAreas.flatMap((a, ordine) => a.items.map((i, posto) => ({ area: a.title, ordine, posto, titolo: i.title, url: pulito(i.url) })))
    .filter(v => v.url !== "/azienda")
    .sort((a, b) => b.url.length - a.url.length);
  const aree = new Map<string, { ordine: number; pagine: Map<string, PaginaDiGuide<T> & { posto: number }> }>();
  for (const g of guide) {
    const p = pulito(g.percorso);
    const voce = p.startsWith(IMPOSTAZIONI)
      ? { area: "Impostazioni", ordine: 900, posto: 0, titolo: "Impostazioni", url: IMPOSTAZIONI }
      : voci.find(v => p === v.url || p.startsWith(v.url + "/"))
        ?? { area: "Altro", ordine: 950, posto: 0, titolo: "Altre pagine", url: "" };
    const area = aree.get(voce.area) ?? { ordine: voce.ordine, pagine: new Map() };
    aree.set(voce.area, area);
    const pagina = area.pagine.get(voce.titolo) ?? { titolo: voce.titolo, url: voce.url, posto: voce.posto, guide: [] };
    area.pagine.set(voce.titolo, pagina);
    pagina.guide.push(g);
  }
  return [...aree].sort(([, a], [, b]) => a.ordine - b.ordine).map(([titolo, a]) => {
    const pagine = [...a.pagine.values()].sort((x, y) => x.posto - y.posto);
    return { titolo, pagine, totale: pagine.reduce((n, p) => n + p.guide.length, 0) };
  });
}
