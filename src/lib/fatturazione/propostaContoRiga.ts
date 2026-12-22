/**
 * Il conto di costo proposto per ogni riga di una fattura ricevuta, col motivo (18/12/2026).
 *
 * Nessuna AI: la proposta nasce da ciò che l'azienda ha già deciso e da poche regole sulle
 * parole. Le fonti, in ordine — vince la prima che ha una base seria:
 *  1. lo storico dello STESSO fornitore: la stessa descrizione già classificata (numeri, misure
 *     e targhe a parte), poi una descrizione molto simile;
 *  2. la stessa descrizione nelle fatture degli altri fornitori dell'azienda, se ha avuto sempre
 *     lo stesso conto;
 *  3. il conto abituale del fornitore: quello che prende la maggior parte delle sue righe;
 *  4. le parole della descrizione (trasporto, noleggio, smaltimento…) verso le categorie di base.
 *
 * Ogni proposta dice da dove viene (`fonte`, con la fattura di riferimento quando c'è) e quanto
 * ci si può contare (`sicurezza`). Una riga senza base non ha proposta: resta da classificare,
 * non si inventa. La proposta non salva niente: la accetta una persona.
 *
 * Modulo puro: niente React, niente Supabase.
 */
import { articolo, contoPropostoRiga, rigaTecnica } from "./contoPerRiga";

export type FonteProposta =
  /** Il conto del piano riconosciuto dal contratto o dalla fattura gemella (`proposteDalPiano`). */
  | "piano"
  /** La stessa descrizione, già classificata in una fattura dello stesso fornitore. */
  | "storico_fornitore"
  /** Una descrizione molto simile, già classificata in una fattura dello stesso fornitore. */
  | "storico_simile"
  /** La stessa descrizione nelle fatture di altri fornitori, sempre con lo stesso conto. */
  | "storico_azienda"
  /** Il conto che prende la maggior parte delle righe del fornitore. */
  | "conto_abituale"
  /** Le parole della descrizione. */
  | "descrizione";

export type SicurezzaProposta = "alta" | "media" | "bassa";

export interface PropostaConto {
  conto: string;
  fonte: FonteProposta;
  sicurezza: SicurezzaProposta;
  /** Il numero della fattura da cui viene la proposta (storico), quando si conosce. */
  numeroFattura?: string | null;
  /** Conto abituale: quante righe del fornitore hanno questo conto, e su quante classificate. */
  quante?: number;
  su?: number;
}

/** Una riga già classificata in un'altra fattura dell'azienda. */
export interface RigaClassificata {
  fornitore: string | null;
  descrizione: string;
  conto: string;
  numeroFattura?: string | null;
  /** AAAA-MM-GG: fra più precedenti si cita il più recente. */
  dataFattura?: string | null;
}

/** Sotto questa somiglianza due descrizioni non sono «molto simili». */
export const SOGLIA_SOMIGLIANZA = 0.6;
/** Il conto abituale serve almeno tre righe classificate, e deve prenderne almeno il 60%. */
export const RIGHE_PER_CONTO_ABITUALE = 3;
export const QUOTA_CONTO_ABITUALE = 0.6;
/** Sopra l'80% il conto abituale è una proposta probabile, sotto è da verificare. */
const QUOTA_CONTO_ABITUALE_FORTE = 0.8;
/** Stessa descrizione con conti diversi: si propone solo quello che ne ha avuti almeno due su tre. */
const QUOTA_MAGGIORANZA = 2 / 3;

const parole = (a: string) => new Set(a.split(" ").filter(Boolean));

/** Quanto si somigliano due descrizioni (parole in comune su parole in tutto), da 0 a 1. */
export function somiglianzaDescrizioni(a: string | null | undefined, b: string | null | undefined): number {
  const pa = parole(articolo(a));
  const pb = parole(articolo(b));
  if (pa.size === 0 || pb.size === 0) return 0;
  let comuni = 0;
  for (const p of pa) if (pb.has(p)) comuni++;
  return comuni / (pa.size + pb.size - comuni);
}

interface Precedente { art: string; parole: Set<string>; conto: string; numero: string | null; data: string }

/** Fra più precedenti con lo stesso conto, quello da citare: il più recente (a parità, il primo). */
function daCitare(precedenti: Precedente[], conto: string): string | null {
  let scelto: Precedente | null = null;
  for (const p of precedenti) {
    if (p.conto !== conto) continue;
    if (!scelto || p.data > scelto.data) scelto = p;
  }
  return scelto?.numero ?? null;
}

/** Il conto che ha la quota più alta fra i precedenti, con la sua quota. */
function piuUsato(precedenti: Precedente[]): { conto: string; quante: number; su: number } | null {
  const conta = new Map<string, number>();
  for (const p of precedenti) conta.set(p.conto, (conta.get(p.conto) ?? 0) + 1);
  let migliore: { conto: string; quante: number } | null = null;
  let pari = false;
  for (const [conto, quante] of conta) {
    if (!migliore || quante > migliore.quante) { migliore = { conto, quante }; pari = false; }
    else if (quante === migliore.quante) pari = true;
  }
  return migliore && !pari ? { ...migliore, su: precedenti.length } : null;
}

export function proponiContiRighe({ righe, fornitore, storico, valido, categorie, dalPiano = {} }: {
  righe: ReadonlyArray<{ chiave: string; descrizione: string | null }>;
  /** La partita IVA (o un altro identificativo) del fornitore di questa fattura. */
  fornitore: string | null;
  /** Le righe già classificate nelle ALTRE fatture dell'azienda. */
  storico: readonly RigaClassificata[];
  /** Il conto si può ancora scegliere? (categoria del menu, o conto del piano esistente) */
  valido: (conto: string) => boolean;
  /** Le categorie fra cui le parole della descrizione possono proporre. */
  categorie: readonly string[];
  /** Le proposte del piano dei conti (contratto, fattura gemella): vincono su tutto. */
  dalPiano?: Readonly<Record<string, string>>;
}): Record<string, PropostaConto> {
  const delFornitore: Precedente[] = [];
  const perArticolo = new Map<string, Set<string>>();
  for (const s of storico) {
    if (!s.conto || !valido(s.conto) || rigaTecnica(s.descrizione)) continue;
    const art = articolo(s.descrizione);
    if (!art) continue;
    (perArticolo.get(art) ?? perArticolo.set(art, new Set()).get(art)!).add(s.conto);
    if (fornitore && s.fornitore === fornitore) {
      delFornitore.push({ art, parole: parole(art), conto: s.conto, numero: s.numeroFattura?.trim() || null, data: s.dataFattura ?? "" });
    }
  }
  const abituale = delFornitore.length >= RIGHE_PER_CONTO_ABITUALE ? piuUsato(delFornitore) : null;
  const abitualeSerio = abituale && abituale.quante / abituale.su >= QUOTA_CONTO_ABITUALE ? abituale : null;

  const out: Record<string, PropostaConto> = {};
  for (const r of righe) {
    if (dalPiano[r.chiave]) { out[r.chiave] = { conto: dalPiano[r.chiave], fonte: "piano", sicurezza: "media" }; continue; }
    if (rigaTecnica(r.descrizione)) continue;
    const art = articolo(r.descrizione);
    if (!art) continue;

    // 1a. La stessa descrizione dallo stesso fornitore.
    const uguali = delFornitore.filter((p) => p.art === art);
    if (uguali.length > 0) {
      const top = piuUsato(uguali);
      if (top && top.quante === top.su) {
        out[r.chiave] = { conto: top.conto, fonte: "storico_fornitore", sicurezza: "alta", numeroFattura: daCitare(uguali, top.conto) };
        continue;
      }
      if (top && top.quante / top.su >= QUOTA_MAGGIORANZA) {
        out[r.chiave] = { conto: top.conto, fonte: "storico_fornitore", sicurezza: "media", numeroFattura: daCitare(uguali, top.conto) };
        continue;
      }
      // Stessa riga, conti diversi senza una maggioranza: lo storico non decide.
    } else {
      // 1b. Una descrizione molto simile dallo stesso fornitore: almeno due parole in comune.
      const mie = parole(art);
      let migliore = 0;
      let simili: Precedente[] = [];
      for (const p of delFornitore) {
        let comuni = 0;
        for (const x of mie) if (p.parole.has(x)) comuni++;
        if (comuni < 2) continue;
        const s = comuni / (mie.size + p.parole.size - comuni);
        if (s < SOGLIA_SOMIGLIANZA) continue;
        if (s > migliore + 1e-9) { migliore = s; simili = [p]; }
        else if (Math.abs(s - migliore) <= 1e-9) simili.push(p);
      }
      const contiSimili = new Set(simili.map((p) => p.conto));
      if (contiSimili.size === 1) {
        const conto = simili[0].conto;
        out[r.chiave] = { conto, fonte: "storico_simile", sicurezza: "media", numeroFattura: daCitare(simili, conto) };
        continue;
      }
    }

    // 2. La stessa descrizione dagli altri fornitori, se l'azienda l'ha sempre classificata così.
    const ovunque = perArticolo.get(art);
    if (ovunque?.size === 1 && uguali.length === 0) {
      out[r.chiave] = { conto: [...ovunque][0], fonte: "storico_azienda", sicurezza: "media" };
      continue;
    }

    const dalleParole = contoPropostoRiga(r.descrizione, categorie);
    // 3. Il conto abituale del fornitore. Se le parole della riga dicono altro, è da verificare.
    if (abitualeSerio) {
      const forte = abitualeSerio.quante / abitualeSerio.su >= QUOTA_CONTO_ABITUALE_FORTE;
      const concorde = !dalleParole || dalleParole === abitualeSerio.conto;
      out[r.chiave] = { conto: abitualeSerio.conto, fonte: "conto_abituale", sicurezza: forte && concorde ? "media" : "bassa", quante: abitualeSerio.quante, su: abitualeSerio.su };
      continue;
    }
    // 4. Le parole della descrizione.
    if (dalleParole) out[r.chiave] = { conto: dalleParole, fonte: "descrizione", sicurezza: "bassa" };
  }
  return out;
}
