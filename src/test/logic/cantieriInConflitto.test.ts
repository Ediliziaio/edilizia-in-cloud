import { describe, expect, it } from "vitest";
import { leggiCantieriInConflitto } from "@/lib/mezzi/cantieriInConflitto";

// Il finto database applica la regola del server: chi legge riceve solo le righe delle commesse che vede.
function finto(visibili: string[]) {
  const piani = [{ order_id: "o1" }, { order_id: "o1" }, { order_id: "o2" }];
  const commesse = [
    { id: "o1", order_code: "C-1", client_name: "Villa Rossi", description: null as string | null },
    { id: "o2", order_code: "C-2", client_name: "Segreta", description: null },
  ];
  const lette: string[] = [];
  const db = {
    from(tabella: string) {
      lette.push(tabella);
      const dati = tabella === "orders_visibili"
        ? commesse.filter(c => visibili.includes(c.id))
        : piani.filter(p => visibili.includes(p.order_id));
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "is", "or", "lte", "limit", "in"]) q[m] = () => q;
      q.abortSignal = async () => ({ data: dati, count: dati.length, error: null as unknown });
      return q;
    },
  };
  return { db: db as never, lette };
}
const p = { companyId: "a", mezzoId: "m", orderId: "questa", dal: "2026-12-01", al: null as string | null };

describe("cantieri in conflitto per un mezzo", () => {
  it("nomina ogni cantiere una volta, leggendo i nomi dalla vista protetta", async () => {
    const { db, lette } = finto(["o1", "o2"]);
    expect(await leggiCantieriInConflitto(db, p)).toEqual({ totale: 3, cantieri: ["C-1 · Villa Rossi", "C-2 · Segreta"] });
    expect(lette).toEqual(["mezzi_piani_cantiere", "orders_visibili"]);
  });
  it("chi non vede una commessa non ne riceve il nome", async () => {
    const r = await leggiCantieriInConflitto(finto(["o1"]).db, p);
    expect(r.cantieri).toEqual(["C-1 · Villa Rossi"]);
    expect(r.totale).toBe(2);
  });
});
