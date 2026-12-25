/**
 * Il disegno del flusso, ricavato dai passi salvati (25/12/2026).
 *
 * Aggiunge ciò che si vede e non si salva: la partenza ancora da scegliere, il «Fine» in fondo a ogni strada e le
 * strade «Sì»/«No» ancora vuote. Queste ultime sparivano dopo «Salva» e un nuovo caricamento: restava un «+» solo,
 * senza nome, e il passo aggiunto lì finiva fuori da entrambe le strade.
 */
import type { Edge, Node } from "@xyflow/react";
import { connectionsToEdges, labelToSourceHandle, nodesToReactFlow } from "./hooks/useFlowAdapter";
import { withTriggerScaffold } from "./triggerScaffold";
import { ramiSplit, type Grafo, type Punto } from "./grafoPassi";

export type Gesti = { onAddStep: (arco: string) => void; onOpenCatalog: () => void };
const TRATTEGGIO = { strokeWidth: 1.5, strokeDasharray: "6 3" };

export function disegna(g: Grafo, { onAddStep, onOpenCatalog }: Gesti): { nodes: Node[]; edges: Edge[] } {
  const passi = nodesToReactFlow(g.nodes).map((n) => n.type !== "trigger" ? n
    : { ...n, data: { ...n.data, ...(n.data.itemId ? { onAddTrigger: onOpenCatalog } : { isEmpty: true, onOpenCatalog }) } });
  const perId = new Map(passi.map((n) => [n.id, n]));
  const nodes: Node[] = [...passi];
  // Un collegamento verso un passo che non esiste più non si disegna: resta il «Fine» al suo posto.
  const edges: Edge[] = connectionsToEdges(g.connections.filter((c) => perId.has(c.from_node_id) && perId.has(c.to_node_id))).map((e) => {
    const origine = perId.get(e.source)!;
    const ramo = origine.type === "split" ? /^split_(\d)$/.exec(e.sourceHandle ?? "")?.[1] : undefined;
    // La percentuale si legge dal passo: cambiandola, l'etichetta salvata resta quella di quando si è collegato.
    const etichettaVista = ramo ? ramiSplit(origine.data)[Number(ramo)] ?? e.label : e.label;
    return { ...e, label: etichettaVista, data: { onAddStep, etichetta: e.label ?? null } };
  });

  const fine = (id: string, sopra: Node, spostaX: number) => {
    if (!nodes.some((n) => n.id === id)) nodes.push({ id, type: "end", deletable: false, position: { x: sopra.position.x + 60 + spostaX, y: sopra.position.y + 180 }, data: { label: "Fine", nodeType: "end" } });
    return id;
  };
  for (const n of passi) {
    if (n.type === "note" || n.data.isEmpty) continue;
    const uscite = edges.filter((e) => e.source === n.id);
    const strade = n.type === "condition" ? ["Sì", "No"] : n.type === "split" ? ramiSplit(n.data) : null;
    if (strade) {
      // Un bivio vecchio con uscite senza nome le segue tutte: aggiungere «Sì» e «No» direbbe un'altra cosa.
      if (uscite.some((e) => !e.sourceHandle)) continue;
      strade.forEach((etichetta, i) => {
        const handle = labelToSourceHandle(etichetta)!;
        if (uscite.some((e) => e.sourceHandle === handle)) return;
        edges.push({ id: `visual-${n.id}-${handle}`, source: n.id, sourceHandle: handle, label: etichetta, type: "addStep", style: TRATTEGGIO,
          target: fine(`visual-fine-${n.id}-${handle}`, n, (i - (strade.length - 1) / 2) * 300), data: { onAddStep, etichetta }, deletable: false });
      });
    } else if (!uscite.length) {
      edges.push({ id: `visual-${n.id}`, source: n.id, type: "addStep", style: TRATTEGGIO, deletable: false,
        target: fine(n.type === "trigger" ? "visual-fine-partenza" : `visual-fine-${n.id}`, n, 0), data: { onAddStep, etichetta: null } });
    }
  }
  if (!passi.some((n) => n.type !== "note")) nodes.push({ id: "placeholder-end", type: "end", deletable: false, position: { x: 300, y: 300 }, data: { label: "Fine", nodeType: "end" } });
  return withTriggerScaffold(nodes, edges, onOpenCatalog, onAddStep);
}

/** Dove finirebbe il passo aggiunto dal «+» di un arco. */
export function puntoDellArco(g: Grafo, arco: Edge): Punto {
  const vero = (id: string) => (g.nodes.some((n) => n.id === id) ? id : null);
  return {
    da: vero(arco.source), a: vero(arco.target),
    etichetta: ((arco.data as { etichetta?: string | null } | undefined)?.etichetta) ?? null,
    collegamento: g.connections.some((c) => c.id === arco.id) ? arco.id : undefined,
  };
}

/** Tiene ciò che si è già mosso, misurato o scelto a schermo: si sposta solo ciò che cambia posto nei passi. */
export function fondi(aSchermo: Node[], prima: Node[], ora: Node[]): Node[] {
  const vecchi = new Map(aSchermo.map((n) => [n.id, n]));
  const primaPer = new Map(prima.map((n) => [n.id, n]));
  return ora.map((n) => {
    const v = vecchi.get(n.id), p = primaPer.get(n.id);
    if (!v || !p) return n;
    const fermo = p.position.x === n.position.x && p.position.y === n.position.y;
    return { ...v, ...n, position: fermo ? v.position : n.position };
  });
}
