// @vitest-environment node
import { expect, it } from "vitest";
import { appuntiConChiamate } from "@/components/opportunities/appuntiChiamate";
import { firmaNota } from "@/lib/marketing/autoreNota";

it("mantiene ora e autore, distingue tentativi ripetuti e integra l'appunto automatico una sola volta", () => {
  const chiamata = {
    id: "a", started_at: "2026-12-23T09:15:00Z", user_id: "u", profiles: { first_name: "Anna", last_name: "Rossi" },
    notes: null as string | null, commercial_opportunity_id: "o", outcome: "no_answer",
  };
  const automatico = { id: "a", created_at: "2026-12-23T10:00:00Z", automatica: true, content: "Chiamata · Non risposto" };
  const esiti = { no_answer: "Non ha risposto" };
  const righe = appuntiConChiamate([automatico], [
    chiamata, { ...chiamata, id: "b", started_at: "2026-12-23T09:20:00Z", notes: "Riprovare domani" },
  ], esiti, new Map());
  expect(righe.map(r => r.content)).toEqual(["Non ha risposto\nRiprovare domani", "Non ha risposto"]);
  expect(righe[1]).toMatchObject({ created_at: chiamata.started_at, created_by: "u", opportunity_id: "o", profiles: chiamata.profiles });
  expect(firmaNota(righe[1].created_at, chiamata.profiles)).toMatch(/23\/12\/2026, \d\d:15 · Anna Rossi/);
  expect(appuntiConChiamate([automatico], [], esiti, new Map())).toEqual([automatico]);
});
