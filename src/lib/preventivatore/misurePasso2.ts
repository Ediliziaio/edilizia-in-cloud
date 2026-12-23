/**
 * Le misure scritte al passo 2 degli otto preventivatori edili, portate nelle quantità del computo.
 *
 * Solo funzioni pure. Due passaggi:
 *  1. `misurePasso2`: dai campi del progetto alle misure che si possono usare (pavimento 6 m², gronde 40 m…);
 *  2. `misuraDellaVoce`: quale di quelle misure è la quantità di una voce, letta da descrizione, capitolo e unità.
 *
 * Regola: nel dubbio non si propone niente. Una quantità mancante si vede, una sbagliata finisce nel prezzo.
 * E una quantità già scritta non si cambia mai da sola: qui nascono proposte, le conferma chi scrive il preventivo.
 */
import type { AperturaBagno, ZonaRivestitaBagno } from "@/lib/bagni/catenaSopralluogo";
import { ALTEZZA_RIVESTIMENTO_DI_SERIE_M, mqRivestimento } from "@/lib/bagni/calcoli";
import { calcSuperficieFalda, stimaLattoneria } from "@/lib/tetti/calcoli";
import { stimaSuperficiVani } from "@/lib/ristrutturazione/calcoli";
import { misureValide, type DettagliVoce } from "@/lib/computo/vociDettagli";
import { aggiornaProgressioneDaValore } from "@/lib/preventivi/progressioneVoce";

export type ModuloEdile = "bagni" | "ristrutturazione" | "pavimenti" | "tetti" | "elettrico" | "climatizzazione" | "termoidraulico" | "piscine";

export type Grandezza =
  | "pavimento" | "rivestimento" | "soffitti" | "pareti" | "tinteggiature"
  | "falda" | "gronde" | "pluviali" | "punti" | "unita_interne" | "terminali" | "specchio_acqua";

export interface Misura {
  valore: number;
  unita: "mq" | "ml" | "cad";
  /** Calcolata a partire da altre misure (pareti da superficie e vani, gronde dal perimetro), non scritta. */
  stima: boolean;
}

/** Perché una misura scritta al passo 2 non si può usare: si dice, invece di tacere. */
export type AvvisoMisure = "piu_bagni" | "ristrutturazione_parziale" | "tetto_parziale" | "falda_discordante";

export interface MisurePasso2 {
  modulo: ModuloEdile;
  valori: Partial<Record<Grandezza, Misura>>;
  avvisi: AvvisoMisure[];
}

/** I campi del progetto che servono qui: ogni modulo ha i suoi, gli altri restano assenti. */
export interface DatiPasso2 {
  tipo_intervento?: string | null;
  modello_snapshot?: { modelId?: string | null } | null;
  immobile_superficie_mq?: number | null;
  numero_bagni?: number | null; perimetro_ml?: number | null; altezza_rivestimento_m?: number | null;
  numero_vani?: number | null; altezza_media_m?: number | null;
  superficie_pianta_mq?: number | null; pendenza_pct?: number | null;
  numero_punti?: number | null; numero_unita_interne?: number | null; numero_terminali?: number | null;
}

const positivo = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/** Le falde calcolate e la superficie scritta a mano devono dire lo stesso tetto, a meno del 2%. */
const TOLLERANZA_FALDA = 0.02;
const PAVIMENTI_SENZA_POSA = new Set(["giardino", "verde", "irrigazione", "recinzioni", "scale"]);

export function misurePasso2(
  modulo: ModuloEdile,
  dati: DatiPasso2,
  extra: { aperture?: ReadonlyArray<Pick<AperturaBagno, "larghezzaCm" | "altezzaCm" | "davanzaleCm">>; zone?: readonly ZonaRivestitaBagno[] } = {},
): MisurePasso2 {
  const valori: MisurePasso2["valori"] = {};
  const avvisi: AvvisoMisure[] = [];
  const metti = (g: Grandezza, v: unknown, unita: Misura["unita"], stima = false) => {
    const valore = positivo(v);
    if (valore !== null) valori[g] = { valore, unita, stima };
  };
  const mq = positivo(dati.immobile_superficie_mq);
  const tipo = dati.tipo_intervento ?? null;
  const modello = dati.modello_snapshot?.modelId ?? null;

  switch (modulo) {
    case "bagni": {
      const perimetro = positivo(dati.perimetro_ml);
      // Vasca in doccia, solo doccia, solo sanitari: si tocca un pezzo del bagno, non tutto il pavimento.
      if (tipo === "vasca_in_doccia" || tipo === "sostituzione_sanitari" || modello === "doccia") break;
      if ((dati.numero_bagni ?? 1) > 1) { if (mq || perimetro) avvisi.push("piu_bagni"); break; }
      metti("pavimento", mq, "mq");
      if (perimetro) {
        const altezza = positivo(dati.altezza_rivestimento_m);
        metti("rivestimento", mqRivestimento(perimetro, altezza ?? ALTEZZA_RIVESTIMENTO_DI_SERIE_M, extra.aperture ?? [], extra.zone).nettoMq, "mq", altezza === null);
      }
      break;
    }
    case "ristrutturazione": {
      if (tipo === "ristrutturazione_parziale") { if (mq) avvisi.push("ristrutturazione_parziale"); break; }
      if (tipo !== null && tipo !== "ristrutturazione_completa") break;
      metti("pavimento", mq, "mq");
      metti("soffitti", mq, "mq");
      const vani = positivo(dati.numero_vani), altezza = positivo(dati.altezza_media_m);
      // Senza vani e altezza le pareti verrebbero da una stanza sola di 100 m²: meglio niente.
      if (mq && vani && altezza) {
        const s = stimaSuperficiVani(mq, altezza, vani);
        metti("pareti", s.pareti, "mq", true);
        metti("tinteggiature", s.tinteggiature, "mq", true);
      }
      break;
    }
    case "pavimenti":
      if (tipo === "manutenzione" || (modello && PAVIMENTI_SENZA_POSA.has(modello))) break;
      metti(modello === "pareti" ? "rivestimento" : "pavimento", mq, "mq");
      break;
    case "tetti": {
      const perimetro = positivo(dati.perimetro_ml);
      const pianta = positivo(dati.superficie_pianta_mq);
      const parziale = tipo === "rifacimento_parziale" || tipo === "manutenzione_straordinaria";
      if (parziale) { if (mq || pianta || perimetro) avvisi.push("tetto_parziale"); break; }
      // Pendenza vuota non vuol dire tetto piano: senza, la falda non si calcola.
      const falda = pianta && dati.pendenza_pct != null ? calcSuperficieFalda(pianta, dati.pendenza_pct) : null;
      if (mq && falda && Math.abs(mq - falda) > falda * TOLLERANZA_FALDA) avvisi.push("falda_discordante");
      else metti("falda", mq ?? (falda && Math.round(falda * 10) / 10), "mq", !mq);
      if (perimetro) {
        const l = stimaLattoneria(perimetro);
        metti("gronde", l.gronde_ml, "ml", true);
        metti("pluviali", l.pluviali_n, "cad", true);
      }
      break;
    }
    case "elettrico": metti("punti", dati.numero_punti, "cad"); break;
    case "climatizzazione":
      if (tipo !== "manutenzione_ordinaria") metti("unita_interne", dati.numero_unita_interne, "cad");
      break;
    case "termoidraulico": metti("terminali", dati.numero_terminali, "cad"); break;
    case "piscine": metti("specchio_acqua", mq, "mq"); break;
  }
  return { modulo, valori, avvisi };
}

// ─── Voce → misura ───────────────────────────────────────────────────────────

export interface VoceDaMisurare {
  id?: string;
  descrizione?: string | null;
  capitolo_nome?: string | null;
  unita_misura?: string | null;
  ambiente?: string | null;
}

/** La lavorazione riconosciuta: la grandezza che la misura e il lavoro fatto lì sopra (massetto, posa, demolizione…). */
interface Lavorazione { grandezza: Grandezza; lavoro: string }

const pulito = (t: string | null | undefined) =>
  (t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();

const RIMOZIONE = /\b(demoli|rimozion|rimuov|smontagg|asport|smaltiment|svellim|disfaciment|scrostam)/;
/** Un posto preciso della casa: la superficie di tutta la casa non è la sua. */
const POSTO_PRECISO = /\b(bagn[oi]|cucin[ae]|docci|balcon|terrazz|estern|camer[ae]|soggiorn|garage|box|cantin|scal[ae]|scalin|gradin|corridoi|ingress|lavander|loggi|portic|cortil|vialett|marciapied|facciat|nicchi)/;
/** Parole che cambiano la misura: bordi, accessori, impianti sotto il pavimento. */
const NON_A_SUPERFICIE = /\b(battiscop|zoccol|sogli|giunt|profil|bordo|bordi|raccord|riscaldament|radiant|a filo pavimento|sottopaviment|fascia|fasce|greca|decor|ripristin|riparaz|rappez|porzion|parzial|locale tecnico)/;
const PAVIMENTO = /\b(paviment|massett|autolivell|sottofond|parquet)/;
const MATERIALE_DA_PAVIMENTO = /\b(gres|parquet|laminat|lvt|pvc|vinil|linoleum|moquette|resin|microcement|cotto|marmo|pietra|piastrell|ceramic|levigatur|lucidatur)/;
const RIVESTIMENTO = /\b(rivestiment|paret[ei]\b)/;

const primo = (t: string, coppie: readonly (readonly [RegExp, string])[], altrimenti: string) => coppie.find(([r]) => r.test(t))?.[1] ?? altrimenti;
/** Fornitura e posa separate sono due lavori diversi sulla stessa superficie; insieme sono «finitura». */
const lavoroDiPosa = (t: string) => {
  if (RIMOZIONE.test(t)) return "rimozione";
  const altro = primo(t, [[/massett|sottofond/, "massetto"], [/autolivell/, "autolivellante"], [/impermeabil|guain/, "impermeabilizzazione"], [/levigat|lucidat/, "levigatura"], [/primer|fissativ/, "primer"]], "");
  if (altro) return altro;
  const fornitura = /\bfornitura/.test(t), posa = /\b(posa|posare)\b/.test(t);
  return fornitura && !posa ? "fornitura" : posa && !fornitura ? "posa" : "finitura";
};

function lavorazioneBagni(t: string, capitolo: string): Lavorazione | null {
  if (NON_A_SUPERFICIE.test(t) || /\b(docci|vasc|nicchi|tinteggi|pittur|verniciat|rasatur|intonac|cartongess|tramezz|mosaic|isolament|non rivestit|soffitt|scal[ae])/.test(t)) return null;
  const diChe = (x: string) => {
    const p = PAVIMENTO.test(x), r = RIVESTIMENTO.test(x);
    return p && r ? "ambigua" as const : p ? "pavimento" as const : r ? "rivestimento" as const : null;
  };
  const esito = diChe(t) ?? (MATERIALE_DA_PAVIMENTO.test(t) ? diChe(capitolo) : null);
  if (!esito || esito === "ambigua") return null;
  // Il rivestimento vecchio può essere più alto o più basso di quello nuovo: l'altezza scritta è quella nuova.
  if (esito === "rivestimento" && RIMOZIONE.test(t)) return null;
  return { grandezza: esito, lavoro: lavoroDiPosa(t) };
}

function lavorazioneRistrutturazione(t: string, capitolo: string): Lavorazione | null {
  if (POSTO_PRECISO.test(t) || NON_A_SUPERFICIE.test(t) || /\b(controsoffitt|contropare|tramezz|cartongess|legno|ferro|infiss|port[ae]\b|ringhier|termosifon|radiator)/.test(t)) return null;
  const pareti = /\bparet[ei]\b/.test(t), soffitti = /\bsoffitt/.test(t), pavimento = PAVIMENTO.test(t);
  const pittura = /\b(tinteggi|pittur|imbianc|idropittur)/.test(t);
  const preparazione = /\b(rasatur|stuccatur|fissativ|primer|preparazion|carteggiatur)/.test(t);
  if (pittura || (preparazione && !pavimento)) {
    if (pavimento) return null;
    const lavoro = pittura ? "tinteggiatura" : primo(t, [[/fissativ|primer/, "primer"], [/rasatur|stuccatur/, "rasatura"]], "preparazione");
    if (pareti !== soffitti) return { grandezza: pareti ? "pareti" : "soffitti", lavoro };
    return pareti || pittura ? { grandezza: "tinteggiature", lavoro } : null;
  }
  if (pareti || soffitti || /\brivestiment/.test(t)) return null;
  if (pavimento || (MATERIALE_DA_PAVIMENTO.test(t) && /\bpaviment/.test(capitolo) && !/\brivestiment/.test(capitolo))) return { grandezza: "pavimento", lavoro: lavoroDiPosa(t) };
  return null;
}

function lavorazionePavimenti(t: string, capitolo: string): Lavorazione | null {
  // Quanto si toglie non è per forza quanto si posa: la rimozione resta a chi scrive.
  if (RIMOZIONE.test(t) || POSTO_PRECISO.test(t) || NON_A_SUPERFICIE.test(t)) return null;
  const p = PAVIMENTO.test(t), r = RIVESTIMENTO.test(t);
  if (p && r) return null;
  if (r) return { grandezza: "rivestimento", lavoro: lavoroDiPosa(t) };
  const capPav = /\bpaviment/.test(capitolo), capRiv = /\brivestiment/.test(capitolo);
  if (p || (MATERIALE_DA_PAVIMENTO.test(t) && capPav && !capRiv)) return { grandezza: "pavimento", lavoro: lavoroDiPosa(t) };
  if (MATERIALE_DA_PAVIMENTO.test(t) && capRiv && !capPav) return { grandezza: "rivestimento", lavoro: lavoroDiPosa(t) };
  return null;
}

function lavorazioneTetti(t: string, unita: string): Lavorazione | null {
  const gronda = /\b(grond|canal[ei] di gronda)/.test(t), pluviale = /\bpluvial/.test(t);
  if (gronda || pluviale) {
    // «Grondaie e pluviali» in metri somma due lunghezze diverse: non si sa.
    if (gronda && pluviale) return null;
    if (/\b(ponteggi|cornicion|pulizi|scossalin|converse|curv|gomit|raccord|staff|cicogn|pozzett|terminal|imbocc|bocchett)/.test(t)) return null;
    const lavoro = RIMOZIONE.test(t) ? "rimozione" : "posa";
    return gronda ? { grandezza: "gronde", lavoro } : { grandezza: "pluviali", lavoro };
  }
  if (unita !== "mq" || /\b(ponteggi|parapett|colmo|abbain|lucernar|facciat|paret|cornicion|sporto|camin|comignol|terrazz|balcon|ripristin|riparaz|porzion|parzial|solaio|sottotett|fotovolt|pannelli solari)/.test(t)) return null;
  // L'amianto può coprire solo una parte: quanto ce n'è lo dice chi l'ha visto.
  if (/\b(amiant|eternit)/.test(t)) return null;
  if (RIMOZIONE.test(t)) return /\b(manto|copertura|tegol|coppi|guain)/.test(t) ? { grandezza: "falda", lavoro: /guain/.test(t) && !/manto|tegol|coppi/.test(t) ? "rimozione guaina" : "rimozione manto" } : null;
  const lavoro = primo(t, [
    [/\b(isolament|coibent|lana di|pannell[oi] isolant|eps|xps|poliuretan)/, "isolamento"],
    [/\b(barriera al vapore|freno al vapore|freno vapore)/, "barriera vapore"],
    [/\b(guain|membran|telo|impermeabil|traspirant)/, "impermeabilizzazione"],
    [/\b(listell|controlistell|orditur)/, "listelli"],
    [/\b(tavolat|assit|perlin)/, "assito"],
    [/\b(manto|tegol|coppi|coppo|lamier|copertura)/, "manto"],
  ], "");
  return lavoro ? { grandezza: "falda", lavoro } : null;
}

function lavorazione(modulo: ModuloEdile, voce: VoceDaMisurare): Lavorazione | null {
  const t = pulito(voce.descrizione), capitolo = pulito(voce.capitolo_nome), ambiente = pulito(voce.ambiente);
  // «Per ogni cm in più», «sovrapprezzo»: i metri quadri vanno moltiplicati per altro, che qui non si sa.
  if (!t || /\b(per ogni|ogni cm|sovrapprezz|sovraprezz|maggiorazion|oltre i primi)/.test(t)) return null;
  // Una voce legata a una stanza misura quella stanza, non la casa. Nel bagno la stanza è una.
  if (ambiente && !(modulo === "bagni" && /^bagno$/.test(ambiente))) return null;
  switch (modulo) {
    case "bagni": return lavorazioneBagni(t, capitolo);
    case "ristrutturazione": return lavorazioneRistrutturazione(t, capitolo);
    case "pavimenti": return lavorazionePavimenti(t, capitolo);
    case "tetti": return lavorazioneTetti(t, voce.unita_misura ?? "");
    case "elettrico":
      // Il numero scritto somma luci e prese: vale solo per la voce che le tiene insieme.
      if (RIMOZIONE.test(t) || /\b(dat[io]|tv|rj45|gas|acqua|estern|dedicat|allarm|rete)\b/.test(t)) return null;
      return /\bpunt[oi] elettric[oi]\b|\bpunt[oi] luce ?(\/|e|o|-) ?(punt[oi] )?pres[ae]\b/.test(t) ? { grandezza: "punti", lavoro: "posa" } : null;
    case "climatizzazione":
      if (RIMOZIONE.test(t) || /\bestern|\b(staff|support|predispos|telecomand|lavaggi|pulizi|sanificaz|manutenz|colleg|scaric|filtr)/.test(t)) return null;
      return /\bunita intern[ae]\b/.test(t) ? { grandezza: "unita_interne", lavoro: "posa" } : null;
    case "termoidraulico":
      if (RIMOZIONE.test(t) || /\b(valvol|detentor|termostat|testin|test[ae] termost|staff|mensol|copri|kit|colleg|tubaz|lavaggi|sfiat|pred|arred|scaldasalviett|bagn)/.test(t)) return null;
      return /\b(radiator[ei]|termosifon[ei]|ventilconvettor[ei]|fan ?coil|terminal[ei])\b/.test(t) ? { grandezza: "terminali", lavoro: "posa" } : null;
    case "piscine":
      // Rivestimento, impermeabilizzazione e getto coprono anche pareti e fondo: lo specchio d'acqua non basta.
      if (RIMOZIONE.test(t) || /\b(rivestiment|mosaic|liner|impermeabil|getto|scav|bordo|paviment|solarium)/.test(t)) return null;
      return /\b(copertura (isotermic|invernal|estiv|a bolle|galleggiant)|telo (isotermic|invernal|a bolle|di copertura)|tapparell|specchio d'?\s?acqua)/.test(t)
        ? { grandezza: "specchio_acqua", lavoro: primo(t, [[/invernal/, "copertura invernale"], [/tapparell/, "tapparella"]], "copertura") } : null;
  }
}

export interface PropostaMisura extends Misura {
  grandezza: Grandezza;
  /** La voce prende solo una parte della misura: qui c'è il totale del passo 2 da cui viene. */
  totale?: number;
}

/**
 * La misura del passo 2 che è la quantità di questa voce, o null.
 * `altre`: le altre voci del computo. Se una fa già lo stesso lavoro sulla stessa superficie (parquet nelle camere e
 * gres nel resto), la misura va divisa fra le due e come lo sa solo chi scrive.
 */
export function misuraDellaVoce(voce: VoceDaMisurare, misure: MisurePasso2, altre: ReadonlyArray<VoceDaMisurare & { opzionale?: boolean }> = []): PropostaMisura | null {
  const l = lavorazione(misure.modulo, voce);
  const m = l && misure.valori[l.grandezza];
  if (!l || !m || voce.unita_misura !== m.unita) return null;
  const doppia = altre.some((a) => {
    if (a === voce || (a.id !== undefined && a.id === voce.id) || a.opzionale || a.unita_misura !== m.unita) return false;
    const la = lavorazione(misure.modulo, { ...a, ambiente: null });
    if (la?.grandezza !== l.grandezza) return false;
    if (la.lavoro === l.lavoro) return true;
    // «Fornitura e posa» comprende la fornitura e la posa scritte da sole.
    const posa = ["finitura", "fornitura", "posa"];
    return posa.includes(la.lavoro) && posa.includes(l.lavoro) && (la.lavoro === "finitura" || l.lavoro === "finitura");
  });
  return doppia ? null : { grandezza: l.grandezza, ...m };
}

// ─── Da dove viene una quantità ──────────────────────────────────────────────
// Il posto è il «motivo» della quantità in `progressione_dati`: esiste già, si salva già, ed è una frase che chi apre
// la voce capisce. Porta anche il numero: se la quantità è stata cambiata a mano, la provenienza decade da sola.

const NOMI: Record<Grandezza, string> = {
  pavimento: "pavimento", rivestimento: "rivestimento", soffitti: "soffitti", pareti: "pareti", tinteggiature: "pareti e soffitti",
  falda: "falda", gronde: "gronde", pluviali: "pluviali", punti: "punti luce e presa", unita_interne: "unità interne",
  terminali: "terminali", specchio_acqua: "specchio d'acqua",
};
const UNITA_SCRITTA: Record<Misura["unita"], string> = { mq: "m²", ml: "m", cad: "pz" };
const PREFISSO = "Dal passo 2: ";

const scritto = (n: number) => String(n).replace(".", ",");
const inTutto = (p: PropostaMisura) => (p.totale === undefined ? "" : `(${scritto(p.totale)} in tutto) `);

export const motivoDaPasso2 = (p: PropostaMisura) => `${PREFISSO}${NOMI[p.grandezza]} ${inTutto(p)}${String(p.valore).replace(".", ",")} ${UNITA_SCRITTA[p.unita]}`;

type VoceComputo = VoceDaMisurare & DettagliVoce & { id: string; quantita?: number | null };

/** La quantità scritta dal passo 2, se la voce ha ancora quella. */
export function quantitaVenutaDalPasso2(voce: Pick<VoceComputo, "quantita" | "progressione_dati">): number | null {
  const motivo = voce.progressione_dati?.quantita.motivo;
  if (!motivo?.startsWith(PREFISSO)) return null;
  const n = /(\d+(?:,\d+)?) (?:m²|m|pz)$/.exec(motivo)?.[1];
  const valore = n ? Number(n.replace(",", ".")) : NaN;
  return Number.isFinite(valore) && valore === voce.quantita ? valore : null;
}

/** Scrive la quantità del passo 2 nella voce, con la sua provenienza. Un motivo scritto da qualcuno non si tocca. */
export function applicaMisura<V extends VoceComputo>(voce: V, proposta: PropostaMisura): V {
  const p = aggiornaProgressioneDaValore(voce.progressione_dati, "quantita", proposta.valore);
  const libero = p && (!p.quantita.motivo || p.quantita.motivo.startsWith(PREFISSO));
  return {
    ...voce, quantita: proposta.valore,
    ...(p ? { progressione_dati: libero ? { ...p, quantita: { ...p.quantita, motivo: motivoDaPasso2(proposta) } } : p } : {}),
  };
}

/** Le voci appena aggiunte che hanno proprio la quantità del passo 2 ne ricordano la provenienza. Le altre non cambiano. */
export function segnaVociNuove<V extends VoceComputo>(prima: readonly V[], dopo: V[], misure: MisurePasso2): V[] {
  const note = new Set(prima.map((v) => v.id));
  if (dopo.every((v) => note.has(v.id))) return dopo;
  return dopo.map((v, i) => {
    if (note.has(v.id) || !v.progressione_dati || v.progressione_dati.quantita.motivo) return v;
    // Solo le voci prima di lei: è la stessa domanda fatta quando è stata scelta.
    const p = misuraDellaVoce(v, misure, dopo.slice(0, i));
    return p && p.valore === v.quantita ? applicaMisura(v, p) : v;
  });
}

// ─── Proposte per le voci già nel computo ────────────────────────────────────

export interface PropostaVoce {
  id: string; descrizione: string; prima: number | null; proposta: PropostaMisura;
  /** vuota: senza quantità · uno: ha l'1 con cui nasce · cambiata: veniva dal passo 2, che ora dice altro. */
  motivo: "vuota" | "uno" | "cambiata";
}

export function proposteComputo(voci: readonly VoceComputo[], misure: MisurePasso2): PropostaVoce[] {
  if (!Object.keys(misure.valori).length) return [];
  return voci.flatMap((v): PropostaVoce[] => {
    if (misureValide(v.misure).length || v.progressione_dati?.basePrezzo === "corpo") return [];
    const q = v.quantita ?? null;
    const motivo = quantitaVenutaDalPasso2(v) !== null ? "cambiata" as const : !q ? "vuota" as const : q === 1 ? "uno" as const : null;
    if (!motivo) return [];
    const proposta = misuraDellaVoce(v, misure, voci);
    return proposta && proposta.valore !== q ? [{ id: v.id, descrizione: v.descrizione ?? "", prima: q, proposta, motivo }] : [];
  });
}

/** Scrive le proposte confermate. Una voce cambiata nel frattempo resta com'è. */
export function applicaProposte<V extends VoceComputo>(voci: readonly V[], proposte: readonly PropostaVoce[]): V[] {
  const perId = new Map(proposte.map((p) => [p.id, p]));
  return voci.map((v) => {
    const p = perId.get(v.id);
    return p && (v.quantita ?? null) === p.prima ? applicaMisura(v, p.proposta) : v;
  });
}

// ─── Un numero solo per più voci ─────────────────────────────────────────────
// Il passo 2 conta i punti, le unità e i terminali tutti insieme; il computo spesso li tiene separati (punto luce,
// punto presa, split da 9000 e da 12000). Come si dividono lo sa solo chi scrive: qui si prepara la domanda.

type DaContare = "punti" | "unita_interne" | "terminali";
const DA_CONTARE: readonly DaContare[] = ["punti", "unita_interne", "terminali"];

export interface Divisione {
  grandezza: DaContare;
  totale: number;
  /** Quanto resta per le voci qui sotto, tolte le quantità già scritte a mano in altre voci uguali. */
  disponibile: number;
  voci: { id: string; descrizione: string; prima: number | null }[];
}

const contaPunti = (voce: VoceDaMisurare) => {
  const t = pulito(voce.descrizione);
  return !RIMOZIONE.test(t) && !/\b(dat[io]|tv|rj45|gas|acqua|allarm|rete)\b/.test(t) && /\bpunt[oi] (luce|pres[ae]|interrott|deviat|invertit|comand)/.test(t);
};
const totaleDellaDivisione = (v: VoceComputo) => {
  const n = quantitaVenutaDalPasso2(v) !== null ? /\((\d+(?:,\d+)?) in tutto\)/.exec(v.progressione_dati?.quantita.motivo ?? "")?.[1] : undefined;
  return n ? Number(n.replace(",", ".")) : null;
};

export function divisioniComputo(voci: readonly VoceComputo[], misure: MisurePasso2): Divisione[] {
  return DA_CONTARE.flatMap((grandezza): Divisione[] => {
    const m = misure.valori[grandezza];
    if (!m) return [];
    // La stanza non conta: dividere i radiatori fra le stanze è proprio questo lavoro.
    const conta = (v: VoceComputo) => lavorazione(misure.modulo, { ...v, ambiente: null })?.grandezza === grandezza;
    const contate = voci.filter((v) => !v.opzionale && v.unita_misura === m.unita);
    // Una voce che tiene insieme luci e prese prende già tutto il numero.
    if (grandezza === "punti" && contate.some(conta)) return [];
    const uguali = contate.filter(grandezza === "punti" ? contaPunti : conta);
    if (uguali.length < (grandezza === "punti" ? 1 : 2)) return [];
    const libera = (v: VoceComputo) => quantitaVenutaDalPasso2(v) === null && (!v.quantita || v.quantita === 1);
    const daScrivere = uguali.filter((v) => !misureValide(v.misure).length && v.progressione_dati?.basePrezzo !== "corpo" && (libera(v) || totaleDellaDivisione(v) !== null));
    const daChiedere = daScrivere.some((v) => libera(v) || totaleDellaDivisione(v) !== m.valore);
    const scritte = uguali.filter((v) => !daScrivere.includes(v)).reduce((n, v) => n + (v.quantita ?? 0), 0);
    const disponibile = Math.round((m.valore - scritte) * 100) / 100;
    if (!daChiedere || disponibile <= 0) return [];
    return [{ grandezza, totale: m.valore, disponibile, voci: daScrivere.map((v) => ({ id: v.id, descrizione: v.descrizione ?? "", prima: v.quantita ?? null })) }];
  });
}

/** Scrive le parti decise da chi compila. Le voci lasciate vuote, o cambiate nel frattempo, restano come sono. */
export function applicaDivisione<V extends VoceComputo>(voci: readonly V[], divisione: Divisione, parti: Readonly<Record<string, number | null | undefined>>): V[] {
  const prima = new Map(divisione.voci.map((v) => [v.id, v.prima]));
  return voci.map((v) => {
    const valore = positivo(parti[v.id]);
    if (valore === null || !prima.has(v.id) || prima.get(v.id) !== (v.quantita ?? null)) return v;
    return applicaMisura(v, { grandezza: divisione.grandezza, valore, unita: "cad", stima: false, totale: divisione.totale });
  });
}

// ─── Voci a corpo ────────────────────────────────────────────────────────────
// Il prezzo a corpo vale per tutto il lavoro: moltiplicarlo per i metri sarebbe un errore. La misura si scrive nella
// descrizione, «Copertura isotermica (32 m²)»: il cliente sa quanto comprende, quantità e prezzo restano quelli.

export interface NotaACorpo { id: string; prima: string; dopo: string; grandezza: Grandezza }

const eACorpo = (v: VoceComputo) => /^(a )?corpo$/i.test(v.unita_misura ?? "") || v.progressione_dati?.basePrezzo === "corpo";
const MISURA_IN_CODA = / \((?:\d+(?:,\d+)? (?:m²|m)|n\. \d+)\)$/;

export function noteACorpo(voci: readonly VoceComputo[], misure: MisurePasso2): NotaACorpo[] {
  return voci.flatMap((v): NotaACorpo[] => {
    if (!eACorpo(v) || !v.descrizione) return [];
    const nuda = v.descrizione.replace(MISURA_IN_CODA, "");
    // Una misura già scritta in altro modo l'ha decisa chi compila.
    if (/\d\s?(m²|mq|m2|ml|metri)(?![a-z])/i.test(nuda)) return [];
    for (const unita of ["mq", "ml", "cad"] as const) {
      const come = (x: VoceComputo) => (eACorpo(x) ? { ...x, unita_misura: unita } : x);
      const p = misuraDellaVoce(come(v), misure, voci.map(come));
      // Una stima non va scritta al cliente come se fosse misurata.
      if (!p || p.stima) continue;
      const dopo = `${nuda} (${unita === "cad" ? `n. ${scritto(p.valore)}` : `${scritto(p.valore)} ${UNITA_SCRITTA[unita]}`})`;
      return dopo === v.descrizione ? [] : [{ id: v.id, prima: v.descrizione, dopo, grandezza: p.grandezza }];
    }
    return [];
  });
}

export function applicaNote<V extends VoceComputo>(voci: readonly V[], note: readonly NotaACorpo[]): V[] {
  const perId = new Map(note.map((n) => [n.id, n]));
  return voci.map((v) => {
    const n = perId.get(v.id);
    return n && v.descrizione === n.prima ? { ...v, descrizione: n.dopo } : v;
  });
}
