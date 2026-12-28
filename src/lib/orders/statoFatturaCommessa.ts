/**
 * A che punto è la FATTURA di una riga di «Fatture e incassi» (22/12/2026, richiesta di Florin:
 * «vedere un po' gli stati delle fatture»). Prima la tabella diceva solo se i soldi erano entrati:
 * una fattura in bozza, da inviare o scartata si vedeva soltanto aprendola.
 *
 * Le parole sono quelle della pagina Fatture (`faseSdi`): qui si sceglie solo quando si possono
 * usare. «Da inviare SDI» si dice se si è letto l'invio della fattura; senza, resta «Emessa».
 */
import { faseSdi } from '@/lib/fatturazione/sdiCassetto';
import { etichettaStatoDocumento } from '@/lib/fatturazione/etichetteDocumento';
import { isNotaCredito, isTipoVendita } from '@/lib/fatturazione/registroVendite';
import { documentoAnnullato, type FatturaCommessa } from './fattureCommessa';

export type TonoFattura = 'grigio' | 'ambra' | 'blu' | 'verde' | 'rosso';
export interface StatoFattura {
  /** In italiano: si traduce in pagina. */
  etichetta: string;
  tono: TonoFattura;
  /** Cosa vuol dire e cosa fare, quando serve. */
  spiegazione?: string;
  /** Per ordinare la colonna: prima quello che chiede di muoversi. */
  ordine: number;
}

const TONO_SDI: Record<'attesa' | 'lavoro' | 'ok' | 'errore' | 'neutro', { tono: TonoFattura; ordine: number }> = {
  errore: { tono: 'rosso', ordine: 0 }, attesa: { tono: 'ambra', ordine: 1 }, lavoro: { tono: 'blu', ordine: 4 }, ok: { tono: 'verde', ordine: 6 }, neutro: { tono: 'grigio', ordine: 8 },
};
const EMESSA: StatoFattura = { etichetta: 'Emessa', tono: 'blu', ordine: 5 };
const BOZZA: StatoFattura = { etichetta: 'Bozza', tono: 'ambra', ordine: 2 };
const isBozza = (stato?: string | null) => ['bozza', 'draft'].includes(stato ?? '');

/** `soloCollegata`: la rata punta a una fattura che non è fra i documenti letti (si sa solo il suo stato). */
export function statoFattura(d: FatturaCommessa | null | undefined, soloCollegata?: { stato?: string | null } | null): StatoFattura {
  if (!d) {
    if (!soloCollegata) return { etichetta: 'Senza fattura', tono: 'grigio', ordine: 3 };
    return isBozza(soloCollegata.stato) ? BOZZA : EMESSA;
  }
  if (documentoAnnullato(d)) return { etichetta: 'Annullata', tono: 'grigio', ordine: 8 };
  if (d.stato === 'stornata') return { etichetta: 'Stornata', tono: 'grigio', ordine: 8 };
  if (isBozza(d.stato)) return BOZZA;
  if (d.origine === 'importata') return EMESSA;
  if (!isTipoVendita(d.tipo) && !isNotaCredito(d.tipo)) return { etichetta: etichettaStatoDocumento(d.stato) || 'Emessa', tono: 'grigio', ordine: 7 };
  // Senza l'identificativo della trasmissione una fattura già partita sembrerebbe «da inviare».
  const invioNoto = !!d.trasmissione_letta || !!(d.sdi_stato ?? '').trim() || d.stato === 'in_invio';
  const fase = invioNoto ? faseSdi(d) : null;
  if (fase) return { etichetta: fase.etichetta, spiegazione: fase.spiegazione, ...TONO_SDI[fase.tono] };
  if (d.stato === 'rifiutata' || d.stato === 'scartata') return { etichetta: etichettaStatoDocumento(d.stato), tono: 'rosso', ordine: 0 };
  return EMESSA;
}
