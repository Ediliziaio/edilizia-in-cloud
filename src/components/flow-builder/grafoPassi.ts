/**
 * I passi di un'automazione come grafo: aggiungere, togliere, duplicare, spostare (25/12/2026).
 *
 * Funzioni pure sui passi e sui collegamenti che si salvano. Prima ogni gesto era scritto a mano due volte, nel
 * disegno e nella copia da salvare: bastava dimenticarne una perché «Annulla» o il salvataggio dessero un flusso
 * diverso da quello a schermo. Ora la copia da salvare è una sola e il disegno (`disegnoPassi.ts`) ne discende.
 * «Fine» e la partenza ancora da scegliere sono solo disegno: qui non compaiono mai.
 */
import type { AutomationConnection, AutomationNode } from "@/types/automationBuilder";

export type Grafo = { nodes: AutomationNode[]; connections: AutomationConnection[] };
/** Un punto del disegno in cui si può aggiungere: fra due passi, o in coda a uno (`a` nullo). */
export type Punto = { da: string | null; a: string | null; etichetta: string | null; collegamento?: string };
export type Contesto = { flowId: string; companyId: string; nuovoId?: () => string };

/** Un passo che ha una sola uscita: si può duplicare e scambiare con il vicino. */
export const ePassoLineare = (n: Pick<AutomationNode, "node_type"> | undefined) =>
  !!n && ["action", "delay", "goal"].includes(n.node_type);
const ePartenza = (n: AutomationNode | undefined) => n?.node_type === "trigger";
const DISTANZA = 160;

const id = (ctx: Contesto) => (ctx.nuovoId ?? (() => crypto.randomUUID()))();
const collega = (ctx: Contesto, da: string, a: string, etichetta: string | null): AutomationConnection => ({
  id: id(ctx), flow_id: ctx.flowId, company_id: ctx.companyId,
  from_node_id: da, to_node_id: a, label: etichetta, created_at: new Date().toISOString(),
});
/** La strada che prosegue quando in mezzo si mette un bivio: «Sì», oppure il primo ramo. */
const primaStrada = (n: AutomationNode) => n.node_type === "condition" ? "Sì"
  : n.node_type === "split" ? ramiSplit(n.config_json)[0] : null;

/** «A: 50%», «B: 50%»… dalle percentuali scelte. */
export function ramiSplit(config: Record<string, unknown> | null | undefined): string[] {
  const quote = String(config?.percentuali || "50,50").split(",").map((p) => p.trim()).slice(0, 5);
  return quote.map((p, i) => `${String.fromCharCode(65 + i)}: ${p}%`);
}

const uscite = (g: Grafo, nodo: string) => g.connections.filter((c) => c.from_node_id === nodo);
const entrate = (g: Grafo, nodo: string) => g.connections.filter((c) => c.to_node_id === nodo);
const passo = (g: Grafo, nodo: string | null) => (nodo ? g.nodes.find((n) => n.id === nodo) : undefined);

/** Tutti i passi che si raggiungono da qui, questo compreso. */
export function daQuiInPoi(g: Grafo, nodo: string): Set<string> {
  const visti = new Set<string>();
  const coda = [nodo];
  while (coda.length) {
    const n = coda.pop()!;
    if (visti.has(n)) continue;
    visti.add(n);
    coda.push(...uscite(g, n).map((c) => c.to_node_id));
  }
  return visti;
}

export function inserisci(g: Grafo, punto: Punto, nuovo: AutomationNode, ctx: Contesto): Grafo {
  const prima = passo(g, punto.da), dopo = passo(g, punto.a);
  const y = dopo ? dopo.position_y : prima ? prima.position_y + DISTANZA : nuovo.position_y;
  const nodo = prima || dopo ? { ...nuovo, position_x: (prima ?? dopo)!.position_x, position_y: y } : nuovo;
  const sotto = dopo ? daQuiInPoi(g, dopo.id) : new Set<string>();
  // In coda a una partenza: se ce ne sono altre ancora senza passi, il passo nuovo vale per tutte.
  const compagne = ePartenza(prima) && !dopo
    ? g.nodes.filter((n) => ePartenza(n) && n.id !== prima!.id && !uscite(g, n.id).length) : [];
  return {
    nodes: [...g.nodes.map((n) => (sotto.has(n.id) ? { ...n, position_y: n.position_y + DISTANZA } : n)), nodo],
    connections: [
      ...g.connections.filter((c) => c.id !== punto.collegamento),
      ...(prima ? [collega(ctx, prima.id, nodo.id, punto.etichetta)] : []),
      ...compagne.map((p) => collega(ctx, p.id, nodo.id, null)),
      ...(dopo ? [collega(ctx, nodo.id, dopo.id, primaStrada(nodo))] : []),
    ],
  };
}

/** Subito dopo un passo: fra lui e il seguente se ce n'è uno, altrimenti in coda. */
export function puntoDopo(g: Grafo, nodo: string): Punto {
  const fuori = uscite(g, nodo);
  return fuori.length === 1 ? { da: nodo, a: fuori[0].to_node_id, etichetta: fuori[0].label, collegamento: fuori[0].id } : { da: nodo, a: null, etichetta: null };
}

/** I passi da cui comincia il flusso quando manca la partenza. */
const radici = (g: Grafo) => g.nodes.filter((n) => !ePartenza(n) && n.config_json?.item_id !== "note" && !entrate(g, n.id).length);

export function aggiungiPartenza(g: Grafo, nuova: AutomationNode, ctx: Contesto): Grafo {
  const altre = g.nodes.filter(ePartenza);
  const bersagli = altre.length ? [...new Set(uscite(g, altre[0].id).map((c) => c.to_node_id))] : radici(g).map((n) => n.id);
  const accanto = altre[altre.length - 1];
  const sotto = passo(g, bersagli[0] ?? null);
  const nodo = accanto ? { ...nuova, position_x: accanto.position_x + 340, position_y: accanto.position_y }
    : sotto ? { ...nuova, position_x: sotto.position_x, position_y: sotto.position_y - 200 } : nuova;
  return { nodes: [...g.nodes, nodo], connections: [...g.connections, ...bersagli.map((b) => collega(ctx, nodo.id, b, null))] };
}

/** Dove finisce la strada principale: dalla partenza in giù, prendendo «Sì» ai bivi. */
export function inFondo(g: Grafo): Punto {
  let ora = g.nodes.find(ePartenza) ?? radici(g)[0];
  const visti = new Set<string>();
  while (ora && !visti.has(ora.id)) {
    visti.add(ora.id);
    const strade = uscite(g, ora.id);
    const strada = primaStrada(ora);
    const segue = strade.find((c) => strada && c.label?.trim().toLowerCase()[0] === strada.toLowerCase()[0]) ?? (strada && strade.some((c) => c.label) ? undefined : strade[0]);
    const prossimo = passo(g, segue?.to_node_id ?? null);
    if (!prossimo) return { da: ora.id, a: null, etichetta: strada };
    ora = prossimo;
  }
  return { da: ora?.id ?? null, a: null, etichetta: null };
}

/**
 * Toglie un passo. Chi stava prima si ricollega a chi stava dopo; se il passo era un bivio con più strade piene non
 * si sceglie al posto di chi disegna: restano staccate (`staccati`) e chi chiama lo dice.
 */
export function togli(g: Grafo, nodo: string, ctx: Contesto): Grafo & { staccati: number } {
  const dentro = entrate(g, nodo), fuori = uscite(g, nodo);
  const resto = g.connections.filter((c) => c.from_node_id !== nodo && c.to_node_id !== nodo);
  const nuove: AutomationConnection[] = [];
  if (fuori.length === 1) {
    for (const c of dentro) {
      if (c.from_node_id === fuori[0].to_node_id) continue;
      if ([...resto, ...nuove].some((x) => x.from_node_id === c.from_node_id && x.to_node_id === fuori[0].to_node_id && x.label === c.label)) continue;
      nuove.push(collega(ctx, c.from_node_id, fuori[0].to_node_id, c.label));
    }
  }
  return {
    nodes: g.nodes.filter((n) => n.id !== nodo),
    connections: [...resto, ...nuove],
    staccati: dentro.length && fuori.length > 1 ? fuori.length : 0,
  };
}

/** Una copia subito dopo l'originale, con le stesse scelte. */
export function duplica(g: Grafo, nodo: string, ctx: Contesto): (Grafo & { nuovo: string }) | null {
  const originale = passo(g, nodo);
  const fuori = uscite(g, nodo);
  if (!originale || !ePassoLineare(originale) || fuori.length > 1) return null;
  const nuovo = id(ctx);
  const config = structuredClone(originale.config_json ?? {}) as Record<string, unknown>;
  if ("dbNodeId" in config) config.dbNodeId = nuovo;
  const ora = new Date().toISOString();
  const copia: AutomationNode = { ...originale, id: nuovo, config_json: config, created_at: ora, updated_at: ora };
  return { ...inserisci(g, { da: nodo, a: fuori[0]?.to_node_id ?? null, etichetta: null, collegamento: fuori[0]?.id }, copia, ctx), nuovo };
}

/** Il vicino con cui il passo può scambiarsi di posto, o null: un bivio o una partenza non si scavalcano. */
function vicino(g: Grafo, nodo: string, verso: "su" | "giu"): string | null {
  if (!ePassoLineare(passo(g, nodo))) return null;
  const ponte = verso === "su" ? entrate(g, nodo) : uscite(g, nodo);
  if (ponte.length !== 1 || ponte[0].label) return null;
  const altro = verso === "su" ? ponte[0].from_node_id : ponte[0].to_node_id;
  const sotto = verso === "su" ? nodo : altro;
  if (!ePassoLineare(passo(g, altro)) || entrate(g, sotto).length !== 1 || uscite(g, sotto).length > 1 || uscite(g, verso === "su" ? altro : nodo).length !== 1) return null;
  if (uscite(g, sotto).some((c) => c.label)) return null;
  return altro;
}
export const siPuoSpostare = (g: Grafo, nodo: string, verso: "su" | "giu") => vicino(g, nodo, verso) !== null;

export function sposta(g: Grafo, nodo: string, verso: "su" | "giu"): Grafo | null {
  const altro = vicino(g, nodo, verso);
  if (!altro) return null;
  const [sopra, sotto] = verso === "su" ? [altro, nodo] : [nodo, altro];
  const a = passo(g, sopra)!, b = passo(g, sotto)!;
  return {
    nodes: g.nodes.map((n) => n.id === sopra ? { ...n, position_x: b.position_x, position_y: b.position_y }
      : n.id === sotto ? { ...n, position_x: a.position_x, position_y: a.position_y } : n),
    connections: g.connections.map((c) => c.to_node_id === sopra ? { ...c, to_node_id: sotto }
      : c.from_node_id === sopra ? { ...c, from_node_id: sotto, to_node_id: sopra }
      : c.from_node_id === sotto ? { ...c, from_node_id: sopra } : c),
  };
}
