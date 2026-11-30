import { describe, expect, it } from "vitest";
import { arricchisciRendiconto, filtraRendicontiAzienda, FILTRI_AZIENDA_VUOTI, type RendicontoAzienda } from "./rendicontiAzienda";
import type { RendicontoGiornaliero } from "./rendicontiGiornalieri";

const base = (o: Partial<RendicontoGiornaliero> = {}): RendicontoGiornaliero => ({
  id: "r1", order_id: "o1", data: "2026-11-10", numero: 3, stato: "bozza", descrizione_lavori: "Getto soletta", note: null, rapportino_id: null,
  righe: 2, totale: 100, senza_prezzo: 0, sal_id: null, sal_stato: null, rapportini: 1, rapportini_nuovi: 0, rapportini_ritirati: 0,
  n_manodopera: 1, n_mezzi: 0, n_trasporti: 0, n_materiali: 0, n_voci: 1, ...o,
});

describe("arricchisciRendiconto", () => {
  it("usa azienda, poi nome cliente, poi «Senza committente»", () => {
    expect(arricchisciRendiconto(base(), { id: "o1", order_code: "C1", client_name: "Rossi", client_company: "Rossi Srl", customer_id: "c1" })?.committente_nome).toBe("Rossi Srl");
    expect(arricchisciRendiconto(base(), { id: "o1", client_name: "Rossi" })?.committente_nome).toBe("Rossi");
    expect(arricchisciRendiconto(base(), { id: "o1", order_code: "C1" })?.committente_nome).toBe("Senza committente");
    // Sulle commesse il nome del cliente è spesso vuoto: comanda la scheda del committente.
    const daScheda = arricchisciRendiconto(base(), { id: "o1", order_code: "C1", description: "SIM RG Appalto", customer_id: "c1" },
      { id: "c1", first_name: "Marco", last_name: "Rossi", business_name: "Edil Rossi Srl" });
    expect(daScheda?.committente_nome).toBe("Edil Rossi Srl");
    expect(daScheda?.commessa_nome).toBe("SIM RG Appalto");
    expect(arricchisciRendiconto(base(), { id: "o1", customer_id: "c1" }, { id: "c1", first_name: "Marco", last_name: "Rossi" })?.committente_nome).toBe("Marco Rossi");
  });
  it("scarta commesse cancellate o non visibili", () => {
    expect(arricchisciRendiconto(base(), undefined)).toBeNull();
    expect(arricchisciRendiconto(base(), { id: "o1", deleted_at: "2026-11-01" })).toBeNull();
  });
});

describe("filtraRendicontiAzienda", () => {
  const a = arricchisciRendiconto(base(), { id: "o1", order_code: "C1", client_name: "Via Roma", client_company: "Rossi Srl", customer_id: "c1" }) as RendicontoAzienda;
  const b = arricchisciRendiconto(base({ id: "r2", order_id: "o2", stato: "confermato", descrizione_lavori: "Scavo" }), { id: "o2", client_name: "Bianchi" }) as RendicontoAzienda;
  it("filtra per cantiere, committente, stato e testo", () => {
    const tutti = [a, b];
    expect(filtraRendicontiAzienda(tutti, FILTRI_AZIENDA_VUOTI)).toHaveLength(2);
    expect(filtraRendicontiAzienda(tutti, { ...FILTRI_AZIENDA_VUOTI, cantiere: "o2" })).toEqual([b]);
    expect(filtraRendicontiAzienda(tutti, { ...FILTRI_AZIENDA_VUOTI, committente: "c1" })).toEqual([a]);
    expect(filtraRendicontiAzienda(tutti, { ...FILTRI_AZIENDA_VUOTI, committente: "nome:Bianchi" })).toEqual([b]);
    expect(filtraRendicontiAzienda(tutti, { ...FILTRI_AZIENDA_VUOTI, stato: "confermato" })).toEqual([b]);
    expect(filtraRendicontiAzienda(tutti, { ...FILTRI_AZIENDA_VUOTI, cerca: "rossi getto" })).toEqual([a]);
  });
});

describe("filtro lavori / trasporti", () => {
  const con = (n_trasporti: number) => ({ ...(arricchisciRendiconto(base(), { id: "o1", client_name: "C" }) as RendicontoAzienda), n_trasporti });
  it("separa i rendiconti che hanno righe di trasporto", () => {
    const righe = [con(0), con(2)];
    expect(filtraRendicontiAzienda(righe, { ...FILTRI_AZIENDA_VUOTI, tipo: "trasporti" })).toHaveLength(1);
    expect(filtraRendicontiAzienda(righe, { ...FILTRI_AZIENDA_VUOTI, tipo: "lavori" })).toHaveLength(1);
    expect(filtraRendicontiAzienda(righe, FILTRI_AZIENDA_VUOTI)).toHaveLength(2);
  });
});
