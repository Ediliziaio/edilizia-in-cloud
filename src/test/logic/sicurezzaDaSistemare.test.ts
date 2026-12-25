import { describe, expect, it } from "vitest";
import { vociDaSistemare } from "@/lib/sicurezza/daSistemare";

const t = (f: string, v?: Record<string, string | number>) => Object.entries(v ?? {}).reduce((s, [k, x]) => s.replace(`{${k}}`, String(x)), f);
const commessa = { id: "o1", order_code: "ORD-1", description: "Tetto", work_start_date: "2026-12-01", assigned_to: "u1" };
const base = {
  oggi: "2026-12-25", eventi: [] as object[], scadenze: [] as object[], attestati: [] as object[], figure: [] as object[], pos: [] as object[], senzaPos: [] as object[],
  commesse: new Map([["o1", commessa]]), nomi: new Map([["u1", "Giulia Fontana"]]), t,
};
const evento = { id: "e1", order_id: "o1", tipo: "infortunio", stato: "nuova", descrizione: "Taglio", luogo: null as string | null, gestita_da: null as string | null, accaduto_il: "2026-12-24T08:00:00Z" };
const attestato = { id: "h1", hr_profilo_id: "p", persona: "Ion Popa", mansione: "Muratore", attivo: true, categoria: "corso_sicurezza", titolo: "Lavori in quota", data_scadenza: "2026-12-01", stato: "scaduto" };
const scadenza = { origine: "adempimento", riferimento_id: "a1", tipo: null as string | null, titolo: "Verifica estintori", subappaltatore: null as string | null, order_id: null as string | null, data_scadenza: "2027-01-03", giorni_mancanti: 9, stato: "in_scadenza" };
const voci = (x: object) => vociDaSistemare({ ...base, ...x } as never);

describe("Sicurezza · Da sistemare", () => {
  it("l'infortunio nuovo sta in cima e dice che nessuno se ne occupa; le chiuse non ci sono", () => {
    const v = voci({ eventi: [evento, { ...evento, id: "e2", stato: "chiusa" }], attestati: [attestato], scadenze: [scadenza] });
    expect(v.map((x) => x.id)).toEqual(["evento:e1", "attestato:h1", "adempimento:a1"]);
    expect(v[0]).toMatchObject({ grave: true, chi: null, dove: "ORD-1 · Tetto", to: "/azienda/sicurezza-cantiere?tab=eventi" });
  });
  it("gli attestati: solo quelli di sicurezza, di persone attive, scaduti o in scadenza", () => {
    const v = voci({ attestati: [attestato, { ...attestato, id: "h2", categoria: "patente" }, { ...attestato, id: "h3", attivo: false }, { ...attestato, id: "h4", stato: "valido" }] });
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ chi: "Ion Popa", quando: "scaduto il 01/12/2026", to: "/azienda/personale?tab=documenti&filtro=scaduto" });
  });
  it("il giorno della scadenza non è ancora scaduto", () => {
    const [v] = voci({ scadenze: [{ ...scadenza, data_scadenza: "2026-12-25" }] });
    expect(v).toMatchObject({ grave: false, quando: "scade oggi" });
  });
  it("una figura con l'attestato lontano non è da sistemare", () => {
    const f = { id: "f1", ruolo: "preposto", nominativo: "Luca", attestato: "Corso preposti", scadenza: "2027-01-20" };
    expect(voci({ figure: [f, { ...f, id: "f2", scadenza: "2027-06-01" }, { ...f, id: "f3", scadenza: null }] }).map((x) => x.id)).toEqual(["figura:f1"]);
  });
  it("il cantiere senza POS porta alla sicurezza della commessa, col suo responsabile", () => {
    expect(voci({ senzaPos: [commessa] })[0]).toMatchObject({ grave: false, chi: "Giulia Fontana", to: "/azienda/ordini/o1?tab=cantiere&vista_cantiere=sicurezza" });
  });
});
