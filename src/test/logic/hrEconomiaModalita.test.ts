import { describe, expect, it } from "vitest";
import { campiCompensoSubappalto } from "@/components/subappaltatori/LavoriMisureSubDialog";
import { leggiSpostamentoSpesa } from "@/lib/campo/spese";
import { importoVociSub, quantitaSub } from "@/lib/subappaltatori/lavoriMisure";

describe("Compenso a giornata del subappaltatore", () => {
  it("riusa le misure e moltiplica giornate per prezzo unitario", () => {
    const { quantita, ...misura } = campiCompensoSubappalto("giornata", "2.5");
    expect(misura).toEqual({ base: "misura", unita: "giornata" });
    expect(quantitaSub(Number(quantita), misura)).toBe("2,5 giornata");
    expect(importoVociSub([{ id: "voce", fase_id: "fase", descrizione: "Posa", ...misura, quantita: Number(quantita), prezzo: 160 }])).toBe(400);
  });
  it("mantiene ora, misura e corpo sulle basi già accettate", () => {
    expect(campiCompensoSubappalto("ore", "4")).toEqual({ base: "ore", unita: "h", quantita: "4" });
    expect(campiCompensoSubappalto("misura", "4")).toEqual({ base: "misura", unita: "mq", quantita: "4" });
    expect(campiCompensoSubappalto("corpo", "4")).toEqual({ base: "corpo", unita: "quota", quantita: "1" });
  });
});

describe("Dati dello spostamento su una spesa", () => {
  it("consente entrambi i campi facoltativi e legge i decimali italiani", () => {
    expect(leggiSpostamentoSpesa("", "")).toEqual({ minuti_spostamento: null, km_spostamento: null });
    expect(leggiSpostamentoSpesa("50", "36,5")).toEqual({ minuti_spostamento: 50, km_spostamento: 36.5 });
  });
  it.each([["1441", ""], ["1.5", "10"], ["-5", "10"], ["10", "0,05"], ["10", "-3"]])(
    "rifiuta durata o distanza fuori formato [%s / %s]", (minuti, km) => {
      expect(leggiSpostamentoSpesa(minuti, km)).toBeNull();
    },
  );
});
