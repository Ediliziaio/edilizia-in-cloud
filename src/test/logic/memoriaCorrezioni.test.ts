import { describe, expect, it } from "vitest";
import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import { applicaCorrezione, correzioniDaRicordare, proposteCorrezioni, type RegolaCorrezione } from "@/lib/ddt/memoriaCorrezioni";

const riga = (extra = {}): DDTRigaNuova => ({ posizione: 1, codice_articolo: "B0X", descrizione: "Cemento", unita_misura: "SAC",
  quantita: 2.5, prezzo_unitario: 7, importo: 17.5, iva_percentuale: 22, order_item_id: null, origine: "ai", testo_grezzo: null, note: null,
  ai_originale: { codice_articolo: "B0X", descrizione: "Cemento", unita_misura: "SAC", quantita: 25, prezzo_unitario: 70 }, ...extra });
const regola = (extra = {}): RegolaCorrezione => ({ id: "regola", company_id: "a", supplier_id: "s", campo: "codice_articolo", originale: "B0X", corretto: "BOX", chiave: "b0x", ...extra });

describe("memoria delle correzioni confermate", () => {
  it("estrae soltanto tre campi testuali e non ricorda quantità, prezzi o dati fiscali", () => {
    expect(correzioniDaRicordare([riga({ codice_articolo: "BOX", quantita: 2, prezzo_unitario: 5,
      ai_originale: { codice_articolo: "B0X", descrizione: "Cemento", unita_misura: "SAC", quantita: 999, prezzo_unitario: 777, partita_iva: "IT123" } })]))
      .toEqual([{ campo: "codice_articolo", originale: "B0X", corretto: "BOX", chiave: "codice_articolo:b0x" }]);
  });
  it("scarta mappature ambigue e righe senza provenienza AI", () => {
    expect(correzioniDaRicordare([riga({ codice_articolo: "BOX" }), riga({ codice_articolo: "BOXX" }), riga({ ai_originale: null, descrizione: "Altro" })])).toEqual([]);
  });
  it("propone solo nel tenant e fornitore correnti, senza modificare le righe", () => {
    const righe = [riga()]; const copia = structuredClone(righe);
    expect(proposteCorrezioni(righe, [regola()], "a", "s")).toHaveLength(1);
    expect(proposteCorrezioni(righe, [regola()], "b", "s")).toEqual([]);
    expect(proposteCorrezioni(righe, [regola()], "a", "altro")).toEqual([]);
    expect(righe).toEqual(copia);
  });
  it("non sovrascrive una scelta umana e scarta regole con destinazioni diverse", () => {
    expect(proposteCorrezioni([riga({ codice_articolo: "SCELTO" })], [regola()], "a", "s")).toEqual([]);
    expect(proposteCorrezioni([riga()], [regola(), regola({ id: "2", corretto: "ALTRO" })], "a", "s")).toEqual([]);
  });
  it("applica esplicitamente un solo campo e conserva numeri e originale immutato", () => {
    const righe = [riga(), riga({ posizione: 2 })];
    const proposta = proposteCorrezioni(righe, [regola()], "a", "s")[0];
    const risultato = applicaCorrezione(righe, proposta, "a", "s");
    expect(risultato[0]).toEqual({ ...righe[0], codice_articolo: "BOX" });
    expect(risultato[1]).toBe(righe[1]);
    expect(righe[0].codice_articolo).toBe("B0X");
    expect(applicaCorrezione([riga({ codice_articolo: "SCELTO" })], proposta, "a", "s")[0].codice_articolo).toBe("SCELTO");
    expect(applicaCorrezione(righe, proposta, "a", "altro")).toBe(righe);
  });
  it("non propone campi fuori allowlist nemmeno in regole manipolate", () => {
    expect(proposteCorrezioni([riga()], [regola({ campo: "quantita", originale: "25", corretto: "1000" })], "a", "s")).toEqual([]);
  });
});
