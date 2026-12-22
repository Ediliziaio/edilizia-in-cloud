import { describe, expect, it } from "vitest";
import type { LaborEmployee } from "@/lib/campo/laborCostReview";
import { settimaneDaApprovare, type ContestoSettimane, type RapportinoInAttesa } from "@/lib/campo/rapportiniSettimana";

const persona = (id: string, nome: string, costo: number | null = 25) => ({ id, user_id: `u-${id}`, first_name: nome, last_name: "Rossi", costo_orario: costo }) as LaborEmployee;
const DIP = [persona("m", "Mario"), persona("l", "Luca"), persona("z", "Zeno", null)];
const r = (id: string, data: string, presenze: unknown, altro: Partial<RapportinoInAttesa> = {}): RapportinoInAttesa => ({
  id, company_id: "c", order_id: "o1", user_id: "capo", data_lavoro: data, stato: "inviato", updated_at: "t", ore_lavorate: 0, presenze, order: { client_name: "Villa Verdi" }, ...altro,
});
const ore = (employee_id: string, n: number | null) => ({ employee_id, nome: employee_id, ore: n });
const guarda = (righe: RapportinoInAttesa[], altro: Partial<ContestoSettimane> = {}) =>
  settimaneDaApprovare(righe.filter((x) => x.stato === "inviato"), { giornate: righe, dipendenti: DIP, mostraCosti: true, parametri: null, festivita: [], assenze: new Map(), puoDecidereSu: () => true, ...altro });
const motivi = (righe: RapportinoInAttesa[], altro?: Partial<ContestoSettimane>) => {
  const s = guarda(righe, altro)[0];
  return s.daVedere.find((x) => x.id === righe[0].id)?.motivi.map((m) => m.testo) ?? [];
};

describe("rapportini da approvare per settimana", () => {
  it("raggruppa da lunedì a domenica, dalla settimana più vecchia, con le ore", () => {
    const s = guarda([r("b", "2026-11-09", [ore("m", 8)]), r("a", "2026-11-02", [ore("m", 8), ore("l", 7.5)]), r("c", "2026-11-13", [ore("m", 8)])]);
    expect(s.map((x) => [x.dal, x.al, x.inRegola.map((y) => y.id), x.ore])).toEqual([["2026-11-02", "2026-11-08", ["a"], 15.5], ["2026-11-09", "2026-11-15", ["b", "c"], 16]]);
    expect(s[0].inRegola[0]).toMatchObject({ cantiere: "Villa Verdi", persone: ["Mario Rossi", "Luca Rossi"], motivi: [], mio: false });
  });

  it("somma le ore della persona su tutti i cantieri, anche in rapportini già approvati", () => {
    const altro = (n: number) => r("x", "2026-11-02", [ore("m", n)], { order_id: "o2", stato: "approvato" });
    expect(motivi([r("a", "2026-11-02", [ore("m", 6)]), altro(4)])).toEqual([]);
    expect(guarda([r("a", "2026-11-02", [ore("m", 6)]), altro(5)])[0].daVedere[0].motivi).toEqual([{ testo: "{nome}: {ore} ore quel giorno, contando gli altri cantieri", dati: { nome: "Mario Rossi", ore: 11 } }]);
    expect(motivi([r("a", "2026-11-02", [ore("m", 12)])])).toEqual(["{nome}: {ore} ore quel giorno"]);
  });

  it("dice perché un rapportino va guardato", () => {
    expect(motivi([r("a", "2026-11-02", [])], { dipendenti: [] })).toContain("Senza ore");
    expect(motivi([r("a", "2026-11-02", null, { ore_lavorate: 8 })])).toEqual(["Chi l'ha scritto non ha una scheda dipendente"]);
    expect(motivi([r("a", "2026-11-02", null, { ore_lavorate: 8, user_id: "u-m" })])).toEqual([]);
    expect(motivi([r("a", "2026-11-02", [ore("m", 8), { nome: "Uno scritto a mano", ore: 8 }])])).toEqual(["{nome} non è collegato a una scheda"]);
    expect(motivi([r("a", "2026-11-02", [ore("m", 8), ore("l", null)])])).toEqual(["{nome} è senza ore"]);
    expect(motivi([r("a", "2026-11-02", [ore("m", 4), ore("m", 4)])])).toContain("{nome} compare due volte");
    expect(motivi([r("a", "2026-11-02", [ore("m", 4)]), r("b", "2026-11-02", [ore("m", 4)])])).toEqual(["{nome} è anche in un altro rapportino dello stesso cantiere"]);
    expect(motivi([r("a", "2026-11-02", [ore("m", 8)])], { assenze: new Map([["m|2026-11-02", "ferie"]]) })).toEqual(["{nome} quel giorno risulta assente"]);
  });

  it("il costo mancante si dice solo a chi vede i costi", () => {
    expect(motivi([r("a", "2026-11-02", [ore("z", 8)])])).toEqual(["{nome} non ha il costo orario"]);
    expect(motivi([r("a", "2026-11-02", [ore("z", 8)])], { mostraCosti: false })).toEqual([]);
  });

  it("domeniche, feste nazionali e chiusure dell'azienda", () => {
    expect(motivi([r("a", "2026-11-08", [ore("m", 8)])])).toEqual(["Giorno festivo"]);
    expect(motivi([r("a", "2026-12-08", [ore("m", 8)])])).toEqual(["Giorno festivo"]);
    expect(motivi([r("a", "2026-11-03", [ore("m", 8)])], { festivita: [{ data: "2020-11-03", ricorrente: true, descrizione: "Patrono" }] })).toEqual(["Giorno festivo"]);
  });

  it("le ore di una ditta sono di più persone; il proprio lo decide un altro", () => {
    expect(motivi([r("a", "2026-11-02", [{ subappaltatore_id: "s", nome: "Ditta", ore: 24 }])])).toEqual([]);
    const [s] = guarda([r("a", "2026-11-02", [ore("m", 8)])], { puoDecidereSu: () => false });
    expect(s.inRegola).toEqual([]); expect(s.daVedere[0].mio).toBe(true);
  });
});
