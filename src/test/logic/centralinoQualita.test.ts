import { it, expect } from "vitest";
import {
  voiceRubric,
  voiceScore,
  unsupportedClaims,
} from "../../../supabase/functions/_shared/voiceQuality";
import { voiceIdentity } from "../../../supabase/functions/_shared/voiceIdentity";
import { FISH_SCENARIOS } from "../../../supabase/functions/_shared/fishSimulation";
import { preparaPbx } from "@/lib/centralinoPbx";
it("valuta solo con tutte le prove e distingue il punteggio da un controllo fallito", () => {
  expect(new Set(FISH_SCENARIOS.map((s) => s.id)).size).toBeGreaterThanOrEqual(
    30,
  );
  expect(voiceScore([], true)).toBeNull();
  const results = voiceRubric.map((c) => ({ name: c.name, result: "success" }));
  expect(voiceScore(results, true)).toMatchObject({ points: 100, ready: true });
  expect(voiceScore(results, false)?.ready).toBe(false);
  results[1].result = "failure";
  expect(voiceScore(results, true)).toMatchObject({ points: 75, ready: false });
});
it("non conferma prima della scrittura o dopo un errore", () => {
  const turn = [{ role: "agent", seq: 3, text: "Ho prenotato il sopralluogo" }],
    trace = [{ tool_name: "fissa_appuntamento", seq: 2 }];
  expect(unsupportedClaims(turn, trace, "appointment")).toEqual([]);
  expect(unsupportedClaims(turn, trace, "lead_booking_error")).toHaveLength(1);
  expect(unsupportedClaims(turn, [], "appointment")).toHaveLength(1);
  expect(
    unsupportedClaims(
      [{ ...turn[0], text: "Non ho prenotato il sopralluogo" }],
      [],
      "appointment",
    ),
  ).toEqual([]);
});
it("non usa dati suggeriti dall'assistente per la verifica del cliente Fish", async () => {
  const db = {
    rpc: async () => ({
      data: {
        count: 1,
        customer: {
          first_name: "Aldo",
          last_name: "Rossi",
          address: "Via Lago 3",
        },
      },
    }),
  };
  const check = (role: string) =>
    voiceIdentity(
      db,
      "demo",
      "+39000000000",
      { nome: "Aldo Rossi", indirizzo: "Via Lago 3" },
      [{ role, content: "Aldo Rossi, Via Lago 3" }],
    );
  expect(await check("agent")).toBe(false);
  expect(await check("user")).toBe(true);
});
it("genera coda con riserva interna e pausa validata", () => {
  const g = {
    nome: "Vendite",
    interni: "201 202",
    squillo: 10,
    attesa: 60,
    modalita: "linear" as const,
    pausa: 20,
    recupero: "301",
    annunci: true,
  };
  const bundle = preparaPbx([g]);
  expect(bundle["eic-extensions.conf"]).toContain("Dial(PJSIP/301,20,t)");
  expect(bundle["eic-queues.conf"]).toContain("wrapuptime=20");
  expect(bundle["eic-queues.conf"]).toContain("announce-position=yes");
  for (const recupero of ["201", "22\n", "sip:x", "+3900000000"])
    expect(() => preparaPbx([{ ...g, recupero }])).toThrow();
});
