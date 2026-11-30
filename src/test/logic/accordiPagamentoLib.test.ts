/**
 * Il lato interfaccia dell'accordo di pagamento: cosa si legge, cosa si manda
 * al database e, soprattutto, cosa NON si manda.
 *
 * Il db è finto: qui si prova che una proposta discorde non finisce mai nel
 * carico della conferma, nemmeno se qualcuno la seleziona.
 */
import { describe, expect, it } from "vitest";
import {
  caricaProposte,
  confermaAccordi,
  daConfermare,
  leggiProposta,
  payloadConferma,
  ridataRateSenzaData,
  riepilogoRidatazione,
  testoTermini,
  valoreInGioco,
  type ClientAccordi,
  type PropostaAccordo,
} from "@/lib/suppliers/accordiPagamento";

function dbFinto(risposta: unknown, errore: string | null = null) {
  const chiamate: Array<{ name: string; args: Record<string, unknown> }> = [];
  const db: ClientAccordi = {
    rpc: (name, args) => {
      chiamate.push({ name, args });
      return Promise.resolve({
        data: risposta,
        error: errore ? { message: errore } : null,
      });
    },
  };
  return { db, chiamate };
}

const proposta = (p: Partial<PropostaAccordo>): PropostaAccordo =>
  leggiProposta({
    fornitore_id: "f1",
    fornitore: "FORTI COSTRUZIONI EDILI SRLS",
    rate_senza_data: 1,
    importo_senza_data: 10000,
    prove: 3,
    azzeccate: 3,
    concordi: true,
    proposta_giorni: 0,
    proposta_fine_mese: false,
    proposta_metodo: "bonifico",
    motivo: "mediana 0 giorni su 3 fatture",
    ...p,
  });

describe("come si legge un termine", () => {
  it("usa le parole dell'anagrafica, così proposta e accordo si confrontano", () => {
    expect(testoTermini(30, false)).toBe("30 gg data fattura");
    expect(testoTermini(60, true)).toBe("60 gg fine mese");
    expect(testoTermini(0, false)).toBe("Vista fattura");
    expect(testoTermini(0, true)).toBe("Fine mese");
    expect(testoTermini(null)).toBeNull();
  });
});

describe("cosa si può confermare", () => {
  it("solo le proposte concordi, e solo se hanno dei giorni", () => {
    expect(daConfermare(proposta({}))).toBe(true);
    expect(daConfermare(proposta({ concordi: false }))).toBe(false);
    expect(daConfermare(proposta({ proposta_giorni: null }))).toBe(false);
  });

  it("una proposta discorde non entra nel carico nemmeno se è selezionata", () => {
    const righe = [
      proposta({ fornitore_id: "ok" }),
      // CANDIANI: prove contrarie. Se arrivasse qui, scriverebbe una data
      // finta su ottantamila euro di Ri.Ba.
      proposta({
        fornitore_id: "candiani",
        concordi: false,
        proposta_giorni: null,
        fatture_rateizzate: 24,
      }),
    ];
    expect(payloadConferma(righe)).toEqual([
      { fornitore_id: "ok", giorni: 0, fine_mese: false, metodo: "bonifico" },
    ]);
  });

  it("niente da confermare: nessuna chiamata al database", async () => {
    const { db, chiamate } = dbFinto(0);
    expect(await confermaAccordi(db, "c1", [])).toBe(0);
    expect(chiamate).toEqual([]);
  });

  it("la conferma manda l'elenco intero in una sola chiamata", async () => {
    const { db, chiamate } = dbFinto(2);
    const n = await confermaAccordi(db, "c1", [
      { fornitore_id: "a", giorni: 30, fine_mese: false },
      { fornitore_id: "b", giorni: 60, fine_mese: true, metodo: "riba" },
    ]);
    expect(n).toBe(2);
    expect(chiamate).toHaveLength(1);
    expect(chiamate[0].name).toBe("accordi_fornitori_conferma");
    expect(chiamate[0].args.p_company_id).toBe("c1");
  });

  it("un errore del database diventa un errore, non uno zero silenzioso", async () => {
    const { db } = dbFinto(null, "Non hai il permesso");
    await expect(
      confermaAccordi(db, "c1", [{ fornitore_id: "a", giorni: 30, fine_mese: false }]),
    ).rejects.toThrow("Non hai il permesso");
  });
});

describe("quanto vale l'elenco", () => {
  it("conta i fornitori che hanno davvero rate senza data", () => {
    expect(
      valoreInGioco([
        proposta({ fornitore_id: "a", rate_senza_data: 10, importo_senza_data: 23238 }),
        proposta({ fornitore_id: "b", rate_senza_data: 2, importo_senza_data: 46752 }),
        proposta({ fornitore_id: "c", rate_senza_data: 0, importo_senza_data: 0 }),
      ]),
    ).toEqual({ fornitori: 2, rate: 12, importo: 69990 });
  });
});

describe("l'anteprima della ridatazione", () => {
  const righe = [
    {
      fattura: "1264581548",
      fornitore: "INFOCERT S.p.A.",
      fornitore_id: "f1",
      rate_prima: 1,
      rate_dopo: 1,
      importo: 32.94,
      scadenza: "2026-06-17",
      fonte: "immediato",
      gia_pagata: true,
      perche: "già pagata",
      applicato: false,
    },
    {
      fattura: "26/1",
      fornitore: "FORTI",
      fornitore_id: "f2",
      rate_prima: 2,
      rate_dopo: 1,
      importo: 10000,
      scadenza: "2026-07-31",
      fonte: "accordo",
      gia_pagata: false,
      perche: "accordo",
      applicato: false,
    },
  ];

  it("riepiloga quante rate, quanto, e quante si dichiarano già pagate", () => {
    expect(riepilogoRidatazione(righe)).toEqual({
      rate: 2,
      importo: 10032.94,
      giaPagate: 1,
      dallAccordo: 1,
      dallaFattura: 1,
    });
  });

  it("l'anteprima non applica niente, ed è il predefinito", async () => {
    const { db, chiamate } = dbFinto([]);
    await ridataRateSenzaData(db, "c1", { fornitore: "f1" });
    expect(chiamate[0].args).toEqual({
      p_company_id: "c1",
      p_supplier: "f1",
      p_applica: false,
    });
  });

  it("applicare è una scelta esplicita", async () => {
    const { db, chiamate } = dbFinto([]);
    await ridataRateSenzaData(db, "c1", { applica: true });
    expect(chiamate[0].args.p_applica).toBe(true);
    expect(chiamate[0].args.p_supplier).toBeNull();
  });
});

describe("la lettura delle righe dal database", () => {
  it("i numeri arrivano anche come testo (numeric di Postgres)", async () => {
    const { db } = dbFinto([
      {
        fornitore_id: "f1",
        fornitore: "CBC SRL",
        rate_senza_data: "10",
        importo_senza_data: "23238.44",
        prove: "0",
        concordi: false,
        motivo: "nessuna fattura dichiara una scadenza",
      },
    ]);
    const [p] = await caricaProposte(db, "c1");
    expect(p.rate_senza_data).toBe(10);
    expect(p.importo_senza_data).toBe(23238.44);
    expect(p.prove).toBe(0);
    expect(p.proposta_giorni).toBeNull();
    expect(daConfermare(p)).toBe(false);
  });

  it("per difetto chiede solo i fornitori senza accordo", async () => {
    const { db, chiamate } = dbFinto([]);
    await caricaProposte(db, "c1");
    expect(chiamate[0].args.p_solo_senza_accordo).toBe(true);
  });
});
