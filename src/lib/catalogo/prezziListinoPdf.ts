/**
 * Il prezzo che l'AI legge in un PDF finisce in «base_price». In un listino del fornitore però è quanto si paga:
 * va in «Costo», come la colonna «Costo» del foglio Excel. Si può dire il contrario, riga per riga non si perde niente:
 * si spostano solo i prezzi che il PDF dava senza un costo suo (`spostata`).
 */
export type PrezzoLetto = "costo" | "base";

export interface RigaPrezzi {
  base_price?: number | null;
  cost?: number | null;
  spostata?: boolean;
}

export function disponiPrezzi<T extends RigaPrezzi>(righe: T[], come: PrezzoLetto): T[] {
  return righe.map((r) => {
    if (come === "costo" && r.cost == null && r.base_price != null) {
      return { ...r, cost: r.base_price, base_price: null, spostata: true };
    }
    if (come === "base" && r.spostata && r.base_price == null) {
      return { ...r, base_price: r.cost ?? null, cost: null, spostata: false };
    }
    return r;
  });
}
