import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita.ts";
import { originePeggiore, type Apertura, type Muro, type Origine, type Planimetria, type PrezzoVocePlanimetria } from "../../../shared/planimetrie/modello.ts";
import { chiaveLavoro, lavoriDaPianta, nomeGenere, stanzaDelMuro, type Lavoro, type OggettoLavoro } from "@/lib/planimetrie/primaEDopo";
import { QUANTITA_LOCALI, chiaveLocale, unitaComputo } from "@/lib/planimetrie/computo";
import { eLavorazioneIndotta, studioVariante, type RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { conPrezziProposti, tipiDaCercare, type FontiPrezzi, type TipoLavorazione } from "@/lib/planimetrie/prezziProposti";
import {
  arrotondaDecimale, calcolaVoce, MAX_MISURE_VOCE, misuraVuota, voceVuota,
  type BozzaComputo, type MisuraEditor, type VoceEditor,
} from "./editorNativo";

export type OrigineComputoPianta = NonNullable<BozzaComputo["piantaOrigine"]>;

/** La scheda della pianta riapre la stessa bozza per livello e proposta. */
export async function idComputoDallaPianta(origine: Pick<OrigineComputoPianta, "id" | "livelloId" | "propostaId">) {
  const nome = JSON.stringify(["computo-dalla-pianta", origine.id, origine.livelloId, origine.propostaId]);
  const byte = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nome)));
  byte[6] = (byte[6] & 0x0f) | 0x80;
  byte[8] = (byte[8] & 0x3f) | 0x80;
  const h = Array.from(byte.slice(0, 16), n => n.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type MisuraPropostaDallaPianta = {
  chiave: string;
  nome: string;
  riferimento: string;
  capitolo: string;
  unita: VoceEditor["unita"];
  quantita: number | null;
  quantificazioneSospesa?: boolean;
  origine: Origine;
  oggetto?: OggettoLavoro;
  calcolo?: string;
  chiavePrecedente?: string;
  /** Identità della stessa posa quando si aggiunge o si toglie la fornitura. */
  altraChiavePosa?: string;
  soloEsistente?: boolean;
  soloRilievo?: boolean;
  /** Il prezzo proposto, come nello studio della variante (listino aziendale, poi prezzo indicativo). */
  prezzo?: PrezzoVocePlanimetria;
};

const UNITA_STUDIO: Record<RigaStudio["unita"], VoceEditor["unita"]> = { "m²": "mq", "m³": "mc", m: "ml", cad: "pz", "a corpo": "a corpo", kg: "kg", l: "l" };

/** Le righe dello studio che il computo prende dalla pianta: pareti, aperture e ciò che le pareti si portano dietro. */
const nuovaRigaOpere = (r: Pick<RigaStudio, "id" | "pavimento" | "riferimento">) => !!r.pavimento ||
  (r.riferimento?.tipo === "locale" && (r.id === "locale-"+r.riferimento.id+"-battiscopa" || r.id === r.riferimento.id+"-rivestimento")) || r.id.startsWith("pacchetto-") || r.id.startsWith("opera-") || r.id.startsWith("superficie-");
export const righeOpere = (doc: Planimetria, livelloId: string, propostaId: string) => studioVariante(doc, propostaId).righe
  .filter(r => r.livelloId === livelloId && (r.riferimento?.tipo === "muro" || r.riferimento?.tipo === "apertura" || nuovaRigaOpere(r)));

/** Le lavorazioni da cercare nel listino per quotare le misure di questo progetto. */
export function tipiDaQuotare(doc: Planimetria, origine: Pick<OrigineComputoPianta, "livelloId" | "propostaId">): TipoLavorazione[] {
  return origine.propostaId ? tipiDaCercare(righeOpere(doc, origine.livelloId, origine.propostaId)) : [];
}

/**
 * Le misure che la pianta propone al computo (24/11/2026). Pareti, aperture e lavorazioni indotte
 * (macerie, ripristino, intonaco, tinteggiatura, battiscopa) vengono dalle stesse righe dello studio
 * della variante, con le stesse quantità; con `fonti` arrivano già quotate come lì (`conPrezziProposti`:
 * prezzo scritto nella variante, listino aziendale, prezzo indicativo dichiarato). Senza `fonti`
 * (chi non vede gli importi) restano senza prezzo.
 *
 * Le chiavi restano quelle di prima (`opera:<tipo>:<id>:<operazione>`, più `:<lavorazione>` per le
 * indotte) e `chiavePrecedente` quella di «Prima e dopo»: le bozze già salvate si ricollegano.
 */
export function misureDalProgetto(doc: Planimetria, origine: OrigineComputoPianta, fonti: FontiPrezzi | null = null, preparate?: RigaStudio[]): MisuraPropostaDallaPianta[] {
  const livello = doc.livelli.find(l => l.id === origine.livelloId);
  if (!livello) throw new Error("Il piano collegato è stato rimosso dalla planimetria.");
  const proposta = livello.proposte.find(p => p.id === origine.propostaId);
  if (origine.propostaId && !proposta) throw new Error("La proposta collegata è stata rimossa dalla planimetria.");
  const misure: MisuraPropostaDallaPianta[] = [];
  const mappa = calcolaQuantita(doc);
  const nomi = nomiAmbienti((proposta ?? livello.fatto).locali);
  const pavimentiSeparati = new Set<string>();
  if (proposta) {
    type Precedente = { stanza: string; lavoro: Lavoro; origine: Origine; calcolo?: string };
    const precedenti = new Map<string, Precedente>();
    const lavori = lavoriDaPianta(doc, livello.id, proposta.id, (stanza, lavoro, dettaglio) => {
      const { oggetto, operazione } = dettaglio;
      const chiave = `opera:${oggetto.tipo}:${oggetto.id}:${operazione}`;
      if (oggetto.tipo === "muro" || oggetto.tipo === "apertura") {
        precedenti.set(chiave, { stanza, lavoro, origine: dettaglio.origine, calcolo: dettaglio.calcolo });
        return;
      }
      if (lavoro.quantita <= 0) return;
      misure.push({
        chiave, chiavePrecedente: chiaveLavoro(stanza, lavoro),
        nome: lavoro.descrizione, riferimento: stanza, capitolo: nomeGenere(lavoro.genere),
        unita: lavoro.unita === "n" ? "pz" : lavoro.unita, quantita: lavoro.quantita,
        origine: dettaglio.origine, oggetto, calcolo: dettaglio.calcolo,
      });
    });
    const righe = (preparate ?? righeOpere(doc, livello.id, proposta.id)).map(r => fonti ? r : { ...r, prezzo: undefined });
    const opere: MisuraPropostaDallaPianta[] = [];
    const prezziLegacy = new Map((fonti ? conPrezziProposti(righe.filter(r => !nuovaRigaOpere(r)), fonti) : []).map(r => [r.id, r]));
    for (const originale of righe) {
      const r = prezziLegacy.get(originale.id) ?? originale;
      if (nuovaRigaOpere(r)) {
        if ((r.pavimento || r.id.startsWith("pacchetto-") && r.id.endsWith("-posa")) && r.riferimento) pavimentiSeparati.add(r.riferimento.id);
        const sospesa = !!r.quantificazioneSospesa || r.quantita === null;
        const locale = r.riferimento?.tipo === "locale" ? r.riferimento.id : undefined;
        const posa = locale && (r.pavimento?.tipo === "posa" || r.id.startsWith("pacchetto-") && r.id.endsWith("-posa"));
        const superficie = posa ? chiaveLocale("progetto:"+proposta.id, locale, "pavimento_mq") : undefined;
        const scheda = "opera:scheda:"+r.id;
        const chiave = superficie && r.pavimento?.sfrido === undefined ? superficie : scheda;
        const altraChiavePosa = superficie && (chiave === scheda ? superficie : scheda);
        const geometria = r.chiave === chiave && !r.misuraConfermata ? mappa[chiave]?.valore : undefined;
        opere.push({ chiave, altraChiavePosa, nome: r.descrizione, riferimento: (locale && nomi.get(locale)) || livello.nome, capitolo: r.fase,
          ...(locale ? { oggetto: { tipo: "locale" as const, id: locale, vista: "progetto" as const } } : {}),
          unita: UNITA_STUDIO[r.unita], quantita: sospesa ? null : geometria ?? r.quantita, quantificazioneSospesa: sospesa,
          origine: sospesa || r.stimata ? "stimata" : "da_documento", calcolo: r.criterio,
          ...(r.prezzo && Number.isFinite(r.prezzo.importo) && r.prezzo.importo >= 0 && r.prezzo.fonte.trim() && r.prezzo.unita === r.unita ? { prezzo: r.prezzo } : {}) });
        continue;
      }
      const { tipo, id } = r.riferimento!;
      const oggetto = tipo === "muro" ? proposta.muri.find(m => m.id === id) : proposta.aperture.find(a => a.id === id);
      if (!oggetto) continue;
      const base = `opera:${tipo}:${id}:${oggetto.stato}:${oggetto.tipo}`;
      const indotta = r.id !== id && eLavorazioneIndotta(r);
      const chiave = indotta ? `${base}:${r.id.slice(id.length + 1)}` : base;
      const prima = precedenti.get(base);
      const muro = tipo === "muro" ? oggetto as Muro : proposta.muri.find(m => m.id === (oggetto as Apertura).muroId);
      const stanza = prima?.stanza ?? (muro && stanzaDelMuro(muro, proposta.locali, livello.fatto.locali)) ?? "Generale";
      // Quantità sospesa nello studio (scala, struttura o funzione da riscontrare): il computo tiene
      // la misura geometrica, dichiarata stimata, invece di perdere la voce.
      const sospesa = r.quantita === null;
      if (sospesa && (indotta || !prima)) continue;
      const quantita = sospesa ? prima!.lavoro.quantita : r.quantita!;
      const unita = sospesa ? (prima!.lavoro.unita === "n" ? "pz" : prima!.lavoro.unita) : UNITA_STUDIO[r.unita];
      if (quantita <= 0) continue;
      const prezzo = r.prezzo && unitaComputo(UNITA_STUDIO[r.unita]) === unitaComputo(unita) ? r.prezzo : undefined;
      opere.push({
        chiave, nome: r.descrizione, riferimento: stanza, capitolo: r.fase, unita, quantita,
        chiavePrecedente: !indotta && prima ? chiaveLavoro(prima.stanza, prima.lavoro) : `${stanza}|${r.descrizione}|${unita}`,
        origine: sospesa || r.stimata ? "stimata" : prima?.origine ?? "rilevata",
        oggetto: { tipo, id }, calcolo: sospesa ? prima!.calcolo : r.criterio,
        ...(prezzo ? { prezzo } : {}),
      });
    }
    misure.unshift(...opere);
    // Le vecchie bozze potevano già contenere una stima dei percorsi impiantistici.
    // I nuovi computi prendono i punti disegnati e possono aggiungere i metri a mano.
    for (const stanza of lavori.stanze.filter(s => s.stanza.startsWith("Impianti, tutta la casa"))) {
      for (const lavoro of stanza.lavori) misure.push({
        chiave: chiaveLavoro(stanza.stanza, lavoro), nome: lavoro.descrizione, riferimento: stanza.stanza,
        capitolo: nomeGenere(lavoro.genere), unita: lavoro.unita, quantita: lavoro.quantita,
        origine: "stimata", soloEsistente: true,
      });
    }
  }
  const ambito = proposta ? `progetto:${proposta.id}` : "fatto";
  const scelte = proposta ? QUANTITA_LOCALI.filter(q => q.id === "pavimento_mq") : QUANTITA_LOCALI;
  for (const locale of (proposta ?? livello.fatto).locali) {
    for (const scelta of scelte) {
      if (scelta.id === "pavimento_mq" && pavimentiSeparati.has(locale.id)) continue;
      const misura = mappa[chiaveLocale(ambito, locale.id, scelta.id)];
      if (!misura || misura.valore <= 0) continue;
      misure.push({
        chiave: misura.chiave, soloRilievo: true, nome: scelta.etichetta, riferimento: nomi.get(locale.id) ?? locale.nome,
        capitolo: proposta ? "Superfici" : "Misure da rilievo",
        unita: misura.unita === "n" ? "pz" : misura.unita, quantita: misura.valore, origine: misura.origine,
        oggetto: { tipo: "locale", id: locale.id, vista: proposta ? "progetto" : "fatto" },
      });
    }
  }
  return misure;
}

/** Nella prima bozza entrano le lavorazioni. Le superfici geometriche restano a disposizione. */
export function vociInizialiDaPianta(misure: readonly MisuraPropostaDallaPianta[], versione: number) {
  return vociDallaPianta(misure.filter(m => !m.soloRilievo && !m.soloEsistente), versione);
}

function decimale(n: number) {
  return String(arrotondaDecimale(n)).replace(".", ",");
}

/** Misure della variante che possono alimentare voci esistenti, anche senza una nuova posa. */
export function confrontoSuperficiProgetto(prima: Planimetria, dopo: Planimetria, livelloId: string, propostaId: string) {
  const locali = (documento: Planimetria) => {
    const mappa = calcolaQuantita(documento);
    const proposta = documento.livelli.find(l => l.id === livelloId)?.proposte.find(p => p.id === propostaId);
    return new Map((proposta?.locali ?? []).map(locale => {
      const misura = mappa[chiaveLocale(`progetto:${propostaId}`, locale.id, "pavimento_mq")];
      return [locale.id, { nome: locale.nome, superficie: misura?.valore ?? null }] as const;
    }));
  };
  const iniziali = locali(prima), finali = locali(dopo);
  return [...new Set([...iniziali.keys(), ...finali.keys()])].flatMap(id => {
    const a = iniziali.get(id), b = finali.get(id);
    const da = a?.superficie ?? null, aMq = b?.superficie ?? null;
    return da === aMq ? [] : [{ id, nome: (b ?? a)!.nome, prima: da, dopo: aMq }];
  });
}

export function gruppiMisureDallaPianta(proposte: readonly MisuraPropostaDallaPianta[]) {
  const gruppi = new Map<string, MisuraPropostaDallaPianta[]>();
  const inOrdine: MisuraPropostaDallaPianta[][] = [];
  for (const misura of proposte) {
    // La vecchia chiave di collegamento non distingue listini, prezzi o quantità sospese.
    const chiave = JSON.stringify([misura.chiavePrecedente ?? misura.chiave, misura.capitolo, misura.nome,
      misura.riferimento, misura.unita, misura.prezzo?.importo, misura.prezzo?.fonte, misura.prezzo?.tariffa,
      misura.quantita === null || !!misura.quantificazioneSospesa]);
    let gruppo = gruppi.get(chiave);
    if (!gruppo || gruppo.length >= MAX_MISURE_VOCE) {
      gruppo = [];
      inOrdine.push(gruppo);
      gruppi.set(chiave, gruppo);
    }
    gruppo.push(misura);
  }
  return inOrdine.map(misure => ({
    prima: misure[0], misure, quantita: misure.some(m => m.quantita === null || m.quantificazioneSospesa) ? null : arrotondaDecimale(misure.reduce((totale, m) => totale + arrotondaDecimale(m.quantita!), 0)),
  }));
}

function misuraDallaPianta(proposta: MisuraPropostaDallaPianta, versione: number): MisuraEditor {
  return {
    ...misuraVuota(), descrizione: [proposta.riferimento, proposta.calcolo].filter(Boolean).join(" · ").slice(0, 30000), formula: proposta.quantita === null || proposta.quantificazioneSospesa ? "" : decimale(proposta.quantita),
    dallaPianta: { chiave: proposta.chiave, versione, origine: proposta.origine },
  };
}

export function voceDallaPianta(proposta: MisuraPropostaDallaPianta, versione: number): VoceEditor {
  const { prezzo } = proposta;
  return {
    ...voceVuota(),
    capitolo: proposta.capitolo,
    descrizione: `${proposta.nome} — ${proposta.riferimento}`,
    unita: proposta.unita,
    corpo: proposta.unita === "a corpo",
    daQuantificare: proposta.quantita === null || !!proposta.quantificazioneSospesa,
    noteMisure: proposta.calcolo ?? "",
    ...(prezzo ? { prezzo: String(prezzo.importo), fonte: prezzo.fonte, tariffa: prezzo.tariffa } : {}),
    misure: [misuraDallaPianta(proposta, versione)],
  };
}

/** Quanto vale una proposta col prezzo proposto; null se il prezzo manca. */
export const importoProposto = (quantita: number | null, prezzo?: PrezzoVocePlanimetria) =>
  quantita !== null && prezzo ? arrotondaDecimale(quantita * prezzo.importo) : null;

export function vociDallaPianta(proposte: readonly MisuraPropostaDallaPianta[], versione: number) {
  return gruppiMisureDallaPianta(proposte).map(({ prima, misure }) => {
    const voce = voceDallaPianta(prima, versione);
    voce.misure.push(...misure.slice(1).map(m => misuraDallaPianta(m, versione)));
    return voce;
  });
}

type ModificaPianta = { prima: VoceEditor; dopo: VoceEditor };

export function confrontaComputoConPianta(
  voci: readonly VoceEditor[],
  proposte: readonly MisuraPropostaDallaPianta[],
  versione: number,
  propostePrecedenti: readonly MisuraPropostaDallaPianta[] = proposte,
) {
  const propostePerChiave = new Map(proposte.map(p => [p.chiave, p]));
  for (const p of proposte) {
    if (p.altraChiavePosa && !propostePerChiave.has(p.altraChiavePosa)) propostePerChiave.set(p.altraChiavePosa, p);
  }
  const gruppiPrecedenti = new Map<string, string[]>();
  for (const p of propostePrecedenti) {
    if (!p.chiavePrecedente) continue;
    const gruppo = gruppiPrecedenti.get(p.chiavePrecedente) ?? [];
    gruppo.push(p.chiave);
    gruppiPrecedenti.set(p.chiavePrecedente, gruppo);
  }
  const collegate = new Set<string>();
  const variazioni: ModificaPianta[] = [];
  const misurePerVoce = new Map<string, MisuraPropostaDallaPianta[]>();
  const daVerificare: { voce: VoceEditor; misura: MisuraEditor; motivo: string }[] = [];
  const nuove = voci.map(voce => {
    const collegateAllaVoce: MisuraPropostaDallaPianta[] = [];
    let daRivedere = false;
    const misure = voce.misure.map(misura => {
      const fonte = misura.dallaPianta;
      if (!fonte) return misura;
      const componenti = fonte.componenti ?? gruppiPrecedenti.get(fonte.chiave);
      const chiavi = componenti ?? [fonte.chiave];
      const trovate: MisuraPropostaDallaPianta[] = [];
      for (const chiave of chiavi) {
        collegate.add(chiave);
        const p = propostePerChiave.get(chiave);
        if (p) {
          collegate.add(p.chiave);
          trovate.push(p);
        }
      }
      collegateAllaVoce.push(...trovate);
      const motivo = trovate.length !== chiavi.length ? "Misura assente nella nuova versione"
        : trovate.some(p => unitaComputo(p.unita) !== unitaComputo(voce.unita)) ? "Unità di misura diversa" : null;
      if (motivo) {
        daRivedere = true;
        daVerificare.push({ voce, misura, motivo });
        return misura;
      }
      if (fonte.versione > versione) return misura;
      if (trovate.some(p => p.quantita === null || p.quantificazioneSospesa)) {
        if (fonte.versione === versione && voce.daQuantificare && !misura.formula && !misura.parti &&
          !misura.lunghezza && !misura.larghezza && !misura.altezza) return misura;
        return {
          ...misura, formula: "", parti: "", lunghezza: "", larghezza: "", altezza: "",
          dallaPianta: { ...fonte, origine: "stimata" as const, versione },
        };
      }
      if (fonte.versione === versione && (!componenti || fonte.componenti)) return misura;
      const quantita = arrotondaDecimale(trovate.reduce((totale, p) => totale + p.quantita, 0));
      return {
        ...misura,
        formula: decimale(quantita),
        dallaPianta: { ...fonte, ...(!componenti && trovate[0]?.altraChiavePosa === fonte.chiave ? {chiave:trovate[0].chiave} : {}), origine: originePeggiore(...trovate.map(p => p.origine)), versione, ...(componenti ? { componenti } : {}) },
      };
    });
    if (collegateAllaVoce.length) misurePerVoce.set(voce.id, collegateAllaVoce);
    if (daRivedere || misure.every((m, i) => m === voce.misure[i])) return voce;
    const dopo = { ...voce, misure, ...(collegateAllaVoce.some(p => p.quantita === null || p.quantificazioneSospesa) ? { daQuantificare: true } : {}) };
    if (calcolaVoce(dopo).quantita !== calcolaVoce(voce).quantita) variazioni.push({ prima: voce, dopo });
    return dopo;
  });
  return {
    voci: nuove, variazioni, daVerificare,
    disponibili: proposte.filter(p => !p.soloEsistente && !collegate.has(p.chiave)),
    misurePerVoce,
    haMisureDaAggiornare: nuove.some((v, i) => v !== voci[i]),
  };
}
