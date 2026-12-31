import { materialiDelProgetto, statoConMateriali } from "../../../../shared/planimetrie/materialiProgetto.ts";
import { circuitiRadianti } from "../../../../shared/planimetrie/circuitiRadianti.ts";
/**
 * Dal modello della planimetria (fase 1, `shared/planimetrie/modello.ts`, spiegato in
 * docs/planimetrie/modello.md) a ciò che il 3D legge (`PiantaPer3D`).
 *
 * Conversioni:
 *  - il modello ha y verso l'alto (come il DXF), il 3D legge y verso il basso (come lo
 *    schermo): y cambia segno. In 3D il punto (x, y) del modello finisce in
 *    (x/100, 0, -y/100), così dall'alto si rivede la pianta col suo «su» in cima;
 *  - aperture: il modello dà `offset` (inizio del vano dal p1), il 3D il centro;
 *  - elementi: il modello gira in senso antiorario, il 3D in senso orario.
 *    Il retro a 0° è verso l'alto del foglio, come nei simboli dell'editor;
 *  - stati: `da_demolire` → `demolire`; `varco` è un'apertura senza infisso.
 *
 * Il livello si disegna alla sua quota zero: un livello per volta.
 */
import { puntiTerreno } from "../../../../shared/planimetrie/terreno.ts";
import { rotazioneSchermo } from "../../../../shared/planimetrie/orientamento.ts";
import type { AlzataCad, Apertura, Elemento, Livello, Planimetria, StatoLavori, StatoPianta } from "../../../../shared/planimetrie/modello.ts";
import type { PiantaPer3D, StatoOggetto } from "./tipi";
import { anteDi, eScorrevole, misureOscurante, sistemaDi, zanzarieraDi } from "../../../../shared/planimetrie/serramenti.ts";

const stato = (s: StatoLavori | undefined): StatoOggetto => (s === "da_demolire" ? "demolire" : s === "nuovo" ? "nuovo" : "esistente");
const giu = (p: { x: number; y: number }) => ({ x: p.x, y: -p.y });

/** Stessa direzione dell'editor 2D, senza il precedente mezzo giro involontario. */
export const rotazione3D = rotazioneSchermo;

export function daStatoPianta(s: StatoPianta): PiantaPer3D {
  return {
    ...(s.superficiFiniture?.length ? { superficiFiniture: s.superficiFiniture } : {}),
    muri: s.muri.map((m) => ({ id: m.id, a: giu(m.p1), b: giu(m.p2), spessore: m.spessore, altezza: m.altezza, stato: stato(m.stato) })),
    aperture: s.aperture.map((a) => ({
      id: a.id,
      muroId: a.muroId,
      tipo: a.tipo,
      posizione: a.offset + a.larghezza / 2,
      larghezza: a.larghezza,
      altezza: a.altezza,
      davanzale: a.davanzale,
      stato: stato(a.stato),
      ...(a.verso ? { cardineP2: a.verso.cardine === "p2", latoApertura: a.verso.lato } : {}),
      ...(a.sistema === "fisso" ? { fisso: true } : {}),
      ...(a.tipo === "finestra" || a.tipo === "portafinestra" || a.ante !== undefined || a.sistema !== undefined
        ? { ante: anteDi(a), scorrevole: eScorrevole(sistemaDi(a)) }
        : {}),
      ...oscurante3D(a),
      ...zanzariera3D(a),
    })),
    locali: s.locali.map((l) => ({ id: l.id, nome: l.nome, destinazione: l.destinazione, contorno: l.contorno.map(giu), altezza: l.altezza, unita: l.unita,
      ...(l.finiture ? { finiture: l.finiture } : {}), ...(l.aperto ? { aperto: true } : {}) })),
    elementi: s.elementi.map(daElemento),
    ...(s.tracciatiImpianti?.length ? { tracciatiImpianti: s.tracciatiImpianti.map(t => ({ ...t, vertici: t.vertici.map(giu) })) } : {}),
    ...(s.pavimentoRadiante?.length ? { pavimentoRadiante: s.pavimentoRadiante } : {}),
    ...(s.collettoreRadiante ? { reteRadiante: {
      collettore: { ...s.collettoreRadiante, posizione: giu(s.collettoreRadiante.posizione) },
      circuiti: circuitiRadianti(s).map(c => ({ ...c, mandata: c.mandata.map(giu), ritorno: c.ritorno.map(giu), serpentina: c.serpentina.map(giu) })),
    } } : {}),
    ...(s.aree?.length ? { aree: s.aree.filter((a) => a.stato !== "da_demolire").map((a) => ({ id: a.id, tipo: a.tipo, contorno: a.contorno.map(giu), recinzione: a.recinzione, quota: a.quota })) } : {}),
  };
}

function oscurante3D(a: Apertura): { oscurante?: NonNullable<import("./tipi").AperturaPer3D["oscurante"]> } {
  const o = misureOscurante(a);
  if (!o) return {};
  return { oscurante: { tipo: o.tipo, ante: o.ante, ...(o.cassonetto ? { cassonetto: { tipo: o.cassonetto.tipo, altezza: o.cassonetto.altezza, profondita: o.cassonetto.profondita } } : {}) } };
}

function zanzariera3D(a: Apertura): { zanzariera?: NonNullable<import("./tipi").AperturaPer3D["zanzariera"]> } {
  const z = zanzarieraDi(a);
  if (!z) return {};
  const o = misureOscurante(a);
  return { zanzariera: { tipo: z, altezzaPersa: o?.cassonetto?.tipo === "monoblocco" ? o.cassonetto.altezza : 0 } };
}

function daElemento(e: Elemento) {
  return {
    id: e.id,
    tipo: e.tipo,
    centro: giu(e.posizione),
    rotazione: rotazione3D(e.rotazione),
    larghezza: e.larghezza,
    profondita: e.profondita,
    altezza: e.altezza,
    ...(e.quotaDaPavimento !== undefined ? { quotaDaPavimento: e.quotaDaPavimento } : {}),
    localeId: e.localeId ?? undefined,
    ...(e.colore ? { colore: e.colore } : {}),
    ...(e.modello ? { modello: e.modello } : {}),
    ...(e.trattiSimbolo ? { trattiSimbolo: e.trattiSimbolo } : {}),
    ...(e.alzateCad ? { alzateCad: e.alzateCad.map(([a, b]): AlzataCad => [giu(a), giu(b)]) } : {}),
  };
}

/**
 * Le due piante che il visore mostra: lo stato di fatto e il progetto (la proposta
 * scelta, o la prima; senza proposte il progetto è il fatto).
 */
export function pianteDaPlanimetria(p: Planimetria, scelta: { livelloId?: string; propostaId?: string; materialiAmbito?: string } = {}): { fatto: PiantaPer3D; progetto: PiantaPer3D; livello: Livello | null } {
  const livello = (scelta.livelloId ? p.livelli.find((l) => l.id === scelta.livelloId) : undefined) ?? p.livelli[0] ?? null;
  if (!livello) {
    const vuota: PiantaPer3D = { muri: [], aperture: [], locali: [], elementi: [] };
    return { fatto: vuota, progetto: vuota, livello: null };
  }
  const materialiFatto = materialiDelProgetto(p, scelta.materialiAmbito ?? "fatto");
  const fatto = { ...daStatoPianta(statoConMateriali(livello.fatto, materialiFatto)), infissiProgetto: materialiFatto.infissi };
  const proposta = scelta.propostaId ? livello.proposte.find((pr) => pr.id === scelta.propostaId) : livello.proposte[0];
  // una proposta fatta prima delle aree esterne non le ha: valgono quelle di oggi
  const materialiProposta = proposta ? materialiDelProgetto(p, scelta.materialiAmbito ?? `progetto:${proposta.id}`) : materialiFatto;
  const statoProposta = proposta ? (proposta.aree === undefined && livello.fatto.aree ? { ...proposta, aree: livello.fatto.aree } : proposta) : livello.fatto;
  const progetto: PiantaPer3D = { ...daStatoPianta(statoConMateriali(statoProposta, materialiProposta)),
    infissiProgetto: materialiProposta.infissi };
  if (proposta) {
    progetto.interventiEdilizi = proposta.interventiEdilizi;
    progetto.statoInterventi = statoProposta;
    const rimossi = new Set(proposta.elementi.filter(e => e.stato === "da_demolire").map(e => e.id));
    progetto.elementi = progetto.elementi.filter(e => !rimossi.has(e.id));
  }
  // il tetto è del piano, uguale oggi e nel progetto; il terreno è di tutta la pianta
  const punti = puntiTerreno(p).map((q) => ({ x: q.x, y: -q.y, quota: q.quota }));
  const extra = { nord: p.nord, ...(livello.tetto ? { tetto: livello.tetto } : {}), ...(punti.length ? { terreno: punti } : {}) };
  return { fatto: { ...fatto, ...extra }, progetto: { ...progetto, ...extra }, livello };
}
