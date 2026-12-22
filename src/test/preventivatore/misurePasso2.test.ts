import { describe, expect, it } from "vitest";
import {
  applicaDivisione, applicaMisura, applicaNote, applicaProposte, divisioniComputo, noteACorpo, misuraDellaVoce, misurePasso2, motivoDaPasso2, proposteComputo, quantitaVenutaDalPasso2, segnaVociNuove,
  type DatiPasso2, type ModuloEdile,
} from "@/lib/preventivatore/misurePasso2";
import { vociConsigliate, voceDaConsiglio } from "@/lib/preventivatore/vociConsigliate";
import { progressioneIniziale, progressioneVoceSchema } from "@/lib/preventivi/progressioneVoce";

type V = { id: string; descrizione: string; unita_misura: string; capitolo_nome: string; quantita: number | null } & Parameters<typeof applicaMisura>[0];
const voce = (id: string, descrizione: string, unita_misura = "mq", altro: Partial<V> = {}): V => {
  const quantita = altro.quantita === undefined ? 1 : altro.quantita;
  return { id, descrizione, unita_misura, capitolo_nome: "Generale", progressione_dati: progressioneIniziale({ quantita, vendita: 10 }), ...altro, quantita };
};
const q = (modulo: ModuloEdile, dati: DatiPasso2, descrizione: string, unita = "mq", capitolo = "Generale") =>
  misuraDellaVoce({ descrizione, unita_misura: unita, capitolo_nome: capitolo }, misurePasso2(modulo, dati))?.valore ?? null;

const BAGNO: DatiPasso2 = { tipo_intervento: "rifacimento_completo", immobile_superficie_mq: 6, perimetro_ml: 10, altezza_rivestimento_m: 2.2 };
const CASA: DatiPasso2 = { tipo_intervento: "ristrutturazione_completa", immobile_superficie_mq: 100, numero_vani: 4, altezza_media_m: 2.7 };
const TETTO: DatiPasso2 = { tipo_intervento: "rifacimento_completo", superficie_pianta_mq: 100, pendenza_pct: 30, perimetro_ml: 40 };

describe("Bagni", () => {
  it.each([
    ["Fornitura e posa pavimento in gres porcellanato 60x60 cm", 6],
    ["Demolizione e rimozione del pavimento esistente del bagno", 6],
    ["Fornitura e posa massetto di sottofondo", 6],
    ["Fornitura e posa rivestimento pareti in gres porcellanato 30x60 cm fino a 2,2 m", 22],
    // Ambigue o di misura ignota: niente.
    ["Demolizione e rimozione dei rivestimenti esistenti delle pareti del bagno", null],
    ["Fornitura e posa impermeabilizzazione con guaina liquida di pavimento e pareti doccia", null],
    ["Tinteggiatura soffitto e pareti non rivestite con idropittura lavabile", null],
    ["Posa pavimento e rivestimento", null],
    ["Riscaldamento a pavimento elettrico", null],
  ])("%s → %s", (d, atteso) => expect(q("bagni", BAGNO, d)).toBe(atteso));

  it("l'unità deve essere quella della misura", () => {
    expect(q("bagni", BAGNO, "Fornitura e posa piatto doccia a filo pavimento 120x80 cm", "cad")).toBeNull();
    expect(q("bagni", BAGNO, "Fornitura e posa battiscopa in gres", "ml")).toBeNull();
    expect(q("bagni", BAGNO, "Posa pavimento", "a corpo")).toBeNull();
  });
  it("il capitolo decide solo se la descrizione dice il materiale e non dove va", () => {
    expect(q("bagni", BAGNO, "Fornitura piastrelle", "mq", "Rivestimenti")).toBe(22);
    expect(q("bagni", BAGNO, "Fornitura piastrelle", "mq", "Pavimenti e rivestimenti")).toBeNull();
    expect(q("bagni", BAGNO, "Trasporto macerie", "mq", "Pavimenti")).toBeNull();
  });
  it("il rivestimento è al netto di porte e finestre quando la pianta le conosce", () => {
    const m = misurePasso2("bagni", BAGNO, { aperture: [{ larghezzaCm: 80, altezzaCm: 210, davanzaleCm: 0 }] });
    expect(m.valori.rivestimento).toEqual({ valore: 20.32, unita: "mq", stima: false });
  });
  it("senza altezza scritta è una stima; senza misure niente", () => {
    expect(misurePasso2("bagni", { ...BAGNO, altezza_rivestimento_m: null }).valori.rivestimento?.stima).toBe(true);
    expect(misurePasso2("bagni", {}).valori).toEqual({});
    expect(misurePasso2("bagni", { immobile_superficie_mq: 0, perimetro_ml: -3 }).valori).toEqual({});
  });
  it("più bagni: non si sa se la superficie è di uno o di tutti, e lo si dice", () => {
    expect(misurePasso2("bagni", { ...BAGNO, numero_bagni: 2 })).toEqual({ modulo: "bagni", valori: {}, avvisi: ["piu_bagni"] });
  });
  it("vasca in doccia: il pavimento da rifare non è tutto il bagno", () => {
    expect(misurePasso2("bagni", { ...BAGNO, tipo_intervento: "vasca_in_doccia" }).valori).toEqual({});
  });
});

describe("Ristrutturazione", () => {
  it.each([
    ["Fornitura e posa pavimento in gres porcellanato 80x80 cm", 100],
    ["Fornitura e posa massetto di sottofondo", 100],
    ["Rasatura e preparazione delle pareti", 216],
    ["Tinteggiatura di pareti e soffitti con idropittura lavabile", 316],
    ["Tinteggiatura soffitti", 100],
    ["Realizzazione di contropareti in cartongesso", null],
    ["Realizzazione di tramezzi in laterizio forato", null],
    ["Demolizione di tramezzi interni", null],
    ["Controsoffitto in cartongesso", null],
    ["Fornitura e posa pavimento del bagno", null],
    ["Pavimento terrazzo in gres antigelo", null],
    ["Rivestimento pareti cucina", null],
    ["Impianto radiante a pavimento", null],
    ["Tinteggiatura facciata", null],
    ["Tinteggiatura di porte in legno", null],
  ])("%s → %s", (d, atteso) => expect(q("ristrutturazione", CASA, d)).toBe(atteso));

  it("senza vani o altezza le pareti non si stimano", () => {
    expect(q("ristrutturazione", { ...CASA, numero_vani: null }, "Rasatura delle pareti")).toBeNull();
    expect(q("ristrutturazione", { ...CASA, numero_vani: null }, "Posa pavimento")).toBe(100);
  });
  it("parziale: non si sa quanta casa si rifà; facciata e bagno: non è quella superficie", () => {
    expect(misurePasso2("ristrutturazione", { ...CASA, tipo_intervento: "ristrutturazione_parziale" })).toMatchObject({ valori: {}, avvisi: ["ristrutturazione_parziale"] });
    expect(misurePasso2("ristrutturazione", { ...CASA, tipo_intervento: "manutenzione_straordinaria" })).toMatchObject({ valori: {}, avvisi: [] });
    expect(misurePasso2("ristrutturazione", { ...CASA, tipo_intervento: "ristrutturazione_bagno" }).valori).toEqual({});
  });
  it("una voce legata a una stanza misura la stanza, non la casa", () => {
    expect(misuraDellaVoce(voce("a", "Posa pavimento", "mq", { ambiente: "Cucina" }), misurePasso2("ristrutturazione", CASA))).toBeNull();
  });
});

describe("Pavimenti", () => {
  const P: DatiPasso2 = { tipo_intervento: "rifacimento", immobile_superficie_mq: 80 };
  it.each([
    ["Fornitura e posa pavimento flottante in laminato", "mq", "Pavimenti", 80],
    ["Fornitura e posa gres effetto legno 20x120 cm", "mq", "Pavimenti", 80],
    ["Fornitura e posa massetto autolivellante", "mq", "Rimozioni e sottofondi", 80],
    ["Rimozione pavimento esistente in ceramica", "mq", "Rimozioni e sottofondi", null],
    ["Fornitura e posa battiscopa in gres", "ml", "Finiture e accessori", null],
    ["Fornitura e posa battiscopa in gres", "mq", "Pavimenti", null],
    ["Fornitura e posa soglia in marmo", "cad", "Finiture e accessori", null],
    ["Rivestimento scala in marmo", "mq", "Pavimenti", null],
  ])("%s (%s) → %s", (d, u, c, atteso) => expect(q("pavimenti", P, d, u, c)).toBe(atteso));
  it("pareti: la superficie è di rivestimento; verde e scale: non è una posa", () => {
    expect(q("pavimenti", { ...P, modello_snapshot: { modelId: "pareti" } }, "Posa rivestimento in gres")).toBe(80);
    expect(q("pavimenti", { ...P, modello_snapshot: { modelId: "giardino" } }, "Posa pavimento")).toBeNull();
  });
});

describe("Tetti", () => {
  it.each([
    ["Fornitura e posa manto di copertura in tegole", "mq", 104.4],
    ["Fornitura e posa guaina impermeabile traspirante", "mq", 104.4],
    ["Fornitura e posa isolamento in lana di roccia spessore 12 cm", "mq", 104.4],
    ["Fornitura e posa listelli e controlistelli", "mq", 104.4],
    ["Rimozione del manto di copertura esistente e smaltimento", "mq", 104.4],
    ["Fornitura e posa grondaie in rame", "ml", 40],
    ["Fornitura e posa pluviale in rame", "cad", 4],
    ["Fornitura e posa grondaie e pluviali in rame", "ml", null],
    ["Fornitura e posa pluviali in rame", "ml", null],
    ["Fornitura e posa colmo ventilato", "ml", null],
    ["Ponteggio perimetrale fino alla gronda", "ml", null],
    ["Bonifica e smaltimento copertura in eternit", "mq", null],
    ["Isolamento del solaio sottotetto", "mq", null],
  ])("%s (%s) → %s", (d, u, atteso) => expect(q("tetti", TETTO, d, u)).toBe(atteso));
  it("superficie scritta e falda calcolata che non coincidono: si dice, non si sceglie", () => {
    expect(misurePasso2("tetti", { ...TETTO, immobile_superficie_mq: 104.4 }).valori.falda).toEqual({ valore: 104.4, unita: "mq", stima: false });
    const m = misurePasso2("tetti", { ...TETTO, immobile_superficie_mq: 140 });
    expect(m.valori.falda).toBeUndefined();
    expect(m.avvisi).toEqual(["falda_discordante"]);
  });
  it("pendenza vuota non vale zero; tetto parziale niente", () => {
    expect(misurePasso2("tetti", { superficie_pianta_mq: 100 }).valori.falda).toBeUndefined();
    expect(misurePasso2("tetti", { superficie_pianta_mq: 100, pendenza_pct: 0 }).valori.falda?.valore).toBe(100);
    expect(misurePasso2("tetti", { ...TETTO, tipo_intervento: "rifacimento_parziale" })).toMatchObject({ valori: {}, avvisi: ["tetto_parziale"] });
  });
});

describe("Impianti e piscine", () => {
  it("elettrico: solo la voce che conta luci e prese insieme", () => {
    const e = { numero_punti: 60 };
    expect(q("elettrico", e, "Punto luce/presa sottotraccia", "cad")).toBe(60);
    expect(q("elettrico", e, "Fornitura e posa punti elettrici", "cad")).toBe(60);
    expect(q("elettrico", e, "Fornitura e posa punto luce interrotto sottotraccia", "cad")).toBeNull();
    expect(q("elettrico", e, "Fornitura e posa punto presa 10/16 A sottotraccia", "cad")).toBeNull();
  });
  it("clima: unità interne, non quelle esterne né le staffe", () => {
    const c = { numero_unita_interne: 3 };
    expect(q("climatizzazione", c, "Fornitura e posa unità interna split a parete 9000 BTU", "cad")).toBe(3);
    expect(q("climatizzazione", c, "Fornitura e posa unità esterna multisplit", "cad")).toBeNull();
    expect(q("climatizzazione", c, "Fornitura e posa climatizzatore monosplit 12000 BTU completo", "cad")).toBeNull();
    expect(q("climatizzazione", c, "Fornitura e posa staffe unità interna", "cad")).toBeNull();
  });
  it("termoidraulico: radiatori, non valvole né termoarredi", () => {
    const i = { numero_terminali: 8 };
    expect(q("termoidraulico", i, "Fornitura e posa radiatore in alluminio", "cad")).toBe(8);
    expect(q("termoidraulico", i, "Valvola termostatica per radiatore", "cad")).toBeNull();
    expect(q("termoidraulico", i, "Fornitura e posa termostato ambiente", "cad")).toBeNull();
  });
  it("piscine: la copertura sì, il rivestimento della vasca no", () => {
    const p = { immobile_superficie_mq: 32 };
    expect(q("piscine", p, "Fornitura e posa copertura isotermica")).toBe(32);
    expect(q("piscine", p, "Fornitura e posa rivestimento in mosaico")).toBeNull();
    expect(q("piscine", p, "Fornitura e posa copertura isotermica", "corpo")).toBeNull();
  });
});

describe("Due voci sulla stessa superficie", () => {
  const m = misurePasso2("ristrutturazione", CASA);
  it("due pose di pavimento si dividono la casa: nessuna delle due la prende tutta", () => {
    const voci = [voce("a", "Fornitura e posa parquet"), voce("b", "Fornitura e posa pavimento in gres")];
    expect(proposteComputo(voci, m)).toEqual([]);
  });
  it("massetto, fornitura e posa sono lavori diversi: la prendono tutti", () => {
    const voci = [voce("a", "Massetto di sottofondo"), voce("b", "Fornitura pavimento in gres"), voce("c", "Posa pavimento in gres")];
    expect(proposteComputo(voci, m).map((p) => p.proposta.valore)).toEqual([100, 100, 100]);
  });
  it("una variante opzionale non conta come doppione", () => {
    const voci = [voce("a", "Posa pavimento in gres"), voce("b", "Posa pavimento in parquet", "mq", { opzionale: true })];
    expect(proposteComputo(voci, m).map((p) => p.id)).toEqual(["a"]);
  });
});

describe("Proposte per le voci già scritte", () => {
  const m = misurePasso2("bagni", BAGNO);
  it("propone solo le vuote e quelle ferme a 1, col vecchio e il nuovo", () => {
    const voci = [
      voce("a", "Posa pavimento", "mq", { quantita: null }),
      voce("b", "Posa rivestimento pareti"),
      voce("c", "Massetto", "mq", { quantita: 6.6 }),
    ];
    expect(proposteComputo(voci, m).map((p) => [p.id, p.prima, p.proposta.valore, p.motivo])).toEqual([["a", null, 6, "vuota"], ["b", 1, 22, "uno"]]);
  });
  it("non tocca le voci con le misure scritte riga per riga né quelle a corpo", () => {
    const aCorpo = voce("b", "Posa pavimento");
    aCorpo.progressione_dati = { ...aCorpo.progressione_dati!, basePrezzo: "corpo" };
    expect(proposteComputo([voce("a", "Posa pavimento", "mq", { misure: [{ descrizione: "", parti: 1, lunghezza: 1, larghezza: 1, altezza: null }] }), aCorpo], m)).toEqual([]);
  });
  it("applica solo quelle confermate, lascia identiche le altre e non cambia l'originale", () => {
    const voci = [voce("a", "Posa pavimento", "mq", { quantita: null }), voce("b", "Posa rivestimento pareti")];
    const [prima] = proposteComputo(voci, m);
    const dopo = applicaProposte(voci, [prima]);
    expect(dopo[0].quantita).toBe(6);
    expect(dopo[0].progressione_dati?.quantita.stato).toBe("confermato");
    expect(dopo[1]).toBe(voci[1]);
    expect(voci[0].quantita).toBeNull();
    expect(applicaProposte([{ ...voci[0], quantita: 4 }], [prima])[0].quantita).toBe(4);
  });
  it("una voce vecchia senza progressione prende la quantità e nient'altro", () => {
    const v = voce("a", "Posa pavimento", "mq", { progressione_dati: null });
    expect(applicaProposte([v], proposteComputo([v], m))[0]).toEqual({ ...v, quantita: 6 });
  });
});

describe("Provenienza: le misure cambiano dopo", () => {
  const m = misurePasso2("bagni", BAGNO);
  const dalPasso2 = applicaMisura(voce("a", "Posa pavimento"), misuraDellaVoce(voce("a", "Posa pavimento"), m)!);
  it("sta nel motivo della quantità, valido per lo schema che si salva", () => {
    expect(dalPasso2.progressione_dati?.quantita.motivo).toBe("Dal passo 2: pavimento 6 m²");
    expect(progressioneVoceSchema.parse(dalPasso2.progressione_dati)).toEqual(dalPasso2.progressione_dati);
    expect(quantitaVenutaDalPasso2(dalPasso2)).toBe(6);
    expect(proposteComputo([dalPasso2], m)).toEqual([]);
  });
  it("superficie corretta al passo 2: si ripropone; quantità corretta a mano: no", () => {
    const nuove = misurePasso2("bagni", { ...BAGNO, immobile_superficie_mq: 7.5 });
    expect(proposteComputo([dalPasso2], nuove)).toMatchObject([{ prima: 6, motivo: "cambiata", proposta: { valore: 7.5 } }]);
    expect(proposteComputo([{ ...dalPasso2, quantita: 6.6 }], nuove)).toEqual([]);
  });
  it("legge anche i decimali e non tocca un motivo scritto da qualcuno", () => {
    const p = { grandezza: "falda" as const, valore: 104.4, unita: "mq" as const, stima: true };
    expect(motivoDaPasso2(p)).toBe("Dal passo 2: falda 104,4 m²");
    expect(quantitaVenutaDalPasso2(applicaMisura(voce("a", "Manto"), p))).toBe(104.4);
    const v = voce("a", "Manto");
    v.progressione_dati = { ...v.progressione_dati!, quantita: { stato: "attesa_misura", motivo: "Aspetto il rilievo" } };
    expect(applicaMisura(v, p).progressione_dati?.quantita).toEqual({ stato: "confermato", motivo: "Aspetto il rilievo" });
  });
  it("segna solo le voci nuove che hanno proprio quella quantità", () => {
    const vecchia = voce("v", "Massetto", "mq", { quantita: 6 });
    const dopo = segnaVociNuove([vecchia], [vecchia, voce("n", "Posa pavimento", "mq", { quantita: 6 }), voce("x", "Posa rivestimento pareti", "mq", { quantita: 20 })], m);
    expect(dopo.map((v) => v.progressione_dati?.quantita.motivo ?? null)).toEqual([null, "Dal passo 2: pavimento 6 m²", null]);
    expect(dopo[0]).toBe(vecchia);
    const uguali = [vecchia];
    expect(segnaVociNuove([vecchia], uguali, m)).toBe(uguali);
  });
});

describe("Avvisi che diventano voci", () => {
  const listino = [
    { id: "p", descrizione: "Fornitura e posa ponteggio perimetrale", unita_misura: "corpo", prezzo_unitario: 1500, costo_materiali: 500, costo_manodopera: 400, capitolo_nome: "Rimozioni e opere provvisionali" },
    { id: "a", descrizione: "Bonifica e smaltimento amianto", unita_misura: "mq", prezzo_unitario: 35, costo_materiali: 5, costo_manodopera: 15, capitolo_nome: "Bonifica e smaltimento amianto" },
  ];
  const misure = misurePasso2("tetti", TETTO);
  const ids = (dati: { amianto?: boolean; accessibile?: boolean }, voci: string[], modulo: ModuloEdile = "tetti") => vociConsigliate(modulo, dati, voci.map((descrizione) => ({ descrizione }))).map((c) => c.id);

  it("tetti: amianto solo se c'è, ponteggio e linea vita sempre, e mai quello che c'è già", () => {
    expect(ids({ amianto: true }, [])).toEqual(["bonifica-amianto", "smaltimento-amianto", "ponteggio", "linea-vita"]);
    expect(ids({ amianto: false }, ["Nolo ponteggio di facciata"])).toEqual(["linea-vita"]);
    expect(ids({ amianto: true }, ["Bonifica e smaltimento amianto", "Ponteggio", "Linee vita certificate"])).toEqual([]);
  });
  it("bagno accessibile: maniglioni, piatto a filo, sanitari; il wc sospeso normale non basta", () => {
    expect(ids({ accessibile: true }, ["Fornitura e posa wc sospeso con sedile rallentato", "Fornitura e posa piatto doccia in resina 120x80 cm"], "bagni")).toEqual(["maniglioni", "piatto-filo", "sanitari-accessibili"]);
    expect(ids({ accessibile: true }, ["Fornitura e posa piatto doccia a filo pavimento 120x80 cm"], "bagni")).toEqual(["maniglioni", "sanitari-accessibili"]);
    expect(ids({ accessibile: false }, [], "bagni")).toEqual([]);
  });
  it("«escluso ponteggio» non è un ponteggio; «compreso» lo copre ma non è la voce da aggiungere", () => {
    const [ponteggio] = vociConsigliate("tetti", {}, []);
    const rifacimento = (nota: string) => ({ ...listino[0], id: "r", descrizione: `Rifacimento copertura ${nota} ponteggio` });
    expect(ids({}, ["Rifacimento copertura escluso ponteggio"])).toContain("ponteggio");
    expect(ids({}, ["Rifacimento copertura compreso ponteggio"])).not.toContain("ponteggio");
    expect(voceDaConsiglio(ponteggio, [rifacimento("escluso"), rifacimento("compreso")], misure, [])).toMatchObject({ prezzo_unitario: 0 });
    expect(voceDaConsiglio(ponteggio, [rifacimento("escluso"), listino[0]], misure, [])).toMatchObject({ listino_voce_id: "p" });
  });
  it("dal listino col suo prezzo; altrimenti libera, senza prezzo", () => {
    const [bonifica, , ponteggio, lineaVita] = vociConsigliate("tetti", { amianto: true }, []);
    expect(voceDaConsiglio(ponteggio, listino, misure, [])).toMatchObject({ prezzo_unitario: 1500, quantita: 1, listino_voce_id: "p", capitolo_nome: "Rimozioni e opere provvisionali" });
    expect(voceDaConsiglio(lineaVita, listino, misure, [])).toMatchObject({ prezzo_unitario: 0, quantita: 1, unita_misura: "corpo" });
    // Quanto amianto c'è non si sa: la quantità resta da definire.
    expect(voceDaConsiglio(bonifica, listino, misure, [])).toMatchObject({ prezzo_unitario: 35, quantita: null, unita_misura: "mq" });
  });
});

describe("Un numero solo per più voci", () => {
  const punti = (n: number) => misurePasso2("elettrico", { numero_punti: n });
  const luce = voce("l", "Fornitura e posa punto luce deviato", "cad"), presa = voce("p", "Fornitura e posa punto presa 10/16 A", "cad");
  const altre = [voce("q", "Quadro elettrico", "cad"), voce("d", "Punto dati con presa RJ45", "cad")];
  it("chiede come dividere i punti fra luci e prese, senza proporre un numero", () => {
    const voci = [luce, presa, ...altre];
    expect(proposteComputo(voci, punti(48))).toEqual([]);
    expect(divisioniComputo(voci, punti(48))).toMatchObject([{ grandezza: "punti", totale: 48, disponibile: 48, voci: [{ id: "l" }, { id: "p" }] }]);
  });
  it("scrive solo le parti decise, poi non richiede; se il totale cambia richiede", () => {
    const voci = [luce, presa, ...altre];
    const dopo = applicaDivisione(voci, divisioniComputo(voci, punti(48))[0], { l: 47, p: 1, q: 9 });
    expect(dopo.map((v) => v.quantita)).toEqual([47, 1, 1, 1]);
    expect(dopo[2]).toBe(voci[2]);
    expect(quantitaVenutaDalPasso2(dopo[0])).toBe(47);
    expect(progressioneVoceSchema.safeParse(dopo[0].progressione_dati).success).toBe(true);
    expect(divisioniComputo(dopo, punti(48))).toEqual([]);
    expect(divisioniComputo(dopo, punti(50))[0].voci.map((v) => v.prima)).toEqual([47, 1]);
  });
  it("le quantità scritte a mano si tolgono dal totale e non si toccano", () => {
    const [d] = divisioniComputo([{ ...luce, quantita: 30 }, presa], punti(48));
    expect(d).toMatchObject({ disponibile: 18, voci: [{ id: "p" }] });
    expect(divisioniComputo([{ ...luce, quantita: 48 }, presa], punti(48))).toEqual([]);
  });
  it("con la voce che tiene insieme luci e prese resta la proposta di prima", () => {
    const voci = [voce("i", "Punto luce/presa", "cad"), luce];
    expect(divisioniComputo(voci, punti(48))).toEqual([]);
    expect(proposteComputo(voci, punti(48)).map((p) => p.proposta.valore)).toEqual([48]);
  });
  it("vale per split e radiatori, anche se divisi per stanza; uno solo resta una proposta", () => {
    const split = [voce("a", "Unità interna split 9000 BTU", "cad"), voce("b", "Unità interna split 12000 BTU", "cad")];
    const clima = misurePasso2("climatizzazione", { numero_unita_interne: 4 });
    expect(divisioniComputo(split, clima)).toHaveLength(1);
    expect(divisioniComputo(split.slice(0, 1), clima)).toEqual([]);
    const radiatori = [voce("a", "Radiatore in alluminio", "cad", { ambiente: "Cucina" }), voce("b", "Radiatore in alluminio", "cad", { ambiente: "Camera" })];
    expect(divisioniComputo(radiatori, misurePasso2("termoidraulico", { numero_terminali: 9 }))).toHaveLength(1);
  });
});

describe("Voci a corpo: la misura va nella descrizione", () => {
  const piscina = (mq: number) => misurePasso2("piscine", { immobile_superficie_mq: mq });
  const copertura = voce("a", "Fornitura e posa copertura isotermica", "corpo");
  it("quantità e unità restano quelle, la descrizione dice quanto comprende", () => {
    const note = noteACorpo([copertura], piscina(32.5));
    const [dopo] = applicaNote([copertura], note);
    expect(dopo).toEqual({ ...copertura, descrizione: "Fornitura e posa copertura isotermica (32,5 m²)" });
    expect(noteACorpo([dopo], piscina(32.5))).toEqual([]);
    expect(noteACorpo([dopo], piscina(40))[0].dopo).toBe("Fornitura e posa copertura isotermica (40 m²)");
  });
  it("niente se la misura è già scritta, se è una stima, o se due voci fanno lo stesso lavoro", () => {
    expect(noteACorpo([{ ...copertura, descrizione: "Copertura isotermica da 28 mq" }], piscina(32))).toEqual([]);
    expect(noteACorpo([voce("g", "Posa grondaie in rame", "corpo")], misurePasso2("tetti", TETTO))).toEqual([]);
    expect(noteACorpo([copertura, { ...copertura, id: "b" }], piscina(32))).toEqual([]);
  });
  it("i pezzi si scrivono come numero", () => {
    expect(noteACorpo([voce("r", "Radiatori in alluminio", "a corpo")], misurePasso2("termoidraulico", { numero_terminali: 9 }))[0].dopo).toBe("Radiatori in alluminio (n. 9)");
  });
});
