import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import { capacityPlan, sostituti } from "@/lib/attivita/capacity";
import { rischiPiano } from "@/lib/attivita/rischi";
import { lavoroSquadra } from "@/lib/attivita/squadra";
import {
  conservaFoto,
  fotoDaInviare,
  proveLocali,
  rimuoviProva,
} from "@/lib/attivita/proveLocali";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";

const riga = (id: string, data = "2026-12-01") =>
  ({
    id,
    planned_start: data,
    due_date: data,
    assigned_to: "a",
    order_id: "c",
    estimated_hours: 4,
    status: "aperta",
  }) as DashboardTask;
const persona = (id: string, residue: number) => ({
  id,
  nome: id,
  residue,
  cantieri: new Set<string>(),
  competenze: new Set<string>(),
});
it.each([
  [0, 0],
  [4, 1],
  [8, 2],
])("non promette più di %i ore", (ore, n) => {
  expect(
    sostituti([riga("1"), riga("2")], [persona("b", ore)], ""),
  ).toHaveLength(n);
});
it("preferisce la commessa ma rispetta la competenza scelta", () => {
  const b = persona("b", 4),
    c = persona("c", 8);
  b.cantieri.add("c");
  c.competenze.add("posa");
  expect(sostituti([riga("1")], [b, c], "")[0].candidato.id).toBe("b");
  expect(sostituti([riga("1")], [b, c], "posa")[0].candidato.id).toBe("c");
  expect(sostituti([riga("1")], [b, c], "gru")).toHaveLength(0);
});
it("esclude chi ha lavoro senza scadenza", () => {
  const gruppi = lavoroSquadra(
    [riga("1"), { ...riga("2"), assigned_to: "b", due_date: null }],
    [],
    "2026-12-01",
  );
  expect(
    capacityPlan(gruppi, { a: "0", b: "4" }, "2026-12-07").proposals,
  ).toHaveLength(0);
});
it("propaga il ritardo fino al primo margine libero e segnala i cicli", () => {
  const rows = [riga("a"), riga("b", "2026-12-02"), riga("c", "2026-12-07")];
  const piano = rischiPiano(
    rows,
    [
      ["a", "b"],
      ["b", "c"],
    ],
    "2026-12-03",
  );
  expect(piano?.map((x) => [x.row.id, x.giorni])).toEqual([
    ["a", 2],
    ["b", 2],
  ]);
  expect(
    rischiPiano(
      rows,
      [
        ["a", "b"],
        ["b", "a"],
      ],
      "2026-12-03",
    ),
  ).toBeNull();
});
it("isola le prove per azienda, persona e attività e rimuove la copia locale", async () => {
  await conservaFoto("a/u/1", new File(["foto"], "a.jpg"));
  for (const id of ["b/u/1", "a/v/1", "a/u/2"])
    expect(await proveLocali(id)).toHaveLength(0);
  const copie = await proveLocali("a/u/1");
  expect(copie).toHaveLength(1);
  expect(await fotoDaInviare(copie[0].id,"b/u/1")).toBeNull();
  expect((await fotoDaInviare(copie[0].id,"a/u/1"))?.size).toBe(4);
  await rimuoviProva(copie[0].id);
  expect(await proveLocali("a/u/1")).toHaveLength(0);
});
