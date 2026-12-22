import { describe, expect, it } from "vitest";
import { planimetriaDaSopralluogo, rilievoDaElementi, stanzeDaAreeSopralluogo } from "../../../supabase/functions/planimetria-genera/daSopralluogo.ts";
import { prospettiDelLocale } from "@/lib/planimetrie/prospettoInterno";
import { misureDelLocale, valoriElementiDallaPianta } from "@/lib/bagni/catenaSopralluogo";
import modello from "../fixtures/modelloSopralluogoBagno.json";

const area = { id: "a1", name: "Bagno", area_data: { mq: 4.2, altezza_soffitto: 270 } };
/** Il rilievo di un bagno 167 × 232 com'è compilato nel modello: porta su A, finestra a ribalta su C. */
const rilievo = (altro: Record<string, unknown> = {}) => ({
  area_id: "a1", element_type: "rilievo_locale",
  values: {
    forma_locale: "rettangolare", parete_a_lunghezza: 167, parete_b_lunghezza: 232, parete_c_lunghezza: 167, parete_d_lunghezza: 232.5, altezza_locale: 281,
    porta_larghezza: 67.5, porta_altezza: 210, porta_distanza_spigolo: 11.5, porta_verso: "interno", porta_cerniere: "sx",
    finestra_presente: true, fin_parete: "C", fin_larghezza: 72.5, fin_altezza: 114, fin_altezza_davanzale: 147, fin_distanza_spigolo: 0, fin_apertura: "anta_ribalta", ...altro,
  },
});
const rivestimenti = { area_id: "a1", element_type: "rivestimenti", values: { rivestimento_altezza_attuale: 220 } };

describe("pianta dal «Rilievo del locale» compilato a mano (senza AI)", () => {
  it("il locale esce con le pareti misurate, non con un quadrato dalla superficie", () => {
    const stanze = stanzeDaAreeSopralluogo([area], [rilievo(), rivestimenti]);
    expect(stanze[0]).toMatchObject({ superficie_mq: 3.87, altezza_m: 2.81 });
    const g = planimetriaDaSopralluogo(stanze, "sopralluogo:prova");
    const stato = g.planimetria.livelli[0].fatto, locale = stato.locali[0];
    const xs = locale.contorno.map(p => p.x), ys = locale.contorno.map(p => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(167, 1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(232, 1);
    expect(locale.altezza).toBe(281);
    expect(locale.origine).toBe("rilevata");
    expect(locale.finiture?.rivestimento?.altezza).toBe(220);
    expect(g.generazione.avvisi.join(" ")).toMatch(/dalle pareti misurate nel rilievo/);
    expect(g.generazione.avvisi.join(" ")).not.toMatch(/indicative/);
  });

  it("porta e finestra stanno alla distanza scritta dallo spigolo sinistro di chi guarda la parete", () => {
    const g = planimetriaDaSopralluogo(stanzeDaAreeSopralluogo([area], [rilievo()]), null);
    const stato = g.planimetria.livelli[0].fatto;
    const pareti = prospettiDelLocale(stato.locali[0], stato);
    const conPorta = pareti.find(p => p.aperture.some(a => a.tipo === "porta"))!, conFinestra = pareti.find(p => p.aperture.some(a => a.tipo === "finestra"))!;
    expect(conPorta.parete.lunghezza).toBeCloseTo(167, 1);
    expect(conPorta.aperture[0]).toMatchObject({ u1: 11.5, u2: 79, z2: 210 });
    expect(conFinestra.parete.lunghezza).toBeCloseTo(167, 1);
    expect(conFinestra.aperture[0]).toMatchObject({ u1: 0, u2: 72.5, z1: 147, z2: 261 });
    expect(conFinestra.parete.lettera).not.toBe(conPorta.parete.lettera);
  });

  it("senza distanza il vano va al centro e lo si dice; un locale non rettangolare torna al metodo di prima", () => {
    const centro = planimetriaDaSopralluogo(stanzeDaAreeSopralluogo([area], [rilievo({ porta_distanza_spigolo: null })]), null);
    expect(centro.generazione.avvisi.join(" ")).toMatch(/al centro della parete/);
    expect(rilievoDaElementi([rilievo({ forma_locale: "a_l" })])).toBeNull();
    expect(rilievoDaElementi([rilievo({ parete_c_lunghezza: 150 })])).toBeNull();
    const vecchio = stanzeDaAreeSopralluogo([area], [rilievo({ forma_locale: "a_l" })]);
    expect(vecchio[0]).toMatchObject({ superficie_mq: 4.2 });
    expect(vecchio[0].rilievo).toBeUndefined();
    // Un sopralluogo senza elementi si comporta come prima.
    expect(stanzeDaAreeSopralluogo([{ name: "Bagno", area_data: { mq: 4.2 } }])[0]).toMatchObject({ superficie_mq: 4.2, altezza_m: null });
  });

  it("un locale misurato e uno con la sola superficie convivono senza sovrapporsi", () => {
    const g = planimetriaDaSopralluogo(stanzeDaAreeSopralluogo([area, { id: "a2", name: "Antibagno", area_data: { mq: 3 } }], [rilievo()]), null);
    const [bagno, anti] = g.planimetria.livelli[0].fatto.locali;
    expect(bagno.nome).toBe("Bagno");
    const sotto = Math.min(...bagno.contorno.map(p => p.y)), sopra = Math.max(...anti.contorno.map(p => p.y));
    const alto = Math.max(...bagno.contorno.map(p => p.y)), basso = Math.min(...anti.contorno.map(p => p.y));
    expect(sopra <= sotto || basso >= alto).toBe(true);
  });

  it("andata e ritorno: la pianta compila il rilievo e dal rilievo rinasce la stessa pianta, finestra allo spigolo compresa", () => {
    const vani = (doc: Parameters<typeof misureDelLocale>[0]) => { const st = doc.livelli[0].fatto; return prospettiDelLocale(st.locali[0], st).map(p => [p.parete.lettera, p.parete.lunghezza, p.aperture.map(a => [a.tipo, a.u1, a.u2, a.z1, a.z2])]); };
    const prima = planimetriaDaSopralluogo(stanzeDaAreeSopralluogo([area], [rilievo(), rivestimenti]), null).planimetria;
    const valori: Record<string, Record<string, unknown>> = {};
    for (const v of valoriElementiDallaPianta(misureDelLocale(prima)!, (modello as never as { element_types: Parameters<typeof valoriElementiDallaPianta>[1] }).element_types)) (valori[v.elemento] ??= {})[v.key] = v.valore;
    // La finestra a filo dello spigolo: zero è una misura, non un campo vuoto.
    expect(valori.rilievo_locale).toMatchObject({ parete_a_lunghezza: 167, parete_b_lunghezza: 232, porta_distanza_spigolo: 11.5, fin_parete: "C", fin_distanza_spigolo: 0 });
    const dopo = planimetriaDaSopralluogo(stanzeDaAreeSopralluogo([area], Object.entries(valori).map(([element_type, values]) => ({ area_id: "a1", element_type, values }))), null);
    expect(vani(dopo.planimetria)).toEqual(vani(prima));
    expect(dopo.generazione.avvisi.join(" ")).not.toMatch(/al centro/);
  });
});

describe("vani senza correzioni silenziose", () => {
  const genera = (valori: Record<string, unknown>) =>
    planimetriaDaSopralluogo(stanzeDaAreeSopralluogo([area], [rilievo(valori)]));
  it("rifiuta distanza negativa, luce eccessiva e somma fuori parete", () => {
    expect(() => genera({ porta_distanza_spigolo: -1 })).toThrow(/porta.*A.*167/);
    expect(() => genera({ porta_larghezza: 80, porta_distanza_spigolo: 120 })).toThrow(/porta.*80.*120/);
    expect(() => genera({ fin_larghezza: 168, fin_distanza_spigolo: null })).toThrow(/finestra.*C.*168/);
    expect(() => genera({ fin_parete: "D", fin_distanza_spigolo: 160 })).toThrow(/finestra.*D.*232/);
  });
  it("accetta il bordo esatto e i mezzi centimetri", () => {
    expect(genera({ porta_distanza_spigolo: 99.5, fin_distanza_spigolo: 0 }).planimetria.livelli[0].fatto.aperture).toHaveLength(2);
  });
  it("conserva le altezze rilevate degli omonimi anche con un nome numerato riservato", () => {
    const g = planimetriaDaSopralluogo([281, 255, 270].map((h, i) => ({
      nome: i === 2 ? "Bagno 1" : "Bagno", superficie_mq: 4, altezza_m: h / 100,
    })));
    expect(g.planimetria.livelli[0].fatto.locali.map(l => [l.nome, l.altezza, l.origineMisure?.altezza]))
      .toEqual([["Bagno 2", 281, "rilevata"], ["Bagno 3", 255, "rilevata"], ["Bagno 1", 270, "rilevata"]]);
    expect(g.generazione.avvisi.join(" ")).not.toContain("Altezza non indicata");
  });
});
