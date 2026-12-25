import { describe, expect, it } from "vitest";
import { aggiungiPartenza, duplica, inFondo, inserisci, puntoDopo, siPuoSpostare, sposta, togli, type Grafo } from "@/components/flow-builder/grafoPassi";
import { disegna, puntoDellArco } from "@/components/flow-builder/disegnoPassi";
import { passiInFila } from "@/components/flow-builder/AutomazioneDalTelefono";
import { previewAutomationPath } from "@/lib/automationPreview";
import type { AutomationConnection, AutomationNode } from "@/types/automationBuilder";

const n = (id: string, node_type: AutomationNode["node_type"] = "action", config: Record<string, unknown> = {}): AutomationNode =>
  ({ id, node_type, flow_id: "f", company_id: "c", position_x: 0, position_y: 0, label: id, config_json: { item_id: { trigger: "contatto_creato", condition: "condition_se", split: "split_ab", delay: "attendi" }[node_type as string] ?? "crea_task", ...config }, created_at: "", updated_at: "" });
const c = (da: string, a: string, label: string | null = null): AutomationConnection => ({ id: `${da}>${a}`, flow_id: "f", company_id: "c", from_node_id: da, to_node_id: a, label, created_at: "" });
let conta = 0;
const ctx = { flowId: "f", companyId: "c", nuovoId: () => `x${++conta}` };
const archi = (g: Grafo) => g.connections.map((x) => `${x.from_node_id}>${x.to_node_id}${x.label ? `:${x.label}` : ""}`).sort();
const gesti = { onAddStep: () => {}, onOpenCatalog: () => {} };
const bivio: Grafo = { nodes: [n("p", "trigger"), n("se", "condition"), n("a"), n("b")], connections: [c("p", "se"), c("se", "a", "Sì"), c("a", "b")] };

describe("i gesti sui passi", () => {
  it("il passo aggiunto dalla strada «No» ancora vuota resta sulla strada «No»", () => {
    const arco = disegna(bivio, gesti).edges.find((e) => e.source === "se" && e.label === "No")!;
    expect(archi(inserisci(bivio, puntoDellArco(bivio, arco), n("nuovo"), ctx))).toEqual(["a>b", "p>se", "se>a:Sì", "se>nuovo:No"]);
  });
  it("una condizione messa in mezzo manda ciò che c'era sotto sulla strada «Sì»", () => {
    const g: Grafo = { nodes: [n("p", "trigger"), n("a")], connections: [c("p", "a")] };
    expect(archi(inserisci(g, puntoDopo(g, "p"), n("se", "condition"), ctx))).toEqual(["p>se", "se>a:Sì"]);
  });
  it("in fondo si arriva seguendo il «Sì»", () => expect(inFondo(bivio)).toEqual({ da: "b", a: null, etichetta: null }));
  it("la partenza rimessa si collega al primo passo", () => {
    const g = togli(bivio, "p", ctx);
    expect(archi(aggiungiPartenza(g, n("p2", "trigger"), ctx))).toContain("p2>se");
  });
  it("togliere un bivio con due strade piene le lascia staccate e lo dice", () => {
    const g: Grafo = { nodes: bivio.nodes, connections: [c("p", "se"), c("se", "a", "Sì"), c("se", "b", "No")] };
    const r = togli(g, "se", ctx);
    expect([archi(r), r.staccati]).toEqual([[], 2]);
  });
  it("la copia va subito dopo l'originale con le stesse scelte, e non le condivide", () => {
    const g: Grafo = { nodes: [n("p", "trigger"), n("a", "action", { titolo: "Chiama", opzioni: { x: 1 } }), n("b")], connections: [c("p", "a"), c("a", "b")] };
    const r = duplica(g, "a", ctx)!;
    const copia = r.nodes.find((x) => x.id === r.nuovo)!;
    expect(archi(r)).toEqual([`${r.nuovo}>b`, `a>${r.nuovo}`, "p>a"].sort());
    expect(copia.config_json).toEqual(g.nodes[1].config_json);
    expect((copia.config_json as any).opzioni).not.toBe((g.nodes[1].config_json as any).opzioni);
  });
  it("su e giù scambia due passi vicini senza scavalcare partenze e bivi", () => {
    expect(siPuoSpostare(bivio, "a", "su")).toBe(false);
    expect(archi(sposta(bivio, "a", "giu")!)).toEqual(["b>a", "p>se", "se>b:Sì"]);
  });
});

describe("il disegno non aggiunge niente a ciò che si salva", () => {
  it("un bivio vecchio con uscite senza nome non riceve «Sì» e «No»", () => {
    const g: Grafo = { nodes: bivio.nodes, connections: [c("p", "se"), c("se", "a"), c("se", "b")] };
    expect(disegna(g, gesti).edges.filter((e) => e.source === "se").map((e) => e.label ?? null)).toEqual([null, null]);
  });
  it("cambiata la percentuale, l'etichetta a schermo segue il passo e il collegamento salvato resta suo", () => {
    const g: Grafo = { nodes: [n("s", "split", { percentuali: "70,30" }), n("a")], connections: [c("s", "a", "A: 50%")] };
    const arco = disegna(g, gesti).edges.find((e) => e.id === "s>a")!;
    expect([arco.label, (arco.data as any).etichetta]).toEqual(["A: 70%", "A: 50%"]);
  });
});

describe("dal telefono e in prova", () => {
  it("i passi si leggono in fila, ognuno una volta sola", () => {
    const g: Grafo = { nodes: bivio.nodes, connections: [...bivio.connections, c("se", "b", "No")] };
    const visti = passiInFila(g).map((x) => x.id);
    expect(visti).toEqual(["p", "se", "a", "b"]);
  });
  const nodi = [{ id: "p", type: "trigger", data: { itemId: "fattura_scaduta" } }, { id: "a", type: "action", data: { itemId: "crea_task", titolo: "Chiama" } }] as any[];
  const rami = [{ source: "p", target: "a" }] as any[];
  it("senza supporre l'evento la prova si ferma alla partenza, come prima", () => {
    expect(previewAutomationPath(nodi, rami, {}).some((s) => s.nodeId === "a" && s.status !== "skipped")).toBe(false);
  });
  it("supponendolo mostra il seguito", () => {
    const passi = previewAutomationPath(nodi, rami, {}, "Europe/Rome", undefined, true);
    expect(passi.some((s) => s.nodeId === "a" && s.status !== "skipped")).toBe(true);
  });
});
