/** Creare e modificare una dashboard: ogni mossa la cambia come ci si aspetta, e quello che si salva si rilegge uguale. */
import { describe, expect, it } from "vitest";
import { blocchiStandard, chiaveNumero, definizioneNumero, definizioneRiquadro, leggiBlocchi, scriviBlocchi, type Blocco } from "@/lib/cruscotto/blocchi";
import { MISURE_GRAFICO, MISURE_NUMERO, widgetDiMisura } from "@/lib/cruscotto/misure";
import { blocchiDelModello, iconaTinta, MODELLI, modelliPer, tintaDashboard } from "@/lib/cruscotto/modelli";
import { aggiungiMisura, allarga, giaDentro, puoAllargarsi, sposta, togli } from "@/lib/cruscotto/modificaBlocchi";
import type { IdScheda } from "@/lib/cruscotto/pannelli";

const ids = (b: readonly Blocco[]) => b.map((x) => x.id);
const voci = (b: readonly Blocco[]) => b.flatMap((x) => (x.tipo === "numeri" ? x.voci.map((v) => v.id) : []));
const LEAD = chiaveNumero("marketing", "lead");
const TUTTE = new Set<IdScheda>(["economico", "operativo", "marketing", "call-center"]);

describe("modificare", () => {
  const pagina = blocchiStandard("marketing");

  it("togliere un riquadro lascia gli altri dov'erano; togliere un numero lascia il suo riquadro", () => {
    expect(ids(togli(pagina, "marketing:canali"))).toEqual(ids(pagina).filter((x) => x !== "marketing:canali"));
    expect(voci(togli(pagina, LEAD))).toEqual(voci(pagina).slice(1));
    expect(ids(togli(pagina, LEAD))).toEqual(ids(pagina));
  });

  it("tolto l'ultimo numero se ne va anche il riquadro", () => {
    const senza = voci(pagina).reduce((b, v) => togli(b, v), pagina);
    expect(ids(senza)).not.toContain("sintesi");
  });

  it("spostare cambia di un posto, e ai bordi non succede niente", () => {
    const [a, b, ...altri] = ids(pagina);
    expect(ids(sposta(pagina, b, -1))).toEqual([b, a, ...altri]);
    expect(ids(sposta(pagina, a, -1))).toEqual(ids(pagina));
    expect(voci(sposta(pagina, voci(pagina)[0], 1)).slice(0, 2)).toEqual([voci(pagina)[1], voci(pagina)[0]]);
  });

  it("un riquadro si allarga e torna a metà; quelli nati a tutta riga no", () => {
    const uno = allarga(pagina, "marketing:canali");
    expect(uno.find((b) => b.id === "marketing:canali")!.largo).toBe(true);
    expect(allarga(uno, "marketing:canali").find((b) => b.id === "marketing:canali")!.largo).toBe(false);
    for (const b of pagina) if (b.tipo === "area") expect(puoAllargarsi(b)).toBe(!definizioneRiquadro(b.area, b.riquadro)!.largo);
  });

  it("una misura pronta entra una volta sola: i numeri coi numeri, i grafici per conto loro", () => {
    const n = widgetDiMisura(MISURE_NUMERO[0]);
    const g = widgetDiMisura(MISURE_GRAFICO[0]);
    const dopo = aggiungiMisura(aggiungiMisura(aggiungiMisura(pagina, n), g), n);
    expect(voci(dopo).filter((v) => v === n.id)).toHaveLength(1);
    expect(ids(dopo).at(-1)).toBe(g.id);
    expect(giaDentro(dopo, n.id) && giaDentro(dopo, g.id)).toBe(true);
    expect(ids(leggiBlocchi(scriviBlocchi(dopo)))).toEqual(ids(dopo));
  });
});

describe("creare", () => {
  it("ogni modello usa solo numeri e riquadri che esistono", () => {
    for (const m of MODELLI) {
      for (const k of m.numeri) expect(definizioneNumero(...(k.split(":") as [IdScheda, string])), `${m.id} ${k}`).toBeTruthy();
      for (const k of m.riquadri) expect(definizioneRiquadro(...(k.split(":") as [IdScheda, string])), `${m.id} ${k}`).toBeTruthy();
      const blocchi = blocchiDelModello(m, TUTTE);
      expect(voci(blocchi)).toEqual(m.numeri.map((k) => `numero:${k}`));
      expect(ids(leggiBlocchi(scriviBlocchi(blocchi)))).toEqual(ids(blocchi));
    }
  });

  it("chi vede solo il marketing parte senza i soldi e i cantieri", () => {
    const aree = new Set<IdScheda>(["marketing"]);
    const titolare = blocchiDelModello(MODELLI[0], aree);
    expect(voci(titolare)).toEqual([LEAD, chiaveNumero("marketing", "contratti")]);
    expect(modelliPer(aree).map((m) => m.id)).toEqual(["commerciale", "vuota"]);
    expect(modelliPer(TUTTE)).toHaveLength(MODELLI.length);
  });

  it("il colore si salva con la dashboard; un'icona di una volta diventa blu", () => {
    expect(tintaDashboard(iconaTinta("oro"))).toBe("oro");
    expect(tintaDashboard("BarChart3")).toBe("blu");
    expect(tintaDashboard("tinta:viola")).toBe("blu");
    expect(tintaDashboard(null)).toBe("blu");
  });
});
