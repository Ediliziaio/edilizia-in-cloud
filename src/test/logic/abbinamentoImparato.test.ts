import { describe, expect, it } from "vitest";
import { abbinaRigheFattura, equivalenzaImparata, type EquivalenzaFornitore, type RigaPrezzoDDT } from "@/lib/ddt/proponiPrezziFattura";
import type { RigaConfronto } from "../../../supabase/functions/_shared/confrontoFatture";
import { chiaveDiscordanza } from "@/hooks/useControlliBolle";

// 07/12/2026: la voce scritta in un modo in bolla e in un altro in fattura, abbinata a mano una
// volta, si abbina da sola le volte dopo, con le stesse guardie (unica, stessa unità).
const bolla: RigaPrezzoDDT = { id: "b1", descrizione: "Presa bipasso  Schuko bianca", codice_articolo: null, unita_misura: "pz", quantita: 16 };
const fattura: RigaConfronto[] = [
  { id: "f1", descrizione: "SIM · Presa Schuko", codice: null, um: "PZ", quantita: 16, prezzo: 9.5, importo: 152 },
  { id: "f2", descrizione: "Quadro elettrico 24 moduli", codice: null, um: "pz", quantita: 1, prezzo: 130, importo: 130 },
];
const eq: EquivalenzaFornitore = { fattura_descrizione: "sim · presa schuko", fattura_codice: "", documento_descrizione: "presa bipasso schuko bianca", documento_codice: "" };

describe("abbinamento imparato dal fornitore", () => {
  it("senza dizionario descrizioni diverse non si abbinano", () => {
    expect(abbinaRigheFattura([bolla], fattura)).toEqual({});
  });
  it("col dizionario si abbina (normalizzando maiuscole e spazi)", () => {
    expect(abbinaRigheFattura([bolla], fattura, [eq]).b1?.id).toBe("f1");
  });
  it("il dizionario non scavalca l'unità di misura", () => {
    expect(abbinaRigheFattura([{ ...bolla, unita_misura: "m" }], fattura, [eq])).toEqual({});
  });
  it("il codice basta da un lato", () => {
    const e = { ...eq, fattura_descrizione: "altro", fattura_codice: "abc1" };
    expect(equivalenzaImparata([e], { id: "x", descrizione: "presa bipasso schuko bianca", codice: null, um: "pz", quantita: 1, prezzo: null, importo: null },
      { id: "y", descrizione: "qualsiasi", codice: " ABC1 ", um: "pz", quantita: 1, prezzo: 1, importo: 1 })).toBe(true);
  });
  it("chiave della discordanza come fattura_identita", () => {
    expect(chiaveDiscordanza("  SIM ·  Presa\tSchuko ")).toBe("sim · presa schuko");
  });
});
