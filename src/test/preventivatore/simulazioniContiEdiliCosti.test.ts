import { describe, expect, it } from "vitest";
import {
  analisiVuota, analizzaPreventivo, budgetAnalisi, costoCompletoVoce, quoteCostiComuni,
  risorsaVuota, soldi, type AnalisiCosti, type RisorsaCosto, type VoceAnalisi,
} from "@/lib/preventivi/analisiCosti";

const voce = (id: string, descrizione: string, quantita: number | null, vendita: number | null,
  extra: Partial<VoceAnalisi> = {}): VoceAnalisi => ({
  id, descrizione, quantita, vendita, fase: "Lavori", unita: "mq", prezzo: null,
  costoUnitario: null, inclusa: true, ...extra,
});
const risorsa = (tipo: RisorsaCosto["tipo"], nome: string, prezzo: string,
  extra: Partial<RisorsaCosto> = {}): RisorsaCosto => ({ ...risorsaVuota(tipo), nome, prezzo, ...extra });
type Scenario = {
  nome: string; voce: VoceAnalisi; risorse?: RisorsaCosto[]; generali?: RisorsaCosto[];
  costo: number; margine: number | null; incompleto?: boolean;
};

// Importi di controllo calcolati a mano, in euro; il risultato applicativo è in centesimi.
const scenari: Scenario[] = [
  {
    nome: "posa pavimento 24 mq: collante 336 + posa 336 = 672; ricavo 1200",
    voce: voce("posa", "Posa pavimento", 24, 1200),
    risorse: [risorsa("materiale", "Collante", "3,50", { quantita: "4", base: "unitaria" }),
      risorsa("manodopera", "Posatore", "28", { quantita: "12" })],
    costo: 672, margine: 528,
  },
  {
    nome: "cappotto 88,8 mq: materiale con sfrido 1416,36 + posa 1332 + ponteggio 550",
    voce: voce("cappotto", "Cappotto EPS", 88.8, 5328),
    risorse: [risorsa("materiale", "Pannelli e accessori", "14,50", { fattore: "1,10", base: "unitaria" }),
      risorsa("manodopera", "Posatori", "30", { quantita: "44,4" }), risorsa("nolo", "Ponteggio", "550")],
    costo: 3298.36, margine: 2029.64,
  },
  {
    nome: "tetto 80 mq: diretti 4501 + spese generali 450,10",
    voce: voce("tetto", "Rifacimento copertura", 80, 6800),
    risorse: [risorsa("materiale", "Manto copertura", "32", { base: "unitaria" }),
      risorsa("manodopera", "Copritetto", "32", { quantita: "48" }),
      risorsa("nolo", "Piattaforma", "75", { quantita: "3" }), risorsa("logistica", "Trasporto", "180")],
    generali: [risorsa("spese", "Spese generali", "10", { base: "percentuale" })],
    costo: 4951.1, margine: 1848.9,
  },
  {
    nome: "quattro infissi: fornitura 1200 + posa 300 + trasporto 120",
    voce: voce("infissi", "Fornitura e posa infissi PVC", 4, 2500, { unita: "pz" }),
    risorse: [risorsa("materiale", "Infissi", "300", { base: "unitaria" }),
      risorsa("manodopera", "Squadra posa", "30", { quantita: "5", fattore: "2" }), risorsa("logistica", "Consegna", "120")],
    costo: 1620, margine: 880,
  },
  {
    nome: "impianto a corpo con superficie informativa 85 mq: costo fisso 650, non 55250",
    voce: voce("impianto", "Impianto elettrico a corpo", 85, 950, { costoUnitario: 650, basePrezzo: "corpo" }),
    costo: 650, margine: 300,
  },
  {
    nome: "scavo 3,84 mc: operazioni 76,80 + escavatore 180 + conferimento 54",
    voce: voce("scavo", "Scavo fondazione", 3.84, 576, { unita: "mc" }),
    risorse: [risorsa("manodopera", "Scavo", "20", { base: "unitaria" }),
      risorsa("nolo", "Miniescavatore", "180"), risorsa("logistica", "Conferimento", "90", { quantita: "0,6" })],
    costo: 310.8, margine: 265.2,
  },
  {
    nome: "squadra due operai per tre giorni di 7,5 ore a 28 euro: 1260",
    voce: voce("manodopera", "Assistenza muraria", 1, 1800, { unita: "a corpo", basePrezzo: "corpo" }),
    risorse: [risorsa("manodopera", "Muratori", "28", { quantita: "7,5", fattore: "6" })],
    costo: 1260, margine: 540,
  },
  {
    nome: "impermeabilizzazione: 1000 diretti + 10% spese + 5% imprevisti sulla stessa base",
    voce: voce("guaina", "Impermeabilizzazione terrazza", 20, 1500),
    risorse: [risorsa("subappalto", "Impresa impermeabilizzazione", "1000")],
    generali: [risorsa("spese", "Spese generali", "10", { base: "percentuale" }),
      risorsa("imprevisti", "Riserva", "5", { base: "percentuale" })],
    costo: 1150, margine: 350,
  },
  {
    nome: "tinteggiatura scontata: ricavo netto 900, lordo 1000, costo 600",
    voce: voce("pittura", "Tinteggiatura interna", 100, 900, { venditaLorda: 1000, costoUnitario: 6 }),
    costo: 600, margine: 300,
  },
  {
    nome: "riparazione omaggio: ricavo zero esplicito, costo 120, perdita reale 120",
    voce: voce("omaggio", "Riparazione omaggio", 1, 0, { costoUnitario: 120 }),
    costo: 120, margine: -120,
  },
  {
    nome: "cartongesso con quantità di posa da completare: noto 100, margine non disponibile",
    voce: voce("cartongesso", "Parete cartongesso", 10, 500),
    risorse: [risorsa("materiale", "Lastre", "10", { base: "unitaria" }),
      risorsa("manodopera", "Posatore", "30", { quantita: "" })],
    costo: 100, margine: null, incompleto: true,
  },
  {
    nome: "materiale al mezzo centesimo: 1,005 arrotondato a 1,01, ricavo 2",
    voce: voce("minuteria", "Fissaggio accessorio", 1, 2),
    risorse: [risorsa("materiale", "Fissaggio", "1,005")],
    costo: 1.01, margine: 0.99,
  },
  {
    nome: "prezzo vendita assente: costo 60 certo, nessun margine fittizio di meno 60",
    voce: voce("intonaco", "Ripresa intonaco", 3, null, { costoUnitario: 20 }),
    costo: 60, margine: null, incompleto: true,
  },
];

describe("Conti indipendenti di lavori edili inventati", () => {
  it.each(scenari)("$nome", scenario => {
    const analisi: AnalisiCosti = {
      ...analisiVuota(), voci: scenario.risorse ? { [scenario.voce.id]: scenario.risorse } : {},
      generali: scenario.generali ?? [],
    };
    const risultato = analizzaPreventivo(analisi, [scenario.voce], scenario.voce.vendita ?? 0);
    expect(soldi(risultato.costo)).toBe(scenario.costo);
    expect(risultato.margine === null ? null : soldi(risultato.margine)).toBe(scenario.margine);
    expect(risultato.incompleto).toBe(scenario.incompleto ?? false);
    if (risultato.costiIncompleti) expect(budgetAnalisi(risultato)).toEqual({});
  });

  it("ripartisce 45 di nolo e 90 di costi comuni senza duplicarli né includere un'alternativa", () => {
    const voci = [voce("demolizione", "Demolizione", 10, 300, { costoUnitario: 10 }),
      voce("posa", "Posa nuova pavimentazione", 10, 600, { costoUnitario: 20 }),
      voce("alternativa", "Pavimento alternativo escluso", 10, 9000, { costoUnitario: 600, inclusa: false })];
    const analisi = analisiVuota();
    analisi.fasi.Lavori = [risorsa("nolo", "Attrezzatura condivisa", "45")];
    analisi.generali = [risorsa("logistica", "Trasporto condiviso", "90")];
    const risultato = analizzaPreventivo(analisi, voci, 900);
    const quote = quoteCostiComuni(risultato);
    expect(soldi(risultato.costo)).toBe(435);
    expect(soldi(risultato.margine!)).toBe(465);
    expect(quote.get("demolizione")).toEqual({ fase: 1500, preventivo: 3000, parziale: false });
    expect(quote.get("posa")).toEqual({ fase: 3000, preventivo: 6000, parziale: false });
    expect(quote.has("alternativa")).toBe(false);
    expect(risultato.righe.slice(0, 2).map(r => soldi(costoCompletoVoce(r, quote.get(r.voce.id))!))).toEqual([145, 290]);
    expect(budgetAnalisi(risultato)).toEqual({ demolizione: 14.5, posa: 29 });
  });

  it("conserva margine percentuale sul ricavo netto e ricarico sul costo", () => {
    const risultato = analizzaPreventivo(analisiVuota(), [voce("pittura", "Tinteggiatura scontata", 100, 900, { costoUnitario: 6 })], 900);
    expect(risultato.percentuale).toBeCloseTo(33.3333333333, 8);
    expect(risultato.ricarico).toBe(50);
  });
});
