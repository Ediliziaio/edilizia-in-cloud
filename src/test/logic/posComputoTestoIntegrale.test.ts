import { describe, expect, it } from "vitest";
import { leggiComputoPerPos } from "../../../supabase/functions/_shared/posComputo";
import { MAX_CARATTERI_DESCRIZIONE_COMPUTO_POS as MAX, chiaveDescrizioneAccorpamentoPos, normalizzaFontiSchedaPos, testoIntegraleVoceComputoPos, type FontiSchedaPos, type VoceComputoPos } from "../../../supabase/functions/_shared/posFontiScheda";
import { lavorazioneVuota, normalizzaPos, posVuoto } from "../../../supabase/functions/_shared/posModello";
import { suggerisciSchedePos } from "../../../supabase/functions/_shared/posSchedeStandard";
const voce = (id = "v1", descrizione = "Posa di serramenti nella zona A"): VoceComputoPos => ({ id, titolo: descrizione.trim().slice(0, 320), descrizione_integrale: descrizione, codice: "A.1", capitolo: "Piano primo", unita: "mq", quantita: 12.75 });
const gruppo = (n = 2): FontiSchedaPos => ({ standard: { id: "serramenti", versione: 1 }, computo: { id: "c1", titolo: "Computo di prova", voci: Array.from({ length: n }, (_, i) => voce(`v${i}`)) }, accorpamento: { versione: 1, fase: "Serramenti piano primo", zona: "Zona A", modalita: "Posa con attrezzatura prevista nel POS", confermato: true } });
function db(righe: Record<string, unknown>[]) {
  const ranges: number[][] = [], scopes: Array<[string, unknown]> = [];
  const from = () => {
    const q = { select: () => q, in: () => q, order: () => q, limit: () => q, eq: (k: string, v: unknown) => { scopes.push([k, v]); return q; },
      maybeSingle: async () => ({ data: { id: "c1", titolo: "Computo", stato: "contrattuale" }, error: null as null }),
      range: async (a: number, b: number) => { ranges.push([a, b]); return { data: righe.slice(a, b + 1), error: null as null }; } };
    return q;
  };
  return { from, ranges, scopes };
}

describe("testo integrale delle fonti computo POS", () => {
  it("legge oltre320 caratteri conservando a capo e testo fino all’ultima parola significativa", async () => {
    const descrizione = `  Specifiche generali\n${"Opere del lotto A. ".repeat(40)}\nFornitura e posa serramenti FINE-INTEGRALE  `;
    const fake = db([{ id: "v1", descrizione_estesa: descrizione, descrizione_breve: "Sintesi breve", quantita: 12.75, unita_misura: "mq" }]);
    const { fonte } = await leggiComputoPerPos(fake, "azienda", "ordine", true);
    expect(fonte?.voci).toHaveLength(1); const v = fonte!.voci[0];
    expect(v.titolo).toHaveLength(320); expect(v.descrizione_integrale).toBe(descrizione);
    expect(testoIntegraleVoceComputoPos(v)).toBe(descrizione);
    expect(suggerisciSchedePos(v.titolo)).toEqual([]);
    expect(suggerisciSchedePos(testoIntegraleVoceComputoPos(v)!)).toEqual(expect.arrayContaining([expect.objectContaining({ id: "serramenti" })]));
    expect(fake.scopes).toContainEqual(["company_id", "azienda"]); expect(fake.scopes).toContainEqual(["order_id", "ordine"]);
  });
  it("gestisce descrizione estesa vuota usando la breve, senza perdere la riga", async () => {
    const { fonte } = await leggiComputoPerPos(db([{ id: "v1", descrizione_estesa: "  \n ", descrizione_breve: "Posa serramenti" }]), "a", "o", true);
    expect(fonte!.voci[0].descrizione_integrale).toBe("Posa serramenti");
  });
  it("al limite conserva tutto, oltre limite espone il blocco e il conteggio senza inventare un integrale tagliato", async () => {
    const a = "A".repeat(MAX), b = "B".repeat(MAX + 1);
    const { fonte } = await leggiComputoPerPos(db([{ id: "v1", descrizione_estesa: a }, { id: "v2", descrizione_estesa: b }]), "a", "o", true);
    expect(testoIntegraleVoceComputoPos(fonte!.voci[0])).toBe(a);
    const eccedente = fonte!.voci[1];
    expect(eccedente).toMatchObject({ descrizione_oltre_limite: true, caratteri_descrizione: MAX + 1 });
    expect(eccedente.descrizione_integrale).toBeUndefined(); expect(testoIntegraleVoceComputoPos(eccedente)).toBeNull();
  });
  it("fonti storiche sotto320 restano utilizzabili e normalizzate identiche; a320 serve rilettura", () => {
    const storico = { computo: { id: "c1", titolo: "Computo", voci: [{ id: "v1", titolo: "Serramenti", codice: "A", capitolo: "Piano1", quantita: 1, unita: "mq" }] } };
    expect(normalizzaFontiSchedaPos(storico)).toEqual(storico);
    expect(testoIntegraleVoceComputoPos(storico.computo.voci[0])).toBe("Serramenti");
    expect(testoIntegraleVoceComputoPos({ ...storico.computo.voci[0], titolo: "A".repeat(319) })).toHaveLength(319);
    expect(testoIntegraleVoceComputoPos({ ...storico.computo.voci[0], titolo: "A".repeat(320) })).toBeNull();
  });
  it("conserva il testo integrale attraverso normalizzaPos, serializzazione e rilettura senza mutare l’originale", () => {
    const descrizione = `\n  ${"Contenuto completo con quantità 12,75 e negazione senza demolizioni. ".repeat(70)} FINE-ROUNDTRIP  \n`;
    const l = { ...lavorazioneVuota("l1"), titolo: "Serramenti", verificata: true, fonti_scheda: { computo: { id: "c1", titolo: "Computo", voci: [voce("v1", descrizione)] } } };
    const p = { ...posVuoto(), lavorazioni: [l] }, originale = JSON.stringify(p);
    const riletta = normalizzaPos(JSON.parse(JSON.stringify(normalizzaPos(p))));
    expect(riletta.lavorazioni[0].fonti_scheda!.computo!.voci[0].descrizione_integrale).toBe(descrizione);
    expect(riletta.lavorazioni[0].verificata).toBe(true); expect(JSON.stringify(p)).toBe(originale);
  });
  it("normalizzazione di un integrale eccessivo non lo tronca silenziosamente", () => {
    const f = { computo: { id: "c1", titolo: "Computo", voci: [voce("v1", "X".repeat(MAX + 3))] } };
    const v = normalizzaFontiSchedaPos(f)!.computo!.voci[0];
    expect(v.descrizione_integrale).toBeUndefined(); expect(v.caratteri_descrizione).toBe(MAX + 3); expect(v.descrizione_oltre_limite).toBe(true);
    expect(testoIntegraleVoceComputoPos(v)).toBeNull();
  });
  it("un nuovo campo integrale malformato non viene reinterpretato come titolo storico completo", () => {
    const nonValida = { ...voce(), descrizione_integrale: null as null };
    const f = { computo: { id: "c1", titolo: "Computo", voci: [nonValida] } };
    const normalizzata = normalizzaFontiSchedaPos(f)!.computo!.voci[0];
    expect(testoIntegraleVoceComputoPos(normalizzata)).toBeNull();
    expect(() => normalizzaFontiSchedaPos({ ...gruppo(), computo: { id: "c1", titolo: "Computo", voci: [nonValida, voce("v2")] } })).toThrow(/descrizioni complete/);
  });
  it("un contatore che attesta testo mancante non viene eliminato accettando un falso integrale", () => {
    const parziale = { ...voce(), caratteri_descrizione: 1000 };
    expect(testoIntegraleVoceComputoPos(parziale)).toBeNull();
    const f = { computo: { id: "c1", titolo: "Computo", voci: [parziale] } };
    expect(() => normalizzaFontiSchedaPos(f)).toThrow(/lunghezza dichiarata/);
    expect(() => normalizzaFontiSchedaPos({ ...gruppo(), computo: { id: "c1", titolo: "Computo", voci: [parziale, voce("v2")] } })).toThrow(/lunghezza dichiarata/);
  });
  it("non scarta contatori o marker malformati per trasformare una fonte non disponibile in integrale", () => {
    for (const caratteri_descrizione of ["1000", 0, -1, 1.5, Number.NaN]) {
      const malformata = { ...voce(), caratteri_descrizione };
      expect(testoIntegraleVoceComputoPos(malformata as unknown as VoceComputoPos)).toBeNull();
      expect(() => normalizzaFontiSchedaPos({ computo: { id: "c1", titolo: "Computo", voci: [malformata] } })).toThrow(/conteggio.*formato/);
    }
    for (const descrizione_oltre_limite of ["true", "false", 1, null]) {
      const malformata = { ...voce(), descrizione_oltre_limite };
      expect(testoIntegraleVoceComputoPos(malformata as unknown as VoceComputoPos)).toBeNull();
      expect(() => normalizzaFontiSchedaPos({ computo: { id: "c1", titolo: "Computo", voci: [malformata] } })).toThrow(/segnale.*formato/);
    }
    expect(normalizzaFontiSchedaPos({ computo: { id: "c1", titolo: "Computo", voci: [{ ...voce(), descrizione_oltre_limite: false }] } })!.computo!.voci[0].descrizione_integrale).toBe(voce().descrizione_integrale);
  });
  it("paginazione completa include testo della riga oltre la prima pagina", async () => {
    const righe = Array.from({ length: 1_001 }, (_, i) => ({ id: `v${i}`, descrizione_estesa: `${"Specifiche del lotto. ".repeat(30)} FINE-${i}` }));
    const fake = db(righe), { fonte } = await leggiComputoPerPos(fake, "a", "o", true);
    expect(fake.ranges).toEqual([[0, 999], [1000, 1999]]); expect(fonte!.voci).toHaveLength(1_001);
    expect(fonte!.voci[1_000].descrizione_integrale).toBe(righe[1_000].descrizione_estesa);
  });
});

describe("metadati espliciti degli accorpamenti POS", () => {
  it("conserva contesto confermato, tutte le fonti e quantità distinte nel round-trip, senza sommarle", () => {
    const f = gruppo(20); f.computo!.voci.forEach((v, i) => { v.quantita = i + .125; });
    const normalizzata = normalizzaFontiSchedaPos(JSON.parse(JSON.stringify(f)))!;
    expect(normalizzata).toEqual(f); expect(normalizzata.computo!.voci.map(v => v.quantita)).toEqual(f.computo!.voci.map(v => v.quantita));
    expect(normalizzata.accorpamento).toEqual(f.accorpamento);
  });
  it("rifiuta esplicitamente21fonti per un gruppo nuovo, preservando il tetto storico per i legacy", () => {
    expect(() => normalizzaFontiSchedaPos(gruppo(21))).toThrow(/2 a 20/);
    const legacy = gruppo(21); delete legacy.accorpamento;
    expect(normalizzaFontiSchedaPos(legacy)!.computo!.voci).toHaveLength(20);
  });
  it("rifiuta perdita di righe, duplicati e testi incompleti nei nuovi gruppi", () => {
    const duplicate = gruppo(); duplicate.computo!.voci[1].id = duplicate.computo!.voci[0].id;
    const persa = gruppo(); persa.computo!.voci[1].titolo = "";
    const incompleta = gruppo(); delete incompleta.computo!.voci[1].descrizione_integrale; incompleta.computo!.voci[1].titolo = "A".repeat(320);
    const eccedente = gruppo(); eccedente.computo!.voci[1] = voce("v2", "A".repeat(MAX + 1));
    for (const f of [duplicate, persa, incompleta, eccedente]) expect(() => normalizzaFontiSchedaPos(f)).toThrow();
  });
  it("non perde metadati con versione sconosciuta e rifiuta capitoli differenti o potenzialmente tagliati", () => {
    const futura = { ...gruppo(), accorpamento: { ...gruppo().accorpamento, versione: 2 } };
    expect(() => normalizzaFontiSchedaPos(futura)).toThrow(/Versione/);
    expect(() => normalizzaFontiSchedaPos({ ...gruppo(), accorpamento: {} })).toThrow(/Versione/);
    const diversa = gruppo(); diversa.computo!.voci[1].capitolo = "Piano secondo";
    expect(() => normalizzaFontiSchedaPos(diversa)).toThrow(/stesso capitolo/);
    const normalizzata = gruppo(); normalizzata.computo!.voci[1].capitolo = " PIANO   PRIMO ";
    expect(normalizzaFontiSchedaPos(normalizzata)!.accorpamento).toBeDefined();
    const lunga = gruppo(); lunga.computo!.voci.forEach(v => { v.capitolo = "A".repeat(180); });
    expect(() => normalizzaFontiSchedaPos(lunga)).toThrow(/capitolo.*incompleto/);
  });
  it("richiede un riferimento standard e versione strutturalmente validi nei nuovi gruppi", () => {
    const assente = gruppo(); delete assente.standard;
    expect(() => normalizzaFontiSchedaPos(assente)).toThrow(/scheda standard/);
    for (const standard of [{ id: "", versione: 1 }, { id: "serramenti", versione: 0 }, { id: "serramenti", versione: 1.5 }, { id: "A".repeat(65), versione: 1 }])
      expect(() => normalizzaFontiSchedaPos({ ...gruppo(), standard })).toThrow(/scheda standard/);
  });
  it("un prefisso storico319 seguito da spazio e clausole diverse non viene accorpato come testo completo", () => {
    const prefisso = "A".repeat(319);
    const vecchioLettore = [" esclusa la posa", " compresa la posa"].map((coda, i) => ({ id: `v${i}`, titolo: (prefisso + coda).trim().slice(0, 320), codice: "A", capitolo: "Piano primo" }));
    const legacy = normalizzaFontiSchedaPos({ computo: { id: "c1", titolo: "Computo storico", voci: vecchioLettore } })!;
    expect(legacy.computo!.voci.map(v => v.titolo.length)).toEqual([319, 319]);
    expect(testoIntegraleVoceComputoPos(legacy.computo!.voci[0])).toBe(prefisso); // Display only; not evidence for a new group.
    expect(() => normalizzaFontiSchedaPos({ ...gruppo(), computo: legacy.computo })).toThrow(/descrizioni complete/);
  });
  it("permette soltanto differenze di maiuscole e spazi, preservando numeri, negazioni e punteggiatura", () => {
    const valida = gruppo(); valida.computo!.voci[0].descrizione_integrale = "Posa  SENZA\n dem olizioni 120 mm.";
    valida.computo!.voci[1].descrizione_integrale = "  posa senza dem olizioni 120 mm.  ";
    expect(normalizzaFontiSchedaPos(valida)!.computo!.voci[0].descrizione_integrale).toBe(valida.computo!.voci[0].descrizione_integrale);
    expect(chiaveDescrizioneAccorpamentoPos(null)).toBeNull();
    expect(chiaveDescrizioneAccorpamentoPos("  " )).toBeNull();
    for (const diverso of ["Posa CON dem olizioni 120 mm.", "Posa SENZA dem olizioni 12 mm.", "Posa SENZA demolizioni 120 mm.", "Posa SENZA dem olizioni 120 mm"]) {
      const f = structuredClone(valida); f.computo!.voci[1].descrizione_integrale = diverso;
      expect(() => normalizzaFontiSchedaPos(f)).toThrow(/devono coincidere/);
    }
  });
  it("richiede fase/zona/modalità entro i limiti e conferma esplicita, senza crearle da fonti economiche", () => {
    for (const modifica of [{ fase: "" }, { fase: "A".repeat(201) }, { zona: "A".repeat(501) }, { modalita: "A".repeat(501) }, { zona: " " }, { confermato: false }]) {
      const f = gruppo(); Object.assign(f.accorpamento!, modifica);
      expect(() => normalizzaFontiSchedaPos(f)).toThrow(/fase, zona e modalità/);
    }
  });
});
