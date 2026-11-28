import { aggiungiParete, chiudiStanze, MISURE_APERTURA } from "@/components/planimetrie/editor/comandi";
import { aPlanimetria, daPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { distanza, distanzaDalContorno, interniSovrapposti, puntoNelPoligono, proiezioneSulSegmento } from "../../../shared/planimetrie/geometria.ts";
import type { ElementoLetturaTavola, PuntoTavola, TipoTavola } from "../../../shared/planimetrie/letturaAssistita.ts";
import type { Livello, Muro, Planimetria, Punto, Ricalco, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { leggiTavolaTecnica } from "./analisiTavola";
import { leggiRiscontriRaster } from "./rilevaAutoRaster";
import { destinazioneDa } from "../../../supabase/functions/planimetria-genera/rispostaAI.ts";
import { rilevaSullaTavola } from "./rilevaTavola";
import { aperturaCopertaDaiCanali, dentroTavola } from "./tavolaTecnica";
import { conAperturaVerificata, posizioneVano } from "./verificaTavola";

export const ETICHETTE_TAVOLA: Record<TipoTavola, string> = { muro: "Muro", porta: "Porta", finestra: "Finestra", scala: "Scala", locale: "Nome del locale", terrazzo: "Possibile terrazzo", superficie: "Superficie indicata" };

export async function leggiTavolaArchiviata(url: string, signal: AbortSignal) {
  const risposta = await fetch(url, { signal });
  if (!risposta.ok) throw new Error("Tavola non disponibile. Riapri il piano e riprova.");
  return leggiImmagineTavola(await risposta.blob(), signal);
}

export async function leggiImmagineTavola(file: Blob, signal: AbortSignal, schizzo = false) {
  const { tavola, righe, etichetteLette } = await leggiTavolaTecnica(file, signal, { schizzo, superficiMinute: !schizzo });
  const { larghezza, altezza } = tavola.raster;
  const testi = tavola.tipo === "hvac" ? righe.filter((riga) => dentroTavola(riga, tavola.area)) : righe;
  const elementi = rilevaSullaTavola(tavola.raster, testi, schizzo);
  if (!schizzo && tavola.tipo !== "hvac") {
    const riscontri = await leggiRiscontriRaster(file, false).catch((): undefined => undefined);
    signal.throwIfAborted();
    for (const [indice, proposta] of (riscontri?.affacci ?? []).entries()) {
      const zona = proposta.zoneFoto?.[0];
      if (zona) elementi.push({ id: proposta.id, tipo: "terrazzo", stato: "da_verificare", nome: `Possibile terrazzo ${indice + 1}`, zona });
    }
  }
  return {
    elementi: tavola.tipo === "hvac" ? elementi.filter((e) =>
      e.tipo !== "superficie" && ((e.tipo !== "porta" && e.tipo !== "finestra") || !aperturaCopertaDaiCanali(e.zona, tavola))) : elementi,
    etichetteLette, righe, larghezza, altezza,
    avvisi: [
      ...(Math.min(larghezza, altezza) < 500 ? ["Immagine a risoluzione ridotta: confronta soprattutto piccoli vani, arredi e quote con il documento originale."] : []),
      ...(elementi.filter(e=>e.tipo==="muro").length > 50 ? ["Molte tracce di parete candidate: arredi e tratteggi possono essere stati scambiati per muri. Controlla la selezione prima della ricostruzione."] : []),
    ],
  };
}

const arrotonda = (n: number) => Math.round(n * 100) / 100;

function coordinate(p: PuntoTavola, ricalco: Ricalco) {
  return { x: arrotonda(ricalco.x + p.x * ricalco.larghezzaCm), y: arrotonda(ricalco.y - p.y * ricalco.larghezzaCm * ricalco.proporzione) };
}

/** Un varco può interrompere le linee della parete nella tavola. Si collega il
 * tratto solo quando entrambe le estremità corrispondono a muri già nel modello. */
function trattoTraMuri(muri: Muro[], da: Punto, a: Punto): Muro | undefined {
  const luce = distanza(da, a);
  if (luce < 5) return undefined;
  const verso = { x: (a.x - da.x) / luce, y: (a.y - da.y) / luce };
  const estremi = muri.filter((m) => m.stato !== "da_demolire").flatMap((muro) => [
    { muro, punto: muro.p1, opposto: muro.p2 }, { muro, punto: muro.p2, opposto: muro.p1 },
  ]);
  const lato = (p: Punto, segno: number) => estremi.filter(({ muro, punto, opposto }) => {
    const tratto = distanza(punto, opposto);
    const parallelo = ((opposto.x - punto.x) * verso.x + (opposto.y - punto.y) * verso.y) / tratto;
    return distanza(p, punto) <= Math.min(12, Math.max(5, muro.spessore / 2)) && parallelo * segno > 0.98;
  }).sort((m, n) => distanza(p, m.punto) - distanza(p, n.punto))[0];
  const prima = lato(da, -1);
  const dopo = lato(a, 1);
  if (!prima || !dopo || prima.muro.id === dopo.muro.id || distanza(prima.punto, dopo.punto) < 5) return undefined;
  return { ...prima.muro, id: crypto.randomUUID(), p1: prima.punto, p2: dopo.punto,
    altezza: Math.min(prima.muro.altezza, dopo.muro.altezza), origine: "da_documento" };
}

/** Individua il locale sulla geometria attuale anche se è cambiata dopo la lettura. */
export function localePerSuperficie(piano: Livello, elemento: ElementoLetturaTavola, propostaId?: string) {
  const stato = propostaId ? piano.proposte.find(p => p.id === propostaId) : piano.fatto;
  if (!stato) return undefined;
  if (!piano.ricalco || elemento.tipo !== "superficie") return undefined;
  const z = elemento.zona;
  const centro = coordinate(elemento.puntoTrascritto ?? { x: z.x + z.larghezza / 2, y: z.y + z.altezza / 2 }, piano.ricalco);
  if (stato.locali.some(l => distanzaDalContorno(centro, l.contorno) <= .02)) return undefined;
  const candidati = stato.locali.filter(l => puntoNelPoligono(centro, l.contorno));
  return candidati.length === 1 ? candidati[0] : undefined;
}

function applicaSuperficie(piano: Livello, elemento: ElementoLetturaTavola, stato: StatoPianta, propostaId?: string): StatoPianta {
  const locale = localePerSuperficie(piano, elemento, propostaId);
  if (!locale) throw new Error("La scritta deve trovarsi dentro un solo locale. Verifica i perimetri nell’editor.");
  const mq = elemento.superficieMq;
  if (mq === undefined || !Number.isFinite(mq) || mq <= 0) throw new Error("Superficie illeggibile.");
  const inConflitto = piano.letturaAssistita?.elementi.some(e => e.tipo === "superficie" && e.stato !== "scartato"
    && (e.stato !== "inserito" || e.propostaId === propostaId)
    && e.superficieMq !== mq && localePerSuperficie(piano, e, propostaId)?.id === locale.id);
  if (inConflitto) throw new Error("Ci sono superfici diverse nello stesso locale. Verifica le scritte e scarta quella errata.");
  return { ...stato, locali: stato.locali.map(l => l === locale ? { ...l, superficieDichiarataMq: mq } : l) };
}

function applicaAlPiano(doc: Planimetria, piano: Livello, ricalco: Ricalco, elemento: ElementoLetturaTavola, propostaId?: string, chiudiAmbienti = true): StatoPianta {
  const { zona, tratto, tipo } = elemento;
  const origineInPianta = ricalco.calibrata ? "da_documento" : "stimata";
  if (tipo === "superficie") {
    const stato = propostaId ? piano.proposte.find(p => p.id === propostaId) : piano.fatto;
    if (!stato) throw new Error("La proposta selezionata non è più disponibile.");
    return applicaSuperficie(piano, elemento, stato, propostaId);
  }
  if (tipo === "terrazzo") {
    const angoli = [
      { x: zona.x, y: zona.y }, { x: zona.x + zona.larghezza, y: zona.y },
      { x: zona.x + zona.larghezza, y: zona.y + zona.altezza }, { x: zona.x, y: zona.y + zona.altezza },
    ].map(p => coordinate(p, ricalco));
    const sovrapposti = piano.fatto.locali.filter(l => interniSovrapposti(angoli, l.contorno));
    if (sovrapposti.length) {
      const [presente] = sovrapposti;
      const giaDisegnato = sovrapposti.length === 1 && ["balcone", "terrazzo"].includes(presente.destinazione)
        && angoli.every(p => distanzaDalContorno(p, presente.contorno) < 1)
        && presente.contorno.every(p => distanzaDalContorno(p, angoli) < 1);
      if (giaDisegnato) return piano.fatto;
      throw new Error("Lo spazio evidenziato si sovrappone a un locale già disegnato. Verifica il contorno nell’editor.");
    }
    const numero = piano.fatto.locali.filter(l => l.destinazione === "terrazzo").length + 1;
    return { ...piano.fatto, locali: [...piano.fatto.locali, {
      id: crypto.randomUUID(), destinazione: "terrazzo", nome: numero === 1 ? "Terrazzo" : `Terrazzo ${numero}`,
      contorno: angoli, aperto: true, altezza: 270, origine: "stimata",
    }] };
  }
  if (tipo === "locale") {
    const posizione = coordinate({ x: zona.x + zona.larghezza / 2, y: zona.y + zona.altezza / 2 }, ricalco);
    const nome = elemento.nome!.trim();
    const locale = piano.fatto.locali.find((l) => puntoNelPoligono(posizione, l.contorno));
    return locale ? { ...piano.fatto, locali: piano.fatto.locali.map((l) => l === locale ? { ...l, nome, destinazione: l.destinazione === "altro" ? destinazioneDa(null, nome) : l.destinazione } : l) }
      : { ...piano.fatto, testi: [...piano.fatto.testi, { id: crypto.randomUUID(), posizione, testo: nome, rotazione: 0 }] };
  }
  if (!tratto) throw new Error("La proposta non ha posizioni da inserire.");
  const da = coordinate(tratto.da, ricalco);
  const a = coordinate(tratto.a, ricalco);
  const spessore = arrotonda(tratto.spessore * ricalco.larghezzaCm);
  const lunghezza = arrotonda(distanza(da, a));
  const centro = { x: (da.x + a.x) / 2, y: (da.y + a.y) / 2 };

  if (tipo === "muro") {
    if (spessore < 1) throw new Error("Verifica la scala della tavola e lo spessore di questo muro.");
    const duplicato = piano.fatto.muri.some((muro) => [da, a].every((p) => distanza(p, proiezioneSulSegmento(p, muro.p1, muro.p2).punto) <= Math.min(8, muro.spessore / 2)));
    if (duplicato) return piano.fatto;
    const esito = aggiungiParete(daPlanimetria(doc, piano.id), { ...da, y: -da.y }, { ...a, y: -a.y }, { spessore, origine: origineInPianta });
    if (!esito.id) throw new Error("Il tratto è troppo corto per essere aggiunto come muro.");
    return aPlanimetria(chiudiAmbienti ? chiudiStanze(esito.pianta) : esito.pianta, doc, piano.id).livelli.find((l) => l.id === piano.id)!.fatto;
  }
  if (tipo === "scala") {
    const sopra = doc.livelli.filter((l) => l.quota > piano.quota).sort((l, r) => l.quota - r.quota)[0];
    return { ...piano.fatto, elementi: [...piano.fatto.elementi, {
      id: crypto.randomUUID(), tipo: "scala", posizione: centro,
      rotazione: Math.abs(da.x - a.x) > Math.abs(da.y - a.y) ? 90 : 0,
      larghezza: spessore, profondita: lunghezza, altezza: sopra ? sopra.quota - piano.quota : 280,
      stato: "esistente", origine: "stimata",
    }] };
  }

  let stato = piano.fatto;
  let vano: ReturnType<typeof posizioneVano>;
  try { vano = posizioneVano(stato, centro, tipo, lunghezza); }
  catch {
    const sostegno = trattoTraMuri(stato.muri, da, a);
    if (!sostegno) throw new Error("Apri l’editor e traccia per intero la parete del vano, poi conferma la proposta.");
    stato = { ...stato, muri: [...stato.muri, { ...sostegno, origine: origineInPianta }] };
    vano = { muro: sostegno, larghezza: arrotonda(distanza(sostegno.p1, sostegno.p2)), offset: 0 };
  }
  const { muro, larghezza, offset } = vano;
  const distanzaDaAsse = (p: typeof da) => distanza(p, proiezioneSulSegmento(p, muro.p1, muro.p2).punto);
  if ([da, a].some((p) => distanzaDaAsse(p) > Math.max(5, muro.spessore / 2))) {
    throw new Error("La parete selezionata non segue il vano. Allineala nell’editor prima di confermare.");
  }
  const misure = MISURE_APERTURA[tipo];
  const davanzale = Math.min(misure.davanzale, Math.max(0, muro.altezza - 30));
  const completo = conAperturaVerificata(stato, {
    id: crypto.randomUUID(), muroId: muro.id, tipo, larghezza, offset, davanzale,
    altezza: Math.min(misure.altezza, muro.altezza - davanzale), manovra: "battente", stato: "esistente", origine: "stimata",
    origineMisure: { larghezza: origineInPianta, offset: origineInPianta },
  }, false);
  if (stato === piano.fatto) return completo;
  const conVano = { ...doc, livelli: doc.livelli.map((l) => l === piano ? { ...l, fatto: completo } : l) };
  const pianta = daPlanimetria(conVano, piano.id);
  return aPlanimetria(chiudiAmbienti ? chiudiStanze(pianta) : pianta, conVano, piano.id).livelli.find((l) => l.id === piano.id)!.fatto;
}

export function esaminaPropostaTavola(doc: Planimetria, livelloId: string, id: string, esito: "inserito" | "scartato", bozzaInScalaIndicativa = false, propostaSuperficieId?: string, chiudiAmbienti = true): Planimetria {
  const piano = doc.livelli.find((p) => p.id === livelloId);
  const lettura = piano?.letturaAssistita;
  if (!piano || !lettura || !piano.ricalco || lettura.percorso !== piano.ricalco.percorso) throw new Error("La tavola del piano è cambiata.");
  const elemento = lettura.elementi.find((e) => e.id === id);
  if (!elemento || elemento.stato !== "da_verificare") return doc;
  const indicativa = esito === "inserito" && elemento.tipo !== "superficie" && piano.ricalco.calibrata !== true;
  if (indicativa && !bozzaInScalaIndicativa) throw new Error("Imposta la scala del piano nell’editor prima di aggiungere elementi.");
  const propostaId = esito === "inserito" && elemento.tipo === "superficie" ? propostaSuperficieId : undefined;
  const stato = esito === "inserito" ? applicaAlPiano(doc, piano, piano.ricalco, elemento, propostaId, chiudiAmbienti) : piano.fatto;
  return { ...doc, livelli: doc.livelli.map((l) => l === piano ? {
    ...l, ...(propostaId ? { proposte: l.proposte.map(p => p.id === propostaId ? { ...p, ...stato } : p) } : { fatto: stato }),
    ...(indicativa ? { riscontroScala: { stato: "da_verificare" } as const } : {}),
    letturaAssistita: { ...lettura, elementi: lettura.elementi.map((e) => e === elemento ? { ...e, stato: esito, ...(propostaId ? { propostaId } : {}) } : e) },
  } : l) };
}

/** Nel lotto di letture si ricostruiscono i vani una volta sola, sulla rete di pareti completa. */
export function chiudiLocaliTavola(doc: Planimetria, livelloId: string): Planimetria {
  const piano = doc.livelli.find(l => l.id === livelloId);
  if (!piano) throw new Error("Il piano non è disponibile.");
  const completo = aPlanimetria(chiudiStanze(daPlanimetria(doc, livelloId)), doc, livelloId);
  const fatto = completo.livelli.find(l => l.id === livelloId)!.fatto;
  return { ...doc, livelli: doc.livelli.map(l => l === piano ? { ...l, fatto } : l) };
}

export function trascriviSuperficieTavola(doc: Planimetria, livelloId: string, punto: PuntoTavola, testo: string) {
  const piano = doc.livelli.find(l => l.id === livelloId);
  if (!piano?.ricalco) throw new Error("La tavola del piano non è disponibile.");
  if (![punto.x, punto.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) throw new Error("Indica la posizione della scritta sulla tavola.");
  const numero = testo.trim(), mq = Number(numero.replace(",", "."));
  if (!/^\d{1,5}(?:[.,]\d{1,2})?$/.test(numero) || mq <= 0) throw new Error("Inserisci una superficie positiva in m², con al massimo due decimali.");
  const lettura = piano.letturaAssistita?.percorso === piano.ricalco.percorso ? piano.letturaAssistita : { percorso: piano.ricalco.percorso, elementi: [] };
  const giaPresente = lettura.elementi.find(e => e.stato !== "scartato" && e.tipo === "superficie" && e.superficieMq === mq
    && e.puntoTrascritto && Math.hypot(e.puntoTrascritto.x-punto.x, e.puntoTrascritto.y-punto.y) < .005);
  if (giaPresente) return { documento: doc, id: giaPresente.id };
  if (lettura.elementi.length >= 400) throw new Error("La tavola ha raggiunto il limite di elementi verificabili.");
  const id = "superficie-manuale-" + crypto.randomUUID();
  const proposta: ElementoLetturaTavola = {
    id, tipo: "superficie", superficieMq: mq, puntoTrascritto: { ...punto }, stato: "da_verificare",
    zona: { x: Math.max(0, Math.min(.98, punto.x-.01)), y: Math.max(0, Math.min(.98, punto.y-.01)), larghezza: .02, altezza: .02 },
  };
  return { id, documento: { ...doc, livelli: doc.livelli.map(l => l === piano
    ? { ...l, letturaAssistita: { ...lettura, elementi: [...lettura.elementi, proposta] } } : l) } };
}

export type TipoTracciaTavola = Extract<TipoTavola, "muro" | "porta" | "finestra">;

export function aggiornaLarghezzaTavolaIndicativa(doc: Planimetria, livelloId: string, metri: number): Planimetria {
  if (!Number.isFinite(metri) || metri < 1 || metri > 1000) throw new Error("Indica una larghezza di lavoro tra 1 e 1000 m.");
  const piano = doc.livelli.find((p) => p.id === livelloId);
  if (!piano?.ricalco || piano.ricalco.calibrata || piano.ricalco.bloccata) throw new Error("La tavola del piano ha già una scala fissata.");
  if (piano.fatto.muri.length || piano.proposte.length || piano.fatto.quote.length || piano.fatto.elementi.length || piano.fatto.locali.length
    || piano.fatto.testi.length || piano.fatto.aree?.length) throw new Error("Con geometria già disegnata, calibra la scala dall’editor.");
  const larghezzaCm = Math.round(metri * 100);
  return { ...doc, livelli: doc.livelli.map((l) => l === piano ? {
    ...l, ricalco: { ...piano.ricalco!, larghezzaCm, calibrata: false }, riscontroScala: { stato: "da_verificare" },
  } : l) };
}

export function aggiungiTracciaSullaTavola(doc: Planimetria, livelloId: string, tipo: TipoTracciaTavola, da: PuntoTavola, a: PuntoTavola, spessoreCm: number) {
  const piano = doc.livelli.find((p) => p.id === livelloId);
  if (!piano?.ricalco) throw new Error("La tavola del piano non è disponibile.");
  if ([da.x, da.y, a.x, a.y].some(n => !Number.isFinite(n) || n < 0 || n > 1)) throw new Error("Scegli due punti dentro la tavola.");
  if (distanza(coordinate(da, piano.ricalco), coordinate(a, piano.ricalco)) < 5) throw new Error("Scegli due punti distanti almeno 5 cm sulla bozza.");
  const spessore = spessoreCm / piano.ricalco.larghezzaCm;
  if (!Number.isFinite(spessore) || spessore <= 0 || spessore > 1) throw new Error("Indica uno spessore valido.");
  const margine = Math.max(0.003, spessore / 2);
  const x = Math.max(0, Math.min(da.x, a.x) - margine);
  const y = Math.max(0, Math.min(da.y, a.y) - margine);
  const id = `${tipo}-traccia-${crypto.randomUUID()}`;
  const lettura = piano.letturaAssistita?.percorso === piano.ricalco.percorso ? piano.letturaAssistita
    : { percorso: piano.ricalco.percorso, elementi: [] };
  if (lettura.elementi.length >= 400) throw new Error("Continua il ricalco nell’editor della planimetria.");
  const numero = lettura.elementi.filter((e) => e.id.startsWith(`${tipo}-traccia-`)).length + 1;
  const elemento: ElementoLetturaTavola = {
    id, tipo, nome: `${ETICHETTE_TAVOLA[tipo]} ricalcato · ${numero}`, stato: "da_verificare", tratto: { da, a, spessore },
    zona: { x, y, larghezza: Math.min(1, Math.max(da.x, a.x) + margine) - x, altezza: Math.min(1, Math.max(da.y, a.y) + margine) - y },
  };
  const conTraccia = { ...doc, livelli: doc.livelli.map((p) => p === piano ? {
    ...p, letturaAssistita: { ...lettura, elementi: [...lettura.elementi, elemento] },
  } : p) };
  return { documento: esaminaPropostaTavola(conTraccia, livelloId, id, "inserito", true), id };
}
