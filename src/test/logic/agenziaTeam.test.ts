import { describe, expect, it } from "vitest";
import type { AttivitaAgenzia, PersonaAgenzia, SchedaCliente } from "@/lib/agenzia/lavoro";
import type { Segnalazione } from "@/lib/agenzia/segnalazioni";
import { caricoTeam } from "@/lib/agenzia/team";

const oggi = new Date(2026, 11, 18, 10);
const persone: PersonaAgenzia[] = [{ id: "g", nome: "Giulia", io: true, aziende: ["a", "b", "c"] }, { id: "m", nome: "Marco", io: false, aziende: ["a"] }];
const scheda = (company_id: string, referente_id: string | null): SchedaCliente => ({ company_id, azienda: company_id.toUpperCase(), obiettivo_mese: null, referente_id, referente: null, note: null, lead: null, costo_lead: null, budget: null, vendite: null });
const schede = [scheda("a", "g"), scheda("b", "g"), scheda("c", null)];
let n = 0;
const att = (x: Partial<AttivitaAgenzia>): AttivitaAgenzia => ({ id: `t${n++}`, company_id: "a", azienda: "A", titolo: "x", note: null, scadenza: null, ripete: "mai", assegnata_a: "g", persona: null, creata_il: "2026-12-01T00:00:00Z", fatta_il: null, ...x });
const attivita = [
  att({ scadenza: "2026-12-17" }), att({ scadenza: "2026-12-18" }), att({ scadenza: "2026-12-30" }),
  att({ fatta_il: "2026-12-15T10:00:00Z" }), att({ fatta_il: "2026-12-01T10:00:00Z" }),
  att({ assegnata_a: "m", scadenza: "2026-12-10" }), att({ assegnata_a: null, scadenza: "2026-12-01" }), att({ assegnata_a: null }),
];
const urg = (company_id: string, grave: boolean) => ({ id: `${company_id}:meta`, company_id, grave }) as Segnalazione;

describe("carico del team", () => {
  const t = caricoTeam(persone, schede, attivita, [urg("a", true), urg("b", false), urg("c", true)], oggi);

  it("per persona: clienti seguiti, aperte, in ritardo, per oggi, fatte in 7 giorni", () => {
    expect(t.righe[0]).toMatchObject({ nome: "Giulia", accessibili: 3, aperte: 3, ritardo: 1, oggi: 1, fatte7: 1, urgenze: 1 });
    expect(t.righe[0].seguiti.map((s) => s.company_id)).toEqual(["a", "b"]);
    expect(t.righe[1]).toMatchObject({ nome: "Marco", aperte: 1, ritardo: 1, oggi: 0, fatte7: 0, urgenze: 0 });
  });

  it("i buchi: clienti senza referente, con le loro urgenze, e attività di nessuno", () => {
    expect(t.senzaReferente).toEqual([{ company_id: "c", azienda: "C", urgenze: 1 }]);
    expect(t.nonAssegnate).toEqual({ aperte: 2, ritardo: 1, oggi: 0, fatte7: 0 });
  });
});
