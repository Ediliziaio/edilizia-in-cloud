import { describe, expect, it } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { analisiVuota, risorsaVuota } from "@/lib/preventivi/analisiCosti";
import { economiaVerificaComputo } from "@/lib/preventivi/economiaVerificaComputo";
import { voceRichiesta } from "@/lib/preventivi/coordinatore/computo";
import type { EsitoVerifica } from "@/lib/preventivi/coordinatore/coordinatore";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";

function prepara() {
  const bozza = bozzaVuota();
  const dati: [string, number, number, string][] = [
    ["Demolizioni", 22, 25, "15"], ["Smaltimento", 1, 300, "180"], ["Idrico", 1, 1600, ""],
    ["Elettrico", 1, 450, "280"], ["Guaina", 6, 35, "20"], ["Pavimento", 6, 80, "50"],
    ["Rivestimento", 20, 75, "45"], ["Sanitari", 1, 1800, "1200"],
  ];
  bozza.voci = dati.map(([descrizione, q, p, costo], i) => ({ ...voceVuota(), id: `voce-${i}`, descrizione,
    quantita: String(q), prezzo: String(p), costo, unita: q === 1 ? "a corpo" : "mq", corpo: q === 1 }));
  const analisi = analisiVuota();
  analisi.voci["voce-2"] = [
    { ...risorsaVuota("materiale"), nome: "Tubazioni", prezzo: "650" },
    { ...risorsaVuota("manodopera"), nome: "Idraulico", prezzo: "400" },
  ];
  const analizzate = bozza.voci.map(v => voceRichiesta(v, true));
  const esito: Pick<EsitoVerifica, "voci" | "profilo"> = {
    voci: bozza.voci.map((v): EsitoVerifica["voci"][number] => ({ voceId: v.id, stato: "manuale", vendita: null, costo: null,
      candidati: [], conflitti: [], proposta: null, avvisi: [], marginePct: null })),
    profilo: { margineObiettivoPct: 30, margineOrigine: "standard", margineAziendaPct: null, margineMinimoPct: 20, listinoPresente: false },
  };
  return { bozza, analisi, analizzate, esito, accettate: new Set<string>(), oggi: "2026-12-02" };
}
describe("economia privata nella verifica prezzi del computo", () => {
  it("include l'idrico da risorse: costo 4360, ricavo 6890, margine 2530 senza appiattire le risorse", () => {
    const input = prepara();
    const prima = JSON.stringify(input.bozza);
    const risultato = economiaVerificaComputo(input);
    expect(risultato).toMatchObject({ ricavo: 6890, costo: 4360, margine: 2530, parziale: false, vociConCosto: 8, vociSenzaCosto: 0 });
    expect(risultato.marginePct).toBeCloseTo(36.7198838897, 8);
    expect(input.bozza.voci[2].costo).toBe("");
    expect(JSON.stringify(input.bozza)).toBe(prima);
  });
  it("conta i costi comuni una volta e rileva un vero sottocosto da risorse", () => {
    const input = prepara();
    input.analisi.generali = [{ ...risorsaVuota("logistica"), nome: "Trasporto comune", prezzo: "100" }];
    expect(economiaVerificaComputo(input)).toMatchObject({ costo: 4460, margine: 2430 });
    input.analisi.voci["voce-2"][1].prezzo = "2000";
    const risultato = economiaVerificaComputo(input);
    expect(risultato.controlli.some(c => c.codice === "sotto_costo" && c.voceId === "voce-2")).toBe(true);
  });
  it("una voce in detrazione è in perdita solo se il prezzo è sotto il costo", () => {
    const input = prepara();
    input.bozza.voci[4].detrazione = true; // 6 mq a 35 €, costo 20: si tolgono 210 € di ricavo e 120 € di costo.
    const risultato = economiaVerificaComputo(input);
    expect(risultato).toMatchObject({ ricavo: 6470, costo: 4120, margine: 2350 });
    expect(risultato.controlli.filter(c => c.codice === "sotto_costo")).toEqual([]);
    input.bozza.voci[4].costo = "50";
    expect(economiaVerificaComputo(input).controlli.filter(c => c.codice === "sotto_costo").map(c => c.voceId)).toEqual(["voce-4"]);
  });
  it("il prezzo manuale non accettato non cambia; selezionarlo cambia solo la proiezione", () => {
    const input = prepara();
    input.esito.voci[2].proposta = { prezzo: 2000, fonte: "Listino ipotetico", suManuale: true };
    expect(economiaVerificaComputo(input)).toMatchObject({ ricavo: 6890, margine: 2530 });
    input.accettate.add("voce-2");
    expect(economiaVerificaComputo(input)).toMatchObject({ ricavo: 7290, costo: 4360, margine: 2930 });
    expect(input.bozza.voci[2]).toMatchObject({ prezzo: "1600", costo: "" });
  });
  it("una proposta superata non entra nel riepilogo", () => {
    const input = prepara();
    input.esito.voci[2].proposta = { prezzo: 2000, fonte: "Listino ipotetico", suManuale: true };
    input.accettate.add("voce-2");
    input.bozza.voci[2].prezzo = "1700";
    expect(economiaVerificaComputo(input)).toMatchObject({ ricavo: 6990, costo: 4360, margine: 2630 });
  });
  it("una risorsa incompleta non sparisce dal ricavo e impedisce il margine definitivo", () => {
    const input = prepara();
    input.analisi.voci["voce-2"][1].prezzo = "";
    expect(economiaVerificaComputo(input)).toMatchObject({ ricavo: 6890, costo: 3960, margine: null,
      marginePct: null, parziale: true, vociConCosto: 7, vociSenzaCosto: 1 });
  });
  it("lo stato legacy in attesa esclude il vecchio costo e non produce un margine definitivo", () => {
    const input = prepara();
    input.bozza.voci[0].progressione_dati = progressioneIniziale({ quantita: "22", vendita: "25", costo: "15" });
    input.bozza.voci[0].progressione_dati.costo = { stato: "attesa_fornitore" };
    expect(economiaVerificaComputo(input)).toMatchObject({ ricavo: 6890, costo: 4030, margine: null, parziale: true, vociSenzaCosto: 1 });
  });
  it.each(["vendita", "quantita"] as const)("%s indicativa resta visibile ma impedisce un margine definitivo", campo => {
    const input = prepara();
    input.bozza.voci[0].progressione_dati = progressioneIniziale({ quantita: "22", vendita: "25", costo: "15" });
    input.bozza.voci[0].progressione_dati[campo] = { stato: "indicativo" };
    expect(economiaVerificaComputo(input)).toMatchObject({ ricavo: 6890, costo: 4360, margine: null,
      marginePct: null, parziale: true, costiParziali: false, commercialeCompleto: false });
    expect(economiaVerificaComputo(input).margini.get("voce-0")).toBeNull();
    input.bozza.voci[0].progressione_dati[campo] = { stato: "confermato" };
    expect(economiaVerificaComputo(input)).toMatchObject({ margine: 2530, commercialeCompleto: true });
  });
});
