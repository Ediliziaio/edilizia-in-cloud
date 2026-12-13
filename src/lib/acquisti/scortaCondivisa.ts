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
  if (!scorta.unita_misura?.trim() || !um || !valido(libera) || !valido(minima) || !stessoConsumabile(righe)) return null;
  const ids = new Set<string>();
  for (const r of righe) {
    if (!r.order_item_id || ids.has(r.order_item_id) || !valido(r.residuo) || !r.unita_misura?.trim()
        || unitaConsumoConfrontabile(r.unita_misura) !== um || r.unita_diversa || r.eccedenza > 0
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
