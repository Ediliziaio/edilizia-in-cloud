import { puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import { eAmbienteInterno, type Elemento, type Planimetria } from "../../../shared/planimetrie/modello";
import { modelloArredo } from "../../../shared/planimetrie/modelliArredo";
import { daPlanimetria, elementoAModello, elementoDaModello, localiPerPosa, prossimaProposta } from "@/components/planimetrie/editor/adattatore";
import { arredaStanza, destinazioneArredabile, STILI_ARREDO, type StileArredo } from "@/components/planimetrie/editor/arreda";
import { CATALOGO_ARREDI_3D, nomeDelTipo } from "@/components/planimetrie/editor/catalogo";

export interface ScenarioArredi {
  stile: StileArredo;
  nome: string;
  documento: Planimetria;
  aggiunti: string[];
  saltati: string[];
  avvisi: string[];
}

const arrediInterni = new Set(CATALOGO_ARREDI_3D.filter(voce => voce.gruppo !== "Giardino e piscina" && voce.gruppo !== "Finiture" && voce.gruppo !== "Sicurezza e domotica" && voce.tipo !== "nicchia_doccia").map(voce => voce.tipo));

type SceltaAmbiente = { livelloId: string; propostaId: string; localeId: string };

/** Confronto in memoria della variante selezionata. Ogni risultato è un documento indipendente. */
export function preparaConfrontoArredi(documento: Planimetria, { livelloId, propostaId, localeId }: SceltaAmbiente): ScenarioArredi[] {
  const livello = documento.livelli.find(p => p.id === livelloId);
  const proposta = livello?.proposte.find(p => p.id === propostaId);
  const locale = proposta?.locali.find(l => l.id === localeId);
  if (!livello || !proposta || !locale) throw new Error("Seleziona un ambiente della variante di progetto.");
  if (locale.contorno.length < 3 || !eAmbienteInterno(locale) || !destinazioneArredabile(locale.destinazione))
    throw new Error("Per questo ambiente il confronto degli arredi non è disponibile.");

  // Il simbolo 2D di uno scarico o di una presa rappresenta un punto, non un ostacolo largo 24 cm.
  // I corpi fisici (collettore, radiatore, split e quadro) rimangono nella verifica degli ingombri.
  const puntiImpianto = new Set(["punto_acqua","scarico","punto_luce","presa","interruttore"]);
  const esistenti = new Set(livello.fatto.elementi.map(e => e.id));
  const collegati = new Set(proposta.tracciatiImpianti?.flatMap(t => [t.daId, t.aId]));
  const conservati: string[] = [];
  const daSostituire = new Set<string>();
  for (const e of proposta.elementi) {
    if (!arrediInterni.has(e.tipo) || e.stato === "da_demolire") continue;
    if (e.localeId ? e.localeId !== localeId : !puntoNelPoligono(e.posizione, locale.contorno)) continue;
    // Se due zone si sovrappongono, solo un'appartenenza dichiarata permette di sostituire l'oggetto.
    const ambiguo = !e.localeId && proposta.locali.some(l => l.id !== localeId && puntoNelPoligono(e.posizione, l.contorno));
    const misureDocumentate = e.fonteIngombro === "riquadro_tavola" || Object.values(e.origineMisure ?? {}).some(o => o === "rilevata" || o === "da_documento");
    if (misureDocumentate || e.stato !== "nuovo" || e.origine !== "stimata" || esistenti.has(e.id) || collegati.has(e.id) || ambiguo || e.tipo === "scaldasalviette")
      conservati.push(nomeDelTipo(e.tipo));
    else daSostituire.add(e.id);
  }
  const elementiBase = proposta.elementi.filter(e => !daSostituire.has(e.id));
  const pianta = { ...daPlanimetria(documento, livelloId, propostaId), locali: localiPerPosa(proposta.locali),
    elementi: elementiBase.filter(e => !puntiImpianto.has(e.tipo)).map(e => elementoDaModello(e, e.stato ?? "esistente")) };

  const usatiNelDocumento = new Set(documento.livelli.flatMap(p => [p.fatto, ...p.proposte].flatMap(s =>
    [...s.locali, ...s.muri, ...s.aperture, ...s.elementi, ...s.quote, ...s.testi, ...(s.aree ?? [])].map(e => e.id))));
  const impronte = new Map<string, string>();
  return (Object.keys(STILI_ARREDO) as StileArredo[]).map(stile => {
    const risultato = arredaStanza(pianta, localeId, "progetto", locale.destinazione, { stile });
    const ids = new Set(risultato.aggiunti);
    // Il comando dell'editor usa UUID temporanei: gli scenari in sola lettura restano riproducibili.
    let numero = 0;
    const nuovi: Elemento[] = (risultato.pianta.elementi ?? []).filter(e => ids.has(e.id)).map(e => {
      let id: string;
      do { id = `confronto-${stile}-${++numero}`; } while (usatiNelDocumento.has(id));
      return { ...elementoAModello(e,"nuovo"), id, localeId };
    });
    const copia = structuredClone(documento);
    const variante = copia.livelli.find(p => p.id === livelloId)!.proposte.find(p => p.id === propostaId)!;
    variante.elementi = [...variante.elementi.filter(e => !daSostituire.has(e.id)), ...nuovi];
    const avvisi: string[] = [];
    if (locale.finiture) avvisi.push("Finiture del progetto conservate.");
    if (conservati.length) avvisi.push("Elementi mantenuti nella posizione di progetto: " + conservati.join(", ") + ".");
    if (nuovi.length && ["bagno", "lavanderia", "cucina"].includes(locale.destinazione))
      avvisi.push("Verificare che gli allacci disponibili servano la posizione dei nuovi arredi.");
    const impronta = JSON.stringify(nuovi.map(e => [e.tipo, e.modello, e.posizione, e.rotazione, e.larghezza, e.profondita, e.altezza]));
    const precedente = impronte.get(impronta);
    if (!nuovi.length) avvisi.push("Nessun nuovo arredo collocato.");
    if (precedente) avvisi.push("La disposizione e i modelli coincidono con lo stile " + precedente + ".");
    else impronte.set(impronta, STILI_ARREDO[stile]);
    return { stile, nome: STILI_ARREDO[stile], documento: copia,
      aggiunti: nuovi.map(e => {
        const tipo = nomeDelTipo(e.tipo);
        const modello = modelloArredo(e.tipo, e.modello)?.nome;
        return modello ? tipo + " · " + modello : tipo;
      }),
      saltati: risultato.saltati, avvisi };
  });
}

/** Duplica l'ambito su tutti i piani dove esiste: sul piano scelto applica solo la disposizione mostrata. */
export function nuovaVarianteArredi(documento: Planimetria, scelta: SceltaAmbiente, soluzione: ScenarioArredi) {
  const varianteScelta = soluzione.documento.livelli.find(l => l.id === scelta.livelloId)?.proposte.find(p => p.id === scelta.propostaId);
  const locale = varianteScelta?.locali.find(l => l.id === scelta.localeId);
  if (!varianteScelta || !locale || !soluzione.aggiunti.length) throw new Error("Nessun arredo da applicare alla variante.");
  const id = prossimaProposta({ proposte: documento.livelli.flatMap(l => l.proposte) });
  const nome = (locale.nome + " · " + soluzione.nome.split(" · ")[0]).slice(0, 120);
  const livelli = documento.livelli.map(l => {
    const base = l.proposte.find(p => p.id === scelta.propostaId);
    if (!base) return l;
    const alternativa = { ...structuredClone(l.id === scelta.livelloId ? varianteScelta : base), id, nome, alternativaDi: base.id };
    return { ...l, proposte: [...l.proposte, alternativa] };
  });
  const materiali = documento.materialiProgetto?.[`progetto:${scelta.propostaId}`];
  return { id, nome, documento: { ...documento, livelli, ...(materiali && { materialiProgetto: {
    ...documento.materialiProgetto, [`progetto:${id}`]: structuredClone(materiali),
  } }) } };
}
