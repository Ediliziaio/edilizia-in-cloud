import { expect, it } from "vitest";
import { ricontrolli, type CorrezioneRapportino } from "./ricontrollo";

const riga = { id: "r", stato: "approvato", approvato_da: "ugo", approvato_at: "2026-12-10T10:00:00Z" };
const c = (o: Partial<CorrezioneRapportino>): CorrezioneRapportino => ({ rapportino_id: "r", fatta_da: "mara", fatta_da_nome: "Mara", fatta_il: "2026-12-11T10:00:00Z", dopo: { ore_lavorate: 6 }, ...o });

it("solo ciò che un altro ha cambiato nella sostanza dopo l'approvazione", () => {
  expect(ricontrolli([riga], [c({})]).get("r")).toEqual({ da: "Mara", il: "2026-12-11T10:00:00Z" });
  expect(ricontrolli([riga], [c({ fatta_il: "2026-12-09T10:00:00Z" })]).size, "prima dell'approvazione").toBe(0);
  expect(ricontrolli([riga], [c({ fatta_da: "ugo" })]).size, "l'ha corretto chi l'aveva approvato").toBe(0);
  expect(ricontrolli([riga], [c({ dopo: { note: "x", foto_urls: [] } })]).size, "note e foto").toBe(0);
  expect(ricontrolli([{ ...riga, stato: "inviato" }], [c({})]).size, "già da approvare").toBe(0);
});
it("tiene l'ultima, e finisce con la nuova verifica", () => {
  const due = [c({}), c({ fatta_il: "2026-12-12T10:00:00Z", fatta_da_nome: "Ivo" })];
  expect(ricontrolli([riga], due).get("r")?.da).toBe("Ivo");
  expect(ricontrolli([{ ...riga, approvato_da: "lia", approvato_at: "2026-12-13T10:00:00Z" }], due).size).toBe(0);
});
