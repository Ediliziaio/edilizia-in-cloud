import { describe, expect, it } from "vitest";
import { uscitaPerDdt } from "@/lib/magazzino/usciteDdt";

// Difetto 92: con «Più tardi» la bolla creata dall'elenco tornava «Vendita».
const uscita = (destinatario_libero: object | null) => ({ id: "u1", numero: "U-1", destinatario_tipo: "libero", destinatario_libero, cliente_snapshot: null, righe: [] }) as never;

describe("uscita verso un fornitore", () => {
  it("resta un reso anche dall'elenco delle uscite", () => {
    expect(uscitaPerDdt(uscita({ ragione_sociale: "Fornitore", reso_fornitore: true })).reso_fornitore).toBe(true);
  });
  it("un destinatario scritto a mano non lo è", () => {
    expect(uscitaPerDdt(uscita({ ragione_sociale: "Mario" })).reso_fornitore).toBe(false);
  });
});
