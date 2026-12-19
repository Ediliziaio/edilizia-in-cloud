import { expect, it } from "vitest";
import { bloccaContestoBozza, verificaCollegamentoPaghe } from "@/lib/personale/bozzaPaghe";

const vuota = { lordo: "", contributi_dipendente: "", contributi_datore: "", ritenute_irpef: "", note: "" };
it.each(Object.keys(vuota))("impedisce il cambio di persona e periodo con %s valorizzato", campo => {
  expect(bloccaContestoBozza({ ...vuota, [campo]: "0" })).toBe(true);
  expect(bloccaContestoBozza(vuota)).toBe(false);
});
it.each([null, undefined, "", "altro"])("rifiuta il collegamento cambiato in %s", attuale => {
  expect(() => verificaCollegamentoPaghe("dipendente", attuale)).toThrow(/Collegamento/);
  expect(verificaCollegamentoPaghe("dipendente", "dipendente")).toBe("dipendente");
});

it("individua i soli profili attivi privi di data senza inventare una decorrenza", async () => {
  const { mancaDataAssunzione } = await import("@/lib/personale/hrAnagraficheControllo");
  expect(mancaDataAssunzione({ attivo: true, data_assunzione: null })).toBe(true);
  expect(mancaDataAssunzione({ attivo: false, data_assunzione: null })).toBe(false);
  expect(mancaDataAssunzione({ attivo: true, data_assunzione: "2026-01-01" })).toBe(false);
});
