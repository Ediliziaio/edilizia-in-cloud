import { expect, it } from "vitest";
import { situazioneCommerciale } from "@/lib/preventivi/faseCommerciale";

it("mantiene la bozza finché non viene registrata una fase", () => {
  expect(situazioneCommerciale("bozza","automatico")).toEqual({ stato_unif:"bozza" });
  for (const fase of ["pronto","inviato","attesa","trattativa"] as const)
    expect(situazioneCommerciale("bozza",fase)).toEqual({ stato_unif:"in_corso",fase });
});
it("l'invio supera pronto e conserva la trattativa", () => {
  expect(situazioneCommerciale("inviata","pronto").fase).toBe("inviato");
  expect(situazioneCommerciale("inviata","trattativa").fase).toBe("trattativa");
});
it.each(["accettata","convertita","rifiutata","scaduta","signed","expired"])("prevale l'esito %s", status => {
  expect(situazioneCommerciale(status,"trattativa")).toEqual(situazioneCommerciale(status));
});
