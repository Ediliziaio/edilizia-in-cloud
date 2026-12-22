import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita.ts";
import { originePeggiore, type Apertura, type Muro, type Origine, type Planimetria, type PrezzoVocePlanimetria } from "../../../shared/planimetrie/modello.ts";
import { chiaveLavoro, lavoriDaPianta, nomeGenere, righeDiOggetto, stanzaDelMuro, type Lavoro, type OggettoLavoro } from "@/lib/planimetrie/primaEDopo";
import { LISTINO_IMPIANTI } from "@/lib/planimetrie/listinoImpianti";
import { eVoceDellaSicurezza } from "@/lib/planimetrie/sicurezzaComputo";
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
  /** Proposta a parte (le opere esterne di una sopraelevazione): nel computo resta fuori dal totale. */
  opzionale?: boolean;
};

const UNITA_LAVORO: Record<Lavoro["unita"], VoceEditor["unita"]> = { mq: "mq", ml: "ml", mc: "mc", n: "pz", kg: "kg", l: "l", "a corpo": "a corpo" };
const UNITA_STUDIO: Record<RigaStudio["unita"], VoceEditor["unita"]> = { "m²": "mq", "m³": "mc", m: "ml", cad: "pz", "a corpo": "a corpo", kg: "kg", l: "l" };

/** Le righe dello studio di questo piano: le stesse dell'editor, della scheda e del fascicolo, senza scartarne nessuna. */
export const righeOpere = (doc: Planimetria, livelloId: string, propostaId: string) => studioVariante(doc, propostaId).righe
  .filter(r => r.livelloId === livelloId);

const NUMERO_CAPITOLO = /^(\d{2}) /;
/** In una nuova costruzione il capitolo numerato del cantiere; altrimenti la fase di lavoro. */
const capitoloDi = (r: RigaStudio) => NUMERO_CAPITOLO.test(r.gruppo) ? r.gruppo : r.fase;
const prezzoValido = (r: RigaStudio) => r.prezzo && Number.isFinite(r.prezzo.importo) && r.prezzo.importo >= 0 &&
  r.prezzo.fonte.trim() && r.prezzo.unita === r.unita ? r.prezzo : undefined;

/** Le vecchie bozze tenevano i metri degli impianti sotto questo nome: la riga di oggi si ricollega a quelle. */
const TUTTA_LA_CASA = "Impianti, tutta la casa (stima)";
const lineaDellaStima = (id: string) => {
  const chiave = /^impianto-.+?-(impianti:.+)$/.exec(id)?.[1];
  return chiave ? LISTINO_IMPIANTI.find(v => v.id === chiave) : undefined;
};

/** Le lavorazioni da cercare nel listino per quotare le misure di questo progetto. */
export function tipiDaQuotare(doc: Planimetria, origine: Pick<OrigineComputoPianta, "livelloId" | "propostaId">): TipoLavorazione[] {
  return origine.propostaId ? tipiDaCercare(righeOpere(doc, origine.livelloId, origine.propostaId)) : [];
}

/**
 * Le misure che la pianta propone al computo. Tutte le lavorazioni vengono dalle righe dello studio
 * della variante, con le stesse quantità e, con `fonti`, gli stessi prezzi (`conPrezziProposti`: prezzo
 * scritto nella variante, listino aziendale, prezzario, prezzo indicativo dichiarato): il totale del
 * computo è quello dell'editor. Senza `fonti` (chi non vede gli importi) restano senza prezzo.
 *
 * Fino al 22/12/2026 qui arrivavano solo pareti, aperture e finiture: pavimento radiante, tubi e cavi
 * restavano fuori senza dirlo, i punti impianto entravano senza prezzo, e una demolizione da
 * riscontrare entrava con la misura geometrica mentre lo studio la teneva sospesa.
 *
 * Pareti, aperture e oggetti disegnati tengono la loro chiave (`opera:<tipo>:<id>:<operazione>`, più
 * `:<lavorazione>` per le indotte) e `chiavePrecedente` quella di «Prima e dopo»: le bozze già salvate
 * si ricollegano. Tutto il resto ha la chiave della riga di studio (`opera:scheda:<id>`).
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
    const disegnati: (Precedente & { chiave: string; oggetto: OggettoLavoro })[] = [];
    const lavori = lavoriDaPianta(doc, livello.id, proposta.id, (stanza, lavoro, dettaglio) => {
      const { oggetto, operazione } = dettaglio;
      const chiave = `opera:${oggetto.tipo}:${oggetto.id}:${operazione}`;
      const voce = { stanza, lavoro, origine: dettaglio.origine, calcolo: dettaglio.calcolo };
      if (oggetto.tipo === "muro" || oggetto.tipo === "apertura") precedenti.set(chiave, voce);
      else if (lavoro.quantita > 0) disegnati.push({ ...voce, chiave, oggetto });
    });
    const grezze = preparate ?? righeOpere(doc, livello.id, proposta.id);
    const righe = fonti ? conPrezziProposti(grezze, fonti) : grezze.map((r): RigaStudio => ({ ...r, prezzo: undefined }));
    const perId = new Map(righe.map(r => [r.id, r]));
    // Un oggetto disegnato resta una misura sua, nella sua stanza, col prezzo della riga di studio che
    // lo conta. Quello che gli oggetti non coprono (il resto della riga) entra come riga di studio.
    const coperte = new Map<string, number>();
    for (const d of disegnati) {
      const base: MisuraPropostaDallaPianta = {
        chiave: d.chiave, chiavePrecedente: chiaveLavoro(d.stanza, d.lavoro), nome: d.lavoro.descrizione, riferimento: d.stanza,
        capitolo: nomeGenere(d.lavoro.genere), unita: UNITA_LAVORO[d.lavoro.unita], quantita: d.lavoro.quantita, origine: d.origine, oggetto: d.oggetto, calcolo: d.calcolo,
      };
      const { ids, misuraPropria } = righeDiOggetto(doc, livello, proposta, d.oggetto);
      const candidate = ids.map(id => perId.get(id)).filter(r => !!r);
      const riga = misuraPropria ? undefined : candidate.find(r => UNITA_STUDIO[r.unita] === base.unita &&
        (r.quantita ?? 0) - (coperte.get(r.id) ?? 0) >= d.lavoro.quantita - 0.011);
      if (!riga) {
        // La misura la dà la riga di studio (metri di dotazione, m² di piscina, quantità sospesa): l'oggetto non si conta due volte.
        misure.push(misuraPropria || candidate.length ? { ...base, soloEsistente: true } : base);
        continue;
      }
      coperte.set(riga.id, (coperte.get(riga.id) ?? 0) + d.lavoro.quantita);
      const prezzo = prezzoValido(riga);
      misure.push({ ...base, capitolo: capitoloDi(riga), ...(d.lavoro.genere === "arredi" ? { nome: riga.descrizione } : {}), ...(prezzo ? { prezzo } : {}) });
    }
    const opere: MisuraPropostaDallaPianta[] = [];
    const riprese = new Set<string>();
    for (const r of righe) {
      const riferimento = r.riferimento;
      const oggetto = riferimento?.tipo === "muro" ? proposta.muri.find(m => m.id === riferimento.id)
        : riferimento?.tipo === "apertura" ? proposta.aperture.find(a => a.id === riferimento.id) : undefined;
      const sospesa = !!r.quantificazioneSospesa || r.quantita === null;
      const prezzo = prezzoValido(r);
      const comune = {
        nome: r.descrizione, capitolo: capitoloDi(r), unita: UNITA_STUDIO[r.unita], quantificazioneSospesa: sospesa,
        ...(prezzo ? { prezzo } : {}), ...(r.aParte ? { opzionale: true } : {}),
      };
      if (riferimento && oggetto && (r.id === riferimento.id || eLavorazioneIndotta(r))) {
        const { tipo, id } = riferimento;
        const base = `opera:${tipo}:${id}:${oggetto.stato}:${oggetto.tipo}`;
        const indotta = r.id !== id;
        const prima = precedenti.get(base);
        const muro = tipo === "muro" ? oggetto as Muro : proposta.muri.find(m => m.id === (oggetto as Apertura).muroId);
        const stanza = prima?.stanza ?? (muro && stanzaDelMuro(muro, proposta.locali, livello.fatto.locali)) ?? "Generale";
        if (!sospesa && r.quantita! <= 0) continue;
        // Sospesa nello studio (scala, struttura o funzione da riscontrare) vuol dire sospesa anche qui: la
        // misura letta dal disegno si vede nel calcolo, ma non entra nel totale finché qualcuno non la conferma.
        const letta = sospesa && !indotta && prima?.calcolo ? ` · Letta dal disegno: ${prima.calcolo}` : "";
        opere.push({
          ...comune, chiave: indotta ? `${base}:${r.id.slice(id.length + 1)}` : base, riferimento: stanza, quantita: sospesa ? null : r.quantita,
          chiavePrecedente: !indotta && prima ? chiaveLavoro(prima.stanza, prima.lavoro) : `${stanza}|${r.descrizione}|${UNITA_STUDIO[r.unita]}`,
          origine: sospesa || r.stimata ? "stimata" : prima?.origine ?? "rilevata",
          oggetto: { tipo, id }, calcolo: r.criterio + letta,
        });
        continue;
      }
      const coperta = coperte.get(r.id) ?? 0;
      const resto = sospesa ? null : coperta ? arrotondaDecimale(r.quantita! - coperta) : r.quantita!;
      if (resto !== null && resto < 0.011) continue;
      const locale = riferimento?.tipo === "locale" ? riferimento.id : undefined;
      const posa = locale && (r.pavimento?.tipo === "posa" || r.id.startsWith("pacchetto-") && r.id.endsWith("-posa"));
      if (locale && (r.pavimento || posa)) pavimentiSeparati.add(locale);
      const superficie = posa ? chiaveLocale("progetto:"+proposta.id, locale, "pavimento_mq") : undefined;
      const scheda = "opera:scheda:"+r.id;
      const chiave = superficie && r.pavimento?.sfrido === undefined ? superficie : scheda;
      const altraChiavePosa = superficie && (chiave === scheda ? superficie : scheda);
      const geometria = r.chiave === chiave && !r.misuraConfermata ? mappa[chiave]?.valore : undefined;
      const linea = lineaDellaStima(r.id);
      const stima = linea && chiaveLavoro(TUTTA_LA_CASA, { descrizione: linea.descrizione, unita: linea.unita });
      if (stima) riprese.add(stima);
      opere.push({
        ...comune, chiave, altraChiavePosa, ...(stima ? { chiavePrecedente: stima } : {}),
        riferimento: (locale && nomi.get(locale)) || livello.nome,
        ...(locale ? { oggetto: { tipo: "locale" as const, id: locale, vista: riferimento?.fatto ? "fatto" as const : "progetto" as const } } : {}),
        quantita: resto === null ? null : geometria ?? resto,
        origine: sospesa || r.stimata ? "stimata" : "da_documento", calcolo: r.criterio,
      });
    }
    const tutte = inOrdineDiCantiere([...opere, ...misure]);
    misure.splice(0, misure.length, ...tutte);
    // I metri di impianto che lo studio non conta (le reti che c'erano già) restano solo per le bozze di allora.
    for (const stanza of lavori.stanze.filter(s => s.stanza.startsWith("Impianti, tutta la casa"))) {
      for (const lavoro of stanza.lavori) {
        const chiave = chiaveLavoro(stanza.stanza, lavoro);
        if (!riprese.has(chiave)) misure.push({
          chiave, nome: lavoro.descrizione, riferimento: stanza.stanza,
          capitolo: nomeGenere(lavoro.genere), unita: UNITA_LAVORO[lavoro.unita], quantita: lavoro.quantita,
          origine: "stimata", soloEsistente: true,
        });
      }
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

/** Un capitolo tutto insieme, nell'ordine in cui compare; quelli numerati della nuova costruzione nell'ordine del cantiere. */
function inOrdineDiCantiere(misure: MisuraPropostaDallaPianta[]) {
  const capitoli = [...new Set(misure.map(m => m.capitolo))];
  const posto = new Map(capitoli.map((c, i) => [c, (Number(NUMERO_CAPITOLO.exec(c)?.[1] ?? 100)) * 1000 + i]));
  return misure.map((m, i) => ({ m, i })).sort((a, b) => posto.get(a.m.capitolo)! - posto.get(b.m.capitolo)! || a.i - b.i).map(({ m }) => m);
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
    // «Tubo radiante · Bagno» dice già la stanza: ripeterla dopo il trattino la scriveva due volte.
    descrizione: proposta.nome.split(" · ").includes(proposta.riferimento) ? proposta.nome : `${proposta.nome} — ${proposta.riferimento}`,
    unita: proposta.unita,
    corpo: proposta.unita === "a corpo",
    daQuantificare: proposta.quantita === null || !!proposta.quantificazioneSospesa,
    noteMisure: proposta.calcolo ?? "",
    ...(proposta.opzionale ? { opzionale: true } : {}),
    // Il ponteggio della parte S del prezzario è un costo della sicurezza: non soggetto a ribasso.
    ...(eVoceDellaSicurezza(prezzo?.tariffa) ? { sicurezza: true } : {}),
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
