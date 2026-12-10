import { describe, expect, it } from "vitest";
import { leggiPdfTabellare } from "@/lib/computo/pdfTabellare";
import { leggiComputoPrimus, type PdfPezzoTesto } from "@/lib/computo/primusPdf";
import { generaDistinta, type VoceComputo } from "@/lib/distinta/generaDistinta";
import { catalogoComeScomposizioni } from "@/lib/distinta/scomposizioniStandard";
import { collegaMateriali } from "@/lib/distinta/collegaArticoli";
import { pianoAcquisti } from "@/lib/distinta/pianoAcquisti";

// Small synthetic layouts reproduce defects discovered in the public originals.
// They do not replace the real-PDF/browser benchmark in scripts/qa-computi-pubblici.mjs.
const p = (x: number, y: number, text: string, right = x + text.length * 4): PdfPezzoTesto => ({ x, y, text, right });
const table = () => [{ page: 1, items: [
  p(130, 800, "COMPUTO METRICO ESTIMATIVO"),
  p(32, 770, "N."), p(77, 770, "Codice"), p(159, 770, "DESCRIZIONE DEI LAVORI"),
  p(309, 770, "U.M."), p(347, 770, "Quantità", 381), p(398, 770, "Prezzo Unitario", 460), p(485, 770, "IMPORTO", 527),
  p(34, 700, "1"), p(60, 700, "E992.4.1.2.2"), p(133, 700, "Struttura su misura"),
  p(317, 680, "a", 322), p(308, 669, "corpo", 331), p(377, 680, "1,00", 394), p(421, 680, "100,00", 461), p(506, 680, "100,00", 547),
  p(34, 620, "2"), p(60, 620, "50.3.GQ4.01"), p(133, 620, "Pozzetto prefabbricato"),
  p(60, 600, "50.3.GQ4.01.C"), p(133, 600, "Dimensioni interne 40x40x40 cm"),
  p(309, 570, "cad"), p(377, 570, "10,00", 394), p(421, 570, "82,48", 461), p(506, 570, "824,80", 547),
  p(133, 500, "TOTALE LAVORI"), p(506, 500, "924,80", 547),
] }];
describe("Difetti riscontrati nei computi pubblici, dicembre 2026", () => {
  it("legge a corpo su due righe, codici alfanumerici e codice variante completo", () => {
    const r = leggiPdfTabellare(table())!;
    expect(r.voci).toHaveLength(2); expect(r.totale_dichiarato).toBe(924.8);
    expect(r.voci[0]).toMatchObject({ codice_tariffa: "E992.4.1.2.2", unita_misura: "a corpo", quantita: 1, importo: 100 });
    expect(r.voci[1]).toMatchObject({ codice_tariffa: "50.3.GQ4.01.C", quantita: 10, importo: 824.8 });
    expect(r.voci[1].descrizione).not.toContain("50.3.GQ4.01");
  });
  it.each(["ora", "cad.mese"])("conserva l'unità %s invece di scartare silenziosamente la voce", unit => {
    const pg = table(); pg[0].items = pg[0].items.map(t => t.text === "cad" ? { ...t, text: unit } : t);
    expect(leggiPdfTabellare(pg)!.voci[1].unita_misura).toBe(unit);
  });
  it("una pagina duplicata non supera la quadratura del totale", () => {
    const pg = table(); expect(leggiPdfTabellare([...pg, { ...pg[0], page: 2 }])).toBeNull();
  });
  it("senza totale verificabile non accetta un estratto parziale", () => {
    const pg = table(); pg[0].items = pg[0].items.filter(t => t.y !== 500);
    expect(leggiPdfTabellare(pg)).toBeNull();
  });
  it("il suffisso tariffa 02 non diventa l'ordine 2 e il piè di pagina vuoto non entra nel codice", () => {
    const items = [p(24,780,"Num.Ord.",57),p(24,770,"TARIFFA"),p(296,765,"par.ug.",318),p(333,765,"lung.",350),p(370,765,"larg.",385),p(404,765,"H/peso",427),p(442,775,"Quantità",470),p(486,765,"unitario",510),p(533,765,"TOTALE",564),
      p(19,670,"1 / 1"),p(65,670,"Demolizione tramezzi"),p(19,660,"02.03.0080.0"),p(19,650,"02"),p(65,650,"di spessore fino a 14 cm"),
      p(235,600,"SOMMANO mq",289),p(462,600,"9,00",476),p(497,600,"15,00",515),p(540,600,"135,00",564),p(19,20,"COMMITTENTE:")];
    const r=leggiComputoPrimus([{page:1,items}]);expect(r.voci).toHaveLength(1);
    expect(r.voci[0]).toMatchObject({numero_ordine:"1",quantita:9,importo:135});
    expect(r.voci[0].codice_tariffa.replace(/\s/g,"")).toBe("02.03.0080.002");
  });
  it("una struttura FV a corpo non aggiunge un modulo alla quantità dei pannelli", () => {
    const voci: VoceComputo[]=[
      {id:"moduli",descrizione_breve:"Fornitura e posa in opera di modulo fotovoltaico monocristallino da 600 W",quantita:224,unita_misura:"n."},
      {id:"struttura",descrizione_breve:"Fornitura e posa in opera di struttura di sostegno per moduli fotovoltaici",quantita:1,unita_misura:"a corpo",a_corpo:true},
    ];
    const r=generaDistinta({voci,scomposizioni:[],riserva:catalogoComeScomposizioni()});
    expect(r.righe.flatMap(m=>m.origini).filter(o=>o.tipo==="computo"&&o.voce_id==="struttura")).toEqual([]);
    expect(r.senzaScomposizione.map(v=>v.id)).toContain("struttura");
    expect(r.righe.find(m=>/Modulo fotovoltaico/.test(m.descrizione))?.quantita_netta).toBe(224);
  });
  it("una distinta aziendale esplicita per l'opera a corpo resta utilizzabile", () => {
    const r=generaDistinta({voci:[{id:"x",codice_prezzario:"STR.1",descrizione_breve:"Struttura di sostegno per moduli fotovoltaici",unita_misura:"a corpo",quantita:1,a_corpo:true}],scomposizioni:[{
      id:"r",attiva:true,nome:"Distinta struttura documentata",codice_prezzario:"STR.1",unita_misura:"a corpo",componenti:[{descrizione:"Profilato in alluminio",unita_misura:"m",quantita_per_unita:100}]
    }],riserva:catalogoComeScomposizioni()});
    expect(r.righe[0]).toMatchObject({quantita_netta:100,unita_misura:"m"});
  });
  it("il modulo da 600 W conserva le prestazioni documentate e non ordina un modello generico da 400–450 W", () => {
    const r=generaDistinta({voci:[{id:"fv",numero_ordine:"182",descrizione_breve:"Fornitura e posa in opera di generatore solare fotovoltaico costituito da moduli fotovoltaici con potenza nominale 600 W",quantita:224,unita_misura:"n."}],scomposizioni:[],riserva:catalogoComeScomposizioni()});
    const m=r.righe.find(x=>/^Modulo fotovoltaico/.test(x.descrizione))!;
    expect(m.quantita_netta).toBe(224);expect(m.specifiche).toContain("600 W");expect(m.specifiche).not.toContain("400-450");
    expect(m.verifica_acquisto?.stato).toBe("da_verificare");
    const materiali=collegaMateriali([m],{articoli:[],listini:[],giaUsati:[]});
    expect(pianoAcquisti(materiali,{magazzino:[],esistenti:[],coperture:[],fasi:[],fornitori:[]})[0].nuovoOrdine).toBeNull();
  });
  it("un quadro su misura non diventa un acquisto generico senza configurazione", () => {
    const r=generaDistinta({voci:[{id:"q",descrizione_breve:"Fornitura e posa in opera di quadro elettrico in lamiera IP55 con apparecchiature da schema",quantita:1,unita_misura:"n."}],scomposizioni:[]});
    expect(r.righe[0].dati_documentali?.specifiche.join(" ")).toContain("IP55");
    expect(r.righe[0].verifica_acquisto?.stato).toBe("da_verificare");
  });
});
