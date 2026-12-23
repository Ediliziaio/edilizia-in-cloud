import { it, expect } from "vitest";
import { apertaDa, nomiLettori, ricevutaDaLeggere } from "@/lib/fatturazione/letturaRicevuta";
it("mantiene la compatibilità con lo storico senza dedurre la lettura dalle note", () => {
  expect(ricevutaDaLeggere({ stato: "non_letta" })).toBe(true);
  expect(ricevutaDaLeggere({ stato: "letta" })).toBe(false);
  expect(ricevutaDaLeggere({ stato: "contabilizzata" })).toBe(false);
});
it("la scelta manuale è indipendente dallo stato contabile", () => {
  expect(ricevutaDaLeggere({ stato: "contabilizzata", da_leggere: true })).toBe(
    true,
  );
  expect(ricevutaDaLeggere({ stato: "rifiutata", da_leggere: true })).toBe(
    true,
  );
  expect(ricevutaDaLeggere({ stato: "non_letta", da_leggere: false })).toBe(
    false,
  );
});

it("«Non aperte da me» guarda la persona: letta da un collega non vuol dire letta da me", () => {
  const lettori = [{ id: "a", nome: "Daniela Prova", il: "2026-12-14" }, { id: "b", nome: null, il: "2026-12-15" }];
  expect(nomiLettori(lettori)).toBe("Daniela");
  expect(apertaDa(lettori, "a")).toBe(true);
  expect(apertaDa(lettori, "c")).toBe(false);
  expect(apertaDa(undefined, "a")).toBe(false);
  expect(apertaDa(lettori, null)).toBe(false);
});
