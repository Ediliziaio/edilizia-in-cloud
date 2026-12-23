import { expect, it } from "vitest";
import { statoDocumentoFv } from "@/hooks/useFirmeFvRichieste";
import { faseAutomatica, situazioneCommerciale, statoDocumentoModulo } from "@/lib/preventivi/faseCommerciale";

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

it("«Da consegnare» è pronto da inviare, non inviato: lo stesso in elenco, popup e preventivo", () => {
  const stato = statoDocumentoModulo("da_consegnare");
  expect(situazioneCommerciale(stato)).toEqual({ stato_unif: "in_corso", fase: "pronto" });
  expect(situazioneCommerciale(stato, "trattativa").fase).toBe("trattativa");
  expect(faseAutomatica(stato).nome).toBe("Pronto da inviare");
  expect(faseAutomatica(stato).superata("inviato")).toBe(false);
});
it("comanda il documento mandato al cliente, non la bozza mai inviata", () => {
  expect(statoDocumentoModulo("bozza", { status: "inviata", sent_at: "2026-12-01" })).toBe("inviata");
  expect(statoDocumentoModulo("consegnato", { status: "bozza", sent_at: null })).toBe("inviata");
  expect(statoDocumentoModulo("consegnato", { status: "bozza", sent_at: "2026-12-01" })).toBe("bozza");
  expect(statoDocumentoModulo("bozza")).toBe("bozza");
});
it("fotovoltaico: col PDF generato è pronto, inviato solo quando si chiede la firma", () => {
  expect(situazioneCommerciale(statoDocumentoModulo("emesso")).fase).toBe("pronto");
  expect(situazioneCommerciale(statoDocumentoModulo("emesso", { status: "inviata", sent_at: "2026-12-22" })).fase).toBe("inviato");
});
it("fotovoltaico: se non si può sapere della firma non si afferma né pronto né inviato", () => {
  const stato = statoDocumentoFv("emesso", null, true);
  expect(situazioneCommerciale(stato)).toEqual({ stato_unif: "in_corso", fase: undefined });
  expect(faseAutomatica(stato).nome).toBe("In corso");
  expect(situazioneCommerciale(statoDocumentoFv("emesso", null, false)).fase).toBe("pronto");
  expect(situazioneCommerciale(statoDocumentoFv("emesso", "2026-12-22", false)).fase).toBe("inviato");
  expect(statoDocumentoFv("bozza", null, true)).toBe("bozza");
});
