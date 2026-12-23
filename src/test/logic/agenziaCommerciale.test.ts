import { describe, expect, it } from "vitest";
import { daSistemare, motiviPerdita, pct, perCliente, segnaliCommerciale, statoGoogle, statoMeta, tassi, type Collegamento, type Conteggi, type Venditore } from "@/lib/agenzia/commerciale";

const zero: Conteggi = { nuove: 0, convertite: 0, vinte: 0, perse: 0, aperte: 0, ferme: 0, venduto: 0, in_trattativa: 0, giorni_vinte: 0, appuntamenti: 0, effettuati: 0, non_presentati: 0, senza_esito: 0 };
const v = (x: Partial<Venditore>): Venditore => ({ ...zero, company_id: "a", azienda: "Alfa", venditore_id: "v", nome: "Vito", ...x });
const c = (x: Partial<Collegamento>): Collegamento => ({ company_id: "a", azienda: "Alfa", meta: { stato: "connected", salute: "ok", ultimo_ok: null }, google: null,
  account: [{ id: "act_1", nome: "Lead", valuta: "EUR", stato: "1", spesa_30: 10, ultima_spesa: null, aggiornato: null }], account_non_scelti: 0, pagine: [{ nome: "P", business: null }], moduli: 1, ultimo_lead_meta: null, ...x });

describe("commerciale", () => {
  it("senza niente da dividere il tasso è «—», non zero", () => {
    expect([tassi(zero).chiusura, pct(tassi(zero).conversione)]).toEqual([null, "—"]);
    const t = tassi({ ...zero, nuove: 10, convertite: 1, vinte: 3, perse: 1, venduto: 9000, giorni_vinte: 60 });
    expect([t.conversione, t.chiusura, t.medio, t.giorni]).toEqual([0.1, 0.75, 3000, 20]);
  });
  it("il totale del cliente comprende ciò che nessuno ha in carico, e lo segnala", () => {
    const [a] = perCliente({ venditori: [v({ aperte: 3 }), v({ venditore_id: null, nome: null, aperte: 2 })], fasi: [], motivi: [] });
    expect([a.aperte, a.inCarico, a.scoperte, segnaliCommerciale(a)]).toEqual([5, 1, 2, ["2 opportunità aperte senza venditore"]]);
  });
  it("un calo di chiusura si segnala solo con abbastanza trattative", () => {
    const segnali = (vinte: number, perse: number) => segnaliCommerciale(perCliente({ venditori: [v({ vinte, perse })], fasi: [], motivi: [], prima: [{ company_id: "a", nuove: 0, vinte: 6, perse: 6, venduto: 0, appuntamenti: 0 }] })[0]);
    expect(segnali(1, 4)).toEqual([]);
    expect(segnali(2, 10)).toEqual(["Chiusura scesa dal 50% al 17%"]);
  });
  it("unisce lo stesso motivo scritto in modi diversi", () => {
    expect(motiviPerdita([{ company_id: "a", motivo: "prezzo", n: 2 }, { company_id: "a", motivo: "PREZZO TROPPO ALTO", n: 1 }, { company_id: "a", motivo: null, n: 4 }])).toEqual([{ nome: "Motivo non scritto", n: 4 }, { nome: "Prezzo troppo alto", n: 3 }]);
  });
});

describe("collegamenti", () => {
  it("dice cosa non va e tace se è tutto a posto", () => {
    expect(daSistemare(c({}))).toEqual([]);
    expect(daSistemare(c({ meta: { stato: "token_expired", salute: "critical", ultimo_ok: null } }))).toEqual(["Meta: accesso scaduto, va ricollegato"]);
    expect(daSistemare(c({ account: [{ ...c({}).account[0], stato: "3" }], moduli: 0 }))).toEqual(["Lead: pagamento non riuscito", "Nessun modulo lead attivo: i lead di Facebook non entrano"]);
    expect(daSistemare(c({ meta: null, account: [], pagine: [] }))).toEqual(["Nessuna piattaforma pubblicitaria collegata"]);
    expect([statoMeta(c({ account: [] })).esito, statoGoogle(c({ google: { stato: "needs_customer_selection", account: null, ultimo_ok: null, errore: false } })).esito]).toEqual(["attenzione", "attenzione"]);
  });
});
