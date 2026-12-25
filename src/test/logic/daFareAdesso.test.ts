import { describe, expect, it } from "vitest";
import { daFareAdesso } from "@/lib/regia/daFareAdesso";

const t = (testo: string, valori?: Record<string, string | number>) => testo.replace(/\{(\w+)\}/g, (_, k) => String(valori?.[k] ?? ""));
const niente = { approvazioni: 0, consegneInRitardo: 0, fornitori: "", cantieriInRitardo: 0, documenti: 0, assistenze: 0 };

describe("«Da fare adesso» dell'Operativo", () => {
  it("in ordine di quanto fermano il lavoro, ognuna con la pagina dove si rimedia", () => {
    const righe = daFareAdesso({ approvazioni: 2, consegneInRitardo: 1, fornitori: "Rossi (dal 12 dic)", cantieriInRitardo: 3, documenti: 1, assistenze: 4 }, t);
    expect(righe.map((r) => [r.id, r.gravita, r.titolo, r.url])).toEqual([
      ["approvare", "urgente", "2 da approvare dal cantiere", "/azienda/attivita"],
      ["merce", "urgente", "1 ordine fornitore in ritardo", "/azienda/ordini-acquisto"],
      ["ritardo", "attenzione", "3 cantieri oltre la fine lavori", "/azienda/ordini"],
      ["documenti", "attenzione", "1 documento dalle email da confermare", "/azienda/email/documenti"],
      ["ticket", "attenzione", "4 richieste di assistenza aperte", "/azienda/assistenza"],
    ]);
    expect(righe[1].dettaglio).toBe("Rossi (dal 12 dic)");
  });

  it("uno zero non è una cosa da fare, e nemmeno un dato non letto", () => {
    expect(daFareAdesso(niente, t)).toEqual([]);
    expect(daFareAdesso({ ...niente, approvazioni: null, consegneInRitardo: null, cantieriInRitardo: null, documenti: null, assistenze: null }, t)).toEqual([]);
  });
});
