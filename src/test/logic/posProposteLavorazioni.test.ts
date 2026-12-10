import { describe, expect, it } from "vitest";
import { creaLavorazioniDaFontiPos, indicizzaLavorazioniPos, valutaPropostaLavorazionePos, type FonteLavorazionePos } from "@/lib/sicurezza/proposteLavorazioniPos";
import { lavorazioneVuota } from "../../../supabase/functions/_shared/posModello";
import { suggerisciSchedePos, testoRicercaSchedePos } from "../../../supabase/functions/_shared/posSchedeStandard";
import { chiaviFontiLavorazionePos } from "../../../supabase/functions/_shared/posFontiScheda";
const fase = (titolo: string, id = "f1"): FonteLavorazionePos => ({ chiave: `fase:${id}`, titolo, faseId: id });
const fonte = (): FonteLavorazionePos => ({ chiave: "computo:c1:r1", titolo: "Demolizione muratura", computo: { id: "c1", titolo: "Computo contrattuale", voci: [{ id: "r1", titolo: "Demolizione muratura", codice: "A.12", capitolo: "Piano primo", quantita: 25, unita: "mq" }] } });

describe("proposte deterministiche dalle fonti POS", () => {
  it("riusa il catalogo conservativo: proposta singola, ambigua, nessun modello", () => {
    expect(valutaPropostaLavorazionePos(fase("Demolizione controllata"), []).stato).toBe("suggerita");
    const ambigua = valutaPropostaLavorazionePos(fase("Demolizione e posa impianto elettrico"), []);
    expect(ambigua.stato).toBe("ambigua"); expect(ambigua.schede.length).toBeGreaterThan(1);
    for (const t of ["Direzione lavori impianto elettrico", "Sola fornitura di ponteggio", "Trasporto tubazioni", "Attività speciale da precisare"])
      expect(valutaPropostaLavorazionePos(fase(t), []).schede).toEqual([]);
  });
  it("anche il solo titolo importato è una proposta non verificata senza valutazioni inventate", () => {
    const [l] = creaLavorazioniDaFontiPos([{ voce: fase("Attività speciale"), standardId: "" }], [], [], false);
    expect(l).toMatchObject({ titolo: "Attività speciale", origine: "modello", verificata: false, fase_id: "f1", descrizione: "" });
    expect(l.rischi).toBe("");
  });
  it("preserva evidenza tecnica della riga, standard e domande non risposte; non muta la fonte", () => {
    const voce = fonte(), prima = structuredClone(voce);
    const [l] = creaLavorazioniDaFontiPos([{ voce, standardId: "demolizioni", assegnazione: "ditta:Impresa B" }], [], ["Impresa B"], true);
    expect(l).toMatchObject({ verificata: false, origine: "modello", svolgimento: "subappalto", svolgimento_con: "Impresa B", fonti_scheda: { computo: voce.computo, standard: { id: "demolizioni" } } });
    expect(l.fonti_scheda?.quesiti?.every(q => !q.risposta)).toBe(true);
    expect(l.tecnica?.riesaminata).toBe(false);
    expect(chiaviFontiLavorazionePos(l)).toEqual([voce.chiave]);
    l.fonti_scheda!.computo!.voci[0].titolo = "modificata"; expect(voce).toEqual(prima);
  });
  it("non duplica fonti ripetute o già inserite, anche ripetendo l’operazione", () => {
    const selezione = { voce: fonte(), standardId: "demolizioni", assegnazione: "diretto" };
    const prima = creaLavorazioniDaFontiPos([selezione, selezione], [], [], true);
    expect(prima).toHaveLength(1);
    expect(creaLavorazioniDaFontiPos([selezione], prima, [], true)).toEqual([]);
    expect(valutaPropostaLavorazionePos(selezione.voce, prima).collegata).toBe(true);
  });
  it("un titolo simile da un’altra fonte avvisa, ma lascia scegliere attività distinte", () => {
    const esistente = { ...lavorazioneVuota("l1"), titolo: "Demolizione muratura", fase_id: "altra" };
    const analisi = valutaPropostaLavorazionePos(fonte(), [esistente]);
    expect(analisi.collegata).toBe(false); expect(analisi.simili).toEqual([esistente.titolo]);
    expect(creaLavorazioniDaFontiPos([{ voce: fonte(), standardId: "demolizioni" }], [esistente], [], false)).toHaveLength(1);
  });
  it("l’indice riusato equivale alle regole precedenti su20.000righe e500schede senza perdere ordine o avvisi", () => {
    const titoli = ["Demolizione controllata", "Fornitura e posa serramenti", "Direzione lavori impianto elettrico", "Rimozione e posa infissi", "", "  !!!  "];
    const righe = Array.from({ length: 20_000 }, (_, i) => fase(titoli[i % titoli.length], `f${i}`));
    const esistenti = Array.from({ length: 500 }, (_, i) => ({ ...lavorazioneVuota(`l${i}`), titolo: titoli[i % titoli.length], fase_id: `f${i}` }));
    const indice = indicizzaLavorazioniPos(esistenti);
    const attuale = righe.map(v => valutaPropostaLavorazionePos(v, indice));
    const fonti = new Set(esistenti.flatMap(chiaviFontiLavorazionePos));
    const precedente = righe.map(v => {
      const schede = suggerisciSchedePos(v.titolo), titolo = testoRicercaSchedePos(v.titolo);
      return { schede, stato: schede.length === 1 ? "suggerita" : schede.length ? "ambigua" : "senza_modello", collegata: fonti.has(v.chiave),
        simili: esistenti.filter(l => titolo && testoRicercaSchedePos(l.titolo) === titolo && !chiaviFontiLavorazionePos(l).includes(v.chiave)).map(l => l.titolo) };
    });
    expect(attuale).toEqual(precedente);
    expect(attuale[0].simili.length).toBeGreaterThan(1);
    expect(attuale[4].simili).toEqual([]); expect(attuale[5].simili).toEqual([]);
  }, 30_000);

  it("fallisce prima dell’inserimento per assegnazioni, standard o provenienza non validi", () => {
    const valida = { voce: fase("Prima"), standardId: "", assegnazione: "diretto" };
    for (const altra of [
      { voce: fase("Seconda", "f2"), standardId: "", assegnazione: "ditta:Non presente" },
      { voce: fase("Seconda", "f2"), standardId: "inventata", assegnazione: "diretto" },
      { voce: { ...fase("Seconda", "f2"), chiave: "fase:sbagliata" }, standardId: "", assegnazione: "diretto" },
      { voce: fase("Seconda", "f2"), standardId: "" },
    ]) expect(() => creaLavorazioniDaFontiPos([valida, altra], [], [], true)).toThrow();
  });
});
