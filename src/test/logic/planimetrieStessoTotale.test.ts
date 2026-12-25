/**
 * Una pianta, un totale solo (22/12/2026).
 *
 * Nel giro completo la stessa proposta valeva 11.120 € nell'editor, «Da definire» nella scheda e 2.380 €
 * nel computo: ogni pagina prendeva righe e prezzi per conto suo. Qui la stessa pianta passa da tutte le
 * strade e il conto deve tornare: editor, scheda, computo della variante, computo dalla pianta,
 * esportazione PDF/Excel, offerta, «Prima e dopo» e previsione dei lavori.
 */
import { describe, expect, it } from "vitest";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
import type { Elemento, Planimetria } from "../../../shared/planimetrie/modello.ts";
import { predisponiImpianti } from "../../../shared/planimetrie/predisponiImpianti.ts";
import { calcolaVoce, type VoceEditor } from "@/lib/computo/editorNativo";
import { misureDalProgetto, vociInizialiDaPianta, type OrigineComputoPianta } from "@/lib/computo/computoDallaPianta";
import { preparaComputoPlanimetria } from "@/lib/planimetrie/computoPlanimetriaExport";
import { costoDellaProposta } from "@/lib/planimetrie/costoProposta";
import { offertaVariante } from "@/lib/planimetrie/offertaVariante";
import { previsioneLavori } from "@/lib/planimetrie/previsioneLavori";
import { avanzamento, chiaveLavoro, lavoriDaPianta } from "@/lib/planimetrie/primaEDopo";
import { conPrezziProposti, FONTE_INDICATIVA, FONTI_VUOTE, proponiPrezzo, REGOLE_LAVORAZIONI, type FontiPrezzi } from "@/lib/planimetrie/prezziProposti";
import { computoStudio, importiLavorazioni, studioVariante, vociNelTotale } from "@/lib/planimetrie/studioImmobiliare";

const oggetto = (id: string, tipo: string, x: number, y: number, stato = "esistente") =>
  ({ id, tipo, posizione: { x, y }, rotazione: 0, larghezza: 60, profondita: 50, altezza: 80, stato, origine: "rilevata" }) as unknown as Elemento;
const rett = (x: number, y: number, l: number, h: number) => [{ x, y }, { x: x + l, y }, { x: x + l, y: y + h }, { x, y: y + h }];

/** Ristrutturazione con un po' di tutto: demolizioni, impianti, radiante, finiture, bagno, strutture ed esterni. */
function ristrutturazione(piano = "pt"): Planimetria {
  const d = piantaCollaudoConVariante(), livello = d.livelli[0];
  livello.id = piano;
  // Oggi: un bagno e due termosifoni. Nel progetto i termosifoni e il bidet spariscono.
  livello.fatto.elementi = [
    oggetto("wc1", "wc", 60, 640), oggetto("bidet1", "bidet", 130, 640), oggetto("lav1", "lavabo", 60, 480),
    oggetto("rad1", "termosifone", 40, 200), oggetto("rad2", "termosifone", 880, 200), oggetto("divano1", "divano", 200, 100),
  ];
  const p = livello.proposte[0];
  p.elementi = structuredClone(livello.fatto.elementi.filter(e => ["wc1", "lav1"].includes(e.id)));
  // Una parete ancora da classificare: la demolizione resta sospesa dappertutto.
  livello.fatto.muri = livello.fatto.muri.map(m => m.id === "t4" ? { ...m, funzioneDaVerificare: true } : m);
  p.muri = p.muri.map(m => m.id === "t4" ? { ...m, stato: "da_demolire", funzioneDaVerificare: true } : m);
  p.pacchettiLocali = { l1: { voci: ["posa", "fornitura", "pareti", "soffitto"], sfrido: 10 }, l3: { voci: ["rivestimento", "smaltimento"], sfrido: 10 } };
  const con = predisponiImpianti(p).stato;
  livello.proposte[0] = {
    ...p, ...con, id: "A", nome: "Variante A",
    elementi: [...con.elementi, oggetto("scala1", "scala", 300, 300, "nuovo"), oggetto("pergola1", "pergola", -300, 300, "nuovo"),
      oggetto("armadio1", "armadio", 700, 300, "nuovo"), oggetto("lampione1", "lampione", -200, 900, "nuovo")],
    aree: [{ id: "prato1", tipo: "prato", contorno: rett(-600, 800, 500, 400), stato: "nuovo" }],
  } as typeof p;
  return d;
}

const LISTINO: FontiPrezzi = {
  ...FONTI_VUOTE,
  listino: [{ descrizione: "Nuovo tramezzo in laterizio", unita: "mq", prezzo: 71.35, codice: "TR.01" }] as FontiPrezzi["listino"],
};

const nelTotale = (voci: VoceEditor[]) => voci.filter(v => !v.opzionale)
  .reduce((s, v) => s + (calcolaVoce(v).importo ?? 0), 0);

function tuttiITotali(d: Planimetria, fonti: FontiPrezzi) {
  const livello = d.livelli[0];
  const righe = conPrezziProposti(studioVariante(d, "A").righe, fonti);
  const origine: OrigineComputoPianta = { id: "00000000-0000-4000-8000-000000000001", livelloId: livello.id, propostaId: "A", titolo: "Prova", versione: 1 };
  const fonte = { planimetriaId: origine.id, versione: 1, varianteId: "A" };
  const pronte = righe.filter(r => r.quantita !== null);
  return {
    righe,
    editor: importiLavorazioni(vociNelTotale(righe)).importo!,
    computoDellaVariante: nelTotale(computoStudio(fonte, "Prova", righe, true, false).voci),
    computoDallaPianta: nelTotale(vociInizialiDaPianta(misureDalProgetto(d, origine, fonti), 1)),
    esportazione: preparaComputoPlanimetria(d, { varianteId: "A", versione: 1, includiPrezzi: true, fontiPrezzi: fonti }).totale!,
    offerta: offertaVariante(pronte, {}, new Map()).totale,
    primaEDopo: lavoriDaPianta(d, livello.id, "A", undefined, fonti).totale,
    previsione: previsioneLavori(righe).lavori,
    confrontoProposte: costoDellaProposta(d, d, "progetto:A", r => conPrezziProposti(r, fonti) as typeof r)!.dopo!,
  };
}

describe("la stessa pianta ha lo stesso totale ovunque", () => {
  for (const [nome, piano, fonti] of [
    ["coi prezzi indicativi", "pt", FONTI_VUOTE],
    ["col listino dell'azienda", "pt", LISTINO],
    ["quando il nome del piano ha un trattino", "piano-terra-1", FONTI_VUOTE],
  ] as const) {
    it(nome, () => {
      const { righe, editor, ...altri } = tuttiITotali(ristrutturazione(piano), fonti);
      expect(righe.length).toBeGreaterThan(30);
      expect(editor).toBeGreaterThan(20_000);
      for (const [dove, totale] of Object.entries(altri)) {
        expect(Math.abs(totale - editor), `${dove}: ${totale} invece di ${editor}`).toBeLessThan(0.5);
      }
    });
  }

  it("ci sono dentro radiante, tubi, cavi, rimozioni, strutture ed esterni, ognuno una volta sola", () => {
    const d = ristrutturazione();
    const origine: OrigineComputoPianta = { id: "00000000-0000-4000-8000-000000000001", livelloId: "pt", propostaId: "A", titolo: "Prova", versione: 1 };
    const voci = vociInizialiDaPianta(misureDalProgetto(d, origine, FONTI_VUOTE), 1);
    const con = (testo: RegExp) => voci.filter(v => testo.test(v.descrizione));
    expect(con(/radiante/i).length).toBeGreaterThan(0);
    expect(con(/cavo|corrugato/i).length).toBeGreaterThan(0);
    expect(con(/tubo|tubazion/i).length).toBeGreaterThan(0);
    expect(con(/^Rimozione: /).reduce((n, v) => n + calcolaVoce(v).quantita!, 0)).toBe(3); // due termosifoni e il bidet
    expect(con(/Pergola/i)).toHaveLength(1);
    expect(con(/Prato/i)).toHaveLength(1);
    // Il divano si sposta, non si smonta: niente voce. L'armadio nuovo è una fornitura da quotare.
    expect(con(/divano/i)).toEqual([]);
    expect(con(/armadio/i).map(v => v.prezzo)).toEqual([""]);
    // Ogni punto luce sta nella sua stanza, con la sua quantità: uno per oggetto disegnato.
    const luci = misureDalProgetto(d, origine, FONTI_VUOTE).filter(m => /Punto luce/.test(m.nome) && !m.soloEsistente);
    const disegnate = d.livelli[0].proposte[0].elementi.filter(e => e.tipo === "punto_luce");
    expect(luci.map(m => m.quantita)).toEqual(disegnate.map(() => 1));
    const stanze = lavoriDaPianta(d, "pt", "A", undefined, FONTI_VUOTE).stanze.flatMap(s => s.lavori.filter(l => /Punto luce/.test(l.descrizione)).map(l => [s.stanza, l.quantita]));
    expect(con(/Punto luce/).map(v => [v.descrizione.split(" — ")[1], calcolaVoce(v).quantita]).sort()).toEqual(stanze.sort());
    // Lo stesso oggetto non compare due volte.
    const chiavi = voci.flatMap(v => v.misure.map(m => m.dallaPianta?.chiave));
    expect(new Set(chiavi).size).toBe(chiavi.length);
  });

  it("la parete ancora da classificare è sospesa in ogni conto, e il lavoro resta in elenco", () => {
    const d = ristrutturazione(), origine: OrigineComputoPianta = { id: "00000000-0000-4000-8000-000000000001", livelloId: "pt", propostaId: "A", titolo: "Prova", versione: 1 };
    const riga = conPrezziProposti(studioVariante(d, "A").righe).find(r => r.id === "t4")!;
    expect(riga).toMatchObject({ quantita: null, quantificazioneSospesa: true });
    const misura = misureDalProgetto(d, origine, FONTI_VUOTE).find(m => m.oggetto?.id === "t4" && m.nome === riga.descrizione)!;
    expect(misura).toMatchObject({ quantita: null, quantificazioneSospesa: true });
    // La misura letta dal disegno si vede, senza finire nel totale.
    expect(misura.calcolo).toContain("Letta dal disegno: 3,1 m × 2,7 m");
    const lavoro = lavoriDaPianta(d, "pt", "A", undefined, FONTI_VUOTE).stanze.flatMap(s => s.lavori).find(l => l.genere === "demolizione" && l.daQuantificare)!;
    expect(lavoro).toMatchObject({ importo: 0, prezzo: null });
    // Classificata, entra dappertutto con la stessa cifra.
    const prima = tuttiITotali(d, FONTI_VUOTE).editor;
    for (const stato of [d.livelli[0].fatto, d.livelli[0].proposte[0]]) {
      stato.muri = stato.muri.map(m => m.id === "t4" ? { ...m, funzioneDaVerificare: false } : m);
    }
    const { righe: _r, editor, ...altri } = tuttiITotali(d, FONTI_VUOTE);
    expect(editor).toBeGreaterThan(prima + 100);
    for (const totale of Object.values(altri)) expect(Math.abs(totale - editor)).toBeLessThan(0.5);
  });

  it("chi non può vedere gli importi non li riceve da nessuna strada", () => {
    const d = ristrutturazione();
    const origine: OrigineComputoPianta = { id: "00000000-0000-4000-8000-000000000001", livelloId: "pt", propostaId: "A", titolo: "Prova", versione: 1 };
    expect(vociInizialiDaPianta(misureDalProgetto(d, origine), 1).every(v => !v.prezzo)).toBe(true);
    const c = preparaComputoPlanimetria(d, { varianteId: "A", versione: 1, includiPrezzi: false, fontiPrezzi: FONTI_VUOTE });
    expect(c.totale).toBeNull();
    expect(c.capitoli.flatMap(x => x.righe).every(r => !r.prezzo)).toBe(true);
  });

  it("i prezzi messi da noi si riconoscono in ogni documento", () => {
    const d = ristrutturazione();
    const c = preparaComputoPlanimetria(d, { varianteId: "A", versione: 1, includiPrezzi: true, fontiPrezzi: FONTI_VUOTE });
    expect(c.avvisi.some(a => a.includes("prezzi indicativi"))).toBe(true);
    const righe = conPrezziProposti(studioVariante(d, "A").righe);
    const offerta = offertaVariante(righe, {}, new Map());
    expect(offerta.daConfermare).toBe(offerta.righe.filter(r => r.fonte === FONTE_INDICATIVA).length);
    expect(offerta.daConfermare).toBeGreaterThan(10);
  });

  it("i lavori di stanza nascono quotati, con fornitura e posa separate che insieme fanno la tariffa del pavimento", () => {
    const d = ristrutturazione();
    d.livelli[0].proposte[0].pacchettiLocali = { l1: { voci: ["posa", "fornitura", "pareti", "soffitto", "massetto", "rimozione", "smaltimento", "elettrico"], sfrido: 10 } };
    const righe = conPrezziProposti(studioVariante(d, "A").righe).filter(r => r.riferimento?.id === "l1" && r.id.startsWith("pacchetto-"));
    const prezzo = (codice: string) => righe.find(r => r.id.endsWith(`-${codice}`))?.prezzo?.importo;
    expect(prezzo("posa")! + prezzo("fornitura")!).toBe(REGOLE_LAVORAZIONI.pavimento.indicativo);
    expect([prezzo("massetto"), prezzo("rimozione"), prezzo("soffitto")]).toEqual([24, 18, 9]);
    // Quello che si valuta sul posto resta da quotare: nessuna cifra inventata.
    expect([prezzo("smaltimento"), prezzo("elettrico")]).toEqual([undefined, undefined]);
    // Il materiale scelto cambia l'ordine di grandezza della fornitura.
    const parquet = { id: "pacchetto-l1-fornitura", descrizione: "Fornitura pavimento «Parquet rovere» — Soggiorno", unita: "m²" as const };
    expect(proponiPrezzo(parquet, FONTI_VUOTE)?.importo).toBe(55);
  });

  it("ogni lavoro di «Prima e dopo» ha la sua spunta", () => {
    const r = lavoriDaPianta(ristrutturazione(), "pt", "A", undefined, FONTI_VUOTE);
    const chiavi = r.stanze.flatMap(s => s.lavori.map(l => chiaveLavoro(s.stanza, l)));
    expect(chiavi.filter((c, i) => chiavi.indexOf(c) !== i)).toEqual([]);
    expect(avanzamento(r, new Set(chiavi))).toMatchObject({ percentoLavori: 100, percento: 100 });
  });
});
