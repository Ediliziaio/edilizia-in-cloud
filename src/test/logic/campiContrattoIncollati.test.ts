/** I campi personalizzati: nomi, contratto incollato, valori sul documento, testi copiati (22/12/2026). */
import { describe, expect, it } from "vitest";
import {
  RIGA_DA_COMPILARE, automaticoProposto, campiContratto, campiNonValidi, nomeDelCampo, riempiAMano, riempiAutomatici,
  segnapostiRimasti, soloCampiCompilati, trasformaPunti, trovaPuntiDaCompilare,
} from "@/lib/condizioni/campi";
import { valoriPerIlDocumento } from "../../../supabase/functions/_shared/campiContratto";
import { segnaCampiNonValidi, conClausoleDelDocumento } from "@/lib/fea/clausoleDelDocumento";
import { applicaMergeTagModulo } from "@/lib/mergeTagsModuli";
import { articoliContratto, valoriCampiDelContratto, type DatiContrattoSubappalto } from "@/lib/subappaltatori/contrattoSubappaltoHtml";

const CONTRATTO = [
  "<p>Tra l'impresa e il sig. __________, per l'appartamento sito in ____________.</p>",
  "<p>I lavori iniziano il ………… e durano ____ giorni.</p>",
  "<p>La penale giornaliera è di € ______ per ogni giorno. Acconto [importo acconto].</p>",
].join("");

describe("il nome dice il tipo", () => {
  it("accenti, spazi e tipo", () => {
    expect(nomeDelCampo("Penale giornaliera", "importo")).toBe("importo_penale_giornaliera");
    expect(nomeDelCampo("Unità immobiliare")).toBe("unita_immobiliare");
    expect(nomeDelCampo("Data inizio", "data")).toBe("data_inizio");
    expect(nomeDelCampo("Millesimi", "numero")).toBe("num_millesimi");
    expect(campiContratto(`{{contratto.${nomeDelCampo("Data di nascita", "testo")}}}`)[0].tipo).toBe("testo");
    expect(nomeDelCampo("!!!")).toBe("");
  });
});

describe("un contratto incollato", () => {
  it("trova i punti vuoti, col tipo giusto", () => {
    const p = trovaPuntiDaCompilare(CONTRATTO);
    expect(p.map((x) => x.tipo)).toEqual(["testo", "testo", "data", "numero", "importo", "importo"]);
    expect(p.map(automaticoProposto).slice(0, 2)).toEqual(["cliente.nome_completo", "cantiere.indirizzo"]);
  });
  it("propone nomi che si capiscono", () => {
    const p = trovaPuntiDaCompilare("<p>Il sig. ______ consegna l'appartamento in ______ entro il ………… e versa € ______ di acconto, con penale di € ______.</p>");
    expect(p.slice(2).map((x) => nomeDelCampo(x.etichetta, x.tipo))).toEqual(["data_consegna_appartamento", "importo_acconto", expect.stringMatching(/^importo_.*penale$/)]);
  });
  it("li trasforma senza toccare il resto", () => {
    const p = trovaPuntiDaCompilare(CONTRATTO);
    const html = trasformaPunti(CONTRATTO, p.map((x) => ({ ...x, nome: automaticoProposto(x) ?? nomeDelCampo(x.etichetta, x.tipo) })));
    expect(trovaPuntiDaCompilare(html)).toEqual([]);
    expect(html).toContain("il sig. {{cliente.nome_completo}}, per");
    expect(campiContratto(html)).toHaveLength(4);
    expect(html.replace(/\{\{[^}]*\}\}/g, "#")).toBe("<p>Tra l'impresa e il sig. #, per l'appartamento sito in #.</p><p>I lavori iniziano il # e durano # giorni.</p><p>La penale giornaliera è di € # per ogni giorno. Acconto #.</p>");
  });
  it("un testo senza buchi non propone niente", () => {
    expect(trovaPuntiDaCompilare("<p>Il cliente paga entro 30 giorni... poi si vede. Vedi art. 3.</p>")).toEqual([]);
  });
});

describe("i valori cambiano da appartamento ad appartamento", () => {
  const testo = "<p>Unità {{contratto.unita}}, penale € {{contratto.importo_penale}}, inizio {{contratto.data_inizio}}</p>";
  const pdf = (valori: Record<string, string>) => applicaMergeTagModulo(testo, { contrattoValori: valori } as never);
  it("stesso modello, due documenti diversi", () => {
    expect(pdf({ unita: "Int. 4", importo_penale: "1250,5", data_inizio: "2027-02-01" })).toContain("Unità Int. 4, penale € 1.250,50, inizio 01/02/2027");
    expect(pdf({ unita: "Int. 5", importo_penale: "80", data_inizio: "2027-03-15" })).toContain("Unità Int. 5, penale € 80,00, inizio 15/03/2027");
  });
  it("quello che manca è una riga da riempire e ferma la firma", () => {
    const html = pdf({ unita: "Int. 4" });
    expect(html).not.toContain("{{");
    expect(html.split(RIGA_DA_COMPILARE)).toHaveLength(3);
    expect(campiNonValidi(testo, { unita: "Int. 4" })).toEqual([]);
  });
  it("un valore non può portare codice nel documento", () => {
    expect(valoriPerIlDocumento("{{contratto.nota}}", { nota: "<img src=x onerror=1>" }).nota).not.toContain("<img");
  });
  it("chi manda in firma si ferma solo per un dato scritto male, non per un campo vuoto", async () => {
    const r = await conClausoleDelDocumento(async () => { pdf({ unita: "Int. 4" }); return "ok"; });
    expect(r.campiNonValidi).toEqual([]);
    const sbagliata = await conClausoleDelDocumento(async () => { pdf({ data_inizio: "31/02/2027" }); return "ok"; });
    expect(sbagliata.campiNonValidi).toHaveLength(1);
    expect(segnaCampiNonValidi).toBeTypeOf("function");
  });
});

describe("i documenti che tengono una copia del testo", () => {
  it("riempie quello che sa e lascia in vista il resto", () => {
    const t = riempiAutomatici("Per {{cliente.nome_completo}}: {{contratto.importo_penale}}, {{preventivo.data}}", { quote: { client_name: "Mario Rossi" } });
    expect(t).toBe("Per Mario Rossi: {{contratto.importo_penale}}, {{preventivo.data}}");
    expect(segnapostiRimasti(t)).toEqual(["contratto.importo_penale", "preventivo.data"]);
    expect(riempiAMano(t, { "contratto.importo_penale": "100", "preventivo.data": "01/02/2027" })).toBe("Per Mario Rossi: 100,00 €, 01/02/2027");
  });
  it("chi non può riscrivere può compilare, e solo quello", () => {
    const prima = "Penale {{contratto.importo_penale}} (al giorno).";
    expect(soloCampiCompilati(prima, "Penale 100,00 € (al giorno).")).toBe(true);
    expect(soloCampiCompilati(prima, "Nessuna penale.")).toBe(false);
    expect(soloCampiCompilati("Testo fisso.", "Testo cambiato.")).toBe(false);
  });
});

describe("subappalto", () => {
  const dati = {
    numero: "1", dataStipula: "2027-01-10", committente: { ragioneSociale: "Impresa Prova", partitaIva: "", indirizzo: "", rappresentante: "" },
    subappaltatore: { ragioneSociale: "Ditta Prova", partitaIva: "", indirizzo: "" }, commessa: { codice: "C1", descrizione: "", indirizzoCantiere: "Via Prova 1", cliente: "" },
    descrizioneLavori: "", importo: 1000, oneriSicurezza: 0, ritenutaPct: 5, elencoLavori: [],
    clausoleArchivio: [{ titolo: "Penale speciale", testo: "In {{cantiere.indirizzo}} la penale è {{contratto.importo_penale}}, polizza {{contratto.polizza}}." }],
  } as unknown as DatiContrattoSubappalto;
  it("i campi escono compilati, e mai come {{…}}", () => {
    const valoriCampi = valoriCampiDelContratto({ articoli_personalizzati: { __valori_campi: JSON.stringify({ importo_penale: "50" }) } });
    const art = articoliContratto({ ...dati, valoriCampi }).find((a) => a.titolo === "Penale speciale");
    expect(art?.paragrafi).toEqual([`In Via Prova 1 la penale è 50,00 €, polizza ${RIGA_DA_COMPILARE}.`]);
    expect(articoliContratto({ ...dati, campiGrezzi: true }).find((a) => a.titolo === "Penale speciale")?.paragrafi[0]).toContain("{{contratto.polizza}}");
  });
});
