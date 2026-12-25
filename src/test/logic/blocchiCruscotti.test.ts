import { describe, expect, it } from "vitest";
import {
  aggiungiNumero, aggiungiRiquadro, areeDeiBlocchi, blocchiStandard, chiaveNumero, conNovita, contaWidget, formaBlocco, leggiBlocchi, leggiRigheStandard,
  MASSIMO_NUMERI, METRICHE_A_OGGI, scriviBlocchi, seguonoIlPeriodo, type Blocco, type RigaStandard,
} from "@/lib/cruscotto/blocchi";
import { REGISTRO_METRICHE, seguePeriodo } from "@/lib/dashboardBuilder/metricRegistry";
import { disponiPannelli, NUMERI, PANNELLI, type IdScheda } from "@/lib/cruscotto/pannelli";
import type { DashboardWidget, WidgetConfig, WidgetType } from "@/lib/dashboardBuilder/types";

const w = (id: string, type: WidgetType, x: number, y: number, larga: number, config: WidgetConfig = {}): DashboardWidget => ({ id, type, x, y, w: larga, h: 2, config });
const forma = (blocchi: readonly Blocco[]) => blocchi.map((b) => (b.tipo === "numeri" ? `numeri(${b.titolo}): ${b.voci.map((v) => v.id).join(" ")}` : b.tipo === "titolo" ? `titolo: ${b.titolo}` : `${b.tipo}${b.largo ? " largo" : ""}: ${b.id}`));

describe("una dashboard creata col vecchio costruttore si legge ancora", () => {
  it("i numeri vicini diventano un riquadro solo, col titolo della sezione che li precede", () => {
    const blocchi = leggiBlocchi([
      w("grafico", "chart_line", 0, 3, 6, { metric: "revenue_total" }),
      w("b", "kpi_card", 3, 1, 3, { metric: "margin_total" }),
      w("a", "kpi_card", 0, 1, 3, { metric: "revenue_total" }),
      w("sezione", "divider", 0, 0, 12, { title: "Vendite" }),
      w("tabella", "table", 0, 7, 12, { metric: "revenue_total" }),
    ]);
    expect(forma(blocchi)).toEqual(["numeri(Vendite): a b", "widget: grafico", "widget largo: tabella"]);
  });

  it("senza sezione il riquadro dei numeri non ha titolo, e una sezione davanti a un grafico resta un titolo", () => {
    const blocchi = leggiBlocchi([
      w("a", "kpi_card", 0, 0, 3), w("obiettivo", "gauge", 3, 0, 3),
      w("sezione", "divider", 0, 2, 12, { title: "Cantieri" }), w("grafico", "chart_bar", 0, 3, 12),
      w("riga", "divider", 0, 6, 12), w("nota", "text_markdown", 0, 7, 6, { markdown: "Ciao" }),
    ]);
    expect(forma(blocchi)).toEqual(["numeri(): a obiettivo", "titolo: Cantieri", "widget largo: grafico", "widget: nota"]);
  });

  it("un disegno rovinato non rompe la pagina", () => {
    expect(leggiBlocchi(undefined)).toEqual([]);
    expect(leggiBlocchi([{ id: "x", type: "kpi_card" } as DashboardWidget, null as never, { type: "table" } as never])).toHaveLength(1);
  });
});

describe("i blocchi delle quattro aree", () => {
  const pagina: Blocco[] = [
    { tipo: "titolo", id: "t1", titolo: "Lunedì mattina" },
    { tipo: "numeri", id: "n1", titolo: "", voci: [{ id: "numero:economico:incassato", area: "economico", numero: "incassato" }, { id: "numero:marketing:lead", area: "marketing", numero: "lead" }] },
    { tipo: "numeri", id: "n2", titolo: "Magazzino", voci: [{ id: "k", widget: w("k", "kpi_card", 0, 0, 3, { metric: "warehouse_total_value", title: "Merce" }) }] },
    { tipo: "area", id: "operativo:programma", area: "operativo", riquadro: "programma" },
    { tipo: "area", id: "economico:soldi", area: "economico", riquadro: "soldi", largo: true },
    { tipo: "widget", id: "g", widget: w("g", "chart_bar", 0, 0, 6, { metric: "revenue_total" }) },
  ];

  it("si salvano e si rileggono uguali: ordine, larghezza, gruppi di numeri", () => {
    const scritti = scriviBlocchi(pagina);
    const riletti = leggiBlocchi(JSON.parse(JSON.stringify(scritti)));
    expect(forma(riletti)).toEqual(forma(pagina));
    expect(riletti[3]).toEqual(pagina[3]);
    expect(forma(leggiBlocchi([...scritti].reverse()))).toEqual(forma(pagina));
  });

  it("nel database sono tipi che il controllo del salvataggio accetta, col nome scritto, e non si sovrappongono", () => {
    const scritti = scriviBlocchi(pagina);
    expect(scritti.find((x) => x.id === "economico:soldi")).toMatchObject({ type: "text_markdown", w: 12, config: { title: "Soldi in arrivo e in uscita", area: "economico", riquadro: "soldi" } });
    expect(scritti.find((x) => x.id === "numero:marketing:lead")).toMatchObject({ type: "text_markdown", config: { title: "Lead nuovi", area: "marketing", numero: "lead" } });
    const caselle = scritti.flatMap((x) => Array.from({ length: x.w * x.h }, (_, i) => `${x.x + (i % x.w)},${x.y + Math.floor(i / x.w)}`));
    expect(new Set(caselle).size).toBe(caselle.length);
    expect(new Set(scritti.map((x) => x.id)).size).toBe(scritti.length);
    expect(contaWidget(pagina)).toBe(scritti.length);
  });

  it("un riquadro che non esiste più, o messo due volte, si salta", () => {
    const area = (id: string, config: Record<string, unknown>) => w(id, "text_markdown", 0, 0, 6, config as WidgetConfig);
    expect(forma(leggiBlocchi([
      area("1", { area: "economico", riquadro: "sparito" }), area("2", { area: "altra", riquadro: "soldi" }), area("3", { area: "economico", numero: "sparito" }),
      area("4", { area: "economico", riquadro: "soldi" }), area("5", { area: "economico", riquadro: "soldi" }),
    ]))).toEqual(["area: economico:soldi"]);
  });

  it("si sa di quali aree leggere i dati", () => {
    expect([...areeDeiBlocchi(pagina)].sort()).toEqual(["economico", "marketing", "operativo"]);
  });
});

describe("come sta un blocco nella pagina", () => {
  const numeri = (quanti: number): Blocco => ({ tipo: "numeri", id: "n", titolo: "", voci: Array.from({ length: quanti }, (_, i) => ({ id: String(i), area: "economico", numero: "incassato" })) });

  it("fino a quattro numeri stanno in mezza riga accanto a un grafico, di più la prendono tutta", () => {
    expect(formaBlocco(numeri(4), 4)).toMatchObject({ stira: true });
    expect(formaBlocco(numeri(4), 4).largo).toBeFalsy();
    expect(formaBlocco(numeri(5), 5).largo).toBe(true);
    // Contano quelli che si vedono: chi non ha il permesso ne vede meno.
    expect(formaBlocco(numeri(6), 3).largo).toBeFalsy();
  });

  it("una tabella resta larga anche se nessuno l'ha allargata, un riquadro si allarga su richiesta", () => {
    expect(formaBlocco({ tipo: "area", id: "x", area: "marketing", riquadro: "persone" }).largo).toBe(true);
    expect(formaBlocco({ tipo: "area", id: "x", area: "marketing", riquadro: "canali" }).largo).toBeFalsy();
    expect(formaBlocco({ tipo: "area", id: "x", area: "marketing", riquadro: "canali", largo: true }).largo).toBe(true);
  });

  it("le pagine di partenza si dispongono come il loro registro", () => {
    for (const scheda of Object.keys(PANNELLI) as IdScheda[]) {
      const attesi = disponiPannelli(PANNELLI[scheda].filter((d) => !d.spento)).map((b) => [b.tipo, b.sinistra.map((d) => d.id), b.destra.map((d) => d.id)]);
      const senzaArea = (id: string) => id.replace(`${scheda}:`, "");
      const veri = disponiPannelli(blocchiStandard(scheda).map((b) => formaBlocco(b))).map((b) => [b.tipo, b.sinistra.map((d) => senzaArea(d.id)), b.destra.map((d) => senzaArea(d.id))]);
      expect(veri, scheda).toEqual(attesi);
    }
  });
});

describe("le quattro dashboard del Cruscotto", () => {
  it("partono dal registro: i numeri in sintesi e i riquadri, senza quelli spenti", () => {
    expect(forma(blocchiStandard("marketing"))).toEqual([
      "numeri(): numero:marketing:lead numero:marketing:appuntamenti numero:marketing:contratti numero:marketing:opportunita",
      "area: marketing:percorso", "area: marketing:da-fare", "area: marketing:canali", "area: marketing:fasi", "area: marketing:andamento", "area: marketing:persone",
    ]);
  });

  it("ogni area ha i suoi quattro numeri di partenza, e nessun identificativo doppio", () => {
    for (const [scheda, elenco] of Object.entries(NUMERI)) {
      expect(elenco.filter((n) => n.sintesi).length, scheda).toBe(4);
      expect(new Set(elenco.map((n) => n.id)).size, scheda).toBe(elenco.length);
    }
  });

  it("un riquadro nato dopo il salvataggio entra vicino al suo precedente; uno tolto non torna", () => {
    const salvati = leggiBlocchi(scriviBlocchi(blocchiStandard("economico").filter((b) => b.id !== "economico:soldi" && b.id !== "economico:margini")));
    const visti = PANNELLI.economico.map((d) => d.id).filter((id) => id !== "margini");
    const ora = conNovita("economico", salvati, visti).map((b) => b.id);
    expect(ora).not.toContain("economico:soldi");
    expect(ora.indexOf("economico:margini")).toBe(ora.indexOf("economico:da-guardare") + 1);
  });

  it("una novità spenta di partenza non si accende da sola", () => {
    expect(conNovita("marketing", blocchiStandard("marketing"), ["sintesi"]).some((b) => b.id === "marketing:confronto")).toBe(false);
  });

  const riga = (altro: Partial<RigaStandard> & { blocchi?: Blocco[]; visti?: unknown }): RigaStandard => ({
    id: "r", icon: "standard:economico", scope: "company", owner_id: "altri", updated_at: "2026-12-20T10:00:00Z",
    dashboard_versions: [{ layout: { widgets: scriviBlocchi(altro.blocchi ?? []), globalFilters: { pannelli: { visti: altro.visti ?? PANNELLI.economico.map((d) => d.id) } } } }],
    ...altro,
  });
  const soldi: Blocco = { tipo: "area", id: "economico:soldi", area: "economico", riquadro: "soldi" };
  const lead: Blocco = { tipo: "numeri", id: "n", titolo: "", voci: [{ id: "numero:marketing:lead", area: "marketing", numero: "lead" }] };

  it("la disposizione personale vince su quella dell'azienda, e si ricorda di entrambe", () => {
    const righe = leggiRigheStandard([riga({ id: "az", blocchi: [soldi] }), riga({ id: "mia", scope: "personal", owner_id: "io", blocchi: [lead, soldi] })], "io");
    expect(righe.economico).toMatchObject({ personale: "mia", azienda: "az" });
    expect(forma(righe.economico!.blocchi)).toEqual(["numeri(): numero:marketing:lead", "area: economico:soldi"]);
  });

  it("senza una personale vale quella dell'azienda, la più recente; quella personale di un altro non conta", () => {
    const righe = leggiRigheStandard([
      riga({ id: "vecchia", updated_at: "2026-12-01T10:00:00Z", blocchi: [lead] }),
      riga({ id: "nuova", updated_at: "2026-12-22T10:00:00Z", blocchi: [soldi] }),
      riga({ id: "altrui", updated_at: "2026-12-23T10:00:00Z", scope: "personal", blocchi: [lead] }),
    ], "io");
    expect(righe.economico).toMatchObject({ azienda: "nuova", personale: null });
    expect(forma(righe.economico!.blocchi)).toEqual(["area: economico:soldi"]);
  });

  it("righe rovinate o di schede che non esistono non rompono la pagina", () => {
    expect(leggiRigheStandard([
      riga({ icon: "standard:altro" }), riga({ icon: "standard:marketing", dashboard_versions: [] }),
      riga({ icon: "standard:operativo", dashboard_versions: [{ layout: { widgets: "x" } }] }),
    ], "io")).toEqual({});
  });
});

describe("aggiungere un blocco", () => {
  it("un numero entra nel primo riquadro di numeri con un posto libero, altrimenti ne apre uno in cima", () => {
    const base = blocchiStandard("economico");
    const con = aggiungiNumero(base, { id: "numero:marketing:lead", area: "marketing", numero: "lead" });
    expect(con[0]).toMatchObject({ tipo: "numeri", id: "sintesi" });
    expect((con[0] as { voci: unknown[] }).voci).toHaveLength(5);
    const soloSoldi = aggiungiNumero([{ tipo: "area", id: "economico:soldi", area: "economico", riquadro: "soldi" }], { id: "numero:marketing:lead", area: "marketing", numero: "lead" });
    expect(forma(soloSoldi)).toEqual(["numeri(): numero:marketing:lead", "area: economico:soldi"]);
  });

  it("un riquadro di numeri pieno non cresce: se ne apre un altro sotto", () => {
    const pieno: Blocco = { tipo: "numeri", id: "p", titolo: "", voci: Array.from({ length: MASSIMO_NUMERI }, (_, i) => ({ id: `w${i}`, widget: w(`w${i}`, "kpi_card", 0, 0, 3) })) };
    const dopo = aggiungiNumero([pieno, { tipo: "titolo", id: "t", titolo: "Sotto" }], { id: "numero:marketing:lead", area: "marketing", numero: "lead" });
    expect(dopo.map((b) => b.tipo)).toEqual(["numeri", "numeri", "titolo"]);
  });

  it("lo stesso numero o riquadro non si mette due volte", () => {
    const base = blocchiStandard("economico");
    expect(aggiungiNumero(base, { id: "numero:economico:incassato", area: "economico", numero: "incassato" })).toEqual(base);
    expect(aggiungiRiquadro(base, "economico", "soldi")).toEqual(base);
    expect(aggiungiRiquadro(base, "marketing", "canali").at(-1)).toMatchObject({ tipo: "area", id: "marketing:canali" });
    expect(chiaveNumero("economico", "incassato")).toBe("numero:economico:incassato");
  });
});

describe("il comando del periodo", () => {
  const nota = (config: WidgetConfig, type: WidgetType = "chart_bar"): Blocco[] => [{ tipo: "widget", id: "w", widget: w("w", type, 0, 0, 6, config) }];

  it("c'è solo se almeno un blocco lo segue", () => {
    expect(seguonoIlPeriodo(blocchiStandard("operativo"))).toBe(false);
    for (const scheda of ["economico", "marketing", "call-center"] as const) expect(seguonoIlPeriodo(blocchiStandard(scheda)), scheda).toBe(true);
    expect(seguonoIlPeriodo(aggiungiNumero(blocchiStandard("operativo"), { id: "numero:marketing:lead", area: "marketing", numero: "lead" }))).toBe(true);
    expect(seguonoIlPeriodo(aggiungiNumero(blocchiStandard("operativo"), { id: "marketing:opportunita", area: "marketing", numero: "opportunita" }))).toBe(false);
  });

  it("un grafico lo segue, a meno che sia fermo su un periodo suo; una nota mai", () => {
    expect(seguonoIlPeriodo(nota({ metric: "customers_top" }))).toBe(true);
    expect(seguonoIlPeriodo(nota({ metric: "customers_top", filter: { period: "last_month", lockPeriod: true } }))).toBe(false);
    expect(seguonoIlPeriodo(nota({ markdown: "Ciao" }, "text_markdown"))).toBe(false);
  });

  it("un andamento sono sempre dodici mesi, e le fotografie sono quelle del registro delle metriche", () => {
    expect(seguonoIlPeriodo(nota({ metric: "contracts_value", breakdown: "month" }))).toBe(false);
    expect([...METRICHE_A_OGGI].sort()).toEqual(Object.keys(REGISTRO_METRICHE).filter((id) => !seguePeriodo(id)).sort());
  });
});
