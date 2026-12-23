// «D.» su un riquadro non è una doccia finché non lo dice chi ha misurato.
//
// Il 23/12/2026 la lettura di un bagno a L ha disegnato una doccia attaccata alla vasca partendo da
// quella lettera sola, e in quel bagno la doccia non c'era; in quello accanto, stessa mano, «D.» era
// davvero una doccia. Da qui l'oggetto non si disegna: resta il suo posto e la domanda.

import { distanzaDalContorno, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import type { SiglaDaChiarire, VerificaLettura } from "../../../shared/planimetrie/letturaTipi.ts";
import { nominaDoccia } from "../../../shared/planimetrie/puntiRilievo.ts";
import type { PiantaGenerata } from "./generazione.ts";
import type { ElementoAI, RispostaAI } from "./rispostaAI.ts";

/**
 * Solo per lo schizzo: una doccia che il foglio non nomina, nella stanza dove c'è già una vasca, l'ha dedotta
 * la lettura da un riquadro. Senza vasca resta com'è: lì la forma del piatto basta quasi sempre.
 */
export function docciaDaConfermare(r: RispostaAI): RispostaAI {
  const stanza = (e: ElementoAI) => {
    if (r.locali.length < 2) return 0;
    const centro = { x: (e.riquadro[0] + e.riquadro[2]) / 2, y: (e.riquadro[1] + e.riquadro[3]) / 2 };
    return r.locali.findIndex((l) => (!e.piano || !l.piano || e.piano === l.piano) && puntoNelPoligono(centro, l.contorno.map(([x, y]) => ({ x, y }))));
  };
  const conVasca = new Set((r.elementi ?? []).filter((e) => e.tipo === "vasca").map(stanza));
  if (!conVasca.size) return r;
  return { ...r, elementi: r.elementi!.map((e) => e.tipo === "doccia" && !e.sigla && !nominaDoccia(e.scritta) && conVasca.has(stanza(e))
    ? { ...e, sigla: { scritta: "", possibili: ["doccia"] } } : e) };
}

interface RiquadroInAttesa {
  sigla: SiglaDaChiarire;
  stanza?: { id: string; nome: string };
}

/** Toglie dal disegno gli oggetti senza nome e restituisce il posto che occupavano. */
function separa(g: PiantaGenerata): { pianta: PiantaGenerata; inAttesa: RiquadroInAttesa[] } {
  const { sigle_da_chiarire, ...generazione } = g.generazione;
  if (!sigle_da_chiarire?.length) return { pianta: g, inAttesa: [] };
  const sigle = new Map(sigle_da_chiarire.map((s) => [s.id, s]));
  const inAttesa: RiquadroInAttesa[] = [];
  const livelli = g.planimetria.livelli.map((l) => ({ ...l, fatto: { ...l.fatto, elementi: l.fatto.elementi.filter((e) => {
    const s = sigle.get(e.id);
    if (!s) return true;
    const daQui = (c: { contorno: Array<{ x: number; y: number }> }) => puntoNelPoligono(e.posizione, c.contorno) ? 0 : distanzaDalContorno(e.posizione, c.contorno);
    const stanza = [...l.fatto.locali].sort((a, b) => daQui(a) - daQui(b))[0];
    inAttesa.push({
      sigla: { scritta: s.scritta, possibili: s.possibili, livelloId: l.id, posizione: e.posizione, rotazione: e.rotazione, larghezza: e.larghezza, profondita: e.profondita },
      ...(stanza ? { stanza: { id: stanza.id, nome: stanza.nome } } : {}),
    });
    return false;
  }) } }));
  return { pianta: { ...g, planimetria: { ...g.planimetria, livelli }, generazione }, inAttesa };
}

function cosaSiLegge({ sigla: s, stanza }: RiquadroInAttesa): string {
  const riquadro = `${Math.round(s.larghezza)} × ${Math.round(s.profondita)} cm${stanza ? ` (${stanza.nome})` : ""}`;
  return s.scritta
    ? `Sul foglio c'è scritto solo «${s.scritta}» in un riquadro di ${riquadro}`
    : `Accanto alla vasca la lettura vede una doccia di ${riquadro}, ma sul foglio non c'è scritto`;
}

/** Schizzo: una domanda per ogni riquadro, con il suo posto. Vengono prima delle altre perché cambiano il disegno. */
export function sigleComeDomande(g: PiantaGenerata): { pianta: PiantaGenerata; domande: VerificaLettura[] } {
  const { pianta, inAttesa } = separa(g);
  return { pianta, domande: inAttesa.map((r, i) => ({
    id: `sigla-${i + 1}`, tipo: "elementi", descrizione: `${cosaSiLegge(r)}: cosa c'è qui?`,
    ...(r.stanza ? { riferimento: { livelloId: r.sigla.livelloId, tipo: "locale" as const, oggettoId: r.stanza.id, campo: "posizione" as const } } : {}),
    sigla: r.sigla,
  })) };
}

/** Gli altri ingressi non hanno l'elenco delle domande: l'oggetto resta fuori e lo si dice. */
export function sigleComeAvvisi(g: PiantaGenerata): PiantaGenerata {
  const { pianta, inAttesa } = separa(g);
  if (!inAttesa.length) return pianta;
  return { ...pianta, generazione: { ...pianta.generazione, avvisi: [...pianta.generazione.avvisi,
    ...inAttesa.map((r) => `${cosaSiLegge(r)}: una lettera non dice quale sanitario è, quindi non l'ho disegnato. Aggiungilo dall'editor.`)] } };
}
