import { it, expect } from "vitest";
import { pendingMaterials } from "@/lib/orders/materialProcurement";

it("5000 articoli e 20000 righe", () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), name: "M", quantity: 5 }));
  const rows = Array.from({ length: 20000 }, (_, i) => ({
    id: String(i), order_item_id: String(i % 5000), quantity: 1, quantity_received: 0,
    purchase_orders: { id: String(i), oda_number: String(i), status: "confermato" },
  }));
  for (let k = 0; k < 4; k++) {
    const start = performance.now();
    const actual = pendingMaterials(items, rows);
    console.info("durata_ms", performance.now() - start);
    expect(actual.length).toBe(5000);
    expect(actual.every(i => i.quantity === 1)).toBe(true);
  }
}, 30000);
