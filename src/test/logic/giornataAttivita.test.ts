import { it, expect } from "vitest";
import { oreTesto, orePreviste, oraRoma } from "@/lib/attivita/giornata";
import { campoDayWindow, summarizeCampoTime } from "@/lib/campo/timeSummary";
const profile = {
  orario_tipo: "standard",
  ore_giornaliere: 8,
  giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven"],
};
it("usa il piano HR, anche con festività a zero ore", () => {
  expect(orePreviste("2026-12-11", profile, 4)).toBe(4);
  expect(orePreviste("2026-12-11", profile, 0)).toBe(0);
  expect(orePreviste("2026-12-13", profile, 8)).toBe(8);
});
it("distingue riposo, giorno lavorativo e turno sconosciuto", () => {
  expect(orePreviste("2026-12-11", profile)).toBe(8);
  expect(orePreviste("2026-12-13", profile)).toBe(0);
  expect(
    orePreviste("2026-12-11", { ...profile, orario_tipo: "turni" }),
  ).toBeNull();
  expect(
    orePreviste("2026-12-11", { ...profile, giorni_lavorativi: [] }),
  ).toBeNull();
});
it("gestisce part time e orari italiani fra estate e inverno", () => {
  expect(oreTesto(7.5)).toBe("7 h 30 min");
  expect(oreTesto(null)).toBe("—");
  expect(oraRoma("2026-06-02T22:15:00Z")).toBe("00:15");
  expect(oraRoma("2026-12-02T22:15:00Z")).toBe("23:15");
});
it("esclude la pausa e segnala le giornate senza uscita", () => {
  const stamps = ["entrata", "pausa_inizio", "pausa_fine", "uscita"].map(
    (tipo, i) => ({
      tipo,
      timestamp_evento:
        "2026-12-11T" + ["08", "12", "13", "17"][i] + ":00:00+01:00",
      order_id: null as string | null,
    }),
  );
  const options = {
    ...campoDayWindow("2026-12-11"),
    now: new Date("2026-12-13T10:00:00Z"),
  };
  expect(summarizeCampoTime(stamps, options).workMinutes).toBe(480);
  expect(
    summarizeCampoTime(stamps.slice(0, 3), options).issues.length,
  ).toBeGreaterThan(0);
});
