import { righeCostoPersonale } from "@/lib/orders/laborEconomics";
/**
 * Il conto di costo decide la voce del conto economico della commessa (18/12/2026): il
 * collegamento fra i costi diretti, le scelte dell'azienda e le righe del conto.
 */
import { describe, expect, it } from "vitest";
import { contoEconomicoCommessa, type ConsuntivoCommessa } from "@/lib/orders/contoEconomicoCommessa";
import { direttiPerTipo, direttiPerVoce, type CostoRiga } from "@/hooks/useCostiDirettiPerTipo";
import { tabellaMancante } from "@/hooks/useVociCantiereAzienda";
import { mappaContoVoce, voceDaSalvare, vociDelCosto } from "@/lib/orders/vociCantierePerConto";

const O = "11111111-1111-4111-8111-111111111111";
const costo = (p: Partial<CostoRiga>): CostoRiga => ({
  id: "c", order_id: O, amount: 1000, allocations: null, purchase_order_id: null, order_external_team_id: null,
  category: null, ripartizione_categorie: [], conto_generale_id: null, suppliers: null, ...p,
});

const COSTI: CostoRiga[] = [
  costo({ id: "a", amount: 2000, category: "materiali_edili", suppliers: { tipo: null } }),
  costo({ id: "b", amount: 900, category: "trasporti_noleggi" }),
  costo({ id: "c", amount: 500, category: "Finestre Legno-Alluminio", suppliers: { tipo: "materiali" } }),
  costo({ id: "d", amount: 300, category: null, suppliers: { tipo: null } }),
  costo({ id: "e", amount: 1200, category: "materiali", ripartizione_categorie: [{ categoria: "materiali", importo: 1000 }, { categoria: "trasporti", importo: 200 }] }),
  costo({ id: "f", amount: 400, category: "utenze" }),
  costo({ id: "g", amount: 700, purchase_order_id: "p" }), // ODA: ha la sua voce, qui 0
  costo({ id: "h", amount: 1000, order_id: null, allocations: [{ order_id: O, pct: 25 }, { order_id: "altra", pct: 75 }], category: "professionisti" }),
];

const base = (p: Partial<ConsuntivoCommessa>): ConsuntivoCommessa => ({
  acquisti: 10000, magazzino: 0, manodopera: 5000, persone: 3000, provvigioni: 0, rimborsi: 0, errori: 0,
  diretti: 5550, direttiPerTipo: {}, ...p,
});
const conto = (k: ConsuntivoCommessa) => contoEconomicoCommessa({ ricavi: 50000, avanzamentoPct: 40, consuntivo: k, previsto: null, struttura: { mensile: null, mesiPrevisti: null, mesiMaturati: null } });
const per = (c: ReturnType<typeof conto>) => Object.fromEntries(c.righe.map((r) => [r.key, r.consuntivo]));

describe("conto di costo → voce del conto economico della commessa", () => {
  it("senza scelte dell'azienda il totale dei costi è identico a quello per tipo di fornitore", () => {
    const perTipo = direttiPerTipo(COSTI, O);
    const perVoce = direttiPerVoce(COSTI, O, new Map());
    const somma = (r: Record<string, number | undefined>) => Math.round(Object.values(r).reduce<number>((s, v) => s + (v ?? 0), 0) * 100) / 100;
    expect(somma(perVoce)).toBe(somma(perTipo));
    const prima = conto(base({ direttiPerTipo: perTipo }));
    const dopo = conto(base({ direttiPerTipo: perTipo, direttiPerVoce: perVoce }));
    expect(dopo.costiConsuntivo).toBe(prima.costiConsuntivo);
    expect(dopo.margineMaturato).toBe(prima.margineMaturato);
    // Anche con un residuo che la lettura non trova (la vista conta 100 € in più): resta negli oneri di cantiere.
    const conResiduo = conto(base({ diretti: 5650, direttiPerTipo: perTipo, direttiPerVoce: perVoce }));
    expect(conResiduo.costiConsuntivo).toBe(conto(base({ diretti: 5650, direttiPerTipo: perTipo })).costiConsuntivo);
  });

  it("la voce la decide il conto, parte per parte; senza conto né tipo è «da classificare», una riga sua", () => {
    const perVoce = direttiPerVoce(COSTI, O, new Map());
    expect(perVoce).toEqual({
      materiali: 2000 + 500 + 1000, // materiali edili, Finestre (tipo materiali), la parte materiali della e
      noleggi: 900, cantiere: 200, struttura: 400, professionisti: 250, da_classificare: 300,
    });
    const righe = per(conto(base({ direttiPerVoce: perVoce })));
    expect(righe.da_classificare).toBe(300);
    expect(righe.struttura).toBe(400);
    // Gli oneri di cantiere non si mangiano più i costi senza conto.
    expect(righe.cantiere).toBe(200);
    expect(conto(base({ direttiPerVoce: perVoce })).righe.find((r) => r.key === "da_classificare")?.label).toBe("Costi da classificare");
  });

  it("la scelta dell'azienda vince sulla mappa di serie e sul tipo del fornitore", () => {
    const mappa = mappaContoVoce([
      { conto: "Finestre legno-alluminio", voce: "subappalti" },
      { conto: "TRASPORTI", voce: "noleggi" },
      { conto: "utenze", voce: "cantiere" },
      { conto: "qualcosa", voce: "inventata" }, // voce sconosciuta: ignorata
    ]);
    const perVoce = direttiPerVoce(COSTI, O, mappa);
    expect(perVoce).toMatchObject({ materiali: 3000, subappalti: 500, noleggi: 1100, cantiere: 400, da_classificare: 300 });
    expect(perVoce.struttura).toBeUndefined();
    const righe = per(conto(base({ direttiPerVoce: perVoce })));
    expect(righe.subappalti).toBe(5000 - 3000 + 500);
  });

  it("un costo di personale messo in «manodopera» va con le persone; una voce sconosciuta non si indovina", () => {
    const c = conto(base({ diretti: 600, direttiPerVoce: { manodopera: 500, errori: 100 } as never }));
    const righe = per(c);
    expect(righe.manodopera).toBe(3500);
    expect(righe.da_classificare).toBe(100);
    expect(c.costiConsuntivo).toBe(conto(base({ diretti: 600 })).costiConsuntivo);
  });

  it("la colonna «Voce di cantiere»: una voce per costo, o la più pesante e le altre", () => {
    expect(vociDelCosto(COSTI[4]).map((v) => [v.voce, v.importo])).toEqual([["materiali", 1000], ["cantiere", 200]]);
    expect(vociDelCosto(COSTI[3])).toEqual([{ voce: "da_classificare", importo: 300, origine: "nessuna" }]);
  });

  it("senza la tabella (migrazione non applicata) è «nessuna scelta», non un errore", () => {
    expect(tabellaMancante({ code: "PGRST205", message: "Could not find the table 'public.conti_costo_voce_cantiere' in the schema cache" })).toBe(true);
    expect(tabellaMancante({ code: "42P01" })).toBe(true);
    expect(tabellaMancante({ status: 404 })).toBe(true);
    expect(tabellaMancante({ code: "42501", message: "permission denied" })).toBe(false);
    expect(tabellaMancante(null)).toBe(false);
  });

  it("si salva solo una scelta diversa dalla proposta di serie", () => {
    expect(voceDaSalvare("Materiali edili", "materiali")).toBeNull(); // è già la proposta
    expect(voceDaSalvare("Materiali edili", "")).toBeNull();
    expect(voceDaSalvare("Materiali edili", "noleggi")).toBe("noleggi");
    expect(voceDaSalvare("Conto nuovo", "struttura")).toBe("struttura");
    expect(voceDaSalvare("Conto nuovo", "varie")).toBeNull();
  });

});

it("distingue il SAL residuo documentato dagli scarti senza fonte senza cambiare il totale", () => {
  const k = base({ diretti: 1450, direttiPerVoce: { materiali: 50, subappalti: 400 } });
  const dopo = conto({ ...k, salIncluso: 1000 });
  expect(per(dopo).subappalti).toBe(3400);
  expect(per(dopo).da_classificare ?? 0).toBe(0);
  expect(dopo.costiConsuntivo).toBe(conto(k).costiConsuntivo);
  expect(per(conto({ ...k, salIncluso: 999 })).da_classificare).toBe(1000);
});

it("distingue la commessa di sole ditte dalle ore interne senza tariffa", () => {
  const vuoto: { cost: number; budget: number | null; unpriced: boolean } = { cost: 0, budget: null, unpriced: false };
  expect(righeCostoPersonale(vuoto)).toEqual([]);
  expect(righeCostoPersonale({ ...vuoto, unpriced: true })).toHaveLength(1);
  expect(righeCostoPersonale({ ...vuoto, budget: 120 })).toHaveLength(1);
  expect(righeCostoPersonale({ ...vuoto, cost: 176 })).toHaveLength(1);
});
