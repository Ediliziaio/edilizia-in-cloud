import { describe, expect, it } from "vitest";
import {
  confrontoCommessa,
  importoFacoltativo,
  type DatiConfronto,
} from "@/lib/subappaltatori/confrontoCommessa";
import {
  residuoSubappaltiNetto,
  type Uscita,
} from "@/lib/orders/quadroPagamenti";
import { strutturaResidua } from "@/lib/controlloGestione/strutturaCommessa";
import { ultimeStime } from "@/hooks/useStimeAFinire";
import { contoEconomicoCommessa } from "@/lib/orders/contoEconomicoCommessa";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";

function posa(): DatiConfronto {
  const sal = {
    id: "S",
    numero_sal: 1,
    importo_lordo: 5400,
    importo_netto: 5400,
    ritenuta_importo: 0,
    pagato_registrato: 2000,
    stato: "verificato",
  };
  const fattura = {
    id: "F",
    imponibile_totale: 4000,
    sal_subappaltatore_id: "S",
  };
  return {
    contratto: { importo_contrattuale: 18000, elenco_lavori: [] },
    storico: [
      {
        budget: 16500,
        offerta: 17200,
        versione: 1,
        motivo: "Computo",
        inserito_il: "2026-01-01",
      },
    ],
    sal: [
      sal,
      sal,
      { ...sal, id: "Y", stato: "contestato", pagato_registrato: 0 },
    ],
    fatture: [fattura, fattura],
    ritenute: [],
    varianti: [
      {
        id: "V",
        importo_prima: 17500,
        oneri_prima: 0,
        importo_dopo: 18000,
        oneri_dopo: 0,
        motivo: "soglia",
        created_at: "2026-02-01",
      },
    ],
    quadri: [
      {
        id: "Q",
        revisione: 1,
        importo_lavori: 18000,
        maturazione: "sal_periodici",
        giorni_pagamento: 30,
        motivo: "base",
        created_at: "",
        voci: [
          {
            id: "V",
            fase_id: "P",
            descrizione: "Pavimenti",
            unita: "m²",
            quantita: 1000,
            prezzo: 18,
            base: "misura",
          },
        ],
      },
    ],
    misure: [
      {
        id: "M",
        quadro_id: "Q",
        voce_id: "V",
        data_rilievo: "2026-02-01",
        quantita_dichiarata: 320,
        quantita_riconosciuta: 300,
        importo_riconosciuto: 5400,
        prezzo_unitario: 18,
        stato: "riconosciuta",
        riferimento: "Libretto",
        nota_verifica: null,
        nota_annullamento: null,
        revisione: 1,
        sal_id: "S",
        created_at: "",
        verificato_il: null,
      },
    ],
  };
}
describe("Ristrutturazione completa", () => {
  it("riconcilia posa, misure, SAL, fattura e pagamento parziale una sola volta", () => {
    const r = confrontoCommessa(posa());
    expect(r).toMatchObject({
      iniziale: 17500,
      varianti: 500,
      deltaBudget: 1500,
      deltaOfferta: 800,
      conto: {
        approvato: 5400,
        fatturato: 4000,
        pagato: 2000,
        maturatoNonFatturato: 1400,
        residuoSuApprovato: 12600,
      },
    });
    expect(r.righe[0]).toMatchObject({
      dichiarata: 320,
      esito: { riconosciuta: 300, residua: 700, nonContabilizzato: 0 },
    });
  });
  it("separa altre revisioni, annullamenti, extra e SAL ricevuti", () => {
    const d = posa(),
      m = d.misure[0];
    d.misure.push(
      { ...m, id: "2", quadro_id: "vecchio" },
      { ...m, id: "3", stato: "annullata" },
      {
        ...m,
        id: "4",
        quantita_riconosciuta: 750,
        importo_riconosciuto: 13500,
        sal_id: null,
      },
    );
    d.sal.push({
      ...d.sal[0],
      id: "4",
      stato: "ricevuto",
      pagato_registrato: null,
      importo_lordo: 13500,
      importo_netto: 13500,
    });
    const r = confrontoCommessa(d);
    expect(r.fuoriQuadro).toHaveLength(1);
    expect(r.righe[0]).toMatchObject({
      eccedenza: 50,
      esito: { nonContabilizzato: 13500 },
    });
    expect(r.daVerificare).toBe(13500);
    expect(r.conto.approvato).toBe(5400);
  });
  it("sei contratti, alcuni della stessa ditta, conservano budget e avanzamento indipendenti", () => {
    const casi = [
      ["Demolizione", 4200],
      ["Elettrico", 8200],
      ["Idraulico", 9500],
      ["Cartongesso", 3100],
      ["Finiture", 7000],
    ] as const;
    const altri = casi.map(([descrizione, importo]) =>
      confrontoCommessa({
        contratto: {
          importo_contrattuale: importo,
          elenco_lavori: [
            { descrizione, quantita: 1, prezzo: importo, unita: "corpo" },
          ],
        },
        storico: [],
        sal: [],
        misure: [],
        fatture: [],
        ritenute: [],
        varianti: [],
        quadri: [],
      }),
    );
    expect(
      altri.every((r) => r.deltaBudget === null && r.conto.approvato === 0),
    ).toBe(true);
    const tutti = [...altri, confrontoCommessa(posa())];
    expect(tutti.reduce((s, r) => s + r.conto.valore, 0)).toBe(50000);
    expect(tutti.reduce((s, r) => s + r.conto.residuoSuApprovato, 0)).toBe(
      44600,
    );
  });
  it("riferimenti mancanti e zero diversi", () => {
    expect(importoFacoltativo("")).toBeNull();
    expect(importoFacoltativo("0")).toBe(0);
    expect(importoFacoltativo("102,01")).toBe(102.01);
    for (const n of ["-1", "12,345", "1.000,00", "NaN"])
      expect(() => importoFacoltativo(n)).toThrow();
  });
  it.each([
    [12200, 4880, 22, false, 6000],
    [10000, 4000, 22, true, 6000],
    [11000, 4400, 10, false, 6000],
    [10000, 4000, null, false, null],
  ] as const)(
    "residuo contratto %i",
    (contratto, maturato_lordo, iva_pct, reverse_charge, atteso) => {
      expect(
        residuoSubappaltiNetto([
          {
            origine_tipo: "subappalto",
            contratto,
            maturato_lordo,
            iva_pct,
            reverse_charge,
          } as Uscita,
        ]),
      ).toBe(atteso);
    },
  );
  it("non annulla la struttura futura se il budget è esaurito", () => {
    expect(
      strutturaResidua("2026-01-01", "2026-05-01", "2026-04-01", 3000, false),
    ).toBeGreaterThan(2900);
    expect(
      strutturaResidua("2026-01-01", "2026-05-01", "2026-06-01", 3000, false),
    ).toBeNull();
    expect(strutturaResidua(null, null, "", null, true)).toBe(0);
  });
  it("senza struttura maturata non promette il risultato finale", () => {
    const r = previsioneAFinire({
      ricavi: { budget: 120000, maturati: 60000, finali: 120000 },
      voci: [],
      struttura: { budget: 12000, maturata: null, futura: 9000 },
    });
    expect(r.stimaCompleta).toBe(false);
  });
  it("attribuzioni incomplete, tariffa esterna e materiali con budget zero", () => {
    const c = contoEconomicoCommessa({
      ricavi: 10000,
      avanzamentoPct: 50,
      consuntivo: {
        acquisti: 0,
        magazzino: 0,
        manodopera: 0,
        persone: 0,
        provvigioni: 0,
        rimborsi: 0,
        errori: 0,
        diretti: 1000,
        direttiPerTipo: {},
        direttiPerVoce: { manodopera: 750 },
      },
      previsto: { materiali: 0, ditte: 1000, manodopera: 200 },
      struttura: { mensile: 0, mesiPrevisti: 1, mesiMaturati: 1 },
    });
    expect(c.costiConsuntivo).toBe(1000);
    expect(c.risorseDedicate.consuntivo).toBe(0);
    expect(c.righe.find((r) => r.key === "da_classificare")?.consuntivo).toBe(
      250,
    );
    expect(c.righe.find((r) => r.key === "materiali")?.preventivo).toBe(0);
  });
  it("la scelta a pari data è stabile con id di database", () => {
    const righe = ["a", "b"].map((id, i) => ({
      id,
      importo: i + 1,
      creato_il: "2026-01-01",
      voce: "materiali",
    }));
    expect(ultimeStime(righe)).toEqual(ultimeStime(righe.reverse()));
  });
});

import { misurePerSalSub } from "@/lib/subappaltatori/lavoriMisure";
const lotti = [
  ["Demolizioni", 100, 42, "m²", 4000, 4100],
  ["Elettrico", 200, 41, "h", 8300, 8250],
  ["Idraulico", 1, 9500, "corpo", 9000, 9300],
  ["Cartongesso", 100, 31, "m²", 3200, 3100],
  ["Finiture", 200, 35, "m²", 6800, 6900],
  ["Posa", 1000, 18, "m²", 16500, 17200],
] as const;
describe.each(lotti)(
  "%s · dal rilievo alla chiusura",
  (nome, q, prezzo, unita, budget, offerta) => {
    const totale = q * prezzo;
    function avvio() {
      const d = posa(),
        quadro = d.quadri[0],
        voce = quadro.voci[0];
      d.storico[0] = { ...d.storico[0], budget, offerta };
      d.contratto.importo_contrattuale = quadro.importo_lavori = totale;
      Object.assign(voce, {
        descrizione: nome,
        quantita: q,
        prezzo,
        unita,
        base: unita === "corpo" ? "corpo" : unita === "h" ? "ore" : "misura",
      });
      d.varianti[0] = {
        ...d.varianti[0],
        importo_prima: totale - 100,
        importo_dopo: totale,
      };
      d.sal = [];
      d.fatture = [];
      d.misure = [
        {
          ...d.misure[0],
          id: nome + "-1",
          prezzo_unitario: prezzo,
          quantita_dichiarata: q * 0.32,
          quantita_riconosciuta: null,
          importo_riconosciuto: null,
          stato: "dichiarata",
          sal_id: null,
        },
      ];
      return d;
    }
    it("dichiarazione, verifica, due periodi, credito mirato e saldo", () => {
      const d = avvio(),
        m = d.misure[0];
      const r = () => confrontoCommessa(d);
      expect(r()).toMatchObject({
        deltaBudget: totale - budget,
        deltaOfferta: totale - offerta,
        varianti: 100,
        conto: { approvato: 0, pagato: 0, fatturato: 0 },
      });
      expect(r().righe[0].esito?.daVerificare).toBe(1);
      expect(() => misurePerSalSub(d.misure, [m.id])).toThrow();
      for (const [i, pct] of [30, 70].entries()) {
        const quota = (totale * pct) / 100;
        const misura =
          i === 0
            ? m
            : {
                ...m,
                id: nome + "-2",
                sal_id: null,
                quantita_dichiarata: q * 0.7,
              };
        if (i) d.misure.push(misura);
        misura.stato = "riconosciuta";
        misura.quantita_riconosciuta = (q * pct) / 100;
        misura.importo_riconosciuto = quota;
        expect(r().righe[0].esito?.nonContabilizzato).toBe(quota);
        expect(r().righe[0].valoreScarto).toBe((totale * 2) / 100);
        const periodo = misurePerSalSub(d.misure, [misura.id]);
        expect(periodo.importo).toBe(quota);
        const sal = {
          id: nome + "-sal" + i,
          numero_sal: i + 1,
          stato: "ricevuto",
          importo_lordo: periodo.importo,
          importo_netto: quota,
          ritenuta_importo: 0,
          pagato_registrato: 0,
        };
        d.sal.push(sal);
        misura.sal_id = sal.id;
        expect(() => misurePerSalSub(d.misure, [misura.id])).toThrow();
        expect(r().daVerificare).toBe(quota);
        sal.stato = "contestato";
        expect(r().conto.approvato).toBe(i ? totale * 0.3 : 0);
        sal.stato = "verificato";
        expect(r().conto.maturatoNonFatturato).toBe(quota);
        const f = {
          id: nome + "-ft" + i,
          sal_subappaltatore_id: sal.id,
          imponibile_totale: quota,
        };
        d.fatture.push(f, f);
        sal.pagato_registrato = quota / 2;
        expect(r().conto.daPagare).toBe(quota / 2);
        d.fatture.push({
          ...f,
          id: f.id + "-nc",
          tipo_documento: "TD04",
          imponibile_totale: 25,
        });
        expect(r().conto.maturatoNonFatturato).toBe(25);
        d.fatture.push({ ...f, id: f.id + "-rett", imponibile_totale: 25 });
        sal.pagato_registrato = quota;
        sal.stato = "pagato";
        expect(r().conto.maturatoNonFatturato).toBe(0);
      }
      d.misure.push({ ...m }, { ...m, id: "annullata", stato: "annullata" });
      expect(r().righe[0].esito).toMatchObject({
        residua: 0,
        importoRiconosciuto: totale,
        nonContabilizzato: 0,
      });
      expect(r().conto).toMatchObject({
        valore: totale,
        approvato: totale,
        pagato: totale,
        fatturato: totale,
        residuoSuApprovato: 0,
        daPagare: 0,
        avvisi: [],
      });
    });
    it("una fattura contestata o in eccesso non compensa altri SAL", () => {
      const d = avvio();
      const s = {
        id: "A",
        importo_lordo: 500,
        importo_netto: 500,
        ritenuta_importo: 0,
        stato: "verificato",
      };
      d.sal = [s, { ...s, id: "B", stato: "contestato" }];
      d.fatture = [{ sal_subappaltatore_id: "B", imponibile_totale: 700 }];
      expect(confrontoCommessa(d).conto.maturatoNonFatturato).toBe(500);
      d.sal[1].stato = "verificato";
      expect(confrontoCommessa(d).conto.maturatoNonFatturato).toBe(500);
    });
  },
);
