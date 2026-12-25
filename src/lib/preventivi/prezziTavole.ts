import { catalogueUnit } from "../../../supabase/functions/_shared/quoteCatalogue";
import { isCatalogueLiteralCode } from "../../../supabase/functions/_shared/quoteCatalogueCodes";
import type { QuoteChatReference } from "../../../supabase/functions/_shared/quoteConversation";
import { calcolaParete, leggiParete } from "./pareteDaPrezzario";
import { attachChatReference, type ChatDocument } from "./quoteChatDocument";
import { baseDalPrezzario, prezzoDalPrezzario } from "./quoteProposalReview";
import { codicePerFonte, type VoceDaTavole } from "./vociDaTavole";

export type EsitoPrezziTavole = { document: ChatDocument; /** Prezzo col codice scritto nel progetto. */ collegate: string[]; /** Prezzo proposto, da confermare. */ daConfermare: string[]; senzaPrezzo: string[];
  /** Altri codici che il progetto cita per la stessa voce e che il prezzo non paga (velette…). */ nonCompresi: string[]; /** Il progetto cita un'edizione, il prezzario scelto è di un'altra. */ edizioneDiversa: boolean };
const euro = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rei = (s: string) => /\bR?\.?E\.?I\.? ?(\d{2,3})\b/i.exec(s)?.[1];
/** Una superficie messa «al metro cubo» è quasi sempre un errore di battitura del prezzario: si propone, dicendolo. */
const metroCuboPerSbaglio = (ref: QuoteChatReference) => catalogueUnit(ref.unit) === "m3" && /^(?:controsoffitt|paret|contropare|tramezz)/i.test(ref.description);
/**
 * I prezzi delle voci nate dalle tavole, dal prezzario che l'utente ha scelto (23/12/2026).
 * Conta il PRIMO codice del tipo, quello della lavorazione: gli altri pagano parti aggiuntive. Quando il codice è
 * solo dell'elenco prezzi del progetto, le pareti a secco si calcolano dalle voci simili e restano da confermare.
 */
export async function prezziDaPrezzario(doc: ChatDocument, voci: readonly VoceDaTavole[], anno: number, leggi: (codici: string[]) => Promise<{ references: QuoteChatReference[] }>,
  cercaPareti: () => Promise<QuoteChatReference[]> = async () => []): Promise<EsitoPrezziTavole> {
  const nome = (v: VoceDaTavole) => v.title.split(" · ")[0];
  // Un prezzo calcolato da un altro prezzario non resta in giro: si ricalcola, o torna vuoto.
  const vecchi = new Set(doc.lines.filter(l => !l.manual && prezzoDalPrezzario(l) && voci.some(v => v.id === l.id)).map(l => l.id));
  const base = vecchi.size ? { ...doc, revision: doc.revision + 1, lines: doc.lines.map(l => vecchi.has(l.id) ? { ...l, price: null, pricing: undefined } : l) } : doc;
  const daCercare = voci.flatMap(v => {
    const riga = base.lines.find(l => l.id === v.id); if (!riga || riga.manual || riga.price !== null) return [];
    const codice = v.codiciPrezzo[0] ? codicePerFonte(v.codiciPrezzo[0], anno) : "";
    return [{ v, codice: isCatalogueLiteralCode(codice) ? codice : null }];
  });
  const codici = [...new Set(daCercare.flatMap((x): string[] => x.codice ? [x.codice] : []))], trovati = new Map<string, QuoteChatReference[]>();
  for (let i = 0; i < codici.length; i += 3) for (const r of (await leggi(codici.slice(i, i + 3))).references) trovati.set(r.code, [...trovati.get(r.code) ?? [], r]);
  const esito: EsitoPrezziTavole = { document: base, collegate: [], daConfermare: [], senzaPrezzo: [], nonCompresi: [], edizioneDiversa: false };
  const senzaCodice = daCercare.filter(x => !(x.codice && trovati.get(x.codice)?.length === 1));
  const pareti = senzaCodice.some(x => leggiParete(x.v.description)) ? await cercaPareti() : [];
  const proponi = (v: VoceDaTavole, price: number, basis: string) => {
    esito.document = { ...esito.document, revision: esito.document.revision + 1, lines: esito.document.lines.map(l => l.id === v.id ? { ...l, price, included: false, estimate: undefined, pricing: { origin: "ai-estimate", basis } } : l) };
    esito.daConfermare.push(nome(v));
  };
  for (const { v, codice } of daCercare) {
    const riferimenti = codice ? trovati.get(codice) ?? [] : [], ref = riferimenti.length === 1 && riferimenti[0].price !== null ? riferimenti[0] : null;
    if (ref) {
      try {
        esito.document = attachChatReference(esito.document, esito.document.lines.findIndex(l => l.id === v.id), ref, esito.document.revision);
        esito.collegate.push(nome(v)); if (codice !== v.codiciPrezzo[0]) esito.edizioneDiversa = true;
        if (v.codiciPrezzo.length > 1) esito.nonCompresi.push(`${nome(v)}: ${v.codiciPrezzo.slice(1).join(", ")}`);
        continue;
      } catch { /* Unità o descrizione non tornano: più sotto si decide se proporlo lo stesso. */ }
      if (metroCuboPerSbaglio(ref)) {
        const suo = rei(ref.description), chiesto = rei(v.description);
        proponi(v, ref.price!, baseDalPrezzario(ref.sourceName, [ref.code], `codice scritto nel progetto, ${euro(ref.price!)} €`,
          `il prezzario lo dà «${ref.unit}», ma è una superficie: probabile errore di unità${suo && chiesto && suo !== chiesto ? `; la voce è REI ${suo}, la tavola chiede REI ${chiesto}` : ""}`));
        if (codice !== v.codiciPrezzo[0]) esito.edizioneDiversa = true;
        continue;
      }
    }
    const calcolo = ref ? null : calcolaParete(v.description, v.altezza, pareti);
    if (!calcolo) { esito.senzaPrezzo.push(nome(v)); continue; }
    const note = [v.codiciPrezzo[0] ? `il progetto usa il suo prezzo ${v.codiciPrezzo[0]}, che può essere diverso` : "il progetto non cita un codice",
      ...(rei(v.description) ? [`la resistenza E.I. ${rei(v.description)} non è scritta nella voce del prezzario`] : []), ...(calcolo.parete.fuoco ? ["controlla il tipo di lastra antincendio"] : [])];
    proponi(v, calcolo.prezzo, baseDalPrezzario(pareti[0].sourceName, calcolo.codici, calcolo.conto, note.join("; ")));
  }
  return esito;
}
/** La riga che resta nella conversazione: solo i numeri. Le voci si vedono nella scheda e in tabella. */
export function messaggioPrezziTavole(e: EsitoPrezziTavole, fonte: string): string {
  const parti = ([[e.collegate, "col codice del progetto"], [e.daConfermare, "da confermare"], [e.senzaPrezzo, "senza prezzo"]] as const).filter(([voci]) => voci.length).map(([voci, nome]) => `${voci.length} ${nome}`);
  return parti.length ? `Prezzi dal «${fonte}»: ${parti.join(", ")}.` : "";
}
