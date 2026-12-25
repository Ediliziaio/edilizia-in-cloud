import { describe, expect, it } from "vitest";
import { blocchiStandard, chiaveNumero, chiaveRiquadro, MASSIMO_NUMERI, type Blocco } from "@/lib/cruscotto/blocchi";
import { DOMANDE } from "@/lib/cruscotto/domande";
import { MISURE_GRAFICO, MISURE_NUMERO, widgetDiMisura } from "@/lib/cruscotto/misure";
import { spostaSu } from "@/lib/cruscotto/modificaBlocchi";
import { NUMERI, PANNELLI, type IdScheda } from "@/lib/cruscotto/pannelli";
import { urlReportistica } from "@/lib/cruscotto/periodoCruscotti";
import { dashboardPredefinita } from "@/lib/dashboardRouting";

describe("le domande di «Aggiungi»", () => {
  it("ogni numero, riquadro e misura ne ha una sua, e nessuna è rimasta orfana", () => {
    const aree = Object.keys(PANNELLI) as IdScheda[];
    const chiavi = [
      ...aree.flatMap((a) => [...NUMERI[a].map((n) => chiaveNumero(a, n.id)), ...PANNELLI[a].filter((d) => d.id !== "sintesi").map((d) => chiaveRiquadro(a, d.id))]),
      ...[...MISURE_NUMERO, ...MISURE_GRAFICO].map((m) => widgetDiMisura(m).id),
    ];
    expect(Object.keys(DOMANDE).sort()).toEqual([...chiavi].sort());
    expect(new Set(Object.values(DOMANDE)).size).toBe(chiavi.length);
    expect(Object.values(DOMANDE).every((d) => d.endsWith("?"))).toBe(true);
  });
});

describe("trascinare", () => {
  const voce = (id: string) => ({ id, area: "economico" as const, numero: id });
  const numeri = (id: string, ...voci: string[]): Blocco => ({ tipo: "numeri", id, titolo: "", voci: voci.map(voce) });
  const forma = (b: readonly Blocco[]) => b.map((x) => (x.tipo === "numeri" ? x.voci.map((v) => v.id).join("") : x.id));
  const soldi: Blocco = { tipo: "area", id: "economico:soldi", area: "economico", riquadro: "soldi" };

  it("un riquadro prende il posto di quello su cui si lascia, in su e in giù", () => {
    const b = blocchiStandard("economico");
    const ids = b.map((x) => x.id);
    expect(spostaSu(b, ids[1], ids[3]).map((x) => x.id).slice(0, 4)).toEqual([ids[0], ids[2], ids[3], ids[1]]);
    expect(spostaSu(b, ids[3], ids[1]).map((x) => x.id).slice(0, 4)).toEqual([ids[0], ids[3], ids[1], ids[2]]);
  });

  it("un numero si sposta nella sua fila o in un'altra; la fila che resta vuota sparisce", () => {
    expect(forma(spostaSu([numeri("x", "a", "b", "c")], "a", "c"))).toEqual(["bca"]);
    expect(forma(spostaSu([numeri("x", "a", "b"), soldi, numeri("y", "c")], "a", "c"))).toEqual(["b", "economico:soldi", "ac"]);
    expect(forma(spostaSu([numeri("x", "a"), soldi, numeri("y", "c")], "a", "c"))).toEqual(["economico:soldi", "ac"]);
  });

  it("in una fila piena non entra, e lasciato dove non può andare non cambia niente", () => {
    const pieni = Array.from({ length: MASSIMO_NUMERI }, (_, i) => String(i));
    const b = [numeri("x", "a"), numeri("y", ...pieni), soldi];
    for (const su of ["0", "economico:soldi", "sparito", "a"]) expect(spostaSu(b, "a", su), su).toEqual(b);
  });
});

it("la dashboard che si apre per prima è solo una propria: quella di un collega non decide per gli altri", () => {
  expect(dashboardPredefinita([{ id: "altrui", is_default: true, is_owner: false }, { id: "mia", is_default: true, is_owner: true }])?.id).toBe("mia");
  expect(dashboardPredefinita([{ is_default: true, is_owner: false }])).toBeUndefined();
  expect(dashboardPredefinita(undefined)).toBeUndefined();
});

it("un numero apre la Reportistica sugli stessi giorni", () => {
  expect(urlReportistica("calls", { da: new Date(2026, 10, 26), a: new Date(2026, 11, 25, 23, 59) })).toBe("/azienda/marketing/reportistica?tab=calls&intervallo=custom&da=2026-11-26&a=2026-12-25");
});
