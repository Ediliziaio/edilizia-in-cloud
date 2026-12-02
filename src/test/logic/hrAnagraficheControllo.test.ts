import { describe, expect, it } from "vitest";
import {
  analizzaAnagraficheHr,
  etichetteAnagraficheHr,
  type AnalisiAnagraficheHr,
  type ProfiloControlloHr,
} from "@/lib/personale/hrAnagraficheControllo";
import { carattereControlloCF } from "../../../supabase/functions/_shared/italianFiscalValidation";

const COMPANY = "impresa-prova";
const codice = (primi15: string) => primi15 + carattereControlloCF(primi15);
const CF_A = codice("TSTNNA90A41H501");
const CF_B = codice("TSTNNA90A42H501");

function profilo(id: string, extra: Partial<ProfiloControlloHr> = {}): ProfiloControlloHr {
  return {
    id, company_id: COMPANY, nome: "Anna", cognome: "D’Àngelo",
    employee_id: null, matricola: null, codice_fiscale: null,
    data_assunzione: null, data_cessazione: null, attivo: true, reparto: "Ufficio",
    ...extra,
  };
}

function gruppo(analisi: AnalisiAnagraficheHr, tipo: "nome" | "codice_fiscale" | "employee_id") {
  const match = analisi.gruppi.find(g => g.tipo === tipo);
  if (!match) throw new Error(`Gruppo mancante ${tipo}`);
  return match;
}

const storicoA = { data_assunzione: "2020-01-01", data_cessazione: "2020-12-31", attivo: false };
const storicoB = { data_assunzione: "2021-01-01", data_cessazione: "2024-12-31", attivo: false };

describe("confronto dei nominativi e identificativi", () => {
  it("riconosce accenti, apostrofi tipografici, spazi e maiuscole senza inferire identità", () => {
    const a = profilo("a", { nome: "  Ànna   María ", cognome: "D’Àngelo" });
    const b = profilo("b", { nome: "anna maria", cognome: "d ' angelo" });
    const analisi = analizzaAnagraficheHr(COMPANY, [b, a]);
    expect(analisi.gruppi).toHaveLength(1);
    expect(gruppo(analisi, "nome")).toMatchObject({
      stato: "dati_insufficienti",
      evidenze: [{ stato: "dati_insufficienti", motivi: expect.arrayContaining(["Stesso nome e cognome normalizzati."]) }],
    });
    expect(analisi.conteggi).toEqual({ profili: 2, profiliCoinvolti: 2, gruppiOmonimi: 1, gruppiIdentificativi: 0, profiliDaVerificare: 2 });
    expect(analizzaAnagraficheHr(COMPANY, [a, b])).toEqual(analisi);
  });

  it("documenta due codici fiscali validi diversi per omonimi", () => {
    const a = profilo("a", { codice_fiscale: CF_A, employee_id: "dip-a" });
    const b = profilo("b", { codice_fiscale: CF_B, employee_id: "dip-b" });
    const analisi = analizzaAnagraficheHr(COMPANY, [a, b]);
    expect(gruppo(analisi, "nome")).toMatchObject({
      stato: "distinti",
      evidenze: [{ motivi: expect.arrayContaining(["Codici fiscali diversi e validi.", "Collegamento a schede dipendente diverse."]) }],
    });
    expect(analisi.conteggi.profiliDaVerificare).toBe(0);
  });

  it("segnala codici fiscali diversi sullo stesso dipendente anche con periodi separati", () => {
    const a = profilo("a", { ...storicoA, codice_fiscale: CF_A, employee_id: "dip-a" });
    const b = profilo("b", { ...storicoB, codice_fiscale: CF_B, employee_id: "dip-a" });
    const analisi = analizzaAnagraficheHr(COMPANY, [a, b]);
    expect(analisi.gruppi.map(g => g.stato)).toEqual(["da_verificare", "da_verificare"]);
    expect(gruppo(analisi, "employee_id").evidenze[0].motivi).toContain("Gli identificativi sono in conflitto.");
    expect(analisi.conteggi).toMatchObject({ profiliCoinvolti: 2, profiliDaVerificare: 2, gruppiIdentificativi: 1 });
  });

  it("segnala codici fiscali uguali associati a schede dipendente diverse", () => {
    const a = profilo("a", { ...storicoA, codice_fiscale: CF_A, employee_id: "dip-a" });
    const b = profilo("b", { ...storicoB, codice_fiscale: CF_A, employee_id: "dip-b" });
    const analisi = analizzaAnagraficheHr(COMPANY, [a, b]);
    expect(gruppo(analisi, "codice_fiscale")).toMatchObject({
      stato: "da_verificare",
      evidenze: [{ motivi: expect.arrayContaining(["Codice fiscale coincidente e valido.", "Gli identificativi sono in conflitto."]) }],
    });
  });

  it("segnala identificativi coincidenti con nomi diversi senza rendere transitiva l’identità", () => {
    const a = profilo("a", { ...storicoA, codice_fiscale: CF_A });
    const b = profilo("b", { ...storicoB, nome: "Beatrice", codice_fiscale: ` ${CF_A.toLowerCase()} `, employee_id: "dip-a" });
    const c = profilo("c", { ...storicoA, nome: "Claudia", employee_id: "dip-a" });
    const analisi = analizzaAnagraficheHr(COMPANY, [b, c, a]);
    expect(analisi.gruppi.map(g => ({ tipo: g.tipo, profili: g.profili.map(p => p.id), stato: g.stato }))).toEqual([
      { tipo: "codice_fiscale", profili: ["a", "b"], stato: "da_verificare" },
      { tipo: "employee_id", profili: ["b", "c"], stato: "da_verificare" },
    ]);
    for (const g of analisi.gruppi) {
      expect(g.evidenze[0].motivi).toContain("Identificativo condiviso tra profili con nomi diversi.");
      expect(g.id).not.toContain(CF_A);
    }
    expect(analisi.conteggi).toMatchObject({ gruppiOmonimi: 0, gruppiIdentificativi: 2, profiliCoinvolti: 3, profiliDaVerificare: 3 });
  });

  it("riconosce il dato fiscale non valido ripetuto senza usarlo come prova di identità", () => {
    const a = profilo("a", { ...storicoA, codice_fiscale: "00000000000" });
    const b = profilo("b", { ...storicoB, codice_fiscale: "00000000000" });
    const analisi = analizzaAnagraficheHr(COMPANY, [a, b]);
    expect(gruppo(analisi, "codice_fiscale")).toMatchObject({
      stato: "da_verificare", evidenze: [{ motivi: expect.arrayContaining(["Stesso codice fiscale non valido."]) }],
    });
  });

  it("distingue schede e matricole diverse, conservando insufficienza fiscale quando non basta", () => {
    const a = profilo("a", { employee_id: "dip-a", matricola: "10" });
    const b = profilo("b", { employee_id: "dip-b", matricola: "11" });
    expect(gruppo(analizzaAnagraficheHr(COMPANY, [a, b]), "nome")).toMatchObject({
      stato: "dati_insufficienti",
      evidenze: [{ motivi: expect.arrayContaining(["Collegamento a schede dipendente diverse.", "Matricole diverse."]) }],
    });
  });
});

describe("rapporti documentati", () => {
  it("classifica come storico compatibile periodi documentati separati con un identificativo valido condiviso", () => {
    const a = profilo("a", { ...storicoA, codice_fiscale: CF_A, employee_id: "dip-a" });
    const b = profilo("b", { ...storicoB, codice_fiscale: CF_A, employee_id: "dip-a" });
    const analisi = analizzaAnagraficheHr(COMPANY, [b, a]);
    expect(analisi.gruppi.map(g => g.stato)).toEqual(["storico_compatibile", "storico_compatibile", "storico_compatibile"]);
    expect(analisi.conteggi).toMatchObject({ profiliCoinvolti: 2, profiliDaVerificare: 0 });
  });

  it("riconosce una cessazione documentata prima di una nuova assunzione ancora in corso", () => {
    const precedente = profilo("p1", { ...storicoA, codice_fiscale: CF_A });
    const inCorso = profilo("p2", { data_assunzione: "2021-01-01", data_cessazione: null, attivo: true, codice_fiscale: CF_A });
    const analisi = analizzaAnagraficheHr(COMPANY, [inCorso, precedente]);
    expect(gruppo(analisi, "codice_fiscale")).toMatchObject({
      stato: "storico_compatibile",
      evidenze: [{ motivi: expect.arrayContaining(["La cessazione del primo rapporto precede la nuova assunzione."]) }],
    });
    expect(analisi.conteggi.profiliDaVerificare).toBe(0);
  });

  it("richiede entrambe le assunzioni anche quando una cessazione è documentata", () => {
    const precedente = profilo("p1", { ...storicoA, codice_fiscale: CF_A, data_assunzione: null });
    const inCorso = profilo("p2", { data_assunzione: "2021-01-01", attivo: true, codice_fiscale: CF_A });
    expect(gruppo(analizzaAnagraficheHr(COMPANY, [precedente, inCorso]), "codice_fiscale")).toMatchObject({
      stato: "dati_insufficienti",
      evidenze: [{ motivi: expect.arrayContaining(["Servono le date di assunzione di entrambi i rapporti."]) }],
    });
  });

  it("tratta come sovrapposizione anche un solo giorno condiviso", () => {
    const a = profilo("a", { ...storicoA, employee_id: "dip-a" });
    const b = profilo("b", { ...storicoB, employee_id: "dip-a", data_assunzione: storicoA.data_cessazione, data_cessazione: null });
    expect(gruppo(analizzaAnagraficheHr(COMPANY, [a, b]), "nome")).toMatchObject({
      stato: "da_verificare", evidenze: [{ motivi: expect.arrayContaining(["I periodi documentati si sovrappongono."]) }],
    });
  });

  it("non deduce la cessazione da un flag inattivo o da una data di inizio successiva", () => {
    const a = profilo("a", { ...storicoA, employee_id: "dip-a", data_cessazione: null });
    const b = profilo("b", { ...storicoB, employee_id: "dip-a" });
    expect(gruppo(analizzaAnagraficheHr(COMPANY, [a, b]), "employee_id")).toMatchObject({
      stato: "dati_insufficienti", evidenze: [{ motivi: expect.arrayContaining(["Serve la data di cessazione del rapporto iniziato prima."]) }],
    });
  });

  it.each(["2021-02-29", "31/12/2024", "2019-01-01", "0000-01-01"])("segnala la cessazione incoerente %s", data_cessazione => {
    const a = profilo("a", { ...storicoA, codice_fiscale: CF_A });
    const b = profilo("b", { ...storicoB, codice_fiscale: CF_A, data_cessazione });
    expect(gruppo(analizzaAnagraficheHr(COMPANY, [a, b]), "codice_fiscale")).toMatchObject({
      stato: "da_verificare", evidenze: [{ motivi: expect.arrayContaining(["Date del rapporto non valide o in ordine inverso."]) }],
    });
  });
});

describe("ambito ed etichette", () => {
  it("espone una copertura parziale deterministica e mantiene un gruppo grande da verificare", () => {
    const profili = Array.from({ length: 12 }, (_, i) => profilo(`p-${i}`, {
      employee_id: "dip-a", codice_fiscale: CF_A,
      data_assunzione: `${2000 + i}-01-01`, data_cessazione: `${2000 + i}-12-31`, attivo: false,
    }));
    const analisi = analizzaAnagraficheHr(COMPANY, profili);
    expect(analisi).toEqual(analizzaAnagraficheHr(COMPANY, [...profili].reverse()));
    expect(analisi.gruppi).toHaveLength(3);
    for (const gruppo of analisi.gruppi) {
      expect(gruppo).toMatchObject({ coppieTotali: 66, evidenzeComplete: false, stato: "dati_insufficienti" });
      expect(gruppo.evidenze).toHaveLength(50);
      expect(gruppo.evidenze.every(e => e.stato === "storico_compatibile")).toBe(true);
    }
    expect(analisi.conteggi).toMatchObject({ profiliCoinvolti: 12, profiliDaVerificare: 12 });
  });
  it("rifiuta dataset con tenant esterno o mancante e ID profilo assenti o duplicati", () => {
    const a = profilo("a");
    expect(() => analizzaAnagraficheHr(COMPANY, [a, profilo("b", { company_id: "altra" })])).toThrow(/azienda/i);
    expect(() => analizzaAnagraficheHr("", [])).toThrow(/azienda/i);
    expect(() => analizzaAnagraficheHr(COMPANY, [a, profilo(" ")])).toThrow(/ID profilo/i);
    expect(() => analizzaAnagraficheHr(COMPANY, [a, { ...a, nome: "Altra" }])).toThrow(/univoci/i);
  });

  it("non raggruppa nominativi parziali o con nome e cognome diversi", () => {
    const a = profilo("a", { nome: "" });
    const b = profilo("b", { nome: "" });
    const c = profilo("c", { nome: "Anna Maria", cognome: "Verdi" });
    const d = profilo("d", { nome: "Anna", cognome: "Maria Verdi" });
    expect(analizzaAnagraficheHr(COMPANY, [a, b, c, d]).gruppi).toEqual([]);
  });

  it("disambigua gli omonimi con reparto, rapporto e indice stabile sotto riordino senza mostrare identificativi", () => {
    const old = profilo("id-storico", { ...storicoA, codice_fiscale: CF_A, matricola: "segreta", reparto: "Tecnico" });
    const newProfile = profilo("id-attuale", { ...storicoB, codice_fiscale: CF_B, reparto: "Amministrazione" });
    const unrelated = { id: "c", nome: "Bruno", cognome: "Verdi" };
    const labels = etichetteAnagraficheHr([newProfile, old, unrelated]);
    expect(labels).toEqual(etichetteAnagraficheHr([unrelated, old, newProfile]));
    expect(labels.get(old.id)).toBe("Anna D’Àngelo · Tecnico · Dal 01/01/2020 al 31/12/2020 · Profilo 1");
    expect(labels.get(newProfile.id)).toBe("Anna D’Àngelo · Amministrazione · Dal 01/01/2021 al 31/12/2024 · Profilo 2");
    expect(labels.get(unrelated.id)).toBe("Bruno Verdi");
    expect([...labels.values()].join(" ")).not.toMatch(/id-storico|id-attuale|segreta|TSTNNA/);
  });
});
