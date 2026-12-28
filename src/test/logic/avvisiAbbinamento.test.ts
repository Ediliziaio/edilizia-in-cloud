import { describe, expect, it } from "vitest";
import { avvisiAbbinamento, soloEntrate, type DocumentoDaControllare } from "@/lib/finance/avvisiAbbinamento";

const uscita = (description: string, booking_date = "2026-12-12") => ({ transaction_type: "debit" as const, booking_date, description });
const doc = (nome: string, extra: Partial<DocumentoDaControllare> = {}): DocumentoDaControllare =>
  ({ key: "k", tipo: "ricevuta", id: "f", titolo: "Fattura 88/A", sottotitolo: `${nome} · 2026-11-30`, ...extra });
const tipi = (...a: Parameters<typeof avvisiAbbinamento>) => avvisiAbbinamento(...a).map((x) => x.tipo);

describe("fornitore diverso da quello pagato", () => {
  it("avvisa se il nome non compare nella causale", () => {
    expect(avvisiAbbinamento(uscita("NROSUP1234 RIF:99HB CONSORZIO LAGHI ACCONTO FATTURE"), [doc("Verdi Trasporti srl")]))
      .toEqual([{ tipo: "fornitore", key: "k", titolo: "Fattura 88/A", nome: "Verdi Trasporti srl" }]);
  });
  it("una parola che hanno in tanti non basta a dire che è lui", () => {
    expect(tipi(uscita("BONIFICO CONSORZIO LAGHI"), [doc("Consorzio Monti")])).toEqual(["fornitore"]);
    expect(tipi(uscita("BONIFICO ROSSI COSTRUZIONI SRL"), [doc("Bianchi Costruzioni srl")])).toEqual(["fornitore"]);
  });
  it.each([
    ["RIF:288HB Verdi Autotraspor FT 12", "Autotrasporti Lombardi srl"],
    ["PAGAMENTO EFFETTO               ROSSI SPA;causale", "Rossi S.p.A."],
    ["DISPOSIZIONE HBROSSINI SALDO", "Rossini srl"],
    ["BONIFICO A ALB SNC", "ALB snc"],
  ])("riconosce il nome anche troncato o attaccato: %s", (causale, nome) => {
    expect(tipi(uscita(causale), [doc(nome)])).toEqual([]);
  });
  it("tace se il numero della fattura è citato, se il server l'ha riconosciuto o se non c'è un nome", () => {
    expect(tipi(uscita("saldo fattura 1248/A"), [doc("Verdi srl", { titolo: "Rata 1 · 1248/A" })])).toEqual([]);
    expect(tipi(uscita("addebito"), [doc("Verdi srl", { motivi: ["Stessa controparte di 3 abbinamenti fatti a mano"] })])).toEqual([]);
    expect(tipi(uscita("addebito"), [doc("", { sottotitolo: "2026-12-10" })])).toEqual([]);
    expect(tipi(uscita(""), [doc("Verdi srl")])).toEqual([]);
  });
  it("riguarda solo i pagamenti ai fornitori", () => {
    expect(tipi({ ...uscita("altro"), transaction_type: "credit" }, [doc("Verdi srl")], { k: "2027-01-01" })).toEqual([]);
  });
});

describe("fattura successiva al pagamento", () => {
  it("avvisa solo se l'emissione è dopo, non se è lo stesso giorno o se manca", () => {
    const m = uscita("Verdi srl");
    expect(tipi(m, [doc("Verdi srl")], { k: "2026-12-13" })).toEqual(["data"]);
    expect(tipi(m, [doc("Verdi srl")], { k: "2026-12-12" })).toEqual([]);
    expect(tipi(m, [doc("Verdi srl")], { k: null })).toEqual([]);
  });
  it("la scadenza dopo il pagamento è normale", () => {
    expect(tipi(uscita("Verdi srl"), [doc("Verdi srl", { tipo: "rata_fornitore", sottotitolo: "Verdi srl · 2027-02-28" })])).toEqual([]);
  });
});

it("solo entrate: più righe, tutte positive", () => {
  expect(soloEntrate([{ amount: 1 }, { amount: 2 }])).toBe(true);
  expect(soloEntrate([{ amount: 1 }, { amount: -2 }])).toBe(false);
  expect(soloEntrate([{ amount: 1 }])).toBe(false);
});
