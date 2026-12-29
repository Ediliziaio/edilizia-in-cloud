/**
 * La proposta della conferma consegna (07/12/2026, docs/piano-magazzino-bolla-fattura.md, lotto L1).
 *
 * La conferma della consegna è il passo che trasforma la bolla in merce: giacenza in magazzino o
 * materiale ricevuto in commessa. Fino a qui ogni riga aperta andava scelta a mano (articolo, o
 * «crea nuovo»), e nessuno lo faceva: 672 righe per il cantiere e 133 per il magazzino mai
 * confermate, una sola conferma dal 30/11 al 07/12.
 *
 * Qui il sistema propone, la persona controlla e conferma con un tasto. La proposta non scrive
 * niente: riempie le scelte della schermata «Conferma consegne», dove si vedono e si cambiano.
 *
 * Regole, dalla più sicura:
 * - riga già legata (ordine, articolo della commessa o di magazzino): non si tocca;
 * - trasporto, nolo, pompaggio, manodopera…: «servizio», niente giacenza né articolo;
 * - bancali e vuoti a rendere: «servizio», non sono merce (S14);
 * - la stessa parola su una riga di un ordine («Detergente pulizia gres», «Trasporto»): niente proposta,
 *   decide la persona. Come servizio la merce non entrerebbe e l'ordine resterebbe da ricevere (23/12/2026);
 * - articolo esistente con lo stesso codice, o stesso nome esatto e unico, e la stessa unità:
 *   quello. Se la riga ha un codice e l'articolo trovato per nome ne ha un altro, non è lui;
 * - nessun articolo uguale ma uno dal nome quasi uguale e con la stessa unità (articoloSimile):
 *   niente proposta, la riga lo indica e decide la persona con «Usa questo»;
 * - nessun articolo: «nuovo articolo dalla bolla», come oggi col tasto «Crea nuovi articoli»;
 * - articolo trovato ma unità diversa, o articolo senza unità: niente proposta, decide la persona
 *   (la funzione del database rifiuterebbe, e un articolo nuovo sarebbe un doppione);
 * - due righe nuove uguali (stesso luogo, nome, codice e unità): «nuovo» solo la prima. La seconda
 *   aspetta: confermata la prima, l'articolo esiste e la proposta la manda lì. Altrimenti in magazzino
 *   nascerebbero due articoli uguali (misurato il 07/12: 15 righe, 8 doppioni su un'azienda sola).
 */
import { daCodiceFornitore, type CodiciRicezione } from "./codiciFornitore";
import { articoloCerto } from "@/lib/ddt/importBolle";

/** Lo stesso confronto di `public.ddt_unita`: «nr» e «pz» sono la stessa unità. */
export function unitaConfronto(v: string | null | undefined): string {
  const t = (v ?? "").trim().toLowerCase();
  const sinonimi: Record<string, string> = {
    "m²": "mq", m2: "mq", "m³": "mc", m3: "mc", m: "ml",
    n: "pz", nr: "pz", "n.": "pz", pcs: "pz", pezzi: "pz",
  };
  return sinonimi[t] ?? t;
}

const SERVIZIO =
  /\b(trasport[oi]|spese\s+di\s+trasporto|consegna\s+a\s+domicilio|nol[oi]|noleggi[oa]|pompaggio|autopompa|manodopera|pulizia|servizi[oa]|prestazion[ei]|locazione|posa\s+in\s+opera|scarico\s+con\s+gru|contributo\s+ambientale|smaltimento)\b/i;
// Il bancale è una riga sua («Bancale Ytong a rendere», «PEDANA EUR EPAL»), non la merce che ci sta
// sopra («Calcestruzzo – sacco 25kg (bancale in legno a rendere)», «Bancale Betonroad – sacco da 20 kg»).
const BANCALE = /^\s*(bancal[ei]|pallets?|pedan[ae]|epal|europallet|vuot[oi]\s+a\s+rendere|cauzion[ei])\b/i;
const MERCE_SUL_BANCALE = /\bsacc[oh]i?\b|\d\s*kg\b|\bkg\b/i;

/** Una riga che non è merce da mettere in giacenza o fra i materiali della commessa. */
export function rigaNonMerce(descrizione: string | null | undefined): "servizio" | "bancale" | null {
  const d = descrizione ?? "";
  if (BANCALE.test(d) && !MERCE_SUL_BANCALE.test(d)) return "bancale";
  if (SERVIZIO.test(d)) return "servizio";
  return null;
}

export interface RigaDaProporre {
  id: string;
  descrizione: string;
  codice_articolo: string | null;
  unita_misura: string | null;
  quantita: number | null;
  order_item_id?: string | null;
  stock_item_id?: string | null;
  purchase_order_item_id?: string | null;
}

export interface ArticoloProponibile {
  id: string;
  name: string;
  unita_misura: string | null;
  /** Codice dell'articolo: `product_code` in commessa, `internal_code` in magazzino. */
  codice?: string | null;
  barcode?: string | null;
  order_id?: string | null;
  warehouse_id?: string | null;
}

export type MotivoProposta = "manca_magazzino" | "codice_da_verificare" | "servizio" | "bancale" | "da_ordine" | "articolo_altrove" | "articolo" | "nuovo" | "unita_diversa" | "unita_articolo" | "nuovo_ripetuto" | "simile";

export interface Proposta {
  articolo?: string;
  tipo?: "servizio";
  motivo: MotivoProposta;
  /** Con motivo «simile»: l'articolo dal nome quasi uguale, da far scegliere alla persona. */
  simile?: string;
}

/** Le parole di un nome, come le confronta {@link articoloSimile}: «12 cm» e «12cm» sono la stessa. */
const PAROLE_VUOTE = new Set(["sacco", "sacchi", "conf", "confezione", "confezioni", "pz", "da", "di", "x", "e", "per", "con", "in"]);
export function paroleNome(nome: string | null | undefined): string[] {
  return (nome ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d)[.,](\d)/g, "$1$2")
    .replace(/(\d)\s+(?=(?:kg|gr|g|cm|mm|m|mq|mc|ml|lt|l|cl|w|kw|v|mt)\b)/g, "$1")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !PAROLE_VUOTE.has(w));
}

/**
 * L'articolo con un nome QUASI uguale alla riga (07/12/2026): «Mattoni forati 12cm» sulla bolla,
 * «Mattoni forati» in magazzino. articoloCerto vuole il nome esatto, e senza questo la proposta
 * diceva «nuovo articolo»: un doppione a ogni bolla scritta un po' diversa (in un'azienda demo
 * cinque coppie così, da unire a mano).
 *
 * Simile = stessa unità e le parole di uno dei due nomi (almeno due) stanno tutte nell'altro.
 * Se i simili sono più d'uno vince quello che ha più parole in comune; a pari merito nessuno:
 * scegliere a caso fra due articoli sarebbe peggio che chiedere.
 */
export function articoloSimile<T extends { id: string; name: string; unita_misura: string | null }>(
  riga: { descrizione: string | null; unita_misura: string | null },
  candidati: ReadonlyArray<T>,
): T | null {
  const pr = new Set(paroleNome(riga.descrizione));
  if (pr.size < 2) return null;
  const um = unitaConfronto(riga.unita_misura);
  let migliore: T | null = null;
  let punti = 0;
  let pari = false;
  for (const a of candidati) {
    if (!a.unita_misura || unitaConfronto(a.unita_misura) !== um) continue;
    const pa = new Set(paroleNome(a.name));
    if (pa.size < 2) continue;
    const comuni = [...pa].filter((w) => pr.has(w)).length;
    const contenuto = comuni === pa.size || comuni === pr.size;
    if (!contenuto) continue;
    if (comuni > punti) { migliore = a; punti = comuni; pari = false; }
    else if (comuni === punti) pari = true;
  }
  return pari ? null : migliore;
}

const pulito = (v: string | null | undefined) => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function propostaConferma(p: {
  righe: ReadonlyArray<RigaDaProporre>;
  /** La riga appartiene a un ordine d'acquisto: è merce comprata finché qualcuno non dice il contrario. */
  diOrdine?: (rigaId: string) => boolean;
  /** Per questa riga un articolo nuovo non si può creare. */
  senzaNuovo?: (rigaId: string) => boolean;
  /** Dove va la riga, come la vede la schermata (scelta della riga, poi la bolla). */
  destinazione: (rigaId: string) => "cantiere" | "magazzino";
  /** La commessa della riga (cantiere) o il magazzino (magazzino). */
  luogo: (rigaId: string) => string | null | undefined;
  articoliCommessa: ReadonlyArray<ArticoloProponibile>;
  codici?: CodiciRicezione;
  articoliStock: ReadonlyArray<ArticoloProponibile>;
}): Record<string, Proposta> {
  const out: Record<string, Proposta> = {};
  const nuovi = new Set<string>();
  for (const r of p.righe) {
    if (r.purchase_order_item_id || r.order_item_id || r.stock_item_id) continue;
    const nonMerce = rigaNonMerce(r.descrizione);
    const daOrdine = !!p.diOrdine?.(r.id);
    if (nonMerce && !daOrdine) { out[r.id] = { tipo: "servizio", motivo: nonMerce }; continue; }
    const dest = p.destinazione(r.id);
    const luogo = p.luogo(r.id);
    // La fattura può generare una bolla senza deposito. Il catalogo è ancora vuoto.
    if (dest === "magazzino" && !luogo) { out[r.id] = { motivo: "manca_magazzino" }; continue; }
    const candidati = (dest === "cantiere" ? p.articoliCommessa : p.articoliStock).filter((a) =>
      dest === "cantiere" ? a.order_id === luogo : a.warehouse_id === luogo,
    );
    const elenco = candidati.map((a) => ({
      id: a.id, name: a.name, internal_code: a.codice ?? null, barcode: a.barcode ?? null,
    }));
    const esterno = dest === "magazzino" ? daCodiceFornitore(r, elenco, p.codici) : undefined;
    if (esterno === "verifica") { out[r.id] = { motivo: "codice_da_verificare" }; continue; }
    const trovato = esterno ?? articoloCerto(r, elenco);
    const articolo = trovato ? candidati.find((a) => a.id === trovato.id) ?? null : null;
    const codice = pulito(r.codice_articolo);
    const stessoCodice = !!esterno || !codice || codice === pulito(articolo?.codice) || codice === pulito(articolo?.barcode);
    if (!articolo) {
      const simile = articoloSimile(r, candidati);
      if (simile) { out[r.id] = { motivo: "simile", simile: simile.id }; continue; }
    }
    if (!articolo || !stessoCodice) {
      if (p.senzaNuovo?.(r.id)) { out[r.id] = { motivo: "articolo_altrove" }; continue; }
      if (nonMerce) { out[r.id] = { motivo: "da_ordine" }; continue; }
      const chiave = [dest, luogo ?? "", pulito(r.descrizione), codice, unitaConfronto(r.unita_misura)].join("|");
      out[r.id] = nuovi.has(chiave) ? { motivo: "nuovo_ripetuto" } : { articolo: "__nuovo__", motivo: "nuovo" };
      nuovi.add(chiave);
      continue;
    }
    if (!articolo.unita_misura) { out[r.id] = { motivo: "unita_articolo" }; continue; }
    if (unitaConfronto(articolo.unita_misura) !== unitaConfronto(r.unita_misura)) {
      out[r.id] = { motivo: "unita_diversa" };
      continue;
    }
    out[r.id] = { articolo: articolo.id, motivo: "articolo" };
  }
  return out;
}

/** Il riepilogo da mostrare sopra il tasto: quante abbinate, nuove, servizi, da guardare. */
export function riepilogoProposta(proposte: Record<string, Proposta>): {
  abbinate: number; nuove: number; servizi: number; daGuardare: number; ripetute: number; simili: number;
} {
  const v = Object.values(proposte);
  return {
    abbinate: v.filter((x) => x.motivo === "articolo").length,
    nuove: v.filter((x) => x.motivo === "nuovo").length,
    servizi: v.filter((x) => x.motivo === "servizio" || x.motivo === "bancale").length,
    daGuardare: v.filter((x) => x.motivo === "codice_da_verificare" || x.motivo === "unita_diversa" || x.motivo === "unita_articolo").length,
    simili: v.filter((x) => x.motivo === "simile").length,
    ripetute: v.filter((x) => x.motivo === "nuovo_ripetuto").length,
  };
}
