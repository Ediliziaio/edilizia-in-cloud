import { testoDelNumero } from '@/lib/parseDecimalIT';
import { leggiFatturaPA } from '../../../supabase/functions/_shared/fatturapaReader';
import { numeroDocumento, righeFatturaConfronto, stessaVoce, unitaConfronto, type RigaConfronto } from '../../../supabase/functions/_shared/confrontoFatture';

export interface RigaPrezzoDDT {
  id: string;
  descrizione: string;
  codice_articolo?: string | null;
  quantita: number | null;
  unita_misura: string | null;
}
export interface PropostaPrezzo { q: string; prezzo: string }

/** Usa il lettore XML comune, sul corpo della fattura selezionata. L'XML conserva anche UM e codici. */
export function righeDocumentoFattura(f: { righe: unknown; xml_raw?: string | null; indice_corpo?: number | null }): RigaConfronto[] {
  if (f.xml_raw) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(f.xml_raw, 'application/xml');
    if (!doc.getElementsByTagName('parsererror').length) {
      const letta = leggiFatturaPA(f.xml_raw, parser, f.indice_corpo ?? 0);
      const nodes = Array.from(doc.getElementsByTagName('FatturaElettronicaBody')[f.indice_corpo ?? 0]?.getElementsByTagName('DettaglioLinee') ?? []);
      if (letta?.righe.length && nodes.length === letta.righe.length) {
        const fields = letta.righe.map((r, i) => ({
          numero_linea: numeroDocumento(nodes[i].getElementsByTagName('NumeroLinea')[0]?.textContent) ?? i + 1,
          descrizione: r.description, codice_articolo: r.product_code,
          quantita: numeroDocumento(nodes[i].getElementsByTagName('Quantita')[0]?.textContent),
          prezzo_unitario: numeroDocumento(nodes[i].getElementsByTagName('PrezzoUnitario')[0]?.textContent),
          imponibile: numeroDocumento(nodes[i].getElementsByTagName('PrezzoTotale')[0]?.textContent),
          // Il lettore generico usa pz come default; qui l'unità assente deve restare da verificare.
          unita_misura: nodes[i].getElementsByTagName('UnitaMisura')[0]?.textContent?.trim() || null,
        }));
        return righeFatturaConfronto(fields);
      }
    }
  }
  return righeFatturaConfronto(f.righe);
}

/** Una voce citata in più bolle richiede la ripartizione delle quantità. */
export function righePrezzoDiQuestoDdt(
  righe: RigaConfronto[],
  ddtId: string,
  ddtPerRiga: Record<string, string[]> | undefined,
  piuDdt: boolean,
): RigaConfronto[] {
  return righe.filter(riga => {
    const riferimenti = ddtPerRiga?.[riga.id];
    return riferimenti ? riferimenti.length === 1 && riferimenti[0] === ddtId : !piuDdt;
  });
}

/**
 * 07/12/2026: una voce che il fornitore scrive in un modo in bolla e in un altro in fattura, e che
 * qualcuno ha già abbinato a mano (`fattura_equivalenze_fornitore`, valori già normalizzati come
 * `fattura_identita`). Vale solo per quel fornitore, e solo con le stesse guardie di sempre:
 * candidato unico, unità di misura compatibile, quantità e prezzo validi.
 */
export interface EquivalenzaFornitore {
  fattura_descrizione: string;
  fattura_codice: string;
  documento_descrizione: string;
  documento_codice: string;
}
export const identitaVoce = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
export function equivalenzaImparata(equivalenze: EquivalenzaFornitore[], bolla: RigaConfronto, fattura: RigaConfronto): boolean {
  const fd = identitaVoce(fattura.descrizione), fc = identitaVoce(fattura.codice);
  const dd = identitaVoce(bolla.descrizione), dc = identitaVoce(bolla.codice);
  return equivalenze.some(e =>
    (e.fattura_descrizione === fd || (!!e.fattura_codice && e.fattura_codice === fc)) &&
    (e.documento_descrizione === dd || (!!e.documento_codice && e.documento_codice === dc)));
}

/** La riga della fattura che corrisponde con certezza a ogni riga della bolla (univoca, UM compatibile, quantità e prezzo validi). */
export function abbinaRigheFattura(bolle: RigaPrezzoDDT[], fattura: RigaConfronto[], equivalenze: EquivalenzaFornitore[] = []): Record<string, RigaConfronto> {
  const candidati = bolle.map(b => {
    const voce: RigaConfronto = { id: b.id, descrizione: b.descrizione, codice: b.codice_articolo ?? null, um: b.unita_misura, quantita: b.quantita, prezzo: null, importo: null };
    const match = fattura.filter(f => (stessaVoce(voce, f) || equivalenzaImparata(equivalenze, voce, f)) && !!unitaConfronto(f.um) && unitaConfronto(f.um) === unitaConfronto(b.unita_misura));
    return { b, match };
  });
  const abbinate: Record<string, RigaConfronto> = {};
  for (const { b, match } of candidati) {
    if (match.length !== 1) continue;
    const f = match[0];
    if (candidati.filter(c => c.match.some(r => r.id === f.id)).length !== 1) continue;
    if (f.quantita == null || f.quantita <= 0 || b.quantita == null || b.quantita <= 0 || f.prezzo == null || f.prezzo < 0) continue;
    if (![f.quantita, b.quantita, f.prezzo].every(Number.isFinite)) continue;
    abbinate[b.id] = f;
  }
  return abbinate;
}

/** Solo corrispondenze univoche con UM compatibili. I casi ambigui restano manuali. */
export function proponiPrezziFattura(bolle: RigaPrezzoDDT[], fattura: RigaConfronto[], equivalenze: EquivalenzaFornitore[] = []): Record<string, PropostaPrezzo> {
  const abbinate = abbinaRigheFattura(bolle, fattura, equivalenze);
  const proposte: Record<string, PropostaPrezzo> = {};
  for (const b of bolle) {
    const f = abbinate[b.id];
    if (!f) continue;
    proposte[b.id] = { q: testoDelNumero(Math.min(b.quantita as number, f.quantita as number)), prezzo: testoDelNumero(Math.round((f.prezzo as number) * 10_000) / 10_000) };
  }
  return proposte;
}

/**
 * S8 (07/12/2026): bolla e fattura che non dicono la stessa quantità. Prima la proposta prendeva
 * la minore e basta, e la differenza spariva. Torna la differenza (fattura − bolla) e il suo
 * valore al prezzo della fattura, oppure null se le quantità tornano o non si possono confrontare.
 */
export function differenzaQuantita(bolla: number | null | undefined, fattura: number | null | undefined, prezzo: number | null | undefined): { quantita: number; euro: number | null } | null {
  if (bolla == null || fattura == null || !Number.isFinite(bolla) || !Number.isFinite(fattura)) return null;
  const quantita = Math.round((fattura - bolla) * 10_000) / 10_000;
  if (quantita === 0) return null;
  const euro = prezzo != null && Number.isFinite(prezzo) ? Math.round(quantita * prezzo * 100) / 100 : null;
  return { quantita, euro };
}
