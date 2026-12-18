import { describe, expect, it } from "vitest";
import type { ClienteAgenzia } from "@/lib/agenzia/riepilogo";
import { REGOLE } from "@/lib/agenzia/regole";
import { SOGLIE, segnalazioniCliente } from "@/lib/agenzia/segnalazioni";
import { tipoProblema, titoloSeguito } from "@/lib/agenzia/seguito";

const cliente = (p: Partial<ClienteAgenzia> = {}): ClienteAgenzia => ({
  company_id: "c1", nome: "Serramenti Nord", logo_url: null, citta: null, propria: false, livello: "completo",
  lead: 40, lead_prec: 40, lead_meta: 40, lead_google: 0, lead_sito: 0, lead_altri: 0, opportunita: 10, lavorate: 10, ferme: 0, ore_primo_contatto: 2,
  appuntamenti: 8, vendite: 2, vendite_prec: 2, valore_vendite: 20000, valore_vendite_prec: 20000, trattative_aperte: 4,
  spesa_meta: 1000, spesa_google: 0, spesa_altro: 0, giorni_senza_lead: 0, meta_stato: "connected", lead_giorni: [], ...p,
});

// Un cliente per ogni regola di «Da verificare oggi»: se nasce una segnalazione nuova senza regola scritta, il test lo dice.
const casi = [
  cliente({ meta_stato: "expired" }), cliente({ lead: 0, lead_prec: 20 }), cliente({ ferme: 8 }), cliente({ ore_primo_contatto: 40 }),
  cliente({ lead: 10, lead_prec: 40 }), cliente({ giorni_senza_lead: 12 }),
];

describe("regole e soglie scritte", () => {
  it("ogni segnalazione ha la sua regola, e l'attività che nasce è quella scritta", () => {
    const tipi = new Set(casi.flatMap((c) => segnalazioniCliente(c)).map(tipoProblema));
    expect([...tipi].sort()).toEqual(["calo-lead", "fermo", "lenti", "meta", "senza-risposta", "spesa-senza-lead"]);
    for (const t of tipi) {
      const r = REGOLE.find((x) => x.id === t);
      expect(r, t).toBeDefined();
      expect(r?.attivita).toBe(titoloSeguito({ id: `c1:${t}`, titolo: "" }));
    }
  });

  it("le soglie nel testo sono quelle del calcolo", () => {
    const testo = (id: string) => { const r = REGOLE.find((x) => x.id === id); return `${r?.quando} ${r?.perche} ${r?.urgente}`; };
    expect(testo("lenti")).toContain(`${SOGLIE.orePrimoContatto} ore`);
    expect(testo("calo-lead")).toContain(`${Math.round(SOGLIE.calo * 100)}%`);
    expect(testo("senza-risposta")).toContain(`Da ${SOGLIE.senzaRispostaGrave} lead`);
    expect(testo("fermo")).toContain(`${SOGLIE.giorniSenzaLead} o più giorni`);
  });

  it("ogni regola ha quando e perché, e id unici", () => {
    expect(new Set(REGOLE.map((r) => r.id)).size).toBe(REGOLE.length);
    for (const r of REGOLE) { expect(r.quando.length).toBeGreaterThan(10); expect(r.perche.length).toBeGreaterThan(10); }
  });
});
