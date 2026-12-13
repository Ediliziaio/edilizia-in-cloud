import { it, expect } from "vitest";
import {
  statoInterni,
  ordineInterni,
  turnoAperto,
  numeroInterno,
} from "@/lib/centralinoInterni";
import { validateFishRouting } from "../../../supabase/functions/_shared/fishOperatorRouting";
const now = Date.parse("2026-03-30T08:00:00Z");
const row = (id: string): import("@/lib/centralinoInterni").Presenza => ({
  user_id: id,
  telefono: "+39021111111" + id,
  disponibile: true,
  ultimo_segnale: new Date(now).toISOString(),
  occupato_fino_a: null,
  ultimo_passaggio_at: null,
  profiles: null,
});
it("non sceglie duplicati, occupati, pause o presenze scadute", () => {
  const team = statoInterni(
    [
      row("1"),
      { ...row("2"), telefono: "+39 02 11111111" },
      row("3"),
      { ...row("4"), disponibile: false },
      { ...row("5"), ultimo_segnale: new Date(now - 180000).toISOString() },
    ],
    new Set(["3"]),
    now,
  );
  expect(team.filter((x) => x.libero)).toHaveLength(0);
  expect(team.filter((x) => x.duplicato)).toHaveLength(2);
  expect(numeroInterno("201")).toBe("");
});
it("ordina per rotazione oppure priorità solo nel reparto", () => {
  const team = statoInterni(
    [
      {
        ...row("1"),
        ultimo_passaggio_at: new Date(now - 360000).toISOString(),
      },
      row("2"),
      row("3"),
    ],
    new Set(),
    now,
  );
  const cfg = { routing_member_ids: ["1", "2"] };
  expect(ordineInterni(team, cfg).map((x) => x.user_id)).toEqual(["2", "1"]);
  expect(
    ordineInterni(team, { ...cfg, routing_strategy: "priority" })[0].user_id,
  ).toBe("1");
});
it("segue il turno della domenica dopo mezzanotte a Roma", () => {
  const cfg = {
    routing_hours: { enabled: true, days: [7], start: "21:00", end: "02:00" },
  };
  expect(turnoAperto(cfg, new Date("2026-03-29T23:59:00Z"))).toBe(true);
  expect(turnoAperto(cfg, new Date("2026-03-30T00:00:00Z"))).toBe(false);
});
it("blocca codici fuori reparto, ambigui e non numerici", () => {
  const a = "a".repeat(36),
    b = "b".repeat(36);
  const validate = (routing_extensions: Record<string, string>) =>
    validateFishRouting({
      tools_config: {
        fish: { routing_member_ids: [a, b], routing_extensions },
      },
    });
  expect(() => validate({ [a]: "201", [b]: "202" })).not.toThrow();
  for (const invalid of [
    { [a]: "201", [b]: "201" },
    { [a]: "012" },
    { [b]: "+3902" },
    { other: "202" },
  ])
    expect(() => validate(invalid)).toThrow();
});

import { fishRetryConsent } from "../../../supabase/functions/_shared/fishActionConsent";
it("richiede una domanda distinta e il consenso al secondo collega", () => {
  const ask = {
    role: "assistant",
    content: "Vuole che provi con un altro collega?",
  };
  const yes = { role: "user", content: "Sì, grazie." };
  expect(fishRetryConsent([ask, yes])).toBe(true);
  expect(fishRetryConsent([ask, { ...yes, final: false }])).toBe(false);
  expect(
    fishRetryConsent([{ ...ask, content: "Vuole un richiamo?" }, yes]),
  ).toBe(false);
  for (const content of [
    "no",
    "sì ma non ora",
    "sì, solo Marco",
    "non confermo",
    "",
  ])
    expect(fishRetryConsent([ask, { ...yes, content }])).toBe(false);
});
it("distingue la prenotazione dalla conversazione e non le conta due volte", () => {
  const team = statoInterni(
    [row("1"), row("2"), row("3")],
    new Set(["1"]),
    now,
    new Set(["1", "2"]),
  );
  expect(team.filter((c) => c.inAttesa).map((c) => c.user_id)).toEqual(["2"]);
  expect(team.filter((c) => c.inChiamata).map((c) => c.user_id)).toEqual(["1"]);
  expect(team.filter((c) => c.libero).map((c) => c.user_id)).toEqual(["3"]);
});
