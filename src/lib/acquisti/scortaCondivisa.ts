import { unitaConsumoConfrontabile } from "@/lib/distinta/consumiMateriali";
import { manodoperaDaVerificare, type RigaFabbisogno } from "./fabbisogno";

const q = (n: number) => Math.round(n * 1e6) / 1e6;
const valido = (n: number | null): n is number => n !== null && Number.isFinite(n) && n >= 0;

export function residuoConScorta(r: RigaFabbisogno, quota: number | null) {
  if (quota == null || r.unita_diversa) return r;
  if (!valido(quota) || quota > r.previsto) throw new Error("Quota di magazzino da verificare");
  // Non sottrarre due volte la riserva se la fonte la include già.
  const netto = q(r.previsto - r.ordinato - r.in_bozza - quota);
  return { ...r, residuo: Math.min(r.residuo, Math.max(0, netto)), eccedenza: Math.max(r.eccedenza, -netto) };
}

export interface ScortaLibera {
  quantity_available: number | null;
  min_stock_level: number;
  unita_misura: string | null;
}

export function stessoConsumabile(righe: RigaFabbisogno[]) {
  const prima = righe[0];
  if (righe.some(r => manodoperaDaVerificare(r) || /^(?:finestre|finestra|portafinestr[ae]|infiss[oi]|serrament[oi])\b|\bsu misura\b/i.test(r.name.trim()))) return false;
  return !!prima?.name.trim() && righe.every(r => r.name.trim().toLowerCase() === prima.name.trim().toLowerCase()
    && r.dati_verifica?.specifiche === prima.dati_verifica?.specifiche);
}

export function ripartiScorta(righe: RigaFabbisogno[], scorta: ScortaLibera) {
  const { quantity_available: libera, min_stock_level: minima } = scorta;
  const um = unitaConsumoConfrontabile(scorta.unita_misura);
  if (!scorta.unita_misura?.trim() || !um || um === "a corpo" || !valido(libera) || !valido(minima) || !stessoConsumabile(righe)) return null;
  const ids = new Set<string>();
  for (const r of righe) {
    if (!r.order_item_id || ids.has(r.order_item_id) || !valido(r.residuo) || !r.unita_misura?.trim()
        || unitaConsumoConfrontabile(r.unita_misura) !== um || r.unita_diversa || r.eccedenza > 0
        || !["da_ordinare", "in_offerta"].includes(r.stato)
        || r.verifica_acquisto?.stato === "da_verificare") return null;
    ids.add(r.order_item_id);
  }
  let disponibile = q(Math.max(0, libera - minima));
  let scoperto = 0;
  const quote = [...righe].sort((a,b) => (a.data_serve ?? "9999").localeCompare(b.data_serve ?? "9999")
    || a.order_item_id.localeCompare(b.order_item_id)).map(r => {
    const assegnabile = q(Math.min(disponibile, r.residuo));
    disponibile = q(disponibile - assegnabile);
    const manca = q(r.residuo - assegnabile);
    scoperto = q(scoperto + manca);
    return { r, assegnabile, manca };
  });
  const reintegro = q(Math.max(0, minima - libera));
  return { quote, scoperto, reintegro, totale: q(scoperto + reintegro), eccedente: disponibile };
}

// Ogni riga di scorta è scelta esplicitamente. La soglia è locale al deposito.
// I trasferimenti per reintegrare altri depositi non sono implicitamente autorizzati.
export function simulaDepositi(righe: RigaFabbisogno[], scorte: Array<ScortaLibera & { id: string; internal_code?: string | null }>) {
  if (!scorte.length || new Set(scorte.map(s => s.id)).size !== scorte.length) return null;
  // Un nome uguale non rende intercambiabili prodotti con codici interni discordanti.
  const codici = new Set(scorte.map(s => s.internal_code?.trim()).filter(Boolean));
  if (codici.size > 1) return null;
  let reintegro = 0;
  let disponibile = 0;
  const fonti: { id: string; libera: number }[] = [];
  for (const s of scorte) {
    if (!s.id || !valido(s.quantity_available) || !valido(s.min_stock_level)
      || !s.unita_misura?.trim() || unitaConsumoConfrontabile(s.unita_misura) !== unitaConsumoConfrontabile(scorte[0].unita_misura)) return null;
    const libera = q(Math.max(0, s.quantity_available - s.min_stock_level));
    disponibile = q(disponibile + libera);
    reintegro = q(reintegro + Math.max(0, s.min_stock_level - s.quantity_available));
    fonti.push({ id: s.id, libera });
  }
  const piano = ripartiScorta(righe, { quantity_available: disponibile, min_stock_level: 0, unita_misura: scorte[0].unita_misura });
  if (!piano) return null;
  const quote = piano.quote.map(quota => {
    let resto = quota.assegnabile;
    const prelievi = [];
    for (const fonte of fonti) {
      if (resto <= 0) break;
      const quantita = Math.min(fonte.libera, resto);
      if (quantita > 0) prelievi.push({ id: fonte.id, quantita });
      fonte.libera = q(fonte.libera - quantita);
      resto = q(resto - quantita);
    }
    return { ...quota, prelievi };
  });
  return { ...piano, quote, disponibile, reintegro, totale: q(piano.scoperto + reintegro) };
}
