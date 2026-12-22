import { describe, expect, it } from "vitest";
import { attesaTra, avvisoRitardo, contaPerStato, copiaPassi, filtraSequenze, ritardoDopo, touchDelPasso } from "@/components/admin/outreach/sequenzeLogica";

describe("attese tra i passi, come le calcola il motore", () => {
  it("conta in ore totali, non giorni e ore separati", () => {
    expect(attesaTra({ delay_days: 1, delay_hours: 20 }, { delay_days: 2, delay_hours: 2 })).toEqual({ giorni: 0, ore: 6 });
    expect(attesaTra({ delay_days: 4 }, { delay_days: 8 })).toEqual({ giorni: 4, ore: 0 });
    expect(attesaTra(null, { delay_days: 0, delay_hours: 3 })).toEqual({ giorni: 0, ore: 3 });
    expect(attesaTra({ delay_days: 8 }, { delay_days: 4 })).toEqual({ giorni: 0, ore: 0 });
  });
  it("modificare l'attesa dà un ritardo assoluto con le ore sotto le 24", () => {
    expect(ritardoDopo({ delay_days: 1, delay_hours: 20 }, 0, 6)).toEqual({ delay_days: 2, delay_hours: 2 });
    expect(ritardoDopo(null, 3, 0)).toEqual({ delay_days: 3, delay_hours: 0 });
  });
  it("avvisa se un passo arriva prima del precedente", () => {
    expect(avvisoRitardo({ delay_days: 8 }, { delay_days: 4 })).toMatch(/prima del passo precedente/);
    expect(avvisoRitardo({ delay_days: 4 }, { delay_days: 4 })).toBeNull();
    expect(avvisoRitardo(null, { delay_days: 0 })).toBeNull();
  });
});

it("il touch conta solo le email, come il motore", () => {
  const passi = [{ channel: "email" }, { channel: "whatsapp" }, { channel: "email" }, { channel: "email" }];
  expect(passi.map((_, i) => touchDelPasso(passi, i))).toEqual([1, 1, 2, 3]);
});

it("la copia di un flusso a nodi punta ai propri nodi, non a quelli dell'originale", () => {
  let n = 0;
  const righe = copiaPassi([
    { id: "a", step_order: 1, channel: "email", delay_days: 0, subject: "Ciao", body: "x", node_type: "email", next_default: "b" },
    { id: "b", step_order: 2, channel: "whatsapp", delay_days: 2, subject: null, body: "y", node_type: "whatsapp", next_alt: "a", template_name: "t1" },
  ], "nuova", () => `n${++n}`);
  expect(righe.map((r) => [r.id, r.sequence_id, r.next_default, r.next_alt, r.node_type, r.template_name])).toEqual([
    ["n1", "nuova", "n2", null, "email", null], ["n2", "nuova", null, "n1", "whatsapp", "t1"],
  ]);
});

it("filtra per stato e nome e conta per stato", () => {
  const s = [{ name: "Bagni", status: "active" }, { name: "Tetti", status: "paused" }, { name: "Bagni · Ripresa", status: "paused" }];
  expect(filtraSequenze(s, "paused", "bagni").map((x) => x.name)).toEqual(["Bagni · Ripresa"]);
  expect(filtraSequenze(s, "tutte", "").length).toBe(3);
  expect(contaPerStato(s)).toEqual({ tutte: 3, active: 1, paused: 2, draft: 0, archived: 0 });
});
