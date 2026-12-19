/**
 * Un kit che entra nel computo di un preventivatore edile (bagni, ristrutturazione, tetti…): ogni voce del kit
 * diventa una riga, come se la si fosse scelta a mano dal listino.
 *
 * - manodopera e servizi: prezzo di vendita e costo della voce (costoTariffa), unità vera (unitaTariffa);
 * - articolo: prezzo di vendita (o il prezzo base) e il costo d'acquisto;
 * - prodotto del listino (su misura): il prezzo dipende dalle misure, quindi la riga entra «da prezzare», col
 *   nome del prodotto, le misure di partenza e la foto.
 *
 * Una voce il cui collegamento non c'è più (voce di listino cancellata) si salta e si conta.
 */
import { costoTariffa, unitaTariffa } from "@/lib/listino/costoTariffa";
import { mapUnitaMisura } from "@/hooks/useListinoLavorazioni";
import type { Bundle } from "@/hooks/useBundles";
import type { PickedVoce } from "@/components/ristrutturazione/ComputoEditor/types";

export interface KitPerComputo { voci: PickedVoce[]; saltate: number; totale: number }

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export function kitInComputo(kit: Pick<Bundle, "voci" | "sconto_bundle_pct">): KitPerComputo {
  const voci: PickedVoce[] = [];
  let saltate = 0;
  let totale = 0;
  const ordinate = [...(kit.voci ?? [])].sort((a, z) => a.sort_order - z.sort_order);
  for (const v of ordinate) {
    const quantita = num(v.quantita) || 1;
    const vano = v.vano_label?.trim() ? ` — ${v.vano_label.trim()}` : "";
    if (v.tariffa_id && v.tariffe_aziendali) {
      const t = v.tariffe_aziendali;
      const unita = unitaTariffa(t);
      const prezzo = num(t.prezzo_vendita);
      voci.push({
        descrizione: `${t.nome}${vano}`, unita_misura: mapUnitaMisura(unita), unita_originale: unita, sourceUnit: unita,
        prezzo_unitario: prezzo, costo_materiali: 0, costo_manodopera: costoTariffa(t) ?? 0, quantita,
      });
      totale += prezzo * quantita;
    } else if (v.prodotto_id && v.article_templates) {
      const a = v.article_templates;
      const prezzo = num(a.prezzo_vendita) || num(a.unit_price);
      const costo = num(a.prezzo_acquisto_netto) || num(a.standard_cost);
      voci.push({
        descrizione: `${a.name}${vano}`, unita_misura: mapUnitaMisura(a.unit_of_measure), unita_originale: a.unit_of_measure ?? null,
        sourceUnit: a.unit_of_measure ?? null, prezzo_unitario: prezzo, costo_materiali: costo, costo_manodopera: 0, quantita,
        immagine_url: v.immagine_url ?? a.immagine_url ?? null,
      });
      totale += prezzo * quantita;
    } else if (v.family_id && v.article_families) {
      const f = v.article_families;
      const misure = v.larghezza_mm_default && v.altezza_mm_default ? ` (${v.larghezza_mm_default}×${v.altezza_mm_default} mm)` : "";
      voci.push({
        descrizione: `${f.nome}${misure}${vano}`, unita_misura: "cad", prezzo_unitario: 0, costo_materiali: 0, costo_manodopera: 0,
        quantita, famiglia_id: v.family_id, immagine_url: v.immagine_url ?? f.immagine_url ?? null,
      });
    } else {
      saltate++;
    }
  }
  const sconto = Math.min(Math.max(num(kit.sconto_bundle_pct), 0), 100);
  return { voci, saltate, totale: Math.round(totale * (1 - sconto / 100) * 100) / 100 };
}
