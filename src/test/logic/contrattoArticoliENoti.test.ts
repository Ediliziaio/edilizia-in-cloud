/** Dati già noti, «Dividi in articoli», contratti da modello e condizioni d'acquisto (22/12/2026). */
import { beforeEach, describe, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { dividiInArticoli } from "@/lib/condizioni/dividiArticoli";
import { articoliDelModello } from "@/lib/condizioni/articoliDelModello";
import { condizioniDellOrdine } from "@/lib/condizioni/perDocumento";
import { htmlDelModello } from "@/lib/condizioni/archivio";
import { campiNonValidi, etichettaDelCampo, gruppoDelCampo, valoriConNoti } from "@/lib/condizioni/campi";
import { datiContrattoLavoro, datiContrattoManutenzione } from "@/lib/contratti/contrattiDaModello";
import { creaPdfOperativo } from "@/lib/documentiOperativi/pdf";
import { corpoDocumento, type DocumentoOperativo } from "@/lib/documentiOperativi/modello";

const INTERO = { titolo: "Contratto Rossi", testo: '<p><strong>Condizioni generali</strong></p><p>Tra le parti.</p><h2>ART. 1 OGGETTO</h2><p>Lavori in {{contratto.cantiere_comune}}.</p><ul><li>uno</li></ul><h3>Dettaglio</h3><p>x</p><h2>ART. 2 PENALE</h2><p>Come da art. 1 del presente contratto, che resta valido in ogni sua parte e per tutta la durata dei lavori concordati fra le parti qui sopra.</p><h2>Clausole da approvare</h2><p>Artt. 1 e 2</p>', vessatoria: false };

describe("dati già noti", () => {
  it("prende il cantiere dal preventivo, e quello scritto a mano vince anche se vuoto", () => {
    const p = { cantiere_indirizzo: "Via Roma 1", cantiere_citta: "Lecco", cantiere_provincia: "LC", cantiere_cap: "23900", cliente_citta: "Milano" };
    expect(valoriConNoti({ cantiere_cap: "" }, p)).toMatchObject({ cantiere_comune: "Lecco", cantiere_provincia: "LC", cantiere_cap: "" });
  });
  it("non mescola mai la via del cantiere col comune del cliente", () => {
    expect(valoriConNoti({}, { cantiere_indirizzo: "Via Roma 1", cliente_citta: "Milano" })).not.toHaveProperty("cantiere_comune");
    expect(valoriConNoti({}, { cliente_indirizzo: "Via Po 2", cliente_citta: "Milano" })).toMatchObject({ cantiere_comune: "Milano" });
  });
  it("vuoto va bene, sbagliato no", () => {
    expect(campiNonValidi("{{contratto.data_inizio}} {{contratto.catasto_foglio}}", {})).toEqual([]);
    expect(campiNonValidi("{{contratto.data_inizio}}", { data_inizio: "31/02/2027" })).toHaveLength(1);
  });
  it("nomi e gruppi si capiscono", () => {
    expect(etichettaDelCampo("tecnico_pratica")).toBe("Tecnico che segue la pratica");
    expect(["cantiere_cap", "catasto_foglio", "pratica_edilizia", "data_inizio", "penale_dal_giorno", "data_sottoscrizione", "colore"].map(gruppoDelCampo))
      .toEqual(["Cantiere", "Catasto", "Pratica edilizia", "Tempi", "Penali e importi", "Firma", "Altri dati"]);
  });
});

describe("dividi in articoli", () => {
  it("taglia ai titoli senza perdere niente: il PDF resta identico", () => {
    const pezzi = dividiInArticoli(INTERO)!;
    expect(pezzi.map((c) => c.titolo).slice(1)).toEqual(["ART. 1 OGGETTO", "ART. 2 PENALE", "Clausole da approvare"]);
    expect(pezzi[1].testo).toContain("<h3>Dettaglio</h3>");
    const pulito = (h: string) => h.replace(/\s+/g, " ").trim();
    expect(pulito(htmlDelModello({ clausole: pezzi }))).toBe(pulito(htmlDelModello({ clausole: [INTERO] })));
  });
  it("un articolo solo, o un testo senza titoli, non si divide", () => {
    expect(dividiInArticoli({ titolo: "", testo: "<h2>ART. 1 OGGETTO</h2><p>x</p>" })).toBeNull();
    expect(dividiInArticoli({ titolo: "Pagamenti", testo: "<p>30 giorni</p><p>data fattura</p>" })).toBeNull();
  });
});

describe("manutenzione e lavoro", () => {
  it("riempie quello che sa, lascia le righe dove non sa, non numera due volte", () => {
    const r = articoliDelModello({ clausole: [{ ...INTERO, vessatoria: true }] }, { dati: {}, valori: { cantiere_comune: "Lecco" } });
    expect(r.articoli.find((a) => a.titolo === "Oggetto")?.paragrafi[0]).toBe("Lavori in Lecco.");
    expect(articoliDelModello({ clausole: [INTERO] }, { dati: {} }).articoli.map((a) => a.paragrafi.join(" ")).join(" ")).toMatch(/Lavori in _+\./);
    expect(JSON.stringify(r)).not.toContain("{{");
  });
  it("il canone esce solo a chi può vedere gli importi", () => {
    const contratto = { nome_contratto: "Caldaia", data_inizio: "2027-01-10", data_scadenza: null as string | null, importo_canone: 120 as number | null, tipo_fatturazione: "annuale", rinnovo_automatico: false };
    const impianto = { tipo_impianto: "Caldaia", marca: null as string | null, modello: null as string | null, matricola: null as string | null, customer: { first_name: "Mario", last_name: "Rossi" } };
    expect(datiContrattoManutenzione({ contratto, impianto, conImporto: true }).documento.economico.righe[0].valore).toContain("120");
    expect(datiContrattoManutenzione({ contratto, impianto, conImporto: false }).documento.economico.righe[0].valore).toBe("__________");
    expect(datiContrattoManutenzione({ contratto, impianto, conImporto: false }).iniziali).toEqual({ data_inizio: "2027-01-10" });
    // Un canone non ancora scritto resta da riempire: «0,00 €» su un contratto da firmare direbbe che è gratis.
    const senzaCanone = datiContrattoManutenzione({ contratto: { ...contratto, importo_canone: null }, impianto, conImporto: true });
    expect(senzaCanone.documento.economico.righe[0].valore).toBe("__________");
    expect(senzaCanone.iniziali).toEqual({ data_inizio: "2027-01-10" });
    expect(datiContrattoLavoro({ nome: "Anna", cognome: "Bianchi", codice_fiscale: "CF", data_assunzione: "2027-01-11" }).iniziali)
      .toEqual({ codice_fiscale: "CF", codice_fiscale_lavoratore: "CF", data_assunzione: "2027-01-11", data_inizio: "2027-01-11" });
    expect(datiContrattoLavoro({ nome: "Anna", cognome: "Bianchi" }).documento.committente.nome).toBe("Anna Bianchi");
  });
  it("del rinnovo dice solo che è previsto, come la spunta della scheda: mai che è automatico", () => {
    const contratto = { nome_contratto: "Caldaia", data_inizio: "2027-01-10", data_scadenza: "2028-01-09", importo_canone: 120, tipo_fatturazione: "annuale" };
    const righe = (rinnovo_automatico: boolean) => datiContrattoManutenzione({ contratto: { ...contratto, rinnovo_automatico }, impianto: null, conImporto: true }).documento.cantiere;
    expect(righe(true)).toContainEqual(["Rinnovo", "previsto"]);
    expect(righe(false).map(([nome]) => nome)).not.toContain("Rinnovo");
  });
});

describe("condizioni d'acquisto", () => {
  const azienda = { id: "a", name: "Prova srl" } as never;
  const ordine = { tipo: "materiali", numero: "ODA-1", destinatario: { nome: "Ferramenta" }, righe: [{ descrizione: "Viti", unita: "pz", quantita: 1, prezzo: 1, iva: 22 }] } as unknown as DocumentoOperativo;
  beforeEach(() => rpc.mockReset());
  it("escono sull'ordine, col numero compilato e i vuoti a righe", async () => {
    rpc.mockResolvedValue({ data: [{ id: "m", nome: "Acquisti", ambito: "acquisto", predefinito: true, attivo: true, versione: 1, clausole: [{ titolo: "Consegna", testo: "<p>Per l'ordine {{preventivo.numero}} entro {{contratto.giorni}}.</p>" }] }], error: null });
    const testo = await condizioniDellOrdine(ordine, azienda);
    expect(testo).toMatch(/ODA-1 entro _+\./);
    expect(corpoDocumento({ ...ordine, condizioniContratto: testo }, azienda)).toContain("Condizioni generali d’acquisto");
    const pdf = creaPdfOperativo({ ...ordine, condizioniContratto: testo }, azienda).output();
    expect(pdf).toMatch(/condizioni generali/i);
    expect(creaPdfOperativo(ordine, azienda).output()).not.toMatch(/condizioni generali/i);
  });
  it("senza modello predefinito, senza funzione o su un rapportino non cambia niente; un guasto si dice", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await condizioniDellOrdine(ordine, azienda)).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await condizioniDellOrdine(ordine, azienda)).toBeNull();
    rpc.mockClear();
    expect(await condizioniDellOrdine({ ...ordine, tipo: "trasporti" } as DocumentoOperativo, azienda)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
    await expect(condizioniDellOrdine(ordine, azienda)).rejects.toThrow("riprova");
  });
});
