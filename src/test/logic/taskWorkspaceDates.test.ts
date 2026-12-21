import { expect, it } from "vitest";
import { taskToday, matchesTask } from "@/lib/attivita/workspace";
it("usa il giorno di Roma vicino a mezzanotte in estate e inverno", () => {
  expect(taskToday(new Date("2026-06-30T22:15:00Z"))).toBe("2026-07-01");
  expect(taskToday(new Date("2026-12-31T23:15:00Z"))).toBe("2027-01-01");
  expect(taskToday(new Date("2026-12-31T22:15:00Z"))).toBe("2026-12-31");
});
it("cerca termini su campi diversi senza dipendere dagli accenti", () => {
  expect(matchesTask("ROSSI  umidita", "Umidità del vano", "Anna Rossi")).toBe(
    true,
  );
  expect(matchesTask("verdi umidita", "Umidità del vano", "Anna Rossi")).toBe(
    false,
  );
});
