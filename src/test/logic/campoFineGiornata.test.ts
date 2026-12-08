import { describe, expect, it } from "vitest";
import { chiaveMaterialeFineGiornata, passiFineGiornata } from "@/lib/campo/fineGiornata";
const base = { giorno: "2026-12-03", rapportiniInviati: new Set(["o1", "o2"]), timbra: false, dentro: false, haTimbratoOggi: false };
const cantieri = [{ order_id: "o1", codice: "C-1", capo: true }, { order_id: "o2", codice: "C-2", capo: true }];
describe("Fine giornata: materiali per ogni commessa", () => {
  it("due cantieri hanno due risposte indipendenti e link alla richiesta nativa", () => {
    const passi = passiFineGiornata({ ...base, cantieri, materialiDichiarati: new Set(["o1"]) });
    const materiali = passi.filter(p => p.tipo === "materiale");
    expect(materiali.map(p => [p.orderId, p.fatto])).toEqual([["o1", true], ["o2", false]]);
    expect(materiali[1].link).toBe("/campo/ticket/nuovo/o2?tipo=materiale");
    expect(materiali[1].statoMateriale).toBe("non_risposto");
    expect(materiali[0].statoMateriale).toBe("nessuna_necessita_dichiarata");
    expect(passi.filter(p => !p.fatto)).toHaveLength(1);
  });
  it("la chiave non riusa risposte tra aziende, responsabili, giorni o commesse", () => {
    const scope = { companyId: "A", userId: "u1", giorno: base.giorno, orderId: "o1" };
    for (const field of ["companyId", "userId", "giorno", "orderId"] as const)
      expect(chiaveMaterialeFineGiornata({ ...scope, [field]: "altro" })).not.toBe(chiaveMaterialeFineGiornata(scope));
  });
  it("l'uscita resta un'azione separata anche con materiali non risposti", () => {
    const passi = passiFineGiornata({ ...base, cantieri, timbra: true, dentro: true });
    expect(passi.find(p => p.chiave === "uscita")).toMatchObject({ fatto: false, link: "/campo/timbratura" });
    expect(passi.filter(p => p.tipo === "materiale" && !p.fatto)).toHaveLength(2);
  });
});
