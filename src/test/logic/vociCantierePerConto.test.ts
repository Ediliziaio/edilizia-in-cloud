import { describe, expect, it } from "vitest";
import {
  MAPPA_DI_SERIE, VOCI_CANTIERE, chiaveConto, contiSenzaVoce, mappaContoVoce, partiPerVoce, sommaPerVoce, voceDelConto,
} from "@/lib/orders/vociCantierePerConto";
import { CATEGORIE_DI_BASE } from "@/lib/fatturazione/contoPerRiga";
import { TIPI_FORNITORE } from "@/lib/fornitori/tipiFornitore";

const somma = (parti: Array<{ importo: number }>) => Math.round(parti.reduce((s, p) => s + p.importo, 0) * 100) / 100;

describe("dal conto di costo alla voce del conto di cantiere", () => {
  it("fattura mista: i materiali restano materiali, il trasporto va nei costi di cantiere", () => {
    const parti = partiPerVoce(
      { category: "materiali", amount: 1200, ripartizione_categorie: [{ categoria: "materie_prime", importo: 1000 }, { categoria: "trasporti", importo: 200 }] },
      { tipoFornitore: "materiali" },
    );
    expect(sommaPerVoce(parti)).toMatchObject({ materiali: 1000, cantiere: 200, da_classificare: 0 });
    expect(parti.every((p) => p.origine === "conto_di_serie")).toBe(true);
    expect(somma(parti)).toBe(1200);
  });

  it("costo senza conto e senza tipo: da classificare, non un onere di cantiere", () => {
    const parti = partiPerVoce({ category: null, amount: 350 });
    expect(parti).toEqual([{ voce: "da_classificare", importo: 350, conto: null, origine: "nessuna" }]);
    expect(sommaPerVoce(parti).cantiere).toBe(0);
    // «altro» non dice niente: come non averlo.
    expect(partiPerVoce({ category: "altro", amount: 10 })[0].voce).toBe("da_classificare");
  });

  it("costo senza conto ma col tipo del fornitore: com'era prima", () => {
    expect(partiPerVoce({ category: null, amount: 500 }, { tipoFornitore: "subappalto" })).toEqual([
      { voce: "subappalti", importo: 500, conto: null, origine: "tipo_fornitore" },
    ]);
    // Un tipo che non ha una voce sua (generali, enti, agenti) resta nei costi di cantiere, come oggi.
    expect(partiPerVoce({ category: null, amount: 80 }, { tipoFornitore: "finanza_enti" })[0].voce).toBe("cantiere");
  });

  it("conto dell'azienda non in mappa: si ricade sul tipo del fornitore, e senza tipo è da classificare", () => {
    const costo = { category: "Finestre Legno-Alluminio", amount: 900 };
    expect(partiPerVoce(costo, { tipoFornitore: "materiali" })[0]).toMatchObject({ voce: "materiali", origine: "tipo_fornitore" });
    const senzaTipo = partiPerVoce(costo);
    expect(senzaTipo[0]).toMatchObject({ voce: "da_classificare", origine: "nessuna", conto: "Finestre Legno-Alluminio" });
    expect(contiSenzaVoce(senzaTipo)).toEqual([{ conto: "Finestre Legno-Alluminio", importo: 900 }]);
  });

  it("la scelta dell'azienda vince su quella di serie e sul tipo del fornitore", () => {
    const mappa = mappaContoVoce([
      { conto: "Finestre Legno-Alluminio", voce: "materiali" },
      { conto: "Trasporti", voce: "noleggi" },
      { conto: "Utenze", voce: "cantiere" },
      { conto: "Calcestruzzo", voce: "voce inventata" },
    ]);
    expect(voceDelConto("finestre legno-alluminio", mappa)).toEqual({ voce: "materiali", origine: "conto_azienda" });
    expect(voceDelConto("trasporti", mappa)).toEqual({ voce: "noleggi", origine: "conto_azienda" });
    expect(voceDelConto("trasporti")).toEqual({ voce: "cantiere", origine: "conto_di_serie" });
    // Una voce che non esiste non entra in mappa.
    expect(voceDelConto("Calcestruzzo", mappa)).toBeNull();
    expect(partiPerVoce({ category: "utenze", amount: 60 }, { mappa, tipoFornitore: "generali" })[0]).toMatchObject({ voce: "cantiere", origine: "conto_azienda" });
  });

  it("«non è un costo di cantiere»: la parte esce come struttura, non sparisce", () => {
    const parti = partiPerVoce({ category: "assicurazioni", amount: 400 }, { tipoFornitore: "materiali" });
    expect(sommaPerVoce(parti)).toMatchObject({ struttura: 400, materiali: 0 });
  });

  it("il conto del piano («conto:<id>») si abbina come gli altri, sul costo e sulle parti", () => {
    const id = "5b1f0c9e-0000-4000-a000-00000000000a";
    const mappa = mappaContoVoce([{ conto: `conto:${id}`, voce: "noleggi" }]);
    expect(partiPerVoce({ category: "materiali", conto_generale_id: id, amount: 100 }, { mappa })[0]).toMatchObject({ voce: "noleggi", origine: "conto_azienda" });
    const divisa = partiPerVoce({ category: "materiali", conto_generale_id: id, amount: 100, ripartizione_categorie: [{ categoria: `conto:${id}`, importo: 30 }, { categoria: "materiali", importo: 70 }] }, { mappa });
    expect(sommaPerVoce(divisa)).toMatchObject({ noleggi: 30, materiali: 70 });
  });

  it("la somma delle parti è l'importo, anche con la quota di una commessa e gli arrotondamenti", () => {
    const costo = { category: "materiali", amount: 300, ripartizione_categorie: [{ categoria: "materiali", importo: 100 }, { categoria: "trasporti", importo: 100 }, { categoria: "noli_attrezzature", importo: 100 }] };
    // Un terzo del costo sulla commessa: 100 / 3 non si divide in centesimi.
    const parti = partiPerVoce(costo, { importo: 100 });
    expect(somma(parti)).toBe(100);
    expect(parti.map((p) => p.importo).sort()).toEqual([33.33, 33.33, 33.34]);
    for (const importo of [0.01, 0.05, 99.99, 1234.57, -250]) expect(somma(partiPerVoce(costo, { importo }))).toBe(importo);
    // Il costo intero, senza parti.
    expect(somma(partiPerVoce({ category: "subappalti", amount: "1938.00" }))).toBe(1938);
  });

  it("la chiave non guarda maiuscole, «_» e spazi: «Materiali edili» = «materiali_edili»", () => {
    expect(chiaveConto("  Materiali   Edili ")).toBe(chiaveConto("materiali_edili"));
    expect(voceDelConto("TRASPORTI_NOLEGGI")?.voce).toBe("noleggi");
  });

  it("ogni categoria di base e ogni tipo del fornitore ha una voce di serie, tranne quelle lasciate fuori apposta", () => {
    const fuori = new Set(["altro", "provvigioni", "agenti"]);
    const scoperte = [...CATEGORIE_DI_BASE, ...TIPI_FORNITORE].filter((c) => !fuori.has(c) && !MAPPA_DI_SERIE.has(chiaveConto(c)));
    expect(scoperte).toEqual([]);
    for (const voce of MAPPA_DI_SERIE.values()) expect(VOCI_CANTIERE).toContain(voce);
  });

  it("una commessa demo: prima tutto in «oneri di cantiere», dopo ogni conto nella sua voce", () => {
    // Demo Azienda 2, commessa b20edd88… (18/12/2026): tre costi, nessun fornitore col tipo.
    const costi = [{ category: "trasporti_logistica", amount: 1168 }, { category: "carburante", amount: 1166 }, { category: "materiali_edili", amount: 1166 }];
    const dopo = sommaPerVoce(costi.flatMap((c) => partiPerVoce(c)));
    expect(dopo).toMatchObject({ materiali: 1166, noleggi: 1166, cantiere: 1168, da_classificare: 0 });
    expect(dopo.materiali + dopo.noleggi + dopo.cantiere).toBe(3500);
  });
});
